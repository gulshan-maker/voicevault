import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import {
  DEFAULT_SEARCH_FILTERS,
  filterAndSortVoiceNotes,
} from "@/lib/search/searchEngine";
import {
  buildPortableVoiceVaultArchiveZip,
  buildSelectedNotesZip,
} from "@/lib/zip/exportZip";
import { buildVoiceNoteDownloadFilename } from "@/lib/audio/filename";
import type { ArchiveSummary, Conversation, VoiceNote } from "@/types/archive";
import { makeMp3Bytes, makeValidWavBytes } from "./fixtures/buildFixtures";

const sampleNotes: VoiceNote[] = [
  {
    id: "n1",
    archiveId: "a1",
    title: null,
    classification: "voice_message",
    matchStatus: "matched",
    conversationId: "c-sarah",
    conversationTitle: "Sarah",
    sender: "Sarah",
    timestamp: Date.UTC(2024, 7, 14, 20, 42, 0),
    importedAt: Date.UTC(2024, 8, 1),
    messageId: "m1",
    archivePath: "inbox/sarah/audio/voice001.wav",
    originalFilename: "voice001.wav",
    mimeType: "audio/wav",
    detectedFormat: "wav",
    extensionMismatch: false,
    sizeBytes: 4000,
    durationSeconds: 47,
    browserPlayable: true,
    possibleConversationHint: null,
    possibleDateHint: null,
    favorite: true,
    tags: ["trip"],
    notes: "Summer recap",
    transcript: {
      transcript: "Happy birthday! Hope you have an amazing celebration.",
      language: "en",
      confidence: 0.95,
      createdAt: Date.UTC(2024, 8, 2),
      provider: "openai-compatible",
    },
  },
  {
    id: "n2",
    archiveId: "a1",
    title: "Quick check-in",
    classification: "voice_message",
    matchStatus: "matched",
    conversationId: "c-alex",
    conversationTitle: "Alex",
    sender: "User",
    timestamp: Date.UTC(2024, 0, 12, 10, 0, 0),
    importedAt: Date.UTC(2024, 8, 1),
    messageId: "m2",
    archivePath: "inbox/alex/audio/voice002.mp3",
    originalFilename: "voice002.mp3",
    mimeType: "audio/mpeg",
    detectedFormat: "mp3",
    extensionMismatch: false,
    sizeBytes: 3000,
    durationSeconds: 12,
    browserPlayable: true,
    possibleConversationHint: null,
    possibleDateHint: null,
    favorite: false,
    tags: ["work"],
    notes: "",
    transcript: null,
  },
  {
    id: "n3",
    archiveId: "a1",
    title: null,
    classification: "audio_file",
    matchStatus: "unmatched",
    conversationId: null,
    conversationTitle: null,
    sender: null,
    timestamp: null,
    importedAt: Date.UTC(2024, 8, 1),
    messageId: null,
    archivePath: "other/orphan.wav",
    originalFilename: "orphan.wav",
    mimeType: "audio/wav",
    detectedFormat: "wav",
    extensionMismatch: false,
    sizeBytes: 1500,
    durationSeconds: 120,
    browserPlayable: true,
    possibleConversationHint: null,
    possibleDateHint: null,
    favorite: false,
    tags: [],
    notes: "",
    transcript: null,
  },
];

describe("Search, Filtering, Sorting & Export", () => {
  it("searches across sender, conversation, filename, date, tags, and transcript", () => {
    expect(
      filterAndSortVoiceNotes(sampleNotes, {
        ...DEFAULT_SEARCH_FILTERS,
        query: "Sarah",
      }).map((n) => n.id)
    ).toEqual(["n1"]);

    // Transcript search returns only recordings that actually have matching transcripts
    expect(
      filterAndSortVoiceNotes(sampleNotes, {
        ...DEFAULT_SEARCH_FILTERS,
        query: "birthday",
      }).map((n) => n.id)
    ).toEqual(["n1"]);

    // Does not fabricate transcript matches for untranscribed items
    expect(
      filterAndSortVoiceNotes(sampleNotes, {
        ...DEFAULT_SEARCH_FILTERS,
        query: "untranscribed_phrase_xyz",
      })
    ).toHaveLength(0);

    // Search by tag and filename and date
    expect(
      filterAndSortVoiceNotes(sampleNotes, {
        ...DEFAULT_SEARCH_FILTERS,
        query: "work",
      }).map((n) => n.id)
    ).toEqual(["n2"]);

    expect(
      filterAndSortVoiceNotes(sampleNotes, {
        ...DEFAULT_SEARCH_FILTERS,
        query: "2024-08",
      }).map((n) => n.id)
    ).toEqual(["n1"]);
  });

  it("filters by person, duration, favorites, transcript status, and sorts accurately", () => {
    expect(
      filterAndSortVoiceNotes(sampleNotes, {
        ...DEFAULT_SEARCH_FILTERS,
        person: "__unknown__",
      }).map((n) => n.id)
    ).toEqual(["n3"]);

    expect(
      filterAndSortVoiceNotes(sampleNotes, {
        ...DEFAULT_SEARCH_FILTERS,
        duration: "under_15s",
      }).map((n) => n.id)
    ).toEqual(["n2"]);

    expect(
      filterAndSortVoiceNotes(sampleNotes, {
        ...DEFAULT_SEARCH_FILTERS,
        favoriteOnly: true,
      }).map((n) => n.id)
    ).toEqual(["n1"]);

    expect(
      filterAndSortVoiceNotes(sampleNotes, {
        ...DEFAULT_SEARCH_FILTERS,
        transcriptFilter: "has_transcript",
      }).map((n) => n.id)
    ).toEqual(["n1"]);

    expect(
      filterAndSortVoiceNotes(sampleNotes, {
        ...DEFAULT_SEARCH_FILTERS,
        sort: "longest",
      }).map((n) => n.id)
    ).toEqual(["n3", "n1", "n2"]);

    expect(
      filterAndSortVoiceNotes(sampleNotes, {
        ...DEFAULT_SEARCH_FILTERS,
        sort: "oldest",
      }).map((n) => n.id)
    ).toEqual(["n2", "n1", "n3"]);

    const multiPlatform: VoiceNote[] = [
      { ...sampleNotes[0], platform: "instagram" },
      { ...sampleNotes[1], platform: "snapchat" },
    ];
    expect(
      filterAndSortVoiceNotes(multiPlatform, {
        ...DEFAULT_SEARCH_FILTERS,
        platform: "snapchat",
      }).map((n) => n.id)
    ).toEqual(["n2"]);
  });

  it("generates standardized sanitized download filenames", () => {
    expect(buildVoiceNoteDownloadFilename(sampleNotes[0], "mp3")).toBe(
      "VoiceVault_Sarah_2024-08-14_n1.mp3"
    );
    expect(buildVoiceNoteDownloadFilename(sampleNotes[2], "mp3")).toBe(
      "VoiceVault_Unknown_unknown-date_n3.mp3"
    );
  });

  it("exports selected notes ZIP and full portable VoiceVault archive ZIP with /voice-notes, /metadata.json, /transcripts", async () => {
    const wav = makeValidWavBytes(0.2);
    const mp3 = makeMp3Bytes();

    const lookup = (note: VoiceNote) => ({
      bytes: note.detectedFormat === "mp3" ? mp3 : wav,
    });

    const selectedZip = await buildSelectedNotesZip(
      [sampleNotes[0], sampleNotes[1]],
      lookup
    );
    const selectedUnzipped = unzipSync(selectedZip);
    expect(Object.keys(selectedUnzipped)).toContain("metadata.json");
    expect(
      Object.keys(selectedUnzipped).some((k) =>
        k.startsWith("voice-notes/VoiceVault_Sarah_2024-08-14_")
      )
    ).toBe(true);

    const summary: ArchiveSummary = {
      id: "a1",
      filename: "ig-export.zip",
      sizeBytes: 12345,
      importedAt: Date.UTC(2024, 8, 1),
      parserId: "instagram-json-v1",
      parserLabel: "Instagram JSON Export (Meta v1)",
      conversationCount: 2,
      messageCount: 2,
      voiceNoteCount: 3,
      unmatchedCount: 1,
      warnings: [],
    };
    const convs: Conversation[] = [
      { id: "c-sarah", title: "Sarah", participants: ["Sarah", "User"], messages: [] },
    ];

    const portableZip = await buildPortableVoiceVaultArchiveZip(
      summary,
      convs,
      sampleNotes,
      lookup
    );
    const unzipped = unzipSync(portableZip);
    const keys = Object.keys(unzipped);

    expect(keys).toContain("metadata.json");
    expect(keys).toContain("voice-notes/Sarah_2024-08-14_001.wav");
    expect(keys).toContain("transcripts/Sarah_2024-08-14_001.txt");

    const metadata = JSON.parse(strFromU8(unzipped["metadata.json"]));
    expect(metadata.schemaVersion).toBe("voicevault-export-1.0");
    expect(metadata.voiceNotes).toHaveLength(3);
    expect(strFromU8(unzipped["transcripts/Sarah_2024-08-14_001.txt"])).toContain(
      "Happy birthday!"
    );
  });
});
