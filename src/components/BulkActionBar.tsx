"use client";

import React, { useState } from "react";
import {
  Archive,
  Download,
  Heart,
  Tag,
  Trash2,
  X,
} from "lucide-react";

interface BulkActionBarProps {
  selectedCount: number;
  totalVisibleCount: number;
  onSelectAllVisible: () => void;
  onClearSelection: () => void;
  onDownloadSelected: () => void;
  onDownloadZip: () => void;
  onBulkFavorite: () => void;
  onBulkAddTag: (tag: string) => void;
  onBulkDelete: () => void;
}

export function BulkActionBar({
  selectedCount,
  totalVisibleCount,
  onSelectAllVisible,
  onClearSelection,
  onDownloadSelected,
  onDownloadZip,
  onBulkFavorite,
  onBulkAddTag,
  onBulkDelete,
}: BulkActionBarProps) {
  const [tagInputOpen, setTagInputOpen] = useState(false);
  const [tagValue, setTagValue] = useState("");

  if (selectedCount === 0) return null;

  const submitTag = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tagValue.trim();
    if (!cleaned) return;
    onBulkAddTag(cleaned);
    setTagValue("");
    setTagInputOpen(false);
  };

  return (
    <div className="rounded-xl border border-teal-600/35 bg-teal-600/10 p-3 flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex items-center gap-3 text-sm">
        <span className="font-semibold tabular-nums">
          {selectedCount} selected
        </span>
        {selectedCount < totalVisibleCount && (
          <button
            type="button"
            onClick={onSelectAllVisible}
            className="text-xs font-medium text-teal-800 dark:text-teal-300 hover:underline"
          >
            Select all {totalVisibleCount} visible
          </button>
        )}
        <button
          type="button"
          onClick={onClearSelection}
          className="inline-flex items-center gap-1 text-xs text-[var(--vv-text-muted)] hover:text-[var(--vv-text)]"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          Clear
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onDownloadSelected}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-surface)] hover:bg-[var(--vv-surface-muted)] text-xs font-medium"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Download selected
        </button>

        <button
          type="button"
          onClick={onDownloadZip}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium"
        >
          <Archive className="h-3.5 w-3.5" aria-hidden="true" />
          Download as ZIP
        </button>

        <button
          type="button"
          onClick={onBulkFavorite}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-surface)] hover:bg-[var(--vv-surface-muted)] text-xs font-medium"
        >
          <Heart className="h-3.5 w-3.5" aria-hidden="true" />
          Favorite
        </button>

        {tagInputOpen ? (
          <form onSubmit={submitTag} className="inline-flex items-center gap-1.5">
            <input
              type="text"
              value={tagValue}
              onChange={(e) => setTagValue(e.target.value)}
              placeholder="Tag name"
              aria-label="Bulk tag name"
              className="h-8 px-2.5 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-surface)] text-xs w-28"
              autoFocus
            />
            <button
              type="submit"
              className="h-8 px-2.5 rounded-lg bg-teal-700 text-white text-xs font-medium"
            >
              Apply
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setTagInputOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-surface)] hover:bg-[var(--vv-surface-muted)] text-xs font-medium"
          >
            <Tag className="h-3.5 w-3.5" aria-hidden="true" />
            Add tag
          </button>
        )}

        <button
          type="button"
          onClick={onBulkDelete}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-500/30 bg-[var(--vv-surface)] text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs font-medium"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          Delete from index
        </button>
      </div>
    </div>
  );
}
