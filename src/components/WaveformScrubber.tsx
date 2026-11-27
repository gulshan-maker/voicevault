"use client";

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { audioPlayerEngine } from "@/lib/audio/playerStore";
import {
  getCachedWaveformPeaks,
  subscribeWaveform,
} from "@/lib/audio/waveform";
import { formatDuration } from "@/lib/formatters";

interface WaveformScrubberProps {
  noteId: string;
  durationSeconds: number | null;
  isCurrent: boolean;
  isPlaying: boolean;
  height?: "sm" | "lg";
  onSeekRatio: (ratio: number) => void;
  onTimeTextUpdate?: (elapsedSec: number, durationSec: number) => void;
}

export function WaveformScrubber({
  noteId,
  durationSeconds,
  isCurrent,
  isPlaying,
  height = "sm",
  onSeekRatio,
  onTimeTextUpdate,
}: WaveformScrubberProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playedLayerRef = useRef<HTMLDivElement | null>(null);
  const needleRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);
  const lastSecRef = useRef(-1);

  const [hoverInfo, setHoverInfo] = useState<{
    ratio: number;
    timeSec: number;
  } | null>(null);

  const peaks = useSyncExternalStore(
    useCallback(
      (cb) => subscribeWaveform(noteId, cb),
      [noteId]
    ),
    () => getCachedWaveformPeaks(noteId),
    () => null
  );

  const paintRatio = useCallback(
    (ratio: number, currentTimeSec?: number, totalDurSec?: number) => {
      const clamped = Math.max(0, Math.min(1, ratio));
      const pctRight = Math.max(0, Math.min(100, (1 - clamped) * 100));

      if (playedLayerRef.current) {
        const clip = `inset(0 ${pctRight.toFixed(3)}% 0 0)`;
        playedLayerRef.current.style.clipPath = clip;
        playedLayerRef.current.style.setProperty("-webkit-clip-path", clip);
      }
      if (needleRef.current) {
        needleRef.current.style.left = `${(clamped * 100).toFixed(3)}%`;
      }

      if (
        onTimeTextUpdate &&
        typeof currentTimeSec === "number" &&
        typeof totalDurSec === "number"
      ) {
        const whole = Math.floor(Math.max(0, currentTimeSec));
        if (whole !== lastSecRef.current) {
          lastSecRef.current = whole;
          onTimeTextUpdate(whole, totalDurSec);
        }
      }
    },
    [onTimeTextUpdate]
  );

  useEffect(() => {
    setHoverInfo(null);
  }, [noteId]);

  // Sync when track changes or pauses
  useEffect(() => {
    if (!isCurrent) {
      lastSecRef.current = -1;
      paintRatio(0);
      return;
    }

    const dur = audioPlayerEngine.getDuration() || durationSeconds || 0;
    const t = audioPlayerEngine.getCurrentTime();
    paintRatio(dur > 0 ? t / dur : 0, t, dur);

    if (!isPlaying) return;

    let rafId = 0;
    const tick = () => {
      if (!isDraggingRef.current) {
        const totalDur =
          audioPlayerEngine.getDuration() || durationSeconds || 0;
        const cur = audioPlayerEngine.getCurrentTime();
        paintRatio(totalDur > 0 ? cur / totalDur : 0, cur, totalDur);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isCurrent, isPlaying, durationSeconds, paintRatio]);

  // Also listen to store updates when user seeks while paused
  useEffect(() => {
    if (!isCurrent) return;
    return audioPlayerEngine.subscribe(() => {
      if (isDraggingRef.current) return;
      const dur = audioPlayerEngine.getDuration() || durationSeconds || 0;
      const cur = audioPlayerEngine.getCurrentTime();
      paintRatio(dur > 0 ? cur / dur : 0, cur, dur);
    });
  }, [isCurrent, durationSeconds, paintRatio]);

  const computeRatioFromClientX = (clientX: number): number => {
    const el = containerRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    isDraggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    const ratio = computeRatioFromClientX(e.clientX);
    const dur =
      (isCurrent ? audioPlayerEngine.getDuration() : 0) ||
      durationSeconds ||
      0;
    paintRatio(ratio, ratio * dur, dur);
    onSeekRatio(ratio);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ratio = computeRatioFromClientX(e.clientX);
    const dur =
      (isCurrent ? audioPlayerEngine.getDuration() : 0) ||
      durationSeconds ||
      0;
    if (dur > 0) {
      setHoverInfo({ ratio, timeSec: ratio * dur });
    }
    if (isDraggingRef.current) {
      paintRatio(ratio, ratio * dur, dur);
      onSeekRatio(ratio);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const boxHeight = height === "lg" ? "h-10" : "h-8";
  const effectiveDuration =
    (isCurrent ? audioPlayerEngine.getDuration() : 0) || durationSeconds || 0;

  return (
    <div
      ref={containerRef}
      role="slider"
      tabIndex={0}
      aria-label="Audio waveform seekbar"
      aria-valuemin={0}
      aria-valuemax={Math.round(effectiveDuration)}
      aria-valuenow={
        isCurrent ? Math.round(audioPlayerEngine.getCurrentTime()) : 0
      }
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={() => setHoverInfo(null)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          const cur = isCurrent ? audioPlayerEngine.getCurrentTime() : 0;
          const dur = effectiveDuration || 1;
          onSeekRatio(Math.max(0, (cur - 5) / dur));
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          const cur = isCurrent ? audioPlayerEngine.getCurrentTime() : 0;
          const dur = effectiveDuration || 1;
          onSeekRatio(Math.min(1, (cur + 5) / dur));
        }
      }}
      className={`relative ${boxHeight} w-full flex items-center select-none cursor-pointer touch-none group focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/50 rounded-md`}
    >
      {peaks ? (
        <>
          {/* Unplayed waveform layer */}
          <div
            aria-hidden="true"
            className="w-full h-full flex items-center gap-[2px] pointer-events-none"
          >
            {peaks.map((amp, idx) => (
              <div
                key={idx}
                className="flex-1 rounded-full bg-slate-300 dark:bg-slate-700/80 transition-colors"
                style={{ height: `${Math.round(amp * 100)}%` }}
              />
            ))}
          </div>

          {/* 60fps clipped played waveform layer */}
          <div
            ref={playedLayerRef}
            aria-hidden="true"
            className="absolute inset-0 w-full h-full flex items-center gap-[2px] pointer-events-none"
            style={{ clipPath: "inset(0 100% 0 0)" }}
          >
            {peaks.map((amp, idx) => (
              <div
                key={idx}
                className={`flex-1 rounded-full ${
                  isCurrent
                    ? "bg-teal-600 dark:bg-teal-400"
                    : "bg-teal-600/70 dark:bg-teal-500/70"
                }`}
                style={{ height: `${Math.round(amp * 100)}%` }}
              />
            ))}
          </div>
        </>
      ) : (
        /* Clean timeline fallback when PCM peaks are not yet decoded */
        <div className="relative w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700/80 overflow-hidden pointer-events-none">
          <div
            ref={playedLayerRef}
            className="h-full w-full bg-teal-600 dark:bg-teal-400"
            style={{ clipPath: "inset(0 100% 0 0)" }}
          />
        </div>
      )}

      {/* Playhead needle */}
      {isCurrent && (
        <div
          ref={needleRef}
          aria-hidden="true"
          className="pointer-events-none absolute top-0.5 bottom-0.5 w-0.5 rounded-full bg-teal-700 dark:bg-teal-300 shadow-xs"
          style={{ left: "0%" }}
        />
      )}

      {/* Hover time preview */}
      {hoverInfo && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-6 -translate-x-1/2 px-1.5 py-0.5 rounded bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-[10px] font-mono tabular-nums shadow-sm"
          style={{ left: `${(hoverInfo.ratio * 100).toFixed(1)}%` }}
        >
          {formatDuration(hoverInfo.timeSec)}
        </div>
      )}
    </div>
  );
}
