import { expect, test } from "@playwright/test";
import { loginViaUi, signUpViaApi } from "./helpers/auth";
import {
  getMailpitMessage,
  isMailpitAvailable,
  waitForMailpitMessage,
} from "./helpers/mailpit";
import { TEST_USER } from "./test-user";

// Issue #59: a UI entry point that re-sends the verification email. The
// re-send endpoint exists (POST /api/auth/send-verification-email, covered
// by email-verification.spec.ts), but the UI does not call it. A user whose
// verification link expired must ask for a new email through the API.
//
// Contract this spec defines for the implementation (red phase):
// - The dashboard shows a "Re-send verification email" button to every
//   unverified user. The entry must not depend on the ?signUp=true banner
//   (issue #60): a user with an expired link logs in through the normal
//   /login form, which lands on /dashboard without that search param.
// - The button is invisible to verified users.
// - The click calls the re-send endpoint, and the dashboard shows a
//   "verification email sent" notice (role="status").

/** The entry point's accessible name. One regex, so every test asserts the same name. */
const RESEND_BUTTON_NAME = /re-?send verification email/i;

// A fresh user per run, so the mailbox for that address holds only the
// emails this run produced and the tokens below are unambiguous. Mirrors
// uniqueUser() in email-verification.spec.ts.
function uniqueUser() {
  const now = Date.now();
  return {
    name: "Resend Verify User",
    email: `resend-verify-${now}@example.test`,
    password: "resend-verify-password-1234",
  };
}

// better-auth's verification email carries a link to its verify-email
// endpoint with a signed token, rendered as the action button's href
// (src/lib/email/templates/layout.ts) and repeated in the plain text body.
// Same patterns as email-verification.spec.ts.
const VERIFY_URL_PATTERN = /(https?:\/\/[^\s"'<>]+verify-email\?[^"'<>\s]+)/;
const TOKEN_PATTERN = /verify-email\?token=([^&\s"'<>]+)/;

/** Returns the verification link inside a Mailpit message, or null. */
async function extractVerificationUrl(messageId: string): Promise<string | null> {
  const message = await getMailpitMessage(messageId);
  if (!message) return null;
  const body = `${message.HTML ?? ""}\n${message.Text ?? ""}`;
  return body.match(VERIFY_URL_PATTERN)?.[1] ?? null;
}

test.describe("re-send verification email UI", () => {
  test("shows the re-send entry point to an unverified user on the dashboard", async ({
    page,
  }) => {
    // signUpViaApi leaves the email_verified flag alone, so this user is
    // unverified — the exact user the issue describes.
    const user = uniqueUser();
    await signUpViaApi(user);

    // The normal login path: no ?signUp=true. A user whose verification
    // link expired arrives this way and still needs the entry point.
    await loginViaUi(page, user);
    await expect(page).toHaveURL(/\/dashboard/);

    await expect(
      page.getByRole("button", { name: RESEND_BUTTON_NAME }),
      "the dashboard should show the re-send entry point to an unverified user",
    ).toBeVisible();
  });

  test("hides the re-send entry point from a verified user", async ({ page }) => {
    // TEST_USER is seeded verified (global-setup.ts, ensureSignedUp).
    await loginViaUi(page, TEST_USER);
    await expect(page).toHaveURL(/\/dashboard/);

    await expect(
      page.getByRole("button", { name: RESEND_BUTTON_NAME }),
      "a verified user does not need the re-send entry point",
    ).toHaveCount(0);
  });

  test("re-sends the verification email and shows feedback when the button is clicked", async ({
    page,
  }) => {
    test.skip(!(await isMailpitAvailable()), "Mailpit is not reachable, skipping");

    const user = uniqueUser();
    await signUpViaApi(user);

    // The sign-up itself sends the first verification email.
    const first = await waitForMailpitMessage(user.email, (message) =>
      /verif/i.test(message.Subject ?? ""),
    );
    expect(first, "the initial verification email").toBeTruthy();
    const firstToken = (await extractVerificationUrl(first!.ID))?.match(
      TOKEN_PATTERN,
    )?.[1];
    expect(firstToken, "the first link carries a signed token").toBeTruthy();

    // The token is a JWT whose payload carries only the email and iat/exp at
    // second granularity, so two tokens issued within the same second are
    // byte-identical. Wait past the first token's issue second so the
    // re-send is guaranteed to produce a token that differs from the first.
    // Same trick as email-verification.spec.ts.
    function decodeJwtPayload(token: string): { iat: number; exp: number } {
      return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    }
    const firstIat = decodeJwtPayload(firstToken!).iat;
    const waitMs = (firstIat + 1) * 1000 - Date.now() + 50;
    if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));

    await loginViaUi(page, user);
    // Wait for hydration so the click is handled by React instead of
    // swallowed (the dev-mode race loginViaUi and dashboard.spec.ts
    // document).
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: RESEND_BUTTON_NAME }).click();

    // Feedback after the request: a notice with role="status", so screen
    // readers announce it.
    await expect(
      page.getByRole("status").filter({ hasText: /verification email sent/i }),
      "the dashboard should confirm that the email was sent",
    ).toBeVisible();

    // A new email must arrive, carrying a fresh token so an expired or used
    // first link cannot stand in for it.
    const second = await waitForMailpitMessage(user.email, (message) => {
      return message.ID !== first!.ID && /verif/i.test(message.Subject ?? "");
    });
    expect(
      second,
      `re-sent verification email to ${user.email} should appear in Mailpit`,
    ).toBeTruthy();
    const secondToken = (await extractVerificationUrl(second!.ID))?.match(
      TOKEN_PATTERN,
    )?.[1];
    expect(secondToken, "the re-sent link carries a signed token").toBeTruthy();
    expect(secondToken).not.toBe(firstToken);
  });
});
