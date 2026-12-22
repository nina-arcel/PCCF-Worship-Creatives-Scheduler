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

6. Create a user with Supabase Auth. New users receive the `member` role;
   configure leaders and the single coordinator by updating their profiles
   through a trusted Supabase admin workflow.

## Checks

```sh
npm test --workspace backend
npm run typecheck --workspace backend
npm run typecheck --workspace frontend
npm run build --workspace frontend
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

Keep the service-role key server-side; do not add it to frontend variables.

See `docs/product-description.md` for product details when available. That
document was not present in this checkout, so this scaffold follows the issue
requirements.
