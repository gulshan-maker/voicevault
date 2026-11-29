"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { LandingView } from "@/components/LandingView";
import { DashboardShell } from "@/components/DashboardShell";
import { ImportModal } from "@/components/ImportModal";
import { OnboardingGuideModal } from "@/components/OnboardingGuideModal";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { importChatArchive } from "@/lib/pipeline/importArchive";
import { audioPlayerEngine } from "@/lib/audio/playerStore";
import {
  clearAllArchiveDataFromDb,
  deleteVoiceNotesFromDb,
  getAudioRecordFromDb,
  loadArchiveStateFromDb,
  requestPersistentStorage,
  saveDerivedMp3ToDb,
  saveImportedArchiveToDb,
  saveVoiceNoteToDb,
  saveVoiceNotesBulkToDb,
} from "@/lib/storage/indexedDb";
import {
  DEFAULT_PREFERENCES,
  loadPreferences,
  savePreferences,
} from "@/lib/storage/preferences";
import { buildVoiceNoteDownloadFilename } from "@/lib/audio/filename";
import { convertAudioToMp3OnDevice } from "@/lib/audio/clientTranscode";
import {
  convertAudioViaServer,
  shareAudioFile,
  triggerBlobDownload,
} from "@/lib/audio/converter";
import {
  buildPortableVoiceVaultArchiveZip,
  buildSelectedNotesZip,
} from "@/lib/zip/exportZip";
import { formatIsoDate } from "@/lib/formatters";
import type {
  ArchiveSummary,
  Conversation,
  ImportProgress,
  TranscriptRecord,
  VoiceNote,
  VoiceVaultPreferences,
} from "@/types/archive";

type PendingServerAction =
  | { type: "play"; note: VoiceNote }
  | { type: "mp3"; note: VoiceNote };

export default function HomePage() {
  const [view, setView] = useState<"landing" | "dashboard">("landing");
  const [importOpen, setImportOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const [archiveSummary, setArchiveSummary] = useState<ArchiveSummary | null>(
    null
  );
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [voiceNotes, setVoiceNotes] = useState<VoiceNote[]>([]);
  const [preferences, setPreferences] = useState<VoiceVaultPreferences>(
    DEFAULT_PREFERENCES
  );

  const [convertingIds, setConvertingIds] = useState<Set<string>>(new Set());
  const [transcribingIds, setTranscribingIds] = useState<Set<string>>(
    new Set()
  );
  const [pendingServerConsent, setPendingServerConsent] =
    useState<PendingServerAction | null>(null);

  const [bannerMessage, setBannerMessage] = useState<{
    type: "info" | "warning" | "error";
    text: string;
  } | null>(null);

  const prefsRef = useRef(preferences);
  prefsRef.current = preferences;

  const updateNoteAndPersist = useCallback(
    (id: string, updater: (n: VoiceNote) => VoiceNote) => {
      setVoiceNotes((prev) => {
        const next = prev.map((n) => (n.id === id ? updater(n) : n));
        const updated = next.find((n) => n.id === id);
        if (updated) void saveVoiceNoteToDb(updated);
        return next;
      });
    },
    []
  );

  const runServerConvertAndPlay = useCallback(async (note: VoiceNote) => {
    const record = await getAudioRecordFromDb(note.id);
    if (!record) {
      setBannerMessage({
        type: "error",
        text: "Audio data for this recording is no longer available in local storage.",
      });
      return;
    }

    if (record.derivedMp3Bytes) {
      audioPlayerEngine.activateConvertedBytes(note, record.derivedMp3Bytes);
      return;
    }

    setConvertingIds((prev) => new Set(prev).add(note.id));
    try {
      const converted = await convertAudioViaServer(
        record.originalBytes,
        note.originalFilename,
        record.mimeType,
        "mp3"
      );
      await saveDerivedMp3ToDb(note.id, converted.outputBytes);
      audioPlayerEngine.activateConvertedBytes(note, converted.outputBytes);
    } catch (err) {
      setBannerMessage({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not convert this audio format for browser playback.",
      });
    } finally {
      setConvertingIds((prev) => {
        const next = new Set(prev);
        next.delete(note.id);
        return next;
      });
    }
  }, []);

  // Wire persistent audio engine callbacks + warm load from IndexedDB on mount
  useEffect(() => {
    setPreferences(loadPreferences());

    audioPlayerEngine.setCallbacks({
      onDurationResolved: (noteId, durationSeconds) => {
        updateNoteAndPersist(noteId, (n) =>
          n.durationSeconds !== null ? n : { ...n, durationSeconds }
        );
      },
      onNeedsServerConversion: (note) => {
        if (prefsRef.current.serverConversionConsented) {
          void runServerConvertAndPlay(note);
        } else {
          setPendingServerConsent({ type: "play", note });
        }
      },
      onError: (message) => {
        setBannerMessage({ type: "error", text: message });
      },
    });

    let cancelled = false;
    loadArchiveStateFromDb()
      .then(async (loaded) => {
        if (cancelled) return;
        if (loaded.summary || loaded.voiceNotes.length > 0) {
          setArchiveSummary(loaded.summary);
          setConversations(loaded.conversations);
          setVoiceNotes(loaded.voiceNotes);

          // Pre-warm initial tracks in background for zero-lag playback & waveforms
          const warmBatch = loaded.voiceNotes.slice(0, 24);
          for (const note of warmBatch) {
            if (cancelled) break;
            await audioPlayerEngine.preloadNote(note);
          }
        }
      })
      .catch(() => {
        // IndexedDB unavailable or empty
      });

    return () => {
      cancelled = true;
      audioPlayerEngine.stopAndClear(true);
    };
  }, [runServerConvertAndPlay, updateNoteAndPersist]);

  const handleUpdatePreferences = useCallback(
    (next: VoiceVaultPreferences) => {
      prefsRef.current = next;
      setPreferences(next);
      savePreferences(next);
    },
    []
  );

  const handleStartImport = useCallback(
    async (
      file: File,
      signal: AbortSignal,
      onProgress: (progress: ImportProgress) => void,
      options: { replaceExisting: boolean }
    ) => {
      const result = await importChatArchive(file, {
        filename: file.name,
        sizeBytes: file.size,
        signal,
        onProgress,
      });

      if (options.replaceExisting) {
        audioPlayerEngine.stopAndClear(true);
      }

      await saveImportedArchiveToDb(
        result.summary,
        result.conversations,
        result.voiceNotes,
        result.blobsByNoteId,
        options.replaceExisting
      );

      // Ask the device OS/browser to protect offline archive storage from eviction
      void requestPersistentStorage().catch(() => {});

      // Immediately seed cache & decode waveforms for first batch so playback is instantaneous
      for (const note of result.voiceNotes.slice(0, 48)) {
        if (note.browserPlayable) {
          const bytes = result.blobsByNoteId.get(note.id);
          if (bytes) {
            audioPlayerEngine.seedCache(note.id, bytes, note.mimeType);
          }
        }
      }

      setArchiveSummary(result.summary);
      if (options.replaceExisting) {
        setConversations(result.conversations);
        setVoiceNotes(result.voiceNotes);
      } else {
        setConversations((prev) => [...prev, ...result.conversations]);
        setVoiceNotes((prev) => [...result.voiceNotes, ...prev]);
      }
      setView("dashboard");

      const platformName =
        result.summary.platform === "snapchat" ? "Snapchat" : "Instagram";

      if (result.summary.warnings.length > 0) {
        setBannerMessage({
          type: "warning",
          text: result.summary.warnings[0],
        });
      } else {
        setBannerMessage({
          type: "info",
          text: `${
            options.replaceExisting ? "Imported" : "Added"
          } ${result.voiceNotes.length} ${platformName} recording(s) across ${result.conversations.length} conversation(s) locally on your device.`,
        });
      }

      return { warning: result.summary.warnings[0] };
    },
    []
  );

  // Stable module-level bridge: never changes reference across renders!
  const handlePlayPause = useCallback((note: VoiceNote) => {
    void audioPlayerEngine.playOrToggle(note);
  }, []);

  const handleDownloadOriginal = useCallback(async (note: VoiceNote) => {
    const record = await getAudioRecordFromDb(note.id);
    if (!record) {
      setBannerMessage({
        type: "error",
        text: "Original recording data could not be found in local storage.",
      });
      return;
    }
    const filename = buildVoiceNoteDownloadFilename(note);
    triggerBlobDownload(record.originalBytes, record.mimeType, filename);
  }, []);

  const runDownloadMp3 = useCallback(
    async (note: VoiceNote, allowServerWithoutPrompt = false) => {
      const record = await getAudioRecordFromDb(note.id);
      if (!record) {
        setBannerMessage({
          type: "error",
          text: "Recording data could not be found in local storage.",
        });
        return;
      }

      const mp3Filename = buildVoiceNoteDownloadFilename(note, "mp3");

      if (note.detectedFormat === "mp3") {
        triggerBlobDownload(record.originalBytes, "audio/mpeg", mp3Filename);
        return;
      }

      if (record.derivedMp3Bytes) {
        triggerBlobDownload(record.derivedMp3Bytes, "audio/mpeg", mp3Filename);
        return;
      }

      setConvertingIds((prev) => new Set(prev).add(note.id));
      try {
        // First try 100% offline on-device transcoding (no server upload needed)
        const sourceBytes = record.derivedPlayableWavBytes ?? record.originalBytes;
        const sourceFormat = record.derivedPlayableWavBytes
          ? "wav"
          : note.detectedFormat;
        const clientMp3 = await convertAudioToMp3OnDevice(
          sourceBytes,
          sourceFormat
        );
        if (clientMp3) {
          await saveDerivedMp3ToDb(note.id, clientMp3);
          triggerBlobDownload(clientMp3, "audio/mpeg", mp3Filename);
          return;
        }

        // Fall back to server FFmpeg only for formats the device cannot decode
        if (!allowServerWithoutPrompt && !prefsRef.current.serverConversionConsented) {
          setPendingServerConsent({ type: "mp3", note });
          return;
        }

        const converted = await convertAudioViaServer(
          record.originalBytes,
          note.originalFilename,
          record.mimeType,
          "mp3",
          mp3Filename
        );
        await saveDerivedMp3ToDb(note.id, converted.outputBytes);
        triggerBlobDownload(converted.outputBytes, "audio/mpeg", mp3Filename);
      } catch (err) {
        setBannerMessage({
          type: "error",
          text:
            err instanceof Error
              ? err.message
              : "Could not convert recording to MP3.",
        });
      } finally {
        setConvertingIds((prev) => {
          const next = new Set(prev);
          next.delete(note.id);
          return next;
        });
      }
    },
    []
  );

  const handleDownloadMp3 = useCallback(
    async (note: VoiceNote) => {
      await runDownloadMp3(note, false);
    },
    [runDownloadMp3]
  );

  const handleShareNote = useCallback(async (note: VoiceNote) => {
    const record = await getAudioRecordFromDb(note.id);
    if (!record) {
      setBannerMessage({
        type: "error",
        text: "Original recording data could not be found in local storage.",
      });
      return;
    }

    const bytes = record.derivedMp3Bytes ?? record.originalBytes;
    const isMp3 = Boolean(record.derivedMp3Bytes);
    const mimeType = isMp3 ? "audio/mpeg" : record.mimeType;
    const filename = buildVoiceNoteDownloadFilename(
      note,
      isMp3 ? "mp3" : undefined
    );
    const title = note.title ?? note.sender ?? "Voice note";

    try {
      const outcome = await shareAudioFile(bytes, mimeType, filename, title);
      if (outcome === "unsupported") {
        triggerBlobDownload(bytes, mimeType, filename);
      }
    } catch {
      setBannerMessage({
        type: "error",
        text: "Could not open the device Share Sheet for this recording.",
      });
    }
  }, []);

  const handleDownloadMultiple = useCallback(async (notes: VoiceNote[]) => {
    for (let i = 0; i < notes.length; i++) {
      const note = notes[i];
      const record = await getAudioRecordFromDb(note.id);
      if (!record) continue;
      triggerBlobDownload(
        record.originalBytes,
        record.mimeType,
        buildVoiceNoteDownloadFilename(note)
      );
      if (i < notes.length - 1) {
        await new Promise((r) => setTimeout(r, 150));
      }
    }
  }, []);

  const handleDownloadZipSelected = useCallback(async (notes: VoiceNote[]) => {
    const zipBytes = await buildSelectedNotesZip(notes, async (note) => {
      const rec = await getAudioRecordFromDb(note.id);
      if (!rec) return null;
      return {
        bytes: rec.derivedMp3Bytes ?? rec.originalBytes,
        isDerivedMp3: Boolean(rec.derivedMp3Bytes),
      };
    });
    const datePart = formatIsoDate(Date.now());
    triggerBlobDownload(
      zipBytes,
      "application/zip",
      `VoiceVault_selected_${datePart}.zip`
    );
  }, []);

  const handleExportArchiveClick = useCallback(async () => {
    if (voiceNotes.length === 0) return;
    const zipBytes = await buildPortableVoiceVaultArchiveZip(
      archiveSummary,
      conversations,
      voiceNotes,
      async (note) => {
        const rec = await getAudioRecordFromDb(note.id);
        if (!rec) return null;
        return {
          bytes: rec.derivedMp3Bytes ?? rec.originalBytes,
          isDerivedMp3: Boolean(rec.derivedMp3Bytes),
        };
      }
    );
    const datePart = formatIsoDate(Date.now());
    triggerBlobDownload(
      zipBytes,
      "application/zip",
      `VoiceVault_archive_${datePart}.zip`
    );
  }, [archiveSummary, conversations, voiceNotes]);

  const handleTranscribe = useCallback(
    async (note: VoiceNote) => {
      const prefs = prefsRef.current;
      if (!prefs.transcriptionEnabled || !prefs.transcriptionConsented) {
        setBannerMessage({
          type: "warning",
          text: "Enable optional transcription in Settings and confirm consent before transcribing recordings.",
        });
        return;
      }

      const record = await getAudioRecordFromDb(note.id);
      if (!record) return;

      setTranscribingIds((prev) => new Set(prev).add(note.id));
      try {
        const copy = new Uint8Array(record.originalBytes.byteLength);
        copy.set(record.originalBytes);
        const file = new File([copy], note.originalFilename, {
          type: record.mimeType,
        });

        const formData = new FormData();
        formData.append("file", file);
        formData.append("consentConfirmed", "true");
        formData.append("providerId", prefs.selectedTranscriptionProvider);

        const res = await fetch("/api/transcribe", {
          method: "POST",
          headers: { "X-VoiceVault-Request": "1" },
          body: formData,
        });

        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            data.error ?? "Transcription request could not be completed."
          );
        }

        const transcript = (await res.json()) as TranscriptRecord;
        updateNoteAndPersist(note.id, (n) => ({ ...n, transcript }));
      } catch (err) {
        setBannerMessage({
          type: "error",
          text:
            err instanceof Error
              ? err.message
              : "Transcription failed cleanly without retaining audio.",
        });
      } finally {
        setTranscribingIds((prev) => {
          const next = new Set(prev);
          next.delete(note.id);
          return next;
        });
      }
    },
    [updateNoteAndPersist]
  );

  const handleToggleFavorite = useCallback(
    (id: string) =>
      updateNoteAndPersist(id, (n) => ({ ...n, favorite: !n.favorite })),
    [updateNoteAndPersist]
  );

  const handleBulkFavorite = useCallback((ids: string[]) => {
    const set = new Set(ids);
    setVoiceNotes((prev) => {
      const next = prev.map((n) =>
        set.has(n.id) ? { ...n, favorite: true } : n
      );
      void saveVoiceNotesBulkToDb(next.filter((n) => set.has(n.id)));
      return next;
    });
  }, []);

  const handleRenameNote = useCallback(
    (id: string, title: string | null) =>
      updateNoteAndPersist(id, (n) => ({ ...n, title })),
    [updateNoteAndPersist]
  );

  const handleUpdateNotes = useCallback(
    (id: string, notes: string) =>
      updateNoteAndPersist(id, (n) => ({ ...n, notes })),
    [updateNoteAndPersist]
  );

  const handleAddTag = useCallback(
    (id: string, tag: string) =>
      updateNoteAndPersist(id, (n) =>
        n.tags.includes(tag) ? n : { ...n, tags: [...n.tags, tag] }
      ),
    [updateNoteAndPersist]
  );

  const handleBulkAddTag = useCallback((ids: string[], tag: string) => {
    const set = new Set(ids);
    setVoiceNotes((prev) => {
      const next = prev.map((n) =>
        set.has(n.id) && !n.tags.includes(tag)
          ? { ...n, tags: [...n.tags, tag] }
          : n
      );
      void saveVoiceNotesBulkToDb(next.filter((n) => set.has(n.id)));
      return next;
    });
  }, []);

  const handleRemoveTag = useCallback(
    (id: string, tag: string) =>
      updateNoteAndPersist(id, (n) => ({
        ...n,
        tags: n.tags.filter((t) => t !== tag),
      })),
    [updateNoteAndPersist]
  );

  const handleAssignUnmatched = useCallback(
    (
      noteId: string,
      assignment: {
        conversationId: string | null;
        conversationTitle: string | null;
        sender: string | null;
        timestamp: number | null;
      }
    ) =>
      updateNoteAndPersist(noteId, (n) => ({
        ...n,
        conversationId: assignment.conversationId,
        conversationTitle: assignment.conversationTitle,
        sender: assignment.sender,
        timestamp: assignment.timestamp,
        matchStatus:
          assignment.conversationTitle &&
          assignment.sender &&
          assignment.timestamp
            ? "matched"
            : "partial",
      })),
    [updateNoteAndPersist]
  );

  const handleDeleteTranscript = useCallback(
    (id: string) =>
      updateNoteAndPersist(id, (n) => ({ ...n, transcript: null })),
    [updateNoteAndPersist]
  );

  const handleClearAllTranscripts = useCallback(() => {
    setVoiceNotes((prev) => {
      const next = prev.map((n) => ({ ...n, transcript: null }));
      void saveVoiceNotesBulkToDb(next);
      return next;
    });
  }, []);

  const handleDeleteNotes = useCallback((ids: string[]) => {
    const set = new Set(ids);
    audioPlayerEngine.evictNotes(ids);
    setVoiceNotes((prev) => prev.filter((n) => !set.has(n.id)));
    void deleteVoiceNotesFromDb(ids);
  }, []);

  const handleClearLocalArchive = useCallback(() => {
    audioPlayerEngine.stopAndClear(true);
    setArchiveSummary(null);
    setConversations([]);
    setVoiceNotes([]);
    void clearAllArchiveDataFromDb();
  }, []);

  return (
    <>
      {view === "landing" ? (
        <LandingView
          existingNoteCount={voiceNotes.length}
          onImportClick={() => setImportOpen(true)}
          onHowItWorksClick={() => setGuideOpen(true)}
          onOpenDashboard={() => setView("dashboard")}
        />
      ) : (
        <DashboardShell
          archiveSummary={archiveSummary}
          conversations={conversations}
          voiceNotes={voiceNotes}
          preferences={preferences}
          convertingIds={convertingIds}
          transcribingIds={transcribingIds}
          bannerMessage={bannerMessage}
          onDismissBanner={() => setBannerMessage(null)}
          onUpdatePreferences={handleUpdatePreferences}
          onImportClick={() => setImportOpen(true)}
          onExportArchiveClick={handleExportArchiveClick}
          onGoHome={() => setView("landing")}
          onPlayPause={handlePlayPause}
          onDownloadOriginal={handleDownloadOriginal}
          onDownloadMp3={handleDownloadMp3}
          onShare={handleShareNote}
          onDownloadMultiple={handleDownloadMultiple}
          onDownloadZipSelected={handleDownloadZipSelected}
          onToggleFavorite={handleToggleFavorite}
          onBulkFavorite={handleBulkFavorite}
          onRenameNote={handleRenameNote}
          onUpdateNotes={handleUpdateNotes}
          onAddTag={handleAddTag}
          onBulkAddTag={handleBulkAddTag}
          onRemoveTag={handleRemoveTag}
          onAssignUnmatched={handleAssignUnmatched}
          onTranscribe={handleTranscribe}
          onDeleteTranscript={handleDeleteTranscript}
          onClearAllTranscripts={handleClearAllTranscripts}
          onDeleteNotes={handleDeleteNotes}
          onClearLocalArchive={handleClearLocalArchive}
        />
      )}

      <ImportModal
        open={importOpen}
        existingNoteCount={voiceNotes.length}
        onClose={() => setImportOpen(false)}
        onHowItWorks={() => {
          setImportOpen(false);
          setGuideOpen(true);
        }}
        onStartImport={handleStartImport}
      />

      <OnboardingGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        onStartImport={() => setImportOpen(true)}
      />

      <ConfirmDialog
        open={Boolean(pendingServerConsent)}
        title="Processed on our server: Convert audio via FFmpeg?"
        description={
          pendingServerConsent?.type === "play"
            ? `Your browser cannot play ${pendingServerConsent.note.detectedFormat.toUpperCase()} natively. VoiceVault can send only this single audio file to our server's FFmpeg converter to create a playable MP3 copy. Your original recording stays intact, and temporary server files are deleted immediately after conversion.`
            : "Generating an MP3 copy sends only this single audio recording to our server's FFmpeg converter. Your original recording on your device is preserved intact, and temporary server files are deleted immediately after conversion."
        }
        confirmLabel="Convert on Server"
        onConfirm={() => {
          const action = pendingServerConsent;
          setPendingServerConsent(null);
          if (!action) return;
          handleUpdatePreferences({
            ...preferences,
            serverConversionConsented: true,
          });
          if (action.type === "play") {
            void runServerConvertAndPlay(action.note);
          } else {
            void runDownloadMp3(action.note, true);
          }
        }}
        onCancel={() => setPendingServerConsent(null)}
      />
    </>
  );
}
