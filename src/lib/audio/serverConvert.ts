import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { detectAudioSignature } from "@/lib/audio/signatures";
import { withIsolatedTempDir } from "@/lib/security/tempRetention";
import { VoiceVaultError } from "@/types/archive";

const execFileAsync = promisify(execFile);

export type ConversionTargetFormat = "mp3" | "m4a" | "wav16k";

export interface ConvertedAudioResult {
  outputBytes: Uint8Array;
  mimeType: string;
  extension: string;
}

export function getMaxServerAudioBytes(): number {
  const raw = Number(process.env.VOICEVAULT_MAX_AUDIO_BYTES ?? 52_428_800);
  return Number.isFinite(raw) && raw > 0 ? raw : 52_428_800;
}

export async function isFfmpegAvailable(): Promise<boolean> {
  const ffmpegBin = process.env.VOICEVAULT_FFMPEG_PATH || "ffmpeg";
  try {
    await execFileAsync(ffmpegBin, ["-version"], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

export async function convertAudioBufferWithFfmpeg(
  inputBytes: Uint8Array,
  originalFilename: string,
  target: ConversionTargetFormat
): Promise<ConvertedAudioResult> {
  const maxBytes = getMaxServerAudioBytes();
  if (inputBytes.byteLength === 0 || inputBytes.byteLength > maxBytes) {
    throw new VoiceVaultError(
      "ARCHIVE_TOO_LARGE",
      "Audio file size is outside the allowed conversion limit."
    );
  }

  const sig = detectAudioSignature(inputBytes, originalFilename);
  if (!sig.valid) {
    throw new VoiceVaultError(
      "UNSUPPORTED_FILE_TYPE",
      "The provided file does not appear to be a valid audio recording."
    );
  }

  // Pass through immediately if already in target MP3 format
  if (target === "mp3" && sig.format === "mp3") {
    return {
      outputBytes: inputBytes,
      mimeType: "audio/mpeg",
      extension: "mp3",
    };
  }

  const ffmpegBin = process.env.VOICEVAULT_FFMPEG_PATH || "ffmpeg";
  // Never pass untrusted user filename to filesystem
  const safeInputExt = sig.format !== "unknown" ? sig.format : "bin";

  const targetMeta: Record<
    ConversionTargetFormat,
    { ext: string; mime: string; args: string[] }
  > = {
    mp3: {
      ext: "mp3",
      mime: "audio/mpeg",
      args: ["-vn", "-codec:a", "libmp3lame", "-q:a", "2"],
    },
    m4a: {
      ext: "m4a",
      mime: "audio/mp4",
      args: ["-vn", "-codec:a", "aac", "-b:a", "128k", "-movflags", "+faststart"],
    },
    wav16k: {
      ext: "wav",
      mime: "audio/wav",
      args: ["-vn", "-acodec", "pcm_s16le", "-ar", "16000", "-ac", "1"],
    },
  };

  const spec = targetMeta[target];

  return withIsolatedTempDir(async (tempDir) => {
    const inPath = path.join(tempDir, `input.${safeInputExt}`);
    const outPath = path.join(tempDir, `output.${spec.ext}`);

    await fs.writeFile(inPath, inputBytes);

    try {
      await execFileAsync(
        ffmpegBin,
        [
          "-y",
          "-hide_banner",
          "-loglevel",
          "error",
          "-i",
          inPath,
          ...spec.args,
          outPath,
        ],
        { timeout: 60_000, maxBuffer: 1024 * 1024 }
      );
    } catch (err) {
      const code =
        err && typeof err === "object" && "code" in err
          ? (err as { code?: unknown }).code
          : undefined;
      if (code === "ENOENT") {
        throw new VoiceVaultError(
          "PROCESSING_FAILURE",
          "Server-side FFmpeg conversion is unavailable in this hosting environment. You can still play and download the original recording directly on your device."
        );
      }
      throw err;
    }

    const buf = await fs.readFile(outPath);
    return {
      outputBytes: new Uint8Array(buf),
      mimeType: spec.mime,
      extension: spec.ext,
    };
  });
}
