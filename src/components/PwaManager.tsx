"use client";

import React, { useEffect, useState } from "react";
import { Download, Share, Smartphone, WifiOff, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const INSTALL_DISMISSED_KEY = "voicevault_pwa_install_dismissed_v1";

function isIosBrowserNeedingManualInstall(): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") {
    return false;
  }
  const ua = navigator.userAgent;
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!isIos) return false;

  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return !isStandalone;
}

function isRunningStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
      (typeof navigator !== "undefined" &&
        (navigator as Navigator & { standalone?: boolean }).standalone === true)
  );
}

export function PwaManager() {
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (/jsdom/i.test(navigator.userAgent)) return;

    setIsOffline(!navigator.onLine);
    try {
      setDismissed(localStorage.getItem(INSTALL_DISMISSED_KEY) === "1");
    } catch {
      // Ignore storage access errors
    }

    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      if (!isRunningStandalone()) {
        setInstallPrompt(e as BeforeInstallPromptEvent);
      }
    };
    const handleInstalled = () => {
      setInstallPrompt(null);
      setShowIosHint(false);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);

    if (isIosBrowserNeedingManualInstall()) {
      setShowIosHint(true);
    }

    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch(() => {
          // Ignore SW registration error in restricted browsing modes
        });
    }

    // Warm up on-device MP3 & Ogg/Opus codec chunks in background so first-ever
    // Airplane Mode use works without needing an earlier codec download.
    const warmupTimer = window.setTimeout(() => {
      if (!navigator.onLine) return;
      void import("@breezystack/lamejs").catch(() => undefined);
      void import("ogg-opus-decoder").catch(() => undefined);
    }, 3500);

    return () => {
      window.clearTimeout(warmupTimer);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(INSTALL_DISMISSED_KEY, "1");
    } catch {
      // Ignore
    }
  };

  const handleInstallClick = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice.catch(() => ({
      outcome: "dismissed" as const,
    }));
    if (choice.outcome === "accepted") {
      setInstallPrompt(null);
    }
  };

  const showInstallBanner = !dismissed && (Boolean(installPrompt) || showIosHint);

  if (!isOffline && !showInstallBanner) return null;

  return (
    <>
      {isOffline && (
        <div
          role="status"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-40 inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-teal-600/35 bg-[var(--vv-surface)]/95 backdrop-blur-md shadow-md text-[11px] font-medium text-teal-800 dark:text-teal-200"
        >
          <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
          Offline Mode — Vault stays playable on device
        </div>
      )}

      {showInstallBanner && (
        <aside
          aria-label="Install VoiceVault app"
          className="fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-sm z-40 rounded-2xl border border-[var(--vv-border)] bg-[var(--vv-surface)]/95 backdrop-blur-md shadow-xl p-3.5 flex items-start gap-3"
          style={{
            marginBottom: "env(safe-area-inset-bottom, 0px)",
          }}
        >
          <div className="h-9 w-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
            <Smartphone className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="text-xs font-semibold text-[var(--vv-text)]">
              Use VoiceVault as a phone app
            </p>
            {installPrompt ? (
              <>
                <p className="text-[11px] text-[var(--vv-text-muted)] leading-snug">
                  Install to your home screen for offline playback, lock-screen
                  controls, and full-screen browsing.
                </p>
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => void handleInstallClick()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Install App
                  </button>
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="text-[11px] text-[var(--vv-text-muted)] hover:text-[var(--vv-text)] px-1.5 py-1"
                  >
                    Not now
                  </button>
                </div>
              </>
            ) : (
              <p className="text-[11px] text-[var(--vv-text-muted)] leading-snug">
                Tap{" "}
                <Share
                  className="inline h-3 w-3 align-text-bottom text-teal-700 dark:text-teal-300"
                  aria-hidden="true"
                />{" "}
                <strong>Share</strong> in Safari, then{" "}
                <strong>Add to Home Screen</strong> for full offline mode.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss install prompt"
            className="p-1 rounded-lg text-[var(--vv-text-muted)] hover:bg-[var(--vv-surface-muted)] shrink-0"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </aside>
      )}
    </>
  );
}
