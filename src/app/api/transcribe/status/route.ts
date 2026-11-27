import { NextResponse } from "next/server";
import {
  getMaxServerAudioBytes,
  isFfmpegAvailable,
} from "@/lib/audio/serverConvert";
import { getTempRetentionPolicy } from "@/lib/security/tempRetention";
import { defaultTranscriptionRegistry } from "@/lib/transcription/registry";

export const runtime = "nodejs";

export async function GET() {
  const [ffmpegAvailable] = await Promise.all([isFfmpegAvailable()]);
  const retention = getTempRetentionPolicy();

  return NextResponse.json(
    {
      ffmpegAvailable,
      tempRetentionMs: retention.retentionMs,
      maxAudioBytes: getMaxServerAudioBytes(),
      transcriptionProviders: defaultTranscriptionRegistry.listStatuses(),
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
