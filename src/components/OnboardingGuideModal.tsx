"use client";

import React, { useState } from "react";
import { Lock, ShieldCheck, X } from "lucide-react";

interface OnboardingGuideModalProps {
  open: boolean;
  onClose: () => void;
  onStartImport: () => void;
}

export function OnboardingGuideModal({
  open,
  onClose,
  onStartImport,
}: OnboardingGuideModalProps) {
  const [tab, setTab] = useState<"instagram" | "snapchat">("instagram");

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="how-it-works-title"
    >
      <div className="w-full max-w-xl rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--vv-border)]">
          <h2
            id="how-it-works-title"
            className="font-editorial text-lg font-semibold"
          >
            How VoiceVault Works
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="p-1.5 rounded-lg text-[var(--vv-text-muted)] hover:bg-[var(--vv-surface-muted)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto text-sm">
          <div className="rounded-lg border border-teal-600/20 bg-teal-600/10 p-3.5 flex gap-3 items-start">
            <Lock
              className="h-4 w-4 text-teal-700 dark:text-teal-300 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div>
              <p className="font-medium text-teal-900 dark:text-teal-200">
                Your Instagram or Snapchat password is never required.
              </p>
              <p className="mt-1 text-xs text-teal-800/90 dark:text-teal-300/90">
                VoiceVault never asks for credentials, session cookies, or 2FA
                codes. It only reads the official data archive you export
                yourself.
              </p>
            </div>
          </div>

          <ol className="space-y-4">
            <li className="flex gap-3">
              <span className="h-6 w-6 rounded-full bg-[var(--vv-surface-muted)] border border-[var(--vv-border)] flex items-center justify-center text-xs font-semibold shrink-0">
                1
              </span>
              <div className="flex-1 space-y-2.5">
                <p className="font-semibold">
                  Step 1: Export your Instagram or Snapchat data
                </p>

                <div
                  className="inline-flex rounded-lg border border-[var(--vv-border)] p-0.5 bg-[var(--vv-surface-muted)]"
                  role="tablist"
                  aria-label="Choose social platform instructions"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === "instagram"}
                    onClick={() => setTab("instagram")}
                    className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                      tab === "instagram"
                        ? "bg-[var(--vv-surface)] text-[var(--vv-text)] shadow-xs"
                        : "text-[var(--vv-text-muted)] hover:text-[var(--vv-text)]"
                    }`}
                  >
                    Instagram (Meta)
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === "snapchat"}
                    onClick={() => setTab("snapchat")}
                    className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                      tab === "snapchat"
                        ? "bg-[var(--vv-surface)] text-[var(--vv-text)] shadow-xs"
                        : "text-[var(--vv-text-muted)] hover:text-[var(--vv-text)]"
                    }`}
                  >
                    Snapchat
                  </button>
                </div>

                {tab === "instagram" ? (
                  <p className="text-[var(--vv-text-muted)] leading-relaxed">
                    In the Instagram app or website, open{" "}
                    <strong>
                      Settings → Accounts Center → Your information and
                      permissions → Export your information
                    </strong>
                    . Choose your Instagram account, select{" "}
                    <strong>Messages</strong> (recommended format:{" "}
                    <strong>JSON</strong>, or <strong>HTML</strong>), and
                    download the ZIP file when Meta notifies you.
                  </p>
                ) : (
                  <p className="text-[var(--vv-text-muted)] leading-relaxed">
                    In Snapchat, open{" "}
                    <strong>Settings → My Data</strong> (or sign into{" "}
                    <strong>accounts.snapchat.com</strong> directly on
                    Snapchat&apos;s official site), select{" "}
                    <strong>Export your JSON Files</strong> (recommended) or
                    HTML, ensure <strong>Chat History</strong> and{" "}
                    <strong>Chat Media</strong> are checked, and download the
                    ZIP file when Snap notifies you.
                  </p>
                )}
              </div>
            </li>

            <li className="flex gap-3">
              <span className="h-6 w-6 rounded-full bg-[var(--vv-surface-muted)] border border-[var(--vv-border)] flex items-center justify-center text-xs font-semibold shrink-0">
                2
              </span>
              <div>
                <p className="font-semibold">Step 2: Upload the ZIP here</p>
                <p className="mt-1 text-[var(--vv-text-muted)] leading-relaxed">
                  VoiceVault inspects the ZIP file directly in your browser,
                  validates archive safety, and automatically detects Instagram
                  or Snapchat message structures. You can also merge both
                  platforms into one unified vault.
                </p>
              </div>
            </li>

            <li className="flex gap-3">
              <span className="h-6 w-6 rounded-full bg-[var(--vv-surface-muted)] border border-[var(--vv-border)] flex items-center justify-center text-xs font-semibold shrink-0">
                3
              </span>
              <div>
                <p className="font-semibold">
                  Step 3: VoiceVault organizes your voice notes
                </p>
                <p className="mt-1 text-[var(--vv-text-muted)] leading-relaxed">
                  Voice notes are matched to their conversation, sender, and
                  timestamp when present in the export. Any audio file that
                  cannot be confidently matched is placed safely in{" "}
                  <strong>Unknown / Unmatched</strong> instead of guessing.
                </p>
              </div>
            </li>
          </ol>

          <div className="rounded-lg border border-[var(--vv-border)] bg-[var(--vv-surface-muted)] p-3.5 text-xs text-[var(--vv-text-muted)] flex items-start gap-2.5">
            <ShieldCheck
              className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p>
                <strong>Processed on your device:</strong> ZIP extraction,
                message parsing, playback, search, and ZIP export all run
                locally in your browser.
              </p>
              <p>
                Supports compatible Instagram and Snapchat data exports.
                VoiceVault is an independent tool and is not affiliated with
                Instagram, Meta, Snapchat, or Snap Inc.
              </p>
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--vv-border)] flex justify-end gap-2.5 bg-[var(--vv-surface-muted)]/50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm font-medium border border-[var(--vv-border)] hover:bg-[var(--vv-surface-muted)]"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onStartImport();
            }}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-teal-700 hover:bg-teal-800 text-white"
          >
            Import Archive
          </button>
        </div>
      </div>
    </div>
  );
}
