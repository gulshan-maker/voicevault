import { parse as parseHtml } from "node-html-parser";
import {
  decodeUtf8Bytes,
  normalizeArchiveUri,
  parseInstagramTimestamp,
} from "./encoding";
import type { InstagramParser, ParserResult } from "./types";
import type { ExtractedZipEntry } from "@/lib/zip/safeZip";
import type { Conversation, Message, MessageMediaRef } from "@/types/archive";
import { sanitizeDisplayText } from "@/lib/security/sanitize";

const HTML_MESSAGE_PATH_RE =
  /(?:^|\/)(?:your_instagram_activity\/)?messages\/.*message_\d+\.html?$/i;

function getThreadDirectory(archivePath: string): string {
  const idx = archivePath.lastIndexOf("/");
  return idx >= 0 ? archivePath.slice(0, idx) : "";
}

function resolveHtmlMediaUri(rawSrc: string, threadDir: string): string | null {
  const cleaned = normalizeArchiveUri(rawSrc);
  if (!cleaned || cleaned.includes("..") || /^https?:/i.test(cleaned)) {
    return null;
  }
  if (
    /^(?:your_instagram_activity|messages)\//i.test(cleaned) ||
    (threadDir && cleaned.startsWith(`${threadDir}/`))
  ) {
    return cleaned;
  }
  return threadDir ? `${threadDir}/${cleaned}` : cleaned;
}

/**
 * ParserVersionC: Instagram HTML export format
 * (e.g., your_instagram_activity/messages/inbox/<thread>/message_1.html).
 * Uses non-executing AST HTML parsing (no DOM insertion or script evaluation).
 */
export class ParserVersionC implements InstagramParser {
  readonly platform = "instagram" as const;
  readonly id = "instagram-html-v1";
  readonly label = "Instagram HTML Export";

  canParse(entries: ExtractedZipEntry[]): boolean {
    return entries.some((e) => HTML_MESSAGE_PATH_RE.test(e.archivePath));
  }

  parse(entries: ExtractedZipEntry[]): ParserResult {
    const warnings: string[] = [];
    const threadFiles = new Map<string, ExtractedZipEntry[]>();

    for (const entry of entries) {
      if (!HTML_MESSAGE_PATH_RE.test(entry.archivePath)) continue;
      const dir = getThreadDirectory(entry.archivePath);
      const list = threadFiles.get(dir) ?? [];
      list.push(entry);
      threadFiles.set(dir, list);
    }

    const conversations: Conversation[] = [];
    let convSeq = 0;

    for (const [dir, files] of threadFiles.entries()) {
      convSeq++;
      const convId = `conv-vc-${convSeq}`;
      const participantsSet = new Set<string>();
      let resolvedTitle = "";
      const messages: Message[] = [];

      const sorted = [...files].sort((a, b) =>
        a.archivePath.localeCompare(b.archivePath, undefined, { numeric: true })
      );

      for (const file of sorted) {
        const htmlText = decodeUtf8Bytes(file.bytes);
        const root = parseHtml(htmlText, {
          blockTextElements: {
            script: false,
            noscript: false,
            style: false,
          },
        });

        if (!resolvedTitle) {
          const titleEl =
            root.querySelector("header h1") ??
            root.querySelector("h1") ??
            root.querySelector("title");
          const candidateTitle = sanitizeDisplayText(titleEl?.text, 180);
          if (
            candidateTitle &&
            candidateTitle.toLowerCase() !== "messages" &&
            candidateTitle.toLowerCase() !== "instagram"
          ) {
            resolvedTitle = candidateTitle;
          }
        }

        // Standard Meta HTML export wraps each message in `div.pam` or `div._a6-g` / `section._a6-g`
        let blocks = root.querySelectorAll("div.pam");
        if (blocks.length === 0) {
          blocks = root.querySelectorAll("div._a6-g, section._a6-g");
        }
        if (blocks.length === 0) {
          blocks = root.querySelectorAll("article");
        }
        if (blocks.length === 0) {
          // Fallback: find parent containers of <audio> tags
          const audioEls = root.querySelectorAll("audio");
          blocks = audioEls
            .map((a) => a.parentNode?.parentNode ?? a.parentNode)
            .filter((n): n is NonNullable<typeof n> => Boolean(n)) as typeof blocks;
        }

        for (const block of blocks) {
          const audioEls = block.querySelectorAll("audio, audio source");
          const linkEls = block
            .querySelectorAll("a[href]")
            .filter((a) =>
              /\.(m4a|mp4|mp3|wav|ogg|opus|webm|aac|amr|flac)$/i.test(
                a.getAttribute("href") ?? ""
              )
            );

          const media: MessageMediaRef[] = [];
          const seenUris = new Set<string>();

          for (const el of audioEls) {
            const src = el.getAttribute("src");
            if (!src) continue;
            const uri = resolveHtmlMediaUri(src, dir);
            if (uri && !seenUris.has(uri)) {
              seenUris.add(uri);
              media.push({ uri, kind: "audio" });
            }
          }

          for (const a of linkEls) {
            const href = a.getAttribute("href");
            if (!href) continue;
            const uri = resolveHtmlMediaUri(href, dir);
            if (uri && !seenUris.has(uri)) {
              seenUris.add(uri);
              media.push({ uri, kind: "file" });
            }
          }

          const senderEl =
            block.querySelector("div._2ph_._a6-h, div._3-96._2pio._2lek._2lel, h2, .sender");
          const sender = sanitizeDisplayText(senderEl?.text, 120) || null;
          if (sender) participantsSet.add(sender);

          const timeEl =
            block.querySelector("div._3-94._a6-o, div._3-94._2lem, time, .timestamp");
          const timestampRaw =
            timeEl?.getAttribute("datetime") ?? timeEl?.text ?? "";
          const timestamp = parseInstagramTimestamp(timestampRaw);

          const textEl = block.querySelector("div._2ph_._a6-p, p, .message-text");
          const text = sanitizeDisplayText(textEl?.text, 2000) || null;

          if (sender || timestamp || text || media.length > 0) {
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
      } else {
        warnings.push(
          `HTML file in "${dir || "root"}" did not contain recognizable message blocks.`
        );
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
