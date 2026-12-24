# PCCF Worship & Creatives Scheduler

A mobile-first scheduling app for PCCF worship and creatives teams. The first
slice includes sign-in, role-aware navigation and API access, member and
position management endpoints, month/service/event management, and database
security policies. Availability forms, assignment logic, replacement requests,
email notifications, and schedule copying are intentionally out of scope.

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
   New users receive the `member` role; configure initial leaders and the
   coordinator by updating their profiles through a trusted Supabase admin
   workflow. Leaders can then invite and manage the rest of the team from the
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
that depends on them.
