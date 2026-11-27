import type { TranscriptRecord } from "@/types/archive";

export interface TranscribeAudioOptions {
  filename: string;
  mimeType: string;
  language?: string;
}

export interface TranscriptionProvider {
  readonly id: string;
  readonly name: string;
  readonly isLocal: boolean;
  isConfigured(): boolean;
  statusDetails(): string;
  transcribe(
    audioBytes: Uint8Array,
    options: TranscribeAudioOptions
  ): Promise<TranscriptRecord>;
}
