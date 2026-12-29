# KhudSe

KhudSe pauses impulse checkouts on Indian shopping and food apps and starts a live voice call with your own inner voice. You can talk it out in your own cloned voice across 12 Indian languages, or pick from 16 Bulbul v4 Flash voices across 9 languages (Assamese audio replies need cloned-voice mode).

[Live Web App](https://khud-se.vercel.app) · [Backend Health Check](https://khud-se.onrender.com/api/health) · [Download Chrome Extension (.zip)](https://khud-se.vercel.app/khudse-extension.zip) · [Demo Video](https://drive.google.com/file/d/1vLnBWPjWfTT9yrouZ33e3FVvJKVjQ8UM/view?usp=drivesdk)

*(Note: A cron job is set up to keep the Render free-tier backend awake, though in rare cases the very first request may still take around 30 seconds.)*

---

## Why I Built This

Late-night food cravings and flash sales happen in two taps before your brain catches up. Budget trackers only tell you after the money is gone, and text popups are too easy to close. Hearing your own voice ask "Do you actually need this today?" creates a real 10-second pause right before you pay.

---

## How It Works

1. You click **Buy Now** or **Place Order** on Amazon, Flipkart, Meesho, Zomato, and more, or the built-in web Playground.
2. KhudSe pauses the checkout and opens a live two-way voice call right over the page.
3. You speak naturally in any of 12 Indian languages, and you can interrupt anytime. (Assamese audio replies need cloned-voice mode.)
4. Behind the scenes, KhudSe checks your real need across 4 pillars (**Need**, **Reason**, **Clarity**, **Fit**), recalls similar past excuses, and factors in your scanned 7-day UPI bills.
5. Genuine needs (like medicines or planned buys) unlock guilt-free. Impulses go into your **24h Cool-Off Vault** and credit toward your active savings goal.

---

## Voice Pipeline

Every live call runs over a single WebSocket (`/ws/debate`), so listening, thinking, and speaking overlap instead of waiting for full turns (about `1.4s` median response time).

- **Continuous Mic Streaming:** Your browser's `AudioWorklet` (`pcm-processor.js`) converts mic audio to 16 kHz mono Int16 PCM and streams small chunks straight to the server. An optional Focus High gate filters out background noise in loud rooms.
- **STT, VAD & Language Switch:** The server feeds those chunks into a live **Saaras v4** WebSocket. Saaras returns speech start/end events, live partials, and `transcript.final`. On each final transcript, KhudSe detects language switches and code-mixing (like Hinglish or Kanglish) across 12 languages and updates TTS on the fly.
- **Parallel Scoring & Memory:** On every `transcript.final`, two jobs fire together:
  - **Sarvam Prism (`sarvam-prism`)** scores your reply on **Need**, **Reason**, **Clarity**, and **Fit** (capped at `2.5s` so a slow call never causes dead air).
  - **EmbeddingGemma 2** runs in the background without blocking the reply, pulling similar past excuses to pair with your active savings goal and 7-day scanned UPI bills (loaded at call start).
- **Mood-Aware Streaming Reply:** **Gemma 4** (`gemma4` via Token Factory `/v2`, configured via `DEBATE_CHAT_MODEL`; `sarvam-105b-conversations` is the default if unset) streams the response over SSE, starting with a mood tag (`CALM`, `SKEPTICAL`, or `URGENT`) to shape voice pace and energy. Instead of waiting for the full text, each finished sentence (or the first 35-character clause in Bulbul mode) goes straight to TTS while the rest generates.
- **Low-Latency Audio Playback:** A persistent TTS WebSocket streams 24 kHz `linear16` PCM audio straight to `PcmPlayer`. It uses either **Bulbul v4 Flash** (11 supported languages: 9 with dedicated speakers, fallback speaker for Malayalam and Odia, English fallback for Assamese) or **Sarvam Voice Cloning** (`enable_pretts: true`, all 12 languages including Assamese).
- **Instant Barge-In:** If you start talking while the AI is still speaking or generating, Saaras fires `vad.speech_start`. The server sends `interrupt` (`1 ms` p50), drops leftover text and audio from the old turn, and the browser cuts playback immediately.

---

## Key Features

- **12-Second Voice Cloning:** Read a fresh prompt aloud for 12 seconds to hear your own voice on calls. Audio stays in memory and is never written to disk.
- **16 Bulbul v4 Flash Voices:** Pick and preview expressive male and female Indian voices across 9 languages if you prefer not to clone. Malayalam and Odia use the default fallback speaker in Bulbul mode.
- **12 Indian Languages Mid-Call:** Switch smoothly between English, Hindi, Kannada, Tamil, Telugu, Marathi, Bengali, Gujarati, Malayalam, Punjabi, Odia, and Assamese (including natural code-mixing like Hinglish and Kanglish). Assamese spoken replies need cloned-voice mode.
- **Instant Barge-In:** Interrupt mid-sentence without push-to-talk; audio fades out and listens immediately.
- **4-Pillar Awareness Scoring:** Fair scoring across Need, Reason, Clarity, and Fit (with Focus High mic mode for noisy rooms).
- **Semantic Memory & 7-Day UPI Scanner:** Remembers repeat excuses from earlier calls and extracts merchant names and ₹ totals from UPI screenshots or bill PDFs.
- **Voice Goal Dictation & 24h Cool-Off Vault:** Speak a savings goal aloud and watch every paused purchase add up.
- **Chrome Extension (MV3):** Works on live Indian checkouts with custom ₹ thresholds, per-site ignore, and 1-hour snooze.

---

## Sarvam AI Products Used

| Sarvam Product / API | Role in KhudSe |
| --- | --- |
| **Saaras v4** | Realtime streaming speech-to-text, VAD, and mid-call language detection across 12 languages |
| **Bulbul v4 Flash** | Low-latency streaming voice synthesis with 16 selectable Indian speakers across 9 languages (fallback speaker for Malayalam and Odia) |
| **Sarvam Voice Cloning** | 12-second zero-shot cloning so your inner voice sounds like you across 12 Indian languages |
| **Token Factory (`gemma4`)** | Live conversational inner-voice replies over `/v2` streaming SSE (configured via `DEBATE_CHAT_MODEL`) |
| **Sarvam 105B (`sarvam-105b-conversations`)** | Dynamic voice-cloning scripts, goal-dictation fallback, and default reply model when `DEBATE_CHAT_MODEL` is unset |
| **Sarvam Prism** | Real-time 4-pillar need vs impulse evaluation on every turn |
| **Sarvam Dictate** | Multilingual voice dictation to create savings goals hands-free |
| **Sarvam Document AI** | OCR extraction of merchant name, category, and ₹ amount from UPI screenshots and bills |
| **EmbeddingGemma 2 (via Sarvam API)** | Vector embeddings for recalling similar past calls and excuses |

---

## Live Performance Telemetry

Latest snapshot from `cd server && npm run metrics:report` (2026-12-29, **112** recent assistant turns). Live production numbers are always served from `GET /api/metrics/summary` and shown in the Benchmarks section on the web app.

| Stage | p50 (median) | p95 |
| --- | ---: | ---: |
| Total TTFA (`vad.speech_end` -> first `ai_audio`) | 1437 ms | 2162 ms |
| STT Finalization (`vad.speech_end` -> `transcript.final`) | 178 ms | 382 ms |
| Prism Scoring (`sarvam-prism`) | 376 ms | 549 ms |
| LLM TTFT (fetch -> first visible delta) | 206 ms | 411 ms |
| TTS TTFB (WS text sent -> first `ai_audio`) | 493 ms | 880 ms |
| Barge-In Cut (server-side `vad.speech_start` -> `interrupt` dispatch) | 1 ms | 4 ms |

*(Note: Barge-In Cut measures server-side dispatch latency only and excludes browser fade-out and network round-trip time.)*

**Reliability & Product Impact:**
- Clean Turn Completion Rate: **100%**
- Semantic Memory Recall Rate: **1.8%**
- Languages Observed: `en-IN`, `hi-IN`, `kn-IN`, `ta-IN`
- Total Calls: **175** (**41** vaulted, **20** unlocked, **67.2%** pause rate)
- Total Value Paused in Cool-Off Vault: **₹1,87,554**
- Avg Messages per Call (user + assistant): **10.5** · Receipts Scanned: **2**

---

## Run Locally

### Prerequisites
- Node.js 22+
- A MongoDB Atlas URI
- A Sarvam AI API key from [dashboard.sarvam.ai](https://dashboard.sarvam.ai/)

### 1. Backend (`server/`)

```bash
cd server
cp .env.example .env
# Fill in MONGODB_URI, JWT_SECRET, and SARVAM_API_KEY in server/.env
npm install
npm run dev
```

On Windows PowerShell, use `Copy-Item .env.example .env` instead of `cp`.

### 2. Frontend (`web/`)

```bash
cd web
cp .env.example .env
npm install
npm run dev
```

On Windows PowerShell, use `Copy-Item .env.example .env` instead of `cp`.

Open `http://localhost:5173`. By default `VITE_API_URL` points to `http://localhost:4000`.

### 3. Chrome Extension (`extension/`)

```bash
cd web
npm run build:ext
```

Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select the `extension/` folder. To package a downloadable zip, run `node scripts/pack-extension.mjs` from the repo root.

### 4. Tests & Checks

```bash
# Server unit tests
cd server && npm test

# Extension extractor & manifest tests
node --test extension/tests/extractor.test.mjs
```

---

## Privacy & Security Basics

- Audio clips, receipt images, and PDFs are handled in memory (`express.raw` and WebSockets, never `multer`) and are never written to disk.
- Real `.env` files are git-ignored; only placeholder `.env.example` templates are committed.
- Guest demo login tokens (JWT) expire after 2 hours and stay isolated per browser. Guest database records stay for demo history, and guest cloned-voice slots rotate automatically after 15 guests.

---

## Project Structure

```text
server/     Express 5 + TypeScript API, WebSockets, Sarvam AI integrations, MongoDB models, unit tests
web/        React 19 + Vite + Tailwind CSS landing page, live call UI, Voice Studio, and Benchmarks
extension/  MV3 Chrome Extension (checkout detector, Shadow DOM pause sheet, inline call UI, tests)
scripts/    Helper scripts (cross-platform extension zip packer, sample UPI receipt generator)
.github/    CI workflow (server build/tests, web + extension builds, extension syntax/extractor checks)
```
