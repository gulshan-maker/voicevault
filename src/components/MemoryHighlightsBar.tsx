"use client";

import React, { useMemo } from "react";
import { CalendarHeart, Clock, Disc3, Play, Sparkles } from "lucide-react";
import {
  formatDateTime,
  formatDuration,
  formatRelativeMemoryAge,
} from "@/lib/formatters";
import type { VoiceNote } from "@/types/archive";

interface MemoryHighlightsBarProps {
  notes: VoiceNote[];
  conversationCount: number;
  onPlayNote: (note: VoiceNote) => void;
  onPlayChronological: (oldestNote: VoiceNote) => void;
}

export function MemoryHighlightsBar({
  notes,
  conversationCount,
  onPlayNote,
  onPlayChronological,
}: MemoryHighlightsBarProps) {
  const highlights = useMemo(() => {
    if (notes.length === 0) return null;

    const dated = notes
      .filter((n) => n.timestamp !== null && Number.isFinite(n.timestamp))
      .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));

    const oldest = dated[0] ?? notes[0];

    // Check for same calendar month/day from an earlier year ("On This Day / This Month"),
    // else pick a favorited memory, else the longest voice note.
    const now = new Date();
    const curMonth = now.getMonth();
    const curYear = now.getFullYear();

    const sameMonthPastYear = dated.find((n) => {
      if (n.id === oldest.id || !n.timestamp) return false;
      const d = new Date(n.timestamp);
      return d.getFullYear() < curYear && d.getMonth() === curMonth;
    });

    const favoriteNote = notes.find((n) => n.favorite && n.id !== oldest.id);
    const longestNote = [...notes]
      .filter((n) => n.id !== oldest.id && (n.durationSeconds ?? 0) > 0)
      .sort((a, b) => (b.durationSeconds ?? 0) - (a.durationSeconds ?? 0))[0];

    const spotlight = sameMonthPastYear ?? favoriteNote ?? longestNote ?? null;
    const spotlightLabel = sameMonthPastYear
      ? "From This Month"
      : favoriteNote
      ? "Saved Favorite"
      : "Longest Story";

    const totalSeconds = notes.reduce(
      (sum, n) => sum + (n.durationSeconds ?? 0),
      0
    );

    return {
      oldest,
      spotlight,
      spotlightLabel,
      totalSeconds,
    };
  }, [notes]);

  if (!highlights) return null;

  const { oldest, spotlight, spotlightLabel, totalSeconds } = highlights;
  const oldestAge = formatRelativeMemoryAge(oldest.timestamp);

  return (
    <section
      aria-label="Memory highlights"
      className="grid grid-cols-1 md:grid-cols-3 gap-3"
    >
      {/* Card 1: Earliest Memory */}
      <div className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] p-4 flex flex-col justify-between gap-3 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-amber-500/70 via-amber-400/30 to-transparent"
        />
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-wider text-amber-700 dark:text-amber-400">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              Earliest Voice Note
            </span>
            {oldestAge && (
              <span className="normal-case tracking-normal px-2 py-0.5 rounded-full bg-amber-500/12">
                {oldestAge}
              </span>
            )}
          </div>
          <p className="font-editorial text-base font-semibold truncate">
            {oldest.title ?? oldest.sender ?? "Unknown sender"}
          </p>
          <p className="text-xs text-[var(--vv-text-muted)] truncate">
            {oldest.conversationTitle ?? "Unknown conversation"} ·{" "}
            {formatDateTime(oldest.timestamp)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onPlayNote(oldest)}
          className="inline-flex items-center justify-center gap-1.5 w-full py-1.5 px-3 rounded-lg bg-[var(--vv-surface-muted)] hover:bg-teal-600/15 text-xs font-medium transition-colors"
        >
          <Play className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
          Listen to First Memory
        </button>
      </div>

      {/* Card 2: Spotlight Memory (This Month / Favorite / Longest) */}
      {spotlight ? (
        <div className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] p-4 flex flex-col justify-between gap-3 relative overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-teal-600/70 via-teal-400/30 to-transparent"
          />
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-wider text-teal-700 dark:text-teal-400">
              <span className="inline-flex items-center gap-1.5">
                <CalendarHeart className="h-3.5 w-3.5" aria-hidden="true" />
                {spotlightLabel}
              </span>
              {spotlight.durationSeconds !== null && (
                <span className="font-mono tabular-nums normal-case tracking-normal text-[var(--vv-text-muted)]">
                  {formatDuration(spotlight.durationSeconds)}
                </span>
              )}
            </div>
            <p className="font-editorial text-base font-semibold truncate">
              {spotlight.title ?? spotlight.sender ?? "Unknown sender"}
            </p>
            <p className="text-xs text-[var(--vv-text-muted)] truncate">
              {spotlight.conversationTitle ?? "Unknown conversation"} ·{" "}
              {formatDateTime(spotlight.timestamp)}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onPlayNote(spotlight)}
            className="inline-flex items-center justify-center gap-1.5 w-full py-1.5 px-3 rounded-lg bg-[var(--vv-surface-muted)] hover:bg-teal-600/15 text-xs font-medium transition-colors"
          >
            <Play className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
            Replay Memory
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] p-4 flex flex-col justify-center gap-1">
          <p className="font-editorial text-base font-semibold">
            Quiet Vault
          </p>
          <p className="text-xs text-[var(--vv-text-muted)]">
            Star your favorite recordings to keep meaningful moments close.
          </p>
        </div>
      )}

      {/* Card 3: Listening Vault Journey */}
      <div className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] p-4 flex flex-col justify-between gap-3 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-teal-600/50 via-amber-500/50 to-transparent"
        />
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--vv-text-muted)]">
            <Disc3 className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
            Your Voice Archive
          </div>
          <p className="font-editorial text-base font-semibold">
            That voice note isn&apos;t lost anymore.
          </p>
          <p className="text-xs text-[var(--vv-text-muted)] tabular-nums">
            {notes.length} {notes.length === 1 ? "recording" : "recordings"} across{" "}
            {conversationCount}{" "}
            {conversationCount === 1 ? "chat" : "chats"}
            {totalSeconds > 0 ? ` · ${formatDuration(totalSeconds)} saved` : ""}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onPlayChronological(oldest)}
          className="inline-flex items-center justify-center gap-1.5 w-full py-1.5 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-medium transition-colors"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          Listen From Oldest
        </button>
      </div>
    </section>
  );
}
