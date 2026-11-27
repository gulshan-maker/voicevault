import { strToU8, zipSync, type Zippable } from "fflate";
import {
  buildArchiveExportVoiceFilename,
  buildVoiceNoteDownloadFilename,
} from "@/lib/audio/filename";
import type { ArchiveSummary, Conversation, VoiceNote } from "@/types/archive";

export interface NoteAudioLookupResult {
  bytes: Uint8Array;
  isDerivedMp3?: boolean;
}

export type NoteAudioLookup = (
  note: VoiceNote
) => Promise<NoteAudioLookupResult | null> | NoteAudioLookupResult | null;

/**
 * Packages selected voice notes into a downloadable ZIP with sanitized filenames
 * and an accompanying metadata manifest.
 */
export async function buildSelectedNotesZip(
  notes: VoiceNote[],
  lookupAudio: NoteAudioLookup
): Promise<Uint8Array> {
  const tree: Zippable = {};
  const manifest: Array<Record<string, unknown>> = [];
  const usedNames = new Set<string>();

  for (const note of notes) {
    const audio = await lookupAudio(note);
    if (!audio) continue;

    let name = buildVoiceNoteDownloadFilename(
      note,
      audio.isDerivedMp3 ? "mp3" : undefined
    );
    if (usedNames.has(name)) {
      const dot = name.lastIndexOf(".");
      const stem = dot > 0 ? name.slice(0, dot) : name;
      const ext = dot > 0 ? name.slice(dot) : "";
      let n = 2;
      while (usedNames.has(`${stem}_${n}${ext}`)) n++;
      name = `${stem}_${n}${ext}`;
    }
    usedNames.add(name);

    // Level 0 (store) keeps already-compressed audio fast and lossless
    tree[`voice-notes/${name}`] = [audio.bytes, { level: 0 }];

    manifest.push({
      id: note.id,
      exportedFilename: name,
      originalFilename: note.originalFilename,
      classification: note.classification,
      sender: note.sender ?? "Unknown sender",
      conversation: note.conversationTitle ?? "Unknown conversation",
      timestamp: note.timestamp ? new Date(note.timestamp).toISOString() : null,
      durationSeconds: note.durationSeconds,
      format: audio.isDerivedMp3 ? "mp3" : note.detectedFormat,
      favorite: note.favorite,
      tags: note.tags,
      notes: note.notes,
    });
  }

  tree["metadata.json"] = strToU8(
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        generator: "VoiceVault",
        count: manifest.length,
        voiceNotes: manifest,
      },
      null,
      2
    )
  );

  return zipSync(tree);
}

/**
 * Exports a complete portable VoiceVault archive ZIP (Section 22):
 * /voice-notes/
 * /metadata.json
 * /transcripts/
 */
export async function buildPortableVoiceVaultArchiveZip(
  summary: ArchiveSummary | null,
  conversations: Conversation[],
  notes: VoiceNote[],
  lookupAudio: NoteAudioLookup
): Promise<Uint8Array> {
  const tree: Zippable = {};
  const usedFilenames = new Set<string>();
  const exportedNotes: Array<Record<string, unknown>> = [];

  for (let i = 0; i < notes.length; i++) {
    const note = notes[i];
    const audio = await lookupAudio(note);
    const extOverride = audio?.isDerivedMp3 ? "mp3" : undefined;

    let seq = i + 1;
    let exportFilename = buildArchiveExportVoiceFilename(
      note,
      seq,
      extOverride
    );
    while (usedFilenames.has(exportFilename)) {
      seq++;
      exportFilename = buildArchiveExportVoiceFilename(
        note,
        seq,
        extOverride
      );
    }
    usedFilenames.add(exportFilename);

    if (audio) {
      tree[`voice-notes/${exportFilename}`] = [audio.bytes, { level: 0 }];
    }

    let transcriptPath: string | null = null;
    if (note.transcript) {
      const stem = exportFilename.replace(/\.[^.]+$/, "");
      transcriptPath = `transcripts/${stem}.txt`;
      const header = [
        `Sender: ${note.sender ?? "Unknown sender"}`,
        `Conversation: ${note.conversationTitle ?? "Unknown conversation"}`,
        `Date: ${note.timestamp ? new Date(note.timestamp).toISOString() : "Unknown date"}`,
        `Provider: ${note.transcript.provider}`,
        `Language: ${note.transcript.language ?? "Unknown"}`,
        "",
        note.transcript.transcript,
      ].join("\n");
      tree[transcriptPath] = strToU8(header);
    }

    exportedNotes.push({
      id: note.id,
      platform: note.platform ?? null,
      title: note.title,
      exportedPath: audio ? `voice-notes/${exportFilename}` : null,
      transcriptPath,
      originalFilename: note.originalFilename,
      originalArchivePath: note.archivePath,
      classification: note.classification,
      matchStatus: note.matchStatus,
      sender: note.sender ?? "Unknown sender",
      conversationId: note.conversationId,
      conversationTitle: note.conversationTitle ?? "Unknown conversation",
      timestamp: note.timestamp ? new Date(note.timestamp).toISOString() : null,
      durationSeconds: note.durationSeconds,
      sizeBytes: note.sizeBytes,
      mimeType: note.mimeType,
      detectedFormat: note.detectedFormat,
      favorite: note.favorite,
      tags: note.tags,
      notes: note.notes,
      transcript: note.transcript,
    });
  }

  const metadataPayload = {
    schemaVersion: "voicevault-export-1.0",
    exportedAt: new Date().toISOString(),
    disclaimer:
      "VoiceVault is an independent tool. It is not affiliated with, endorsed by, or sponsored by Instagram, Meta, Snapchat, or Snap Inc.",
    sourceArchive: summary
      ? {
          platform: summary.platform ?? null,
          filename: summary.filename,
          importedAt: new Date(summary.importedAt).toISOString(),
          parserId: summary.parserId,
          parserLabel: summary.parserLabel,
        }
      : null,
    conversations: conversations.map((c) => ({
      id: c.id,
      platform: c.platform ?? null,
      title: c.title,
      participants: c.participants,
      messageCount: c.messages.length,
    })),
    voiceNotes: exportedNotes,
  };

  tree["metadata.json"] = strToU8(JSON.stringify(metadataPayload, null, 2));
  return zipSync(tree);
}
