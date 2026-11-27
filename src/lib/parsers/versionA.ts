import {
  decodeInstagramText,
  decodeUtf8Bytes,
  normalizeArchiveUri,
  parseInstagramTimestamp,
} from "./encoding";
import type { InstagramParser, ParserResult } from "./types";
import type { ExtractedZipEntry } from "@/lib/zip/safeZip";
import type { Conversation, Message, MessageMediaRef } from "@/types/archive";

interface RawMetaMediaItem {
  uri?: unknown;
  creation_timestamp?: unknown;
}

interface RawMetaMessage {
  sender_name?: unknown;
  timestamp_ms?: unknown;
  timestamp?: unknown;
  content?: unknown;
  audio_files?: unknown;
  files?: unknown;
  media?: unknown;
  share?: unknown;
}

interface RawMetaThread {
  participants?: Array<{ name?: unknown }>;
  messages?: unknown;
  title?: unknown;
  thread_path?: unknown;
}

const MODERN_JSON_PATH_RE =
  /(?:^|\/)your_instagram_activity\/messages\/.+\/message_\d+\.json$/i;

function getThreadDirectory(archivePath: string): string {
  const idx = archivePath.lastIndexOf("/");
  return idx >= 0 ? archivePath.slice(0, idx) : "";
}

function resolveMediaUri(rawUri: unknown, threadDir: string): string | null {
  if (typeof rawUri !== "string") return null;
  const cleaned = normalizeArchiveUri(rawUri);
  if (!cleaned || cleaned.includes("..")) return null;
  if (
    /^(?:your_instagram_activity|messages)\//i.test(cleaned) ||
    (threadDir && cleaned.startsWith(`${threadDir}/`))
  ) {
    return cleaned;
  }
  return threadDir ? `${threadDir}/${cleaned}` : cleaned;
}

function collectMediaRefs(
  msg: RawMetaMessage,
  threadDir: string
): MessageMediaRef[] {
  const refs: MessageMediaRef[] = [];

  const pushItems = (
    items: unknown,
    kind: MessageMediaRef["kind"]
  ) => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const raw = item as RawMetaMediaItem;
      const uri = resolveMediaUri(raw.uri, threadDir);
      if (!uri) continue;
      refs.push({
        uri,
        kind,
        creationTimestampMs: parseInstagramTimestamp(raw.creation_timestamp),
      });
    }
  };

  pushItems(msg.audio_files, "audio");
  pushItems(msg.files, "file");
  pushItems(msg.media, "media");

  return refs;
}

/**
 * ParserVersionA: Modern Meta / Instagram JSON export format
 * (e.g., your_instagram_activity/messages/inbox/<thread>/message_1.json).
 */
export class ParserVersionA implements InstagramParser {
  readonly platform = "instagram" as const;
  readonly id = "instagram-json-v1";
  readonly label = "Instagram JSON Export (Meta v1)";

  canParse(entries: ExtractedZipEntry[]): boolean {
    return entries.some((e) => MODERN_JSON_PATH_RE.test(e.archivePath));
  }

  parse(entries: ExtractedZipEntry[]): ParserResult {
    const warnings: string[] = [];
    const threadEntries = new Map<string, ExtractedZipEntry[]>();

    for (const entry of entries) {
      if (!MODERN_JSON_PATH_RE.test(entry.archivePath)) continue;
      const dir = getThreadDirectory(entry.archivePath);
      const list = threadEntries.get(dir) ?? [];
      list.push(entry);
      threadEntries.set(dir, list);
    }

    const conversations: Conversation[] = [];
    let convSeq = 0;

    for (const [dir, files] of threadEntries.entries()) {
      convSeq++;
      const convId = `conv-va-${convSeq}`;
      const participantsSet = new Set<string>();
      let resolvedTitle = "";
      const messages: Message[] = [];

      const sortedFiles = [...files].sort((a, b) =>
        a.archivePath.localeCompare(b.archivePath, undefined, { numeric: true })
      );

      for (const file of sortedFiles) {
        let parsed: RawMetaThread;
        try {
          parsed = JSON.parse(decodeUtf8Bytes(file.bytes)) as RawMetaThread;
        } catch {
          warnings.push(
            `Skipped malformed JSON file "${file.originalFilename}" in conversation folder.`
          );
          continue;
        }

        if (!parsed || typeof parsed !== "object") {
          warnings.push(
            `Unexpected JSON structure in "${file.originalFilename}".`
          );
          continue;
        }

        if (!resolvedTitle && typeof parsed.title === "string") {
          resolvedTitle = decodeInstagramText(parsed.title, 180);
        }

        if (Array.isArray(parsed.participants)) {
          for (const p of parsed.participants) {
            const name = decodeInstagramText(p?.name, 120);
            if (name) participantsSet.add(name);
          }
        }

        if (!Array.isArray(parsed.messages)) {
          warnings.push(
            `No messages list found in "${file.originalFilename}".`
          );
          continue;
        }

        for (let idx = 0; idx < parsed.messages.length; idx++) {
          const rawMsg = parsed.messages[idx];
          if (!rawMsg || typeof rawMsg !== "object") continue;
          const m = rawMsg as RawMetaMessage;

          const sender = decodeInstagramText(m.sender_name, 120) || null;
          if (sender) participantsSet.add(sender);

          const timestamp = parseInstagramTimestamp(
            m.timestamp_ms ?? m.timestamp
          );
          const text = decodeInstagramText(m.content, 2000) || null;
          const media = collectMediaRefs(m, dir);

          messages.push({
            id: `${convId}-m-${messages.length + 1}`,
            sender,
            timestamp,
            text,
            media,
            conversationId: convId,
          });
        }
      }

      const participants = Array.from(participantsSet);
      const title =
        resolvedTitle ||
        (participants.length > 0 ? participants.join(", ") : "Unknown conversation");

      if (messages.length > 0 || participants.length > 0 || resolvedTitle) {
        conversations.push({
          id: convId,
          title,
          participants,
          messages,
          sourcePath: sortedFiles[0]?.archivePath,
          parserVersion: this.id,
          platform: this.platform,
        });
      }
    }

    return {
      platform: this.platform,
      parserId: this.id,
      parserLabel: this.label,
      conversations,
      warnings,
    };
  }
}
