import { VoiceVaultError, type TranscriptRecord } from "@/types/archive";
import { OpenAICompatibleTranscriptionProvider } from "./openaiProvider";
import { WhisperCliTranscriptionProvider } from "./whisperCliProvider";
import type { TranscribeAudioOptions, TranscriptionProvider } from "./types";

export class TranscriptionProviderRegistry {
  private readonly providers = new Map<string, TranscriptionProvider>();

  constructor(initialProviders?: TranscriptionProvider[]) {
    const list = initialProviders ?? [
      new OpenAICompatibleTranscriptionProvider(),
      new WhisperCliTranscriptionProvider(),
    ];
    for (const p of list) {
      this.providers.set(p.id, p);
    }
  }

  register(provider: TranscriptionProvider): void {
    this.providers.set(provider.id, provider);
  }

  get(id: string): TranscriptionProvider | null {
    return this.providers.get(id) ?? null;
  }

  listStatuses() {
    return Array.from(this.providers.values()).map((p) => ({
      id: p.id,
      name: p.name,
      isLocal: p.isLocal,
      configured: p.isConfigured(),
      details: p.statusDetails(),
    }));
  }

  async transcribeWithProvider(
    providerId: string,
    audioBytes: Uint8Array,
    options: TranscribeAudioOptions,
    explicitConsentConfirmed: boolean
  ): Promise<TranscriptRecord> {
    if (!explicitConsentConfirmed) {
      throw new VoiceVaultError(
        "PROCESSING_FAILURE",
        "Explicit user confirmation is required before sending audio for transcription."
      );
    }

    const provider = this.get(providerId);
    if (!provider) {
      throw new VoiceVaultError(
        "PROCESSING_FAILURE",
        "Selected transcription provider is not available."
      );
    }

    return provider.transcribe(audioBytes, options);
  }
}

export const defaultTranscriptionRegistry = new TranscriptionProviderRegistry();
