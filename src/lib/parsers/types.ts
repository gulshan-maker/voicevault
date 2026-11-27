import type { Conversation, SourcePlatform } from "@/types/archive";
import type { ExtractedZipEntry } from "@/lib/zip/safeZip";

export interface ParserResult {
  platform: SourcePlatform;
  parserId: string;
  parserLabel: string;
  conversations: Conversation[];
  warnings: string[];
}

export interface ArchiveParser {
  readonly platform: SourcePlatform;
  readonly id: string;
  readonly label: string;
  canParse(entries: ExtractedZipEntry[]): boolean;
  parse(entries: ExtractedZipEntry[]): ParserResult;
}

export type InstagramParser = ArchiveParser;
