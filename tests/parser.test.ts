import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { safeExtractZip } from "@/lib/zip/safeZip";
import { defaultInstagramParserRegistry } from "@/lib/parsers/registry";
import {
  buildSampleInstagramVersionAZip,
  makeM4aHeaderBytes,
} from "./fixtures/buildFixtures";

describe("InstagramParserRegistry", () => {
  it("parses supported modern Meta JSON export (Version A) including Latin-1 UTF-8 decoding", async () => {
    const zipBytes = buildSampleInstagramVersionAZip();
    const extracted = await safeExtractZip(zipBytes, { filename: "export.zip" });
    const parsed = defaultInstagramParserRegistry.parse(extracted.entries);

    expect(parsed.parserId).toBe("instagram-json-v1");
    expect(parsed.conversations).toHaveLength(2);

    const sarah = parsed.conversations.find((c) => c.title === "Sarah");
    expect(sarah).toBeDefined();
    expect(sarah?.messages).toHaveLength(3);
    expect(sarah?.messages[0].sender).toBe("Sarah");
    expect(sarah?.messages[0].media[0].kind).toBe("audio");

    const alex = parsed.conversations.find((c) => c.title.startsWith("Aléx"));
    expect(alex).toBeDefined();
    expect(alex?.title).toBe("Aléx 🎙️");
    expect(alex?.messages[0].sender).toBe("Aléx 🎙️");
  });

  it("parses alternate legacy JSON export (Version B)", async () => {
    const legacyFlat = [
      {
        participants: ["Jordan", "User"],
        conversation: [
          {
            sender: "Jordan",
            created_at: "2023-05-11T10:20:00Z",
            voice_media: "audio/legacy_voice.m4a",
          },
          {
            sender: "User",
            created_at: "2023-05-11T10:21:00Z",
            text: "Got it!",
          },
        ],
      },
    ];

    const zipBytes = zipSync({
      "messages.json": strToU8(JSON.stringify(legacyFlat)),
      "audio/legacy_voice.m4a": makeM4aHeaderBytes(64),
    });

    const extracted = await safeExtractZip(zipBytes);
    const parsed = defaultInstagramParserRegistry.parse(extracted.entries);

    expect(parsed.parserId).toBe("instagram-json-legacy");
    expect(parsed.conversations).toHaveLength(1);
    expect(parsed.conversations[0].messages).toHaveLength(2);
    expect(parsed.conversations[0].messages[0].media[0].uri).toBe(
      "audio/legacy_voice.m4a"
    );
  });

  it("parses Instagram HTML export (Version C) safely without executing scripts", async () => {
    const html = `<!DOCTYPE html>
<html>
  <head><title>Maya</title></head>
  <body>
    <header><h1>Maya</h1></header>
    <div class="pam _3-95 _2ph- _a6-g uiBoxWhite noborder">
      <div class="_3-96 _2pio _2lek _2lel">Maya</div>
      <div class="_3-96 _2let">
        <audio controls src="audio/maya_note.m4a"></audio>
        <script>window.__xss = true;</script>
      </div>
      <div class="_3-94 _a6-o">Aug 14, 2024 8:42 pm</div>
    </div>
  </body>
</html>`;

    const zipBytes = zipSync({
      "your_instagram_activity/messages/inbox/maya_123/message_1.html":
        strToU8(html),
      "your_instagram_activity/messages/inbox/maya_123/audio/maya_note.m4a":
        makeM4aHeaderBytes(96),
    });

    const extracted = await safeExtractZip(zipBytes);
    const parsed = defaultInstagramParserRegistry.parse(extracted.entries);

    expect(parsed.parserId).toBe("instagram-html-v1");
    expect(parsed.conversations).toHaveLength(1);
    expect(parsed.conversations[0].title).toBe("Maya");
    expect(parsed.conversations[0].messages).toHaveLength(1);
    expect(parsed.conversations[0].messages[0].sender).toBe("Maya");
    expect(parsed.conversations[0].messages[0].media[0].uri).toBe(
      "your_instagram_activity/messages/inbox/maya_123/audio/maya_note.m4a"
    );
  });

  it("handles missing metadata without fabricating sender or timestamp", async () => {
    const jsonMissingMeta = {
      messages: [
        {
          audio_files: [{ uri: "voice_anon.m4a" }],
        },
      ],
    };

    const zipBytes = zipSync({
      "your_instagram_activity/messages/inbox/unknown_1/message_1.json":
        strToU8(JSON.stringify(jsonMissingMeta)),
    });

    const extracted = await safeExtractZip(zipBytes);
    const parsed = defaultInstagramParserRegistry.parse(extracted.entries);

    expect(parsed.conversations).toHaveLength(1);
    expect(parsed.conversations[0].title).toBe("Unknown conversation");
    expect(parsed.conversations[0].messages[0].sender).toBeNull();
    expect(parsed.conversations[0].messages[0].timestamp).toBeNull();
    expect(parsed.conversations[0].messages[0].media[0].uri).toBe(
      "your_instagram_activity/messages/inbox/unknown_1/voice_anon.m4a"
    );
  });

  it("gracefully reports warnings on malformed JSON and survives partial corruption", async () => {
    const zipBytes = zipSync({
      "your_instagram_activity/messages/inbox/broken/message_1.json":
        strToU8("{ invalid json !!!"),
      "your_instagram_activity/messages/inbox/ok/message_1.json": strToU8(
        JSON.stringify({
          title: "Chris",
          participants: [{ name: "Chris" }],
          messages: [{ sender_name: "Chris", timestamp_ms: 1700000000000 }],
        })
      ),
    });

    const extracted = await safeExtractZip(zipBytes);
    const parsed = defaultInstagramParserRegistry.parse(extracted.entries);

    expect(parsed.conversations).toHaveLength(1);
    expect(parsed.conversations[0].title).toBe("Chris");
    expect(parsed.warnings.length).toBeGreaterThan(0);
  });

  it("throws UNSUPPORTED_EXPORT when archive structure is unrecognized", async () => {
    const zipBytes = zipSync({
      "photos/vacation.txt": strToU8("not an instagram or snapchat export"),
    });

    const extracted = await safeExtractZip(zipBytes);
    expect(() =>
      defaultInstagramParserRegistry.parse(extracted.entries)
    ).toThrowError(/couldn't recognize this Instagram or Snapchat export format/i);
  });

  it("parses Snapchat JSON export (json/chat_history.json) including Media IDs and generic saved buckets", async () => {
    const snapJson = {
      Chloe: [
        {
          From: "chloe_s",
          "Media Type": "AUDIO",
          Created: "2024-06-15 19:22:10 UTC",
          "Media IDs": "b~snap001",
        },
      ],
      "Received Saved Chat History": [
        {
          From: "Liam",
          "Conversation Title": "Liam",
          "Media Type": "AUDIO",
          Created: "2024-09-02 21:14:00 UTC",
          "Media IDs": "b~snap002",
        },
      ],
    };

    const zipBytes = zipSync({
      "json/chat_history.json": strToU8(JSON.stringify(snapJson)),
      "chat_media/2024-06-15_b~snap001.m4a": makeM4aHeaderBytes(64),
      "chat_media/2024-09-02_b~snap002.m4a": makeM4aHeaderBytes(72),
    });

    const extracted = await safeExtractZip(zipBytes);
    const parsed = defaultInstagramParserRegistry.parse(extracted.entries);

    expect(parsed.platform).toBe("snapchat");
    expect(parsed.parserId).toBe("snapchat-json-v1");
    expect(parsed.conversations).toHaveLength(2);

    const chloe = parsed.conversations.find((c) => c.title === "Chloe");
    expect(chloe?.messages[0].sender).toBe("chloe_s");
    expect(chloe?.messages[0].media[0].uri).toBe(
      "chat_media/2024-06-15_b~snap001.m4a"
    );
    expect(chloe?.messages[0].media[0].kind).toBe("audio");

    const liam = parsed.conversations.find((c) => c.title === "Liam");
    expect(liam).toBeDefined();
    expect(liam?.messages[0].media[0].uri).toBe(
      "chat_media/2024-09-02_b~snap002.m4a"
    );
  });

  it("parses Snapchat HTML export (html/chat_history.html) safely resolving ../chat_media paths", async () => {
    const snapHtml = `<!DOCTYPE html>
<html>
  <body>
    <table>
      <tr><th>From</th><th>Timestamp</th><th>Media</th></tr>
      <tr>
        <td><h4 class="conversation">Zoe</h4><b class="sender">zoe_snap</b></td>
        <td><time>2024-10-05 12:00:00 UTC</time></td>
        <td><audio controls src="../chat_media/zoe_voice.m4a"></audio><script>alert(1)</script></td>
      </tr>
    </table>
  </body>
</html>`;

    const zipBytes = zipSync({
      "html/chat_history.html": strToU8(snapHtml),
      "chat_media/zoe_voice.m4a": makeM4aHeaderBytes(90),
    });

    const extracted = await safeExtractZip(zipBytes);
    const parsed = defaultInstagramParserRegistry.parse(extracted.entries);

    expect(parsed.platform).toBe("snapchat");
    expect(parsed.parserId).toBe("snapchat-html-v1");
    expect(parsed.conversations).toHaveLength(1);
    expect(parsed.conversations[0].title).toBe("Zoe");
    expect(parsed.conversations[0].messages[0].sender).toBe("zoe_snap");
    expect(parsed.conversations[0].messages[0].media[0].uri).toBe(
      "chat_media/zoe_voice.m4a"
    );
  });
});
