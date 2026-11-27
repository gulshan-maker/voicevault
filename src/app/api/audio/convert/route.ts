import { NextResponse } from "next/server";
import {
  convertAudioBufferWithFfmpeg,
  getMaxServerAudioBytes,
  type ConversionTargetFormat,
} from "@/lib/audio/serverConvert";
import {
  guardApiMutation,
  safeApiError,
} from "@/lib/security/requestGuard";
import { sanitizeFilenameSegment } from "@/lib/security/sanitize";
import { VoiceVaultError } from "@/types/archive";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const guardFailure = guardApiMutation(request, "audio-convert");
  if (guardFailure) return guardFailure;

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const targetRaw = formData.get("target");
    const downloadNameRaw = formData.get("downloadName");

    if (!(file instanceof Blob)) {
      return safeApiError(400, "An audio file is required for conversion.");
    }

    const maxBytes = getMaxServerAudioBytes();
    if (file.size === 0 || file.size > maxBytes) {
      return safeApiError(
        413,
        "Audio file exceeds the maximum allowed conversion size."
      );
    }

    const target: ConversionTargetFormat =
      targetRaw === "m4a" ? "m4a" : "mp3";

    const origName =
      file instanceof File && file.name ? file.name : "recording.bin";
    const inputBytes = new Uint8Array(await file.arrayBuffer());

    const result = await convertAudioBufferWithFfmpeg(
      inputBytes,
      origName,
      target
    );

    const safeStem = sanitizeFilenameSegment(
      typeof downloadNameRaw === "string"
        ? downloadNameRaw.replace(/\.[^.]+$/, "")
        : "VoiceVault_recording",
      "VoiceVault_recording",
      96
    );
    const outFilename = `${safeStem}.${result.extension}`;

    const copy = new Uint8Array(result.outputBytes.byteLength);
    copy.set(result.outputBytes);

    return new NextResponse(copy.buffer, {
      status: 200,
      headers: {
        "Content-Type": result.mimeType,
        "Content-Disposition": `attachment; filename="${outFilename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    if (err instanceof VoiceVaultError) {
      const status =
        err.code === "ARCHIVE_TOO_LARGE"
          ? 413
          : err.code === "UNSUPPORTED_FILE_TYPE"
          ? 415
          : 400;
      return safeApiError(status, err.userMessage);
    }
    return safeApiError(
      500,
      "Audio conversion failed on the server. No files were retained."
    );
  }
}
