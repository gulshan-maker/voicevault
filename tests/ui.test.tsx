// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LandingView } from "@/components/LandingView";
import { VoiceNoteCard } from "@/components/VoiceNoteCard";
import { AudioPlayerBar } from "@/components/AudioPlayerBar";
import { MemoryHighlightsBar } from "@/components/MemoryHighlightsBar";
import { OnboardingGuideModal } from "@/components/OnboardingGuideModal";
import {
  formatMonthYearChapter,
  formatRelativeMemoryAge,
} from "@/lib/formatters";
import { audioPlayerEngine } from "@/lib/audio/playerStore";
import { extractWavPeaksSync } from "@/lib/audio/waveform";
import { importInstagramArchive } from "@/lib/pipeline/importArchive";
import { makeValidWavBytes } from "./fixtures/buildFixtures";
import type { VoiceNote } from "@/types/archive";

afterEach(() => {
  cleanup();
  audioPlayerEngine.stopAndClear(true);
  vi.restoreAllMocks();
});

describe("VoiceVault UI & fixture integration", () => {
  it("renders LandingView with required headline, CTAs, 3 steps, and privacy disclaimers", () => {
    render(
      <LandingView
        existingNoteCount={0}
        onImportClick={() => {}}
        onHowItWorksClick={() => {}}
        onOpenDashboard={() => {}}
      />
    );

    expect(
      screen.getByText(
        "Find the voice notes buried in your old Instagram and Snapchat chats."
      )
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Import your official Instagram or Snapchat data export and turn years of voice messages into a searchable personal archive."
      )
    ).toBeTruthy();
    expect(
      screen.getByText("Import Instagram or Snapchat Archive")
    ).toBeTruthy();
    expect(screen.getByText("How it works")).toBeTruthy();
    expect(
      screen.getByText(
        "Your Instagram or Snapchat password is never required."
      )
    ).toBeTruthy();
    expect(
      screen.getByText("Export your Instagram or Snapchat data")
    ).toBeTruthy();
    expect(screen.getByText("Upload the archive")).toBeTruthy();
    expect(screen.getByText("Find and save your voice notes")).toBeTruthy();
    expect(
      screen.getByText(/Data Safety & Privacy Guarantee/i)
    ).toBeTruthy();
    expect(screen.getByText("100% on-device storage")).toBeTruthy();
    expect(
      screen.getByText("Zero tracking, ads, or AI training")
    ).toBeTruthy();
    expect(
      screen.getByText(
        /Supports compatible Instagram and Snapchat data exports\./i
      )
    ).toBeTruthy();
    expect(
      screen.getByText(
        /not affiliated with, endorsed by, or sponsored by Instagram, Meta, Snapchat, or Snap Inc\./i
      )
    ).toBeTruthy();
  });

  it("switches platform instructions cleanly between Instagram and Snapchat in OnboardingGuideModal", () => {
    render(
      <OnboardingGuideModal
        open={true}
        onClose={() => {}}
        onStartImport={() => {}}
      />
    );

    expect(screen.getByText(/Accounts Center/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Snapchat" }));
    expect(screen.getByText(/accounts\.snapchat\.com/i)).toBeTruthy();
  });

  it("renders VoiceNoteCard cleanly with Unknown labels when metadata is absent and never executes XSS text", () => {
    const unknownNote: VoiceNote = {
      id: "vn-unknown",
      archiveId: "arch-1",
      title: null,
      classification: "audio_file",
      matchStatus: "unmatched",
      conversationId: null,
      conversationTitle: null,
      sender: null,
      timestamp: null,
      importedAt: Date.now(),
      messageId: null,
      archivePath: "other/<script>alert(1)</script>.wav",
      originalFilename: "<script>alert(1)</script>.wav",
      mimeType: "audio/wav",
      detectedFormat: "wav",
      extensionMismatch: false,
      sizeBytes: 2048,
      durationSeconds: 47,
      browserPlayable: true,
      possibleConversationHint: null,
      possibleDateHint: null,
      favorite: false,
      tags: [],
      notes: "",
      transcript: {
        transcript: "Hello from transcript",
        language: "en",
        confidence: 0.9,
        createdAt: Date.now(),
        provider: "openai-compatible",
      },
    };

    const onPlayPause = vi.fn();
    render(
      <VoiceNoteCard
        note={unknownNote}
        isPlaying={false}
        isCurrentTrack={false}
        selected={false}
        convertingMp3={false}
        transcribing={false}
        transcriptionEnabled={false}
        onToggleSelect={() => {}}
        onPlayPause={onPlayPause}
        onDownloadOriginal={() => {}}
        onDownloadMp3={() => {}}
        onToggleFavorite={() => {}}
        onRename={() => {}}
        onUpdateNotes={() => {}}
        onAddTag={() => {}}
        onRemoveTag={() => {}}
        onTranscribe={() => {}}
        onDeleteTranscript={() => {}}
        onDeleteNote={() => {}}
      />
    );

    expect(screen.getByText("Unknown sender")).toBeTruthy();
    expect(screen.getByText(/Chat: Unknown conversation/)).toBeTruthy();
    expect(screen.getByText("Audio file")).toBeTruthy();
    expect(screen.getByText("00:47")).toBeTruthy();

    fireEvent.click(screen.getByText("Play"));
    expect(onPlayPause).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("Show transcript"));
    expect(screen.getByText("Hello from transcript")).toBeTruthy();
  });

  it("handles rapid Play/Pause toggling cleanly without AbortError reverting state and supports speeds", async () => {
    const sampleTrack: VoiceNote = {
      id: "vn-1",
      archiveId: "arch-1",
      title: null,
      classification: "voice_message",
      matchStatus: "matched",
      conversationId: "c1",
      conversationTitle: "Sarah",
      sender: "Sarah",
      timestamp: Date.UTC(2024, 7, 14, 20, 42, 0),
      importedAt: Date.now(),
      messageId: "m1",
      archivePath: "inbox/sarah/audio/voice001.wav",
      originalFilename: "voice001.wav",
      mimeType: "audio/wav",
      detectedFormat: "wav",
      extensionMismatch: false,
      sizeBytes: 4000,
      durationSeconds: 12,
      browserPlayable: true,
      possibleConversationHint: null,
      possibleDateHint: null,
      favorite: false,
      tags: [],
      notes: "",
      transcript: null,
    };

    // Simulate an interrupted play() promise rejecting with AbortError during rapid toggling
    let rejectFirstPlay!: (reason?: unknown) => void;
    const playSpy = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectFirstPlay = reject;
          })
      )
      .mockImplementation(() => Promise.resolve());

    const pauseSpy = vi
      .spyOn(HTMLMediaElement.prototype, "pause")
      .mockImplementation(() => {});

    const onPlayStateChange = vi.fn();
    const onPlaybackError = vi.fn();

    const { rerender } = render(
      <AudioPlayerBar
        track={sampleTrack}
        audioUrl="blob:http://localhost/track-1"
        isPlaying={true}
        onPlayStateChange={onPlayStateChange}
        onPrevious={() => {}}
        onNext={() => {}}
        hasPrevious={false}
        hasNext={false}
        onPlaybackError={onPlaybackError}
      />
    );

    expect(playSpy).toHaveBeenCalledTimes(1);

    // Immediately pause while first play() promise is still pending
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(pauseSpy).toHaveBeenCalled();
    expect(onPlayStateChange).toHaveBeenCalledWith(false);

    rerender(
      <AudioPlayerBar
        track={sampleTrack}
        audioUrl="blob:http://localhost/track-1"
        isPlaying={false}
        onPlayStateChange={onPlayStateChange}
        onPrevious={() => {}}
        onNext={() => {}}
        hasPrevious={false}
        hasNext={false}
        onPlaybackError={onPlaybackError}
      />
    );

    // Reject the interrupted first play promise with AbortError
    const abortErr = new DOMException(
      "The play() request was interrupted by a call to pause().",
      "AbortError"
    );
    rejectFirstPlay(abortErr);
    await Promise.resolve();

    // Immediately resume play
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(onPlayStateChange).toHaveBeenLastCalledWith(true);

    // Verify playback speeds render and switch cleanly
    fireEvent.click(screen.getByRole("button", { name: "1.5x" }));
    expect(
      screen.getByRole("button", { name: "1.5x" }).getAttribute("aria-pressed")
    ).toBe("true");

    // Clearing audioUrl must not trigger spurious onPlaybackError
    rerender(
      <AudioPlayerBar
        track={sampleTrack}
        audioUrl={null}
        isPlaying={false}
        onPlayStateChange={onPlayStateChange}
        onPrevious={() => {}}
        onNext={() => {}}
        hasPrevious={false}
        hasNext={false}
        onPlaybackError={onPlaybackError}
      />
    );
    expect(onPlaybackError).not.toHaveBeenCalled();
  });

  it("extracts real PCM waveform peaks from WAV and handles zero-lag audioPlayerEngine switching without AbortError glitch", async () => {
    const wavBytes = makeValidWavBytes(0.5);
    const peaks = extractWavPeaksSync(wavBytes, 48);
    expect(peaks).not.toBeNull();
    expect(peaks).toHaveLength(48);
    expect(peaks!.every((p) => p >= 0.14 && p <= 1)).toBe(true);

    if (typeof URL.createObjectURL !== "function") {
      Object.defineProperty(URL, "createObjectURL", {
        configurable: true,
        writable: true,
        value: vi.fn(() => "blob:http://localhost/mock-1"),
      });
    } else {
      vi.spyOn(URL, "createObjectURL").mockImplementation(
        () => `blob:http://localhost/${Math.random()}`
      );
    }
    if (typeof URL.revokeObjectURL !== "function") {
      Object.defineProperty(URL, "revokeObjectURL", {
        configurable: true,
        writable: true,
        value: vi.fn(),
      });
    } else {
      vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    }

    let rejectPendingPlay!: (err: unknown) => void;
    vi.spyOn(HTMLMediaElement.prototype, "play")
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectPendingPlay = reject;
          })
      )
      .mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});

    const noteA: VoiceNote = {
      id: "eng-a",
      archiveId: "arch-1",
      title: null,
      classification: "voice_message",
      matchStatus: "matched",
      conversationId: "c1",
      conversationTitle: "Sarah",
      sender: "Sarah",
      timestamp: Date.UTC(2024, 7, 14),
      importedAt: Date.now(),
      messageId: "m1",
      archivePath: "inbox/sarah/a.wav",
      originalFilename: "a.wav",
      mimeType: "audio/wav",
      detectedFormat: "wav",
      extensionMismatch: false,
      sizeBytes: wavBytes.byteLength,
      durationSeconds: 1,
      browserPlayable: true,
      possibleConversationHint: null,
      possibleDateHint: null,
      favorite: false,
      tags: [],
      notes: "",
      transcript: null,
    };
    const noteB: VoiceNote = { ...noteA, id: "eng-b", originalFilename: "b.wav" };

    audioPlayerEngine.setQueue([noteA, noteB]);
    audioPlayerEngine.seedCache(noteA.id, wavBytes, "audio/wav");
    audioPlayerEngine.seedCache(noteB.id, wavBytes, "audio/wav");

    await audioPlayerEngine.playOrToggle(noteA);
    expect(audioPlayerEngine.getSnapshot().currentTrackId).toBe("eng-a");
    expect(audioPlayerEngine.getSnapshot().isPlaying).toBe(true);

    // Switch immediately to B while A's play promise was pending
    await audioPlayerEngine.playOrToggle(noteB);
    expect(audioPlayerEngine.getSnapshot().currentTrackId).toBe("eng-b");
    expect(audioPlayerEngine.getSnapshot().isPlaying).toBe(true);

    // Stale AbortError from A must NOT flip B back to paused
    rejectPendingPlay(new DOMException("Aborted", "AbortError"));
    await Promise.resolve();
    expect(audioPlayerEngine.getSnapshot().isPlaying).toBe(true);

    // Synchronous toggle pause -> play on B
    await audioPlayerEngine.playOrToggle(noteB);
    expect(audioPlayerEngine.getSnapshot().isPlaying).toBe(false);
    await audioPlayerEngine.playOrToggle(noteB);
    expect(audioPlayerEngine.getSnapshot().isPlaying).toBe(true);
  });

  it("formats relative memory age and chronological chapters truthfully and renders MemoryHighlightsBar", () => {
    const base = Date.UTC(2026, 10, 26);
    expect(formatRelativeMemoryAge(Date.UTC(2024, 10, 20), base)).toBe(
      "2 years ago"
    );
    expect(formatRelativeMemoryAge(null, base)).toBeNull();
    expect(formatMonthYearChapter(null)).toBe("Unknown Date");

    const notes: VoiceNote[] = [
      {
        id: "m1",
        archiveId: "a1",
        title: null,
        classification: "voice_message",
        matchStatus: "matched",
        conversationId: "c1",
        conversationTitle: "Sarah",
        sender: "Sarah",
        timestamp: Date.UTC(2023, 0, 12),
        importedAt: base,
        messageId: "1",
        archivePath: "a.m4a",
        originalFilename: "a.m4a",
        mimeType: "audio/mp4",
        detectedFormat: "m4a",
        extensionMismatch: false,
        sizeBytes: 1024,
        durationSeconds: 18,
        browserPlayable: true,
        possibleConversationHint: null,
        possibleDateHint: null,
        favorite: false,
        tags: [],
        notes: "",
        transcript: null,
      },
      {
        id: "m2",
        archiveId: "a1",
        title: null,
        classification: "voice_message",
        matchStatus: "matched",
        conversationId: "c1",
        conversationTitle: "Sarah",
        sender: "User",
        timestamp: Date.UTC(2024, 5, 1),
        importedAt: base,
        messageId: "2",
        archivePath: "b.m4a",
        originalFilename: "b.m4a",
        mimeType: "audio/mp4",
        detectedFormat: "m4a",
        extensionMismatch: false,
        sizeBytes: 2048,
        durationSeconds: 45,
        browserPlayable: true,
        possibleConversationHint: null,
        possibleDateHint: null,
        favorite: true,
        tags: [],
        notes: "",
        transcript: null,
      },
    ];

    const onPlayChronological = vi.fn();
    render(
      <MemoryHighlightsBar
        notes={notes}
        conversationCount={1}
        onPlayNote={() => {}}
        onPlayChronological={onPlayChronological}
      />
    );

    expect(screen.getByText("Earliest Voice Note")).toBeTruthy();
    expect(screen.getByText("Saved Favorite")).toBeTruthy();
    expect(screen.getByText(/That voice note isn't lost anymore\./i)).toBeTruthy();

    fireEvent.click(screen.getByText("Listen From Oldest"));
    expect(onPlayChronological).toHaveBeenCalledWith(notes[0]);
  });

  it("parses the generated synthetic Instagram and Snapchat development fixture ZIPs on disk end-to-end", async () => {
    const igPath = path.resolve(
      process.cwd(),
      "fixtures",
      "sample-instagram-export.zip"
    );
    const igBytes = new Uint8Array(fs.readFileSync(igPath));
    const igResult = await importInstagramArchive(igBytes, {
      filename: "sample-instagram-export.zip",
      probeBrowserDuration: false,
    });

    expect(igResult.summary.platform).toBe("instagram");
    expect(igResult.summary.conversationCount).toBe(2);
    expect(igResult.voiceNotes).toHaveLength(5);
    expect(
      igResult.voiceNotes.filter((n) => n.conversationTitle === "Sarah")
    ).toHaveLength(3);
    expect(
      igResult.voiceNotes.filter((n) => n.matchStatus === "unmatched")
    ).toHaveLength(1);

    const snapPath = path.resolve(
      process.cwd(),
      "fixtures",
      "sample-snapchat-export.zip"
    );
    const snapBytes = new Uint8Array(fs.readFileSync(snapPath));
    const snapResult = await importInstagramArchive(snapBytes, {
      filename: "sample-snapchat-export.zip",
      probeBrowserDuration: false,
    });

    expect(snapResult.summary.platform).toBe("snapchat");
    expect(snapResult.summary.conversationCount).toBe(2);
    expect(snapResult.voiceNotes).toHaveLength(3);
    expect(
      snapResult.voiceNotes.every((n) => n.platform === "snapchat")
    ).toBe(true);
  });
});
