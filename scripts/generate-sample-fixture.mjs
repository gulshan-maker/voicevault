import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { strToU8, zipSync } from "fflate";

const rootDir = path.resolve(import.meta.dirname, "..");
const outDir = path.join(rootDir, "fixtures");
fs.mkdirSync(outDir, { recursive: true });

function makeWavBuffer(durationSec, freqHz) {
  const sampleRate = 16000;
  const numSamples = Math.floor(durationSec * sampleRate);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    // Speech-like syllable & phrase cadence envelope so decoded waveforms have natural peaks and pauses
    const phrase = Math.max(0.08, Math.abs(Math.sin(Math.PI * t * 1.45)));
    const syllable = 0.25 + 0.75 * Math.abs(Math.sin(Math.PI * t * 6.5));
    const sample =
      Math.sin(2 * Math.PI * freqHz * t) * 9500 * phrase * syllable;
    buf.writeInt16LE(Math.round(sample), 44 + i * 2);
  }
  return new Uint8Array(buf);
}

function encodeAudioWithFfmpeg(wavBytes, outExt) {
  const tmpIn = path.join(outDir, `_tmp_in.wav`);
  const tmpOut = path.join(outDir, `_tmp_out.${outExt}`);
  try {
    fs.writeFileSync(tmpIn, wavBytes);
    const codecArgs =
      outExt === "m4a"
        ? ["-c:a", "aac", "-b:a", "96k"]
        : ["-c:a", "libvorbis", "-q:a", "3"];
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", tmpIn, ...codecArgs, tmpOut]);
    return new Uint8Array(fs.readFileSync(tmpOut));
  } finally {
    if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn);
    if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
  }
}

const v1M4a = encodeAudioWithFfmpeg(makeWavBuffer(2.0, 440), "m4a");
const v2M4a = encodeAudioWithFfmpeg(makeWavBuffer(1.5, 523.25), "m4a");
const v3M4a = encodeAudioWithFfmpeg(makeWavBuffer(2.5, 659.25), "m4a");
const v4Wav = makeWavBuffer(1.2, 392);
const orphanOgg = encodeAudioWithFfmpeg(makeWavBuffer(1.0, 330), "ogg");

const sarahJson = {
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

const alexJson = {
  participants: [{ name: "Alex" }, { name: "User" }],
  messages: [
    {
      sender_name: "Alex",
      timestamp_ms: Date.UTC(2024, 7, 14, 20, 42, 0),
      audio_files: [
        {
          uri: "your_instagram_activity/messages/inbox/alex_202/audio/voice004.wav",
          creation_timestamp: 1723668120,
        },
      ],
    },
  ],
  title: "Alex",
  is_still_participant: true,
  thread_path: "inbox/alex_202",
};

const zipBytes = zipSync({
  "your_instagram_activity/messages/inbox/sarah_101/message_1.json": strToU8(
    JSON.stringify(sarahJson, null, 2)
  ),
  "your_instagram_activity/messages/inbox/sarah_101/audio/voice001.m4a": v1M4a,
  "your_instagram_activity/messages/inbox/sarah_101/audio/voice002.m4a": v2M4a,
  "your_instagram_activity/messages/inbox/sarah_101/audio/voice003.m4a": v3M4a,
  "your_instagram_activity/messages/inbox/alex_202/message_1.json": strToU8(
    JSON.stringify(alexJson, null, 2)
  ),
  "your_instagram_activity/messages/inbox/alex_202/audio/voice004.wav": v4Wav,
  "your_instagram_activity/messages/inbox/unmatched/audio/orphan_clip.ogg":
    orphanOgg,
});

const targetZip = path.join(outDir, "sample-instagram-export.zip");
fs.writeFileSync(targetZip, zipBytes);
console.log(`Generated synthetic development fixture: ${targetZip} (${zipBytes.byteLength} bytes)`);

// Also generate synthetic Snapchat My Data fixture ZIP
const snapJson = {
  "Chloe (Snap)": [
    {
      From: "chloe_s",
      "Media Type": "AUDIO",
      Created: "2024-06-15 19:22:10 UTC",
      "Media IDs": "b~snapvoice001",
    },
    {
      From: "User",
      "Media Type": "AUDIO",
      Created: "2024-06-16 09:05:00 UTC",
      "Media IDs": "b~snapvoice002",
    },
  ],
  "Received Saved Chat History": [
    {
      From: "Liam",
      To: "User",
      "Conversation Title": "Liam",
      "Media Type": "AUDIO",
      Created: "2024-09-02 21:14:00 UTC",
      "Media IDs": "b~snapvoice003",
    },
  ],
};

const snapZipBytes = zipSync({
  "json/chat_history.json": strToU8(JSON.stringify(snapJson, null, 2)),
  "chat_media/2024-06-15_b~snapvoice001.m4a": v1M4a,
  "chat_media/2024-06-16_b~snapvoice002.m4a": v2M4a,
  "chat_media/2024-09-02_b~snapvoice003.ogg": orphanOgg,
});

const snapTargetZip = path.join(outDir, "sample-snapchat-export.zip");
fs.writeFileSync(snapTargetZip, snapZipBytes);
console.log(`Generated synthetic development fixture: ${snapTargetZip} (${snapZipBytes.byteLength} bytes)`);
