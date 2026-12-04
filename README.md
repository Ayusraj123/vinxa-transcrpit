# Vinxa Transcript

Real-time browser-based meeting transcription, multi-speaker labeling, and shareable AI meeting notes—with an always-on-top floating side popup and persistent Meeting History.

## Features

- **Multi-Source Live Audio Capture:** Record directly from your **Microphone**, a **Shared Browser Tab** (Google Meet, Zoom, Microsoft Teams), or **Mic + Tab** mixed together, plus audio file uploads.
- **Real-Time Streaming Transcription:** Low-latency speech-to-text over WebSockets across multiple languages (`auto` detection + regional language options).
- **Automatic Multi-Speaker Detection:** Clusters voices into `Speaker 1`, `Speaker 2`, `Speaker 3`, and beyond using live voice diarization and optional meeting tile detection, with click-to-rename support.
- **Floating Side Popup (Picture-in-Picture):** Pop out a compact live transcript window that stays always-on-top over active video calls, with minimize/maximize controls and built-in history browsing.
- **Post-Call Summaries & Action Items:** Generates structured Executive Summaries, Key Takeaways, timestamped Decisions, and Action Items immediately after a call ends (with automatic local fallback if rate-limited).
- **Persistent Meeting History:** Auto-saves live calls every few seconds and on tab close across both server storage and browser `localStorage`, with search, filters, single-meeting delete, and Clear All History.
- **Ask Past Meetings:** Query across all saved transcripts and summaries with clickable timestamp citations.
- **Share & Export:** Generate read-only share links (`/share/:shareId`), export Markdown (`.md`), or dispatch action items via Jira and Azure DevOps webhooks.

---

## Tech Stack

| Layer | Technologies | Purpose |
| :--- | :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide React | Responsive UI, dark/light themes, Live Studio, History & Q&A views |
| **Browser Media** | Web Audio API (`getUserMedia`, `getDisplayMedia`, `AnalyserNode`), Canvas API, Document Picture-in-Picture API | Dual-channel audio capture, 16kHz PCM/WAV encoding, live meters, floating popup |
| **Backend** | Node.js, Express 4 (`tsx`), WebSockets (`ws`), `dotenv` | REST API server, full-duplex `/ws/transcribe` proxy, server-side key protection |
| **AI Models (`@google/genai`)** | `gemini-3.5-transcribe-live`, `gemini-3.5-transcribe`, `gemini-3.1-flash-lite`, `gemini-4-hydrogen` | Live streaming STT, uploaded audio transcription, speaker diarization, structured summaries & Q&A |
| **Storage & Export** | JSON File Store (`.data/meetings.json`), `localStorage`, `navigator.sendBeacon`, Webhooks | Zero-setup persistent history, crash-safe auto-save, Markdown & Jira/ADO export |

---

## Architecture & Pipeline

```text
[Browser Client: React + Web Audio API + Document PiP]
  │
  ├──► WebSocket (/ws/transcribe, 16kHz PCM)
  │       └─► Express Proxy ─► gemini-3.5-transcribe-live ─► Live Transcript UI
  │
  ├──► REST (/api/diarize-speakers & /api/detect-speaker)
  │       └─► gemini-3.1-flash-lite ─► Auto Speaker Labels (Speaker 1, 2, ...)
  │
  └──► REST (/api/meetings/*)
          ├─► Auto-Save & History (.data/meetings.json + localStorage)
          ├─► Post-Call Notes (/summarize) ─► gemini-4-hydrogen (fallback: flash-lite)
          ├─► Cross-Meeting Q&A (/ask) ─► Cited Answers
          └─► Share (/share/:shareId) & Webhooks (/api/webhooks/*)
```

---

## Local Setup (VS Code)

### Prerequisites
- **Node.js** v18+ (recommended v20+)
- **Chrome** or **Microsoft Edge** (recommended for tab audio sharing and Document Picture-in-Picture)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Create a `.env` file in the project root (next to `package.json`) using `.env.example` as a template:

```env
AYUS_API_KEY="YOUR_API_KEY_HERE"
APP_URL="http://localhost:3000"
```

> **Note:** `AYUS_API_KEY` is prioritized by the server (with `GEMINI_API_KEY` supported as an optional fallback). Restart the dev server whenever `.env` changes.

### 3. Run the App
```bash
npm run dev
```

Open **`http://localhost:3000`** in Chrome or Edge.  
You can verify API key detection anytime at **`http://localhost:3000/api/health`** (`{"ok":true,"hasKey":true}`).

### Useful Scripts
- `npm run dev` — Start Express API, WebSocket proxy, and Vite dev server on port `3000`
- `npm run lint` — Run TypeScript type checking (`tsc --noEmit`)
- `npm run build` — Build production frontend bundle to `dist/`
- `npm run start` — Start production server (`NODE_ENV=production node server.ts`)

---

## Key API Routes

- `GET /api/health` — Server and API key readiness check
- `GET /api/meetings` — List saved meeting history
- `POST /api/meetings` — Create or update a meeting record
- `PATCH /api/meetings/:id` — Update title, speakers, transcript, or action items
- `DELETE /api/meetings/:id` — Delete a single meeting from history
- `DELETE /api/meetings` — Clear all saved meeting history
- `POST /api/meetings/:id/summarize` — Generate structured notes and action items
- `POST /api/meetings/ask` — Ask questions across all saved meetings
- `POST /api/transcribe-audio` — Transcribe an uploaded audio file
- `POST /api/diarize-speakers` — Cluster multi-speaker audio segments
- `POST /api/detect-speaker` — Detect active speaker from shared tab frames
- `GET /api/share/:shareId` — Fetch read-only shared meeting notes
- `POST /api/webhooks/preview` & `POST /api/webhooks/dispatch` — Jira / Azure DevOps webhook export
