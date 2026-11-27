import { useSyncExternalStore } from "react";
import { getAudioRecordFromDb } from "@/lib/storage/indexedDb";
import { ensureWaveformPeaks, clearWaveformCache } from "./waveform";
import type { VoiceNote } from "@/types/archive";

export interface AudioPlayerSnapshot {
  currentTrack: VoiceNote | null;
  currentTrackId: string | null;
  audioUrl: string | null;
  isPlaying: boolean;
  isBuffering: boolean;
  isLoadingTrack: boolean;
  speed: number;
  volume: number;
  muted: boolean;
  continuousPlay: boolean;
  duration: number;
}

interface CachedAudioEntry {
  url: string;
  mimeType: string;
  bytes: Uint8Array;
}

type Listener = () => void;

const MAX_URL_CACHE = 48;

class AudioPlayerEngine {
  private audioEl: HTMLAudioElement | null = null;
  private preloadEl: HTMLAudioElement | null = null;

  private urlCache = new Map<string, CachedAudioEntry>();
  private inFlightLoads = new Map<string, Promise<CachedAudioEntry | null>>();
  private listeners = new Set<Listener>();

  private queue: VoiceNote[] = [];
  private playSeq = 0;
  private attemptSeq = 0;
  private loadedUrl: string | null = null;
  private pendingSeekRatio: number | null = null;
  private callbacks: {
    onNeedsServerConversion?: (note: VoiceNote) => void;
    onDurationResolved?: (noteId: string, durationSeconds: number) => void;
    onError?: (message: string) => void;
  } = {};

  private snapshot: AudioPlayerSnapshot = {
    currentTrack: null,
    currentTrackId: null,
    audioUrl: null,
    isPlaying: false,
    isBuffering: false,
    isLoadingTrack: false,
    speed: 1,
    volume: 1,
    muted: false,
    continuousPlay: true,
    duration: 0,
  };

  private ensureElements(): HTMLAudioElement | null {
    if (typeof window === "undefined" || typeof Audio === "undefined") {
      return null;
    }

    if (!this.audioEl) {
      const el = new Audio();
      el.preload = "auto";

      el.addEventListener("loadedmetadata", () => {
        const d = el.duration;
        const track = this.snapshot.currentTrack;
        if (Number.isFinite(d) && d > 0) {
          if (this.pendingSeekRatio !== null) {
            el.currentTime = Math.max(0, Math.min(this.pendingSeekRatio * d, d));
            this.pendingSeekRatio = null;
          }
          if (Math.abs(this.snapshot.duration - d) > 0.05) {
            this.updateSnapshot({ duration: d });
          }
          if (track && track.durationSeconds === null) {
            this.callbacks.onDurationResolved?.(track.id, Math.round(d));
          }
        }
      });

      el.addEventListener("canplay", () => {
        if (this.snapshot.isBuffering) {
          this.updateSnapshot({ isBuffering: false });
        }
      });

      el.addEventListener("waiting", () => {
        if (this.snapshot.isPlaying && !this.snapshot.isBuffering) {
          this.updateSnapshot({ isBuffering: true });
        }
      });

      el.addEventListener("playing", () => {
        if (this.snapshot.isBuffering || !this.snapshot.isPlaying) {
          this.updateSnapshot({ isPlaying: true, isBuffering: false });
        }
      });

      el.addEventListener("ended", () => {
        if (this.snapshot.continuousPlay && this.hasNext()) {
          void this.playNext();
        } else {
          this.updateSnapshot({ isPlaying: false, isBuffering: false });
        }
      });

      el.addEventListener("error", () => {
        if (!this.loadedUrl || !el.getAttribute("src")) return;
        const track = this.snapshot.currentTrack;
        this.updateSnapshot({ isPlaying: false, isBuffering: false });
        if (track) {
          this.callbacks.onNeedsServerConversion?.(track);
        }
      });

      this.audioEl = el;
    }

    if (!this.preloadEl) {
      const pre = new Audio();
      pre.preload = "auto";
      this.preloadEl = pre;
    }

    return this.audioEl;
  }

  private emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private updateSnapshot(patch: Partial<AudioPlayerSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.emit();
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): AudioPlayerSnapshot => {
    return this.snapshot;
  };

  setCallbacks(next: typeof this.callbacks) {
    this.callbacks = next;
  }

  setQueue(notes: VoiceNote[]) {
    this.queue = notes;
    if (this.snapshot.currentTrackId) {
      const updated = notes.find((n) => n.id === this.snapshot.currentTrackId);
      if (updated && updated !== this.snapshot.currentTrack) {
        this.updateSnapshot({ currentTrack: updated });
      }
    }
  }

  getCurrentTime(): number {
    return this.audioEl?.currentTime ?? 0;
  }

  getDuration(): number {
    const elDur = this.audioEl?.duration;
    if (elDur && Number.isFinite(elDur) && elDur > 0) return elDur;
    return this.snapshot.duration || this.snapshot.currentTrack?.durationSeconds || 0;
  }

  hasPrevious(): boolean {
    if (!this.snapshot.currentTrackId) return false;
    const idx = this.queue.findIndex((n) => n.id === this.snapshot.currentTrackId);
    return idx > 0;
  }

  hasNext(): boolean {
    if (!this.snapshot.currentTrackId) return false;
    const idx = this.queue.findIndex((n) => n.id === this.snapshot.currentTrackId);
    return idx >= 0 && idx < this.queue.length - 1;
  }

  /**
   * Immediately loads/caches audio bytes and decodes waveform peaks without blocking playback.
   */
  seedCache(noteId: string, bytes: Uint8Array, mimeType: string): CachedAudioEntry {
    const existing = this.urlCache.get(noteId);
    if (existing) {
      this.urlCache.delete(noteId);
      this.urlCache.set(noteId, existing);
      return existing;
    }

    if (this.urlCache.size >= MAX_URL_CACHE) {
      const oldestKey = this.urlCache.keys().next().value;
      if (oldestKey && oldestKey !== this.snapshot.currentTrackId) {
        const evicted = this.urlCache.get(oldestKey);
        if (evicted) URL.revokeObjectURL(evicted.url);
        this.urlCache.delete(oldestKey);
      }
    }

    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const entry = { url, mimeType, bytes };
    this.urlCache.set(noteId, entry);

    void ensureWaveformPeaks(noteId, bytes);
    return entry;
  }

  async preloadNote(note: VoiceNote): Promise<CachedAudioEntry | null> {
    const cached = this.urlCache.get(note.id);
    if (cached) return cached;

    const existingLoad = this.inFlightLoads.get(note.id);
    if (existingLoad) return existingLoad;

    const loadPromise = (async () => {
      try {
        const record = await getAudioRecordFromDb(note.id);
        if (!record) return null;

        if (record.derivedMp3Bytes) {
          return this.seedCache(note.id, record.derivedMp3Bytes, "audio/mpeg");
        }
        if (note.browserPlayable) {
          return this.seedCache(note.id, record.originalBytes, record.mimeType);
        }
        return null;
      } catch {
        return null;
      } finally {
        this.inFlightLoads.delete(note.id);
      }
    })();

    this.inFlightLoads.set(note.id, loadPromise);
    return loadPromise;
  }

  preloadAdjacentNotes(noteId: string) {
    const idx = this.queue.findIndex((n) => n.id === noteId);
    if (idx < 0) return;

    const candidates = [this.queue[idx + 1], this.queue[idx - 1]].filter(
      (n): n is VoiceNote => Boolean(n)
    );

    for (const c of candidates) {
      void this.preloadNote(c).then((entry) => {
        if (entry && this.preloadEl && c.id === this.queue[idx + 1]?.id) {
          if (this.preloadEl.src !== entry.url) {
            this.preloadEl.src = entry.url;
          }
        }
      });
    }
  }

  private playAudioElementNow(el: HTMLAudioElement) {
    const attempt = ++this.attemptSeq;
    el.playbackRate = this.snapshot.speed;
    el.volume = this.snapshot.muted ? 0 : this.snapshot.volume;

    const p = el.play();
    if (p && typeof p.catch === "function") {
      p.catch((err: unknown) => {
        if (this.attemptSeq !== attempt) return;
        const name =
          err && typeof err === "object" && "name" in err
            ? String((err as { name?: unknown }).name)
            : "";
        if (name === "AbortError") return;
        this.updateSnapshot({ isPlaying: false, isBuffering: false });
      });
    }
  }

  private startCachedEntrySync(
    note: VoiceNote,
    entry: CachedAudioEntry,
    seekRatio?: number
  ) {
    const el = this.ensureElements();
    this.playSeq++;
    this.attemptSeq++;

    if (el) {
      this.pendingSeekRatio =
        typeof seekRatio === "number" && Number.isFinite(seekRatio)
          ? Math.max(0, Math.min(1, seekRatio))
          : null;
      if (this.loadedUrl !== entry.url) {
        this.loadedUrl = entry.url;
        el.src = entry.url;
      } else if (this.pendingSeekRatio !== null) {
        const dur = this.getDuration();
        if (dur > 0) {
          el.currentTime = this.pendingSeekRatio * dur;
          this.pendingSeekRatio = null;
        }
      }

      this.playAudioElementNow(el);
    }

    this.updateSnapshot({
      currentTrack: note,
      currentTrackId: note.id,
      audioUrl: entry.url,
      isPlaying: true,
      isLoadingTrack: false,
      isBuffering: false,
      duration: note.durationSeconds ?? 0,
    });

    this.preloadAdjacentNotes(note.id);
  }

  /**
   * Synchronously toggles or starts playback when cached, avoiding React render lag.
   */
  async playOrToggle(note: VoiceNote): Promise<void> {
    const el = this.ensureElements();

    // Same track already loaded -> instant synchronous toggle directly on <audio>
    if (this.snapshot.currentTrackId === note.id && this.snapshot.audioUrl) {
      const nextPlaying = !this.snapshot.isPlaying;
      if (el) {
        if (nextPlaying) {
          this.playAudioElementNow(el);
        } else {
          this.attemptSeq++;
          el.pause();
        }
      }
      this.updateSnapshot({ isPlaying: nextPlaying, isBuffering: false });
      return;
    }

    // Track already cached in RAM -> instant zero-delay switch
    const cached = this.urlCache.get(note.id);
    if (cached) {
      this.urlCache.delete(note.id);
      this.urlCache.set(note.id, cached);
      this.startCachedEntrySync(note, cached);
      return;
    }

    // Uncached: pause previous cleanly and read from hot IndexedDB connection
    const seq = ++this.playSeq;
    this.attemptSeq++;
    if (el) {
      el.pause();
    }

    this.updateSnapshot({
      currentTrack: note,
      currentTrackId: note.id,
      audioUrl: null,
      isPlaying: false,
      isLoadingTrack: true,
      isBuffering: false,
      duration: note.durationSeconds ?? 0,
    });

    try {
      const record = await getAudioRecordFromDb(note.id);
      if (this.playSeq !== seq) return;

      if (!record) {
        this.updateSnapshot({ isLoadingTrack: false, isPlaying: false });
        this.callbacks.onError?.(
          "Local audio bytes could not be loaded for this recording."
        );
        return;
      }

      if (record.derivedMp3Bytes) {
        const entry = this.seedCache(
          note.id,
          record.derivedMp3Bytes,
          "audio/mpeg"
        );
        this.startCachedEntrySync(note, entry);
        return;
      }

      if (note.browserPlayable) {
        const entry = this.seedCache(
          note.id,
          record.originalBytes,
          record.mimeType
        );
        this.startCachedEntrySync(note, entry);
        return;
      }

      this.updateSnapshot({ isLoadingTrack: false, isPlaying: false });
      this.callbacks.onNeedsServerConversion?.(note);
    } catch {
      if (this.playSeq !== seq) return;
      this.updateSnapshot({ isLoadingTrack: false, isPlaying: false });
      this.callbacks.onError?.("Could not load recording for playback.");
    }
  }

  /**
   * Seeks directly on a note's waveform (starting playback automatically if inactive).
   */
  async seekAndPlayNote(note: VoiceNote, ratio: number): Promise<void> {
    const clampedRatio = Math.max(0, Math.min(1, ratio));
    const el = this.ensureElements();

    if (this.snapshot.currentTrackId === note.id && this.snapshot.audioUrl && el) {
      const dur = this.getDuration();
      if (dur > 0) {
        el.currentTime = clampedRatio * dur;
      }
      if (!this.snapshot.isPlaying) {
        this.playAudioElementNow(el);
        this.updateSnapshot({ isPlaying: true });
      } else {
        this.emit();
      }
      return;
    }

    const cached = this.urlCache.get(note.id);
    if (cached) {
      this.startCachedEntrySync(note, cached, clampedRatio);
      return;
    }

    await this.playOrToggle(note);
    const activeEl = this.audioEl;
    if (activeEl && this.snapshot.currentTrackId === note.id) {
      const dur = this.getDuration();
      if (dur > 0) activeEl.currentTime = clampedRatio * dur;
    }
  }

  activateConvertedBytes(note: VoiceNote, mp3Bytes: Uint8Array) {
    const entry = this.seedCache(note.id, mp3Bytes, "audio/mpeg");
    this.startCachedEntrySync(note, entry);
  }

  toggleCurrent() {
    if (this.snapshot.currentTrack) {
      void this.playOrToggle(this.snapshot.currentTrack);
    }
  }

  async playPrevious() {
    const idx = this.queue.findIndex((n) => n.id === this.snapshot.currentTrackId);
    if (idx > 0) {
      await this.playOrToggle(this.queue[idx - 1]);
    }
  }

  async playNext() {
    const idx = this.queue.findIndex((n) => n.id === this.snapshot.currentTrackId);
    if (idx >= 0 && idx < this.queue.length - 1) {
      await this.playOrToggle(this.queue[idx + 1]);
    }
  }

  seekTo(seconds: number) {
    const el = this.audioEl;
    if (!el || !this.snapshot.audioUrl) return;
    const maxDur = this.getDuration();
    const clamped = Math.max(0, Math.min(seconds, maxDur || seconds));
    el.currentTime = clamped;
    this.emit();
  }

  setSpeed(speed: number) {
    if (this.audioEl) {
      this.audioEl.playbackRate = speed;
    }
    this.updateSnapshot({ speed });
  }

  setVolume(volume: number) {
    const clamped = Math.max(0, Math.min(1, volume));
    if (this.audioEl) {
      this.audioEl.volume = this.snapshot.muted ? 0 : clamped;
    }
    this.updateSnapshot({
      volume: clamped,
      muted: clamped === 0 ? this.snapshot.muted : false,
    });
  }

  toggleMute() {
    const nextMuted = !this.snapshot.muted;
    if (this.audioEl) {
      this.audioEl.volume = nextMuted ? 0 : this.snapshot.volume;
    }
    this.updateSnapshot({ muted: nextMuted });
  }

  toggleContinuousPlay() {
    this.updateSnapshot({ continuousPlay: !this.snapshot.continuousPlay });
  }

  evictNotes(ids: string[]) {
    const set = new Set(ids);
    for (const id of ids) {
      const entry = this.urlCache.get(id);
      if (entry) {
        URL.revokeObjectURL(entry.url);
        this.urlCache.delete(id);
      }
    }
    if (this.snapshot.currentTrackId && set.has(this.snapshot.currentTrackId)) {
      this.stopAndClear();
    }
  }

  stopAndClear(clearCache = false) {
    this.playSeq++;
    this.attemptSeq++;
    this.loadedUrl = null;
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.removeAttribute("src");
    }
    if (this.preloadEl) {
      this.preloadEl.removeAttribute("src");
    }
    if (clearCache) {
      for (const entry of this.urlCache.values()) {
        URL.revokeObjectURL(entry.url);
      }
      this.urlCache.clear();
      clearWaveformCache();
    }
    this.updateSnapshot({
      currentTrack: null,
      currentTrackId: null,
      audioUrl: null,
      isPlaying: false,
      isBuffering: false,
      isLoadingTrack: false,
      duration: 0,
    });
  }
}

export const audioPlayerEngine = new AudioPlayerEngine();

export function usePlayerSnapshot(): AudioPlayerSnapshot {
  return useSyncExternalStore(
    audioPlayerEngine.subscribe,
    audioPlayerEngine.getSnapshot,
    audioPlayerEngine.getSnapshot
  );
}

/**
 * Granular per-card subscription so switching tracks only re-renders the
 * previously active card and newly active card instead of the whole archive.
 */
export function useTrackPlaybackStatus(noteId: string) {
  const mask = useSyncExternalStore(
    audioPlayerEngine.subscribe,
    () => {
      const snap = audioPlayerEngine.getSnapshot();
      if (snap.currentTrackId !== noteId) return 0;
      return (
        1 |
        (snap.isPlaying ? 2 : 0) |
        (snap.isLoadingTrack || snap.isBuffering ? 4 : 0)
      );
    },
    () => 0
  );

  return {
    isCurrent: (mask & 1) !== 0,
    isPlaying: (mask & 2) !== 0,
    isLoading: (mask & 4) !== 0,
  };
}
