# PCCF Worship & Creatives Scheduler

A mobile-first scheduling app for PCCF worship and creatives teams. Leaders open
a month, publish its dates, collect availability, set practice days, assign
roles and publish the schedule. Members answer, confirm, and hand over slots
they can no longer serve. Email notifications are optional.

## Monthly workflow

1. **Month Calendar:** a leader opens the month (Sunday Worship Services and
   Wednesday Prayer Meetings are added), adds events and AM/PM services, and selects **Publish dates to
   members**. Members then see dates and practice times, but no assignments.
2. **My Availability / Team Availability:** members answer; leaders see the grid
   and can answer for someone. Late members are marked and reminded in the app.
3. **Month Calendar:** leaders set the practice day and time. A
   practice weekend covers that Sunday and the following Wednesday.
4. **Schedule Builder:** a leader starts scheduling, assigns roles and publishes. Only
   members whose availability for the date is saved can be assigned; anyone else
   is asked first, and accepting records them as available.
5. **My Schedule:** members confirm, or mark Not available to open the slot for a
   replacement. Leaders, and the Program Coordinator assigned to a service, can
   copy its schedule as text.

Closed months stay visible to leaders only. Role-combination rules and positions
are edited in **Settings**.

Selecting your name beside the bell opens your profile, where everyone can change
their own name, profile icon and password.

## Requirements

- Node.js 20 or newer and npm
- A Supabase project

## Setup

1. Copy `frontend/.env.example` to `frontend/.env.local` and
   `backend/.env.example` to `backend/.env`.
2. Set the Supabase project URL and anon key in both files. Never put a
   service-role key in frontend configuration. Set `SUPABASE_SERVICE_ROLE_KEY`
   only in the backend environment to let leaders invite members.
3. Apply the SQL migrations in `supabase/migrations/` to the Supabase project
   in timestamp order (for example, with the Supabase CLI). The profile
   backfill migration creates profiles for accounts that existed before the
   initial schema was installed.
4. Install dependencies from the repository root:

   ```sh
   npm install
   ```

5. Start the frontend and backend in separate terminals:

   ```sh
   npm run dev --workspace frontend
   npm run dev --workspace backend
   ```

   The Vite development server proxies `/api` to `http://localhost:3001`.

6. Configure Supabase Auth URLs as described under [Supabase Auth settings](#supabase-auth-settings).
   New users receive the `member` role; configure initial leaders by
   updating their profiles through a trusted Supabase admin workflow. Leaders can then invite and manage the rest of the team from the
   Members screen. Deleting a member there removes their account; past schedules
   keep their name, and upcoming published roles need a replacement.

### Supabase Auth settings

In Supabase **Authentication → URL Configuration**:

- Set **Site URL** to your production app origin, such as
  `https://your-production-domain.example`.
- Add these **Redirect URLs**:
  - `https://your-production-domain.example/set-password`
  - `https://your-production-domain.example/reset-password`
  - `http://localhost:5173/set-password` and
    `http://localhost:5173/reset-password` for local development
- Set the backend `APP_URL` environment variable to the same production origin.
  The invitation endpoint appends `/set-password` to it. There, invited members
  enter their full name, choose their positions once and set a password.

Supabase's built-in email service sends only a couple of messages per hour for the
whole project, counting invitations and password resets together. Before inviting
the team, turn on custom SMTP in **Authentication → Emails → SMTP Settings** (the
Gmail details below work there too), then check the hourly limit in
**Authentication → Rate Limits**.

### Email notifications

The API sends notifications through any SMTP provider. Until `SMTP_HOST` and
`EMAIL_FROM` are set, the app works normally and sends nothing.

| When | Who is emailed |
| --- | --- |
| Dates are published | Everyone |
| A leader selects **Email a reminder** in Team Availability | Members with no answer |
| The deadline passes (checked once a day) | Members with no answer, once per deadline |
| The schedule is published | Everyone |
| A role is given, confirmed or removed after publishing | That member |
| A leader asks someone to serve | The people asked |
| Someone accepts, declines or volunteers | Leaders |
| Someone can no longer serve | Leaders |

"Everyone" and reminders skip people who have not signed in yet.

To use a Gmail account, turn on 2-Step Verification, create an
[app password](https://myaccount.google.com/apppasswords), and set:

| Variable | Value |
| --- | --- |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `465` |
| `SMTP_USER` | the Gmail address |
| `SMTP_PASS` | the app password, without spaces |
| `EMAIL_FROM` | `PCCF Scheduler <the Gmail address>` |
| `APP_TIME_ZONE` | time zone for dates in emails; defaults to `Asia/Manila` |
| `CRON_SECRET` | any long random text; protects the daily deadline check |

Redeploy after changing them. **Settings → Email notifications** lists anything
still missing; then use **Send a test email** there. The API runs in Tokyo
(`regions` in `vercel.json`) because the Supabase project is there; keep the two
together, or every click gets slower. The
daily check is the cron job in `vercel.json`, at 00:00 UTC (8 AM in Manila).

## Checks

```sh
npm test --workspace backend
npm run typecheck --workspace backend
npm run typecheck --workspace frontend
npm run build
```

## Deployment

Deploy this repository as one Vercel project with the repository root as its
Root Directory. The root `vercel.json` builds the frontend workspace into
`frontend/dist`, routes `/api/*` to the Express app in `api/index.ts`, and
serves the frontend as a single-page app for other paths. The frontend calls
`/api` on the same origin, so no CORS or API-base-URL configuration is needed.

Configure these environment variables in the Vercel project:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `APP_URL` (the production app origin, without a path)
- For email notifications: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`,
  `EMAIL_FROM`, `APP_TIME_ZONE` and `CRON_SECRET` (see below)

Keep the service-role key server-side; do not add it to frontend variables.
Apply all SQL migrations in timestamp order before deploying application code
that depends on them. The exception is `20261224010000_scheduling_workflows.sql`:
it removes a column the previous version reads at sign-in, so on a live site
deploy the new code first and run it straight after.
