import { expect, type Page } from "@playwright/test";
import { ensureEmailVerified } from "./db";
import { E2E_TURNSTILE_TOKEN } from "./turnstile";
import { TEST_USER } from "../test-user";

// The E2E webServer runs on a dedicated port (see playwright.config.ts, which
// lists the same constant). Exported, so specs address the API with the same
// base URL instead of hardcoding it.
export const BASE_URL = "http://localhost:3100";

/**
 * Signs a user up through the better-auth email API, which handles password
 * hashing; no SQL-side seeding is needed. Leaves the user's email_verified
 * flag alone: callers decide whether to verify.
 *
 * Reruns must be idempotent: "User already exists" is fine, anything else is
 * a failure worth reporting.
 */
export async function signUpViaApi(user: {
  name: string;
  email: string;
  password: string;
}) {
  const res = await fetch(`${BASE_URL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      // better-auth rejects null-origin requests (MISSING_OR_NULL_ORIGIN);
      // present the app's own base URL, its only trusted origin.
      Origin: BASE_URL,
      // Sign-up requires a Turnstile token. The E2E mock siteverify server
      // accepts this fixed test token.
      "x-captcha-response": E2E_TURNSTILE_TOKEN,
    },
    body: JSON.stringify(user),
  });

  const body = await res.json();
  if (!res.ok && !/exist/i.test(JSON.stringify(body))) {
    throw new Error(
      `[e2e] failed to seed test user ${user.email}: ${res.status} ${JSON.stringify(body)}`,
    );
  }
}

/**
 * Signs a user up through the better-auth email API and marks the email as
 * verified, so the seeded users can reach the email-gated courses layout.
 */
export async function ensureSignedUp(user: {
  name: string;
  email: string;
  password: string;
}) {
  await signUpViaApi(user);
  // The courses layout requires verified emails. Flip the flag in the e2e DB
  // directly: this keeps the setup fast and independent of Mailpit.
  await ensureEmailVerified(user.email);
}

/**
 * Logs in through the real /login form (better-auth email/password).
 *
 * Selectors come from src/routes/_auth/login.tsx: email/password inputs are
 * located by their placeholders and the submit button by its accessible name.
 *
 * `entry` is the URL the browser starts from; it defaults to /login, but a
 * test can pass a protected route so the beforeLoad bounce to
 * /login?redirect=... happens inside this helper. `waitFor` is the URL regex
 * that marks a successful login; it defaults to /dashboard, the login form's
 * fallback when no redirect search param is present. Retries re-enter
 * through `entry`, so a protected route entry keeps re-establishing the
 * redirect search param.
 */
export async function loginViaUi(
  page: Page,
  user: { email: string; password: string } = TEST_USER,
  { entry = "/login", waitFor = /\/dashboard/ }: {
    entry?: string;
    waitFor?: RegExp;
  } = {},
) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    // Start every attempt from a clean session: an already-logged-in browser
    // entering through a protected route (options.entry) would skip /login
    // entirely, and a previous failed attempt leaves a session behind.
    await page.context().clearCookies();
    await page.goto(entry);
    // In dev the module graph needs a moment to load before React attaches
    // the submit handler; clicking too early falls back to a native GET
    // form submit (visible as a redirect to /login?). networkidle covers
    // both cold and warm loads.
    await page.waitForLoadState("networkidle");
    await expect(
      page.getByRole("button", { name: "Login with Google", exact: true }),
    ).toBeVisible();
    await page.getByPlaceholder("Email").fill(user.email);
    await page.getByPlaceholder("Password").fill(user.password);
    await page
      .locator("form")
      .getByRole("button", { name: "Login", exact: true })
      .click();
    // The login form redirects via better-auth's callbackURL, which honors
    // the redirect search param when one is present.
    try {
      await page.waitForURL(waitFor, { timeout: 10_000 });
      return;
    } catch {
      // Retry: either the form was not hydrated yet or navigation is slow.
    }
  }
  throw new Error(
    `loginViaUi: failed to reach ${waitFor} for ${user.email} after 3 attempts`,
  );
}

/**
 * Asserts that accessing a protected route while unauthenticated lands on
 * /login (the redirect comes from the _authenticated layout's beforeLoad).
 */
export async function expectRedirectedToLogin(page: Page, from: string) {
  await page.goto(from);
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: "Login" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Login with Google", exact: true }),
  ).toBeVisible();
}

/**
 * Logs out through the avatar dropdown menu (src/components/navbar.tsx),
 * whose trigger's accessible name comes from the avatar img's alt text,
 * and asserts the logout redirect to /login.
 */
export async function logoutViaUi(page: Page) {
  // Some specs call this before signing in, when the page is still blank
  // or already on the login screen. There is no session to clear yet.
  if (page.url() === "about:blank" || /\/login(?:$|[?#])/.test(page.url())) {
    return;
  }
  await page.getByRole("button", { name: "Navbar" }).click();
  await page.getByRole("link", { name: "Logout" }).click();
  await expect(page).toHaveURL(/\/login/);
}
