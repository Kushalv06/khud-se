# KhudSe (Future Me)

> **Status: Currently in Building Stage** (Core backend, voice cloning, live STT, full-duplex call, Sarvam Prism Awareness Meter, and MongoDB goals/vault are live. Next up: Chrome extension, UI polish, and demo video.)

**KhudSe** is a live, full-duplex voice companion built for the **Sarvam AI Year-End Hackathon**.

**Our motto:** *Help people save more money and spend mindfully.*

---

## The Problem & Track Fit ("Spend Smarter, Save More")

When a strong buying urge hits, it briefly **hijacks your attention**. Your long-term goal suddenly feels distant and unimportant, while the impulse feels urgent right now. Ten minutes later (or the next morning), the regret kicks in.

**KhudSe** is built for people who want to **spend meaningfully** without regretting impulsive decisions:
- Instead of acting like a strict blocker or saying *"no, you cannot buy anything"*, your **own future self calls you in your cloned voice** to gently bring your real goal back into focus.
- Over a calm **5-turn conversation**, Future You reminds you of what you are saving for and helps you pause and think clearly.
- If you reflect consciously and still choose to buy with eyes open, **it unlocks and respects your choice**. If you are still rushing or decide to sleep on it, the item moves to a **24-hour Cool-Off Vault** and adds that amount toward your savings goal.

---

## 5 Live Sarvam AI Products Used

Every single Sarvam product in KhudSe serves a core job inside the real-time loop (no filler APIs):

| # | Sarvam Product | Model / Endpoint | Where It Is Used | Role in KhudSe |
|---|---|---|---|---|
| 1 | **Instant Voice Cloning (Beta)** | `POST /voices/create`, `POST /voices/clone`, `DELETE /voices/delete/{voice_id}`, `wss://api.sarvam.ai/voices/clone/ws` | `server/src/routes/voice.ts`, `server/src/ws/debate.ts` | Clones the user's voice entirely in memory (zero multer, no disk writes) and streams replies in their own `svc-*` voice at `24000 Hz` `linear16` with `enable_pretts` across **12 Indian languages**. |
| 2 | **Saaras Realtime STT** | `saaras:v4` on `wss://api.sarvam.ai/speech-to-text-realtime/ws` | `server/src/ws/shared.ts`, `server/src/ws/liveStt.ts`, `server/src/ws/debate.ts` | Live 16 kHz `linear16` speech-to-text with `mode=codemix`, `language_code=auto`, tuned VAD (`threshold=0.60`, `prefix_padding_ms=300`, `silence_duration_ms=650`, `min_speech_duration_ms=250`), and zero boosted keyterms to avoid noise hallucinations. |
| 3 | **Sarvam Chat Completions** | `sarvam-105b-conversations` on `POST /v1/chat/completions` (`stream: true`) | `server/src/ws/debate.ts` | Low-latency voice brain that speaks like an emotionally connected older version of you in 1 to 2 short sentences (native Indic scripts), prefixed with invisible mood tags (`[CALM]`, `[SKEPTICAL]`, `[URGENT]`). |
| 4 | **Bulbul TTS Streaming** | `bulbul:v4-flash` on `wss://api.sarvam.ai/text-to-speech/ws` | `server/src/ws/debate.ts` | Instant fallback and comparison streaming voice (`24000 Hz` `linear16`) using language-matched v4 persona speakers (`simran_en_customer`, `aparna_hi_customer`, `chaitra_kn_conversation`, `gokul_ta_narration`, `kavitha_te_conversation`, etc.). |
| 5 | **Sarvam Prism (Decisions API)** | `sarvam-prism` on `POST /v2/systemone` (`client.decisions.create`) | `server/src/lib/prism.ts`, `server/src/ws/debate.ts` | Runs **in parallel** on every user turn (1 batched request, zero output tokens) with 4 transparent `noul` checks (`Goal Aware 30%`, `Thoughtful Pause 30%`, `Clear Reason 25%`, `Engaged 15%`) plus an `excuseType` `choice` label to drive the live **Mindful Awareness Meter**. |

> **Planned next (not built yet):** MV3 Chrome extension checkout trigger (`extension/`), optional "You're Right, Save ₹X" one-click vault button, UI polish, and demo video.

---

## Live Call Engineering Highlights

- **Fast first-audio streaming (~400 to 600ms TTFB):** Observed live on Voice Cloning WS at **407ms to 493ms** (under 500ms) on typical turns and **598ms** on longer turns, with `85ms` PCM chunks arriving every **`~72ms`** (faster than real-time).
- **Zero mid-sentence underruns:** A `120ms` turn-scoped pre-roll jitter buffer in `PcmPlayer` (with `150ms` short-reply safety flush) achieved **0 mid-sentence underruns across 269 consecutive chunks** in live testing.
- **Instant, pop-free barge-in:** On `vad.speech_start`, the browser immediately blocks late TCP chunks for that turn (`blockedThroughTurnIdRef`) and applies an **`18ms` gain fade-out** while the server aborts the LLM `AbortController` and recycles the TTS socket so stale audio never leaks.
- **Parallel non-blocking Prism scoring:** `sarvam-prism` runs alongside LLM generation so scoring adds **zero waiting time** before Future You starts talking back.
- **Dynamic mood & voice tone:** Invisible `[CALM]`, `[SKEPTICAL]`, and `[URGENT]` tags adjust TTS `pace` (`1.0 / 1.07 / 1.16`), Bulbul `loudness` (`0.85 / 0.90 / 0.95`) and `temperature`, and browser gain (`1.0 / 1.08 / 1.2`) routed through a **`DynamicsCompressorNode`**.
- **Consistent 65% target, tone-only strictness:** Strictness levels (`L1 Soft` to `L5 Tough`) change **how firm Future You sounds**, never locking users out with an unreachable threshold.
- **Mid-call automatic language switching:** Supports all **12 Indian voice languages** (`en-IN`, `hi-IN`, `kn-IN`, `ta-IN`, `te-IN`, `bn-IN`, `mr-IN`, `gu-IN`, `ml-IN`, `pa-IN`, `od-IN`, `as-IN`), with `or-IN` to `od-IN` mapping and strict native-script responses.
- **Production-grade browser audio:** Zero-allocation `AudioWorklet` (`pcm-processor.js`) with stereo-to-mono averaging and symmetric PCM16 scaling, boxcar anti-aliasing `48 kHz -> 16 kHz` downsampler with chunk-boundary carry, echo-cancelled mic capture, and `25s` silent keep-alive frames so calls survive the `60s` STT idle timeout.
- **Cleaner voice cloning clips:** Expressive teleprompter scripts (`en-IN`, `hi-IN`, `kn-IN`), `3-2-1` countdown, automatic silence trimming (`150ms` padding), `-1.5 dBFS` peak normalization, client-side loudness/clipping warnings, and pure-TS RIFF/WAVE header + `3s to 60s` validation on the server.
- **Privacy & safety by design:** Zero `multer`, zero audio files written to disk or MongoDB, safe create-then-delete re-cloning (never loses your old voice on a failed upload), pre-ready WS message buffering (never drops `start_call` during MongoDB lookup), and no raw audio or transcript logging.

---

## How the Full-Duplex Loop Works

```mermaid
flowchart LR
    Mic["Browser Mic (AudioWorklet + 16 kHz Anti-Alias)"] -->|"16 kHz mono Int16"| Proxy["Node WS Proxy (/ws/debate)"]
    Proxy -->|"base64 audio_input"| STT["Sarvam saaras:v4 (codemix + VAD)"]
    STT -->|"transcript.final + lang"| LLM["sarvam-105b-conversations (SSE + moods)"]
    STT -->|"transcript.final (parallel)"| Prism["sarvam-prism (/v2/systemone)"]
    LLM -->|"sentence chunks"| TTS["Voice Clone WS or bulbul:v4-flash WS"]
    TTS -->|"24000 Hz linear16 PCM"| Player["PcmPlayer (120ms pre-roll + compressor)"]
    Prism -->|"4-factor score + excuse"| UI["Live Awareness Meter (65% target)"]
    Prism -->|"Turn 5 / 65%"| DB["MongoDB Goals & 24h Cool-Off Vault"]
    STT -.->|"vad.speech_start (instant barge-in)"| Proxy
    Proxy -.->|"abort + 18ms fade-out"| Player
```

---

## Build Progress

### Completed (Pieces 1 to 5)

- [x] **Piece 1: Backend Foundation & Auth** (`server/`)
  - Express 5 + TypeScript monorepo skeleton (`server/`, `web/`, `extension/`).
  - MongoDB Atlas with Mongoose `User` model (`name`, `email`, `passwordHash`, `voiceId`, `defaultLang`, `strictnessLevel`).
  - JWT auth (`POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `PATCH /api/auth/preferences`) with `bcryptjs`, Zod validation, and `GET /api/health`.
- [x] **Piece 2: Zero-Multer Voice Cloning + AudioWorklet Recorder** (`server/`, `web/`)
  - In-memory raw WAV upload (`express.raw`) with consent header check, pure-TS RIFF/WAVE header & `3s to 60s` duration validation, and safe create-then-delete re-cloning.
  - One-shot synthesis (`POST /api/voice/speak`) and deletion (`DELETE /api/voice`).
  - Reusable zero-allocation `AudioWorkletProcessor`, stereo-to-mono downmix, teleprompter scripts, `3-2-1` countdown, silence trimming, peak normalization, and pre-clone quality warnings.
- [x] **Piece 3: Live Streaming STT** (`server/src/ws/liveStt.ts`, `web/src/components/LiveSttCard.tsx`)
  - Authenticated `/ws/live-stt` proxy to `saaras:v4` (`mode=codemix`, `language_code=auto`, tuned VAD `threshold=0.60`).
  - Shared WebSocket helper module (`server/src/ws/shared.ts`) used by both `/ws/live-stt` and `/ws/debate`.
- [x] **Piece 4: Full-Duplex Live Voice Call ("Convince Yourself")** (`server/src/ws/debate.ts`, `web/src/lib/pcmPlayer.ts`, `web/src/components/DebateCard.tsx`)
  - Single `http.Server` upgrade router (`noServer: true`) serving `/ws/live-stt` and `/ws/debate` with no handshake conflicts.
  - Streaming `sarvam-105b-conversations` -> Voice Cloning WS / `bulbul:v4-flash` WS (`24000 Hz`, `min_buffer_size: 140`, `max_chunk_length: 300`, speech sanitizer).
  - Instant pop-free barge-in (`18ms` fade-out + stale chunk blocking + TTS socket recycling) and mid-call language switching across 12 languages.
- [x] **Piece 5: Sarvam Prism Awareness Meter + 5-Turn Flow + Goals & Vault** (`server/src/lib/prism.ts`, `server/src/models/Goal.ts`, `server/src/models/DebateSession.ts`, `server/src/routes/goals.ts`, `web/src/components/GoalsCard.tsx`)
  - Parallel `sarvam-prism` scoring with 4 transparent `noul` bars (`Goal Aware`, `Thoughtful Pause`, `Clear Reason`, `Engaged`) and `excuseType` classification.
  - 5-turn reflective check-in with constant `65%` Mindful Awareness target and tone-only strictness levels (`L1 Soft` to `L5 Tough`).
  - Full `Goal` & `DebateSession` persistence in MongoDB with active 24h Cool-Off Vault tracking, saved-amount stats, and recent call history.
  - All 12 Indian voice languages wired into Card 2, Card 3, and Card 5.

### In Progress / Planned (Piece 6)

- [ ] **Piece 6:** MV3 Chrome Extension (`extension/`) to trigger Future Me calls on checkout pages, quick **"You're Right, Save ₹X"** button, visual UI polish, and demo video.

---

## Try It Locally (Quick Start)

### Prerequisites
- Node.js 20+ (tested on Node 24)
- A MongoDB Atlas URI
- A [Sarvam AI](https://dashboard.sarvam.ai/) API key

### 1. Configure Backend Environment
Copy `server/.env.example` to `server/.env` and fill in your values:
```env
PORT=4000
MONGODB_URI=your_mongodb_atlas_uri
JWT_SECRET=your_super_secret_jwt_key
SARVAM_API_KEY=your_sarvam_api_key
```

### 2. Run Backend & Frontend
In terminal 1:
```bash
cd server
npm install
npm run dev
```

In terminal 2:
```bash
cd web
npm install
npm run dev
```

### 3. Try the Live Call in 60 Seconds
1. Open `http://localhost:5173` and **Register / Sign In** on Card 1.
2. *(Optional)* On **Card 2**, pick your language, click **Start Recording**, follow the `3-2-1` countdown + teleprompter script, and clone your voice. *(No clone? Calls automatically use `bulbul:v4-flash`.)*
3. In **Goals & Future You Tone**, add a real savings goal (for example `Laptop Upgrade`, `₹50000`) and pick a voice tone (`L1 Soft` to `L5 Tough`).
4. On **Card 5**, enter an item and price (₹), pick your starting language and voice mode, and click **Start Live Call** *(headphones recommended for cleanest barge-in)*.
5. Watch the **4-factor Awareness Meter (Sarvam Prism)** update live on each turn, interrupt Future You mid-sentence to test instant barge-in, or switch Indian languages mid-call!

---

## Project Structure

```text
khud-se/
  server/
    src/
      index.ts              # Express server + single WS upgrade router
      lib/
        sarvam.ts           # Configured SarvamAIClient
        prism.ts            # Sarvam Prism 4-factor Mindful Awareness evaluator
      middleware/auth.ts    # JWT Bearer middleware
      models/
        User.ts             # User profile, voiceId, defaultLang, strictnessLevel
        Goal.ts             # Savings goals & progress tracking
        DebateSession.ts    # Persisted transcripts, Prism scores, verdicts, vaultUntil
      routes/
        auth.ts             # Register, login, me, preferences
        voice.ts            # Zero-multer WAV validation, clone, speak, delete
        goals.ts            # Goals, strictness, stats, sessions & 24h vault APIs
      ws/
        shared.ts           # Shared STT URL builder, JWT auth & helpers
        liveStt.ts          # Card 4: saaras:v4 codemix live captions proxy
        debate.ts           # Card 5: full-duplex call proxy (STT + LLM + Prism + TTS)
  web/
    public/
      pcm-processor.js      # Zero-allocation AudioWorklet (stereo-to-mono PCM16)
    src/
      App.tsx               # Workbench mounting Cards 1 to 5 + Goals & Tone
      components/
        LiveSttCard.tsx     # Card 4: live captions (saaras:v4)
        GoalsCard.tsx       # Goals progress, stats & L1-L5 voice tone picker
        DebateCard.tsx      # Card 5: full-duplex call, Awareness Meter & Vault
      lib/
        api.ts              # Typed REST client
        languages.ts        # 12 Indian voice languages & 65% target constant
        wavEncoder.ts       # Silence trim, peak normalize, quality checks & WAV header
        resample.ts         # Anti-aliased 48 kHz -> 16 kHz PCM16 downsampler
        pcmPlayer.ts        # Gapless 24 kHz player (120ms pre-roll + compressor + fade)
  extension/                # Planned MV3 Chrome extension
```

## Tech Stack

- **Backend (`server/`):** Node.js, Express 5, TypeScript, Mongoose (MongoDB Atlas), `ws`, Zod, JWT, `bcryptjs`, `sarvamai` SDK.
- **Frontend (`web/`):** React 19, Vite, TypeScript, Tailwind CSS v4, Web Audio API (`AudioWorklet`, `DynamicsCompressorNode`, gapless `AudioBufferSourceNode` scheduler).
- **Extension (`extension/`):** Planned MV3 Chrome extension.
