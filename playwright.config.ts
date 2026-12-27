import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  // One worker: the suite writes to one shared libsql file DB through
  // several processes (each test worker's helpers/db.ts client, and the
  // dev-server process). Parallel workers contend for it and fail with
  // SQLITE_BUSY, so the specs must run sequentially.
  workers: 1,
  // In CI the HTML report is published for download (see .github/workflows/
  // e2e.yml) and "github" annotations surface failures inline on the PR.
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"]],
  retries: process.env.CI ? 2 : 0,
  use: {
    baseURL: "http://localhost:3100",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    // Port chosen away from the app's default 3000 so a running dev server
    // (pointed at the real Turso DB) can never be reused by the tests.
    command: "E2E=1 npx vite dev --port 3100",
    url: "http://localhost:3100",
    reuseExistingServer: !process.env.CI,
    env: {
      // Point the app at an isolated local libsql file instead of the .env
      // Turso database. These vars reach the app's Node SSR process directly
      // (E2E=1 in `command` drops the cloudflare vite plugin — see
      // vite.config.ts — which is what makes this work: its workerd runtime
      // neither inherits process env nor supports "file:" libsql URLs).
      TURSO_DATABASE_URL: "file:./tests/e2e/e2e-test.db",
      TURSO_AUTH_TOKEN: "local-e2e-file-db",
      BETTER_AUTH_URL: "http://localhost:3100",
      // Issue #118: the breakdown spec starts a local mock chat
      // completions server on this fixed address in the test process.
      OPENCODE_API_KEY: "e2e-test-key",
      OPENCODE_BASE_URL: "http://127.0.0.1:3199/v1",
      // The limiter always runs in E2E (src/lib/email/rate-limit.ts). The
      // suite signs a user up through the real API in almost every spec.
      // E2E has no proxy headers, so every sign-up counts against one
      // shared per-IP bucket. The whole suite fits into one 900-second
      // window, and the default limit of 100 is too small: the sign-ups
      // crossed it (PR #107 CI run) and a setup call got a 429. Raise the
      // ceiling for this suite only. The rate-limit contract suite
      // (playwright.rate-limit.config.ts) runs its own server with its
      // own strict limits, so the contract stays tested.
      EMAIL_RATE_LIMIT_PER_IP: "1000",
      // Mailpit transport (src/lib/email/send.ts) for the invite-email spec.
      // Local only: on CI Mailpit does not exist, and a set but unreachable
      // MAILPIT_URL would make every send fail. Override with MAILPIT_URL on
      // the command line if Mailpit runs elsewhere.
      ...(process.env.CI
        ? {}
        : {
            MAILPIT_URL: process.env.MAILPIT_URL ?? "http://localhost:8025",
            EMAIL_FROM: "no-reply@e2e.test",
          }),
    },
  },
});
