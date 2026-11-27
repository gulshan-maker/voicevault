"use client";

import React from "react";
import {
  Clock,
  Download,
  FileWarning,
  Heart,
  Home,
  Layers,
  MessageSquare,
  Settings,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import { VoiceVaultLogo } from "./VoiceVaultLogo";
import { formatBytes } from "@/lib/formatters";
import type { ArchiveSummary, DashboardSection } from "@/types/archive";

interface SidebarProps {
  activeSection: DashboardSection;
  onSelectSection: (section: DashboardSection) => void;
  counts: {
    all: number;
    conversations: number;
    favorites: number;
    recent: number;
    unmatched: number;
  };
  archiveSummary: ArchiveSummary | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onImportClick: () => void;
  onExportArchiveClick: () => void;
  onGoHome: () => void;
}

export function Sidebar({
  activeSection,
  onSelectSection,
  counts,
  archiveSummary,
  mobileOpen,
  onCloseMobile,
  onImportClick,
  onExportArchiveClick,
  onGoHome,
}: SidebarProps) {
  const navItems: Array<{
    id: DashboardSection;
    label: string;
    count?: number;
    Icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "all", label: "All Voice Notes", count: counts.all, Icon: Layers },
    {
      id: "conversations",
      label: "Conversations",
      count: counts.conversations,
      Icon: MessageSquare,
    },
    { id: "favorites", label: "Favorites", count: counts.favorites, Icon: Heart },
    {
      id: "recent",
      label: "Recently Added",
      count: counts.recent,
      Icon: Clock,
    },
    {
      id: "unmatched",
      label: "Unknown / Unmatched",
      count: counts.unmatched,
      Icon: FileWarning,
    },
    { id: "settings", label: "Settings", Icon: Settings },
  ];

  const content = (
    <div className="flex flex-col h-full bg-[var(--vv-surface)] border-r border-[var(--vv-border)]">
      <div className="h-16 px-4 flex items-center justify-between border-b border-[var(--vv-border)]">
        <button
          type="button"
          onClick={onGoHome}
          className="flex items-center gap-2.5 text-left hover:opacity-85 transition-opacity"
          title="Back to VoiceVault overview"
        >
          <VoiceVaultLogo size="sm" />
          <div>
            <span className="font-editorial font-semibold text-base tracking-tight block leading-none">
              VoiceVault
            </span>
            <span className="text-[11px] text-[var(--vv-text-muted)]">
              Instagram &amp; Snapchat
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-[var(--vv-text-muted)] hover:bg-[var(--vv-surface-muted)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="p-3 space-y-2 border-b border-[var(--vv-border)]">
        <button
          type="button"
          onClick={() => {
            onImportClick();
            onCloseMobile();
          }}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-medium transition-colors"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          Import Archive
        </button>

        <button
          type="button"
          onClick={() => {
            onExportArchiveClick();
            onCloseMobile();
          }}
          disabled={counts.all === 0}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-surface)] hover:bg-[var(--vv-surface-muted)] disabled:opacity-50 disabled:cursor-not-allowed text-xs font-medium transition-colors"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Export VoiceVault Archive
        </button>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Archive sections">
        {navItems.map(({ id, label, count, Icon }) => {
          const active = activeSection === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                onSelectSection(id);
                onCloseMobile();
              }}
              aria-current={active ? "page" : undefined}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                active
                  ? "bg-teal-600/12 text-teal-800 dark:text-teal-300"
                  : "text-[var(--vv-text-muted)] hover:bg-[var(--vv-surface-muted)] hover:text-[var(--vv-text)]"
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{label}</span>
              </span>
              {typeof count === "number" && (
                <span
                  className={`text-xs tabular-nums px-1.5 py-0.5 rounded-md ${
                    active
                      ? "bg-teal-700/15 text-teal-800 dark:text-teal-200"
                      : "bg-[var(--vv-surface-muted)] text-[var(--vv-text-muted)]"
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => {
            onGoHome();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-[var(--vv-text-muted)] hover:bg-[var(--vv-surface-muted)] hover:text-[var(--vv-text)] transition-colors"
        >
          <Home className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Overview</span>
        </button>
      </nav>

      <div className="p-3 border-t border-[var(--vv-border)] space-y-2.5 text-xs">
        {archiveSummary && (
          <div className="rounded-lg bg-[var(--vv-surface-muted)] p-2.5 space-y-1">
            <p className="font-medium truncate" title={archiveSummary.filename}>
              {archiveSummary.filename}
            </p>
            <p className="text-[var(--vv-text-muted)] tabular-nums">
              {formatBytes(archiveSummary.sizeBytes)} · {archiveSummary.parserLabel}
            </p>
          </div>
        )}

        <div className="flex items-start gap-2 text-[var(--vv-text-muted)] px-1">
          <ShieldCheck
            className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <p className="leading-snug">
            Processed on your device. Password never required.
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-64 shrink-0 h-screen sticky top-0">
        {content}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-72 max-w-[85vw] h-full shadow-2xl">
            {content}
          </div>
        </div>
      )}
    </>
  );
}
