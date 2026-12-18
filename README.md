# ChronoAI Backend

REST API for **ChronoAI**, an AI-powered calendar app. Built with **Node.js, Express and TypeScript**, using **Supabase** for authentication and PostgreSQL, and the **Claude API** for natural-language scheduling ("Schedule a meeting with Rahul tomorrow at 3 PM for one hour").

---

## Architecture

```
 Mobile app (React Native + Expo)
   │  1. Signs in with Supabase Auth -> gets an access token (JWT)
   │  2. Calls this API with  Authorization: Bearer <token>
   ▼
 ┌──────────────────────── Express API (/api/v1) ────────────────────────┐
 │ helmet · cors · JSON body limit · rate limit                           │
 │        │                                                               │
 │  requireAuth ── verifies the token with Supabase Auth                  │
 │        │                                                               │
 │  validate (zod) ── rejects bad input with field-level errors           │
 │        │                                                               │
 │  controllers ── HTTP in/out only                                       │
 │        │                                                               │
 │  services ── business rules (end after start, AI draft checks)         │
 │        │                         │                                     │
 │  repositories ── database        ai/ ── Claude API (key stays here)    │
 │        │                         │                                     │
 │  errorHandler ── one consistent JSON error shape                       │
 └────────┼─────────────────────────┼─────────────────────────────────────┘
          ▼                         ▼
   Supabase PostgreSQL         Claude API
   (Row Level Security)        (tool use -> structured JSON)
```

**Layered design:** each layer has one job and talks only to the layer below it. Because services depend on *interfaces* (`EventRepository`, `EventExtractor`) rather than on Supabase or Claude directly, tests can swap in in-memory fakes, and the database or AI provider could be replaced without touching business logic.

**Security in depth:**
- **Token checks.** Every route except `/health` requires a valid Supabase access token.
- **Ownership is enforced twice.** Queries filter by `user_id`, and the database's **Row Level Security** blocks other users' rows even if the API had a bug. The backend calls Supabase *as the user*, never with the all-powerful service-role key.
- **Secrets stay in environment variables.** They're validated at startup (`src/config/env.ts`), and the Claude API key never reaches the phone.
- **HTTP hardening.** `helmet` adds security headers, CORS is restricted, JSON bodies are capped at 100 KB, and rate limits apply: 300 requests per 15 minutes per IP, plus 20 AI requests per minute per user.
- **No internal details leak.** Errors never send stack traces or database messages to clients.

## Folder structure

```
chronoai-backend/
├── src/
│   ├── server.ts            Entry point: loads env, wires real services, starts listening
│   ├── app.ts               Builds the Express app from injected dependencies (testable)
│   ├── config/env.ts        Validates environment variables at startup (fail fast)
│   ├── lib/supabase.ts      Supabase clients + token verifier
│   ├── middleware/          Cross-cutting request handling
│   │   ├── auth.ts          requireAuth: checks "Authorization: Bearer <token>"
│   │   ├── validate.ts      Runs zod schemas on body / query / params
│   │   ├── errorHandler.ts  404 + error -> consistent JSON responses
│   │   └── asyncHandler.ts  Forwards async errors to the error handler
│   ├── schemas/             zod request schemas (the API's input contract)
│   ├── routes/              URL -> middleware -> controller mapping
│   ├── controllers/         HTTP layer: read validated input, call service, send JSON
│   ├── services/            Business logic (events, AI scheduling)
│   ├── repositories/        Data access: interface + Supabase implementation
│   ├── ai/                  Claude integration and AI draft validation
│   │   ├── claudeEventExtractor.ts  Calls Claude with a strict tool schema
│   │   ├── draftSchema.ts           Validates Claude's JSON + the request body
│   │   ├── normalizeDraft.ts        Checks dates/times/durations, builds UTC times
│   │   └── types.ts
│   ├── errors/AppError.ts   Known errors with HTTP status + error code
│   ├── types/               Shared domain types + Express request typing
│   └── utils/               Time-zone and RRULE helpers (no dependencies)
├── supabase/migrations/     SQL: events table, indexes, trigger, RLS policies
├── tests/                   Vitest + Supertest tests with in-memory fakes
├── .env.example             Every variable the server needs (copy to .env)
├── package.json · tsconfig.json · vitest.config.ts
```

## Setup

1. **Install Node.js 20+**, then run:
   ```bash
   npm install
   ```
2. **Create a Supabase project** at supabase.com. In **SQL Editor**, run `supabase/migrations/001_create_events.sql`.
3. **Get a Claude API key** at console.anthropic.com.
4. **Configure.** Copy `.env.example` to `.env` and fill in `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `ANTHROPIC_API_KEY` and `DEFAULT_TIMEZONE`.
5. **Run:**
   ```bash
   npm run dev        # development with auto-reload
   npm test           # run the test suite
   npm run build && npm start   # production
   ```

The server refuses to start, and lists what's wrong, if any variable is missing or invalid.

## API reference

Base URL: `/api/v1`. All endpoints except `/health` need `Authorization: Bearer <Supabase access token>`.
Successful responses look like `{ "data": ... }`. Errors look like `{ "error": { "code", "message", "details?" } }`.

### `GET /health`
**Purpose:** a liveness check for hosting platforms and uptime monitors. No auth.
```json
{ "data": { "status": "ok", "time": "2026-12-03T05:34:00.000Z" } }
```

### `GET /me`
**Purpose:** confirms the token works and returns who is signed in. The app calls it after login.
```json
{ "data": { "id": "uuid", "email": "you@example.com" } }
```

### `GET /events`
**Purpose:** loads the events for a calendar screen (a day, week or month).

| Query | Type | Notes |
|---|---|---|
| `from`, `to` | ISO date-time | Returns events overlapping the range, plus all repeating events (the app expands repeats locally) |
| `category` | `personal` \| `work` \| `other` | Optional filter |
| `limit` | 1–200 | Default 50 |
| `offset` | ≥ 0 | For paging |

```json
{ "data": [ { "id": "...", "title": "Project meeting", "startsAt": "2026-12-04T09:30:00.000Z", ... } ],
  "meta": { "total": 1, "limit": 50, "offset": 0 } }
```

### `GET /events/:id`
**Purpose:** opens one event, for the event details screen. Returns `404` if it doesn't exist **or belongs to someone else**, so nobody can probe for other users' event IDs.

### `POST /events` → `201 Created`
**Purpose:** creates an event, either from the event form or after the user confirms an AI draft.
```json
{
  "title": "Project meeting",
  "startsAt": "2026-12-04T15:00:00+05:30",
  "endsAt": "2026-12-04T16:00:00+05:30",
  "description": "Sprint review",
  "location": "Room 4",
  "allDay": false,
  "timezone": "Asia/Kolkata",
  "category": "work",
  "color": "#3B82F6",
  "recurrenceRule": "FREQ=WEEKLY;BYDAY=MO",
  "reminderMinutes": [15, 60],
  "attendees": ["Rahul"]
}
```
Only `title`, `startsAt` and `endsAt` are required. Times are stored in UTC. `endsAt` must be after `startsAt`, and unknown fields are rejected.

### `PATCH /events/:id`
**Purpose:** edits an event. Send only the fields you're changing. A patch that would put the end before the start is rejected.

### `DELETE /events/:id` → `204 No Content`
**Purpose:** deletes an event.

### `POST /ai/parse-event`
**Purpose:** turns a sentence into a validated event draft. **It never saves anything.**
```json
{ "text": "Schedule a meeting with Rahul tomorrow at 3 PM for one hour", "timezone": "Asia/Kolkata" }
```
Response:
```json
{
  "data": {
    "status": "needs_confirmation",
    "draft": {
      "title": "Meeting with Rahul", "description": "", "location": null,
      "attendees": ["Rahul"], "category": "work", "allDay": false, "timezone": "Asia/Kolkata",
      "date": "2026-12-04", "startTime": "15:00", "endTime": "16:00",
      "startsAt": "2026-12-04T09:30:00.000Z", "endsAt": "2026-12-04T10:30:00.000Z",
      "recurrenceRule": null
    },
    "missingFields": [],
    "questions": [],
    "warnings": [],
    "assumptions": [],
    "eventPayload": { "title": "Meeting with Rahul", "startsAt": "2026-12-04T09:30:00.000Z", "...": "..." },
    "confirm": { "method": "POST", "path": "/api/v1/events" }
  }
}
```
- `status: "needs_confirmation"`: the app shows the draft card. When the user taps **Confirm** (optionally after editing), it sends `eventPayload` to `POST /events`, which validates it again.
- `status: "needs_more_info"`: a title, date or start time is missing or invalid. `missingFields` and `questions` say what to ask the user, and `eventPayload` is `null`.
- `warnings` cover things like a time in the past, an end time that rolls to the next day, or a value the AI got wrong. `assumptions` cover things like "No end time or duration was given, so it is set to 1 hour."

| Error | When |
|---|---|
| `400 VALIDATION_ERROR` | Empty or over-500-character text, unknown field, invalid time zone |
| `422 NOT_A_SCHEDULING_REQUEST` | The text isn't about scheduling ("What's the capital of France?") |
| `502 AI_INVALID_RESPONSE` / `AI_UNAVAILABLE` | Claude returned a bad shape or couldn't be reached |
| `503 AI_BUSY` | Claude rate-limited the request |
| `429 RATE_LIMITED` | More than 20 AI requests per minute |

### Common errors (all endpoints)
| Status | Code | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Field-level problems in `details: [{ path, message }]` |
| 400 | `INVALID_JSON` | The body isn't valid JSON |
| 401 | `UNAUTHORIZED` | Missing, malformed, invalid or expired token |
| 404 | `NOT_FOUND` | Unknown route, or an event that isn't yours |
| 413 | `PAYLOAD_TOO_LARGE` | The body is over 100 KB |
| 500 | `INTERNAL_ERROR` / `DATABASE_ERROR` | Something unexpected happened (details are logged on the server only) |

## How the AI scheduling works

1. **The app sends the sentence** and the user's time zone to `/ai/parse-event`.
2. **The server sends Claude** the current local date and time (so "tomorrow" resolves correctly) and a `create_event_draft` tool with a **strict JSON schema**, using `tool_choice: auto` with `strict: true` so the input always matches the schema. Missing details must be `null`, never invented.
3. **The JSON is validated** with zod. A wrong shape returns a 502 instead of crashing.
4. **`normalizeDraft` checks every value.** It catches impossible dates (Feb 30) and times (25:00), defaults the duration, rolls events past midnight into the next day, flags past times, validates repeat rules, cleans attendees, and converts local times to exact UTC instants (daylight saving included).
5. **The complete draft is checked** against the same schema as `POST /events`.
6. **Nothing is saved until the user confirms.** The API key stays on the server in `ANTHROPIC_API_KEY`.

The default model is `claude-haiku-5-5`, Anthropic's fastest and cheapest model, which suits extraction. Change it with `ANTHROPIC_MODEL`.

## Tests

`npm test` runs Vitest + Supertest against the real Express app, with **in-memory fakes** for Supabase and Claude, so the tests are fast, free and offline:

| File | Covers |
|---|---|
| `tests/health-auth.test.ts` | Health check, security headers, missing/invalid tokens, `/me`, JSON 404 |
| `tests/events.test.ts` | Full CRUD, UTC storage, defaults, validation cases, date-range and category filters, paging, user isolation, patch time checks, invalid JSON |
| `tests/ai.test.ts` | Complete draft → confirmation → save flow, nothing saved before confirmation, missing info, invalid AI values, past times, non-scheduling text (422), bad AI output (502), input limits |
| `tests/normalizeDraft.test.ts` | Time-zone conversion incl. daylight saving, date/time validation, durations, midnight rollover, all-day events, repeat rules, attendee clean-up |

## Notes

- **The Claude SDK is listed as `"latest"`.** After `npm install`, pin it to the installed version (check `package-lock.json`) for reproducible builds.
- **Repeating events** are stored once with an RRULE. The mobile app expands them into individual occurrences for display.
