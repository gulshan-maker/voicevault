import { formatDateTime, formatIsoDate } from "@/lib/formatters";
import type { SearchFilters, VoiceNote } from "@/types/archive";

export const DEFAULT_SEARCH_FILTERS: SearchFilters = {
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
  sort: "newest",
};

function matchesDuration(
  durationSeconds: number | null,
  filter: SearchFilters["duration"]
): boolean {
  if (filter === "all") return true;
  if (durationSeconds === null || !Number.isFinite(durationSeconds)) {
    return false;
  }
  switch (filter) {
    case "under_15s":
      return durationSeconds < 15;
    case "15s_to_1m":
      return durationSeconds >= 15 && durationSeconds <= 60;
    case "1m_to_5m":
      return durationSeconds > 60 && durationSeconds <= 300;
    case "over_5m":
      return durationSeconds > 300;
    default:
      return true;
  }
}

export function matchesSearchQuery(note: VoiceNote, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  const searchableParts: string[] = [
    note.sender ?? "Unknown sender",
    note.conversationTitle ?? "Unknown conversation",
    note.platform ?? "",
    note.originalFilename,
    note.title ?? "",
    note.notes ?? "",
    ...note.tags,
  ];

  if (note.timestamp) {
    searchableParts.push(formatIsoDate(note.timestamp));
    searchableParts.push(formatDateTime(note.timestamp));
  }

  // Only include transcript text when a real transcript exists
  if (note.transcript && note.transcript.transcript) {
    searchableParts.push(note.transcript.transcript);
  }

  const haystack = searchableParts.join(" ").toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

export function filterAndSortVoiceNotes(
  notes: VoiceNote[],
  filters: SearchFilters
): VoiceNote[] {
  const fromMs = filters.dateFrom
    ? Date.parse(`${filters.dateFrom}T00:00:00.000Z`)
    : null;
  const toMs = filters.dateTo
    ? Date.parse(`${filters.dateTo}T23:59:59.999Z`)
    : null;

  const filtered = notes.filter((note) => {
    if (!matchesSearchQuery(note, filters.query)) return false;

    if (filters.platform && note.platform !== filters.platform) {
      return false;
    }

    if (filters.person === "__unknown__") {
      if (note.sender !== null) return false;
    } else if (filters.person && note.sender !== filters.person) {
      return false;
    }

    if (filters.conversation === "__unknown__") {
      if (note.conversationId !== null) return false;
    } else if (
      filters.conversation &&
      note.conversationId !== filters.conversation
    ) {
      return false;
    }

    if (fromMs !== null && Number.isFinite(fromMs)) {
      if (note.timestamp === null || note.timestamp < fromMs) return false;
    }
    if (toMs !== null && Number.isFinite(toMs)) {
      if (note.timestamp === null || note.timestamp > toMs) return false;
    }

    if (!matchesDuration(note.durationSeconds, filters.duration)) {
      return false;
    }

    if (filters.favoriteOnly && !note.favorite) {
      return false;
    }

    if (filters.transcriptFilter === "has_transcript" && !note.transcript) {
      return false;
    }
    if (filters.transcriptFilter === "no_transcript" && note.transcript) {
      return false;
    }

    if (filters.format && note.detectedFormat !== filters.format) {
      return false;
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (filters.sort) {
      case "newest": {
        const ta = a.timestamp ?? -1;
        const tb = b.timestamp ?? -1;
        if (ta !== tb) return tb - ta;
        return a.originalFilename.localeCompare(b.originalFilename);
      }
      case "oldest": {
        const ta = a.timestamp ?? Number.MAX_SAFE_INTEGER;
        const tb = b.timestamp ?? Number.MAX_SAFE_INTEGER;
        if (ta !== tb) return ta - tb;
        return a.originalFilename.localeCompare(b.originalFilename);
      }
      case "longest": {
        const da = a.durationSeconds ?? -1;
        const db = b.durationSeconds ?? -1;
        if (da !== db) return db - da;
        return (b.timestamp ?? 0) - (a.timestamp ?? 0);
      }
      case "shortest": {
        const da = a.durationSeconds ?? Number.MAX_SAFE_INTEGER;
        const db = b.durationSeconds ?? Number.MAX_SAFE_INTEGER;
        if (da !== db) return da - db;
        return (b.timestamp ?? 0) - (a.timestamp ?? 0);
      }
      case "sender": {
        const sa = (a.sender ?? "Unknown sender").toLowerCase();
        const sb = (b.sender ?? "Unknown sender").toLowerCase();
        const cmp = sa.localeCompare(sb);
        if (cmp !== 0) return cmp;
        return (b.timestamp ?? 0) - (a.timestamp ?? 0);
      }
      default:
        return 0;
    }
  });
}
