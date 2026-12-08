# Doctor Connect API (AI assistant backend)

Fastify + TypeScript service, deployed on Render. Holds every secret key
(Supabase service role, Anthropic). The Expo apps call it with the user's
Supabase login token only.

## Endpoints

| Method | Path | What |
|---|---|---|
| GET | `/health` | Render health check |
| GET | `/ai/languages` | Language list + UI strings for the app |
| POST | `/ai/session` | Start a chat (checks AI consent + daily free limit) |
| POST | `/ai/session/:id/message` | Patient message -> red-flag rules -> Claude -> validated reply |
| POST | `/ai/session/:id/complete` | Final urgency + specialist + summary |
| GET | `/ai/session/:id/clinics?lat=&lng=` | Nearby verified clinics for the specialist |
| POST | `/ai/session/:id/transcribe` | Voice -> text (Sarvam STT). `{ audio_base64, mime_type, duration_ms }` |
| POST | `/ai/session/:id/speak` | An assistant reply of this chat -> audio (Sarvam TTS) |

## Voice (Phase B)

- The patient taps the mic, speaks, and the transcript is put in the text box. They check it and press send, so it goes through `/message` and every safety rule exactly like typed text.
- AI replies have a speaker button; if the patient used the mic, the reply is read aloud automatically.
- `/speak` only reads replies that the assistant actually sent in that chat, so it can't be used as a free TTS service.
- **No `SARVAM_API_KEY` = voice demo mode:** the mic records but fills in a sample answer for the demo script, and replies are read with the phone's own voice (expo-speech). The app shows a "Demo" note.
- **Going live:** set `SARVAM_API_KEY` on Render and redeploy. Nothing else. If Sarvam TTS fails, the app quietly falls back to the phone's voice.
- Voice cost is logged in `ai_usage` (`kind` = `stt` / `tts`) and is included in the admin panel's AI cost.

## Safety rules enforced in code (not just in the prompt)

- `src/safety/redFlags.ts` + `language-packs/*.json`: red-flag keyword rules in every language run on every patient message **before** Claude sees it. A hit, or Claude's own `red_flags`, ends the chat with the emergency screen.
- `src/safety/medicineGuard.ts` + `safety-data/medicines.json`: any medicine name or dose in patient-facing text is rejected. The turn is retried once; if it fails again, a canned safe reply is used.
- `src/safety/mask.ts`: name, phone, email and ID numbers are masked before anything is sent to Claude.
- Prompt: `prompts/health_assistant_v1.md` (versioned; `ai_sessions.prompt_version` records which one was used).

## Adding a language (Bengali, Telugu, ...)

Copy `language-packs/en.json` to e.g. `bn.json`, translate `ui`, `greeting`, `fallback_reply` and `refusal_reply`, and add red-flag phrases. Redeploy. The app shows the new language automatically. `pnpm test` checks that the pack has every UI key and red-flag category.

## Local dev

```bash
cp apps/api/.env.example apps/api/.env     # then fill in the values
pnpm --filter @doctor-connect/api dev      # http://localhost:4000
pnpm --filter @doctor-connect/api test
```

## Render (Web Service)

- Root Directory: *(leave empty = repo root)*
- Build Command: `corepack enable && pnpm install --frozen-lockfile --filter @doctor-connect/api... && pnpm --filter @doctor-connect/api build`
- Start Command: `pnpm --filter @doctor-connect/api start`
- Health Check Path: `/health`
- Environment: every variable in `.env.example` (`PORT` is set by Render automatically).
