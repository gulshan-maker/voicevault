import { describe, expect, it } from "vitest";
import { strToU8 } from "fflate";
import { detectAudioSignature } from "@/lib/audio/signatures";
import { analyzeAudioFile } from "@/lib/audio/metadata";
import {
  makeM4aHeaderBytes,
  makeMp3Bytes,
  makeOggBytes,
  makeValidWavBytes,
} from "./fixtures/buildFixtures";

describe("Audio detection & magic-byte validation", () => {
  it("detects valid M4A, MP3, WAV, and OGG signatures and extracts WAV duration", async () => {
    const m4a = await analyzeAudioFile(makeM4aHeaderBytes(), "voice001.m4a", {
      probeBrowserDuration: false,
    });
    expect(m4a.valid).toBe(true);
    expect(m4a.format).toBe("m4a");
    expect(m4a.mimeType).toBe("audio/mp4");
    expect(m4a.extensionMismatch).toBe(false);

    const mp3 = await analyzeAudioFile(makeMp3Bytes(), "voice002.mp3", {
      probeBrowserDuration: false,
    });
    expect(mp3.valid).toBe(true);
    expect(mp3.format).toBe("mp3");
    expect(mp3.mimeType).toBe("audio/mpeg");

    const wav = await analyzeAudioFile(makeValidWavBytes(0.5), "voice003.wav", {
      probeBrowserDuration: false,
    });
    expect(wav.valid).toBe(true);
    expect(wav.format).toBe("wav");
    expect(wav.durationSeconds).toBeCloseTo(0.5, 1);

    const ogg = await analyzeAudioFile(makeOggBytes(), "voice004.ogg", {
      probeBrowserDuration: false,
    });
    expect(ogg.valid).toBe(true);
    expect(ogg.format).toBe("ogg");
    expect(ogg.mimeType).toBe("audio/ogg");
  });

  it("detects incorrect extension when real audio signature disagrees", () => {
    const oggDisguisedAsM4a = detectAudioSignature(makeOggBytes(), "fake.m4a");
    expect(oggDisguisedAsM4a.valid).toBe(true);
    expect(oggDisguisedAsM4a.format).toBe("ogg");
    expect(oggDisguisedAsM4a.extensionMismatch).toBe(true);
  });

  it("rejects non-audio files masquerading with audio extensions", () => {
    const htmlAsMp3 = detectAudioSignature(
      strToU8("<!DOCTYPE html><html><script>alert(1)</script></html>"),
      "malicious.mp3"
    );
    expect(htmlAsMp3.valid).toBe(false);
    expect(htmlAsMp3.extensionMismatch).toBe(true);

    const exeAsM4a = detectAudioSignature(
      new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0, 0, 4, 0, 0, 0, 0, 0]),
      "payload.m4a"
    );
    expect(exeAsM4a.valid).toBe(false);
  });

  it("rejects corrupted or truncated audio files safely", () => {
    const tiny = detectAudioSignature(new Uint8Array([1, 2, 3]), "short.wav");
    expect(tiny.valid).toBe(false);

    const corruptWav = detectAudioSignature(
      strToU8("RIFF\x00\x00\x00\x00WAVEnotfmtdata12345"),
      "corrupt.wav"
    );
    expect(corruptWav.valid).toBe(false);
  });

  it("computes matching fingerprints for duplicate audio payloads", async () => {
    const bytes = makeValidWavBytes(0.25);
    const a = await analyzeAudioFile(bytes, "a.wav", {
      probeBrowserDuration: false,
    });
    const b = await analyzeAudioFile(new Uint8Array(bytes), "b.wav", {
      probeBrowserDuration: false,
    });
    expect(a.contentHash).toBe(b.contentHash);
  });
});
