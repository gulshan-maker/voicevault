"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileArchive,
  Lock,
  ShieldCheck,
  UploadCloud,
  X,
} from "lucide-react";
import { formatBytes } from "@/lib/formatters";
import type { ImportProgress } from "@/types/archive";

interface ImportModalProps {
  open: boolean;
  existingNoteCount?: number;
  onClose: () => void;
  onHowItWorks: () => void;
  onStartImport: (
    file: File,
    signal: AbortSignal,
    onProgress: (progress: ImportProgress) => void,
    options: { replaceExisting: boolean }
  ) => Promise<{ warning?: string }>;
}

export function ImportModal({
  open,
  existingNoteCount = 0,
  onClose,
  onHowItWorks,
  onStartImport,
}: ImportModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [replaceExisting, setReplaceExisting] = useState(existingNoteCount === 0);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorGuidance, setErrorGuidance] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReplaceExisting(existingNoteCount === 0);
    }
  }, [open, existingNoteCount]);

  if (!open) return null;

  const handleFileSelect = (file: File | null) => {
    if (!file) return;
    setErrorMsg(null);
    setErrorGuidance(null);
    setProgress(null);

    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".zip")) {
      setSelectedFile(file);
      setErrorMsg(
        "Unsupported file type. Please choose a .zip Instagram or Snapchat data export archive."
      );
      setErrorGuidance(
        "VoiceVault accepts ZIP archives downloaded from Instagram (Meta Accounts Center) or Snapchat (My Data)."
      );
      return;
    }

    setSelectedFile(file);
  };

  const handleBeginImport = async () => {
    if (!selectedFile || processing) return;
    setErrorMsg(null);
    setErrorGuidance(null);
    setProcessing(true);
    setProgress({
      stage: "validating",
      message: "Validating ZIP archive...",
      percent: 5,
    });

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      await onStartImport(
        selectedFile,
        controller.signal,
        (p) => {
          setProgress(p);
        },
        { replaceExisting }
      );
      setProcessing(false);
      setSelectedFile(null);
      setProgress(null);
      onClose();
    } catch (err) {
      setProcessing(false);
      const anyErr = err as {
        code?: string;
        userMessage?: string;
        guidance?: string;
        message?: string;
      };
      if (anyErr?.code === "CANCELLED" || controller.signal.aborted) {
        setProgress({
          stage: "cancelled",
          message: "Import cancelled. No changes were saved.",
          percent: 0,
        });
        return;
      }
      setErrorMsg(
        anyErr?.userMessage ??
          "Something went wrong while processing the archive. No files were deleted from your device."
      );
      setErrorGuidance(anyErr?.guidance ?? null);
      setProgress(null);
    } finally {
      abortControllerRef.current = null;
    }
  };

  const handleCancelImport = () => {
    if (processing && abortControllerRef.current) {
      abortControllerRef.current.abort();
      return;
    }
    setSelectedFile(null);
    setErrorMsg(null);
    setErrorGuidance(null);
    setProgress(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-[var(--vv-border)] bg-[var(--vv-surface)] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--vv-border)]">
          <div>
            <h2
              id="import-modal-title"
              className="font-editorial text-lg font-semibold"
            >
              Import Instagram or Snapchat Archive
            </h2>
            <p className="text-xs text-[var(--vv-text-muted)]">
              Processed on your device · Supports compatible Instagram and
              Snapchat exports
            </p>
          </div>
          <button
            type="button"
            onClick={handleCancelImport}
            aria-label="Close import dialog"
            className="p-1.5 rounded-lg text-[var(--vv-text-muted)] hover:bg-[var(--vv-surface-muted)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!processing) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (processing) return;
              const file = e.dataTransfer.files?.[0] ?? null;
              handleFileSelect(file);
            }}
            onClick={() => {
              if (!processing) inputRef.current?.click();
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if ((e.key === "Enter" || e.key === " ") && !processing) {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            aria-label="Upload Instagram or Snapchat export ZIP file"
            className={`rounded-xl border-2 border-dashed p-7 text-center transition-colors ${
              processing
                ? "opacity-60 cursor-not-allowed border-[var(--vv-border)]"
                : dragging
                ? "border-teal-600 bg-teal-600/8 cursor-pointer"
                : "border-[var(--vv-border)] hover:border-teal-600/60 hover:bg-[var(--vv-surface-muted)]/40 cursor-pointer"
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".zip,application/zip,application/x-zip-compressed"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                handleFileSelect(file);
                e.target.value = "";
              }}
            />

            <UploadCloud
              className="h-9 w-9 mx-auto text-teal-700 dark:text-teal-400 mb-2.5"
              aria-hidden="true"
            />
            <p className="text-sm font-medium">
              Drag and drop your Instagram or Snapchat export ZIP here
            </p>
            <p className="mt-1 text-xs text-[var(--vv-text-muted)]">
              or click to browse from your device
            </p>
          </div>

          {/* Merge vs Replace choice when an archive is already loaded */}
          {existingNoteCount > 0 && (
            <div className="rounded-lg border border-[var(--vv-border)] bg-[var(--vv-surface-muted)]/40 p-3 space-y-1.5 text-xs">
              <p className="font-medium text-[var(--vv-text)]">
                You currently have {existingNoteCount} saved voice{" "}
                {existingNoteCount === 1 ? "note" : "notes"} in your vault:
              </p>
              <div className="flex flex-wrap gap-3">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="import-mode"
                    checked={!replaceExisting}
                    onChange={() => setReplaceExisting(false)}
                    disabled={processing}
                    className="accent-teal-700"
                  />
                  <span>Add alongside existing archive (e.g. combine Instagram + Snapchat)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="import-mode"
                    checked={replaceExisting}
                    onChange={() => setReplaceExisting(true)}
                    disabled={processing}
                    className="accent-teal-700"
                  />
                  <span>Replace existing archive</span>
                </label>
              </div>
            </div>
          )}

          {/* Selected File Details */}
          {selectedFile && (
            <div className="rounded-lg border border-[var(--vv-border)] bg-[var(--vv-surface-muted)]/50 px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileArchive
                  className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">
                    {selectedFile.name}
                  </p>
                  <p className="text-xs text-[var(--vv-text-muted)] tabular-nums">
                    {formatBytes(selectedFile.size)}
                  </p>
                </div>
              </div>
              {!processing && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFile(null);
                    setErrorMsg(null);
                    setErrorGuidance(null);
                  }}
                  className="text-xs text-[var(--vv-text-muted)] hover:text-[var(--vv-text)]"
                >
                  Change
                </button>
              )}
            </div>
          )}

          {/* Progress */}
          {progress && (
            <div className="rounded-lg border border-[var(--vv-border)] bg-[var(--vv-surface-muted)]/40 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium">
                <span>{progress.message}</span>
                <span className="tabular-nums font-mono">
                  {Math.round(progress.percent)}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-[var(--vv-surface-muted)] overflow-hidden">
                <div
                  className="h-full bg-teal-700 dark:bg-teal-500 transition-all duration-200"
                  style={{
                    width: `${Math.min(100, Math.max(0, progress.percent))}%`,
                  }}
                />
              </div>
              {typeof progress.totalEntries === "number" &&
                progress.totalEntries > 0 && (
                  <p className="text-[11px] text-[var(--vv-text-muted)] tabular-nums">
                    Processed {progress.entriesProcessed ?? 0} of{" "}
                    {progress.totalEntries} archive entries
                  </p>
                )}
            </div>
          )}

          {/* Friendly Error */}
          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-xs space-y-1"
            >
              <p className="font-semibold text-red-700 dark:text-red-300 flex items-center gap-1.5">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </p>
              {errorGuidance && (
                <p className="text-red-700/90 dark:text-red-300/90 pl-5 leading-relaxed">
                  {errorGuidance}
                </p>
              )}
            </div>
          )}

          {/* Privacy & Guide reminder */}
          <div className="rounded-lg border border-teal-600/20 bg-teal-600/8 p-3 text-xs space-y-1.5">
            <p className="font-medium text-teal-900 dark:text-teal-200 flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Everything stays on your device
            </p>
            <p className="text-[var(--vv-text-muted)] leading-relaxed">
              Your ZIP file is extracted and indexed locally in your browser —
              never uploaded to a server database, never shared, and never used
              for ads or AI training. Irrelevant photos, videos, and scripts are
              skipped automatically.
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 text-xs text-[var(--vv-text-muted)] pt-1">
            <span className="inline-flex items-center gap-1.5">
              <Lock
                className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400"
                aria-hidden="true"
              />
              Your Instagram or Snapchat password is never required.
            </span>
            <button
              type="button"
              onClick={onHowItWorks}
              className="text-teal-700 dark:text-teal-400 hover:underline font-medium shrink-0"
            >
              How to export?
            </button>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--vv-border)] bg-[var(--vv-surface-muted)]/40 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--vv-text-muted)]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Local browser extraction
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCancelImport}
              className="px-3.5 py-2 rounded-lg text-sm font-medium border border-[var(--vv-border)] bg-[var(--vv-surface)] hover:bg-[var(--vv-surface-muted)]"
            >
              {processing ? "Cancel Import" : "Close"}
            </button>

            <button
              type="button"
              onClick={handleBeginImport}
              disabled={
                !selectedFile ||
                processing ||
                Boolean(
                  errorMsg && !selectedFile.name.toLowerCase().endsWith(".zip")
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium bg-teal-700 hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed text-white"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              {processing ? "Processing..." : "Scan & Import"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
