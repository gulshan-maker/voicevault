import {
  detectAudioSignature,
  parseWavDurationSeconds,
  type AudioSignatureResult,
} from "./signatures";

export interface AnalyzedAudioFile extends AudioSignatureResult {
  sizeBytes: number;
  durationSeconds: number | null;
  contentHash: string;
}

/**
 * Fast deterministic FNV-1a 64-bit hex fingerprint for duplicate audio detection.
 */
export function computeAudioFingerprint(bytes: Uint8Array): string {
  let hash = BigInt("0xcbf29ce484222325");
  const prime = BigInt("0x100000001b3");
  const mask = BigInt("0xffffffffffffffff");

  for (let i = 0; i < bytes.length; i++) {
    hash ^= BigInt(bytes[i]);
    hash = (hash * prime) & mask;
  }

  return `${bytes.byteLength.toString(16)}-${hash.toString(16).padStart(16, "0")}`;
}

/**
 * Safely probes audio duration in browser environments using an offscreen Audio element.
 * Never throws or blocks indefinitely on malformed files.
 */
export async function probeBrowserAudioDuration(
  bytes: Uint8Array,
  mimeType: string,
  timeoutMs = 2500
): Promise<number | null> {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return null;
  }

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);

  return new Promise<number | null>((resolve) => {
    const audio = document.createElement("audio");
    let settled = false;

    const cleanup = (result: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      audio.removeAttribute("src");
      audio.load();
      URL.revokeObjectURL(url);
      resolve(result);
    };

    const timer = setTimeout(() => cleanup(null), timeoutMs);

    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      const d = audio.duration;
      cleanup(Number.isFinite(d) && d > 0 ? Math.round(d) : null);
    };
    audio.onerror = () => cleanup(null);
    audio.src = url;
  });
}

export async function analyzeAudioFile(
  bytes: Uint8Array,
  filename: string,
  options: { probeBrowserDuration?: boolean } = {}
): Promise<AnalyzedAudioFile> {
  const sig = detectAudioSignature(bytes, filename);
  let durationSeconds: number | null = null;

  if (sig.valid) {
    if (sig.format === "wav") {
      durationSeconds = parseWavDurationSeconds(bytes);
    }
    if (
      durationSeconds === null &&
      sig.browserPlayable &&
      options.probeBrowserDuration !== false
    ) {
      durationSeconds = await probeBrowserAudioDuration(bytes, sig.mimeType);
    }
  }

  return {
    ...sig,
    sizeBytes: bytes.byteLength,
    durationSeconds,
    contentHash: computeAudioFingerprint(bytes),
  };
}
