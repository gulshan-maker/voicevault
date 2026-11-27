import { NextResponse } from "next/server";
import { getMaxServerAudioBytes } from "@/lib/audio/serverConvert";
import {
  guardApiMutation,
  safeApiError,
} from "@/lib/security/requestGuard";
import { defaultTranscriptionRegistry } from "@/lib/transcription/registry";
import { VoiceVaultError } from "@/types/archive";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const guardFailure = guardApiMutation(request, "transcribe");
  if (guardFailure) return guardFailure;

  try {
    const formData = await request.formData();
    const consentConfirmed = formData.get("consentConfirmed") === "true";
    const providerIdRaw = formData.get("providerId");
    const file = formData.get("file");

    if (!consentConfirmed) {
      return safeApiError(
        403,
        "Explicit consent confirmation is required before processing transcription."
      );
    }

    if (!(file instanceof Blob)) {
      return safeApiError(400, "An audio file is required for transcription.");
    }

    const maxBytes = getMaxServerAudioBytes();
    if (file.size === 0 || file.size > maxBytes) {
      return safeApiError(
        413,
        "Audio file exceeds the maximum allowed size for transcription."
      );
    }

    const providerId =
      typeof providerIdRaw === "string" && providerIdRaw.trim()
        ? providerIdRaw.trim()
        : "openai-compatible";

    const origName =
      file instanceof File && file.name ? file.name : "recording.bin";
    const audioBytes = new Uint8Array(await file.arrayBuffer());

    const result = await defaultTranscriptionRegistry.transcribeWithProvider(
      providerId,
      audioBytes,
      {
        filename: origName,
        mimeType: file.type || "application/octet-stream",
      },
      consentConfirmed
    );

    return NextResponse.json(result, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    if (err instanceof VoiceVaultError) {
      const status = err.code === "UNSUPPORTED_FILE_TYPE" ? 415 : 400;
      return safeApiError(status, err.userMessage);
    }
    return safeApiError(
      500,
      "Transcription failed cleanly without saving audio on the server."
    );
  }
}
