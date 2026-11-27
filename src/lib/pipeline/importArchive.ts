import { analyzeAudioFile } from "@/lib/audio/metadata";
import {
  matchAudioToConversations,
  type AudioEntryCandidate,
} from "@/lib/matcher/mediaMatcher";
import { defaultArchiveParserRegistry } from "@/lib/parsers/registry";
import { safeExtractZip, type SafeZipOptions } from "@/lib/zip/safeZip";
import {
  VoiceVaultError,
  type ArchiveSummary,
  type Conversation,
  type ImportProgress,
  type VoiceNote,
} from "@/types/archive";

export interface ImportArchiveResult {
  summary: ArchiveSummary;
  conversations: Conversation[];
  voiceNotes: VoiceNote[];
  blobsByNoteId: Map<string, Uint8Array>;
}

const STRUCTURED_DOC_RE = /\.(json|html?)$/i;

export async function importChatArchive(
  source: Blob | Uint8Array,
  options: {
    filename: string;
    sizeBytes?: number;
    signal?: AbortSignal;
    onProgress?: (progress: ImportProgress) => void;
    zipOptions?: Partial<SafeZipOptions>;
    probeBrowserDuration?: boolean;
  }
): Promise<ImportArchiveResult> {
  const {
    filename,
    sizeBytes = source instanceof Uint8Array ? source.byteLength : source.size,
    signal,
    onProgress,
    zipOptions,
    probeBrowserDuration = true,
  } = options;

  const checkCancelled = () => {
    if (signal?.aborted) {
      throw new VoiceVaultError("CANCELLED", "Import cancelled.");
    }
  };

  onProgress?.({
    stage: "extracting",
    message: "Safely inspecting and extracting archive...",
    percent: 10,
  });

  const zipResult = await safeExtractZip(source, {
    ...zipOptions,
    filename,
    signal,
    onProgress: (p) => {
      const pct =
        p.totalBytes > 0 ? 10 + Math.round((p.bytesRead / p.totalBytes) * 35) : 25;
      onProgress?.({
        stage: "extracting",
        message: "Safely extracting archive entries...",
        percent: pct,
        entriesProcessed: p.entriesProcessed,
      });
    },
  });

  checkCancelled();

  onProgress?.({
    stage: "detecting",
    message: "Detecting Instagram or Snapchat export structure...",
    percent: 50,
  });

  const parserResult = defaultArchiveParserRegistry.parse(zipResult.entries);

  checkCancelled();

  onProgress?.({
    stage: "analyzing_audio",
    message: "Validating audio file signatures and metadata...",
    percent: 65,
  });

  const audioEntries = zipResult.entries.filter(
    (entry) => !STRUCTURED_DOC_RE.test(entry.archivePath)
  );

  const analyzedCandidates: AudioEntryCandidate[] = [];
  for (let i = 0; i < audioEntries.length; i++) {
    checkCancelled();
    const entry = audioEntries[i];
    const analysis = await analyzeAudioFile(
      entry.bytes,
      entry.originalFilename,
      { probeBrowserDuration }
    );
    analyzedCandidates.push({ entry, analysis });

    if (audioEntries.length > 0 && (i % 10 === 0 || i === audioEntries.length - 1)) {
      const pct = 65 + Math.round(((i + 1) / audioEntries.length) * 20);
      onProgress?.({
        stage: "analyzing_audio",
        message: `Inspecting audio file ${i + 1} of ${audioEntries.length}...`,
        percent: pct,
      });
    }
  }

  checkCancelled();

  onProgress?.({
    stage: "matching",
    message: "Matching audio recordings to conversations...",
    percent: 88,
  });

  const importedAt = Date.now();
  const archiveId = `arch-${importedAt}-${Math.random().toString(36).slice(2, 7)}`;

  // Namespace conversation IDs per archive so merging Instagram + Snapchat archives never collides
  const namespacedConversations: Conversation[] = parserResult.conversations.map(
    (c) => {
      const scopedConvId = `${archiveId}:${c.id}`;
      return {
        ...c,
        id: scopedConvId,
        platform: c.platform ?? parserResult.platform,
        messages: c.messages.map((m) => ({
          ...m,
          id: `${archiveId}:${m.id}`,
          conversationId: scopedConvId,
        })),
      };
    }
  );

  const matchResult = matchAudioToConversations(
    archiveId,
    namespacedConversations,
    analyzedCandidates,
    importedAt,
    parserResult.platform
  );

  if (matchResult.voiceNotes.length === 0) {
    throw new VoiceVaultError(
      "NO_VOICE_NOTES",
      "We found your conversations, but no supported audio messages were detected.",
      "Your conversations were readable, but no valid voice notes or audio files were present in this export."
    );
  }

  onProgress?.({
    stage: "indexing",
    message: "Building searchable VoiceVault index...",
    percent: 96,
  });

  const messageCount = namespacedConversations.reduce(
    (sum, c) => sum + c.messages.length,
    0
  );
  const unmatchedCount = matchResult.voiceNotes.filter(
    (n) => n.matchStatus === "unmatched" || n.matchStatus === "partial"
  ).length;

  const warnings = [
    ...zipResult.warnings,
    ...parserResult.warnings,
    ...matchResult.warnings,
  ];

  const summary: ArchiveSummary = {
    id: archiveId,
    platform: parserResult.platform,
    filename,
    sizeBytes,
    importedAt,
    parserId: parserResult.parserId,
    parserLabel: parserResult.parserLabel,
    conversationCount: namespacedConversations.length,
    messageCount,
    voiceNoteCount: matchResult.voiceNotes.length,
    unmatchedCount,
    warnings,
  };

  onProgress?.({
    stage: "complete",
    message: "Archive indexed locally.",
    percent: 100,
  });

  return {
    summary,
    conversations: namespacedConversations,
    voiceNotes: matchResult.voiceNotes,
    blobsByNoteId: matchResult.blobsByNoteId,
  };
}

export const importInstagramArchive = importChatArchive;
