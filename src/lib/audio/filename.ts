import { formatIsoDate } from "@/lib/formatters";
import { sanitizeFilenameSegment } from "@/lib/security/sanitize";
import type { AudioFormat, VoiceNote } from "@/types/archive";

const FORMAT_EXT_MAP: Record<AudioFormat, string> = {
  m4a: "m4a",
  mp4: "mp4",
  mp3: "mp3",
  wav: "wav",
  ogg: "ogg",
  opus: "opus",
  webm: "webm",
  aac: "aac",
  amr: "amr",
  flac: "flac",
  caf: "caf",
  "3gp": "3gp",
  unknown: "bin",
};

/**
 * Generates a sanitized download filename following the spec:
 * VoiceVault_[sender]_[YYYY-MM-DD]_[unique-id].[ext]
 */
export function buildVoiceNoteDownloadFilename(
  note: Pick<
    VoiceNote,
    "id" | "sender" | "timestamp" | "detectedFormat" | "originalFilename"
  >,
  targetExtension?: string
): string {
  const safeSender = sanitizeFilenameSegment(note.sender, "Unknown");
  const datePart = formatIsoDate(note.timestamp);
  const shortId = sanitizeFilenameSegment(note.id, "note", 12);

  let ext = targetExtension
    ? sanitizeFilenameSegment(targetExtension, "mp3", 8).toLowerCase()
    : FORMAT_EXT_MAP[note.detectedFormat] ?? "bin";

  if (ext === "bin") {
    const origExt = note.originalFilename.split(".").pop();
    if (origExt && /^[a-z0-9]{1,6}$/i.test(origExt)) {
      ext = origExt.toLowerCase();
    }
  }

  return `VoiceVault_${safeSender}_${datePart}_${shortId}.${ext}`;
}

/**
 * Generates portable archive filename inside /voice-notes/ for VoiceVault export:
 * [sender]_[YYYY-MM-DD]_[seq].[ext]
 */
export function buildArchiveExportVoiceFilename(
  note: Pick<VoiceNote, "sender" | "timestamp" | "detectedFormat">,
  sequenceNumber: number,
  extensionOverride?: string
): string {
  const safeSender = sanitizeFilenameSegment(note.sender, "Unknown");
  const datePart = formatIsoDate(note.timestamp);
  const seq = String(sequenceNumber).padStart(3, "0");
  const ext =
    extensionOverride ?? FORMAT_EXT_MAP[note.detectedFormat] ?? "bin";
  return `${safeSender}_${datePart}_${seq}.${ext}`;
}
