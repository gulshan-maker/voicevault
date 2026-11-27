"use client";

import React, { useState } from "react";
import { ChevronDown, Filter, Search, SlidersHorizontal, X } from "lucide-react";
import type {
  DurationFilter,
  SearchFilters,
  SortOption,
  SourcePlatform,
} from "@/types/archive";

const SORT_LABELS: Record<SortOption, string> = {
  newest: "Newest",
  oldest: "Oldest",
  longest: "Longest",
  shortest: "Shortest",
  sender: "Sender",
};

interface SearchFilterBarProps {
  filters: SearchFilters;
  onChange: (next: SearchFilters) => void;
  availableSenders: string[];
  availableConversations: Array<{ id: string; title: string }>;
  availableFormats: string[];
  hasAnyTranscripts: boolean;
  totalMatching: number;
  totalNotes: number;
}

export function SearchFilterBar({
  filters,
  onChange,
  availableSenders,
  availableConversations,
  availableFormats,
  hasAnyTranscripts,
  totalMatching,
  totalNotes,
}: SearchFilterBarProps) {
  const [filtersExpanded, setFiltersExpanded] = useState(false);

  const activeFilterCount = [
    Boolean(filters.platform),
    filters.person !== "",
    filters.conversation !== "",
    filters.dateFrom !== "",
    filters.dateTo !== "",
    filters.duration !== "all",
    filters.favoriteOnly,
    filters.transcriptFilter !== "all",
    filters.format !== "",
  ].filter(Boolean).length;

  const resetFilters = () => {
    onChange({
      ...filters,
      query: "",
      platform: "",
      person: "",
      conversation: "",
      dateFrom: "",
      dateTo: "",
      duration: "all",
      favoriteOnly: false,
      transcriptFilter: "all",
      format: "",
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search
            className="h-4 w-4 text-[var(--vv-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={filters.query}
            onChange={(e) => onChange({ ...filters, query: e.target.value })}
            placeholder="Search voice notes..."
            aria-label="Search voice notes"
            className="w-full h-10 pl-9 pr-9 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-surface)] text-sm placeholder:text-[var(--vv-text-muted)] focus:outline-none focus:ring-2 focus:ring-teal-600/40"
          />
          {filters.query && (
            <button
              type="button"
              onClick={() => onChange({ ...filters, query: "" })}
              aria-label="Clear search query"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--vv-text-muted)] hover:text-[var(--vv-text)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFiltersExpanded((v) => !v)}
            aria-expanded={filtersExpanded}
            className={`inline-flex items-center gap-2 h-10 px-3.5 rounded-lg border text-sm font-medium transition-colors ${
              filtersExpanded || activeFilterCount > 0
                ? "border-teal-600/40 bg-teal-600/10 text-teal-800 dark:text-teal-300"
                : "border-[var(--vv-border)] bg-[var(--vv-surface)] hover:bg-[var(--vv-surface-muted)]"
            }`}
          >
            <Filter className="h-4 w-4" aria-hidden="true" />
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="px-1.5 py-0.5 text-xs rounded-full bg-teal-700 text-white tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </button>

          <div className="relative inline-flex items-center h-10 px-3 gap-2 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-surface)] hover:bg-[var(--vv-surface-muted)] text-sm font-medium focus-within:ring-2 focus-within:ring-teal-600/40 shrink-0">
            <SlidersHorizontal
              className="h-3.5 w-3.5 text-[var(--vv-text-muted)] shrink-0"
              aria-hidden="true"
            />
            <span className="whitespace-nowrap">{SORT_LABELS[filters.sort]}</span>
            <ChevronDown
              className="h-3.5 w-3.5 text-[var(--vv-text-muted)] shrink-0"
              aria-hidden="true"
            />
            <select
              aria-label="Sort voice notes"
              value={filters.sort}
              onChange={(e) =>
                onChange({ ...filters, sort: e.target.value as SortOption })
              }
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            >
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="longest">Longest</option>
              <option value="shortest">Shortest</option>
              <option value="sender">Sender</option>
            </select>
          </div>
        </div>
      </div>

      {filtersExpanded && (
        <div className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--vv-text-muted)] mb-1">
                Person
              </label>
              <select
                value={filters.person}
                onChange={(e) =>
                  onChange({ ...filters, person: e.target.value })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-bg)] text-sm"
              >
                <option value="">All senders</option>
                <option value="__unknown__">Unknown sender</option>
                {availableSenders.map((sender) => (
                  <option key={sender} value={sender}>
                    {sender}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--vv-text-muted)] mb-1">
                Conversation
              </label>
              <select
                value={filters.conversation}
                onChange={(e) =>
                  onChange({ ...filters, conversation: e.target.value })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-bg)] text-sm"
              >
                <option value="">All conversations</option>
                <option value="__unknown__">Unknown conversation</option>
                {availableConversations.map((conv) => (
                  <option key={conv.id} value={conv.id}>
                    {conv.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--vv-text-muted)] mb-1">
                Duration
              </label>
              <select
                value={filters.duration}
                onChange={(e) =>
                  onChange({
                    ...filters,
                    duration: e.target.value as DurationFilter,
                  })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-bg)] text-sm"
              >
                <option value="all">Any duration</option>
                <option value="under_15s">Under 15s</option>
                <option value="15s_to_1m">15s – 1m</option>
                <option value="1m_to_5m">1m – 5m</option>
                <option value="over_5m">Over 5m</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--vv-text-muted)] mb-1">
                Audio format
              </label>
              <select
                value={filters.format}
                onChange={(e) =>
                  onChange({ ...filters, format: e.target.value })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-bg)] text-sm"
              >
                <option value="">All formats</option>
                {availableFormats.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {fmt.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--vv-text-muted)] mb-1">
                Date from
              </label>
              <input
                type="date"
                value={filters.dateFrom}
                onChange={(e) =>
                  onChange({ ...filters, dateFrom: e.target.value })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-bg)] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--vv-text-muted)] mb-1">
                Date to
              </label>
              <input
                type="date"
                value={filters.dateTo}
                onChange={(e) =>
                  onChange({ ...filters, dateTo: e.target.value })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-bg)] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--vv-text-muted)] mb-1">
                Transcript
              </label>
              <select
                value={filters.transcriptFilter}
                onChange={(e) =>
                  onChange({
                    ...filters,
                    transcriptFilter: e.target.value as
                      | "all"
                      | "has_transcript"
                      | "no_transcript",
                  })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-bg)] text-sm"
              >
                <option value="all">All</option>
                <option value="has_transcript" disabled={!hasAnyTranscripts}>
                  Has transcript{!hasAnyTranscripts ? " (none yet)" : ""}
                </option>
                <option value="no_transcript">No transcript</option>
              </select>
            </div>

            <div className="flex items-end justify-between gap-3 pb-1">
              <div className="flex-1">
                <label className="block text-xs font-medium text-[var(--vv-text-muted)] mb-1">
                  Source app
                </label>
                <select
                  value={filters.platform ?? ""}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      platform: e.target.value as SourcePlatform | "",
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-bg)] text-sm"
                >
                  <option value="">All apps</option>
                  <option value="instagram">Instagram</option>
                  <option value="snapchat">Snapchat</option>
                </select>
              </div>

              <label className="inline-flex items-center gap-2 text-sm cursor-pointer select-none h-9">
                <input
                  type="checkbox"
                  checked={filters.favoriteOnly}
                  onChange={(e) =>
                    onChange({ ...filters, favoriteOnly: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-[var(--vv-border)] text-teal-700 focus:ring-teal-600"
                />
                <span>Favorites</span>
              </label>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[var(--vv-border)] text-xs text-[var(--vv-text-muted)]">
            <span className="tabular-nums">
              Showing {totalMatching} of {totalNotes} voice notes
              {!hasAnyTranscripts &&
                " · Transcript search inactive until recordings are transcribed"}
            </span>
            {(activeFilterCount > 0 || filters.query) && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-teal-700 dark:text-teal-400 hover:underline font-medium"
              >
                Reset all filters
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
