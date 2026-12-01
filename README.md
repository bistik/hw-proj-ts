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

Secrets are not in `wrangler.jsonc`. Set them with `wrangler secret put <NAME>` (for example `OPENCODE_API_KEY`). Non-secret vars (such as `EMAIL_FROM`) go in the `vars` block of `wrangler.jsonc`. To deploy manually, run `npm run deploy:local`.
