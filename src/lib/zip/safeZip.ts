import { Unzip, UnzipInflate, UnzipPassThrough } from "fflate";
import { validateArchiveEntryPath } from "@/lib/security/sanitize";
import { VoiceVaultError } from "@/types/archive";

export interface ExtractedZipEntry {
  entryId: string;
  archivePath: string;
  originalFilename: string;
  duplicateIndex: number;
  bytes: Uint8Array;
  compressedSize: number;
  uncompressedSize: number;
}

export interface SafeZipResult {
  entries: ExtractedZipEntry[];
  totalEntriesScanned: number;
  totalUncompressedBytes: number;
  skippedIrrelevantCount: number;
  nestedArchivePaths: string[];
  duplicatePaths: string[];
  warnings: string[];
}

export interface SafeZipOptions {
  filename?: string;
  maxArchiveBytes?: number;
  maxTotalUncompressedBytes?: number;
  maxEntryUncompressedBytes?: number;
  maxEntries?: number;
  maxDepth?: number;
  maxCompressionRatio?: number;
  ratioCheckMinBytes?: number;
  chunkSizeBytes?: number;
  signal?: AbortSignal;
  onProgress?: (info: {
    bytesRead: number;
    totalBytes: number;
    entriesProcessed: number;
  }) => void;
}

const DEFAULT_MAX_ARCHIVE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
const DEFAULT_MAX_TOTAL_UNCOMPRESSED = 2.5 * 1024 * 1024 * 1024; // 2.5 GB
const DEFAULT_MAX_ENTRY_UNCOMPRESSED = 250 * 1024 * 1024; // 250 MB
const DEFAULT_MAX_ENTRIES = 100_000;
const DEFAULT_MAX_DEPTH = 20;
const DEFAULT_MAX_COMPRESSION_RATIO = 100;
const DEFAULT_RATIO_MIN_BYTES = 256 * 1024; // 256 KB
const DEFAULT_CHUNK_SIZE = 1024 * 1024; // 1 MB

const DANGEROUS_EXTENSIONS = new Set([
  "exe",
  "dll",
  "bat",
  "cmd",
  "sh",
  "bash",
  "ps1",
  "vbs",
  "js",
  "mjs",
  "cjs",
  "msi",
  "scr",
  "com",
  "pif",
  "jar",
  "app",
  "dmg",
  "deb",
  "rpm",
  "php",
  "py",
  "rb",
  "pl",
  "svg",
]);

const RELEVANT_TEXT_EXTENSIONS = new Set(["json", "html", "htm"]);

const RELEVANT_AUDIO_EXTENSIONS = new Set([
  "m4a",
  "mp4",
  "mp3",
  "wav",
  "ogg",
  "oga",
  "opus",
  "webm",
  "aac",
  "amr",
  "flac",
  "caf",
  "3gp",
]);

const SKIPPED_MEDIA_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "heic",
  "heif",
  "bmp",
  "tiff",
  "mov",
  "avi",
  "mkv",
  "css",
  "woff",
  "woff2",
  "ttf",
  "eot",
  "ico",
  "pdf",
]);

function getExtension(safePath: string): string {
  const filename = safePath.split("/").pop() ?? "";
  const dotIdx = filename.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === filename.length - 1) return "";
  return filename.slice(dotIdx + 1).toLowerCase();
}

function isMessageOrAudioPath(lower: string): boolean {
  return (
    lower.includes("/audio/") ||
    lower.startsWith("audio/") ||
    lower.includes("/voice") ||
    lower.startsWith("voice") ||
    lower.includes("chat_media/") ||
    lower.includes("inbox/") ||
    lower.includes("messages/") ||
    lower.includes("files/") ||
    lower.includes("audio_files/")
  );
}

function shouldExtractEntry(safePath: string): boolean {
  const ext = getExtension(safePath);
  if (DANGEROUS_EXTENSIONS.has(ext)) return false;
  if (ext === "zip") return false;
  if (RELEVANT_TEXT_EXTENSIONS.has(ext)) return true;

  const lower = safePath.toLowerCase();
  if (ext === "mp4") {
    const isNonMessageVideo =
      lower.includes("media/posts/") ||
      lower.includes("media/stories/") ||
      lower.includes("media/reels/") ||
      lower.includes("media/videos/") ||
      lower.includes("media/igtv/") ||
      lower.includes("/videos/");
    if (isNonMessageVideo && !isMessageOrAudioPath(lower)) {
      return false;
    }
  }

  if (RELEVANT_AUDIO_EXTENSIONS.has(ext)) return true;
  if (SKIPPED_MEDIA_EXTENSIONS.has(ext)) return false;

  // Keep extensionless or unusual files inside message audio directories
  // so magic-byte audio inspection can detect misnamed/extensionless audio.
  if (isMessageOrAudioPath(lower) || lower.includes("memories/")) {
    return ext === "" || ext === "bin" || ext === "dat" || ext === "audio";
  }

  return false;
}

function hasValidZipLeadingMagic(header: Uint8Array): boolean {
  if (header.length < 4) return false;
  // PK\x03\x04 (local file header), PK\x05\x06 (empty archive EOCD), PK\x07\x08
  return (
    header[0] === 0x50 &&
    header[1] === 0x4b &&
    ((header[2] === 0x03 && header[3] === 0x04) ||
      (header[2] === 0x05 && header[3] === 0x06) ||
      (header[2] === 0x07 && header[3] === 0x08))
  );
}

function containsEocdSignature(tail: Uint8Array): boolean {
  // End of Central Directory record is at least 22 bytes: 0x50 0x4B 0x05 0x06
  for (let i = tail.length - 22; i >= 0; i--) {
    if (
      tail[i] === 0x50 &&
      tail[i + 1] === 0x4b &&
      tail[i + 2] === 0x05 &&
      tail[i + 3] === 0x06
    ) {
      const commentLen = tail[i + 20] | (tail[i + 21] << 8);
      if (i + 22 + commentLen <= tail.length) {
        return true;
      }
    }
  }
  return false;
}

async function readSlice(
  source: Blob | Uint8Array,
  start: number,
  end: number
): Promise<Uint8Array> {
  if (source instanceof Uint8Array) {
    return source.subarray(start, end);
  }
  const ab = await source.slice(start, end).arrayBuffer();
  return new Uint8Array(ab);
}

function concatChunks(chunks: Uint8Array[], totalLength: number): Uint8Array {
  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export async function safeExtractZip(
  source: Blob | Uint8Array,
  options: SafeZipOptions = {}
): Promise<SafeZipResult> {
  const {
    filename,
    maxArchiveBytes = DEFAULT_MAX_ARCHIVE_BYTES,
    maxTotalUncompressedBytes = DEFAULT_MAX_TOTAL_UNCOMPRESSED,
    maxEntryUncompressedBytes = DEFAULT_MAX_ENTRY_UNCOMPRESSED,
    maxEntries = DEFAULT_MAX_ENTRIES,
    maxDepth = DEFAULT_MAX_DEPTH,
    maxCompressionRatio = DEFAULT_MAX_COMPRESSION_RATIO,
    ratioCheckMinBytes = DEFAULT_RATIO_MIN_BYTES,
    chunkSizeBytes = DEFAULT_CHUNK_SIZE,
    signal,
    onProgress,
  } = options;

  const checkAborted = () => {
    if (signal?.aborted) {
      throw new VoiceVaultError("CANCELLED", "Import cancelled.");
    }
  };

  checkAborted();

  if (filename && !filename.toLowerCase().endsWith(".zip")) {
    throw new VoiceVaultError(
      "UNSUPPORTED_FILE_TYPE",
      "Unsupported file type. Please upload an Instagram or Snapchat export .zip file.",
      "Make sure you select the compressed .zip archive downloaded from Instagram (Meta Accounts Center) or Snapchat (My Data)."
    );
  }

  const totalSize =
    source instanceof Uint8Array ? source.byteLength : source.size;

  if (totalSize > maxArchiveBytes) {
    throw new VoiceVaultError(
      "ARCHIVE_TOO_LARGE",
      "This archive exceeds VoiceVault's safe size limit.",
      "Please try exporting only your Messages / Chat History data to reduce the ZIP file size."
    );
  }

  if (totalSize < 22) {
    throw new VoiceVaultError(
      "CORRUPTED_ZIP",
      "The archive appears to be damaged or incomplete.",
      "Please re-download your Instagram or Snapchat data export ZIP and try again."
    );
  }

  const head = await readSlice(source, 0, Math.min(4, totalSize));
  if (!hasValidZipLeadingMagic(head)) {
    throw new VoiceVaultError(
      "CORRUPTED_ZIP",
      "The archive appears to be damaged or incomplete.",
      "This file does not have a valid ZIP header. Verify that you selected the original .zip export."
    );
  }

  const tailSize = Math.min(totalSize, 65_557);
  const tail = await readSlice(source, totalSize - tailSize, totalSize);
  if (!containsEocdSignature(tail)) {
    throw new VoiceVaultError(
      "CORRUPTED_ZIP",
      "The archive appears to be damaged or incomplete.",
      "The ZIP directory at the end of the file is missing or truncated."
    );
  }

  const entries: ExtractedZipEntry[] = [];
  const nestedArchivePaths: string[] = [];
  const duplicatePaths: string[] = [];
  const warnings: string[] = [];
  const pathCountMap = new Map<string, number>();

  let totalEntriesScanned = 0;
  let totalUncompressedBytes = 0;
  let openStreams = 0;
  let skippedIrrelevantCount = 0;
  let fatalError: VoiceVaultError | null = null;
  const activeTerminators = new Set<() => void>();

  const abortAllActive = () => {
    for (const term of activeTerminators) {
      try {
        term();
      } catch {
        // Ignore cleanup errors
      }
    }
    activeTerminators.clear();
  };

  const unzipper = new Unzip((file) => {
    if (fatalError) return;
    if (signal?.aborted) {
      fatalError = new VoiceVaultError("CANCELLED", "Import cancelled.");
      abortAllActive();
      return;
    }

    totalEntriesScanned++;
    if (totalEntriesScanned > maxEntries) {
      fatalError = new VoiceVaultError(
        "MALICIOUS_ARCHIVE",
        "This archive contains too many entries to process safely.",
        "If your Instagram export is split across multiple files, export only Messages."
      );
      abortAllActive();
      return;
    }

    const rawName = file.name;
    const isDirectory = rawName.endsWith("/") || rawName.endsWith("\\");
    const validated = validateArchiveEntryPath(rawName, maxDepth);

    if (!validated) {
      fatalError = new VoiceVaultError(
        "MALICIOUS_ARCHIVE",
        "This archive contains unsafe or overly nested file paths and was blocked for your security.",
        "Only upload unmodified official Instagram export ZIP archives."
      );
      abortAllActive();
      return;
    }

    if (isDirectory) {
      return;
    }

    const { safePath, segments } = validated;
    const originalFilename = segments[segments.length - 1] ?? safePath;
    const ext = getExtension(safePath);

    if (ext === "zip") {
      nestedArchivePaths.push(safePath);
      warnings.push(
        `Skipped nested ZIP archive "${originalFilename}". Nested archives are never unpacked automatically.`
      );
      return;
    }

    // Reject obvious ZIP header lies upfront
    if (
      typeof file.originalSize === "number" &&
      file.originalSize > maxEntryUncompressedBytes
    ) {
      fatalError = new VoiceVaultError(
        "DECOMPRESSION_BOMB",
        "This archive contains an unusually large file that exceeds safe decompression limits."
      );
      abortAllActive();
      return;
    }

    if (!shouldExtractEntry(safePath)) {
      skippedIrrelevantCount++;
      return;
    }

    if (file.compression !== 0 && file.compression !== 8) {
      warnings.push(
        `Skipped "${originalFilename}" (unsupported ZIP compression method ${file.compression}).`
      );
      return;
    }

    const seenCount = pathCountMap.get(safePath) ?? 0;
    pathCountMap.set(safePath, seenCount + 1);
    if (seenCount > 0) {
      duplicatePaths.push(safePath);
    }

    const chunks: Uint8Array[] = [];
    let entryBytes = 0;
    openStreams++;

    const terminateFile = () => {
      try {
        file.terminate();
      } catch {
        // Ignore
      }
    };
    activeTerminators.add(terminateFile);

    file.ondata = (err, data, final) => {
      if (fatalError) {
        terminateFile();
        return;
      }

      if (signal?.aborted) {
        fatalError = new VoiceVaultError("CANCELLED", "Import cancelled.");
        abortAllActive();
        return;
      }

      if (err) {
        fatalError = new VoiceVaultError(
          "CORRUPTED_ZIP",
          "The archive appears to be damaged or incomplete.",
          undefined,
          err.message
        );
        abortAllActive();
        return;
      }

      if (data && data.byteLength > 0) {
        entryBytes += data.byteLength;
        totalUncompressedBytes += data.byteLength;

        if (
          entryBytes > maxEntryUncompressedBytes ||
          totalUncompressedBytes > maxTotalUncompressedBytes
        ) {
          fatalError = new VoiceVaultError(
            "DECOMPRESSION_BOMB",
            "Archive extraction stopped because uncompressed data exceeded safe memory limits."
          );
          abortAllActive();
          return;
        }

        if (entryBytes > ratioCheckMinBytes) {
          const compressedBasis = Math.max(file.size ?? 0, 1024);
          const ratio = entryBytes / compressedBasis;
          if (ratio > maxCompressionRatio) {
            fatalError = new VoiceVaultError(
              "DECOMPRESSION_BOMB",
              "Archive extraction stopped because a file expanded suspiciously far beyond its compressed size."
            );
            abortAllActive();
            return;
          }
        }

        // Copy chunk to detach from shared internal fflate buffers
        chunks.push(new Uint8Array(data));
      }

      if (final) {
        openStreams = Math.max(0, openStreams - 1);
        activeTerminators.delete(terminateFile);
        const bytes = concatChunks(chunks, entryBytes);
        entries.push({
          entryId: `entry-${entries.length + 1}`,
          archivePath: safePath,
          originalFilename,
          duplicateIndex: seenCount,
          bytes,
          compressedSize: file.size ?? bytes.byteLength,
          uncompressedSize: bytes.byteLength,
        });
      }
    };

    try {
      file.start();
    } catch (err) {
      openStreams = Math.max(0, openStreams - 1);
      activeTerminators.delete(terminateFile);
      fatalError = new VoiceVaultError(
        "CORRUPTED_ZIP",
        "The archive appears to be damaged or incomplete.",
        undefined,
        err instanceof Error ? err.message : "ZIP entry start failed"
      );
      abortAllActive();
    }
  });

  unzipper.register(UnzipPassThrough);
  unzipper.register(UnzipInflate);

  let offset = 0;
  try {
    while (offset < totalSize) {
      checkAborted();
      if (fatalError) throw fatalError;

      const end = Math.min(offset + chunkSizeBytes, totalSize);
      const chunk = await readSlice(source, offset, end);
      const isFinal = end >= totalSize;
      unzipper.push(chunk, isFinal);
      offset = end;

      if (fatalError) throw fatalError;

      onProgress?.({
        bytesRead: offset,
        totalBytes: totalSize,
        entriesProcessed: totalEntriesScanned,
      });

      // Yield to browser event loop between chunks so UI & Cancel remain responsive
      if (!isFinal && typeof setTimeout === "function") {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
  } catch (err) {
    abortAllActive();
    if (err instanceof VoiceVaultError) throw err;
    throw new VoiceVaultError(
      "CORRUPTED_ZIP",
      "The archive appears to be damaged or incomplete.",
      undefined,
      err instanceof Error ? err.message : "Failed to decompress ZIP stream"
    );
  }

  if (fatalError) throw fatalError;

  if (openStreams > 0) {
    throw new VoiceVaultError(
      "CORRUPTED_ZIP",
      "The archive appears to be damaged or incomplete.",
      "One or more entries in the ZIP file ended unexpectedly."
    );
  }

  if (nestedArchivePaths.length > 0 && entries.length === 0) {
    warnings.push(
      "Only nested ZIP archives were found inside this file. Extract the outer ZIP first and upload the inner Instagram or Snapchat export ZIP."
    );
  }

  return {
    entries,
    totalEntriesScanned,
    totalUncompressedBytes,
    skippedIrrelevantCount,
    nestedArchivePaths,
    duplicatePaths,
    warnings,
  };
}
