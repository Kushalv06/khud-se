# KhudSe (Future Me)

**Try it live:** [khud-se.vercel.app](https://khud-se.vercel.app) · **API status:** [khud-se.onrender.com/api/health](https://khud-se.onrender.com/api/health)

Before you hit "Buy Now" on something you don't really need, your **future self calls you in your own voice** and asks you to pause for a minute.

Built for the **Sarvam AI Year-End Hackathon**.

---

## Why I built this

Most spending apps tell you *after* you already blew the money. And strict blockers just get uninstalled.

When an impulse hits, your long-term goal feels far away and the buy feels urgent right now. So instead of locking your screen, **KhudSe** starts a short 5-turn voice call with an older version of you:

- If you still want it after thinking it through, it unlocks and lets you buy with zero guilt.
- If you realize you'd rather save, it moves the item into a **24-hour Cool-Off Vault** and adds that ₹ amount toward your goal.

---

## Try it in 1 minute

Use headphones if you can (barge-in feels way cleaner).

1. Go to **[khud-se.vercel.app](https://khud-se.vercel.app)**.
2. Click **Try Live Demo**. You get your own private 2-hour guest account with a starter goal (`Laptop Upgrade`, ₹50,000 target). No signup needed.
3. In the checkout box, pick an item (like Biryani or Sneakers) or add your own, and click **Place Order**.
4. Talk to Future You:
   - Try interrupting mid-sentence. It stops right away and listens.
   - Watch the **Awareness Meter** score your answers live (65% to unlock).
   - Click **You're Right, Save ₹X** (or just say you'll skip it) to vault the item.
   - Start another similar call and watch it remember what you said last time.
5. Scroll down to try the rest:
   - **Voice Studio:** Record 12 seconds to clone your own voice (supports 12 Indian languages).
   - **Future You Tone:** Slide from Soft to Tough. It changes how firm the voice is, not the 65% target.
   - **Speak a New Goal:** Say something like *"Save 50,000 for a Japan trip"* instead of typing.
   - **UPI & Receipt Scanner:** Drop a bill PDF, PNG, or JPEG so Future You knows what you actually spent this week.

*(Heads up: Render's free tier sleeps after ~15 minutes of quiet, so the very first click can take 30 to 50 seconds to wake up.)*

---

## How it uses Sarvam AI

All 8 pieces do a real job in the app:

| Feature | Sarvam model / API | What it does here |
|---|---|---|
| **Voice Cloning** | Instant Voice Cloning (Beta) | Clones your voice in memory (nothing saved to disk) and speaks back in 12 Indian languages. |
| **Live Listening** | `saaras:v4` (realtime WS) | Streams your mic with automatic language detection, code-mix support, and tuned VAD (`1100ms` pause). |
| **Voice Brain** | `sarvam-105b-conversations` (plus optional Token Factory `/v2`) | Keeps replies short (1 to 2 sentences), natural, and tagged with `[CALM]`, `[SKEPTICAL]`, or `[URGENT]`. |
| **Fallback Voice** | `bulbul:v4-flash` (WS) | Fast streaming voice if you haven't cloned yours yet. |
| **Awareness Scoring** | `sarvam-prism` (`/v2/systemone`) | Scores 5 yes/no checks (including whether you decided to skip) plus your main excuse in one fast call. |
| **Call Memory** | `embeddinggemma-2` (`/v2/embeddings`) | Saves a vector for each finished call in MongoDB and recalls the top 2 similar past calls in memory. |
| **Voice Goal Setup** | `dictate-v1` (`/v2/dictate`) | Turns casual spoken goals into a clean name and ₹ target. |
| **Receipt Scanning** | Document AI (`sarvam-vision-v1`) | Reads UPI screenshots and bills (PNG, JPEG, PDF) so your last 7 days of spend come up naturally on calls. |

---

## How the call flows

```mermaid
flowchart LR
    Mic["Your Mic (16 kHz)"] --> Proxy["Node WS Server"]
    Proxy --> STT["Saaras v4"]
    STT --> LLM["Sarvam Chat"]
    STT --> Prism["Prism (Score)"]
    STT --> Mem["EmbeddingGemma 2 (Memory)"]
    LLM --> TTS["Cloned Voice or Bulbul v4 Flash"]
    TTS --> Speaker["Live Audio + Eye-Tracking Orb"]
    Prism --> UI["Awareness Meter (65%)"]
    Mem --> UI
```

---

## What's done (and what's next)

- [x] Auth, 1-click private guest demo, and fair rate limits
- [x] In-memory voice cloning + 12-second recorder with countdown and teleprompter
- [x] Full-duplex live call with gapless audio, instant barge-in, and mid-call language switching
- [x] Sarvam Prism 5-check Awareness Meter + "You're Right, Save ₹X" button
- [x] Semantic conversation memory stored in MongoDB (no external vector DB)
- [x] Sarvam Dictate voice goals + Document AI receipt scanner wired into live calls
- [x] Single-page web app with checkout playground, dark glass call overlay, and interactive orb
- [x] Deployed on Render + Vercel
- [ ] Chrome Extension (`extension/`) to pop this up on real checkout pages *(still being built)*
- [ ] Optional `bulbul:v4-pro` reaction clips at the end of a call

---

## Run it on your machine

You need Node 20+, a MongoDB Atlas URI, and a [Sarvam AI API key](https://dashboard.sarvam.ai/).

**1. Backend**

Copy `server/.env.example` to `server/.env` and fill in your keys:
```env
PORT=4000
MONGODB_URI=your_mongodb_atlas_uri
JWT_SECRET=any_long_random_string
SARVAM_API_KEY=your_sarvam_api_key
CLIENT_ORIGIN=http://localhost:5173
```

Optional overrides (if you want to experiment):
```env
DEBATE_CHAT_MODEL=sarvam-105b-conversations
MEMORY_SUMMARY_MODEL=
RATE_LIMIT_EXEMPT_USER_IDS=
```

Start it:
```bash
cd server
npm install
npm run dev
```

**2. Frontend**

```bash
cd web
npm install
npm run dev
```

Open `http://localhost:5173`. (For a deployed backend, set `VITE_API_URL` in `web/.env` without a trailing slash.)

---

## Safety & privacy basics

- Audio clips, screenshots, and PDFs are **never** written to disk (`express.raw` only, no `multer`).
- Guest accounts are isolated per browser, expire in 2 hours, and rotate out after 15 cloned voices so API quota stays safe.
- Limits are generous for testing (5 guest calls / 15 daily signed-up calls, 5 guest / 15 daily receipt scans). You can exempt your own account ID via `RATE_LIMIT_EXEMPT_USER_IDS`.

---

## Stack & folders

- **`server/`:** Express 5, TypeScript, MongoDB (Mongoose), `ws`, Zod, `sarvamai`
- **`web/`:** React 19, Vite, Tailwind CSS v4, Web Audio API (`AudioWorklet`, `AnalyserNode`), HTML5 Canvas
- **`extension/`:** MV3 Chrome Extension (coming soon)
- **Hosting:** Render (API) + Vercel (web)
