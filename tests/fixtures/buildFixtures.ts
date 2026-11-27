import { strToU8, Zip, ZipDeflate, ZipPassThrough, zipSync } from "fflate";

/**
 * Generates a valid 16-bit PCM WAV buffer containing a gentle 440 Hz tone.
 */
export function makeValidWavBytes(durationSeconds = 0.25, sampleRate = 8000): Uint8Array {
  const numSamples = Math.max(1, Math.floor(durationSeconds * sampleRate));
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < numSamples; i++) {
    const sample = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 8000;
    view.setInt16(44 + i * 2, Math.round(sample), true);
  }

  return new Uint8Array(buffer);
}

/**
 * Generates synthetic M4A bytes with a valid ISO BMFF ftyp M4A box header.
 */
export function makeM4aHeaderBytes(extraBytes = 128): Uint8Array {
  const out = new Uint8Array(32 + extraBytes);
  const view = new DataView(out.buffer);
  view.setUint32(0, 24, false); // ftyp box size
  out.set(strToU8("ftypM4A "), 4);
  view.setUint32(12, 0, false);
  out.set(strToU8("M4A mp42isom"), 16);
  // Minimal mdat box
  view.setUint32(24, 8 + extraBytes, false);
  out.set(strToU8("mdat"), 28);
  return out;
}

/**
 * Generates synthetic MP3 bytes with an ID3v2 header followed by a valid MPEG1 Layer3 frame header.
 */
export function makeMp3Bytes(frames = 4): Uint8Array {
  // ID3v2.3 10-byte header with 0 payload + MPEG-1 Layer III 128kbps 44.1kHz frames (417 bytes each)
  const frameLen = 417;
  const out = new Uint8Array(10 + frames * frameLen);
  out.set([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00], 0);
  for (let f = 0; f < frames; f++) {
    const offset = 10 + f * frameLen;
    // 0xFF 0xFB 0x90 0x00 -> sync, MPEG1, Layer III, no CRC, 128kbps, 44100Hz
    out[offset] = 0xff;
    out[offset + 1] = 0xfb;
    out[offset + 2] = 0x90;
    out[offset + 3] = 0x00;
  }
  return out;
}

/**
 * Generates synthetic OGG container header bytes.
 */
export function makeOggBytes(): Uint8Array {
  const out = new Uint8Array(64);
  out.set(strToU8("OggS"), 0);
  out[4] = 0x00; // stream structure version
  out[5] = 0x02; // BOS flag
  out[26] = 0x01; // 1 segment
  out[27] = 0x1e;
  out.set(strToU8("\x01vorbis"), 28);
  return out;
}

/**
 * Encodes UTF-8 string into Instagram's classic Latin-1 escaped JSON representation
 * (so tests verify real Instagram mojibake decoding!).
 */
export function encodeInstagramLatin1Mojibake(utf8Text: string): string {
  const bytes = new TextEncoder().encode(utf8Text);
  let latin1 = "";
  for (const b of bytes) {
    latin1 += String.fromCharCode(b);
  }
  return latin1;
}

/**
 * Builds a realistic synthetic Meta/Instagram Version A JSON export ZIP.
 */
export function buildSampleInstagramVersionAZip(): Uint8Array {
  const sarahChat = {
    participants: [{ name: "Sarah" }, { name: "User" }],
    messages: [
      {
        sender_name: "Sarah",
        timestamp_ms: Date.UTC(2024, 0, 12, 18, 15, 0),
        audio_files: [
          {
            uri: "your_instagram_activity/messages/inbox/sarah_101/audio/voice001.m4a",
            creation_timestamp: 1705083300,
          },
        ],
      },
      {
        sender_name: "User",
        timestamp_ms: Date.UTC(2024, 1, 3, 14, 30, 0),
        audio_files: [
          {
            uri: "your_instagram_activity/messages/inbox/sarah_101/audio/voice002.m4a",
            creation_timestamp: 1706970600,
          },
        ],
      },
      {
        sender_name: "Sarah",
        timestamp_ms: Date.UTC(2024, 3, 17, 20, 42, 0),
        audio_files: [
          {
            uri: "your_instagram_activity/messages/inbox/sarah_101/audio/voice003.m4a",
            creation_timestamp: 1713386520,
          },
        ],
      },
    ],
    title: "Sarah",
    is_still_participant: true,
    thread_path: "inbox/sarah_101",
  };

  const alexChat = {
    participants: [
      { name: encodeInstagramLatin1Mojibake("Aléx 🎙️") },
      { name: "User" },
    ],
    messages: [
      {
        sender_name: encodeInstagramLatin1Mojibake("Aléx 🎙️"),
        timestamp_ms: Date.UTC(2024, 7, 14, 20, 42, 0),
        audio_files: [
          {
            uri: "your_instagram_activity/messages/inbox/alex_202/audio/voice004.wav",
            creation_timestamp: 1723668120,
          },
        ],
      },
    ],
    title: encodeInstagramLatin1Mojibake("Aléx 🎙️"),
    is_still_participant: true,
    thread_path: "inbox/alex_202",
  };

  return zipSync({
    "your_instagram_activity/messages/inbox/sarah_101/message_1.json":
      strToU8(JSON.stringify(sarahChat, null, 2)),
    "your_instagram_activity/messages/inbox/sarah_101/audio/voice001.m4a":
      makeM4aHeaderBytes(200),
    "your_instagram_activity/messages/inbox/sarah_101/audio/voice002.m4a":
      makeM4aHeaderBytes(240),
    "your_instagram_activity/messages/inbox/sarah_101/audio/voice003.m4a":
      makeM4aHeaderBytes(280),
    "your_instagram_activity/messages/inbox/alex_202/message_1.json":
      strToU8(JSON.stringify(alexChat, null, 2)),
    "your_instagram_activity/messages/inbox/alex_202/audio/voice004.wav":
      makeValidWavBytes(0.25),
    "your_instagram_activity/messages/inbox/unmatched/audio/orphan_note.ogg":
      makeOggBytes(),
  });
}

/**
 * Builds a ZIP containing duplicate entry paths using streaming Zip.
 */
export function buildDuplicatePathZip(path: string, dataA: Uint8Array, dataB: Uint8Array): Uint8Array {
  const chunks: Uint8Array[] = [];
  const z = new Zip((err, chunk) => {
    if (err) throw err;
    if (chunk) chunks.push(chunk);
  });

  const f1 = new ZipPassThrough(path);
  z.add(f1);
  f1.push(dataA, true);

  const f2 = new ZipPassThrough(path);
  z.add(f2);
  f2.push(dataB, true);

  z.end();
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Builds a ZIP whose entry path has been replaced with a malicious traversal path.
 */
export function buildZipWithRawEntryName(
  placeholderName: string,
  maliciousName: string,
  content: Uint8Array
): Uint8Array {
  if (placeholderName.length !== maliciousName.length) {
    throw new Error("placeholderName and maliciousName must have identical byte length");
  }
  const zipBytes = zipSync({ [placeholderName]: content });
  const target = strToU8(placeholderName);
  const replacement = strToU8(maliciousName);

  // Replace every occurrence in both local file header and central directory
  for (let i = 0; i <= zipBytes.length - target.length; i++) {
    let match = true;
    for (let j = 0; j < target.length; j++) {
      if (zipBytes[i + j] !== target[j]) {
        match = false;
        break;
      }
    }
    if (match) {
      zipBytes.set(replacement, i);
    }
  }
  return zipBytes;
}

/**
 * Builds a highly compressible payload to test decompression bomb protection.
 */
export function buildZipBombBytes(uncompressedBytes = 2 * 1024 * 1024): Uint8Array {
  const payload = new Uint8Array(uncompressedBytes); // all zeros -> compresses > 500:1
  const chunks: Uint8Array[] = [];
  const z = new Zip((err, data) => {
    if (err) throw err;
    if (data) chunks.push(data);
  });
  const entry = new ZipDeflate("your_instagram_activity/messages/inbox/bomb/message_1.json", {
    level: 9,
  });
  z.add(entry);
  entry.push(payload, true);
  z.end();
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}
