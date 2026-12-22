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
3. Apply `supabase/migrations/20261222000000_initial_schema.sql` to the
   Supabase project (for example, with the Supabase CLI).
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

Deploy the frontend as a Vercel static project using `frontend/vercel.json`, and
deploy the API as a Vercel Node function using `backend/vercel.json`. Configure
the Supabase URL and anon key as environment variables in both deployments.
Set `FRONTEND_ORIGIN` on the API to the deployed frontend origin, and set
`VITE_API_BASE_URL` on the frontend to the API deployment URL when they use
different domains.

See `docs/product-description.md` for product details when available. That
document was not present in this checkout, so this scaffold follows the issue
requirements.
