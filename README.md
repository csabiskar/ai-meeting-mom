# Real-Time AI Meeting Minutes Module (HRMS)

## 1. Overview

An HRMS-style Meeting Minutes (MoM) module with strict Role-Based Access Control (RBAC), live speech-to-text transcription with speaker diarization, and AI-generated structured meeting minutes. An Organizer schedules and runs live meetings by streaming microphone audio from the browser through a Node.js/Socket.IO proxy to AssemblyAI, while invited Participants watch live speaker-attributed transcripts in real time. When the meeting ends, the backend sends the diarized transcript to Groq to generate structured minutes (summary, key discussion points, decisions, and action items), which the Organizer can edit and finalize before Participants view them and mark their own action items Done.

### Must-Have Checklist
- [x] Three roles (`admin`, `organizer`, `participant`) enforced in Express middleware and Socket.IO
- [x] JWT authentication (`POST /api/auth/login`, `GET /api/auth/me`) and Admin user management (`POST/GET /api/users`)
- [x] Meeting scheduling, listing, membership access control, and Admin deletion
- [x] Live audio capture via `AudioWorklet` (16kHz mono PCM16, 50ms chunks) over Socket.IO
- [x] Streaming STT proxy with real-time speaker labels, live partial-to-final replacement, and live speaker mapping
- [x] Groq MoM generation in JSON mode validated with Zod (+ 1 automatic retry)
- [x] Organizer MoM editing & finalization; Participant access gated until finalized; owner-only action-item `Done` toggle
- [x] Error handling: mic permission denied, WebSocket disconnect/reconnect, STT drop/reconnect with turn offsets, no-speech skip, invalid JSON/429 handling
- [x] Seed script (`admin`, `organizer`, `participant`) and comprehensive automated tests

### Extra Hardening / Bonus Safeguards Included
- `STT_PROVIDER=mock` mode for offline demos and automated tests without spending API credits
- Organizer disconnect grace timer (`ORGANIZER_GRACE_SECONDS`) that auto-ends orphaned live meetings
- Startup recovery marking interrupted `Live` / `Generating MoM` meetings as `Failed` after server restarts
- `GET /api/meetings/:id/transcript` endpoint and living-documentation RBAC matrix test suite (`server/tests/rbac-matrix.test.js`)
- Live speaking indicator (`useActiveSpeaker` highlight rings on mapped participant tiles and unmapped voice tiles)
- PDF export of minutes via browser print (`Export PDF` button using the browser's **"Save as PDF"** dialog with `@media print` styling, no third-party PDF library)
- Admin meeting scheduling on behalf of an Organizer (`organizerId` assignment without granting organizer live controls — deliberate extension of the brief)
- Meet-style UI with dark live stage, Lobby mic check, and `npm run check:env -- --live` preflight verifier

---

## 2. Tech Stack

- **Frontend:** React 19 (Vite 6), React Router, Tailwind CSS v4, `lucide-react`, Web Audio `AudioWorklet`, `socket.io-client`
- **Backend:** Node.js (ES modules), Express 4, Socket.IO 4, `ws`, Mongoose 8, Zod, `bcryptjs`, `jsonwebtoken`, `helmet`, `cors`, `express-rate-limit`
- **Database:** MongoDB (local or Atlas; `mongodb-memory-server` for automated tests)
- **Speech-to-Text:** AssemblyAI Streaming v3 (`assemblyai-stt-3-7-realtime`) + built-in `mock` provider
- **LLM:** Groq Chat Completions API (`openai/gpt-oss-120b` default, configurable via `GROQ_MODEL`)

---

## 3. Architecture

### Component Diagram

```mermaid
flowchart LR
  Browser["React + Vite Client (AudioWorklet + Socket.IO)"] -->|"REST + JWT / Socket.IO (PCM16 chunks)"| Server["Node.js + Express + Socket.IO"]
  Server -->|"Mongoose"| DB["MongoDB (Users, Meetings, Segments, MoMs)"]
  Server -->|"WebSocket + API Key"| AAI["AssemblyAI Streaming v3"]
  Server -->|"HTTPS fetch + API Key"| Groq["Groq Chat Completions"]
```

### Live Meeting Sequence Diagram

```mermaid
sequenceDiagram
  participant Org as Organizer Browser
  participant API as Backend (Express + Socket.IO)
  participant AAI as AssemblyAI Streaming v3
  participant Part as Participant Browser
  participant Groq as Groq LLM

  Org->>API: meeting:join (JWT + DB membership check)
  Part->>API: meeting:join (JWT + DB membership check)
  Org->>Org: Request mic permission (AudioWorklet)
  Org->>API: meeting:start
  API->>AAI: Open WS (Authorization header)
  API-->>Org: meeting:status (Live)
  API-->>Part: meeting:status (Live)

  loop While Live
    Org->>API: audio:chunk (16kHz PCM16, 50ms)
    API->>AAI: Forward binary PCM frame
    AAI-->>API: Turn (end_of_turn=false)
    API-->>Part: transcript:partial
    AAI-->>API: Turn (end_of_turn=true, speaker_label)
    API-->>Part: transcript:final (saved to MongoDB)
  end

  Org->>API: meeting:end
  API->>AAI: Terminate & flush in-flight writes
  API->>Groq: Generate JSON MoM
  Groq-->>API: Validated MoM JSON
  API-->>Org: meeting:status (Completed)
  API-->>Part: meeting:status (Completed)
  Org->>API: PUT /mom & POST /mom/finalize
  API-->>Part: mom:finalized
  Part->>API: GET /mom & PATCH /action-items/:itemId
```

---

## 4. Meeting Status State Machine

```mermaid
stateDiagram-v2
  [*] --> Scheduled
  Scheduled --> Live : "Organizer starts meeting"
  Live --> GeneratingMoM : "Organizer ends or grace timer fires"
  GeneratingMoM --> Completed : "MoM saved or no speech detected"
  GeneratingMoM --> Failed : "Groq HTTP error, invalid JSON after retry, or server restart"
  Completed --> GeneratingMoM : "Organizer regenerates before finalize"
  Failed --> GeneratingMoM : "Organizer retries generation"
```

---

## 5. Setup

### Prerequisites
- **Node.js:** v20+ (tested on Node v24)
- **MongoDB:** Local MongoDB instance or a MongoDB Atlas connection string

### Installation

```bash
cd server && npm ci
cd ../client && npm ci
```

### Environment Variables

Create `server/.env` from `server/.env.example`:

| Variable | Side | Required | Default | Purpose |
|---|---|---|---|---|
| `PORT` | Server | No | `5000` | HTTP and Socket.IO port |
| `CLIENT_ORIGIN` | Server | No | `http://localhost:5173` | Allowed CORS origin for Express & Socket.IO |
| `MONGODB_URI` | Server | Yes | — | MongoDB connection URI |
| `JWT_SECRET` | Server | Yes | — | Signing secret (min 32 characters recommended; 16 minimum) |
| `JWT_EXPIRES_IN` | Server | No | `4h` | JWT lifetime |
| `STT_PROVIDER` | Server | No | `mock` | `mock` (timer script) or `assemblyai` (real streaming) |
| `ORGANIZER_GRACE_SECONDS` | Server | No | `60` | Grace window before auto-ending after organizer disconnect |
| `ASSEMBLYAI_API_KEY` | Server | When `STT_PROVIDER=assemblyai` | `""` | AssemblyAI API key (never sent to browser) |
| `ASSEMBLYAI_WS_URL` | Server | No | `wss://streaming.assemblyai.com/v3/ws` | AssemblyAI streaming WebSocket endpoint |
| `STT_END_TIMEOUT_MS` | Server | No | `5000` | Max wait for `Termination` frame on meeting end |
| `GROQ_API_KEY` | Server | When `NODE_ENV!=test` | `""` | Groq API key (never sent to browser) |
| `GROQ_MODEL` | Server | No | `openai/gpt-oss-120b` | Groq chat model ID |
| `MAX_TRANSCRIPT_CHARS` | Server | No | `40000` | Threshold before chunk-summarizing long transcripts |
| `VITE_API_URL` | Client | No | `http://localhost:5000` | Backend base URL (optional `client/.env`) |

### Seed & Run

```bash
# Terminal 1 (from server/)
npm run seed
npm run dev

# Terminal 2 (from client/)
npm run dev
```

> **Microphone requirement:** Browser `navigator.mediaDevices.getUserMedia` only works on `http://localhost` (or `127.0.0.1`) or over **HTTPS**. Plain HTTP on a LAN IP will block microphone access.

---

## 6. Seeded Logins

| Role | Email | Password |
|---|---|---|
| Admin | `admin@hrms.local` | `Admin@123` |
| Organizer | `organizer@hrms.local` | `Organizer@123` |
| Participant | `participant@hrms.local` | `Participant@123` |

---

## 7. RBAC Matrix

All authorization is enforced on the backend via Express middleware (`authenticate`, `authorizeRoles`, `loadMeeting`, `requireMeetingAccess`, `requireMeetingOrganizer`) and Socket.IO checks (`io.use`, DB-backed `canAccessMeeting` on every `meeting:join`, and in-memory `organizerId` verification on `audio:chunk`). **Admins can view and join any meeting room (read-only live view).**

### REST Endpoints

| Method & Endpoint | Admin | Meeting Organizer | Invited Participant | Uninvited / Other Org | Anonymous |
|---|---|---|---|---|---|
| `GET /api/health` | `200` | `200` | `200` | `200` | `200` |
| `POST /api/auth/login` | `200` | `200` | `200` | `200` | `200` (with creds) |
| `GET /api/auth/me` | `200` | `200` | `200` | `200` | `401` |
| `POST /api/users` | `201` | `403` | `403` | `403` | `401` |
| `GET /api/users` | `200` (full) | `200` (`_id, name` participants) | `403` | `403` | `401` |
| `POST /api/meetings` | `201` (with `organizerId`) | `201` (own `organizerId` / omitted) | `403` | `403` | `401` |
| `GET /api/meetings` | `200` (all) | `200` (own) | `200` (invited) | `200` (empty/own) | `401` |
| `GET /api/meetings/:id` | `200` | `200` | `200` | `403` | `401` |
| `GET /api/meetings/:id/transcript` | `200` | `200` | `200` | `403` | `401` |
| `DELETE /api/meetings/:id` | `200` | `403` | `403` | `403` | `401` |
| `PATCH /api/meetings/:id/speakers` | `403` | `200` | `403` | `403` | `401` |
| `GET /api/meetings/:id/mom` | `200` | `200` | `403` draft / `200` finalized | `403` | `401` |
| `PUT /api/meetings/:id/mom` | `403` | `200` (`409` if finalized) | `403` | `403` | `401` |
| `POST /api/meetings/:id/mom/generate` | `403` | `202` (`409` if finalized) | `403` | `403` | `401` |
| `POST /api/meetings/:id/mom/finalize` | `403` | `200` (`409` if finalized) | `403` | `403` | `401` |
| `PATCH /api/meetings/:id/mom/action-items/:itemId` | `403` unless owner | `403` unless owner | `200` if finalized & owner | `403` | `401` |

> **Admin scheduling rule (deliberate extension of the brief):** Admins can call `POST /api/meetings` with an `organizerId` belonging to a user with role `organizer`. The Admin never becomes the meeting's organizer — all live controls (`meeting:start`, `meeting:end`, `meeting:map-speaker`), `PATCH /speakers`, `PUT /mom`, `POST /mom/generate`, and `POST /mom/finalize` remain strictly restricted to the chosen Organizer.

### Socket.IO Events

| Event | Direction | Who May Emit / Receive |
|---|---|---|
| Handshake (`auth.token`) | Client -> Server | Any user with a valid JWT (`getUserFromToken`) |
| `meeting:join` | Client -> Server | Admin, meeting's Organizer, or invited Participant (`FORBIDDEN` otherwise) |
| `meeting:leave` | Client -> Server | Any authenticated socket |
| `meeting:start` | Client -> Server | Meeting's Organizer only (`Scheduled` -> `Live`) |
| `audio:chunk` | Client -> Server | Meeting's Organizer only while session is active (`<= 64KB` binary) |
| `meeting:map-speaker` | Client -> Server | Meeting's Organizer only |
| `meeting:end` | Client -> Server | Meeting's Organizer only (`Live` -> `Generating MoM` -> `Completed`/`Failed`) |
| `meeting:state` | Server -> Client | Joining socket on `meeting:join` / reconnect |
| `meeting:status` | Server -> Room | Broadcast status updates (never includes MoM content) |
| `transcript:partial` / `transcript:final` | Server -> Room | Broadcast live speech turns to room members |
| `meeting:speakers-updated` | Server -> Room | Broadcast updated `speakerMap` |
| `meeting:notice` / `stt:error` | Server -> Room | Disconnect grace notice and STT recoverable/fatal alerts |
| `mom:finalized` | Server -> Room | Signals participants to fetch finalized MoM over REST |
| `meeting:error` | Server -> Client | Emitting socket (`FORBIDDEN`, `INVALID_STATE`, `VALIDATION_ERROR`, etc.) |

---

## 8. How to Test

### Automated Test Suite (No External Network or API Credits Required)

```bash
cd server && npm test
```

Runs `phase1.test.js`, `phase2.test.js`, `phase3.test.js`, `phase3b.test.js`, `phase4.test.js`, and `rbac-matrix.test.js` sequentially (`--test-concurrency=1`) against an in-memory MongoDB server (`mongodb-memory-server`), a local `ws` fake AssemblyAI server, and stubbed Groq HTTP responses.

> **First-run test note:** The first `npm test` downloads a ~66 MB MongoDB binary for `mongodb-memory-server` (cached under `~/.cache/mongodb-binaries` afterwards). If you already have `mongod` installed locally, you can skip the download by setting `MONGOMS_SYSTEM_BINARY=/path/to/mongod`.

### Mock STT Mode (Demo Without AssemblyAI Credits)
Set `STT_PROVIDER=mock` and a real `GROQ_API_KEY` in `server/.env`. Clicking **Start Meeting** streams a timed 2-speaker mock script with word-by-word partials and finalized turns, allowing full speaker mapping and Groq MoM testing without a microphone.

### Real STT Mode (Live Microphone / Podcast Test)
Set `STT_PROVIDER=assemblyai` along with `ASSEMBLYAI_API_KEY` and `GROQ_API_KEY` in `server/.env`. Open `http://localhost:5173`, sign in as Organizer, open a meeting room, and play a two-speaker podcast near the laptop microphone after clicking **Start Meeting**.

---

## 9. Provider Choices and Why

- **Speech-to-Text — AssemblyAI Streaming v3 (`assemblyai-stt-3-7-realtime`):** Supports native real-time speaker diarization (`speaker_labels=true`), formatted turn-based transcripts, and `turn_order` tracking over a single WebSocket. Audio is captured at 16kHz PCM16 via `AudioWorklet` and proxied through our backend WebSocket so `ASSEMBLYAI_API_KEY` never touches the browser.
- **LLM — Groq (`GROQ_MODEL`, default `openai/gpt-oss-120b`):** Groq's `llama-3.3-70b-versatile` was retired in August 2026, so the model is configurable via `GROQ_MODEL`. We call Groq's OpenAI-compatible `/chat/completions` endpoint with `response_format: { type: "json_object" }`, `temperature: 0.2`, strict Zod validation (`llmMomSchema`), and one automatic retry with the validation error appended.

---

## 10. Error Handling

- **Microphone permission denied / missing:** Caught in `useAudioCapture` before `meeting:start` is emitted; shows a clear actionable banner and keeps the meeting `Scheduled`.
- **WebSocket disconnect:** `useSocket` shows a `ConnectionBanner` (`Reconnecting...` / `Disconnected`), drops live audio chunks via `socket.volatile.emit` instead of queuing stale audio, and auto-rejoins via `meeting:join` on reconnect.
- **Organizer disconnect while Live:** Server waits `ORGANIZER_GRACE_SECONDS` before auto-ending the meeting; if the organizer rejoins in time, the timer is cancelled.
- **STT connection drop:** Emits `stt:error` (`recoverable: true`), queues up to 2s of audio, and retries up to 2 times using `turnOffset` (`highestTurnOrder + 1`) so turns never collide. If retries fail, `recoverable: false` notifies the room while keeping the meeting `Live` so captured turns can still be saved on End.
- **No speech detected:** If zero final segments were saved when ending, Groq is skipped and the UI shows `"No speech was detected, so no minutes were generated."`
- **Invalid LLM JSON or Groq rate limits (`429`):** Retries once on invalid JSON/Zod errors; transitions to `Failed` with a safe generic `failureReason` and an Organizer **Retry generation** button.

---

## 11. Security Notes

- **API keys server-only:** `ASSEMBLYAI_API_KEY` and `GROQ_API_KEY` never leave `server/.env` and are scrubbed from error messages.
- **HTTP & WebSocket hardening:** `helmet()`, strict `CLIENT_ORIGIN` CORS on Express and Socket.IO, `1mb` JSON body cap, `express-rate-limit` on `/api/auth/login`, `bcryptjs` (12 rounds), and short-lived JWTs (`4h`) re-verified against MongoDB on every HTTP request and socket handshake.
- **Input & injection safety:** All REST bodies and Socket.IO payloads are validated with Zod (strict string/ObjectId checks reject `$gt` operator payloads); production 5xx errors return generic messages without stack traces.
- **Draft MoM protection:** Socket broadcasts carry status only (never MoM content); `GET /mom` returns `403` to participants until finalized.

---

## 12. Known Limitations

- **Audio-only & single microphone:** The app is audio-only (no video or screen sharing). Only the Organizer's microphone is captured, so remote participants must be audible through it (e.g., speakerphone or system audio loopback).
- **Speaking indicator requires mapping:** The active speaker highlight ring on participant tiles comes from the diarization speaker label and appears on a person's tile only after the Organizer maps that speaker label to them.
- **Beta real-time diarization:** Early turns in a session can occasionally be assigned to the wrong speaker, simultaneous overlapping speech is attributed to one speaker, and utterances shorter than ~1 second arrive as `"PENDING"` (displayed as `Unknown` and hidden from Speaker Mapping).
- **Single-instance in-memory state:** Active STT WebSocket sessions and organizer disconnect timers live in Node.js process memory (`Map`), so horizontal scaling would require external coordination.
- **JWT in `localStorage`:** Convenient for a SPA take-home assignment, though HttpOnly cookies would be preferred against XSS in production.
- **Free-tier API limits:** AssemblyAI concurrent stream limits and Groq token/RPM limits apply; transcripts over `MAX_TRANSCRIPT_CHARS` trigger extra chunk-summary requests.
- **No raw audio storage:** Audio frames are streamed straight to STT and never persisted to disk or object storage.
- **Features not implemented:** Audio recording/playback, recorded-file upload, a standalone action items dashboard, an audit log, and transcript search were not implemented.
- **PDF export uses browser print:** Clicking **Export PDF** opens the browser's print dialog (**Save as PDF**) with a print stylesheet (`@media print`) rather than server-side PDF rendering.

---

## 13. Screens

*Run both dev servers locally (`npm run dev` in `server` and `client`) to preview the Login, Dashboard, Lobby, Dark Live Room, and Post-Meeting Minutes views.*

---

## 14. How I Used AI Tools

This project was built with AI coding assistance for scaffolding, test generation, and iterative refactoring. Every file, middleware chain, socket event, and failure-handling path was reviewed line-by-line against official AssemblyAI and Groq specifications and verified with automated integration tests.
