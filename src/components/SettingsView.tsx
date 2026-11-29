"use client";

import React, { useEffect, useState } from "react";
import {
  Archive,
  HardDrive,
  Monitor,
  Moon,
  Server,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
} from "lucide-react";
import { useTheme } from "./ThemeProvider";
import { ConfirmDialog } from "./ConfirmDialog";
import { formatBytes } from "@/lib/formatters";
import {
  getDeviceStorageStatus,
  requestPersistentStorage,
  type DeviceStorageStatus,
} from "@/lib/storage/indexedDb";
import type { ThemePreference, VoiceVaultPreferences } from "@/types/archive";

interface TranscriptionProviderStatus {
  id: string;
  name: string;
  isLocal: boolean;
  configured: boolean;
  details: string;
}

interface ServerStatusInfo {
  ffmpegAvailable: boolean;
  tempRetentionMs: number;
  maxAudioBytes: number;
  transcriptionProviders: TranscriptionProviderStatus[];
}

interface SettingsViewProps {
  preferences: VoiceVaultPreferences;
  onUpdatePreferences: (next: VoiceVaultPreferences) => void;
  totalNotes: number;
  transcriptCount: number;
  onExportArchive: () => void;
  onClearAllTranscripts: () => void;
  onClearLocalArchive: () => void;
}

export function SettingsView({
  preferences,
  onUpdatePreferences,
  totalNotes,
  transcriptCount,
  onExportArchive,
  onClearAllTranscripts,
  onClearLocalArchive,
}: SettingsViewProps) {
  const { theme, setTheme } = useTheme();
  const [serverStatus, setServerStatus] = useState<ServerStatusInfo | null>(null);
  const [storageStatus, setStorageStatus] =
    useState<DeviceStorageStatus | null>(null);
  const [requestingPersist, setRequestingPersist] = useState(false);
  const [confirmTranscriptionModal, setConfirmTranscriptionModal] =
    useState(false);
  const [confirmClearArchiveModal, setConfirmClearArchiveModal] =
    useState(false);
  const [confirmClearTranscriptsModal, setConfirmClearTranscriptsModal] =
    useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/transcribe/status")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setServerStatus(data as ServerStatusInfo);
      })
      .catch(() => {
        // Ignore network fetch errors in offline mode
      });
    void getDeviceStorageStatus().then((status) => {
      if (active) setStorageStatus(status);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleEnablePersistentStorage = async () => {
    setRequestingPersist(true);
    try {
      await requestPersistentStorage();
      const updated = await getDeviceStorageStatus();
      setStorageStatus(updated);
    } finally {
      setRequestingPersist(false);
    }
  };

  const handleToggleTranscription = () => {
    if (preferences.transcriptionEnabled) {
      onUpdatePreferences({
        ...preferences,
        transcriptionEnabled: false,
      });
    } else {
      setConfirmTranscriptionModal(true);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Appearance */}
      <section className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] p-5 space-y-3">
        <h2 className="text-base font-semibold">Appearance</h2>
        <p className="text-xs text-[var(--vv-text-muted)]">
          Choose Light, Dark, or follow your system preference.
        </p>
        <div className="inline-flex flex-wrap gap-2">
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
              onClick={() => {
                setTheme(id as ThemePreference);
                onUpdatePreferences({ ...preferences, theme: id });
              }}
              aria-pressed={theme === id}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium transition-colors ${
                theme === id
                  ? "border-teal-600/50 bg-teal-600/10 text-teal-800 dark:text-teal-300"
                  : "border-[var(--vv-border)] hover:bg-[var(--vv-surface-muted)]"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Privacy & Processing Architecture */}
      <section className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck
            className="h-5 w-5 text-teal-700 dark:text-teal-400"
            aria-hidden="true"
          />
          <h2 className="text-base font-semibold">
            Privacy &amp; Processing Policy
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="rounded-lg border border-teal-600/20 bg-teal-600/8 p-3.5 space-y-1">
            <p className="font-semibold text-teal-900 dark:text-teal-200">
              Processed on your device
            </p>
            <p className="text-[var(--vv-text-muted)] leading-relaxed">
              ZIP validation, extraction, Instagram &amp; Snapchat message
              parsing, audio signature checks, playback (including on-device
              Ogg/Opus decoding on iPhone/Safari), on-device MP3 conversion,
              search, favorites, tags, and ZIP export run locally on your
              device and are stored only in your browser&apos;s IndexedDB.
            </p>
          </div>

          <div className="rounded-lg border border-[var(--vv-border)] bg-[var(--vv-surface-muted)] p-3.5 space-y-1">
            <p className="font-semibold">Processed on our server (Opt-in only)</p>
            <p className="text-[var(--vv-text-muted)] leading-relaxed">
              Only recordings in exotic legacy formats your device cannot
              decode locally, or individual notes you explicitly choose to
              transcribe, ever contact server routes. Temporary files are
              deleted immediately after processing
              {serverStatus
                ? ` (configured retention: ${serverStatus.tempRetentionMs} ms)`
                : ""}
              .
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-[var(--vv-border)] bg-[var(--vv-bg)] p-3.5 text-xs text-[var(--vv-text-muted)] space-y-1.5 leading-relaxed">
          <p className="font-semibold text-[var(--vv-text)]">
            How your data is protected &amp; never exploited
          </p>
          <p>
            • <strong>No account database &amp; no monetization:</strong>{" "}
            VoiceVault never uploads your full archive, never sells or shares
            recordings or transcripts, and never uses your content for ads or
            model training. Message text and audio contents are never written to
            server logs.
          </p>
          <p>
            • <strong>Browser storage note:</strong> IndexedDB data lives inside
            your own browser profile and relies on browser origin isolation and
            your device&apos;s OS disk encryption. On a shared computer, use{" "}
            <strong>Clear Local Archive</strong> below when finished.
          </p>
        </div>

        <label className="flex items-start gap-3 pt-1 cursor-pointer">
          <input
            type="checkbox"
            checked={preferences.serverConversionConsented}
            onChange={(e) =>
              onUpdatePreferences({
                ...preferences,
                serverConversionConsented: e.target.checked,
              })
            }
            className="mt-0.5 h-4 w-4 rounded border-[var(--vv-border)] text-teal-700"
          />
          <span className="text-xs leading-relaxed">
            <strong className="block text-sm">
              Allow server-assisted FFmpeg audio conversion
            </strong>
            <span className="text-[var(--vv-text-muted)]">
              Used only when converting unsupported audio formats for playback
              or generating an MP3 copy via{" "}
              <code>/api/audio/convert</code>. Uploaded audio files are
              deleted automatically immediately after conversion.
            </span>
          </span>
        </label>
      </section>

      {/* Optional Transcription */}
      <section className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] p-5 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles
                className="h-4 w-4 text-teal-700 dark:text-teal-400"
                aria-hidden="true"
              />
              <h2 className="text-base font-semibold">Enable transcription</h2>
            </div>
            <p className="text-xs text-[var(--vv-text-muted)] leading-relaxed">
              Voice recordings may be sent to the selected transcription
              provider for processing. Transcripts are never used for
              advertising, sold, or shared.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={preferences.transcriptionEnabled}
            onClick={handleToggleTranscription}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors shrink-0 ${
              preferences.transcriptionEnabled
                ? "border-teal-600 bg-teal-700 text-white"
                : "border-[var(--vv-border)] bg-[var(--vv-surface-muted)] text-[var(--vv-text)]"
            }`}
          >
            {preferences.transcriptionEnabled ? "Enabled" : "Disabled"}
          </button>
        </div>

        <div className="space-y-2 text-xs">
          <label className="block font-medium text-[var(--vv-text-muted)]">
            Transcription provider
          </label>
          <select
            value={preferences.selectedTranscriptionProvider}
            onChange={(e) =>
              onUpdatePreferences({
                ...preferences,
                selectedTranscriptionProvider: e.target.value,
              })
            }
            className="w-full sm:w-80 h-9 px-2.5 rounded-lg border border-[var(--vv-border)] bg-[var(--vv-bg)] text-sm"
          >
            {(
              serverStatus?.transcriptionProviders ?? [
                {
                  id: "openai-compatible",
                  name: "OpenAI-Compatible Whisper API / Local Server",
                  isLocal: false,
                  configured: false,
                  details: "Checking server configuration...",
                },
                {
                  id: "whisper-cli",
                  name: "Local whisper-cli Binary",
                  isLocal: true,
                  configured: false,
                  details: "Checking server configuration...",
                },
              ]
            ).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.configured ? "Ready" : "Not configured"})
              </option>
            ))}
          </select>

          {serverStatus && (
            <div className="rounded-lg border border-[var(--vv-border)] bg-[var(--vv-surface-muted)]/60 p-3 space-y-1 text-[var(--vv-text-muted)]">
              <p className="flex items-center gap-1.5 font-medium text-[var(--vv-text)]">
                <Server className="h-3.5 w-3.5" aria-hidden="true" />
                Server capability status
              </p>
              <p>
                FFmpeg audio conversion:{" "}
                {serverStatus.ffmpegAvailable ? "Available" : "Not detected"}
              </p>
              {serverStatus.transcriptionProviders.map((p) => (
                <p key={p.id}>
                  {p.name}:{" "}
                  <strong>{p.configured ? "Configured" : "Not configured"}</strong>{" "}
                  — {p.details}
                </p>
              ))}
            </div>
          )}
        </div>

        {transcriptCount > 0 && (
          <div className="pt-2 border-t border-[var(--vv-border)] flex items-center justify-between text-xs">
            <span className="text-[var(--vv-text-muted)]">
              {transcriptCount} stored{" "}
              {transcriptCount === 1 ? "transcript" : "transcripts"} in your
              local index
            </span>
            <button
              type="button"
              onClick={() => setConfirmClearTranscriptsModal(true)}
              className="text-red-600 dark:text-red-400 hover:underline font-medium"
            >
              Delete all transcripts
            </button>
          </div>
        )}
      </section>

      {/* Offline Storage & Eviction Protection */}
      <section className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] p-5 space-y-3">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <HardDrive
                className="h-4 w-4 text-teal-700 dark:text-teal-400"
                aria-hidden="true"
              />
              <h2 className="text-base font-semibold">
                On-Device Offline Storage
              </h2>
            </div>
            <p className="text-xs text-[var(--vv-text-muted)] leading-relaxed">
              {totalNotes} voice {totalNotes === 1 ? "note" : "notes"} saved
              locally inside this device. Works offline after installation.
            </p>
          </div>

          {storageStatus?.supported && (
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 ${
                storageStatus.persisted
                  ? "bg-teal-600/15 text-teal-800 dark:text-teal-300"
                  : "bg-amber-500/12 text-amber-800 dark:text-amber-300"
              }`}
            >
              {storageStatus.persisted
                ? "Protected offline storage"
                : "Best-effort storage"}
            </span>
          )}
        </div>

        {storageStatus?.usageBytes !== null &&
          storageStatus?.quotaBytes !== null &&
          storageStatus?.quotaBytes && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-[var(--vv-text-muted)] tabular-nums">
                <span>Used: {formatBytes(storageStatus.usageBytes)}</span>
                <span>Available quota: {formatBytes(storageStatus.quotaBytes)}</span>
              </div>
              <div className="h-1.5 rounded-full bg-[var(--vv-surface-muted)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-teal-700 dark:bg-teal-500"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.max(
                        1,
                        Math.round(
                          (storageStatus.usageBytes / storageStatus.quotaBytes) *
                            100
                        )
                      )
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

        {storageStatus?.supported && !storageStatus.persisted && (
          <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[var(--vv-text-muted)]">
              Ask your browser/phone to keep offline voice notes protected from
              automatic cleanup.
            </span>
            <button
              type="button"
              disabled={requestingPersist}
              onClick={() => void handleEnablePersistentStorage()}
              className="px-3 py-1.5 rounded-lg border border-[var(--vv-border)] hover:bg-[var(--vv-surface-muted)] disabled:opacity-50 font-medium"
            >
              {requestingPersist ? "Requesting..." : "Protect Offline Data"}
            </button>
          </div>
        )}
      </section>

      {/* Archive Export & Deletion */}
      <section className="rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] p-5 space-y-3">
        <h2 className="text-base font-semibold">Archive Portability &amp; Storage</h2>
        <p className="text-xs text-[var(--vv-text-muted)]">
          Export your entire VoiceVault archive as a portable ZIP containing
          voice notes, metadata JSON, and transcripts, or remove locally stored
          data from this browser.
        </p>

        <div className="flex flex-wrap gap-2.5 pt-1">
          <button
            type="button"
            onClick={onExportArchive}
            disabled={totalNotes === 0}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-medium"
          >
            <Archive className="h-4 w-4" aria-hidden="true" />
            Export VoiceVault Archive
          </button>

          <button
            type="button"
            onClick={() => setConfirmClearArchiveModal(true)}
            disabled={totalNotes === 0}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 disabled:opacity-50 text-sm font-medium"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Clear Local Archive
          </button>
        </div>
      </section>

      {/* Trust & Legal */}
      <section className="text-xs text-[var(--vv-text-muted)] space-y-1 px-1">
        <p>Supports compatible Instagram and Snapchat data exports.</p>
        <p>
          VoiceVault is an independent tool. It is not affiliated with, endorsed
          by, or sponsored by Instagram, Meta, Snapchat, or Snap Inc. You remain
          responsible for the content you upload and archive.
        </p>
      </section>

      <ConfirmDialog
        open={confirmTranscriptionModal}
        title="Enable optional transcription?"
        description="Voice recordings may be sent to the selected transcription provider for processing. You control which individual recordings are transcribed, and you can delete transcripts or disable this setting at any time."
        confirmLabel="I Understand, Enable"
        onConfirm={() => {
          setConfirmTranscriptionModal(false);
          onUpdatePreferences({
            ...preferences,
            transcriptionEnabled: true,
            transcriptionConsented: true,
          });
        }}
        onCancel={() => setConfirmTranscriptionModal(false)}
      />

      <ConfirmDialog
        open={confirmClearTranscriptsModal}
        title="Delete all stored transcripts?"
        description="This deletes all transcript text from your local VoiceVault index. Your original audio recordings will remain intact."
        confirmLabel="Delete Transcripts"
        destructive
        onConfirm={() => {
          setConfirmClearTranscriptsModal(false);
          onClearAllTranscripts();
        }}
        onCancel={() => setConfirmClearTranscriptsModal(false)}
      />

      <ConfirmDialog
        open={confirmClearArchiveModal}
        title="Clear local VoiceVault archive?"
        description="This removes all indexed conversations, voice notes, tags, and local audio copies from this browser. Your original Instagram or Snapchat export ZIP file on your computer is untouched."
        confirmLabel="Clear Local Archive"
        destructive
        onConfirm={() => {
          setConfirmClearArchiveModal(false);
          onClearLocalArchive();
        }}
        onCancel={() => setConfirmClearArchiveModal(false)}
      />
    </div>
  );
}
