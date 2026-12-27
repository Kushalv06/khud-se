# KhudSe

**Try it live:** [khud-se.vercel.app](https://khud-se.vercel.app) · **API status:** [khud-se.onrender.com/api/health](https://khud-se.onrender.com/api/health)

Before you hit "Buy Now" on something you might regret tomorrow, **your own inner voice calls you** in your cloned voice and gives you a moment to think.

Built for the **Sarvam AI Year-End Hackathon**.

---

## Why I built this

Most spending apps only lecture you *after* the money is gone. And strict blockers just get uninstalled the next time you crave late-night biryani.

When an impulse hits, your real savings goal feels far away and the buy feels urgent right now. Instead of locking your screen, **KhudSe** starts a short, honest live voice call with yourself:

- If you actually need it and think it through, it unlocks so you can buy guilt-free.
- If you realize it's just an urge, you tap **Save ₹X** (or hang up and cool off), and it tucks the item into your **24-hour Cool-Off Vault** while adding that amount toward your goal.

---

## Try it in 1 minute

Headphones help a lot (interrupting mid-sentence feels way smoother).

1. Open **[khud-se.vercel.app](https://khud-se.vercel.app)**.
2. Click **Try Live Demo**. You get a private 2-hour guest account with a starter goal (`Laptop Upgrade`, ₹50,000 target). No signup required.
3. In the **Live Demo** checkout frame, pick an item (Biryani, Sneakers, Earbuds) or enter a custom item, then click **Place Order**.
4. Talk out loud:
   - Interrupt anytime. It stops speaking right away and listens.
   - Speak naturally across **12 Indian languages** (or mix English with Hindi, Kannada, Tamil, Telugu, and more). It detects the switch mid-call.
   - Watch the **live energy line** pulse with both voices and the **4 liquid blobs** (**Goal**, **Pause**, **Reason**, **Open**) fill up as you talk. Progress only moves forward, never jumps wildly above 85%, and takes more than 2 turns to unlock.
   - Hit **Save ₹X** whenever you decide to skip it.
5. Explore the rest of the page:
   - **UI Language Switcher:** Flip the floating top pill navbar between English, हिन्दी, ಕನ್ನಡ, தமிழ், and తెలుగు instantly.
   - **Voice Studio:** Record 12 seconds to clone your own voice in memory.
   - **Inner Voice Tone:** Slide from Soft to Tough. It changes how blunt the voice feels, while keeping the unlock bar fair at 65%.
   - **Speak a New Goal:** Say *"Save 50,000 for a Japan trip"* instead of typing.
   - **UPI & Receipt Scanner:** Drop a bill PDF, PNG, or JPEG so your inner voice knows what you really spent over the last 7 days.

*(Heads up: Render's free tier sleeps after ~15 minutes of inactivity, so the very first click can take 30 to 50 seconds to wake up.)*

---

## What's working right now

- [x] **Landing page redesign:** Floating dark pill navbar that shrinks on scroll, 5-language UI switcher, warm tinted feature stages, and Framer Motion scroll choreography.
- [x] **Hero interactive simulation:** Real studio-lit WebP product assets (pre-decoded and immutably cached, ~73 KB total), ref-tracked cursor clicks, and a single cursor-tracking glass orb that smoothly glides from the top-right edge into the call overlay.
- [x] **Clean live call overlay:** While talking, the orb locks its gaze straight at you instead of chasing your mouse. No developer-style score card: just a cardless voice-reactive energy line, 4 rising-liquid blobs, wide laptop captions, and a roomy conversation drawer.
- [x] **Full-duplex voice debate:** Gapless 24 kHz audio playback, audio-synced word-by-word captions, instant barge-in, and automatic mid-call language/code-mix switching.
- [x] **Fair, monotonic pacing:** Sarvam Prism scores awareness live; scores never dip backwards, never spike straight past 85%, and require at least 3 turns before unlocking.
- [x] **Zero-latency background memory:** Semantic recall runs in the background so replies stay fast. Matched past calls arrive smoothly for the next turn, with humanized outcomes (*unlocked, may have bought it* vs *vaulted, skipped & saved*) and optional, unforced callouts.
- [x] **Voice cloning, goals & receipts:** In-memory 12-second voice cloning, Sarvam Dictate voice goals, and Document AI UPI/bill scanning wired into calls.
- [x] **Auth & rate limits:** 7-day JWT tokens for signed-in users (`POST /register` and `POST /login`), private 2-hour guest sessions, and sliding-window protections.
- [ ] **MV3 Chrome Extension (`extension/`):** **In progress.** The first working build is in `extension/` (universal checkout detector, Shadow DOM pause sheet, inline floating iframe call overlay, token sync, and site ignore toggle). It is actively being tested and polished across real shopping/food sites before shipping a downloadable `.zip`.
- [ ] **Optional end-of-call reactions:** Short `bulbul:v4-pro` voice stingers on vault/unlock verdicts.

---

## How it uses Sarvam AI

| Feature | Sarvam model / API | What it does here |
|---|---|---|
| **Voice Cloning** | Instant Voice Cloning (Beta) | Clones your voice in memory (never written to disk) and speaks across 12 Indian languages. |
| **Live Listening** | `saaras:v4` (realtime WS) | Streams 16 kHz mic audio with auto language detection, code-mix handling, and tuned VAD (`850ms` pause). |
| **Voice Brain** | `sarvam-105b-conversations` (optional Token Factory `/v2`) | Keeps replies crisp, creative, and natural with `[CALM]`, `[SKEPTICAL]`, or `[URGENT]` mood tags. |
| **Fallback Voice** | `bulbul:v4-flash` (WS) | Fast streaming voice whenever you haven't cloned your own yet. |
| **Awareness Scoring** | `sarvam-prism` (`/v2/systemone`) | Evaluates 5 yes/no checks (including whether you decided to skip) plus excuse type in one fast call. |
| **Call Memory** | `embeddinggemma-2` (`/v2/embeddings`) | Stores vectors in MongoDB and recalls top similar past calls in the background without delaying replies. |
| **Voice Goal Setup** | `dictate-v1` (`/v2/dictate`) | Turns casual spoken goals into a clean name and ₹ target. |
| **Receipt Scanning** | Document AI (`sarvam-vision-v1`) | Reads UPI screenshots and bills (PNG, JPEG, PDF) so your real 7-day spend feeds into live calls. |
| **UI Translation CLI** | `mayura:v1` (`server/scripts/translate-ui.ts`) | Optional helper script to regenerate natural colloquial translations for future UI updates. |

---

## How a live call flows

```mermaid
flowchart LR
    Mic["Your Mic (16 kHz)"] --> Proxy["Node WS Server"]
    Proxy --> STT["Saaras v4"]
    STT --> LLM["Sarvam Chat"]
    STT --> Prism["Prism (Paced Score)"]
    STT --> Mem["EmbeddingGemma 2 (Background)"]
    LLM --> TTS["Cloned Voice or Bulbul v4 Flash"]
    TTS --> Speaker["Live Audio + Centered Orb"]
    Prism --> UI["Energy Line + 4 Liquid Blobs"]
    Mem --> LLM
```

---

## Chrome Extension (`extension/`) - In Progress

The extension lives in `extension/` and works on **any shopping or food-ordering site by default** (`<all_urls>`, no site lock-in and zero manual typing):

- Detects checkout intent buttons (`Buy Now`, `Place Order`, `Proceed to Pay`, etc.) and ranks nearby `₹` / `Rs.` / `INR` labels so it grabs the payable total instead of crossed-out MRPs.
- Mounts an isolated Shadow DOM pause sheet over the page, then opens a floating inline call frame (`?embed=1`) right over checkout (with a safe fallback call window if a strict site blocks external iframes).
- Syncs your KhudSe login token locally via `chrome.storage.local` (never passed in URLs).
- Includes a minimal toolbar popup with global pause, per-site ignore toggle, and a **Production / Local Dev** switch.

Want to test it locally right now? Open `chrome://extensions`, turn **Developer mode** ON, click **Load unpacked**, and pick `extension/`. It is still being tested across sites before a public release.

---

## Run it locally

You'll need Node 20+, a MongoDB Atlas URI, and a [Sarvam AI API key](https://dashboard.sarvam.ai/).

**1. Backend**

Copy `server/.env.example` to `server/.env` and fill in your values:
```env
PORT=4000
MONGODB_URI=your_mongodb_atlas_uri
JWT_SECRET=any_long_random_string
SARVAM_API_KEY=your_sarvam_api_key
CLIENT_ORIGIN=http://localhost:5173
```

Optional overrides:
```env
DEBATE_CHAT_MODEL=sarvam-105b-conversations
MEMORY_SUMMARY_MODEL=
RATE_LIMIT_EXEMPT_USER_IDS=
```

Start the server:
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

Open `http://localhost:5173`. (When pointing at a deployed backend, set `VITE_API_URL` in `web/.env` without a trailing slash.)

---

## Safety & privacy basics

- Audio clips, receipt screenshots, and PDFs are **never** written to disk (`express.raw` and WebSockets only, no `multer`).
- Guest accounts expire in 2 hours and stay isolated per browser so demo quota stays fair.
- Signed-in accounts get 7-day JWTs. Rate limits are generous for testing (you can exempt your own user ID via `RATE_LIMIT_EXEMPT_USER_IDS`).

---

## Stack & folders

- **`server/`:** Express 5, TypeScript, MongoDB (Mongoose), `ws`, Zod, `sarvamai`
- **`web/`:** React 19, Vite, Tailwind CSS v4, Framer Motion, Web Audio API (`AudioWorklet`, `AnalyserNode`), HTML5 Canvas
- **`extension/`:** MV3 Chrome Extension (Shadow DOM pause sheet, inline call iframe, universal DOM extractor) - *in progress*
- **Hosting:** Render (API) + Vercel (web)
