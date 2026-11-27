const WINDOWS_RESERVED_NAMES = new Set([
  "CON",
  "PRN",
  "AUX",
  "NUL",
  "COM1",
  "COM2",
  "COM3",
  "COM4",
  "COM5",
  "COM6",
  "COM7",
  "COM8",
  "COM9",
  "LPT1",
  "LPT2",
  "LPT3",
  "LPT4",
  "LPT5",
  "LPT6",
  "LPT7",
  "LPT8",
  "LPT9",
]);

/**
 * Strips control characters, null bytes, and normalizes Unicode safely for UI display.
 * React escapes text nodes by default, and stripping bidirectional/control characters
 * prevents visual spoofing or malformed text injection.
 */
export function sanitizeDisplayText(
  value: string | null | undefined,
  maxLength = 300
): string {
  if (!value) return "";
  const cleaned = value
    .replace(/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned;
}

/**
 * Sanitizes a single filename segment so metadata (such as sender names or HTML titles)
 * can never introduce path separators, traversal sequences, or reserved OS device names.
 */
export function sanitizeFilenameSegment(
  value: string | null | undefined,
  fallback = "Unknown",
  maxLength = 48
): string {
  const cleaned = sanitizeDisplayText(value, maxLength * 2)
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_")
    .replace(/\.{2,}/g, "_")
    .replace(/^[\s._-]+|[\s._-]+$/g, "")
    .replace(/\s+/g, "_");

  if (!cleaned) return fallback;

  const trimmed = cleaned.slice(0, maxLength).replace(/[. ]+$/g, "");
  if (!trimmed) return fallback;

  const upperStem = trimmed.split(".")[0]?.toUpperCase() ?? "";
  if (WINDOWS_RESERVED_NAMES.has(upperStem)) {
    return `_${trimmed}`;
  }

  return trimmed;
}

/**
 * Validates and normalizes a ZIP entry path.
 * Returns null if the path attempts directory traversal, uses absolute roots,
 * Windows drive letters, null bytes, or exceeds maximum nesting depth.
 */
export function validateArchiveEntryPath(
  rawPath: string,
  maxDepth = 20,
  maxLength = 512
): { safePath: string; segments: string[] } | null {
  if (!rawPath || rawPath.length > maxLength) return null;
  if (rawPath.includes("\0")) return null;
  if (/[\u0000-\u001F\u007F]/.test(rawPath)) return null;

  // Reject Windows drive letters (C:\...) or UNC paths (\\server\share)
  if (/^[a-zA-Z]:/.test(rawPath) || rawPath.startsWith("\\\\")) {
    return null;
  }

  // Reject backslashes or leading slashes (Zip Slip / absolute path patterns)
  if (rawPath.startsWith("/") || rawPath.startsWith("\\")) {
    return null;
  }

  // Normalize slashes for inspection, but reject explicit '..' traversal segments
  const normalized = rawPath.replace(/\\/g, "/");
  const rawSegments = normalized.split("/");
  const cleanSegments: string[] = [];

  for (const segment of rawSegments) {
    if (segment === "" || segment === ".") {
      continue;
    }
    if (segment === "..") {
      return null;
    }
    // Reject segments that are purely dots or contain dangerous characters
    if (/^\.{2,}$/.test(segment)) {
      return null;
    }
    cleanSegments.push(segment);
  }

  if (cleanSegments.length === 0 || cleanSegments.length > maxDepth) {
    return null;
  }

  return {
    safePath: cleanSegments.join("/"),
    segments: cleanSegments,
  };
}
