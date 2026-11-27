import type { VoiceVaultPreferences } from "@/types/archive";

const PREFS_KEY = "voicevault:preferences";

export const DEFAULT_PREFERENCES: VoiceVaultPreferences = {
  theme: "system",
  serverConversionConsented: false,
  transcriptionEnabled: false,
  transcriptionConsented: false,
  selectedTranscriptionProvider: "openai-compatible",
};

export function loadPreferences(): VoiceVaultPreferences {
  if (typeof window === "undefined") return { ...DEFAULT_PREFERENCES };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<VoiceVaultPreferences>;
    return {
      theme:
        parsed.theme === "light" ||
        parsed.theme === "dark" ||
        parsed.theme === "system"
          ? parsed.theme
          : "system",
      serverConversionConsented: Boolean(parsed.serverConversionConsented),
      transcriptionEnabled: Boolean(parsed.transcriptionEnabled),
      transcriptionConsented: Boolean(parsed.transcriptionConsented),
      selectedTranscriptionProvider:
        typeof parsed.selectedTranscriptionProvider === "string" &&
        parsed.selectedTranscriptionProvider.length > 0
          ? parsed.selectedTranscriptionProvider
          : "openai-compatible",
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(prefs: VoiceVaultPreferences): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}
