# Mamius CRM

With Node 24 installed, run `npm ci`, then `npm run dev` (development) or `npm run build && npm start` (production). Open http://127.0.0.1:4173 (Jobs), http://127.0.0.1:4173/save (quick save), or http://127.0.0.1:4173/agency (Agency). The app runs on **Next.js App Router** (`app/`, `components/`, `lib/`). Legacy standalone server remains available via `npm run start:legacy`.

## Storage: Supabase Postgres or Local SQLite

- **Local default:** Without `DATABASE_URL`, data persists locally in `crm.sqlite` (override with `CRM_DB`).
- **Supabase Postgres (recommended for deployment):** Copy `.env.example` to `.env` and set `DATABASE_URL` to your Supabase connection string (Dashboard → Project Settings → Connect → Transaction pooler, port `6543`, or Session mode, port `5432`).
  - Supabase project created for this app: **`mamius-crm`** (`xhpnxcgqeijqcyhrnxqg`, region `ap-south-1`).
  - Schema migration lives in `supabase/migrations/20261221000000_initial_mamius_crm_schema.sql`. All 6 tables have Row Level Security enabled with `anon` / `authenticated` revoked so only your server (via `DATABASE_URL`) can access them.
  - Optional: set `PG_SSL_CA` to your downloaded `prod-ca-2021.crt` path for strict TLS certificate verification, and `APP_URL` to your deployed HTTPS base URL for Gmail OAuth callbacks.
  - Health endpoint: `GET /api/health` returns `{"ok":true,"db":"supabase"}` or `{"ok":true,"db":"sqlite"}`.

## Phone access

On trusted private Wi-Fi, run the following commands in PowerShell after stopping any previous server. Open `http://LAPTOP-LAN-IP:4173/save` on your phone and enter the shared token. Use HTTPS through a trusted reverse proxy for remote access.

    $env:HOST = '0.0.0.0'
    $env:CRM_TOKEN = [guid]::NewGuid().ToString('N')
    $env:CRM_TOKEN
    npm start

## Agent API

Send JSON to the same host. Include `Authorization: Bearer TOKEN` when `CRM_TOKEN` is set. The workspace represents Mamius. Dates use `YYYY-MM-DD`.

Job stages: `saved`, `in_progress`, `applied`, `interview`, `offer`, `rejected`, `withdrawn`.

- `POST /api/saved` — `{"company":"Example","role":"Designer","url":"https://example.org/job/1","source":"LinkedIn"}` (optional `follow_up_on`, `next_action`).
- `POST /api/applications` — `{"company":"Example","role":"Designer","url":"https://example.org/job/1","via":"email","to":"jobs@example.org","source":"Instagram","follow_up_on":"2027-01-08"}`. Pass `"stage":"in_progress"` and `"note":"Needs salary expectation"` when paused halfway on a form. For a saved or in-progress job, send its `id` instead of `company` and `role`. Optional `applied_on` defaults to today.
- `POST /api/jobs/1/stage` — `{"stage":"interview","note":"Screening call booked","follow_up_on":"2027-01-12","next_action":"Prepare portfolio"}`. Compact stage transition for agent or automation use.
- `PATCH /api/jobs/1` — update any job fields (`company`, `role`, `url`, `source`, `stage`, `applied_on`, `via`, `recipient`, `follow_up_on`, `next_action`, `note`).
- `DELETE /api/jobs/1` — remove a job and its timeline events / linked Gmail receipt markers.
- `POST /api/followups` — `{"id":1,"note":"Sent recruiter a reminder","follow_up_on":"2027-01-15","next_action":"Check for reply"}`. Omit `follow_up_on` to clear the reminder.
- `GET /api/jobs` — supports `filter=due|saved|in_progress|today|yesterday|active`, `source=Internshala`, and `stage=interview`.
- `GET /api/jobs/1` — single job record.
- `GET /api/jobs/1/events` — history on demand.

Agency endpoints:
- `GET /api/agency/leads` and `GET /api/agency/leads/1`
- `POST /api/agency/leads` — create or update a lead (include `id` and `version` when updating). Fields: `name`, `contact`, `channel`, `account`, `owner`, `stage`, `replied`, `last_contact`, `step`, `due`, `task`, `note`.
- `POST /api/agency/leads/import` — `{"leads":[...]}` atomic bulk import (1–200 leads, skips duplicates by normalized `name` + `contact`, returns `{created, skipped, ids}`).
- `DELETE /api/agency/leads/1` — remove a lead and its activity history.

Writes return compact `{id, stage}` (or `{deleted:true, id}` for deletes). Reuse an `Idempotency-Key` header and identical request body when retrying a `POST` write. Matching listing URLs also prevent duplicate applications. Use a posting-specific URL or omit it for generic careers pages.

## Gmail import

Open the dashboard on the laptop at http://127.0.0.1:4173 and choose **Import from Gmail**. Enable the Gmail API in a Google Cloud project, configure the consent screen with your Gmail address as a test user, and download a Desktop app OAuth client JSON. Choose that file in the import dialog and grant read-only mailbox access. A web OAuth client also works with the exact redirect URI `http://127.0.0.1:4173/gmail/callback`. Alternatively, set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` before starting the server.

The connection lasts up to one hour and ends on server restart. Credentials, tokens and preview snippets stay in server memory. Each search page contains up to 20 likely receipts. Review each selected email, correct its company and role, or select a matching opportunity. Import up to 25 at a time. The receipt date becomes the application date for new submissions. Previously linked receipts and existing normalized company/role matches are checked again during import. Use the existing opportunity picker for aliases or different role titles.
