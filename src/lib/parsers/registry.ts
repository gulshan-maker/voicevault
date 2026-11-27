import { VoiceVaultError } from "@/types/archive";
import type { ExtractedZipEntry } from "@/lib/zip/safeZip";
import type { ArchiveParser, ParserResult } from "./types";
import { ParserVersionA } from "./versionA";
import { ParserVersionB } from "./versionB";
import { ParserVersionC } from "./versionC";
import { ParserSnapchatHtml, ParserSnapchatJson } from "./snapchatParser";

export class ArchiveParserRegistry {
  private readonly parsers: ArchiveParser[];

  constructor(parsers?: ArchiveParser[]) {
    this.parsers = parsers ?? [
      new ParserVersionA(),
      new ParserVersionB(),
      new ParserVersionC(),
      new ParserSnapchatJson(),
      new ParserSnapchatHtml(),
    ];
  }

  detect(entries: ExtractedZipEntry[]): ArchiveParser | null {
    for (const parser of this.parsers) {
      if (parser.canParse(entries)) {
        return parser;
      }
    }
    return null;
  }

  parse(entries: ExtractedZipEntry[]): ParserResult {
    const parser = this.detect(entries);
    if (!parser) {
      throw new VoiceVaultError(
        "UNSUPPORTED_EXPORT",
        "We couldn't recognize this Instagram or Snapchat export format yet.",
        "Your data is safe. Make sure you downloaded your Messages / Chat History from Instagram (JSON or HTML) or Snapchat My Data (JSON or HTML) as a ZIP archive."
      );
    }

    const result = parser.parse(entries);
    if (result.conversations.length === 0) {
      throw new VoiceVaultError(
        "UNSUPPORTED_EXPORT",
        "We couldn't recognize this Instagram or Snapchat export format. Your data is safe. This version of VoiceVault doesn't support this export structure yet.",
        result.warnings[0] ??
          "Check that the archive contains readable message or chat history files."
      );
    }

    return result;
  }
}

export const InstagramParserRegistry = ArchiveParserRegistry;
export const defaultArchiveParserRegistry = new ArchiveParserRegistry();
export const defaultInstagramParserRegistry = defaultArchiveParserRegistry;
