import {
  decodeInstagramText,
  decodeUtf8Bytes,
  normalizeArchiveUri,
  parseInstagramTimestamp,
} from "./encoding";
import type { InstagramParser, ParserResult } from "./types";
import type { ExtractedZipEntry } from "@/lib/zip/safeZip";
import type { Conversation, Message, MessageMediaRef } from "@/types/archive";

const LEGACY_THREAD_JSON_RE =
  /(?:^|\/)messages\/(?:inbox|archived_threads|message_requests|filtered_threads)\/.+\/message_\d+\.json$/i;
const FLAT_MESSAGES_JSON_RE = /(?:^|\/)(?:messages|direct_messages)\.json$/i;

function getThreadDirectory(archivePath: string): string {
  const idx = archivePath.lastIndexOf("/");
  return idx >= 0 ? archivePath.slice(0, idx) : "";
}

function isFlatInstagramArray(data: unknown): boolean {
  if (Array.isArray(data)) {
    return data.some(
      (item) =>
        item &&
        typeof item === "object" &&
        ("conversation" in item || "messages" in item || "participants" in item)
    );
  }
  if (data && typeof data === "object" && "conversations" in data) {
    return Array.isArray((data as { conversations?: unknown }).conversations);
  }
  return false;
}

/**
 * ParserVersionB: Legacy / alternate Instagram JSON export formats:
 * - Older `messages/inbox/<thread>/message_1.json` (without `your_instagram_activity/`)
 * - Classic flat `messages.json` array or `{ conversations: [...] }` format.
 */
export class ParserVersionB implements InstagramParser {
  readonly platform = "instagram" as const;
  readonly id = "instagram-json-legacy";
  readonly label = "Instagram Legacy JSON Export";

  canParse(entries: ExtractedZipEntry[]): boolean {
    if (entries.some((e) => LEGACY_THREAD_JSON_RE.test(e.archivePath))) {
      return true;
    }
    for (const entry of entries) {
      if (!FLAT_MESSAGES_JSON_RE.test(entry.archivePath)) continue;
      try {
        const parsed = JSON.parse(decodeUtf8Bytes(entry.bytes));
        if (isFlatInstagramArray(parsed)) return true;
      } catch {
        // Ignore invalid JSON during detection; handled during parse
        return true;
      }
    }
    return false;
  }

  parse(entries: ExtractedZipEntry[]): ParserResult {
    const warnings: string[] = [];
    const conversations: Conversation[] = [];
    let convSeq = 0;

    // 1. Thread-folder legacy JSON
    const threadEntries = new Map<string, ExtractedZipEntry[]>();
    for (const entry of entries) {
      if (!LEGACY_THREAD_JSON_RE.test(entry.archivePath)) continue;
      const dir = getThreadDirectory(entry.archivePath);
      const list = threadEntries.get(dir) ?? [];
      list.push(entry);
      threadEntries.set(dir, list);
    }

    for (const [dir, files] of threadEntries.entries()) {
      convSeq++;
      const convId = `conv-vb-${convSeq}`;
      const participantsSet = new Set<string>();
      let resolvedTitle = "";
      const messages: Message[] = [];

      const sorted = [...files].sort((a, b) =>
        a.archivePath.localeCompare(b.archivePath, undefined, { numeric: true })
      );

      for (const file of sorted) {
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(decodeUtf8Bytes(file.bytes)) as Record<
            string,
            unknown
          >;
        } catch {
          warnings.push(
            `Skipped malformed JSON file "${file.originalFilename}".`
          );
          continue;
        }

        if (!resolvedTitle && typeof parsed.title === "string") {
          resolvedTitle = decodeInstagramText(parsed.title, 180);
        }

        if (Array.isArray(parsed.participants)) {
          for (const p of parsed.participants) {
            const name =
              typeof p === "string"
                ? decodeInstagramText(p, 120)
                : decodeInstagramText((p as { name?: unknown })?.name, 120);
            if (name) participantsSet.add(name);
          }
        }

        const rawMsgs = Array.isArray(parsed.messages) ? parsed.messages : [];
        for (const rawMsg of rawMsgs) {
          if (!rawMsg || typeof rawMsg !== "object") continue;
          const m = rawMsg as Record<string, unknown>;
          const sender = decodeInstagramText(m.sender_name ?? m.sender, 120) || null;
          if (sender) participantsSet.add(sender);

          const timestamp = parseInstagramTimestamp(
            m.timestamp_ms ?? m.timestamp ?? m.created_at
          );
          const text = decodeInstagramText(m.content ?? m.text, 2000) || null;

          const media: MessageMediaRef[] = [];
          const collect = (arr: unknown, kind: MessageMediaRef["kind"]) => {
            if (!Array.isArray(arr)) return;
            for (const item of arr) {
              const rawUri =
                typeof item === "string"
                  ? item
                  : (item as { uri?: unknown })?.uri;
              if (typeof rawUri !== "string") continue;
              const cleaned = normalizeArchiveUri(rawUri);
              if (!cleaned || cleaned.includes("..")) continue;
              const full =
                /^(?:your_instagram_activity|messages)\//i.test(cleaned) ||
                (dir && cleaned.startsWith(`${dir}/`))
                  ? cleaned
                  : dir
                  ? `${dir}/${cleaned}`
                  : cleaned;
              media.push({ uri: full, kind });
            }
          };

          collect(m.audio_files, "audio");
          collect(m.files, "file");
          collect(m.media, "media");
          if (typeof m.voice_media === "string") {
            const cleaned = normalizeArchiveUri(m.voice_media);
            if (cleaned && !cleaned.includes("..")) {
              media.push({ uri: cleaned, kind: "audio" });
            }
          }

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
          sourcePath: sorted[0]?.archivePath,
          parserVersion: this.id,
          platform: this.platform,
        });
      }
    }

    // 2. Flat messages.json format
    for (const entry of entries) {
      if (!FLAT_MESSAGES_JSON_RE.test(entry.archivePath)) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(decodeUtf8Bytes(entry.bytes));
      } catch {
        warnings.push(`Skipped malformed JSON file "${entry.originalFilename}".`);
        continue;
      }

      const items: unknown[] = Array.isArray(parsed)
        ? parsed
        : parsed &&
          typeof parsed === "object" &&
          Array.isArray((parsed as { conversations?: unknown }).conversations)
        ? (parsed as { conversations: unknown[] }).conversations
        : [];

      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        const convObj = item as Record<string, unknown>;
        convSeq++;
        const convId = `conv-vb-${convSeq}`;

        const participantsSet = new Set<string>();
        if (Array.isArray(convObj.participants)) {
          for (const p of convObj.participants) {
            const name =
              typeof p === "string"
                ? decodeInstagramText(p, 120)
                : decodeInstagramText((p as { name?: unknown })?.name, 120);
            if (name) participantsSet.add(name);
          }
        }

        const rawMsgs = Array.isArray(convObj.conversation)
          ? convObj.conversation
          : Array.isArray(convObj.messages)
          ? convObj.messages
          : [];

        const messages: Message[] = [];
        for (const rm of rawMsgs) {
          if (!rm || typeof rm !== "object") continue;
          const m = rm as Record<string, unknown>;
          const sender = decodeInstagramText(m.sender ?? m.sender_name, 120) || null;
          if (sender) participantsSet.add(sender);

          const timestamp = parseInstagramTimestamp(
            m.created_at ?? m.timestamp_ms ?? m.timestamp
          );
          const text = decodeInstagramText(m.text ?? m.content, 2000) || null;
          const media: MessageMediaRef[] = [];

          const singleUri = m.voice_media ?? m.audio_url ?? m.media_url;
          if (typeof singleUri === "string") {
            const cleaned = normalizeArchiveUri(singleUri);
            if (cleaned && !cleaned.includes("..")) {
              media.push({
                uri: cleaned,
                kind: m.voice_media || m.audio_url ? "audio" : "media",
              });
            }
          }
          if (Array.isArray(m.audio_files)) {
            for (const af of m.audio_files) {
              const u = (af as { uri?: unknown })?.uri;
              if (typeof u === "string") {
                const cleaned = normalizeArchiveUri(u);
                if (cleaned && !cleaned.includes("..")) {
                  media.push({ uri: cleaned, kind: "audio" });
                }
              }
            }
          }

          messages.push({
            id: `${convId}-m-${messages.length + 1}`,
            sender,
            timestamp,
            text,
            media,
            conversationId: convId,
          });
        }

        const participants = Array.from(participantsSet);
        const explicitTitle = decodeInstagramText(convObj.title, 180);
        const title =
          explicitTitle ||
          (participants.length > 0 ? participants.join(", ") : "Unknown conversation");

        conversations.push({
          id: convId,
          title,
          participants,
          messages,
          sourcePath: entry.archivePath,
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
