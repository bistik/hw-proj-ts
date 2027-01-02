# hw-proj-ts

Full-stack TypeScript app (TanStack Start + React) that runs on Cloudflare Workers, with Turso (libSQL) as the database.

## Local setup

1. Install Node.js 22 or newer.
2. Install dependencies:

   ```sh
   npm install
   ```

3. Copy the example env files and fill in the values:

   ```sh
   cp .env.example .env        # Turso URL + auth token, BETTER_AUTH_SECRET
   cp .dev.vars.example .dev.vars   # workerd runtime vars (OPENCODE_API_KEY, ...)
   ```

   Note: local dev runs SSR inside workerd, which ignores `.env` and the shell environment. Values that server code reads must also live in `.dev.vars`.

4. Apply database migrations (uses `TURSO_DATABASE_URL` from `.env`):

   ```sh
   npm run db:migrate
   ```

5. Start the dev server:

   ```sh
   npm run dev
   ```

Optional: run tests with `npm run test:unit` (Vitest) and `npm run test:e2e` (Playwright).

## Deployment

Deploys to **Cloudflare Workers** (config in `wrangler.jsonc`). A push to `main` triggers the GitHub Actions workflow (`.github/workflows/deploy.yml`), which:

1. Builds the app (`npm run build`).
2. Applies Drizzle migrations to Turso (a failure aborts the deploy).
3. Runs `wrangler deploy`.

Secrets are not in `wrangler.jsonc`. Set them with `wrangler secret put <NAME>` (for example `OPENCODE_API_KEY` and `TURNSTILE_SECRET`). Non-secret vars (such as `EMAIL_FROM`, `TURNSTILE_SITE_KEY`, and `TURNSTILE_HOSTNAMES`) go in the `vars` block of `wrangler.jsonc`. To deploy manually, run `npm run deploy:local`.

Turnstile protects the `/sign-up` form and the `POST /api/auth/sign-up/email` endpoint. Create a Turnstile widget in the Cloudflare dashboard for the app hostnames, then set `TURNSTILE_SITE_KEY` and `TURNSTILE_HOSTNAMES` in `wrangler.jsonc` and `TURNSTILE_SECRET` with `wrangler secret put TURNSTILE_SECRET`. For local development, put the same values in `.dev.vars`. Siteverify must report the `signup` action and a hostname in `TURNSTILE_HOSTNAMES` (or the `BETTER_AUTH_URL` hostname). The E2E suites use a local siteverify mock instead of the Cloudflare endpoint.
