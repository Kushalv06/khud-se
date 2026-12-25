# KhudSe (Future Me)

**KhudSe** is a live, full-duplex **Convince Yourself** voice app built for the **Sarvam AI Year-End Hackathon**.

When you are about to make an impulse purchase (like late-night food delivery or a shopping splurge), your **future self calls you in your own cloned voice** to challenge the purchase in real time across Indian languages.

## Sarvam AI Products Used

So far, KhudSe integrates **4 Sarvam AI products** into a single real-time voice loop:

| # | Sarvam Product | Model / Endpoint | Where It Is Used | Role in KhudSe |
|---|---|---|---|---|
| 1 | **Instant Voice Cloning (Beta)** | `POST /voices/create`, `POST /voices/clone`, `DELETE /voices/delete/{voice_id}`, `wss://api.sarvam.ai/voices/clone/ws` | `server/src/routes/voice.ts`, `server/src/ws/debate.ts` | Clones the user's voice in memory (no multer, no disk writes) and streams replies back in their own `svc-*` voice across 12 Indian languages. |
| 2 | **Saaras Realtime STT** | `saaras:v4` on `wss://api.sarvam.ai/speech-to-text-realtime/ws` | `server/src/ws/liveStt.ts`, `server/src/ws/debate.ts` | Live 16 kHz `linear16` speech-to-text with `mode=codemix`, `language_code=auto`, VAD (`vad.speech_start` / `vad.speech_end`), and keyterm boosting (`Swiggy`, `Zomato`, `Flipkart`, `Amazon`, `Myntra`, `UPI`, `KhudSe`, `Future Me`). |
| 3 | **Sarvam Chat Completions** | `sarvam-105b-conversations` on `POST /v1/chat/completions` (`stream: true`) | `server/src/ws/debate.ts` | Low-latency conversational brain that challenges you to convince yourself in 1 to 2 sharp spoken sentences, keeping Indic words strictly in native script. Streams sentence chunks straight into TTS with `AbortController` cancellation for barge-in. |
| 4 | **Bulbul TTS Streaming** | `bulbul:v4-flash` on `wss://api.sarvam.ai/text-to-speech/ws` | `server/src/ws/debate.ts` | Fallback and comparison streaming voice (`linear16`, 22050 Hz) using language-matched v4 persona speakers (`simran_en_customer`, `aparna_hi_customer`, `chaitra_kn_conversation`, `gokul_ta_narration`, `kavitha_te_conversation`, etc.) when the user toggles Bulbul or has not cloned a voice yet. |

> **Planned next:** Sarvam Prism (`sarvam-prism` on `/v2/systemone`) for typed excuse scoring and conviction tracking.

## How the Live Voice Loop Works

```mermaid
flowchart LR
    Mic["Browser Mic (AudioWorklet PCM16)"] -->|"16 kHz mono Int16"| Proxy["Node WS Proxy (/ws/debate)"]
    Proxy -->|"base64 audio_input"| STT["Sarvam saaras:v4 (codemix + VAD)"]
    STT -->|"transcript.final + language"| LLM["sarvam-105b-conversations (SSE)"]
    LLM -->|"sentence chunks"| TTS["Voice Clone WS or bulbul:v4-flash WS"]
    TTS -->|"22050 Hz linear16 PCM"| Player["Gapless PcmPlayer (AudioContext)"]
    STT -.->|"vad.speech_start (barge-in)"| Proxy
    Proxy -.->|"abort LLM + interrupt"| Player
```

## Build Progress

### Completed

- [x] **Piece 1: Backend Foundation & Auth** (`server/`)
  - Express + TypeScript monorepo skeleton (`server/`, `web/`, `extension/`).
  - MongoDB Atlas with Mongoose `User` model (`name`, `email`, `passwordHash`, `voiceId`, `defaultLang`, `strictnessLevel`).
  - JWT auth (`POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`) with `bcryptjs`, Zod validation, and `GET /api/health`.
- [x] **Piece 2: Zero-Multer Voice Cloning + AudioWorklet Recorder** (`server/`, `web/`)
  - In-memory raw WAV upload (`express.raw`) to Sarvam Instant Voice Cloning with consent header enforcement and automatic old-voice cleanup to protect the 50-voice quota.
  - One-shot synthesis (`POST /api/voice/speak`) and deletion (`DELETE /api/voice`).
  - Reusable zero-allocation `AudioWorkletProcessor` (`web/public/pcm-processor.js`) with tail flush and dynamic sample-rate WAV encoder (`web/src/lib/wavEncoder.ts`).
- [x] **Piece 3: Live Streaming STT** (`server/src/ws/liveStt.ts`, `web/src/components/LiveSttCard.tsx`)
  - Authenticated `/ws/live-stt` proxy to `saaras:v4` using `ws` with `api-subscription-key` header (works cleanly on Node 22+ and Windows without extra flags).
  - Frontend 16 kHz downsampling guard (`web/src/lib/resample.ts`) for 44.1/48 kHz mics.
  - Turn-based live captions with VAD state indicator and detected language badges. Upgraded to `mode=codemix`.
- [x] **Piece 4: Full-Duplex "Convince Yourself" Live Voice Call** (`server/src/ws/debate.ts`, `web/src/lib/pcmPlayer.ts`, `web/src/components/DebateCard.tsx`)
  - Persistent dual-socket `/ws/debate` pipeline connecting `saaras:v4` -> `sarvam-105b-conversations` -> streaming Voice Cloning WS or `bulbul:v4-flash` WS.
  - Single `http.Server` upgrade dispatcher (`noServer: true`) routing `/ws/live-stt` and `/ws/debate` cleanly with no handshake conflicts.
  - **AI speaks first** on Turn 0 right after call start.
  - **Barge-in (interrupts):** `vad.speech_start` aborts the active LLM stream, bumps the turn ID, stops browser audio immediately, and recycles the TTS socket when needed so stale audio cannot leak.
  - **Mid-call language switch:** switches TTS language config dynamically when `transcript.final` detects a new language with confidence `>= 0.65` (including `or-IN` to `od-IN` mapping).
  - Gapless 22050 Hz `linear16` browser player with odd-byte carry safety and echo-cancelled mic capture (`echoCancellation`, `noiseSuppression`, `autoGainControl`).

### Planned

- [ ] **Piece 5:** Goals, strictness levels (1 to 5), `DebateSession` persistence in MongoDB, and Sarvam Prism (`/v2/systemone`) excuse scoring / Conviction Meter.
- [ ] **Piece 6:** MV3 Chrome Extension (`extension/`) to detect checkout pages and trigger Future Me calls, plus UI polish.

## Tech Stack

- **Backend (`server/`):** Node.js, Express 5, TypeScript, Mongoose (MongoDB Atlas), `ws`, Zod, JWT, `bcryptjs`, `sarvamai` SDK.
- **Frontend (`web/`):** React 19, Vite, TypeScript, Tailwind CSS v4, Web Audio API (`AudioWorklet`, gapless `AudioBufferSourceNode` scheduler).
- **Extension (`extension/`):** Planned MV3 Chrome extension.

## Project Structure

```text
khud-se/
  server/
    src/
      index.ts           # Express server + single WS upgrade router (/ws/live-stt, /ws/debate)
      lib/sarvam.ts      # Configured SarvamAIClient
      middleware/auth.ts # JWT Bearer middleware
      models/User.ts     # Mongoose User schema
      routes/auth.ts     # Register, login, me endpoints
      routes/voice.ts    # Zero-multer clone, speak, delete endpoints
      ws/liveStt.ts      # Piece 3 saaras:v4 codemix STT proxy
      ws/debate.ts       # Piece 4 full-duplex Convince Yourself call proxy
  web/
    public/
      pcm-processor.js   # Zero-allocation AudioWorklet PCM16 processor
    src/
      App.tsx            # 5-card interactive workbench
      components/
        LiveSttCard.tsx  # Card 4: live captions (saaras:v4)
        DebateCard.tsx   # Card 5: Convince Yourself live voice call
      lib/
        api.ts           # Typed REST client
        wavEncoder.ts    # Dynamic sample-rate WAV builder
        resample.ts      # 44.1/48 kHz -> 16 kHz PCM16 downsampler
        pcmPlayer.ts     # Gapless 22050 Hz linear16 player + instant stop
  extension/             # Planned Chrome extension
```

## Local Setup

1. Configure backend environment variables by copying `server/.env.example` to `server/.env` and filling in your MongoDB URI, JWT secret, and Sarvam API key:
   - `PORT=4000`
   - `MONGODB_URI=...`
   - `JWT_SECRET=...`
   - `SARVAM_API_KEY=...`
2. Start the backend:
   ```bash
   cd server
   npm install
   npm run dev
   ```
3. Start the frontend:
   ```bash
   cd web
   npm install
   npm run dev
   ```
4. Open `http://localhost:5173`, sign in on Card 1, optionally clone your voice on Card 2, and start a **Convince Yourself** call on Card 5.

