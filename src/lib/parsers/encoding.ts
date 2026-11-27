import { sanitizeDisplayText } from "@/lib/security/sanitize";

const utf8Decoder = new TextDecoder("utf-8");
const utf8FatalDecoder = new TextDecoder("utf-8", { fatal: true });

export function decodeUtf8Bytes(bytes: Uint8Array): string {
  return utf8Decoder.decode(bytes);
}

/**
 * Meta/Instagram JSON exports historically encode UTF-8 byte sequences as Latin-1
 * JSON code points (e.g., "\u00c3\u00a9" instead of "é").
 * This safely reverses that encoding without altering true Unicode strings.
 */
export function decodeInstagramText(
  value: unknown,
  maxLength = 500
): string {
  if (typeof value !== "string") return "";
  let text = value;

  let allSingleByte = true;
  let hasHighByte = false;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 0xff) {
      allSingleByte = false;
      break;
    }
    if (code >= 0x80) {
      hasHighByte = true;
    }
  }

  if (allSingleByte && hasHighByte) {
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) {
      bytes[i] = text.charCodeAt(i);
    }
    try {
      text = utf8FatalDecoder.decode(bytes);
    } catch {
      // Leave original text intact if not a valid UTF-8 byte sequence
    }
  }

  return sanitizeDisplayText(text, maxLength);
}

export function parseInstagramTimestamp(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    // Distinguish milliseconds vs seconds
    return value >= 1e12 ? Math.round(value) : Math.round(value * 1000);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isFinite(n) && n > 0) {
        return n >= 1e12 ? Math.round(n) : Math.round(n * 1000);
      }
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function normalizeArchiveUri(rawUri: string): string {
  return rawUri
    .replace(/\\/g, "/")
    .replace(/^(\.\/)+/, "")
    .replace(/^\/+/, "")
    .trim();
}

/**
 * Resolves a relative link inside an archive (including safe `../` traversal
 * inside subdirectories such as `html/../chat_media/clip.aac`), while blocking
 * external URLs or paths that escape the archive root.
 */
export function resolveRelativeArchivePath(
  rawUri: string,
  baseDir: string
): string | null {
  const trimmed = rawUri.trim();
  if (!trimmed || /^(?:https?|data|javascript|vbscript):/i.test(trimmed)) {
    return null;
  }

  const normalized = trimmed.replace(/\\/g, "/");
  if (/^[a-zA-Z]:/.test(normalized) || normalized.includes("\0")) {
    return null;
  }

  const parts = normalized.startsWith("/")
    ? normalized.slice(1).split("/")
    : [...(baseDir ? baseDir.split("/") : []), ...normalized.split("/")];

  const stack: string[] = [];
  for (const seg of parts) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (stack.length === 0) return null; // Would escape archive root
      stack.pop();
      continue;
    }
    stack.push(seg);
  }

  return stack.length > 0 ? stack.join("/") : null;
}
