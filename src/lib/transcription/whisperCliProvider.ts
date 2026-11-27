import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { convertAudioBufferWithFfmpeg } from "@/lib/audio/serverConvert";
import { withIsolatedTempDir } from "@/lib/security/tempRetention";
import { VoiceVaultError, type TranscriptRecord } from "@/types/archive";
import type { TranscribeAudioOptions, TranscriptionProvider } from "./types";

const execFileAsync = promisify(execFile);

export class WhisperCliTranscriptionProvider implements TranscriptionProvider {
  readonly id = "whisper-cli";
  readonly name = "Local whisper-cli Binary";
  readonly isLocal = true;

  private get cliPath(): string {
    return (process.env.VOICEVAULT_WHISPER_CLI_PATH ?? "").trim();
  }

  private get modelPath(): string {
    return (process.env.VOICEVAULT_WHISPER_MODEL_PATH ?? "").trim();
  }

  isConfigured(): boolean {
    return this.cliPath.length > 0 && this.modelPath.length > 0;
  }

  statusDetails(): string {
    if (!this.isConfigured()) {
      return "Set VOICEVAULT_WHISPER_CLI_PATH and VOICEVAULT_WHISPER_MODEL_PATH in .env.local for local offline transcription.";
    }
    return "Configured for local offline transcription via whisper-cli.";
  }

  async transcribe(
    audioBytes: Uint8Array,
    options: TranscribeAudioOptions
  ): Promise<TranscriptRecord> {
    if (!this.isConfigured()) {
      throw new VoiceVaultError(
        "PROCESSING_FAILURE",
        "Local whisper-cli transcription is not configured.",
        this.statusDetails()
      );
    }

    const wav = await convertAudioBufferWithFfmpeg(
      audioBytes,
      options.filename,
      "wav16k"
    );

    return withIsolatedTempDir(async (tempDir) => {
      const wavPath = path.join(tempDir, "audio.wav");
      const outBase = path.join(tempDir, "transcript");
      await fs.writeFile(wavPath, wav.outputBytes);

      const args = [
        "-m",
        this.modelPath,
        "-f",
        wavPath,
        "-oj",
        "-of",
        outBase,
      ];
      if (options.language) {
        args.push("-l", options.language);
      }

      await execFileAsync(this.cliPath, args, {
        timeout: 120_000,
        maxBuffer: 2 * 1024 * 1024,
      });

      const jsonRaw = await fs.readFile(`${outBase}.json`, "utf-8");
      const parsed = JSON.parse(jsonRaw) as {
        result?: { language?: string };
        transcription?: Array<{ text?: string }>;
      };

      const text = Array.isArray(parsed.transcription)
        ? parsed.transcription
            .map((seg) => (typeof seg.text === "string" ? seg.text.trim() : ""))
            .filter(Boolean)
            .join(" ")
        : "";

      return {
        transcript: text,
        language:
          typeof parsed.result?.language === "string"
            ? parsed.result.language
            : null,
        confidence: null,
        createdAt: Date.now(),
        provider: this.id,
      };
    });
  }
}
