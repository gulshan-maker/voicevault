export type SourcePlatform = "instagram" | "snapchat";

export type AudioFormat =
  | "m4a"
  | "mp4"
  | "mp3"
  | "wav"
  | "ogg"
  | "opus"
  | "webm"
  | "aac"
  | "amr"
  | "flac"
  | "caf"
  | "3gp"
  | "unknown";

export type MediaClassification = "voice_message" | "audio_file";

export type MatchStatus = "matched" | "partial" | "unmatched";

export interface MessageMediaRef {
  uri: string;
  kind: "audio" | "file" | "media" | "unknown";
  creationTimestampMs?: number | null;
  durationSeconds?: number | null;
}

export interface Message {
  id: string;
  sender: string | null;
  timestamp: number | null;
  text: string | null;
  media: MessageMediaRef[];
  conversationId: string;
}

export interface Conversation {
  id: string;
  title: string;
  participants: string[];
  messages: Message[];
  sourcePath?: string;
  parserVersion?: string;
  platform?: SourcePlatform;
}

export interface TranscriptRecord {
  transcript: string;
  language: string | null;
  confidence: number | null;
  createdAt: number;
  provider: string;
}

export interface VoiceNote {
  id: string;
  archiveId: string;
  platform?: SourcePlatform;
  title: string | null;
  classification: MediaClassification;
  matchStatus: MatchStatus;
  conversationId: string | null;
  conversationTitle: string | null;
  sender: string | null;
  timestamp: number | null;
  importedAt: number;
  messageId: string | null;
  archivePath: string;
  originalFilename: string;
  mimeType: string;
  detectedFormat: AudioFormat;
  extensionMismatch: boolean;
  sizeBytes: number;
  durationSeconds: number | null;
  browserPlayable: boolean;
  possibleConversationHint: string | null;
  possibleDateHint: number | null;
  favorite: boolean;
  tags: string[];
  notes: string;
  transcript: TranscriptRecord | null;
  contentHash?: string;
}

export interface ArchiveSummary {
  id: string;
  platform?: SourcePlatform;
  filename: string;
  sizeBytes: number;
  importedAt: number;
  parserId: string;
  parserLabel: string;
  conversationCount: number;
  messageCount: number;
  voiceNoteCount: number;
  unmatchedCount: number;
  warnings: string[];
}

export type ImportStage =
  | "validating"
  | "extracting"
  | "detecting"
  | "parsing"
  | "analyzing_audio"
  | "matching"
  | "indexing"
  | "complete"
  | "cancelled"
  | "error";

export interface ImportProgress {
  stage: ImportStage;
  message: string;
  percent: number;
  entriesProcessed?: number;
  totalEntries?: number;
}

export type VoiceVaultErrorCode =
  | "UNSUPPORTED_FILE_TYPE"
  | "CORRUPTED_ZIP"
  | "ARCHIVE_TOO_LARGE"
  | "DECOMPRESSION_BOMB"
  | "MALICIOUS_ARCHIVE"
  | "NESTED_ARCHIVE"
  | "UNSUPPORTED_EXPORT"
  | "NO_VOICE_NOTES"
  | "CANCELLED"
  | "PROCESSING_FAILURE";

export class VoiceVaultError extends Error {
  public readonly code: VoiceVaultErrorCode;
  public readonly userMessage: string;
  public readonly guidance?: string;

  constructor(
    code: VoiceVaultErrorCode,
    userMessage: string,
    guidance?: string,
    debugMessage?: string
  ) {
    super(debugMessage ?? userMessage);
    this.name = "VoiceVaultError";
    this.code = code;
    this.userMessage = userMessage;
    this.guidance = guidance;
  }
}

export type ThemePreference = "system" | "light" | "dark";

export type DashboardSection =
  | "all"
  | "conversations"
  | "favorites"
  | "recent"
  | "unmatched"
  | "settings";

export type SortOption =
  | "newest"
  | "oldest"
  | "longest"
  | "shortest"
  | "sender";

export type DurationFilter =
  | "all"
  | "under_15s"
  | "15s_to_1m"
  | "1m_to_5m"
  | "over_5m";

export interface SearchFilters {
  query: string;
  platform?: SourcePlatform | "";
  person: string;
  conversation: string;
  dateFrom: string;
  dateTo: string;
  duration: DurationFilter;
  favoriteOnly: boolean;
  transcriptFilter: "all" | "has_transcript" | "no_transcript";
  format: string;
  sort: SortOption;
}

export interface VoiceVaultPreferences {
  theme: ThemePreference;
  serverConversionConsented: boolean;
  transcriptionEnabled: boolean;
  transcriptionConsented: boolean;
  selectedTranscriptionProvider: string;
}
