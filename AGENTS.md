# Future Me

Project: "Future Me" - live two-way voice debate app (Sarvam AI Hackathon) with Express TS backend (`server/`), React Vite Tailwind dashboard (`web/`), and MV3 Chrome Extension (`extension/`).

## Exact Commands
- Backend dev: `cd server && npm run dev`
- Backend typecheck: `cd server && npx tsc --noEmit`
- Web dev: `cd web && npm run dev`
- Web typecheck: `cd web && npx tsc --noEmit`

## Always
- Check `.agents/skills/` (especially Sarvam skills) or Context7 before writing unfamiliar API calls.
- Validate external REST/WS inputs with Zod; use `unknown` instead of `any`.
- Run `tsc --noEmit` after edits and verify errors are fixed before replying.

## Never
- Install `multer` or write audio clips to disk (use `express.raw` for one-shot WAV and WebSockets for live audio).
- Pass Romanized Indic text to Sarvam Voice Cloning (use `en-IN` or native Indic script).
- Read, log, or commit `.env` files or API keys.
- Edit `dist/`, lockfiles, or weaken tests to pass.

