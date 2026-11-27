import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { importInstagramArchive } from "@/lib/pipeline/importArchive";
import { matchAudioToConversations } from "@/lib/matcher/mediaMatcher";
import { analyzeAudioFile } from "@/lib/audio/metadata";
import {
  buildSampleInstagramVersionAZip,
  makeM4aHeaderBytes,
  makeOggBytes,
  makeValidWavBytes,
} from "./fixtures/buildFixtures";
import type { Conversation } from "@/types/archive";

describe("Media matching & archive import pipeline", () => {
  it("matches audio files accurately to conversations, senders, and dates while keeping orphans unmatched", async () => {
    const zipBytes = buildSampleInstagramVersionAZip();
    const res = await importInstagramArchive(zipBytes, {
      filename: "sample-instagram-export.zip",
      probeBrowserDuration: false,
    });

    expect(res.summary.conversationCount).toBe(2);
    expect(res.voiceNotes).toHaveLength(5);

    const sarahNotes = res.voiceNotes.filter(
      (n) => n.conversationTitle === "Sarah"
    );
    expect(sarahNotes).toHaveLength(3);
    expect(sarahNotes.every((n) => n.classification === "voice_message")).toBe(
      true
    );
    expect(sarahNotes.every((n) => n.matchStatus === "matched")).toBe(true);

    const orphan = res.voiceNotes.find(
      (n) => n.originalFilename === "orphan_note.ogg"
    );
    expect(orphan).toBeDefined();
    expect(orphan?.matchStatus).toBe("unmatched");
    expect(orphan?.classification).toBe("audio_file");
    expect(orphan?.sender).toBeNull();
    expect(orphan?.conversationTitle).toBeNull();
    expect(orphan?.timestamp).toBeNull();
  });

  it("handles unknown sender, unknown timestamp, missing file, and duplicate references safely", async () => {
    const audioBytes = makeM4aHeaderBytes(80);
    const analysis = await analyzeAudioFile(audioBytes, "voice.m4a", {
      probeBrowserDuration: false,
    });

    const convs: Conversation[] = [
      {
        id: "conv-1",
        title: "Unknown conversation",
        participants: [],
        sourcePath: "your_instagram_activity/messages/inbox/x/message_1.json",
        messages: [
          {
            id: "m1",
            sender: null,
            timestamp: null,
            text: null,
            media: [
              {
                uri: "your_instagram_activity/messages/inbox/x/audio/voice.m4a",
                kind: "audio",
              },
            ],
            conversationId: "conv-1",
          },
          {
            id: "m2",
            sender: "Sam",
            timestamp: 1700000000000,
            text: null,
            media: [
              {
                uri: "your_instagram_activity/messages/inbox/x/audio/voice.m4a",
                kind: "file",
              },
              {
                uri: "your_instagram_activity/messages/inbox/x/audio/missing.m4a",
                kind: "audio",
              },
            ],
            conversationId: "conv-1",
          },
        ],
      },
    ];

    const result = matchAudioToConversations("arch-test", convs, [
      {
        entry: {
          entryId: "e1",
          archivePath: "your_instagram_activity/messages/inbox/x/audio/voice.m4a",
          originalFilename: "voice.m4a",
          duplicateIndex: 0,
          bytes: audioBytes,
          compressedSize: audioBytes.byteLength,
          uncompressedSize: audioBytes.byteLength,
        },
        analysis,
      },
    ]);

    expect(result.voiceNotes).toHaveLength(2);
    expect(result.voiceNotes[0].sender).toBeNull();
    expect(result.voiceNotes[0].timestamp).toBeNull();
    expect(result.voiceNotes[0].conversationTitle).toBeNull();
    expect(result.voiceNotes[0].matchStatus).toBe("partial");
    expect(result.voiceNotes[0].classification).toBe("voice_message");

    // Second reference via `files` -> classified as audio_file, duplicate counted
    expect(result.voiceNotes[1].classification).toBe("audio_file");
    expect(result.duplicateNoteCount).toBe(1);

    expect(result.missingMediaUris).toEqual([
      "your_instagram_activity/messages/inbox/x/audio/missing.m4a",
    ]);
  });

  it("throws NO_VOICE_NOTES when conversations exist without any valid audio files", async () => {
    const textOnlyZip = zipSync({
      "your_instagram_activity/messages/inbox/text_only/message_1.json":
        strToU8(
          JSON.stringify({
            title: "Text Only",
            participants: [{ name: "Taylor" }],
            messages: [
              { sender_name: "Taylor", timestamp_ms: 1700000000000, content: "Hi!" },
            ],
          })
        ),
    });

    await expect(
      importInstagramArchive(textOnlyZip, {
        filename: "text-only.zip",
        probeBrowserDuration: false,
      })
    ).rejects.toMatchObject({
      code: "NO_VOICE_NOTES",
    });
  });

  it("preserves non-audio warning and skips corrupted audio cleanly when valid audio also exists", async () => {
    const zipBytes = zipSync({
      "your_instagram_activity/messages/inbox/sam/message_1.json": strToU8(
        JSON.stringify({
          title: "Sam",
          participants: [{ name: "Sam" }],
          messages: [
            {
              sender_name: "Sam",
              timestamp_ms: 1700000000000,
              audio_files: [
                { uri: "your_instagram_activity/messages/inbox/sam/audio/ok.wav" },
                { uri: "your_instagram_activity/messages/inbox/sam/audio/bad.mp3" },
              ],
            },
          ],
        })
      ),
      "your_instagram_activity/messages/inbox/sam/audio/ok.wav":
        makeValidWavBytes(0.25),
      "your_instagram_activity/messages/inbox/sam/audio/bad.mp3":
        strToU8("<html>not audio</html>"),
      "your_instagram_activity/messages/inbox/misc/audio/extra.ogg":
        makeOggBytes(),
    });

    const res = await importInstagramArchive(zipBytes, {
      filename: "mixed.zip",
      probeBrowserDuration: false,
    });

    expect(res.voiceNotes).toHaveLength(2);
    expect(res.summary.warnings.some((w) => w.includes("corrupted"))).toBe(true);
  });
});
