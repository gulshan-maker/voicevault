"use client";

import React, { useState } from "react";
import {
  Check,
  Download,
  FileWarning,
  Pause,
  Play,
  Sliders,
} from "lucide-react";
import { formatBytes, formatDateTime, formatDuration } from "@/lib/formatters";
import type { Conversation, VoiceNote } from "@/types/archive";

interface UnmatchedAudioViewProps {
  notes: VoiceNote[];
  conversations: Conversation[];
  currentTrackId: string | null;
  isPlaying: boolean;
  onPlayPause: (note: VoiceNote) => void;
  onDownloadOriginal: (note: VoiceNote) => void;
  onAssignMetadata: (
    noteId: string,
    assignment: {
      conversationId: string | null;
      conversationTitle: string | null;
      sender: string | null;
      timestamp: number | null;
    }
  ) => void;
}

export function UnmatchedAudioView({
  notes,
  conversations,
  currentTrackId,
  isPlaying,
  onPlayPause,
  onDownloadOriginal,
  onAssignMetadata,
}: UnmatchedAudioViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedConvId, setSelectedConvId] = useState<string>("");
  const [customConvTitle, setCustomConvTitle] = useState<string>("");
  const [senderInput, setSenderInput] = useState<string>("");
  const [dateInput, setDateInput] = useState<string>("");

  const startEditing = (note: VoiceNote) => {
    setEditingId(note.id);
    setSelectedConvId(note.conversationId ?? "__custom__");
    setCustomConvTitle(
      note.conversationTitle ?? note.possibleConversationHint ?? ""
    );
    setSenderInput(note.sender ?? "");
    if (note.timestamp) {
      const d = new Date(note.timestamp);
      const localIso = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16);
      setDateInput(localIso);
    } else if (note.possibleDateHint) {
      const d = new Date(note.possibleDateHint);
      const localIso = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16);
      setDateInput(localIso);
    } else {
      setDateInput("");
    }
  };

  const handleSave = (noteId: string) => {
    let conversationId: string | null = null;
    let conversationTitle: string | null = null;

    if (selectedConvId && selectedConvId !== "__custom__") {
      const found = conversations.find((c) => c.id === selectedConvId);
      if (found) {
        conversationId = found.id;
        conversationTitle = found.title;
      }
    } else if (customConvTitle.trim()) {
      conversationId = `manual-${customConvTitle
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")}`;
      conversationTitle = customConvTitle.trim();
    }

    const sender = senderInput.trim() || null;
    let timestamp: number | null = null;
    if (dateInput) {
      const parsed = new Date(dateInput).getTime();
      if (Number.isFinite(parsed)) {
        timestamp = parsed;
      }
    }

    onAssignMetadata(noteId, {
      conversationId,
      conversationTitle,
      sender,
      timestamp,
    });
    setEditingId(null);
  };

  if (notes.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--vv-border)] bg-[var(--vv-surface)] p-10 text-center">
        <FileWarning
          className="h-8 w-8 mx-auto text-teal-700 dark:text-teal-400 mb-3"
          aria-hidden="true"
        />
        <h2 className="text-base font-semibold">No unmatched audio files</h2>
        <p className="mt-1 text-sm text-[var(--vv-text-muted)]">
          All discovered audio files in your archive have been matched or
          assigned.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
        <h2 className="font-semibold text-amber-900 dark:text-amber-200">
          Unmatched Audio
        </h2>
        <p className="mt-1 text-xs text-amber-900/80 dark:text-amber-200/80 leading-relaxed">
          VoiceVault never guesses missing metadata. These audio files could not
          be confidently linked to a message in your export. You can listen to
          them and manually assign a conversation, sender, or date.
        </p>
      </div>

      <div className="space-y-3">
        {notes.map((note) => {
          const isCurrent = currentTrackId === note.id;
          const isEditing = editingId === note.id;

          return (
            <div
              key={note.id}
              className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] p-4 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-mono text-sm font-medium truncate">
                      {note.originalFilename}
                    </h3>
                    <span className="px-1.5 py-0.5 rounded text-[11px] font-mono uppercase bg-[var(--vv-surface-muted)] text-[var(--vv-text-muted)]">
                      {note.detectedFormat}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-amber-500/15 text-amber-800 dark:text-amber-300">
                      {note.matchStatus === "partial"
                        ? "Partial metadata"
                        : "Unmatched"}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--vv-text-muted)] tabular-nums">
                    <span>Duration: {formatDuration(note.durationSeconds)}</span>
                    <span>Size: {formatBytes(note.sizeBytes)}</span>
                    <span>Sender: {note.sender ?? "Unknown sender"}</span>
                    <span>
                      Conversation:{" "}
                      {note.conversationTitle ?? "Unknown conversation"}
                    </span>
                  </div>

                  {(note.possibleConversationHint || note.possibleDateHint) && (
                    <p className="text-xs text-[var(--vv-text-muted)]">
                      Unverified export hints:{" "}
                      {note.possibleConversationHint
                        ? `possible conversation "${note.possibleConversationHint}"`
                        : ""}
                      {note.possibleConversationHint && note.possibleDateHint
                        ? " · "
                        : ""}
                      {note.possibleDateHint
                        ? `possible date ${formatDateTime(
                            note.possibleDateHint
                          )}`
                        : ""}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPlayPause(note)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--vv-surface-muted)] hover:bg-teal-600/15 text-xs font-medium"
                  >
                    {isCurrent && isPlaying ? (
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
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      isEditing ? setEditingId(null) : startEditing(note)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium"
                  >
                    <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                    {isEditing ? "Cancel" : "Assign metadata"}
                  </button>
                </div>
              </div>

              {isEditing && (
                <div className="pt-3 border-t border-[var(--vv-border)] grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block font-medium text-[var(--vv-text-muted)] mb-1">
                      Conversation
                    </label>
                    <select
                      value={selectedConvId}
                      onChange={(e) => setSelectedConvId(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-bg)] text-sm"
                    >
                      <option value="__custom__">Custom / New name...</option>
                      {conversations.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                    {selectedConvId === "__custom__" && (
                      <input
                        type="text"
                        value={customConvTitle}
                        onChange={(e) => setCustomConvTitle(e.target.value)}
                        placeholder="Enter conversation name"
                        className="mt-1.5 w-full h-8 px-2.5 rounded-md border border-[var(--vv-border)] bg-[var(--vv-bg)] text-xs"
                      />
                    )}
                  </div>

                  <div>
                    <label className="block font-medium text-[var(--vv-text-muted)] mb-1">
                      Sender
                    </label>
                    <input
                      type="text"
                      value={senderInput}
                      onChange={(e) => setSenderInput(e.target.value)}
                      placeholder="Sender name (optional)"
                      className="w-full h-9 px-2.5 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-bg)] text-sm"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-[var(--vv-text-muted)] mb-1">
                      Date &amp; time
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="datetime-local"
                        value={dateInput}
                        onChange={(e) => setDateInput(e.target.value)}
                        className="flex-1 h-9 px-2.5 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-bg)] text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleSave(note.id)}
                        className="inline-flex items-center gap-1 px-3 h-9 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-medium"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Save
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
