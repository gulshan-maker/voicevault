# VoiceVault

**VoiceVault** is a privacy-first personal archive and search tool for voice messages exported from your own **Instagram** and **Snapchat** accounts.

> **Disclaimer:** Supports compatible Instagram and Snapchat data exports. VoiceVault is an independent tool. It is not affiliated with, endorsed by, or sponsored by Instagram, Meta, Snapchat, or Snap Inc. Your Instagram or Snapchat password is never required.

---

## Core Capabilities

- **Local-First Offline App (PWA):** Installable on iOS and Android home screens with an offline Service Worker (`public/sw.js`), persistent IndexedDB eviction protection, mobile `navigator.mediaSession` lock-screen controls, and native phone Share Sheet export (`navigator.share`).
- **Local-First Import & Indexing:** ZIP inspection, extraction, message parsing, audio validation, search, playback, tagging, and ZIP export run directly inside your browser using IndexedDB. You can import one archive or merge Instagram and Snapchat exports into a unified vault.
- **Safe ZIP Ingestion:** Enforces ZIP header/EOCD validation, path traversal (Zip Slip) blocking, depth limits, decompression bomb size/ratio guards, nested ZIP skipping, non-message `.mp4` reel/post skipping, and executable filtering.
- **Modular Archive Parsers (`ArchiveParserRegistry`):**
  - `ParserVersionA` — Modern Meta/Instagram JSON exports (`your_instagram_activity/messages/inbox/<thread>/message_*.json`), including automatic Meta Latin-1 UTF-8 mojibake decoding.
  - `ParserVersionB` — Legacy Instagram JSON exports (`messages/inbox/.../message_*.json` and flat `messages.json` / `direct_messages.json`).
  - `ParserVersionC` — Instagram HTML message exports (`message_*.html`), parsed via non-executing AST parsing (`node-html-parser`).
  - `ParserSnapchatJson` — Snapchat My Data JSON exports (`json/chat_history.json` / `chat_history.json`) with `chat_media/` and `Media IDs` matching.
  - `ParserSnapchatHtml` — Snapchat My Data HTML exports (`html/chat_history.html` / `chat_history.html`) with safe relative `../chat_media/` resolution.
- **Truthful Metadata & Unmatched Media:** Never invents missing senders, conversations, or dates. Unlinked audio files are labeled `Audio file` and placed in **Unknown / Unmatched** for manual review and assignment.
- **On-Device Audio Validation, Opus Decoding & Offline MP3 Export:** Verifies file signatures (`M4A`, `MP4`, `MP3`, `WAV`, `OGG`, `Opus`, `WebM`, `FLAC`, `AAC`, `AMR`, `CAF`, `3GP`), detects extension mismatches, preserves originals intact, decodes Ogg/Opus voice notes on-device via `ogg-opus-decoder` (enabling offline playback on iOS Safari), encodes **Download as MP3** completely offline on-device via `@breezystack/lamejs`, and keeps opt-in server-side FFmpeg conversion (`POST /api/audio/convert`) as a fallback only for exotic legacy formats.
- **Persistent Audio Player & Organization:** Cross-section player with `0.75x`–`2x` playback speed, volume, seekbar, keyboard shortcuts, favorites, tags, personal notes, non-destructive index renames, bulk actions, and portable ZIP archive export (`/voice-notes/`, `/metadata.json`, `/transcripts/`).
- **Optional Consent-Gated Transcription (`TranscriptionProvider`):** Disabled by default; requires explicit confirmation before sending audio to a configured `openai-compatible` endpoint (OpenAI / Groq / self-hosted Whisper HTTP server) or local `whisper-cli` binary.

---

## Setup & Development

### Prerequisites

- **Node.js** 20+ (verified on Node `v26.13.1`)
- **npm**
- **FFmpeg** on `PATH` (optional for local-first browser playback of standard M4A/MP3/WAV/OGG; required for server-side MP3 conversion of other formats or derived MP3 downloads)

### Installation

```bash
npm install
cp .env.example .env.local
```

### Generate Development Sample Fixture (Synthetic Only)

Creates `fixtures/sample-instagram-export.zip` and `fixtures/sample-snapchat-export.zip` with synthesized audio tones and fictional sample chats (never contains real user data):

```bash
node scripts/generate-sample-fixture.mjs
```

### Run Development Server

```bash
npm run dev
```

Open `http://localhost:3000`.

### Run Tests & Typecheck

```bash
npm test
npm run typecheck
```

---

## Production

```bash
npm run build
npm run start
```

Deploy behind HTTPS in production so `Strict-Transport-Security`, same-origin protections, and encrypted transport apply to opt-in server conversion or transcription requests.

---

## Environment Variables

See `.env.example` for all supported options. Secrets are read strictly on the server and never exposed to frontend bundles (`NEXT_PUBLIC_*` is never used for API keys).

| Variable | Default | Purpose |
| --- | --- | --- |
| `VOICEVAULT_FFMPEG_PATH` | `ffmpeg` | Path to FFmpeg executable |
| `VOICEVAULT_FFPROBE_PATH` | `ffprobe` | Path to FFprobe executable |
| `VOICEVAULT_MAX_AUDIO_BYTES` | `52428800` (50 MB) | Max single audio upload for server conversion/transcription |
| `VOICEVAULT_TEMP_RETENTION_MS` | `0` | Delay before deleting isolated temp processing directories (`0` = immediate cleanup in `finally`) |
| `VOICEVAULT_TEMP_MAX_AGE_MS` | `300000` (5 min) | Age threshold for sweeping orphaned temp folders |
| `VOICEVAULT_RATE_LIMIT_WINDOW_MS` | `60000` | Sliding-window rate limit window for API routes |
| `VOICEVAULT_RATE_LIMIT_MAX_REQUESTS` | `30` | Max requests per IP/route per window |
| `VOICEVAULT_TRANSCRIPTION_PROVIDER` | `none` | Optional default provider hint (`none`, `openai-compatible`, `whisper-cli`) |
| `VOICEVAULT_TRANSCRIPTION_BASE_URL` | _(empty)_ | Base URL for OpenAI-compatible Whisper API or local Whisper server |
| `VOICEVAULT_TRANSCRIPTION_API_KEY` | _(empty)_ | API key for hosted transcription endpoints |
| `VOICEVAULT_TRANSCRIPTION_MODEL` | `whisper-1` | Model identifier sent to transcription endpoint |
| `VOICEVAULT_WHISPER_CLI_PATH` | _(empty)_ | Path to local `whisper-cli` binary |
| `VOICEVAULT_WHISPER_MODEL_PATH` | _(empty)_ | Path to GGML Whisper model file |

---

## Modular Architecture

```text
src/
├── types/archive.ts               # Normalized Conversation, Message, VoiceNote, Transcript models
├── lib/
│   ├── zip/                       # Safe streaming ZIP extraction & portable ZIP archive export
│   ├── parsers/                   # Pluggable InstagramParser adapters (VersionA, VersionB, VersionC)
│   ├── audio/                     # Magic-byte signature detection, metadata, FFmpeg conversion, filename sanitization
│   ├── matcher/                   # Message-to-audio association without fabricated metadata
│   ├── pipeline/                  # End-to-end import orchestration with progress & cancellation
│   ├── search/                    # Multi-field search, filters, and sorting
│   ├── transcription/             # Swappable TranscriptionProvider interface & adapters
│   ├── storage/                   # Browser IndexedDB persistence & user preferences
│   └── security/                  # Path/XSS sanitization, rate limiter, CSRF/origin guard, temp retention
├── components/                    # Modular React UI, audio player, dashboard views, Settings
└── app/api/                       # Health, FFmpeg audio conversion, and transcription status/processing routes
```

---

## Privacy Model

- **Processed on your device:** ZIP extraction, structure detection, message parsing, audio inspection, playback, search, favorites, tags, notes, and portable ZIP exports happen entirely in your browser.
- **Processed on our server (opt-in only):** If you explicitly consent to server-assisted FFmpeg conversion or transcription for a recording, only that single audio payload is transmitted (with anonymized filename for transcription), processed inside an isolated UUID temporary directory, and deleted immediately upon completion (`VOICEVAULT_TEMP_RETENTION_MS=0`).
- **No account access:** VoiceVault never asks for your Instagram password, login cookies, session tokens, or 2FA codes, and never scrapes Instagram.

---

## Limitations

- Instagram export structures can change over time. If Meta introduces an unsupported directory or schema variant, VoiceVault displays an unsupported-format notice rather than guessing or fabricating results; new parser adapters can be added independently in `src/lib/parsers/`.
- Browser IndexedDB storage capacity depends on the user's device and browser quota; very large archives may perform best when exporting **Messages only** from Meta Accounts Center.
- Transcript search is active only for recordings that the user has explicitly transcribed.
