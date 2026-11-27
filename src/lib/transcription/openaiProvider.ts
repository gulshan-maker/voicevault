import { detectAudioSignature } from "@/lib/audio/signatures";
import { VoiceVaultError, type TranscriptRecord } from "@/types/archive";
import type { TranscribeAudioOptions, TranscriptionProvider } from "./types";

interface OpenAiVerboseJsonResponse {
  text?: unknown;
  language?: unknown;
  segments?: Array<{ avg_logprob?: unknown; no_speech_prob?: unknown }>;
}

function isLoopbackHost(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    return (
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "::1"
    );
  } catch {
    return false;
  }
}

export class OpenAICompatibleTranscriptionProvider
  implements TranscriptionProvider
{
  readonly id = "openai-compatible";
  readonly name = "OpenAI-Compatible Whisper API / Local Server";

  private get baseUrl(): string {
    return (process.env.VOICEVAULT_TRANSCRIPTION_BASE_URL ?? "").trim();
  }

  private get apiKey(): string {
    return (process.env.VOICEVAULT_TRANSCRIPTION_API_KEY ?? "").trim();
  }

  private get model(): string {
    return (
      process.env.VOICEVAULT_TRANSCRIPTION_MODEL ?? "whisper-1"
    ).trim();
  }

  get isLocal(): boolean {
    return this.baseUrl ? isLoopbackHost(this.baseUrl) : false;
  }

  isConfigured(): boolean {
    if (!this.baseUrl) return false;
    try {
      const parsed = new URL(this.baseUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return false;
      }
      if (isLoopbackHost(this.baseUrl)) return true;
      return this.apiKey.length > 0;
    } catch {
      return false;
    }
  }

  statusDetails(): string {
    if (!this.baseUrl) {
      return "Set VOICEVAULT_TRANSCRIPTION_BASE_URL (and VOICEVAULT_TRANSCRIPTION_API_KEY for hosted APIs) in .env.local.";
    }
    if (!this.isConfigured()) {
      return "VOICEVAULT_TRANSCRIPTION_API_KEY is required for non-local transcription URLs.";
    }
    return this.isLocal
      ? "Configured with local OpenAI-compatible transcription server."
      : "Configured with remote OpenAI-compatible transcription endpoint.";
  }

  async transcribe(
    audioBytes: Uint8Array,
    options: TranscribeAudioOptions
  ): Promise<TranscriptRecord> {
    if (!this.isConfigured()) {
      throw new VoiceVaultError(
        "PROCESSING_FAILURE",
        "No external or local transcription server is configured yet.",
        this.statusDetails()
      );
    }

    const sig = detectAudioSignature(audioBytes, options.filename);
    if (!sig.valid) {
      throw new VoiceVaultError(
        "UNSUPPORTED_FILE_TYPE",
        "Cannot transcribe an invalid audio file."
      );
    }

    const endpoint = `${this.baseUrl.replace(/\/+$/, "")}/audio/transcriptions`;
    const copy = new Uint8Array(audioBytes.byteLength);
    copy.set(audioBytes);
    // Use anonymized filename to minimize metadata leakage
    const ext = sig.format !== "unknown" ? sig.format : "bin";
    const blob = new Blob([copy], { type: sig.mimeType });

    const formData = new FormData();
    formData.append("file", blob, `recording.${ext}`);
    formData.append("model", this.model || "whisper-1");
    formData.append("response_format", "verbose_json");
    if (options.language) {
      formData.append("language", options.language);
    }

    const headers: Record<string, string> = {};
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: formData,
      signal: AbortSignal.timeout(60_000),
    });

    if (!response.ok) {
      throw new VoiceVaultError(
        "PROCESSING_FAILURE",
        "The transcription provider returned an error while processing this recording."
      );
    }

    const data = (await response.json()) as OpenAiVerboseJsonResponse;
    const transcript =
      typeof data.text === "string" ? data.text.trim() : "";

    let confidence: number | null = null;
    if (Array.isArray(data.segments) && data.segments.length > 0) {
      const probs = data.segments
        .map((s) =>
          typeof s.avg_logprob === "number" ? Math.exp(s.avg_logprob) : null
        )
        .filter((v): v is number => v !== null && Number.isFinite(v));
      if (probs.length > 0) {
        const avg = probs.reduce((a, b) => a + b, 0) / probs.length;
        confidence = Math.min(1, Math.max(0, Math.round(avg * 100) / 100));
      }
    }

    return {
      transcript,
      language: typeof data.language === "string" ? data.language : null,
      confidence,
      createdAt: Date.now(),
      provider: this.id,
    };
  }
}
