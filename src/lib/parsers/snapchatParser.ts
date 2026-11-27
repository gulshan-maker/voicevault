import { parse as parseHtml } from "node-html-parser";
import {
  decodeUtf8Bytes,
  normalizeArchiveUri,
  parseInstagramTimestamp,
  resolveRelativeArchivePath,
} from "./encoding";
import type { ArchiveParser, ParserResult } from "./types";
import type { ExtractedZipEntry } from "@/lib/zip/safeZip";
import { sanitizeDisplayText } from "@/lib/security/sanitize";
import type { Conversation, Message, MessageMediaRef } from "@/types/archive";

const SNAP_JSON_PATH_RE = /(?:^|\/)(?:json\/)?chat_history\.json$/i;
const SNAP_HTML_PATH_RE = /(?:^|\/)(?:html\/)?chat_history\.html?$/i;
const AUDIO_EXT_RE =
  /\.(m4a|mp4|mp3|wav|ogg|oga|opus|webm|aac|amr|flac|caf|3gp)$/i;
const SNAP_GENERIC_BUCKETS_RE =
  /^(?:received|sent|saved)(?:\s+saved)?\s+chat\s+history$/i;

function isStructuredDoc(archivePath: string): boolean {
  return /\.(json|html?)$/i.test(archivePath);
}

function getDir(archivePath: string): string {
  const idx = archivePath.lastIndexOf("/");
  return idx >= 0 ? archivePath.slice(0, idx) : "";
}

function buildMediaLookup(entries: ExtractedZipEntry[]) {
  const nonDoc = entries.filter((e) => !isStructuredDoc(e.archivePath));
  const byExact = new Map<string, ExtractedZipEntry>();
  const byLower = new Map<string, ExtractedZipEntry>();

  for (const e of nonDoc) {
    const norm = normalizeArchiveUri(e.archivePath);
    if (!byExact.has(norm)) byExact.set(norm, e);
    if (!byLower.has(norm.toLowerCase())) byLower.set(norm.toLowerCase(), e);
  }

  return {
    resolveToken(rawToken: string, baseDir = ""): string | null {
      const cleaned = rawToken.trim();
      if (!cleaned) return null;

      // 1. Direct path check
      const resolvedRel = resolveRelativeArchivePath(cleaned, baseDir);
      if (resolvedRel) {
        const hit =
          byExact.get(resolvedRel) ?? byLower.get(resolvedRel.toLowerCase());
        if (hit) return hit.archivePath;
      }

      const norm = normalizeArchiveUri(cleaned);
      const exactHit = byExact.get(norm) ?? byLower.get(norm.toLowerCase());
      if (exactHit) return exactHit.archivePath;

      // 2. Try under chat_media/
      const chatMediaCandidate = `chat_media/${norm}`;
      const cmHit =
        byExact.get(chatMediaCandidate) ??
        byLower.get(chatMediaCandidate.toLowerCase());
      if (cmHit) return cmHit.archivePath;

      // 3. Snapchat Media ID token match against filenames in chat_media/ or media/
      const tokenLower = norm.toLowerCase();
      if (tokenLower.length >= 4 && !tokenLower.includes("/")) {
        const matches = nonDoc.filter((e) => {
          const fname = e.originalFilename.toLowerCase();
          const stem = fname.replace(/\.[^.]+$/, "");
          return (
            stem === tokenLower ||
            fname.includes(`_${tokenLower}`) ||
            fname.startsWith(`${tokenLower}.`) ||
            stem.includes(tokenLower)
          );
        });
        if (matches.length === 1) {
          return matches[0].archivePath;
        }
        // Prefer audio-looking file inside chat_media/ if multiple formats exist
        const chatMediaMatches = matches.filter((m) =>
          m.archivePath.toLowerCase().includes("chat_media/")
        );
        if (chatMediaMatches.length === 1) {
          return chatMediaMatches[0].archivePath;
        }
      }

      return null;
    },
  };
}

function collectSnapchatMediaRefs(
  msg: Record<string, unknown>,
  lookup: ReturnType<typeof buildMediaLookup>,
  baseDir: string
): MessageMediaRef[] {
  const refs: MessageMediaRef[] = [];
  const seen = new Set<string>();

  const mediaType = String(
    msg["Media Type"] ?? msg.media_type ?? ""
  ).toUpperCase();
  const kind: MessageMediaRef["kind"] =
    mediaType === "AUDIO" ||
    mediaType === "NOTE" ||
    mediaType === "VOICE" ||
    mediaType === "VOICE_NOTE"
      ? "audio"
      : "file";

  const pushUriOrToken = (rawVal: unknown, explicitKind?: MessageMediaRef["kind"]) => {
    if (typeof rawVal !== "string") return;
    const trimmed = rawVal.trim();
    if (!trimmed) return;

    const resolved = lookup.resolveToken(trimmed, baseDir);
    const finalUri = resolved ?? normalizeArchiveUri(trimmed);
    if (!finalUri || seen.has(finalUri)) return;

    const resolvedKind =
      explicitKind ??
      (kind === "audio" || AUDIO_EXT_RE.test(finalUri) ? "audio" : "file");
    if (resolvedKind === "file" && !AUDIO_EXT_RE.test(finalUri) && mediaType === "TEXT") {
      return;
    }

    seen.add(finalUri);
    refs.push({ uri: finalUri, kind: resolvedKind });
  };

  for (const field of [
    msg["Media"],
    msg.media,
    msg.uri,
    msg["File"],
    msg.file,
    msg.audio_url,
  ]) {
    if (typeof field === "string") {
      pushUriOrToken(field);
    } else if (Array.isArray(field)) {
      for (const item of field) {
        if (typeof item === "string") pushUriOrToken(item);
        else if (item && typeof item === "object") {
          const obj = item as Record<string, unknown>;
          pushUriOrToken(obj.uri ?? obj.path ?? obj.media_id);
        }
      }
    }
  }

  const rawMediaIds = msg["Media IDs"] ?? msg.media_ids ?? msg["Media ID"];
  if (typeof rawMediaIds === "string" && rawMediaIds.trim()) {
    const tokens = rawMediaIds
      .split(/[\s,;]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    for (const token of tokens) {
      pushUriOrToken(token, kind);
    }
  } else if (Array.isArray(rawMediaIds)) {
    for (const t of rawMediaIds) {
      pushUriOrToken(t, kind);
    }
  }

  return refs;
}

/**
 * ParserSnapchatJson: Official Snapchat My Data JSON export (`json/chat_history.json` or `chat_history.json`).
 */
export class ParserSnapchatJson implements ArchiveParser {
  readonly platform = "snapchat" as const;
  readonly id = "snapchat-json-v1";
  readonly label = "Snapchat JSON Export";

  canParse(entries: ExtractedZipEntry[]): boolean {
    return entries.some((e) => SNAP_JSON_PATH_RE.test(e.archivePath));
  }

  parse(entries: ExtractedZipEntry[]): ParserResult {
    const warnings: string[] = [];
    const lookup = buildMediaLookup(entries);
    const jsonEntries = entries.filter((e) =>
      SNAP_JSON_PATH_RE.test(e.archivePath)
    );

    const convBuckets = new Map<
      string,
      {
        title: string;
        participants: Set<string>;
        messages: Message[];
        sourcePath: string;
      }
    >();

    const getOrCreateBucket = (
      titleRaw: string,
      sourcePath: string
    ) => {
      const title =
        sanitizeDisplayText(titleRaw, 180) || "Unknown conversation";
      const key = title.toLowerCase();
      let bucket = convBuckets.get(key);
      if (!bucket) {
        bucket = {
          title,
          participants: new Set<string>(),
          messages: [],
          sourcePath,
        };
        convBuckets.set(key, bucket);
      }
      return bucket;
    };

    for (const entry of jsonEntries) {
      const baseDir = getDir(entry.archivePath);
      let parsed: unknown;
      try {
        parsed = JSON.parse(decodeUtf8Bytes(entry.bytes));
      } catch {
        warnings.push(
          `Skipped malformed Snapchat JSON file "${entry.originalFilename}".`
        );
        continue;
      }

      if (!parsed || typeof parsed !== "object") {
        warnings.push(
          `Unexpected JSON structure in "${entry.originalFilename}".`
        );
        continue;
      }

      const processMessageArray = (
        bucketKeyTitle: string | null,
        arr: unknown[]
      ) => {
        for (const item of arr) {
          if (!item || typeof item !== "object") continue;
          const m = item as Record<string, unknown>;

          const explicitConv = sanitizeDisplayText(
            String(
              m["Conversation Title"] ??
                m.conversation_title ??
                m["Conversation"] ??
                ""
            ),
            180
          );
          const from =
            sanitizeDisplayText(
              String(m["From"] ?? m.from ?? m.sender ?? m.sender_name ?? ""),
              120
            ) || null;
          const to =
            sanitizeDisplayText(
              String(m["To"] ?? m.to ?? m.recipient ?? ""),
              120
            ) || null;

          let convTitle = bucketKeyTitle;
          if (!convTitle || SNAP_GENERIC_BUCKETS_RE.test(convTitle)) {
            convTitle =
              explicitConv ||
              (m["IsSender"] === true ? to : from) ||
              from ||
              to ||
              "Unknown conversation";
          }

          const bucket = getOrCreateBucket(convTitle, entry.archivePath);
          if (from) bucket.participants.add(from);
          if (to) bucket.participants.add(to);

          const timestamp = parseInstagramTimestamp(
            m["Created"] ??
              m.created ??
              m["Created(microseconds)"] ??
              m.timestamp_ms ??
              m.timestamp
          );
          const text =
            sanitizeDisplayText(
              String(m["Content"] ?? m.content ?? m.text ?? ""),
              2000
            ) || null;

          const media = collectSnapchatMediaRefs(m, lookup, baseDir);

          bucket.messages.push({
            id: `snap-msg-${bucket.messages.length + 1}`,
            sender: from,
            timestamp,
            text,
            media,
            conversationId: "",
          });
        }
      };

      if (Array.isArray(parsed)) {
        processMessageArray(null, parsed);
      } else {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.conversations)) {
          for (const convItem of obj.conversations) {
            if (!convItem || typeof convItem !== "object") continue;
            const cObj = convItem as Record<string, unknown>;
            const title = sanitizeDisplayText(
              String(cObj.title ?? cObj.name ?? ""),
              180
            );
            const msgs = Array.isArray(cObj.messages) ? cObj.messages : [];
            processMessageArray(title || null, msgs);
          }
        } else {
          for (const [key, val] of Object.entries(obj)) {
            if (!Array.isArray(val)) continue;
            processMessageArray(key, val);
          }
        }
      }
    }

    const conversations: Conversation[] = [];
    let seq = 0;
    for (const bucket of convBuckets.values()) {
      seq++;
      const convId = `conv-snap-${seq}`;
      const messages = bucket.messages.map((m, idx) => ({
        ...m,
        id: `${convId}-m-${idx + 1}`,
        conversationId: convId,
      }));
      conversations.push({
        id: convId,
        title: bucket.title,
        participants: Array.from(bucket.participants),
        messages,
        sourcePath: bucket.sourcePath,
        parserVersion: this.id,
        platform: this.platform,
      });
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

/**
 * ParserSnapchatHtml: Official Snapchat HTML export (`html/chat_history.html` or `chat_history.html`).
 */
export class ParserSnapchatHtml implements ArchiveParser {
  readonly platform = "snapchat" as const;
  readonly id = "snapchat-html-v1";
  readonly label = "Snapchat HTML Export";

  canParse(entries: ExtractedZipEntry[]): boolean {
    return entries.some((e) => SNAP_HTML_PATH_RE.test(e.archivePath));
  }

  parse(entries: ExtractedZipEntry[]): ParserResult {
    const warnings: string[] = [];
    const lookup = buildMediaLookup(entries);
    const htmlEntries = entries.filter((e) =>
      SNAP_HTML_PATH_RE.test(e.archivePath)
    );

    const convBuckets = new Map<
      string,
      {
        title: string;
        participants: Set<string>;
        messages: Message[];
        sourcePath: string;
      }
    >();

    const getOrCreateBucket = (titleRaw: string, sourcePath: string) => {
      const title =
        sanitizeDisplayText(titleRaw, 180) || "Unknown conversation";
      const key = title.toLowerCase();
      let bucket = convBuckets.get(key);
      if (!bucket) {
        bucket = {
          title,
          participants: new Set<string>(),
          messages: [],
          sourcePath,
        };
        convBuckets.set(key, bucket);
      }
      return bucket;
    };

    for (const entry of htmlEntries) {
      const baseDir = getDir(entry.archivePath);
      const htmlText = decodeUtf8Bytes(entry.bytes);
      const root = parseHtml(htmlText, {
        blockTextElements: {
          script: false,
          noscript: false,
          style: false,
        },
      });

      // Snapchat HTML exports typically wrap entries in table rows or div blocks in .rightpanel
      let blocks = root.querySelectorAll("table tr");
      if (blocks.length === 0) {
        blocks = root.querySelectorAll(
          "div.chat-message, div.message, .rightpanel > div, article"
        );
      }
      if (blocks.length === 0) {
        const audioEls = root.querySelectorAll("audio");
        blocks = audioEls
          .map((a) => a.parentNode?.parentNode ?? a.parentNode)
          .filter((n): n is NonNullable<typeof n> => Boolean(n)) as typeof blocks;
      }

      for (const block of blocks) {
        const audioEls = block.querySelectorAll("audio, audio source");
        const linkEls = block
          .querySelectorAll("a[href]")
          .filter((a) => {
            const href = a.getAttribute("href") ?? "";
            return (
              AUDIO_EXT_RE.test(href) ||
              href.toLowerCase().includes("chat_media/")
            );
          });

        const media: MessageMediaRef[] = [];
        const seen = new Set<string>();

        for (const el of audioEls) {
          const src = el.getAttribute("src");
          if (!src) continue;
          const resolved =
            lookup.resolveToken(src, baseDir) ??
            resolveRelativeArchivePath(src, baseDir);
          if (resolved && !seen.has(resolved)) {
            seen.add(resolved);
            media.push({ uri: resolved, kind: "audio" });
          }
        }

        for (const a of linkEls) {
          const href = a.getAttribute("href");
          if (!href) continue;
          const resolved =
            lookup.resolveToken(href, baseDir) ??
            resolveRelativeArchivePath(href, baseDir);
          if (resolved && !seen.has(resolved)) {
            seen.add(resolved);
            media.push({ uri: resolved, kind: "file" });
          }
        }

        // Skip table header rows with no message/audio metadata
        if (block.querySelectorAll("th").length > 0 && media.length === 0) {
          continue;
        }

        const convEl = block.querySelector(
          ".conversation, .chat-title, [data-conversation], h3, h4"
        );
        const senderEl = block.querySelector(
          ".sender, .from, b, strong, [data-sender]"
        );
        const timeEl = block.querySelector("time, .timestamp, .date");

        const rawText = sanitizeDisplayText(block.text, 2000);
        const convTitle =
          sanitizeDisplayText(convEl?.text, 180) ||
          sanitizeDisplayText(
            block.getAttribute("data-conversation"),
            180
          ) ||
          "Unknown conversation";

        const sender =
          sanitizeDisplayText(senderEl?.text, 120) ||
          sanitizeDisplayText(block.getAttribute("data-sender"), 120) ||
          null;

        let timestamp = parseInstagramTimestamp(
          timeEl?.getAttribute("datetime") ?? timeEl?.text ?? ""
        );
        if (!timestamp) {
          const utcMatch = rawText.match(
            /\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\s*UTC/i
          );
          if (utcMatch) {
            timestamp = parseInstagramTimestamp(utcMatch[0]);
          }
        }

        if (sender || timestamp || media.length > 0) {
          const bucket = getOrCreateBucket(convTitle, entry.archivePath);
          if (sender) bucket.participants.add(sender);
          bucket.messages.push({
            id: `snap-html-m-${bucket.messages.length + 1}`,
            sender,
            timestamp,
            text: rawText || null,
            media,
            conversationId: "",
          });
        }
      }
    }

    const conversations: Conversation[] = [];
    let seq = 0;
    for (const bucket of convBuckets.values()) {
      seq++;
      const convId = `conv-sh-${seq}`;
      conversations.push({
        id: convId,
        title: bucket.title,
        participants: Array.from(bucket.participants),
        messages: bucket.messages.map((m, idx) => ({
          ...m,
          id: `${convId}-m-${idx + 1}`,
          conversationId: convId,
        })),
        sourcePath: bucket.sourcePath,
        parserVersion: this.id,
        platform: this.platform,
      });
    }

    if (conversations.length === 0) {
      warnings.push(
        "Snapchat HTML file did not contain recognizable message blocks."
      );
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
