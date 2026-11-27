import { NextResponse } from "next/server";
import { isFfmpegAvailable } from "@/lib/audio/serverConvert";
import { getTempRetentionPolicy } from "@/lib/security/tempRetention";

export const runtime = "nodejs";

export async function GET() {
  const ffmpegAvailable = await isFfmpegAvailable();
  const retention = getTempRetentionPolicy();

  return NextResponse.json(
    {
      status: "ok",
      service: "voicevault",
      ffmpegAvailable,
      tempRetentionMs: retention.retentionMs,
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
