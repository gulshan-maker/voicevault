import fs from "node:fs/promises";
import { afterEach, describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import {
  sanitizeFilenameSegment,
  validateArchiveEntryPath,
} from "@/lib/security/sanitize";
import { buildVoiceNoteDownloadFilename } from "@/lib/audio/filename";
import { defaultInstagramParserRegistry } from "@/lib/parsers/registry";
import { safeExtractZip } from "@/lib/zip/safeZip";
import { resetRateLimitsForTests } from "@/lib/security/rateLimit";
import { getTempRootDir } from "@/lib/security/tempRetention";
import { POST as convertPost } from "@/app/api/audio/convert/route";
import { POST as transcribePost } from "@/app/api/transcribe/route";
import { makeValidWavBytes } from "./fixtures/buildFixtures";

describe("Security hardening & threat tests", () => {
  afterEach(() => {
    resetRateLimitsForTests();
  });

  it("blocks path traversal, drive letters, UNC paths, and null bytes", () => {
    expect(validateArchiveEntryPath("../../etc/passwd")).toBeNull();
    expect(validateArchiveEntryPath("messages/../../../etc/passwd")).toBeNull();
    expect(validateArchiveEntryPath("/etc/passwd")).toBeNull();
    expect(validateArchiveEntryPath("C:\\Windows\\System32\\cmd.exe")).toBeNull();
    expect(validateArchiveEntryPath("\\\\server\\share\\file.json")).toBeNull();
    expect(validateArchiveEntryPath("messages/file\0.json")).toBeNull();

    expect(
      validateArchiveEntryPath("your_instagram_activity/messages/inbox/sarah/message_1.json")
    ).not.toBeNull();
  });

  it("neutralizes XSS payloads in filenames and metadata and prevents path injection in downloads", async () => {
    const xssSender = '<script>alert("xss")</script>/../../etc/passwd';
    const sanitizedSegment = sanitizeFilenameSegment(xssSender);
    expect(sanitizedSegment).not.toContain("<");
    expect(sanitizedSegment).not.toContain(">");
    expect(sanitizedSegment).not.toContain("/");
    expect(sanitizedSegment).not.toContain("\\");
    expect(sanitizedSegment).not.toContain("..");

    expect(sanitizeFilenameSegment("CON")).toBe("_CON");
    expect(sanitizeFilenameSegment("nul.mp3")).toBe("_nul.mp3");

    const downloadName = buildVoiceNoteDownloadFilename(
      {
        id: "../../evil",
        sender: xssSender,
        timestamp: Date.UTC(2024, 7, 14),
        detectedFormat: "m4a",
        originalFilename: "<img onerror=alert(1)>.m4a",
      },
      "mp3"
    );
    expect(downloadName).not.toContain("/");
    expect(downloadName).not.toContain("\\");
    expect(downloadName).not.toContain("..");
    expect(downloadName.endsWith(".mp3")).toBe(true);

    // Malicious metadata inside archive JSON does not inject executable script elements
    const xssZip = zipSync({
      "your_instagram_activity/messages/inbox/xss/message_1.json": strToU8(
        JSON.stringify({
          title: "<script>alert(1)</script>",
          participants: [{ name: "<img src=x onerror=alert(1)>" }],
          messages: [
            {
              sender_name: "Sarah\u202Eevil",
              timestamp_ms: 1700000000000,
              audio_files: [{ uri: "audio/test.wav" }],
            },
          ],
        })
      ),
      "your_instagram_activity/messages/inbox/xss/audio/test.wav":
        makeValidWavBytes(0.1),
    });

    const extracted = await safeExtractZip(xssZip);
    const parsed = defaultInstagramParserRegistry.parse(extracted.entries);
    expect(parsed.conversations[0].messages[0].sender).not.toContain("\u202E");
  });

  it("rejects unauthorized cross-origin or headerless API requests and enforces rate limits", async () => {
    const wavBytes = makeValidWavBytes(0.1);
    const makeReq = (headers: Record<string, string>) => {
      const fd = new FormData();
      fd.append(
        "file",
        new File([Buffer.from(wavBytes)], "test.wav", { type: "audio/wav" })
      );
      fd.append("target", "mp3");
      return new Request("http://localhost:3000/api/audio/convert", {
        method: "POST",
        headers,
        body: fd,
      });
    };

    // Missing CSRF custom header
    const noHeaderRes = await convertPost(
      makeReq({ host: "localhost:3000" })
    );
    expect(noHeaderRes.status).toBe(403);

    // Cross-origin Origin header
    const crossOriginRes = await convertPost(
      makeReq({
        host: "localhost:3000",
        origin: "https://evil.example",
        "x-voicevault-request": "1",
      })
    );
    expect(crossOriginRes.status).toBe(403);

    // Transcription without explicit consent
    const fdNoConsent = new FormData();
    fdNoConsent.append(
      "file",
      new File([Buffer.from(wavBytes)], "test.wav", { type: "audio/wav" })
    );
    fdNoConsent.append("consentConfirmed", "false");
    const noConsentRes = await transcribePost(
      new Request("http://localhost:3000/api/transcribe", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "x-voicevault-request": "1",
        },
        body: fdNoConsent,
      })
    );
    expect(noConsentRes.status).toBe(403);

    // Rate limit enforcement
    process.env.VOICEVAULT_RATE_LIMIT_MAX_REQUESTS = "2";
    resetRateLimitsForTests();
    const fakeNonAudio = new FormData();
    fakeNonAudio.append(
      "file",
      new File([Buffer.from("<html>bad</html>")], "fake.mp3", {
        type: "audio/mpeg",
      })
    );

    for (let i = 0; i < 2; i++) {
      const r = await convertPost(
        new Request("http://localhost:3000/api/audio/convert", {
          method: "POST",
          headers: {
            host: "localhost:3000",
            "x-voicevault-request": "1",
            "x-forwarded-for": "10.0.0.99",
          },
          body: fakeNonAudio,
        })
      );
      expect(r.status).toBe(415);
    }

    const limitedRes = await convertPost(
      new Request("http://localhost:3000/api/audio/convert", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          "x-voicevault-request": "1",
          "x-forwarded-for": "10.0.0.99",
        },
        body: fakeNonAudio,
      })
    );
    expect(limitedRes.status).toBe(429);
    delete process.env.VOICEVAULT_RATE_LIMIT_MAX_REQUESTS;
  });

  it("converts valid WAV to MP3 via FFmpeg and automatically deletes all temporary server files", async () => {
    const wavBytes = makeValidWavBytes(0.2);
    const fd = new FormData();
    fd.append(
      "file",
      new File([Buffer.from(wavBytes)], "voice001.wav", { type: "audio/wav" })
    );
    fd.append("target", "mp3");
    fd.append("downloadName", "VoiceVault_Sarah_2024-08-14_v1");

    const response = await convertPost(
      new Request("http://localhost:3000/api/audio/convert", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "x-voicevault-request": "1",
        },
        body: fd,
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/mpeg");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-disposition")).toContain(
      "VoiceVault_Sarah_2024-08-14_v1.mp3"
    );

    const outBuf = new Uint8Array(await response.arrayBuffer());
    expect(outBuf.byteLength).toBeGreaterThan(100);
    // Verify valid MP3 output (ID3 or MPEG frame sync)
    const isId3 = outBuf[0] === 0x49 && outBuf[1] === 0x44 && outBuf[2] === 0x33;
    const isSync = outBuf[0] === 0xff && (outBuf[1] & 0xe0) === 0xe0;
    expect(isId3 || isSync).toBe(true);

    // Verify immediate deletion of temporary server directory
    const root = getTempRootDir();
    const leftovers = await fs.readdir(root).catch(() => []);
    expect(leftovers).toEqual([]);
  }, 15_000);
});
