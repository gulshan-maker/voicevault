import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { safeExtractZip } from "@/lib/zip/safeZip";
import { VoiceVaultError } from "@/types/archive";
import {
  buildDuplicatePathZip,
  buildSampleInstagramVersionAZip,
  buildZipBombBytes,
  buildZipWithRawEntryName,
  makeValidWavBytes,
} from "./fixtures/buildFixtures";

describe("safeExtractZip", () => {
  it("extracts a valid Instagram export archive safely", async () => {
    const zipBytes = buildSampleInstagramVersionAZip();
    const result = await safeExtractZip(zipBytes, {
      filename: "instagram-export.zip",
    });

    expect(result.entries.length).toBeGreaterThanOrEqual(6);
    expect(
      result.entries.some((e) =>
        e.archivePath.endsWith("sarah_101/message_1.json")
      )
    ).toBe(true);
    expect(
      result.entries.some((e) => e.archivePath.endsWith("voice001.m4a"))
    ).toBe(true);
  });

  it("rejects non-ZIP file extensions cleanly", async () => {
    const zipBytes = buildSampleInstagramVersionAZip();
    await expect(
      safeExtractZip(zipBytes, { filename: "messages.tar.gz" })
    ).rejects.toMatchObject({
      code: "UNSUPPORTED_FILE_TYPE",
    });
  });

  it("handles corrupted or truncated ZIP archives without crashing", async () => {
    const garbage = strToU8("not a valid zip file at all 1234567890");
    await expect(
      safeExtractZip(garbage, { filename: "corrupt.zip" })
    ).rejects.toMatchObject({
      code: "CORRUPTED_ZIP",
    });

    const validZip = buildSampleInstagramVersionAZip();
    const truncated = validZip.subarray(0, Math.floor(validZip.length / 2));
    await expect(
      safeExtractZip(truncated, { filename: "truncated.zip" })
    ).rejects.toMatchObject({
      code: "CORRUPTED_ZIP",
    });
  });

  it("enforces archive size limit for huge archives", async () => {
    const zipBytes = buildSampleInstagramVersionAZip();
    await expect(
      safeExtractZip(zipBytes, {
        filename: "huge.zip",
        maxArchiveBytes: 500,
      })
    ).rejects.toMatchObject({
      code: "ARCHIVE_TOO_LARGE",
    });
  });

  it("blocks decompression bombs based on compression ratio and size", async () => {
    const bombZip = buildZipBombBytes(2 * 1024 * 1024);
    await expect(
      safeExtractZip(bombZip, {
        filename: "bomb.zip",
        maxCompressionRatio: 50,
        ratioCheckMinBytes: 128 * 1024,
      })
    ).rejects.toMatchObject({
      code: "DECOMPRESSION_BOMB",
    });
  });

  it("does not unpack nested ZIP archives and rejects excessive directory depth", async () => {
    const innerZip = zipSync({ "secret/message_1.json": strToU8("{}") });
    const outerWithNestedZip = zipSync({
      "inner.zip": innerZip,
      "messages/inbox/sarah/message_1.json": strToU8('{"messages":[]}'),
    });

    const res = await safeExtractZip(outerWithNestedZip, {
      filename: "nested.zip",
    });
    expect(res.nestedArchivePaths).toEqual(["inner.zip"]);
    expect(res.entries.some((e) => e.archivePath === "inner.zip")).toBe(false);
    expect(res.warnings.length).toBeGreaterThan(0);

    const deepPath = Array.from({ length: 25 }, (_, i) => `d${i}`).join("/") + "/message_1.json";
    const tooDeepZip = zipSync({ [deepPath]: strToU8("{}") });
    await expect(
      safeExtractZip(tooDeepZip, { filename: "deep.zip", maxDepth: 20 })
    ).rejects.toMatchObject({
      code: "MALICIOUS_ARCHIVE",
    });
  });

  it("blocks Zip Slip path traversal and absolute paths", async () => {
    const traversalZip = buildZipWithRawEntryName(
      "aaa/bb/evil_payload.json",
      "../../etc/evil_payl.json",
      strToU8("{}")
    );
    await expect(
      safeExtractZip(traversalZip, { filename: "zipslip.zip" })
    ).rejects.toBeInstanceOf(VoiceVaultError);
    await expect(
      safeExtractZip(traversalZip, { filename: "zipslip.zip" })
    ).rejects.toMatchObject({
      code: "MALICIOUS_ARCHIVE",
    });

    const absZip = buildZipWithRawEntryName(
      "a/etc/passwd.json",
      "/etc/passwd0.json",
      strToU8("{}")
    );
    await expect(
      safeExtractZip(absZip, { filename: "abs.zip" })
    ).rejects.toMatchObject({
      code: "MALICIOUS_ARCHIVE",
    });
  });

  it("preserves duplicate filenames safely without overwriting or crashing", async () => {
    const wavA = makeValidWavBytes(0.1);
    const wavB = makeValidWavBytes(0.2);
    const dupPath = "your_instagram_activity/messages/inbox/sarah/audio/clip.wav";
    const dupZip = buildDuplicatePathZip(dupPath, wavA, wavB);

    const result = await safeExtractZip(dupZip, { filename: "dups.zip" });
    const matching = result.entries.filter((e) => e.archivePath === dupPath);
    expect(matching).toHaveLength(2);
    expect(matching[0].duplicateIndex).toBe(0);
    expect(matching[1].duplicateIndex).toBe(1);
    expect(matching[0].bytes.byteLength).toBe(wavA.byteLength);
    expect(matching[1].bytes.byteLength).toBe(wavB.byteLength);
    expect(result.duplicatePaths).toEqual([dupPath]);
  });

  it("supports cancellation via AbortSignal", async () => {
    const zipBytes = buildSampleInstagramVersionAZip();
    const controller = new AbortController();
    controller.abort();

    await expect(
      safeExtractZip(zipBytes, {
        filename: "cancel.zip",
        signal: controller.signal,
      })
    ).rejects.toMatchObject({
      code: "CANCELLED",
    });
  });

  it("skips large non-message video MP4 folders while keeping message MP4 audio", async () => {
    const fakeMp4 = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 109, 112, 52, 50]);
    const zipBytes = zipSync({
      "your_instagram_activity/messages/inbox/alex/audio/note.mp4": fakeMp4,
      "media/reels/big_video.mp4": fakeMp4,
      "media/stories/story_clip.mp4": fakeMp4,
      "media/posts/post_clip.mp4": fakeMp4,
      "your_instagram_activity/messages/inbox/alex/message_1.json": strToU8("{}"),
    });

    const res = await safeExtractZip(zipBytes, { filename: "export.zip" });
    const paths = res.entries.map((e) => e.archivePath);
    expect(paths).toContain("your_instagram_activity/messages/inbox/alex/audio/note.mp4");
    expect(paths).not.toContain("media/reels/big_video.mp4");
    expect(paths).not.toContain("media/stories/story_clip.mp4");
    expect(paths).not.toContain("media/posts/post_clip.mp4");
  });
});
