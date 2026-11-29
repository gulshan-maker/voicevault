import { useSyncExternalStore } from "react";
import {
  getAudioRecordFromDb,
  saveDerivedPlayableWavToDb,
  type StoredAudioRecord,
} from "@/lib/storage/indexedDb";
import { decodeOggOpusToWavOnDevice } from "./clientTranscode";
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
  private attemptedOggFallback = new Set<string>();

  private queue: VoiceNote[] = [];
  private playSeq = 0;
  private attemptSeq = 0;
  private loadedUrl: string | null = null;
  private pendingSeekRatio: number | null = null;
  private mediaSessionBound = false;
  private lastPositionSyncAt = 0;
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
        this.syncMediaSessionPosition(true);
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
        this.syncMediaSessionPosition(true);
      });

      el.addEventListener("timeupdate", () => {
        this.syncMediaSessionPosition(false);
      });

      el.addEventListener("seeked", () => {
        this.syncMediaSessionPosition(true);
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
        void this.handlePlaybackError(track);
      });

      this.audioEl = el;
    }

    if (!this.preloadEl) {
      const pre = new Audio();
      pre.preload = "auto";
      this.preloadEl = pre;
    }

    this.bindMediaSession();

    return this.audioEl;
  }

  private getMediaSession(): MediaSession | null {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) {
      return null;
    }
    return navigator.mediaSession ?? null;
  }

  private setMediaSessionHandler(
    action: MediaSessionAction,
    handler: MediaSessionActionHandler | null
  ) {
    const ms = this.getMediaSession();
    if (!ms || typeof ms.setActionHandler !== "function") return;
    try {
      ms.setActionHandler(action, handler);
    } catch {
      // Action not supported on this browser version
    }
  }

  private bindMediaSession() {
    if (this.mediaSessionBound) return;
    const ms = this.getMediaSession();
    if (!ms) return;
    this.mediaSessionBound = true;

    this.setMediaSessionHandler("play", () => {
      if (this.snapshot.currentTrack && !this.snapshot.isPlaying) {
        void this.playOrToggle(this.snapshot.currentTrack);
      }
    });
    this.setMediaSessionHandler("pause", () => {
      if (this.snapshot.currentTrack && this.snapshot.isPlaying) {
        void this.playOrToggle(this.snapshot.currentTrack);
      }
    });
    this.setMediaSessionHandler("seekbackward", (details) => {
      const skip = details.seekOffset ?? 10;
      this.seekTo(this.getCurrentTime() - skip);
    });
    this.setMediaSessionHandler("seekforward", (details) => {
      const skip = details.seekOffset ?? 10;
      this.seekTo(this.getCurrentTime() + skip);
    });
    this.setMediaSessionHandler("seekto", (details) => {
      if (typeof details.seekTime === "number") {
        this.seekTo(details.seekTime);
      }
    });
  }

  private syncMediaSessionNavigation() {
    this.setMediaSessionHandler(
      "previoustrack",
      this.hasPrevious() ? () => { void this.playPrevious(); } : null
    );
    this.setMediaSessionHandler(
      "nexttrack",
      this.hasNext() ? () => { void this.playNext(); } : null
    );
  }

  private syncMediaSessionMetadata(note: VoiceNote | null) {
    const ms = this.getMediaSession();
    if (!ms) return;
    if (!note) {
      ms.metadata = null;
      ms.playbackState = "none";
      return;
    }

    if (typeof MediaMetadata !== "undefined") {
      ms.metadata = new MediaMetadata({
        title: note.title?.trim() || note.sender || "Voice Note",
        artist: note.conversationTitle ?? "VoiceVault Archive",
        album: "VoiceVault",
        artwork: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
        ],
      });
    }
    this.syncMediaSessionNavigation();
  }

  private syncMediaSessionPosition(force = false) {
    const ms = this.getMediaSession();
    if (!ms) return;
    ms.playbackState = !this.snapshot.currentTrack
      ? "none"
      : this.snapshot.isPlaying
        ? "playing"
        : "paused";

    if (typeof ms.setPositionState !== "function" || !this.snapshot.currentTrack) {
      return;
    }

    const now = Date.now();
    if (!force && now - this.lastPositionSyncAt < 4000) return;

    const duration = this.getDuration();
    const position = Math.max(0, Math.min(this.getCurrentTime(), duration || 0));
    if (!Number.isFinite(duration) || duration <= 0) return;

    try {
      ms.setPositionState({
        duration,
        playbackRate: this.snapshot.speed || 1,
        position,
      });
      this.lastPositionSyncAt = now;
    } catch {
      // Browser rejected position state update
    }
  }

  private canBrowserPlayOgg(el: HTMLAudioElement | null): boolean {
    if (!el || typeof el.canPlayType !== "function") return true;
    const support =
      el.canPlayType('audio/ogg; codecs="opus"') || el.canPlayType("audio/ogg");
    if (support === "probably" || support === "maybe") return true;
    if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) {
      return true;
    }
    return false;
  }

  private async decodeAndCacheOggRecord(
    note: VoiceNote,
    record: StoredAudioRecord
  ): Promise<CachedAudioEntry | null> {
    try {
      const wavBytes = await decodeOggOpusToWavOnDevice(record.originalBytes);
      void saveDerivedPlayableWavToDb(note.id, wavBytes).catch(() => {});
      return this.seedCache(note.id, wavBytes, "audio/wav");
    } catch {
      return null;
    }
  }

  private async resolvePlayableEntry(
    note: VoiceNote,
    record: StoredAudioRecord
  ): Promise<CachedAudioEntry | null> {
    if (record.derivedMp3Bytes) {
      return this.seedCache(note.id, record.derivedMp3Bytes, "audio/mpeg");
    }
    if (record.derivedPlayableWavBytes) {
      return this.seedCache(note.id, record.derivedPlayableWavBytes, "audio/wav");
    }

    const isOggOrOpus =
      note.detectedFormat === "ogg" || note.detectedFormat === "opus";
    const el = this.ensureElements();

    if (isOggOrOpus && !this.canBrowserPlayOgg(el)) {
      const decoded = await this.decodeAndCacheOggRecord(note, record);
      if (decoded) return decoded;
    }

    if (note.browserPlayable) {
      return this.seedCache(note.id, record.originalBytes, record.mimeType);
    }

    return null;
  }

  private async handlePlaybackError(track: VoiceNote | null) {
    if (
      track &&
      !this.attemptedOggFallback.has(track.id) &&
      (track.detectedFormat === "ogg" || track.detectedFormat === "opus")
    ) {
      this.attemptedOggFallback.add(track.id);
      const seq = ++this.playSeq;
      this.updateSnapshot({ isLoadingTrack: true, isPlaying: false, isBuffering: false });
      try {
        const record = await getAudioRecordFromDb(track.id);
        if (this.playSeq !== seq) return;
        if (record) {
          const decoded = await this.decodeAndCacheOggRecord(track, record);
          if (this.playSeq !== seq) return;
          if (decoded) {
            this.startCachedEntrySync(track, decoded);
            return;
          }
        }
      } catch {
        if (this.playSeq !== seq) return;
      }
    }

    this.updateSnapshot({
      isPlaying: false,
      isBuffering: false,
      isLoadingTrack: false,
    });
    if (track) {
      this.callbacks.onNeedsServerConversion?.(track);
    }
  }

  private emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private updateSnapshot(patch: Partial<AudioPlayerSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.syncMediaSessionPosition(
      "isPlaying" in patch || "currentTrackId" in patch || "speed" in patch
    );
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
        this.syncMediaSessionMetadata(updated);
      } else {
        this.syncMediaSessionNavigation();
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

        return await this.resolvePlayableEntry(note, record);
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

    this.syncMediaSessionMetadata(note);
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

      const entry = await this.resolvePlayableEntry(note, record);
      if (this.playSeq !== seq) return;

      if (entry) {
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
    this.syncMediaSessionPosition(true);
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
    this.syncMediaSessionMetadata(null);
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
