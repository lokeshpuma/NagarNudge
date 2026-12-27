# NagarNudge

**Report a civic problem once — and make sure it doesn't disappear.**

Most civic reporting apps stop the moment a complaint is submitted. NagarNudge focuses on what happens _after_: routing to the right desk using real database rules, tracking everything on a public map and append-only timeline, escalating overdue issues with a policy-checked follow-up agent, and challenging unverified "resolved" claims using before/after evidence.

> **Demo disclaimer:** NagarNudge ships configured for a demo city (`bengaluru-demo`). It is **not** connected to, endorsed by, or submitting complaints to BBMP or any official government portal. Email actions open your device's mail app using a prefilled `mailto:` draft only—nothing is sent automatically.

---

## Why It's Useful

- **Fast, account-free reporting:** Citizens don't have to fill out a registration form. A lazy anonymous session is created only when they upload a report, click **Me too**, or verify a fix.
- **No hallucinated departments:** AI only _suggests_ issue category, severity, and visible hazards. The actual department and SLA deadline always come from Postgres routing tables.
- **Privacy-first photos:** Images are resized and stripped of EXIF metadata right in the browser before upload, with an optional manual blur tool. Drafts stay private until the user confirms submission.
- **Follow-up that actually runs:** Overdue complaints are claimed atomically (`FOR UPDATE SKIP LOCKED`) and escalated one level at a time (Level 1 → Level 2 → Level 3) under deterministic policy rules—even if the AI quota is exhausted.
- **Claimed ≠ Verified:** Marking an issue resolved requires an after-photo and sets it to `resolved_claimed`. A weak/unchanged repair can automatically reopen, and a plausible fix still needs **citizen confirmation** to become `verified`.

---

## How It Works

```text
1. Photo + Location ──► Browser strips EXIF, compresses image, optional blur.
                        User taps "Use my location" or drags the map pin.
        │
2. Classify & Check ──► Server sends photo to Gemini (or falls back to manual entry).
                        PostGIS checks nearby open issues within 50 m for duplicates.
        │
3. Route & Draft    ──► Postgres routing table picks the desk (Ward → City → Fallback).
                        Deadline is computed + English/Kannada complaint draft prepared.
        │
4. File & Track     ──► Reviewed photo moves to public issue-media bucket.
                        Public code (NN-000101), map pin, and append-only timeline go live.
        │
5. Follow-up Agent  ──► Scheduled or manual tick claims overdue cases safely.
                        Policy engine enforces grace periods, max L3, and idempotency.
        │
6. Verify Repair    ──► Authority uploads an after-photo (→ resolved_claimed).
                        Before/after check flags not_fixed (reopens) or fixed (needs
                        citizen confirmation → verified).
```

---

## Architecture & Deployment Model

NagarNudge is a **single full-stack Next.js 16 (App Router) application**—both the React UI and the `/api/v1/*` backend API live in one repo.

- **Frontend + Backend hosting:** **Vercel** (free Hobby tier). There is **no separate backend server** to deploy on Render.
- **Database, Auth, Storage & Realtime:** **Supabase** (free tier — Postgres + PostGIS + Anonymous Auth + Storage buckets + Realtime + optional `pg_cron`).
- **AI Vision & Follow-up:** **Google Gemini Developer API** via `@google/genai` (free tier — default model `gemini-3.5-flash-lite`, configurable, full manual fallback when unconfigured or rate-limited).
- **Maps:** **MapLibre GL JS** + **OpenFreeMap** public vector tiles (`positron` for light mode, `dark` for dark mode) with OpenStreetMap attribution—**no map API key required**.

---

## Roles & Authentication

| Role                          | How it authenticates                                                                                                                                                                                        | Permissions                                                                                                                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Public Visitor**            | None required                                                                                                                                                                                               | Browse map, filters, issue timelines, `/impact`, and `/how-it-works`. Read-only.                                                                                                           |
| **Citizen / Reporter**        | Lazy anonymous session (`supabase.auth.signInAnonymously()` in Supabase mode, or `HttpOnly` cookie `nn_test_uid` in local memory mode)                                                                      | Create/edit/discard own private drafts, file reports, support an issue once (`Me too`), confirm or dispute a claimed fix.                                                                  |
| **Authority Operator (Demo)** | Passcode (`AUTHORITY_PASSCODE`) compared in constant time → HS256 JWT (`jose`) stored in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` on HTTPS prod, 4h TTL). Rate-limited to 5 failed attempts / 15 min. | View overdue-first queue, Acknowledge, Start work, Reject (reason required), Resolve (after-photo required), click **Run agent now**. Cannot mark `verified` directly or edit past events. |
| **Cron Agent**                | Independent `Authorization: Bearer <CRON_SECRET>` header                                                                                                                                                    | Run `/api/v1/agent/tick` to claim and escalate up to 10 due issues atomically.                                                                                                             |

All secrets (`SUPABASE_SECRET_KEY`, `GEMINI_API_KEY`, `AUTHORITY_PASSCODE`, `AUTH_COOKIE_SECRET`, `CRON_SECRET`) are strictly server-only and never shipped to the browser bundle.

---

## Pages

| Route                  | Description                                                                                                                |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `/`                    | Interactive clustered map + filterable issue feed + live metrics + List view fallback                                      |
| `/report`              | 3-step report wizard (photo → location → review & file)                                                                    |
| `/issues/[publicCode]` | Full issue detail, before/after photos, complaint & escalation drafts, `Me too`, `mailto:`, live timeline, confirm/dispute |
| `/authority`           | Passcode-protected Demo Authority Console with queue management, after-photo resolution, and **Run agent now**             |
| `/impact`              | Database-derived stats (total, open, overdue, claimed, verified, category/department/escalation breakdowns)                |
| `/how-it-works`        | Lifecycle explainer, honest limitations, and live boolean environment setup checklist                                      |

---

## API Endpoints (`/api/v1`)

| Method             | Path                                    | Auth                 | Purpose                                                                                  |
| ------------------ | --------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------- |
| `GET`              | `/api/v1/health`                        | Public               | Readiness booleans (never exposes secrets)                                               |
| `POST`             | `/api/v1/session`                       | Public               | Starts anonymous test cookie in memory mode / checks Supabase session                    |
| `GET`              | `/api/v1/departments`                   | Public               | Active configured demo departments                                                       |
| `GET`              | `/api/v1/impact`                        | Public               | Aggregate impact metrics                                                                 |
| `POST`             | `/api/v1/report-drafts`                 | Citizen              | Create private draft (24h expiry)                                                        |
| `PATCH` / `DELETE` | `/api/v1/report-drafts/[id]`            | Draft owner          | Update or discard draft                                                                  |
| `POST`             | `/api/v1/report-drafts/[id]/upload`     | Draft owner          | Upload photo with magic-byte validation (JPEG/PNG/WebP, max 5 MB)                        |
| `POST`             | `/api/v1/report-drafts/[id]/analyze`    | Draft owner          | Gemini analysis (or manual fallback), 50 m duplicate check, DB routing, SLA & draft text |
| `GET`              | `/api/v1/issues`                        | Public               | Bounding-box feed with status/category/severity/department/overdue filters               |
| `POST`             | `/api/v1/issues`                        | Draft owner          | Idempotent filing + public media copy + initial timeline events                          |
| `GET`              | `/api/v1/issues/[id]`                   | Public               | Issue detail by `publicCode` (`NN-000101`) or UUID                                       |
| `POST`             | `/api/v1/issues/[id]/support`           | Citizen              | One support per `(issue_id, user_id)`                                                    |
| `POST`             | `/api/v1/issues/[id]/confirm-fix`       | Citizen              | Confirm repair (`resolved_claimed` → `verified`)                                         |
| `POST`             | `/api/v1/issues/[id]/dispute`           | Citizen              | Dispute repair with reason (reopens issue)                                               |
| `POST`             | `/api/v1/authority/login`               | Passcode             | Sign in and set `HttpOnly` authority cookie                                              |
| `POST`             | `/api/v1/authority/logout`              | Authority            | Clear authority cookie                                                                   |
| `GET`              | `/api/v1/authority/issues`              | Authority            | Overdue-first queue + latest agent run summary                                           |
| `PATCH`            | `/api/v1/authority/issues/[id]`         | Authority            | `acknowledge`, `start_work`, or `reject` (note required)                                 |
| `POST`             | `/api/v1/authority/issues/[id]/resolve` | Authority            | Upload after-photo → `resolved_claimed` + before/after check                             |
| `POST`             | `/api/v1/authority/run-agent`           | Authority            | Trigger follow-up agent manually                                                         |
| `POST`             | `/api/v1/agent/tick`                    | Bearer `CRON_SECRET` | Protected scheduled agent tick                                                           |

---

## Running Locally

### Option A — Quick Demo Mode (no API keys needed)

Great for testing the entire UI and workflow immediately with 12 pre-seeded **Sample** issues (data resets when the server restarts):

```bash
npm install

DATA_ADAPTER=memory \
DEMO_MODE=true \
ALLOW_DEMO_RESET=true \
AUTHORITY_PASSCODE=nagarnudge-demo \
AUTH_COOKIE_SECRET="$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")" \
CRON_SECRET="$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")" \
npm run dev
```

Open `http://localhost:3000`. Sign into `/authority` with passcode `nagarnudge-demo`.

### Option B — Full Live Mode (Supabase + Gemini)

```bash
npm install
cp .env.example .env.local
# Fill in your Supabase, Gemini, and generated app secrets in .env.local
# Leave DATA_ADAPTER empty so the app uses Supabase
npm run dev
```

Visit `http://localhost:3000/how-it-works#setup` or `http://localhost:3000/api/v1/health` to confirm every check is green.

---

## Getting Your Free API Keys

### 1. Supabase (Database, Auth, Storage, Realtime)

1. Go to [supabase.com](https://supabase.com) and create a **Free** project.
2. Open **Authentication → Providers** and enable **Anonymous Sign-Ins**.
3. Open **SQL Editor**, paste and run `supabase/migrations/20261226000001_initial_schema.sql`.
   - This enables PostGIS, creates all tables/views/RPCs/RLS rules, and creates the `report-drafts` (private) and `issue-media` (public-read, server-only write) buckets.
4. Run `supabase/seed.sql` in the SQL Editor to load 5 demo departments, routes, and 12 **Sample** issues.
5. Open **Project Settings → API** and copy:
   - **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
   - **Publishable key** (`sb_publishable_...` or anon key) → `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - **Secret key** (`sb_secret_...` or service_role key) → `SUPABASE_SECRET_KEY` _(server-only!)_

### 2. Google Gemini Developer API (Vision & Verification)

1. Go to [Google AI Studio](https://aistudio.google.com/) and sign in.
2. Click **Get API key → Create API key** (stay on the **Free tier**—no billing card required).
3. Verify `gemini-3.5-flash-lite` is available on your free-tier key (or change `GEMINI_MODEL` to another free-tier Flash-Lite model listed in AI Studio).
4. Set `GEMINI_API_KEY` and `GEMINI_MODEL=gemini-3.5-flash-lite`.

> Note: On Gemini's free tier, inputs/images may be used by Google to improve its products. Do not submit personal data in test reports.

### 3. Local App Secrets

Generate two random secrets (never commit `.env.local`):

```bash
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

Use one for `AUTH_COOKIE_SECRET`, another for `CRON_SECRET`, and choose a demo passcode for `AUTHORITY_PASSCODE` (at least 6 characters).

---

## Deploying to Vercel

1. Push this repository to GitHub (make sure `.env.local` is ignored).
2. Go to [vercel.com](https://vercel.com) → **Add New Project** → import `lokeshpuma/NagarNudge`.
3. Vercel automatically detects Next.js (`vercel.json` is already configured). No separate backend deployment is needed.
4. Under **Project Settings → Environment Variables**, add:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `SUPABASE_SECRET_KEY`
   - `GEMINI_API_KEY`
   - `GEMINI_MODEL` = `gemini-3.5-flash-lite`
   - `AUTHORITY_PASSCODE` = _(your chosen demo passcode)_
   - `AUTH_COOKIE_SECRET` = _(random 48-char hex string)_
   - `CRON_SECRET` = _(different random 48-char hex string)_
   - `NEXT_PUBLIC_APP_URL` = `https://<your-project>.vercel.app`
   - `NEXT_PUBLIC_DEFAULT_CITY` = `bengaluru-demo`
   - `DEMO_MODE` = `true`
   - Leave `DATA_ADAPTER` **unset** (uses Supabase).
5. Click **Deploy**.
6. After the first deploy, add your `https://<your-project>.vercel.app` URL under **Supabase → Authentication → URL Configuration** (Site URL / Redirect URLs).
7. Open `https://<your-project>.vercel.app/api/v1/health` to verify everything is connected.

### Optional: Automatic Scheduled Follow-ups (Supabase Cron)

If your Supabase plan supports `pg_cron`, `pg_net`, and Vault:

1. Open `supabase/scripts/install-agent-cron.sql`, follow the comments to store your Vercel URL and `CRON_SECRET` in Supabase Vault (never commit real secrets).
2. Run it in the Supabase SQL Editor to trigger `/api/v1/agent/tick` every 5 minutes.
3. Remove anytime with `supabase/scripts/uninstall-agent-cron.sql`.

---

## Demo Time

When `DEMO_MODE=true`, **1 configured SLA hour = 5 real seconds** so overdue escalations can be demonstrated live without waiting days. Every deadline displays a **Demo time** label. You can trigger escalation checks immediately using **Run agent now** inside `/authority`.

---

## Project Structure

```text
src/
├── app/              # Pages (/, /report, /issues/[publicCode], /authority, /impact, /how-it-works) + /api/v1/*
├── components/       # UI primitives, header/theme, MapLibre map, report wizard, detail view, authority console
└── lib/
    ├── agent/        # Orchestrator, deterministic policy engine, 12 typed tool wrappers
    ├── auth/         # Citizen session, Authority JWT cookie, Cron bearer auth
    ├── client/       # Browser EXIF stripping/compression, manual blur, lazy session helper
    ├── domain/       # Types, Zod schemas, status transitions, DB routing, deadlines, templates
    ├── env/          # Validated public & server env loaders
    ├── gemini/       # Server-only @google/genai client, prompts, response schemas
    ├── storage/      # Store interface, SupabaseStore, opt-in MemoryStore
    ├── supabase/     # Browser, SSR, and admin Supabase clients
    └── validation/   # Magic-byte image checks & draft path guards
supabase/
├── migrations/       # Schema, PostGIS, RPCs, RLS, storage buckets
├── seed.sql          # 5 demo departments & 12 Sample issues
├── scripts/          # Optional pg_cron install/uninstall SQL
└── tests/            # pgTAP RLS & spatial tests
tests/                # Unit, component, integration, and Playwright E2E tests
```

---

## Testing

```bash
npm run format:check   # Prettier check
npm run lint           # ESLint
npm run typecheck      # TypeScript strict check
npm run test           # Vitest unit, component & integration tests
npm run test:e2e       # Playwright Chromium E2E tests (runs in memory mode)
npm run build          # Production build check
```

For database RLS & PostGIS pgTAP tests (requires Docker + Supabase CLI):

```bash
supabase test db
```

---

## Known Limitations

- **Demo geography & departments:** Seeded data uses `bengaluru-demo` fictional desks (`is_demo=true`). No real municipal portal integration exists.
- **Free-tier quotas:** Supabase free projects may pause after inactivity, and Gemini free-tier rate limits can temporarily fall back to manual entry.
- **Anonymous sessions:** Clearing browser storage or switching devices drops reporter session ownership.
- **No emergencies:** Immediate safety threats should always go directly to local emergency services.
