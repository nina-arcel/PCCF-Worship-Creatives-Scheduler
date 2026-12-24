# PCCF Worship & Creatives Scheduler

A mobile-first scheduling app for PCCF worship and creatives teams. Leaders open
a month, publish its dates, collect availability, set practice days, assign
roles and publish the schedule. Members answer, confirm, and hand over slots
they can no longer serve. Email notifications are not built yet.

## Monthly workflow

1. **Month Calendar:** a leader opens the month (Sunday Worship Services and
   Wednesday Prayer Meetings are added), adds events and AM/PM services, and selects **Publish dates to
   members**. Members then see dates and practice times, but no assignments.
2. **My Availability / Team Availability:** members answer; leaders see the grid
   and can answer for someone.
3. **Month Calendar:** leaders set practice days from the attendance counts. A
   practice weekend covers that Sunday and the following Wednesday.
4. **Schedule Builder:** leaders assign roles, then any leader publishes.
5. **My Schedule:** members confirm, or mark Not available to open the slot for a
   replacement. Leaders, and the Program Coordinator assigned to a service, can
   copy its schedule as text.

Closed months stay visible to leaders only. Role-combination rules and positions
are edited in **Settings**.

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
   Members screen.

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
  The invitation endpoint appends `/set-password` to it.

Supabase's built-in email service is limited to a few messages per hour. Set up
custom SMTP before inviting the full team to avoid rate limits.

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

Keep the service-role key server-side; do not add it to frontend variables.
Apply all SQL migrations in timestamp order before deploying application code
that depends on them. The exception is `20261224010000_scheduling_workflows.sql`:
it removes a column the previous version reads at sign-in, so on a live site
deploy the new code first and run it straight after.
