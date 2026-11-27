"use client";

import React from "react";
import { ArrowRight, MessageSquare, Mic, Users } from "lucide-react";
import { formatDateTime } from "@/lib/formatters";
import type { Conversation, VoiceNote } from "@/types/archive";

interface ConversationListViewProps {
  conversations: Conversation[];
  voiceNotes: VoiceNote[];
  onSelectConversation: (conversationId: string) => void;
}

export function ConversationListView({
  conversations,
  voiceNotes,
  onSelectConversation,
}: ConversationListViewProps) {
  if (conversations.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--vv-border)] bg-[var(--vv-surface)] p-10 text-center">
        <MessageSquare
          className="h-8 w-8 mx-auto text-[var(--vv-text-muted)] mb-3"
          aria-hidden="true"
        />
        <h2 className="text-base font-semibold">No conversations found</h2>
        <p className="mt-1 text-sm text-[var(--vv-text-muted)]">
          Import a compatible Instagram or Snapchat archive to browse voice
          notes by conversation.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
      {conversations.map((conv) => {
        const notesInConv = voiceNotes.filter(
          (n) => n.conversationId === conv.id
        );
        const latestTimestamp = notesInConv.reduce<number | null>(
          (acc, n) => {
            if (!n.timestamp) return acc;
            return acc === null || n.timestamp > acc ? n.timestamp : acc;
          },
          null
        );

        return (
          <button
            key={conv.id}
            type="button"
            onClick={() => onSelectConversation(conv.id)}
            className="text-left rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] hover:border-teal-600/50 p-4 transition-colors flex items-start justify-between gap-3 group"
          >
            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center gap-2">
                <MessageSquare
                  className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0"
                  aria-hidden="true"
                />
                <h3 className="font-semibold text-base truncate">
                  {conv.title || "Unknown conversation"}
                </h3>
                {conv.platform && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${
                      conv.platform === "snapchat"
                        ? "bg-amber-500/14 text-amber-800 dark:text-amber-300"
                        : "bg-teal-600/12 text-teal-800 dark:text-teal-300"
                    }`}
                  >
                    {conv.platform === "snapchat" ? "Snapchat" : "Instagram"}
                  </span>
                )}
              </div>

              {conv.participants.length > 0 && (
                <p className="text-xs text-[var(--vv-text-muted)] flex items-center gap-1.5 truncate">
                  <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {conv.participants.join(", ")}
                  </span>
                </p>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-[var(--vv-text-muted)] tabular-nums">
                <span className="inline-flex items-center gap-1 font-medium text-[var(--vv-text)]">
                  <Mic
                    className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400"
                    aria-hidden="true"
                  />
                  {notesInConv.length} voice{" "}
                  {notesInConv.length === 1 ? "note" : "notes"}
                </span>
                <span>{conv.messages.length} parsed messages</span>
                {latestTimestamp && (
                  <span>Latest: {formatDateTime(latestTimestamp)}</span>
                )}
              </div>
            </div>

            <ArrowRight
              className="h-4 w-4 text-[var(--vv-text-muted)] group-hover:text-teal-700 dark:group-hover:text-teal-300 shrink-0 mt-1 transition-colors"
              aria-hidden="true"
            />
          </button>
        );
      })}
    </div>
  );
}
