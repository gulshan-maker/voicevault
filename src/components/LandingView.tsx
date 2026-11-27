"use client";

import React from "react";
import {
  ArrowRight,
  DatabaseZap,
  EyeOff,
  FolderSearch,
  HardDrive,
  HelpCircle,
  Lock,
  Monitor,
  Moon,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
} from "lucide-react";
import { useTheme } from "./ThemeProvider";
import { VoiceVaultLogo } from "./VoiceVaultLogo";

interface LandingViewProps {
  existingNoteCount: number;
  onImportClick: () => void;
  onHowItWorksClick: () => void;
  onOpenDashboard: () => void;
}

const DECORATIVE_WAVE_BARS = [
  0.22, 0.36, 0.58, 0.42, 0.78, 0.94, 0.64, 0.35, 0.2, 0.48, 0.84, 0.96, 0.7,
  0.46, 0.28, 0.52, 0.88, 0.62, 0.38, 0.74, 0.92, 0.54, 0.3, 0.44, 0.68, 0.34,
  0.22, 0.18,
];

export function LandingView({
  existingNoteCount,
  onImportClick,
  onHowItWorksClick,
  onOpenDashboard,
}: LandingViewProps) {
  const { theme, setTheme } = useTheme();

  return (
    <div className="min-h-screen flex flex-col bg-[var(--vv-bg)] text-[var(--vv-text)] relative overflow-x-hidden">
      {/* Subtle warm nostalgic ambient wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_75%_60%_at_20%_0%,rgba(217,119,6,0.08),transparent_70%),radial-gradient(ellipse_65%_55%_at_85%_10%,rgba(15,118,110,0.08),transparent_70%)] dark:bg-[radial-gradient(ellipse_75%_60%_at_20%_0%,rgba(245,158,11,0.09),transparent_70%),radial-gradient(ellipse_65%_55%_at_85%_10%,rgba(20,184,166,0.09),transparent_70%)]"
      />

      {/* Minimal Header */}
      <header className="relative z-10 border-b border-[var(--vv-border)] bg-[var(--vv-surface)]/85 backdrop-blur-sm">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <VoiceVaultLogo size="md" />
            <div>
              <span className="font-editorial font-semibold tracking-tight text-lg block leading-none">
                VoiceVault
              </span>
              <span className="text-[11px] text-[var(--vv-text-muted)]">
                Instagram &amp; Snapchat Archive
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {existingNoteCount > 0 && (
              <button
                type="button"
                onClick={onOpenDashboard}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border border-[var(--vv-border)] hover:bg-[var(--vv-surface-muted)] transition-colors"
              >
                Open Archive ({existingNoteCount})
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}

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
                  title={`${label} theme`}
                  aria-label={`${label} theme`}
                  aria-pressed={theme === id}
                  className={`p-1.5 rounded-md transition-colors ${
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
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 flex flex-col justify-center">
        <section className="mx-auto max-w-5xl w-full px-4 sm:px-6 py-12 sm:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7">
              <div className="flex flex-wrap items-center gap-2 mb-6">
                <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-teal-600/20 bg-teal-600/10 text-teal-800 dark:text-teal-300 text-xs font-medium">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Processed on your device · Local-first</span>
                </span>
                <span className="inline-flex items-center px-3 py-1 rounded-full border border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-xs font-medium">
                  Instagram · Snapchat
                </span>
              </div>

              <h1 className="font-editorial text-3xl sm:text-5xl font-semibold tracking-tight leading-[1.14]">
                Find the voice notes buried in your old Instagram and Snapchat
                chats.
              </h1>

              <p className="mt-5 text-base sm:text-lg text-[var(--vv-text-muted)] max-w-xl leading-relaxed">
                Import your official Instagram or Snapchat data export and turn
                years of voice messages into a searchable personal archive.
              </p>

              {/* Primary & Secondary CTAs */}
              <div className="mt-8 flex flex-col sm:flex-row sm:items-center gap-3">
                <button
                  type="button"
                  onClick={onImportClick}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white font-medium text-sm sm:text-base transition-colors shadow-xs"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  Import Instagram or Snapchat Archive
                </button>

                <button
                  type="button"
                  onClick={onHowItWorksClick}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-surface)] hover:bg-[var(--vv-surface-muted)] text-[var(--vv-text)] font-medium text-sm sm:text-base transition-colors"
                >
                  <HelpCircle className="h-4 w-4" aria-hidden="true" />
                  How it works
                </button>

                {existingNoteCount > 0 && (
                  <button
                    type="button"
                    onClick={onOpenDashboard}
                    className="sm:hidden inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg border border-teal-700/30 text-teal-700 dark:text-teal-300 font-medium text-sm"
                  >
                    Open Saved Archive ({existingNoteCount})
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Privacy Assurance */}
              <div className="mt-5 inline-flex items-center gap-2 text-sm text-[var(--vv-text-muted)]">
                <Lock
                  className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  Your Instagram or Snapchat password is never required.
                </span>
              </div>
            </div>

            {/* Quiet Emotional Keepsake Vignette */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-[var(--vv-border)] bg-[var(--vv-surface)] p-6 shadow-sm space-y-5 relative overflow-hidden">
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-500/75 via-teal-600/75 to-transparent"
                />
                <div className="flex items-center justify-between text-xs text-[var(--vv-text-muted)]">
                  <span className="uppercase tracking-wider font-medium text-amber-700 dark:text-amber-400">
                    Instagram &amp; Snapchat Vault
                  </span>
                  <span className="font-mono tabular-nums">100% Local</span>
                </div>

                <blockquote className="font-editorial text-xl sm:text-2xl leading-snug text-[var(--vv-text)]">
                  &ldquo;That voice note isn&apos;t lost anymore.&rdquo;
                </blockquote>

                {/* Static decorative acoustic motif */}
                <div
                  aria-hidden="true"
                  className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-bg)] px-4 py-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between text-xs text-[var(--vv-text-muted)]">
                    <span>Chronological chapters</span>
                    <span className="font-mono tabular-nums">
                      M4A · AAC · OPUS · WAV · MP3
                    </span>
                  </div>
                  <div className="h-9 flex items-center gap-[3px]">
                    {DECORATIVE_WAVE_BARS.map((amp, i) => (
                      <div
                        key={i}
                        className={`flex-1 rounded-full ${
                          i < 12
                            ? "bg-teal-600 dark:bg-teal-400"
                            : i < 16
                            ? "bg-amber-500/75"
                            : "bg-slate-300 dark:bg-slate-700"
                        }`}
                        style={{ height: `${Math.round(amp * 100)}%` }}
                      />
                    ))}
                  </div>
                </div>

                <p className="text-xs text-[var(--vv-text-muted)] leading-relaxed">
                  Combine voice notes from Instagram DMs and Snapchat saved
                  chats in one private, searchable keepsake archive organized by
                  person and date.
                </p>
              </div>
            </div>
          </div>

          {/* 3-step explanation */}
          <div className="mt-14 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] p-5">
              <div className="flex items-center gap-3 mb-2.5">
                <span className="h-7 w-7 rounded-md bg-[var(--vv-surface-muted)] border border-[var(--vv-border)] flex items-center justify-center text-xs font-semibold tabular-nums">
                  1
                </span>
                <h2 className="font-editorial font-semibold text-base">
                  Export your Instagram or Snapchat data
                </h2>
              </div>
              <p className="text-sm text-[var(--vv-text-muted)] leading-relaxed">
                Download your official ZIP export from Meta Accounts Center
                (Instagram Messages) or Snapchat My Data (Chat History &amp;
                Chat Media) in JSON or HTML format.
              </p>
            </div>

            <div className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] p-5">
              <div className="flex items-center gap-3 mb-2.5">
                <span className="h-7 w-7 rounded-md bg-[var(--vv-surface-muted)] border border-[var(--vv-border)] flex items-center justify-center text-xs font-semibold tabular-nums">
                  2
                </span>
                <h2 className="font-editorial font-semibold text-base">
                  Upload the archive
                </h2>
              </div>
              <p className="text-sm text-[var(--vv-text-muted)] leading-relaxed">
                Drop your Instagram or Snapchat ZIP into VoiceVault. Extraction
                and message parsing run directly in your browser.
              </p>
            </div>

            <div className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] p-5">
              <div className="flex items-center gap-3 mb-2.5">
                <span className="h-7 w-7 rounded-md bg-[var(--vv-surface-muted)] border border-[var(--vv-border)] flex items-center justify-center text-xs font-semibold tabular-nums">
                  3
                </span>
                <h2 className="font-editorial font-semibold text-base">
                  Find and save your voice notes
                </h2>
              </div>
              <p className="text-sm text-[var(--vv-text-muted)] leading-relaxed">
                Search across both platforms by person, chat, or date, listen
                with live waveforms, and export recordings cleanly as MP3 or
                ZIP.
              </p>
            </div>
          </div>

          {/* Data Safety & Privacy Guarantee */}
          <div className="mt-10 rounded-2xl border border-[var(--vv-border)] bg-[var(--vv-surface)] p-6 sm:p-7 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-teal-700 dark:text-teal-400">
                  Data Safety &amp; Privacy Guarantee
                </p>
                <h2 className="font-editorial text-xl sm:text-2xl font-semibold mt-1">
                  Your private voice notes stay yours — never stored on our
                  servers or exploited.
                </h2>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-bg)] p-4 flex items-start gap-3">
                <HardDrive
                  className="h-5 w-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div>
                  <h3 className="font-semibold text-sm">
                    100% on-device storage
                  </h3>
                  <p className="mt-1 text-xs text-[var(--vv-text-muted)] leading-relaxed">
                    Your ZIP file is unpacked, parsed, and indexed directly in
                    your browser&apos;s local storage (IndexedDB). We have no
                    cloud database holding your chats or audio.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-bg)] p-4 flex items-start gap-3">
                <EyeOff
                  className="h-5 w-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div>
                  <h3 className="font-semibold text-sm">
                    Zero tracking, ads, or AI training
                  </h3>
                  <p className="mt-1 text-xs text-[var(--vv-text-muted)] leading-relaxed">
                    VoiceVault never sells, shares, analyzes for ads, or trains
                    AI models on your voice notes, contacts, or messages. No ad
                    scripts or user profiling exist here.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-bg)] p-4 flex items-start gap-3">
                <DatabaseZap
                  className="h-5 w-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div>
                  <h3 className="font-semibold text-sm">
                    No passwords &amp; opt-in-only server extras
                  </h3>
                  <p className="mt-1 text-xs text-[var(--vv-text-muted)] leading-relaxed">
                    Never asks for Instagram or Snapchat logins, cookies, or 2FA.
                    Optional MP3 conversion or transcription only runs per clip
                    when you confirm, with immediate temporary file deletion.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-bg)] p-4 flex items-start gap-3">
                <Trash2
                  className="h-5 w-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div>
                  <h3 className="font-semibold text-sm">
                    One-click deletion &amp; portable export
                  </h3>
                  <p className="mt-1 text-xs text-[var(--vv-text-muted)] leading-relaxed">
                    Export your entire archive as a standard ZIP anytime so
                    you&apos;re never locked in, or wipe all browser data from
                    Settings in one click while keeping your original export
                    intact.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer Trust & Legal Statements */}
      <footer className="relative z-10 border-t border-[var(--vv-border)] bg-[var(--vv-surface)]">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[var(--vv-text-muted)]">
          <p className="flex items-center gap-1.5">
            <FolderSearch className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Supports compatible Instagram and Snapchat data exports.
            </span>
          </p>
          <p>
            VoiceVault is an independent tool. It is not affiliated with,
            endorsed by, or sponsored by Instagram, Meta, Snapchat, or Snap Inc.
          </p>
        </div>
      </footer>
    </div>
  );
}
