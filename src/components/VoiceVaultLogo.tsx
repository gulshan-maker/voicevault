"use client";

import React from "react";

interface VoiceVaultLogoProps {
  size?: "sm" | "md" | "lg";
  className?: string;
}

/**
 * Original VoiceVault mark: an archival vault frame enclosing acoustic voice-note waves
 * with a warm amber memory spark. Independent of Instagram/Meta and Snapchat/Snap Inc. marks.
 */
export function VoiceVaultLogo({
  size = "md",
  className = "",
}: VoiceVaultLogoProps) {
  const dims =
    size === "sm"
      ? "h-8 w-8 rounded-lg"
      : size === "lg"
      ? "h-11 w-11 rounded-xl"
      : "h-9 w-9 rounded-lg";

  return (
    <div
      className={`${dims} bg-gradient-to-br from-teal-700 to-teal-900 dark:from-teal-600 dark:to-teal-800 text-white flex items-center justify-center shadow-xs relative shrink-0 ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className="w-[62%] h-[62%]"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Archival vault frame */}
        <rect
          x="2.5"
          y="4"
          width="19"
          height="16"
          rx="4"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeOpacity="0.92"
        />
        {/* Acoustic waveform bars */}
        <path
          d="M7 10.5v3M10 8v8M13 9.2v5.6M16 7.5v9"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        {/* Warm amber memory indicator dot */}
        <circle cx="18.2" cy="7.2" r="1.6" fill="#FBBF24" />
      </svg>
    </div>
  );
}
