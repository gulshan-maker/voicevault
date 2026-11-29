import { decodeOggOpusPcmOnDevice } from "./clientTranscode";

const DEFAULT_BAR_COUNT = 48;

const peaksCache = new Map<string, number[]>();
const pendingDecodes = new Map<string, Promise<number[] | null>>();
const listeners = new Map<string, Set<() => void>>();

let sharedDecodeCtx: AudioContext | null = null;
const decodeQueue: Array<() => Promise<void>> = [];
let queueRunning = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedDecodeCtx) {
    try {
      sharedDecodeCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return sharedDecodeCtx;
}

function normalizePeaks(raw: number[]): number[] {
  let max = 0;
  let min = Infinity;
  for (const v of raw) {
    if (v > max) max = v;
    if (v < min) min = v;
  }
  if (max <= 0) {
    return raw.map(() => 0.16);
  }
  const floor = max - min > max * 0.15 ? min * 0.8 : 0;
  const span = Math.max(1e-6, max - floor);
  return raw.map((v) => {
    const ratio = Math.max(0, (v - floor) / span);
    const scaled = Math.pow(ratio, 1.15);
    return Math.max(0.14, Math.min(1, Math.round(scaled * 100) / 100));
  });
}

function computePeaksFromFloatChannel(
  samples: Float32Array,
  barCount = DEFAULT_BAR_COUNT
): number[] {
  if (samples.length === 0) {
    return Array.from({ length: barCount }, () => 0.16);
  }
  const blockSize = Math.max(1, Math.floor(samples.length / barCount));
  const raw: number[] = [];

  for (let b = 0; b < barCount; b++) {
    const start = b * blockSize;
    const end =
      b === barCount - 1
        ? samples.length
        : Math.min(samples.length, start + blockSize);
    // Stride large blocks for fast O(1) UI responsiveness
    const stride = Math.max(1, Math.floor((end - start) / 64));
    let sumSq = 0;
    let count = 0;
    for (let i = start; i < end; i += stride) {
      const s = samples[i];
      sumSq += s * s;
      count++;
    }
    raw.push(count > 0 ? Math.sqrt(sumSq / count) : 0);
  }

  return normalizePeaks(raw);
}

/**
 * Synchronously extracts real amplitude bars from uncompressed 16-bit PCM WAV bytes.
 */
export function extractWavPeaksSync(
  bytes: Uint8Array,
  barCount = DEFAULT_BAR_COUNT
): number[] | null {
  if (bytes.byteLength < 44) return null;
  const header = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (header !== "RIFF" || wave !== "WAVE") return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let bitsPerSample = 16;
  let audioFormat = 1;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= bytes.byteLength) {
    const id = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const size = view.getUint32(offset + 4, true);
    const payload = offset + 8;

    if (id === "fmt " && payload + 16 <= bytes.byteLength) {
      audioFormat = view.getUint16(payload, true);
      bitsPerSample = view.getUint16(payload + 14, true);
    } else if (id === "data") {
      dataOffset = payload;
      dataSize = Math.min(size, bytes.byteLength - payload);
      break;
    }
    offset = payload + size + (size % 2);
  }

  if (audioFormat !== 1 || bitsPerSample !== 16 || dataOffset < 0 || dataSize < 4) {
    return null;
  }

  const totalSamples = Math.floor(dataSize / 2);
  const blockSize = Math.max(1, Math.floor(totalSamples / barCount));
  const raw: number[] = [];

  for (let b = 0; b < barCount; b++) {
    const start = b * blockSize;
    const end =
      b === barCount - 1
        ? totalSamples
        : Math.min(totalSamples, start + blockSize);
    const stride = Math.max(1, Math.floor((end - start) / 48));
    let sumSq = 0;
    let count = 0;
    for (let i = start; i < end; i += stride) {
      const sample = view.getInt16(dataOffset + i * 2, true) / 32768;
      sumSq += sample * sample;
      count++;
    }
    raw.push(count > 0 ? Math.sqrt(sumSq / count) : 0);
  }

  return normalizePeaks(raw);
}

function notifyWaveformListeners(noteId: string) {
  const set = listeners.get(noteId);
  if (!set) return;
  for (const cb of set) cb();
}

export function getCachedWaveformPeaks(noteId: string): number[] | null {
  return peaksCache.get(noteId) ?? null;
}

export function subscribeWaveform(noteId: string, cb: () => void): () => void {
  let set = listeners.get(noteId);
  if (!set) {
    set = new Set();
    listeners.set(noteId, set);
  }
  set.add(cb);
  return () => {
    set?.delete(cb);
    if (set && set.size === 0) listeners.delete(noteId);
  };
}

async function pumpDecodeQueue() {
  if (queueRunning) return;
  queueRunning = true;
  try {
    while (decodeQueue.length > 0) {
      const job = decodeQueue.shift();
      if (job) {
        await job();
      }
      // Yield between decodes so playback and UI interactions stay 60fps
      await new Promise((r) => setTimeout(r, 12));
    }
  } finally {
    queueRunning = false;
  }
}

/**
 * Decodes real PCM waveform amplitude bars for a voice note in the background
 * without interfering with active hardware audio playback.
 */
export function ensureWaveformPeaks(
  noteId: string,
  bytes: Uint8Array,
  barCount = DEFAULT_BAR_COUNT
): Promise<number[] | null> {
  const existing = peaksCache.get(noteId);
  if (existing) return Promise.resolve(existing);

  const pending = pendingDecodes.get(noteId);
  if (pending) return pending;

  const wavPeaks = extractWavPeaksSync(bytes, barCount);
  if (wavPeaks) {
    peaksCache.set(noteId, wavPeaks);
    notifyWaveformListeners(noteId);
    return Promise.resolve(wavPeaks);
  }

  const ctx = getAudioContext();
  if (!ctx || bytes.byteLength > 20 * 1024 * 1024) {
    return Promise.resolve(null);
  }

  const promise = new Promise<number[] | null>((resolve) => {
    decodeQueue.push(async () => {
      try {
        const bufferCopy = bytes.slice().buffer;
        const audioBuffer = await ctx.decodeAudioData(bufferCopy);
        const channel = audioBuffer.getChannelData(0);
        const peaks = computePeaksFromFloatChannel(channel, barCount);
        peaksCache.set(noteId, peaks);
        notifyWaveformListeners(noteId);
        resolve(peaks);
      } catch {
        // Safari/iOS fallback for Ogg Opus files
        const isOgg =
          bytes.byteLength > 4 &&
          bytes[0] === 0x4f &&
          bytes[1] === 0x67 &&
          bytes[2] === 0x67 &&
          bytes[3] === 0x53;
        if (isOgg) {
          try {
            const opusPcm = await decodeOggOpusPcmOnDevice(bytes);
            if (opusPcm.channels[0]) {
              const peaks = computePeaksFromFloatChannel(
                opusPcm.channels[0],
                barCount
              );
              peaksCache.set(noteId, peaks);
              notifyWaveformListeners(noteId);
              resolve(peaks);
              return;
            }
          } catch {
            // Not Opus or decode failed
          }
        }
        resolve(null);
      } finally {
        pendingDecodes.delete(noteId);
      }
    });
    void pumpDecodeQueue();
  });

  pendingDecodes.set(noteId, promise);
  return promise;
}

export function clearWaveformCache(): void {
  peaksCache.clear();
  pendingDecodes.clear();
  decodeQueue.length = 0;
}
