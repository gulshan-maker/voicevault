import type { AudioFormat } from "@/types/archive";

function floatToInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    out[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
  }
  return out;
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/**
 * Encodes multi-channel float PCM samples directly into an MP3 byte buffer on-device
 * using @breezystack/lamejs (no server or FFmpeg required).
 */
export async function encodePcmToMp3(
  channels: Float32Array[],
  sampleRate: number,
  kbps = 128
): Promise<Uint8Array> {
  if (channels.length === 0 || channels[0].length === 0) {
    throw new Error("Audio buffer contains no samples to encode.");
  }

  const { Mp3Encoder } = await import("@breezystack/lamejs");
  const numChannels = channels.length >= 2 ? 2 : 1;
  const encoder = new Mp3Encoder(numChannels, sampleRate, kbps);

  const left = floatToInt16(channels[0]);
  const right = numChannels === 2 ? floatToInt16(channels[1]) : undefined;
  const blockSize = 1152;
  const mp3Chunks: Uint8Array[] = [];

  for (let i = 0; i < left.length; i += blockSize) {
    const leftSlice = left.subarray(i, i + blockSize);
    const rightSlice = right ? right.subarray(i, i + blockSize) : undefined;
    const encoded = rightSlice
      ? encoder.encodeBuffer(leftSlice, rightSlice)
      : encoder.encodeBuffer(leftSlice);
    if (encoded.length > 0) {
      mp3Chunks.push(new Uint8Array(encoded));
    }
  }

  const tail = encoder.flush();
  if (tail.length > 0) {
    mp3Chunks.push(new Uint8Array(tail));
  }

  return concatUint8Arrays(mp3Chunks);
}

/**
 * Encodes float PCM channels into a universal 16-bit PCM WAV byte buffer.
 */
export function encodePcmToWav(
  channels: Float32Array[],
  sampleRate: number
): Uint8Array {
  const numChannels = channels.length >= 2 ? 2 : 1;
  const numSamples = channels[0]?.length ?? 0;
  const bytesPerSample = 2;
  const dataSize = numSamples * numChannels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  const ch0 = channels[0];
  const ch1 = numChannels === 2 ? channels[1] : null;
  for (let i = 0; i < numSamples; i++) {
    const s0 = Math.max(-1, Math.min(1, ch0[i]));
    view.setInt16(offset, s0 < 0 ? Math.round(s0 * 32768) : Math.round(s0 * 32767), true);
    offset += 2;
    if (ch1) {
      const s1 = Math.max(-1, Math.min(1, ch1[i]));
      view.setInt16(offset, s1 < 0 ? Math.round(s1 * 32768) : Math.round(s1 * 32767), true);
      offset += 2;
    }
  }

  return new Uint8Array(buffer);
}

/**
 * Decodes Ogg/Opus audio bytes purely on-device via WebAssembly (used on Safari/iOS
 * where native <audio> cannot decode Ogg Opus or when converting Opus offline).
 */
export async function decodeOggOpusPcmOnDevice(
  bytes: Uint8Array
): Promise<{ channels: Float32Array[]; sampleRate: number }> {
  const { OggOpusDecoder } = await import("ogg-opus-decoder");
  const decoder = new OggOpusDecoder();
  try {
    await decoder.ready;
    const decoded = await decoder.decodeFile(bytes);
    if (!decoded.channelData || decoded.samplesDecoded === 0) {
      throw new Error("Could not decode Ogg/Opus audio stream.");
    }
    return {
      channels: decoded.channelData,
      sampleRate: decoded.sampleRate,
    };
  } finally {
    try {
      decoder.free();
    } catch {
      // Ignore cleanup errors
    }
  }
}

export async function decodeOggOpusToWavOnDevice(
  bytes: Uint8Array
): Promise<Uint8Array> {
  const pcm = await decodeOggOpusPcmOnDevice(bytes);
  return encodePcmToWav(pcm.channels, pcm.sampleRate);
}

async function decodeWithWebAudio(
  bytes: Uint8Array
): Promise<{ channels: Float32Array[]; sampleRate: number }> {
  if (typeof window === "undefined") {
    throw new Error("Web Audio API is unavailable outside the browser.");
  }
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) {
    throw new Error("Browser AudioContext is unavailable.");
  }

  const ctx = new Ctx();
  try {
    const audioBuffer = await ctx.decodeAudioData(bytes.slice().buffer);
    const channels: Float32Array[] = [];
    for (let c = 0; c < audioBuffer.numberOfChannels; c++) {
      channels.push(audioBuffer.getChannelData(c));
    }
    return { channels, sampleRate: audioBuffer.sampleRate };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Converts a recording to MP3 completely offline on the user's device.
 * Returns null if the browser lacks a built-in decoder for the source container
 * (such as AMR/CAF), allowing optional fallback to server FFmpeg conversion.
 */
export async function convertAudioToMp3OnDevice(
  bytes: Uint8Array,
  detectedFormat: AudioFormat
): Promise<Uint8Array | null> {
  if (detectedFormat === "mp3") {
    return bytes;
  }

  if (detectedFormat === "opus") {
    try {
      const pcm = await decodeOggOpusPcmOnDevice(bytes);
      return await encodePcmToMp3(pcm.channels, pcm.sampleRate);
    } catch {
      // Fall through to Web Audio attempt
    }
  }

  try {
    const pcm = await decodeWithWebAudio(bytes);
    return await encodePcmToMp3(pcm.channels, pcm.sampleRate);
  } catch {
    if (detectedFormat === "ogg") {
      try {
        const pcm = await decodeOggOpusPcmOnDevice(bytes);
        return await encodePcmToMp3(pcm.channels, pcm.sampleRate);
      } catch {
        return null;
      }
    }
    return null;
  }
}
