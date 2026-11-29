"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Crosshair,
  ListMusic,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  audioPlayerEngine,
  usePlayerSnapshot,
} from "@/lib/audio/playerStore";
import {
  formatDateTime,
  formatDuration,
  formatRelativeMemoryAge,
} from "@/lib/formatters";
import { WaveformScrubber } from "./WaveformScrubber";
import type { VoiceNote } from "@/types/archive";

const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;

interface AudioPlayerBarProps {
  /** Optional controlled overrides used in standalone unit tests */
  track?: VoiceNote | null;
  audioUrl?: string | null;
  isPlaying?: boolean;
  isLoadingAudio?: boolean;
  onPlayStateChange?: (playing: boolean) => void;
  onPrevious?: () => void;
  onNext?: () => void;
  hasPrevious?: boolean;
  hasNext?: boolean;
  onDurationResolved?: (noteId: string, durationSeconds: number) => void;
  onPlaybackError?: (note: VoiceNote) => void;
  onJumpToTrack?: (noteId: string) => void;
}

export function AudioPlayerBar(props: AudioPlayerBarProps) {
  const snap = usePlayerSnapshot();
  const isStandalone = props.track !== undefined;

  const track = isStandalone ? props.track ?? null : snap.currentTrack;
  const audioUrl = isStandalone ? props.audioUrl ?? null : snap.audioUrl;
  const isPlaying = isStandalone ? Boolean(props.isPlaying) : snap.isPlaying;
  const isLoading = isStandalone
    ? Boolean(props.isLoadingAudio)
    : snap.isLoadingTrack || snap.isBuffering;

  const hasPrevious = isStandalone
    ? Boolean(props.hasPrevious)
    : audioPlayerEngine.hasPrevious();
  const hasNext = isStandalone
    ? Boolean(props.hasNext)
    : audioPlayerEngine.hasNext();

  // Standalone fallback <audio> element (used only when props override store in tests)
  const standaloneAudioRef = useRef<HTMLAudioElement | null>(null);
  const standaloneLoadedUrlRef = useRef<string | null>(null);
  const standaloneAttemptRef = useRef(0);
  const [standaloneSpeed, setStandaloneSpeed] = useState(1);
  const [standaloneVolume, setStandaloneVolume] = useState(1);
  const [standaloneMuted, setStandaloneMuted] = useState(false);

  const [elapsedSec, setElapsedSec] = useState(0);
  const [displayDuration, setDisplayDuration] = useState(0);

  const speed = isStandalone ? standaloneSpeed : snap.speed;
  const volume = isStandalone ? standaloneVolume : snap.volume;
  const muted = isStandalone ? standaloneMuted : snap.muted;
  const continuousPlay = isStandalone ? false : snap.continuousPlay;

  useEffect(() => {
    setElapsedSec(0);
    setDisplayDuration(track?.durationSeconds ?? snap.duration ?? 0);
  }, [track?.id, track?.durationSeconds, snap.duration]);

  // Standalone sync effect (only active when controlled via props in tests)
  useEffect(() => {
    if (!isStandalone) return;
    const el = standaloneAudioRef.current;
    if (!el) return;

    const urlChanged = standaloneLoadedUrlRef.current !== audioUrl;
    if (urlChanged) {
      standaloneAttemptRef.current++;
      standaloneLoadedUrlRef.current = audioUrl;
      if (!audioUrl) {
        el.pause();
        el.removeAttribute("src");
        return;
      }
      el.src = audioUrl;
      el.playbackRate = standaloneSpeed;
      el.volume = standaloneMuted ? 0 : standaloneVolume;
      if (isPlaying) {
        const attempt = ++standaloneAttemptRef.current;
        void el.play().catch((err: unknown) => {
          if (standaloneAttemptRef.current !== attempt) return;
          const name =
            err && typeof err === "object" && "name" in err
              ? String((err as { name?: unknown }).name)
              : "";
          if (name === "AbortError") return;
          props.onPlayStateChange?.(false);
        });
      }
      return;
    }

    if (!audioUrl) return;
    if (isPlaying) {
      if (el.paused) {
        const attempt = ++standaloneAttemptRef.current;
        void el.play().catch((err: unknown) => {
          if (standaloneAttemptRef.current !== attempt) return;
          const name =
            err && typeof err === "object" && "name" in err
              ? String((err as { name?: unknown }).name)
              : "";
          if (name === "AbortError") return;
          props.onPlayStateChange?.(false);
        });
      }
    } else {
      standaloneAttemptRef.current++;
      if (!el.paused) el.pause();
    }
  }, [isStandalone, audioUrl, track?.id, isPlaying, standaloneSpeed, standaloneVolume, standaloneMuted, props]);

  const handleTogglePlayPause = useCallback(() => {
    if (!track) return;
    if (isStandalone) {
      if (!audioUrl) return;
      const el = standaloneAudioRef.current;
      const next = !isPlaying;
      if (el && standaloneLoadedUrlRef.current === audioUrl) {
        if (next) {
          const attempt = ++standaloneAttemptRef.current;
          void el.play().catch((err: unknown) => {
            if (standaloneAttemptRef.current !== attempt) return;
            const name =
              err && typeof err === "object" && "name" in err
                ? String((err as { name?: unknown }).name)
                : "";
            if (name === "AbortError") return;
            props.onPlayStateChange?.(false);
          });
        } else {
          standaloneAttemptRef.current++;
          el.pause();
        }
      }
      props.onPlayStateChange?.(next);
      return;
    }

    audioPlayerEngine.toggleCurrent();
  }, [track, isStandalone, audioUrl, isPlaying, props]);

  const handlePrevious = useCallback(() => {
    if (isStandalone) props.onPrevious?.();
    else void audioPlayerEngine.playPrevious();
  }, [isStandalone, props]);

  const handleNext = useCallback(() => {
    if (isStandalone) props.onNext?.();
    else void audioPlayerEngine.playNext();
  }, [isStandalone, props]);

  const handleSkipSeconds = useCallback(
    (delta: number) => {
      if (isStandalone) {
        const el = standaloneAudioRef.current;
        if (el) {
          el.currentTime = Math.max(
            0,
            Math.min(el.duration || el.currentTime + delta, el.currentTime + delta)
          );
        }
        return;
      }
      audioPlayerEngine.seekTo(audioPlayerEngine.getCurrentTime() + delta);
    },
    [isStandalone]
  );

  const handleSeekRatio = useCallback(
    (ratio: number) => {
      if (isStandalone) {
        const el = standaloneAudioRef.current;
        const dur = el?.duration || track?.durationSeconds || 0;
        if (el && dur > 0) {
          el.currentTime = ratio * dur;
        }
        return;
      }
      if (track) {
        void audioPlayerEngine.seekAndPlayNote(track, ratio);
      }
    },
    [isStandalone, track]
  );

  const handleTimeTextUpdate = useCallback(
    (elapsed: number, duration: number) => {
      setElapsedSec((prev) => (prev === elapsed ? prev : elapsed));
      if (duration > 0) {
        setDisplayDuration((prev) =>
          Math.abs(prev - duration) < 0.2 ? prev : duration
        );
      }
    },
    []
  );

  // Global keyboard shortcuts (Space, Left/Right seek, [ / ] prev/next)
  useEffect(() => {
    if (!track) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) {
          return;
        }
        if (tag === "INPUT" && (target as HTMLInputElement).type !== "range") {
          return;
        }
        if (
          (tag === "BUTTON" || tag === "A") &&
          target.getAttribute("data-player-toggle") !== "true"
        ) {
          return;
        }
      }

      if (e.code === "Space") {
        e.preventDefault();
        handleTogglePlayPause();
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        handleSkipSeconds(-5);
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        handleSkipSeconds(5);
      } else if (e.key === "[" && hasPrevious) {
        handlePrevious();
      } else if (e.key === "]" && hasNext) {
        handleNext();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    track,
    hasPrevious,
    hasNext,
    handleTogglePlayPause,
    handleSkipSeconds,
    handlePrevious,
    handleNext,
  ]);

  if (!track) return null;

  const displayTitle = track.title ?? track.sender ?? "Unknown sender";
  const initial = (displayTitle[0] ?? "V").toUpperCase();
  const relativeAge = formatRelativeMemoryAge(track.timestamp);
  const effectiveDuration =
    displayDuration > 0 ? displayDuration : track.durationSeconds ?? 0;

  return (
    <div
      className="fixed bottom-0 inset-x-0 z-30 border-t border-[var(--vv-border)] bg-[var(--vv-surface)]/95 backdrop-blur-md shadow-2xl"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      role="region"
      aria-label="Persistent audio player"
    >
      {isStandalone && (
        <audio
          ref={standaloneAudioRef}
          preload="auto"
          onTimeUpdate={(e) => {
            const el = e.currentTarget;
            handleTimeTextUpdate(
              Math.floor(el.currentTime),
              Number.isFinite(el.duration) ? el.duration : effectiveDuration
            );
          }}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) {
              setDisplayDuration(d);
              if (track.durationSeconds === null) {
                props.onDurationResolved?.(track.id, Math.round(d));
              }
            }
          }}
          onEnded={() => {
            if (hasNext) handleNext();
            else props.onPlayStateChange?.(false);
          }}
          onError={(e) => {
            if (
              !standaloneLoadedUrlRef.current ||
              !e.currentTarget.getAttribute("src")
            ) {
              return;
            }
            props.onPlayStateChange?.(false);
            props.onPlaybackError?.(track);
          }}
        />
      )}

      <div className="mx-auto max-w-6xl px-4 py-3 flex flex-col lg:flex-row lg:items-center gap-3.5">
        {/* Track Identity & Jump */}
        <div className="flex items-center gap-3 min-w-0 lg:w-64 shrink-0">
          <div className="h-10 w-10 rounded-xl bg-teal-700/15 text-teal-800 dark:text-teal-300 font-semibold flex items-center justify-center shrink-0 relative">
            <span>{initial}</span>
            {isPlaying && (
              <span className="absolute -bottom-1 -right-1 h-4 w-4 rounded-md bg-teal-700 text-white flex items-end justify-center gap-[1px] p-[3px]">
                <span className="w-[2px] h-full bg-white rounded-full origin-bottom vv-eq-bar-1" />
                <span className="w-[2px] h-full bg-white rounded-full origin-bottom vv-eq-bar-2" />
                <span className="w-[2px] h-full bg-white rounded-full origin-bottom vv-eq-bar-3" />
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className="font-editorial text-sm font-semibold truncate">
                {displayTitle}
              </p>
              {relativeAge && (
                <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-800 dark:text-amber-300 text-[10px] font-medium shrink-0">
                  {relativeAge}
                </span>
              )}
              {props.onJumpToTrack && (
                <button
                  type="button"
                  onClick={() => props.onJumpToTrack?.(track.id)}
                  title="Jump to playing voice note"
                  aria-label="Jump to playing voice note"
                  className="p-1 rounded text-[var(--vv-text-muted)] hover:text-teal-700 dark:hover:text-teal-300 hover:bg-[var(--vv-surface-muted)] shrink-0"
                >
                  <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <p className="text-xs text-[var(--vv-text-muted)] truncate">
              {track.conversationTitle ?? "Unknown conversation"} ·{" "}
              {formatDateTime(track.timestamp)}
            </p>
          </div>
        </div>

        {/* Transport & Waveform Scrubber */}
        <div className="flex-1 flex flex-col gap-1.5 min-w-0">
          <div className="flex items-center gap-3">
            {/* Transport Buttons */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handlePrevious}
                disabled={!hasPrevious}
                aria-label="Previous recording"
                className="p-1.5 rounded-lg text-[var(--vv-text-muted)] hover:text-[var(--vv-text)] hover:bg-[var(--vv-surface-muted)] disabled:opacity-35"
              >
                <SkipBack className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => handleSkipSeconds(-5)}
                disabled={!audioUrl}
                aria-label="Rewind 5 seconds"
                title="Rewind 5s (Left Arrow)"
                className="hidden sm:inline-flex p-1.5 rounded-lg text-[var(--vv-text-muted)] hover:text-[var(--vv-text)] hover:bg-[var(--vv-surface-muted)] disabled:opacity-35"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              <button
                type="button"
                data-player-toggle="true"
                onClick={handleTogglePlayPause}
                disabled={(!audioUrl && !track) || isLoading}
                aria-label={isPlaying ? "Pause" : "Play"}
                className="h-11 w-11 rounded-full bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white flex items-center justify-center shadow-sm disabled:opacity-60 active:scale-95 transition-transform duration-75"
              >
                {isLoading ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                ) : isPlaying ? (
                  <Pause className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Play className="h-5 w-5 ml-0.5" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={() => handleSkipSeconds(5)}
                disabled={!audioUrl}
                aria-label="Forward 5 seconds"
                title="Forward 5s (Right Arrow)"
                className="hidden sm:inline-flex p-1.5 rounded-lg text-[var(--vv-text-muted)] hover:text-[var(--vv-text)] hover:bg-[var(--vv-surface-muted)] disabled:opacity-35"
              >
                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={handleNext}
                disabled={!hasNext}
                aria-label="Next recording"
                className="p-1.5 rounded-lg text-[var(--vv-text-muted)] hover:text-[var(--vv-text)] hover:bg-[var(--vv-surface-muted)] disabled:opacity-35"
              >
                <SkipForward className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Waveform Scrubber + Time */}
            <div className="flex-1 flex items-center gap-2.5 min-w-0">
              <span className="text-xs font-mono tabular-nums text-[var(--vv-text-muted)] w-11 text-right shrink-0">
                {formatDuration(elapsedSec)}
              </span>

              <div className="flex-1 min-w-0">
                <WaveformScrubber
                  noteId={track.id}
                  durationSeconds={effectiveDuration}
                  isCurrent={true}
                  isPlaying={isPlaying}
                  height="lg"
                  onSeekRatio={handleSeekRatio}
                  onTimeTextUpdate={handleTimeTextUpdate}
                />
              </div>

              <span className="text-xs font-mono tabular-nums text-[var(--vv-text-muted)] w-11 shrink-0">
                {formatDuration(effectiveDuration)}
              </span>
            </div>
          </div>
        </div>

        {/* Speed, Auto-advance & Volume */}
        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2.5 shrink-0">
          {!isStandalone && (
            <button
              type="button"
              onClick={() => audioPlayerEngine.toggleContinuousPlay()}
              aria-pressed={continuousPlay}
              title="Automatically advance to the next voice note"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium ${
                continuousPlay
                  ? "border-teal-600/40 bg-teal-600/12 text-teal-800 dark:text-teal-300"
                  : "border-[var(--vv-border)] text-[var(--vv-text-muted)] hover:text-[var(--vv-text)]"
              }`}
            >
              <ListMusic className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">Auto-next</span>
            </button>
          )}

          <div
            className="inline-flex items-center rounded-lg border border-[var(--vv-border)] p-0.5 bg-[var(--vv-surface-muted)]"
            role="group"
            aria-label="Playback speed"
          >
            {PLAYBACK_SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  if (isStandalone) setStandaloneSpeed(s);
                  else audioPlayerEngine.setSpeed(s);
                }}
                aria-pressed={speed === s}
                className={`px-2 py-1 rounded text-xs font-mono ${
                  speed === s
                    ? "bg-[var(--vv-surface)] text-[var(--vv-text)] font-semibold shadow-xs"
                    : "text-[var(--vv-text-muted)] hover:text-[var(--vv-text)]"
                }`}
              >
                {s}x
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (isStandalone) setStandaloneMuted((m) => !m);
                else audioPlayerEngine.toggleMute();
              }}
              aria-label={muted ? "Unmute" : "Mute"}
              className="p-1.5 rounded-lg text-[var(--vv-text-muted)] hover:text-[var(--vv-text)]"
            >
              {muted || volume === 0 ? (
                <VolumeX className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (isStandalone) {
                  setStandaloneVolume(v);
                  if (v > 0 && standaloneMuted) setStandaloneMuted(false);
                } else {
                  audioPlayerEngine.setVolume(v);
                }
              }}
              aria-label="Volume"
              className="w-20 accent-teal-700 h-1.5 cursor-pointer"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
