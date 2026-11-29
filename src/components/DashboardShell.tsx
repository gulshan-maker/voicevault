"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  LayoutGrid,
  List,
  Menu,
  MessageSquare,
  Mic,
  Moon,
  Play,
  Sun,
  Monitor,
  Upload,
} from "lucide-react";
import { useTheme } from "./ThemeProvider";
import { Sidebar } from "./Sidebar";
import { SearchFilterBar } from "./SearchFilterBar";
import { VoiceNoteCard } from "./VoiceNoteCard";
import { ConversationListView } from "./ConversationListView";
import { UnmatchedAudioView } from "./UnmatchedAudioView";
import { SettingsView } from "./SettingsView";
import { BulkActionBar } from "./BulkActionBar";
import { AudioPlayerBar } from "./AudioPlayerBar";
import { ConfirmDialog } from "./ConfirmDialog";
import { MemoryHighlightsBar } from "./MemoryHighlightsBar";
import {
  audioPlayerEngine,
  usePlayerSnapshot,
} from "@/lib/audio/playerStore";
import {
  formatDuration,
  formatMonthYearChapter,
} from "@/lib/formatters";
import {
  DEFAULT_SEARCH_FILTERS,
  filterAndSortVoiceNotes,
} from "@/lib/search/searchEngine";
import type {
  ArchiveSummary,
  Conversation,
  DashboardSection,
  SearchFilters,
  VoiceNote,
  VoiceVaultPreferences,
} from "@/types/archive";

interface DashboardShellProps {
  archiveSummary: ArchiveSummary | null;
  conversations: Conversation[];
  voiceNotes: VoiceNote[];
  preferences: VoiceVaultPreferences;
  convertingIds: Set<string>;
  transcribingIds: Set<string>;
  bannerMessage: { type: "info" | "warning" | "error"; text: string } | null;
  onDismissBanner: () => void;
  onUpdatePreferences: (next: VoiceVaultPreferences) => void;
  onImportClick: () => void;
  onExportArchiveClick: () => void;
  onGoHome: () => void;
  onPlayPause: (note: VoiceNote) => void;
  onDownloadOriginal: (note: VoiceNote) => void;
  onDownloadMp3: (note: VoiceNote) => void;
  onShare?: (note: VoiceNote) => void;
  onDownloadMultiple: (notes: VoiceNote[]) => void;
  onDownloadZipSelected: (notes: VoiceNote[]) => void;
  onToggleFavorite: (id: string) => void;
  onBulkFavorite: (ids: string[]) => void;
  onRenameNote: (id: string, title: string | null) => void;
  onUpdateNotes: (id: string, notes: string) => void;
  onAddTag: (id: string, tag: string) => void;
  onBulkAddTag: (ids: string[], tag: string) => void;
  onRemoveTag: (id: string, tag: string) => void;
  onAssignUnmatched: (
    noteId: string,
    assignment: {
      conversationId: string | null;
      conversationTitle: string | null;
      sender: string | null;
      timestamp: number | null;
    }
  ) => void;
  onTranscribe: (note: VoiceNote) => void;
  onDeleteTranscript: (id: string) => void;
  onClearAllTranscripts: () => void;
  onDeleteNotes: (ids: string[]) => void;
  onClearLocalArchive: () => void;
}

export function DashboardShell(props: DashboardShellProps) {
  const {
    archiveSummary,
    conversations,
    voiceNotes,
    preferences,
    convertingIds,
    transcribingIds,
    bannerMessage,
    onDismissBanner,
    onUpdatePreferences,
    onImportClick,
    onExportArchiveClick,
    onGoHome,
    onPlayPause,
    onDownloadOriginal,
    onDownloadMp3,
    onShare,
    onDownloadMultiple,
    onDownloadZipSelected,
    onToggleFavorite,
    onBulkFavorite,
    onRenameNote,
    onUpdateNotes,
    onAddTag,
    onBulkAddTag,
    onRemoveTag,
    onAssignUnmatched,
    onTranscribe,
    onDeleteTranscript,
    onClearAllTranscripts,
    onDeleteNotes,
    onClearLocalArchive,
  } = props;

  const { theme, setTheme } = useTheme();
  const playerSnap = usePlayerSnapshot();

  const [section, setSection] = useState<DashboardSection>("all");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [filters, setFilters] = useState<SearchFilters>(DEFAULT_SEARCH_FILTERS);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[] | null>(
    null
  );
  const [compactView, setCompactView] = useState(false);

  const PAGE_BATCH_SIZE = 40;
  const [visibleLimit, setVisibleLimit] = useState(PAGE_BATCH_SIZE);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  const counts = useMemo(() => {
    const favorites = voiceNotes.filter((n) => n.favorite).length;
    const unmatched = voiceNotes.filter(
      (n) => n.matchStatus === "unmatched" || n.matchStatus === "partial"
    ).length;
    const recentCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const recent = voiceNotes.filter(
      (n) => n.importedAt >= recentCutoff
    ).length;
    return {
      all: voiceNotes.length,
      conversations: conversations.length,
      favorites,
      recent: recent > 0 ? recent : voiceNotes.length,
      unmatched,
    };
  }, [voiceNotes, conversations.length]);

  const availableSenders = useMemo(() => {
    const set = new Set<string>();
    for (const n of voiceNotes) {
      if (n.sender) set.add(n.sender);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [voiceNotes]);

  const availableConversations = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of conversations) {
      map.set(c.id, c.title);
    }
    for (const n of voiceNotes) {
      if (n.conversationId && n.conversationTitle) {
        map.set(n.conversationId, n.conversationTitle);
      }
    }
    return Array.from(map.entries())
      .map(([id, title]) => ({ id, title }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [conversations, voiceNotes]);

  const availableFormats = useMemo(() => {
    const set = new Set<string>();
    for (const n of voiceNotes) {
      set.add(n.detectedFormat);
    }
    return Array.from(set).sort();
  }, [voiceNotes]);

  const hasAnyTranscripts = useMemo(
    () => voiceNotes.some((n) => Boolean(n.transcript)),
    [voiceNotes]
  );

  const sectionNotes = useMemo(() => {
    let base = voiceNotes;
    if (section === "favorites") {
      base = voiceNotes.filter((n) => n.favorite);
    } else if (section === "recent") {
      base = [...voiceNotes].sort((a, b) => b.importedAt - a.importedAt);
    } else if (section === "unmatched") {
      base = voiceNotes.filter(
        (n) => n.matchStatus === "unmatched" || n.matchStatus === "partial"
      );
    }
    return filterAndSortVoiceNotes(base, filters);
  }, [voiceNotes, section, filters]);

  const unmatchedNotes = useMemo(
    () =>
      voiceNotes.filter(
        (n) => n.matchStatus === "unmatched" || n.matchStatus === "partial"
      ),
    [voiceNotes]
  );

  const activeConversation = useMemo(() => {
    if (!filters.conversation || filters.conversation === "__unknown__") {
      return null;
    }
    const found = conversations.find((c) => c.id === filters.conversation);
    if (!found) return null;
    const notesInChat = sectionNotes;
    const totalSec = notesInChat.reduce(
      (sum, n) => sum + (n.durationSeconds ?? 0),
      0
    );
    return {
      conversation: found,
      noteCount: notesInChat.length,
      totalDurationSeconds: totalSec,
    };
  }, [filters.conversation, conversations, sectionNotes]);

  const queueNotes = sectionNotes.length > 0 ? sectionNotes : voiceNotes;

  useEffect(() => {
    audioPlayerEngine.setQueue(queueNotes);
  }, [queueNotes]);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleRequestDeleteSingle = useCallback((note: VoiceNote) => {
    setPendingDeleteIds([note.id]);
  }, []);

  const handleJumpToTrack = useCallback(
    (noteId: string) => {
      if (typeof document === "undefined") return;
      const idx = sectionNotes.findIndex((n) => n.id === noteId);
      if (idx >= 0 && idx >= visibleLimit) {
        setVisibleLimit(idx + PAGE_BATCH_SIZE);
        setTimeout(() => {
          const el = document.querySelector(`[data-note-id="${noteId}"]`);
          el?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 50);
        return;
      }
      const el = document.querySelector(`[data-note-id="${noteId}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    },
    [sectionNotes, visibleLimit]
  );

  const selectedVisibleNotes = useMemo(
    () => sectionNotes.filter((n) => selectedIds.has(n.id)),
    [sectionNotes, selectedIds]
  );

  const hasActiveSearchOrFilter =
    filters.query.trim() !== "" ||
    filters.person !== "" ||
    filters.conversation !== "" ||
    filters.dateFrom !== "" ||
    filters.dateTo !== "" ||
    filters.duration !== "all" ||
    filters.favoriteOnly ||
    filters.transcriptFilter !== "all" ||
    filters.format !== "";

  // Reset rendered window cleanly whenever section, search, filters, or sort change
  useEffect(() => {
    setVisibleLimit(PAGE_BATCH_SIZE);
  }, [section, filters]);

  const displayedNotes = useMemo(
    () => sectionNotes.slice(0, visibleLimit),
    [sectionNotes, visibleLimit]
  );

  const hasMoreNotes = visibleLimit < sectionNotes.length;

  useEffect(() => {
    if (!hasMoreNotes || typeof IntersectionObserver === "undefined") return;
    const el = loadMoreSentinelRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleLimit((prev) =>
            Math.min(sectionNotes.length, prev + PAGE_BATCH_SIZE)
          );
        }
      },
      { rootMargin: "320px" }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMoreNotes, sectionNotes.length]);

  const chapterGroups = useMemo(() => {
    const showChapters =
      (filters.sort === "newest" || filters.sort === "oldest") &&
      displayedNotes.length > 0;
    if (!showChapters) return null;

    const groups: Array<{ chapter: string; notes: VoiceNote[] }> = [];
    let current: { chapter: string; notes: VoiceNote[] } | null = null;
    for (const note of displayedNotes) {
      const ch = formatMonthYearChapter(note.timestamp);
      if (!current || current.chapter !== ch) {
        current = { chapter: ch, notes: [note] };
        groups.push(current);
      } else {
        current.notes.push(note);
      }
    }
    return groups;
  }, [displayedNotes, filters.sort]);

  const sectionTitleMap: Record<DashboardSection, string> = {
    all: "All Voice Notes",
    conversations: "Conversations",
    favorites: "Favorites",
    recent: "Recently Added",
    unmatched: "Unknown / Unmatched Audio",
    settings: "Settings",
  };

  const renderNoteCard = (note: VoiceNote) => (
    <VoiceNoteCard
      key={note.id}
      note={note}
      compact={compactView}
      selected={selectedIds.has(note.id)}
      convertingMp3={convertingIds.has(note.id)}
      transcribing={transcribingIds.has(note.id)}
      transcriptionEnabled={preferences.transcriptionEnabled}
      onToggleSelect={toggleSelect}
      onPlayPause={onPlayPause}
      onDownloadOriginal={onDownloadOriginal}
      onDownloadMp3={onDownloadMp3}
      onShare={onShare}
      onToggleFavorite={onToggleFavorite}
      onRename={onRenameNote}
      onUpdateNotes={onUpdateNotes}
      onAddTag={onAddTag}
      onRemoveTag={onRemoveTag}
      onTranscribe={onTranscribe}
      onDeleteTranscript={onDeleteTranscript}
      onDeleteNote={handleRequestDeleteSingle}
    />
  );

  return (
    <div className="min-h-screen flex bg-[var(--vv-bg)] text-[var(--vv-text)]">
      <Sidebar
        activeSection={section}
        onSelectSection={(next) => setSection(next)}
        counts={counts}
        archiveSummary={archiveSummary}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onImportClick={onImportClick}
        onExportArchiveClick={onExportArchiveClick}
        onGoHome={onGoHome}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 h-16 border-b border-[var(--vv-border)] bg-[var(--vv-surface)]/95 backdrop-blur-sm px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg border border-[var(--vv-border)] hover:bg-[var(--vv-surface-muted)]"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h1 className="font-editorial text-lg sm:text-xl font-semibold truncate">
                {sectionTitleMap[section]}
              </h1>
              {filters.conversation && section === "all" && (
                <p className="text-xs text-teal-700 dark:text-teal-400 truncate">
                  Filtered by conversation ·{" "}
                  <button
                    type="button"
                    onClick={() =>
                      setFilters((f) => ({ ...f, conversation: "" }))
                    }
                    className="underline"
                  >
                    Show all
                  </button>
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(section === "all" ||
              section === "favorites" ||
              section === "recent") && (
              <div
                className="hidden sm:inline-flex items-center rounded-lg border border-[var(--vv-border)] p-0.5 bg-[var(--vv-surface-muted)]"
                role="group"
                aria-label="Card density"
              >
                <button
                  type="button"
                  onClick={() => setCompactView(false)}
                  aria-pressed={!compactView}
                  title="Comfort waveform view"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium ${
                    !compactView
                      ? "bg-[var(--vv-surface)] text-[var(--vv-text)] shadow-xs"
                      : "text-[var(--vv-text-muted)] hover:text-[var(--vv-text)]"
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                  Wave
                </button>
                <button
                  type="button"
                  onClick={() => setCompactView(true)}
                  aria-pressed={compactView}
                  title="Compact list view"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium ${
                    compactView
                      ? "bg-[var(--vv-surface)] text-[var(--vv-text)] shadow-xs"
                      : "text-[var(--vv-text-muted)] hover:text-[var(--vv-text)]"
                  }`}
                >
                  <List className="h-3.5 w-3.5" aria-hidden="true" />
                  Compact
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onImportClick}
              className="sm:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-medium"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Import
            </button>

            <div
              className="inline-flex items-center rounded-lg border border-[var(--vv-border)] p-0.5 bg-[var(--vv-surface-muted)]"
              role="group"
              aria-label="Theme preference"
            >
              {(
                [
                  { id: "light", label: "Light", Icon: Sun },
                  { id: "dark", label: "Dark", Icon: Moon },
                  { id: "system", label: "System", Icon: Monitor },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTheme(id)}
                  aria-label={`${label} theme`}
                  aria-pressed={theme === id}
                  className={`p-1.5 rounded-md ${
                    theme === id
                      ? "bg-[var(--vv-surface)] text-[var(--vv-text)] shadow-xs"
                      : "text-[var(--vv-text-muted)] hover:text-[var(--vv-text)]"
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        </header>

        {/* Main Scroll Area */}
        <main
          className={`flex-1 px-4 sm:px-6 py-6 max-w-5xl w-full mx-auto space-y-5 ${
            playerSnap.currentTrack ? "pb-44 sm:pb-40" : "pb-10"
          }`}
          style={{
            paddingBottom: playerSnap.currentTrack
              ? "calc(11rem + env(safe-area-inset-bottom, 0px))"
              : "calc(2.5rem + env(safe-area-inset-bottom, 0px))",
          }}
        >
          {bannerMessage && (
            <div
              role="status"
              className={`rounded-xl border p-3.5 text-sm flex items-start justify-between gap-3 ${
                bannerMessage.type === "error"
                  ? "border-red-500/30 bg-red-500/10 text-red-800 dark:text-red-200"
                  : bannerMessage.type === "warning"
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                  : "border-teal-600/30 bg-teal-600/10 text-teal-900 dark:text-teal-200"
              }`}
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className="h-4 w-4 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <p className="text-xs sm:text-sm leading-relaxed">
                  {bannerMessage.text}
                </p>
              </div>
              <button
                type="button"
                onClick={onDismissBanner}
                className="text-xs font-medium underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {section === "settings" ? (
            <SettingsView
              preferences={preferences}
              onUpdatePreferences={onUpdatePreferences}
              totalNotes={voiceNotes.length}
              transcriptCount={
                voiceNotes.filter((n) => Boolean(n.transcript)).length
              }
              onExportArchive={onExportArchiveClick}
              onClearAllTranscripts={onClearAllTranscripts}
              onClearLocalArchive={onClearLocalArchive}
            />
          ) : section === "conversations" ? (
            <ConversationListView
              conversations={conversations}
              voiceNotes={voiceNotes}
              onSelectConversation={(convId) => {
                setFilters((f) => ({ ...f, conversation: convId }));
                setSection("all");
              }}
            />
          ) : section === "unmatched" ? (
            <UnmatchedAudioView
              notes={unmatchedNotes}
              conversations={conversations}
              currentTrackId={playerSnap.currentTrackId}
              isPlaying={playerSnap.isPlaying}
              onPlayPause={onPlayPause}
              onDownloadOriginal={onDownloadOriginal}
              onAssignMetadata={onAssignUnmatched}
            />
          ) : (
            <>
              {activeConversation && (
                <div className="rounded-xl border border-teal-600/30 bg-teal-600/[0.06] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <MessageSquare
                        className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0"
                        aria-hidden="true"
                      />
                      <h2 className="font-editorial font-semibold text-lg truncate">
                        {activeConversation.conversation.title}
                      </h2>
                    </div>
                    <p className="text-xs text-[var(--vv-text-muted)] tabular-nums">
                      {activeConversation.noteCount} voice{" "}
                      {activeConversation.noteCount === 1 ? "note" : "notes"} ·{" "}
                      {activeConversation.totalDurationSeconds > 0
                        ? `${formatDuration(
                            activeConversation.totalDurationSeconds
                          )} total · `
                        : ""}
                      {activeConversation.conversation.participants.join(", ")}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {sectionNotes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onPlayPause(sectionNotes[0])}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold shadow-xs"
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        Play Conversation
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setFilters((f) => ({ ...f, conversation: "" }))
                      }
                      className="px-3 py-2 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-surface)] hover:bg-[var(--vv-surface-muted)] text-xs font-medium"
                    >
                      All Chats
                    </button>
                  </div>
                </div>
              )}

              {section === "all" &&
                !hasActiveSearchOrFilter &&
                voiceNotes.length > 0 && (
                  <MemoryHighlightsBar
                    notes={voiceNotes}
                    conversationCount={conversations.length}
                    onPlayNote={onPlayPause}
                    onPlayChronological={(oldestNote) => {
                      setFilters((f) => ({ ...f, sort: "oldest" }));
                      onPlayPause(oldestNote);
                    }}
                  />
                )}

              <SearchFilterBar
                filters={filters}
                onChange={setFilters}
                availableSenders={availableSenders}
                availableConversations={availableConversations}
                availableFormats={availableFormats}
                hasAnyTranscripts={hasAnyTranscripts}
                totalMatching={sectionNotes.length}
                totalNotes={voiceNotes.length}
              />

              <BulkActionBar
                selectedCount={selectedVisibleNotes.length}
                totalVisibleCount={sectionNotes.length}
                onSelectAllVisible={() =>
                  setSelectedIds(new Set(sectionNotes.map((n) => n.id)))
                }
                onClearSelection={() => setSelectedIds(new Set())}
                onDownloadSelected={() =>
                  onDownloadMultiple(selectedVisibleNotes)
                }
                onDownloadZip={() =>
                  onDownloadZipSelected(selectedVisibleNotes)
                }
                onBulkFavorite={() =>
                  onBulkFavorite(selectedVisibleNotes.map((n) => n.id))
                }
                onBulkAddTag={(tag) =>
                  onBulkAddTag(
                    selectedVisibleNotes.map((n) => n.id),
                    tag
                  )
                }
                onBulkDelete={() =>
                  setPendingDeleteIds(selectedVisibleNotes.map((n) => n.id))
                }
              />

              {sectionNotes.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--vv-border)] bg-[var(--vv-surface)] p-10 text-center space-y-3">
                  <Mic
                    className="h-8 w-8 mx-auto text-[var(--vv-text-muted)]"
                    aria-hidden="true"
                  />
                  <h2 className="text-base font-semibold">
                    {voiceNotes.length === 0
                      ? "No voice notes imported yet"
                      : "No matching voice notes"}
                  </h2>
                  <p className="text-sm text-[var(--vv-text-muted)] max-w-md mx-auto">
                    {voiceNotes.length === 0
                      ? "Import an official Instagram or Snapchat data export ZIP to index and search your voice messages locally."
                      : "Try adjusting your search query or clearing active filters."}
                  </p>
                  {voiceNotes.length === 0 && (
                    <button
                      type="button"
                      onClick={onImportClick}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium"
                    >
                      <Upload className="h-4 w-4" aria-hidden="true" />
                      Import Instagram or Snapchat Archive
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {chapterGroups ? (
                    <div className="space-y-5">
                      {chapterGroups.map((group) => (
                        <section key={group.chapter} className="space-y-2.5">
                          <div className="flex items-center gap-3 pt-1">
                            <h2 className="font-editorial text-sm font-semibold text-[var(--vv-text)]">
                              {group.chapter}
                            </h2>
                            <div className="h-px flex-1 bg-[var(--vv-border)]" />
                            <span className="text-[11px] text-[var(--vv-text-muted)] tabular-nums">
                              {group.notes.length}{" "}
                              {group.notes.length === 1 ? "note" : "notes"}
                            </span>
                          </div>

                          <div className={compactView ? "space-y-2" : "space-y-3"}>
                            {group.notes.map(renderNoteCard)}
                          </div>
                        </section>
                      ))}
                    </div>
                  ) : (
                    <div className={compactView ? "space-y-2" : "space-y-3"}>
                      {displayedNotes.map(renderNoteCard)}
                    </div>
                  )}

                  {hasMoreNotes && (
                    <div
                      ref={loadMoreSentinelRef}
                      className="pt-2 flex justify-center"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setVisibleLimit((prev) =>
                            Math.min(sectionNotes.length, prev + PAGE_BATCH_SIZE)
                          )
                        }
                        className="px-4 py-2 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-surface)] hover:bg-[var(--vv-surface-muted)] text-xs font-medium tabular-nums"
                      >
                        Load more ({sectionNotes.length - visibleLimit}{" "}
                        remaining)
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </main>
      </div>

      <AudioPlayerBar onJumpToTrack={handleJumpToTrack} />

      <ConfirmDialog
        open={Boolean(pendingDeleteIds && pendingDeleteIds.length > 0)}
        title={
          pendingDeleteIds && pendingDeleteIds.length > 1
            ? `Remove ${pendingDeleteIds.length} voice notes from index?`
            : "Remove voice note from index?"
        }
        description="This removes the selected recording(s) from your local VoiceVault index. Your original Instagram or Snapchat export ZIP file on disk is not modified."
        confirmLabel="Remove from index"
        destructive
        onConfirm={() => {
          if (pendingDeleteIds) {
            onDeleteNotes(pendingDeleteIds);
            setSelectedIds((prev) => {
              const next = new Set(prev);
              for (const id of pendingDeleteIds) next.delete(id);
              return next;
            });
          }
          setPendingDeleteIds(null);
        }}
        onCancel={() => setPendingDeleteIds(null)}
      />
    </div>
  );
}
