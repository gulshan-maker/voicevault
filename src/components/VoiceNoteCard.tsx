"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  FileAudio,
  FileText,
  Heart,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  Share2,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { canShareAudioFiles } from "@/lib/audio/converter";
import {
  audioPlayerEngine,
  useTrackPlaybackStatus,
} from "@/lib/audio/playerStore";
import {
  formatBytes,
  formatDateTime,
  formatDuration,
  formatRelativeMemoryAge,
} from "@/lib/formatters";
import { WaveformScrubber } from "./WaveformScrubber";
import type { VoiceNote } from "@/types/archive";

interface VoiceNoteCardProps {
  note: VoiceNote;
  isPlaying?: boolean;
  isCurrentTrack?: boolean;
  compact?: boolean;
  selected: boolean;
  convertingMp3: boolean;
  transcribing: boolean;
  transcriptionEnabled: boolean;
  onToggleSelect: (id: string) => void;
  onPlayPause: (note: VoiceNote) => void;
  onSeekRatio?: (note: VoiceNote, ratio: number) => void;
  onDownloadOriginal: (note: VoiceNote) => void;
  onDownloadMp3: (note: VoiceNote) => void;
  onShare?: (note: VoiceNote) => void;
  onToggleFavorite: (id: string) => void;
  onRename: (id: string, title: string | null) => void;
  onUpdateNotes: (id: string, notes: string) => void;
  onAddTag: (id: string, tag: string) => void;
  onRemoveTag: (id: string, tag: string) => void;
  onTranscribe: (note: VoiceNote) => void;
  onDeleteTranscript: (id: string) => void;
  onDeleteNote: (note: VoiceNote) => void;
}

export const VoiceNoteCard = React.memo(function VoiceNoteCard({
  note,
  isPlaying: isPlayingProp,
  isCurrentTrack: isCurrentTrackProp,
  compact = false,
  selected,
  convertingMp3,
  transcribing,
  transcriptionEnabled,
  onToggleSelect,
  onPlayPause,
  onSeekRatio,
  onDownloadOriginal,
  onDownloadMp3,
  onShare,
  onToggleFavorite,
  onRename,
  onUpdateNotes,
  onAddTag,
  onRemoveTag,
  onTranscribe,
  onDeleteTranscript,
  onDeleteNote,
}: VoiceNoteCardProps) {
  const storeStatus = useTrackPlaybackStatus(note.id);
  const isCurrentTrack =
    isCurrentTrackProp !== undefined ? isCurrentTrackProp : storeStatus.isCurrent;
  const isPlaying =
    isPlayingProp !== undefined ? isPlayingProp : storeStatus.isPlaying;
  const isLoading = storeStatus.isLoading;

  const [expanded, setExpanded] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(note.title ?? "");
  const [notesDraft, setNotesDraft] = useState(note.notes);
  const [tagDraft, setTagDraft] = useState("");
  const [liveTime, setLiveTime] = useState<{
    elapsed: number;
    duration: number;
  } | null>(null);
  const [canNativeShare, setCanNativeShare] = useState(false);

  useEffect(() => {
    setCanNativeShare(Boolean(onShare && canShareAudioFiles()));
  }, [onShare]);

  const senderDisplay = note.sender ?? "Unknown sender";
  const conversationDisplay = note.conversationTitle ?? "Unknown conversation";
  const isVoiceMessage = note.classification === "voice_message";
  const relativeAge = formatRelativeMemoryAge(note.timestamp);

  const handlePreload = useCallback(() => {
    void audioPlayerEngine.preloadNote(note);
  }, [note]);

  const handleWaveformSeek = useCallback(
    (ratio: number) => {
      if (onSeekRatio) {
        onSeekRatio(note, ratio);
      } else {
        void audioPlayerEngine.seekAndPlayNote(note, ratio);
      }
    },
    [note, onSeekRatio]
  );

  const handleTimeTextUpdate = useCallback(
    (elapsed: number, duration: number) => {
      setLiveTime((prev) =>
        prev && prev.elapsed === elapsed && prev.duration === duration
          ? prev
          : { elapsed, duration }
      );
    },
    []
  );

  const commitTitle = () => {
    const trimmed = titleDraft.trim();
    onRename(note.id, trimmed.length > 0 ? trimmed : null);
    setEditingTitle(false);
  };

  const commitTag = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tagDraft.trim();
    if (!cleaned) return;
    onAddTag(note.id, cleaned);
    setTagDraft("");
  };

  return (
    <article
      data-note-id={note.id}
      onPointerEnter={handlePreload}
      onFocus={handlePreload}
      className={`rounded-xl border transition-shadow bg-[var(--vv-surface)] ${
        isCurrentTrack
          ? "border-teal-600/70 border-l-4 border-l-teal-600 dark:border-l-teal-400 bg-teal-600/[0.03] shadow-sm"
          : "border-[var(--vv-border)] hover:border-slate-300 dark:hover:border-slate-700"
      }`}
    >
      <div className={compact ? "p-3 space-y-2.5" : "p-4 space-y-3"}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          {/* Left: Selection, Icon & Metadata */}
          <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggleSelect(note.id)}
              aria-label={`Select ${note.title ?? note.originalFilename}`}
              className="mt-1 sm:mt-0 h-4 w-4 rounded border-[var(--vv-border)] text-teal-700 focus:ring-teal-600 shrink-0"
            />

            <button
              type="button"
              onClick={() => onPlayPause(note)}
              aria-label={
                isCurrentTrack && isPlaying
                  ? `Pause ${senderDisplay}`
                  : `Play ${senderDisplay}`
              }
              className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 transition-transform active:scale-95 ${
                isCurrentTrack && isPlaying
                  ? "bg-teal-700 text-white shadow-sm"
                  : isCurrentTrack
                  ? "bg-teal-600/20 text-teal-800 dark:text-teal-200 ring-1 ring-teal-600/40"
                  : isVoiceMessage
                  ? "bg-teal-600/12 text-teal-700 dark:text-teal-300 hover:bg-teal-600/20"
                  : "bg-[var(--vv-surface-muted)] text-[var(--vv-text-muted)] hover:bg-teal-600/15"
              }`}
              title={isVoiceMessage ? "Voice message" : "Audio file"}
            >
              {isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : isCurrentTrack && isPlaying ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : isCurrentTrack ? (
                <Play className="h-4 w-4 ml-0.5" aria-hidden="true" />
              ) : isVoiceMessage ? (
                <Mic className="h-4 w-4" aria-hidden="true" />
              ) : (
                <FileAudio className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {editingTitle ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={titleDraft}
                      onChange={(e) => setTitleDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitTitle();
                        if (e.key === "Escape") setEditingTitle(false);
                      }}
                      placeholder={note.originalFilename}
                      aria-label="Custom recording title"
                      className="h-7 px-2 rounded border border-[var(--vv-border)] bg-[var(--vv-bg)] text-sm"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={commitTitle}
                      aria-label="Save title"
                      className="p-1 rounded bg-teal-700 text-white"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <h3 className="font-editorial font-semibold text-base truncate">
                    {note.title ? note.title : senderDisplay}
                  </h3>
                )}

                {isCurrentTrack && isPlaying && (
                  <span
                    className="inline-flex items-end gap-0.5 h-3.5 px-1.5 py-0.5 rounded bg-teal-600/15 text-teal-700 dark:text-teal-300"
                    aria-label="Now playing"
                  >
                    <span className="w-0.5 h-full bg-current rounded-full origin-bottom vv-eq-bar-1" />
                    <span className="w-0.5 h-full bg-current rounded-full origin-bottom vv-eq-bar-2" />
                    <span className="w-0.5 h-full bg-current rounded-full origin-bottom vv-eq-bar-3" />
                  </span>
                )}

                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-[var(--vv-surface-muted)] text-[var(--vv-text-muted)]">
                  {isVoiceMessage ? "Voice message" : "Audio file"}
                </span>

                {note.platform && (
                  <span
                    className={`inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium ${
                      note.platform === "snapchat"
                        ? "bg-amber-500/14 text-amber-800 dark:text-amber-300"
                        : "bg-teal-600/12 text-teal-800 dark:text-teal-300"
                    }`}
                  >
                    {note.platform === "snapchat" ? "Snapchat" : "Instagram"}
                  </span>
                )}

                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-mono uppercase bg-[var(--vv-surface-muted)] text-[var(--vv-text-muted)]">
                  {note.detectedFormat}
                </span>

                {note.extensionMismatch && (
                  <span
                    className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300"
                    title="Detected audio container differs from file extension"
                  >
                    Format mismatch
                  </span>
                )}
              </div>

              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[var(--vv-text-muted)]">
                {note.title && (
                  <>
                    <span>Sender: {senderDisplay}</span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span>Chat: {conversationDisplay}</span>
                <span aria-hidden="true">·</span>
                <span>{formatDateTime(note.timestamp)}</span>
                {relativeAge && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[11px]">
                    {relativeAge}
                  </span>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums font-medium text-[var(--vv-text)]">
                  {isCurrentTrack && liveTime
                    ? `${formatDuration(liveTime.elapsed)} / ${formatDuration(
                        liveTime.duration || note.durationSeconds
                      )}`
                    : formatDuration(note.durationSeconds)}
                </span>
                {!compact && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {formatBytes(note.sizeBytes)}
                    </span>
                  </>
                )}
              </div>

              {note.tags.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {note.tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-teal-600/10 text-teal-800 dark:text-teal-300"
                    >
                      #{tag}
                      <button
                        type="button"
                        onClick={() => onRemoveTag(note.id, tag)}
                        aria-label={`Remove tag ${tag}`}
                        className="hover:text-red-500"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Primary Controls */}
          <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
            <button
              type="button"
              onClick={() => onPlayPause(note)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold active:scale-95 transition-transform duration-75 ${
                isCurrentTrack && isPlaying
                  ? "bg-teal-700 text-white shadow-xs"
                  : isCurrentTrack
                  ? "bg-teal-600/15 text-teal-800 dark:text-teal-200 ring-1 ring-teal-600/35"
                  : "bg-[var(--vv-surface-muted)] hover:bg-teal-600/15 text-[var(--vv-text)]"
              }`}
            >
              {isLoading ? (
                <>
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  Loading
                </>
              ) : isCurrentTrack && isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  Play
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => onDownloadOriginal(note)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--vv-border)] hover:bg-[var(--vv-surface-muted)] text-xs font-medium"
              title={`Download original (${note.originalFilename})`}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span className={compact ? "hidden md:inline" : ""}>
                Download
              </span>
            </button>

            {note.detectedFormat !== "mp3" && (
              <button
                type="button"
                onClick={() => onDownloadMp3(note)}
                disabled={convertingMp3}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--vv-border)] hover:bg-[var(--vv-surface-muted)] disabled:opacity-50 text-xs font-medium"
                title="Download converted copy as MP3"
              >
                {convertingMp3 ? "Converting..." : "MP3"}
              </button>
            )}

            {canNativeShare && onShare && (
              <button
                type="button"
                onClick={() => onShare(note)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--vv-border)] hover:bg-[var(--vv-surface-muted)] text-xs font-medium"
                title="Share recording using device Share Sheet"
              >
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Share</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onToggleFavorite(note.id)}
              aria-label={note.favorite ? "Remove from favorites" : "Favorite"}
              aria-pressed={note.favorite}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium ${
                note.favorite
                  ? "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300"
                  : "border-[var(--vv-border)] hover:bg-[var(--vv-surface-muted)] text-[var(--vv-text-muted)]"
              }`}
            >
              <Heart
                className={`h-3.5 w-3.5 ${note.favorite ? "fill-current" : ""}`}
                aria-hidden="true"
              />
              <span className="hidden md:inline">Favorite</span>
            </button>

            {note.transcript && (
              <button
                type="button"
                onClick={() => setShowTranscript((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--vv-border)] hover:bg-[var(--vv-surface-muted)] text-xs font-medium"
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                {showTranscript ? "Hide transcript" : "Show transcript"}
              </button>
            )}

            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              aria-label="More actions and details"
              className="p-1.5 rounded-lg border border-[var(--vv-border)] hover:bg-[var(--vv-surface-muted)] text-[var(--vv-text-muted)]"
            >
              {expanded ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Inline Interactive Waveform Bar */}
        {!compact && (
          <div className="pl-7 sm:pl-13 pr-1">
            <WaveformScrubber
              noteId={note.id}
              durationSeconds={note.durationSeconds}
              isCurrent={isCurrentTrack}
              isPlaying={isPlaying}
              height="sm"
              onSeekRatio={handleWaveformSeek}
              onTimeTextUpdate={handleTimeTextUpdate}
            />
          </div>
        )}
      </div>

      {/* Inline Transcript Panel */}
      {showTranscript && note.transcript && (
        <div className="px-4 pb-4 pt-2 border-t border-[var(--vv-border)] bg-[var(--vv-surface-muted)]/40">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--vv-text-muted)] mb-1.5">
            <span>
              Transcript · Provider: {note.transcript.provider}
              {note.transcript.language ? ` · ${note.transcript.language}` : ""}
              {note.transcript.confidence !== null
                ? ` · ${Math.round(note.transcript.confidence * 100)}% confidence`
                : ""}
            </span>
            <button
              type="button"
              onClick={() => onDeleteTranscript(note.id)}
              className="text-red-600 dark:text-red-400 hover:underline"
            >
              Delete transcript
            </button>
          </div>
          <p className="text-sm leading-relaxed whitespace-pre-wrap">
            {note.transcript.transcript}
          </p>
        </div>
      )}

      {/* Expanded Metadata, Notes & Organization */}
      {expanded && (
        <div className="px-4 py-3.5 border-t border-[var(--vv-border)] bg-[var(--vv-surface-muted)]/30 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--vv-text-muted)]">
            <div className="space-y-0.5">
              <p>
                Original file:{" "}
                <span className="font-mono text-[var(--vv-text)]">
                  {note.originalFilename}
                </span>{" "}
                ({note.mimeType})
              </p>
              <p className="truncate max-w-xl" title={note.archivePath}>
                Archive path: <span className="font-mono">{note.archivePath}</span>
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setTitleDraft(note.title ?? "");
                  setEditingTitle(true);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--vv-border)] bg-[var(--vv-surface)] hover:bg-[var(--vv-surface-muted)] text-[var(--vv-text)] font-medium"
              >
                Rename
              </button>

              {transcriptionEnabled && !note.transcript && (
                <button
                  type="button"
                  onClick={() => onTranscribe(note)}
                  disabled={transcribing}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-teal-600/30 bg-teal-600/10 text-teal-800 dark:text-teal-300 font-medium disabled:opacity-50"
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  {transcribing ? "Transcribing..." : "Transcribe"}
                </button>
              )}

              <button
                type="button"
                onClick={() => onDeleteNote(note)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 font-medium"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                Remove from index
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[var(--vv-text-muted)] mb-1">
                Personal notes
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  onBlur={() => {
                    if (notesDraft !== note.notes) {
                      onUpdateNotes(note.id, notesDraft);
                    }
                  }}
                  placeholder="Add a personal note..."
                  className="flex-1 h-8 px-2.5 rounded-md border border-[var(--vv-border)] bg-[var(--vv-surface)] text-xs"
                />
                {notesDraft !== note.notes && (
                  <button
                    type="button"
                    onClick={() => onUpdateNotes(note.id, notesDraft)}
                    className="px-2.5 h-8 rounded-md bg-teal-700 text-white font-medium"
                  >
                    Save
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block font-medium text-[var(--vv-text-muted)] mb-1">
                Add tag
              </label>
              <form onSubmit={commitTag} className="flex gap-2">
                <input
                  type="text"
                  value={tagDraft}
                  onChange={(e) => setTagDraft(e.target.value)}
                  placeholder="e.g. family, birthday, trip"
                  className="flex-1 h-8 px-2.5 rounded-md border border-[var(--vv-border)] bg-[var(--vv-surface)] text-xs"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-2.5 h-8 rounded-md border border-[var(--vv-border)] bg-[var(--vv-surface)] hover:bg-[var(--vv-surface-muted)] font-medium"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  Add
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </article>
  );
});
