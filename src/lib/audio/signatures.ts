import type { AudioFormat } from "@/types/archive";

export interface AudioSignatureResult {
  valid: boolean;
  format: AudioFormat;
  mimeType: string;
  browserPlayable: boolean;
  extensionMismatch: boolean;
  corruptedReason?: string;
}

const EXTENSION_TO_FORMAT: Record<string, AudioFormat> = {
  m4a: "m4a",
  mp4: "mp4",
  mp3: "mp3",
  wav: "wav",
  ogg: "ogg",
  oga: "ogg",
  opus: "opus",
  webm: "webm",
  aac: "aac",
  amr: "amr",
  flac: "flac",
  caf: "caf",
  "3gp": "3gp",
};

function readAscii(bytes: Uint8Array, offset: number, len: number): string {
  if (offset + len > bytes.length) return "";
  let out = "";
  for (let i = 0; i < len; i++) {
    out += String.fromCharCode(bytes[offset + i]);
  }
  return out;
}

function indexOfAscii(bytes: Uint8Array, needle: string, maxSearch = 512): number {
  const limit = Math.min(bytes.length - needle.length, maxSearch);
  for (let i = 0; i <= limit; i++) {
    let ok = true;
    for (let j = 0; j < needle.length; j++) {
      if (bytes[i + j] !== needle.charCodeAt(j)) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
  }
  return -1;
}

function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  if (idx <= 0 || idx === filename.length - 1) return "";
  return filename.slice(idx + 1).toLowerCase();
}

function hasLikelyNonAudioSignature(bytes: Uint8Array): boolean {
  const prefix = readAscii(bytes, 0, Math.min(32, bytes.length)).trimStart();
  if (
    prefix.startsWith("<!DOCTYPE") ||
    prefix.startsWith("<html") ||
    prefix.startsWith("<script") ||
    prefix.startsWith("<?xml") ||
    prefix.startsWith("%PDF") ||
    prefix.startsWith("{")
  ) {
    return true;
  }
  // MZ (PE executable) or ELF
  if (
    (bytes[0] === 0x4d && bytes[1] === 0x5a) ||
    (bytes[0] === 0x7f &&
      bytes[1] === 0x45 &&
      bytes[2] === 0x4c &&
      bytes[3] === 0x46)
  ) {
    return true;
  }
  // PNG or JPEG
  if (
    (bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47) ||
    (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
  ) {
    return true;
  }
  return false;
}

function isCompatibleExtension(ext: string, detected: AudioFormat): boolean {
  if (!ext) return true;
  const claimed = EXTENSION_TO_FORMAT[ext];
  if (!claimed) return false;
  if (claimed === detected) return true;
  if (
    (claimed === "m4a" && detected === "mp4") ||
    (claimed === "mp4" && detected === "m4a") ||
    (claimed === "ogg" && detected === "opus") ||
    (claimed === "opus" && detected === "ogg")
  ) {
    return true;
  }
  return false;
}

/**
 * Inspects file magic bytes to validate and classify real audio formats.
 * Never trusts filename extensions alone.
 */
export function detectAudioSignature(
  bytes: Uint8Array,
  filename: string
): AudioSignatureResult {
  const ext = getFileExtension(filename);

  if (bytes.byteLength < 12) {
    return {
      valid: false,
      format: "unknown",
      mimeType: "application/octet-stream",
      browserPlayable: false,
      extensionMismatch: false,
      corruptedReason: "Audio file is empty or truncated.",
    };
  }

  if (hasLikelyNonAudioSignature(bytes)) {
    return {
      valid: false,
      format: "unknown",
      mimeType: "application/octet-stream",
      browserPlayable: false,
      extensionMismatch: Boolean(EXTENSION_TO_FORMAT[ext]),
      corruptedReason: "File contents do not match a valid audio container.",
    };
  }

  // 1. WAV: RIFF....WAVE
  if (readAscii(bytes, 0, 4) === "RIFF" && readAscii(bytes, 8, 4) === "WAVE") {
    if (bytes.byteLength < 44 || indexOfAscii(bytes, "fmt ", 128) < 0) {
      return {
        valid: false,
        format: "wav",
        mimeType: "audio/wav",
        browserPlayable: false,
        extensionMismatch: !isCompatibleExtension(ext, "wav"),
        corruptedReason: "WAV header is incomplete or corrupted.",
      };
    }
    return {
      valid: true,
      format: "wav",
      mimeType: "audio/wav",
      browserPlayable: true,
      extensionMismatch: !isCompatibleExtension(ext, "wav"),
    };
  }

  // 2. ISO BMFF: M4A / MP4 / 3GP (ftyp at offset 4)
  if (readAscii(bytes, 4, 4) === "ftyp") {
    const brand = readAscii(bytes, 8, 4);
    if (brand.startsWith("3gp") || brand.startsWith("3g2")) {
      return {
        valid: true,
        format: "3gp",
        mimeType: "audio/3gpp",
        browserPlayable: false,
        extensionMismatch: !isCompatibleExtension(ext, "3gp"),
      };
    }
    const format: AudioFormat =
      brand.startsWith("M4A") ||
      brand.startsWith("M4B") ||
      ext === "m4a"
        ? "m4a"
        : "mp4";
    return {
      valid: true,
      format,
      mimeType: "audio/mp4",
      browserPlayable: true,
      extensionMismatch: !isCompatibleExtension(ext, format),
    };
  }

  // 3. OGG / Opus
  if (readAscii(bytes, 0, 4) === "OggS") {
    const isOpus = indexOfAscii(bytes, "OpusHead", 128) >= 0;
    const format: AudioFormat = isOpus ? "opus" : "ogg";
    return {
      valid: true,
      format,
      mimeType: isOpus ? "audio/opus" : "audio/ogg",
      browserPlayable: true,
      extensionMismatch: !isCompatibleExtension(ext, format),
    };
  }

  // 4. FLAC
  if (readAscii(bytes, 0, 4) === "fLaC") {
    return {
      valid: true,
      format: "flac",
      mimeType: "audio/flac",
      browserPlayable: true,
      extensionMismatch: !isCompatibleExtension(ext, "flac"),
    };
  }

  // 5. WebM / Matroska EBML
  if (
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return {
      valid: true,
      format: "webm",
      mimeType: "audio/webm",
      browserPlayable: true,
      extensionMismatch: !isCompatibleExtension(ext, "webm"),
    };
  }

  // 6. AMR
  if (readAscii(bytes, 0, 5) === "#!AMR") {
    return {
      valid: true,
      format: "amr",
      mimeType: "audio/amr",
      browserPlayable: false,
      extensionMismatch: !isCompatibleExtension(ext, "amr"),
    };
  }

  // 7. Apple CAF
  if (readAscii(bytes, 0, 4) === "caff") {
    return {
      valid: true,
      format: "caf",
      mimeType: "audio/x-caf",
      browserPlayable: false,
      extensionMismatch: !isCompatibleExtension(ext, "caf"),
    };
  }

  // 8. MP3 (ID3 tag or MPEG frame sync) vs ADTS AAC
  if (readAscii(bytes, 0, 3) === "ID3") {
    return {
      valid: true,
      format: "mp3",
      mimeType: "audio/mpeg",
      browserPlayable: true,
      extensionMismatch: !isCompatibleExtension(ext, "mp3"),
    };
  }

  if (bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0) {
    // ADTS AAC frame sync (layer bits == 00)
    return {
      valid: true,
      format: "aac",
      mimeType: "audio/aac",
      browserPlayable: false,
      extensionMismatch: !isCompatibleExtension(ext, "aac"),
    };
  }

  if (
    bytes[0] === 0xff &&
    (bytes[1] & 0xe0) === 0xe0 &&
    (bytes[1] & 0x18) !== 0x08 &&
    (bytes[1] & 0x06) !== 0x00
  ) {
    return {
      valid: true,
      format: "mp3",
      mimeType: "audio/mpeg",
      browserPlayable: true,
      extensionMismatch: !isCompatibleExtension(ext, "mp3"),
    };
  }

  return {
    valid: false,
    format: "unknown",
    mimeType: "application/octet-stream",
    browserPlayable: false,
    extensionMismatch: Boolean(EXTENSION_TO_FORMAT[ext]),
    corruptedReason: "Unsupported or unrecognized audio signature.",
  };
}

/**
 * Extracts exact duration from PCM WAV headers synchronously without requiring browser codecs.
 */
export function parseWavDurationSeconds(bytes: Uint8Array): number | null {
  if (
    bytes.byteLength < 44 ||
    readAscii(bytes, 0, 4) !== "RIFF" ||
    readAscii(bytes, 8, 4) !== "WAVE"
  ) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let byteRate = 0;
  let dataSize = 0;

  while (offset + 8 <= bytes.byteLength) {
    const chunkId = readAscii(bytes, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const payloadOffset = offset + 8;

    if (chunkId === "fmt " && payloadOffset + 12 <= bytes.byteLength) {
      byteRate = view.getUint32(payloadOffset + 8, true);
    } else if (chunkId === "data") {
      dataSize = Math.min(chunkSize, bytes.byteLength - payloadOffset);
    }

    offset = payloadOffset + chunkSize + (chunkSize % 2);
  }

  if (byteRate > 0 && dataSize > 0) {
    return Math.max(0, Math.round((dataSize / byteRate) * 10) / 10);
  }
  return null;
}
