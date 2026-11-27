import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { TranscriptionProviderRegistry } from "@/lib/transcription/registry";
import { OpenAICompatibleTranscriptionProvider } from "@/lib/transcription/openaiProvider";
import type { TranscriptionProvider } from "@/lib/transcription/types";
import { makeValidWavBytes } from "./fixtures/buildFixtures";

describe("TranscriptionProvider abstraction & consent flow", () => {
  const originalEnv = { ...process.env };
  let server: http.Server | null = null;

  afterEach(async () => {
    process.env = { ...originalEnv };
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
  });

  it("blocks transcription unless explicit user consent is confirmed", async () => {
    const customProvider: TranscriptionProvider = {
      id: "test-provider",
      name: "Test Provider",
      isLocal: true,
      isConfigured: () => true,
      statusDetails: () => "Ready",
      async transcribe() {
        return {
          transcript: "Should not run",
          language: "en",
          confidence: 1,
          createdAt: Date.now(),
          provider: "test-provider",
        };
      },
    };

    const registry = new TranscriptionProviderRegistry([customProvider]);

    await expect(
      registry.transcribeWithProvider(
        "test-provider",
        makeValidWavBytes(),
        { filename: "voice.wav", mimeType: "audio/wav" },
        false
      )
    ).rejects.toThrow(/consent|confirmation/i);

    const ok = await registry.transcribeWithProvider(
      "test-provider",
      makeValidWavBytes(),
      { filename: "voice.wav", mimeType: "audio/wav" },
      true
    );
    expect(ok.transcript).toBe("Should not run");
    expect(ok.provider).toBe("test-provider");
  });

  it("communicates with an OpenAI-compatible transcription endpoint without leaking contact filenames", async () => {
    let observedFilenameInMultipart = "";
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => {
        const body = Buffer.concat(chunks).toString("latin1");
        const match = body.match(/filename="([^"]+)"/);
        observedFilenameInMultipart = match?.[1] ?? "";
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            text: "Meeting moved to Friday morning.",
            language: "en",
            segments: [{ avg_logprob: -0.1 }],
          })
        );
      });
    });

    await new Promise<void>((resolve) =>
      server!.listen(0, "127.0.0.1", () => resolve())
    );
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Failed to bind");

    process.env.VOICEVAULT_TRANSCRIPTION_BASE_URL = `http://127.0.0.1:${addr.port}/v1`;
    process.env.VOICEVAULT_TRANSCRIPTION_MODEL = "whisper-1";

    const provider = new OpenAICompatibleTranscriptionProvider();
    expect(provider.isConfigured()).toBe(true);
    expect(provider.isLocal).toBe(true);

    const registry = new TranscriptionProviderRegistry([provider]);
    const record = await registry.transcribeWithProvider(
      "openai-compatible",
      makeValidWavBytes(0.2),
      {
        filename: "Sarah_Private_Chat_Secret_Name.wav",
        mimeType: "audio/wav",
      },
      true
    );

    expect(record.transcript).toBe("Meeting moved to Friday morning.");
    expect(record.language).toBe("en");
    expect(record.confidence).toBeGreaterThan(0.8);
    expect(record.provider).toBe("openai-compatible");
    // Ensure user's original contact filename was anonymized before sending
    expect(observedFilenameInMultipart).toBe("recording.wav");
  });
});
