import { normalizeArchiveUri } from "@/lib/parsers/encoding";
import { sanitizeDisplayText } from "@/lib/security/sanitize";
import type { AnalyzedAudioFile } from "@/lib/audio/metadata";
import type { ExtractedZipEntry } from "@/lib/zip/safeZip";
import type {
  Conversation,
  MatchStatus,
  MediaClassification,
  Message,
  MessageMediaRef,
  SourcePlatform,
  VoiceNote,
} from "@/types/archive";

export interface AudioEntryCandidate {
  entry: ExtractedZipEntry;
  analysis: AnalyzedAudioFile;
}

export interface MediaMatchResult {
  voiceNotes: VoiceNote[];
  blobsByNoteId: Map<string, Uint8Array>;
  missingMediaUris: string[];
  corruptedAudioFiles: Array<{ filename: string; reason: string }>;
  duplicateNoteCount: number;
  warnings: string[];
}

function getBasename(path: string): string {
  const parts = path.split("/");
  return parts[parts.length - 1] ?? path;
}

function extractFolderConversationHint(archivePath: string): string | null {
  const match = archivePath.match(
    /(?:^|\/)(?:inbox|archived_threads|message_requests|filtered_threads)\/([^/]+)\//i
  );
  if (!match?.[1]) return null;
  const rawFolder = match[1];
  if (/^unmatched$/i.test(rawFolder) || /^unknown/i.test(rawFolder)) {
    return null;
  }
  // Strip trailing numeric thread IDs like sarah_101 -> sarah
  const stripped = rawFolder.replace(/_\d{3,}$/, "").replace(/[_-]+/g, " ");
  const clean = sanitizeDisplayText(stripped, 80);
  return clean || null;
}

function extractFilenameDateHint(filename: string): number | null {
  const match = filename.match(/(20\d{2}|19\d{2})[-_](\d{2})[-_](\d{2})/);
  if (!match) return null;
  const parsed = Date.parse(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`);
  return Number.isFinite(parsed) ? parsed : null;
}

function isAudioUriCandidate(uri: string, kind: MessageMediaRef["kind"]): boolean {
  if (kind === "audio") return true;
  return /\.(m4a|mp4|mp3|wav|ogg|oga|opus|webm|aac|amr|flac|caf|3gp)$/i.test(
    uri
  );
}

/**
 * Matches verified audio files from the archive to parsed conversations and messages.
 * Never fabricates missing sender, conversation, or timestamp metadata.
 */
export function matchAudioToConversations(
  archiveId: string,
  conversations: Conversation[],
  audioCandidates: AudioEntryCandidate[],
  importedAt = Date.now(),
  defaultPlatform?: SourcePlatform
): MediaMatchResult {
  const warnings: string[] = [];
  const missingMediaUris: string[] = [];
  const corruptedAudioFiles: Array<{ filename: string; reason: string }> = [];

  const validCandidates = audioCandidates.filter((c) => {
    if (!c.analysis.valid) {
      corruptedAudioFiles.push({
        filename: c.entry.originalFilename,
        reason: c.analysis.corruptedReason ?? "Invalid or corrupted audio file.",
      });
      return false;
    }
    return true;
  });

  if (corruptedAudioFiles.length > 0) {
    warnings.push(
      `Skipped ${corruptedAudioFiles.length} corrupted or non-audio file(s) (${corruptedAudioFiles
        .slice(0, 3)
        .map((c) => c.filename)
        .join(", ")}).`
    );
  }

  // Index valid candidates by normalized path and suffix/basename
  const byExactPath = new Map<string, AudioEntryCandidate[]>();
  const byLowerPath = new Map<string, AudioEntryCandidate[]>();

  for (const cand of validCandidates) {
    const norm = normalizeArchiveUri(cand.entry.archivePath);
    const exactList = byExactPath.get(norm) ?? [];
    exactList.push(cand);
    byExactPath.set(norm, exactList);

    const lowerList = byLowerPath.get(norm.toLowerCase()) ?? [];
    lowerList.push(cand);
    byLowerPath.set(norm.toLowerCase(), lowerList);
  }

  const resolveCandidate = (
    rawUri: string,
    convSourcePath?: string
  ): AudioEntryCandidate | null => {
    const norm = normalizeArchiveUri(rawUri);
    const exact = byExactPath.get(norm) ?? byLowerPath.get(norm.toLowerCase());
    if (exact && exact.length > 0) {
      return exact[0];
    }

    // Try relative to conversation directory if URI is a partial path
    if (convSourcePath) {
      const idx = convSourcePath.lastIndexOf("/");
      const convDir = idx >= 0 ? convSourcePath.slice(0, idx) : "";
      if (convDir) {
        const base = getBasename(norm);
        const withinThread = validCandidates.filter(
          (c) =>
            c.entry.archivePath.startsWith(`${convDir}/`) &&
            (c.entry.archivePath.endsWith(`/${norm}`) ||
              getBasename(c.entry.archivePath) === base)
        );
        if (withinThread.length === 1) {
          return withinThread[0];
        }
      }
    }

    // Fallback: unique archive-wide suffix match (e.g., missing leading directory)
    const suffixMatches = validCandidates.filter((c) =>
      c.entry.archivePath.toLowerCase().endsWith(`/${norm.toLowerCase()}`)
    );
    if (suffixMatches.length === 1) {
      return suffixMatches[0];
    }

    return null;
  };

  const voiceNotes: VoiceNote[] = [];
  const blobsByNoteId = new Map<string, Uint8Array>();
  const matchedEntryIds = new Set<string>();
  const seenHashes = new Set<string>();
  let duplicateNoteCount = 0;

  const createNoteId = (idx: number) => `${archiveId}-vn-${idx}`;

  const pushNote = (
    cand: AudioEntryCandidate,
    classification: MediaClassification,
    matchStatus: MatchStatus,
    conv: Conversation | null,
    msg: Message | null,
    ref: MessageMediaRef | null
  ) => {
    const noteId = createNoteId(voiceNotes.length + 1);
    const hash = cand.analysis.contentHash;
    if (seenHashes.has(hash)) {
      duplicateNoteCount++;
    } else {
      seenHashes.add(hash);
    }

    const convTitle =
      conv &&
      conv.title &&
      conv.title.toLowerCase() !== "unknown conversation"
        ? conv.title
        : null;

    const sender = msg?.sender ? msg.sender : null;
    const timestamp = msg?.timestamp ?? ref?.creationTimestampMs ?? null;

    // If matched to message, verify whether key metadata exists
    let resolvedStatus: MatchStatus = matchStatus;
    if (matchStatus === "matched" && (!sender || !timestamp || !convTitle)) {
      resolvedStatus = "partial";
    }

    const note: VoiceNote = {
      id: noteId,
      archiveId,
      platform: conv?.platform ?? defaultPlatform,
      title: null,
      classification,
      matchStatus: resolvedStatus,
      conversationId: conv?.id ?? null,
      conversationTitle: convTitle,
      sender,
      timestamp,
      importedAt,
      messageId: msg?.id ?? null,
      archivePath: cand.entry.archivePath,
      originalFilename: cand.entry.originalFilename,
      mimeType: cand.analysis.mimeType,
      detectedFormat: cand.analysis.format,
      extensionMismatch: cand.analysis.extensionMismatch,
      sizeBytes: cand.analysis.sizeBytes,
      durationSeconds: cand.analysis.durationSeconds ?? ref?.durationSeconds ?? null,
      browserPlayable: cand.analysis.browserPlayable,
      possibleConversationHint:
        resolvedStatus === "matched"
          ? null
          : convTitle ?? extractFolderConversationHint(cand.entry.archivePath),
      possibleDateHint:
        resolvedStatus === "matched"
          ? null
          : timestamp ?? extractFilenameDateHint(cand.entry.originalFilename),
      favorite: false,
      tags: [],
      notes: "",
      transcript: null,
      contentHash: hash,
    };

    voiceNotes.push(note);
    blobsByNoteId.set(noteId, cand.entry.bytes);
  };

  for (const conv of conversations) {
    for (const msg of conv.messages) {
      for (const ref of msg.media) {
        if (!isAudioUriCandidate(ref.uri, ref.kind)) continue;

        const cand = resolveCandidate(ref.uri, conv.sourcePath);
        if (!cand) {
          missingMediaUris.push(ref.uri);
          continue;
        }

        matchedEntryIds.add(cand.entry.entryId);
        const classification: MediaClassification =
          ref.kind === "audio" ? "voice_message" : "audio_file";
        pushNote(cand, classification, "matched", conv, msg, ref);
      }
    }
  }

  if (missingMediaUris.length > 0) {
    warnings.push(
      `${missingMediaUris.length} audio reference(s) in messages pointed to missing files in the ZIP archive.`
    );
  }

  // Remaining valid audio files not linked to any message -> Unknown / Unmatched
  let unmatchedCount = 0;
  for (const cand of validCandidates) {
    if (matchedEntryIds.has(cand.entry.entryId)) continue;
    unmatchedCount++;
    pushNote(cand, "audio_file", "unmatched", null, null, null);
  }

  if (unmatchedCount > 0) {
    warnings.push(
      `We found audio files, but couldn't confidently match some of them to messages (${unmatchedCount} placed in Unknown / Unmatched).`
    );
  }

  return {
    voiceNotes,
    blobsByNoteId,
    missingMediaUris,
    corruptedAudioFiles,
    duplicateNoteCount,
    warnings,
  };
}
