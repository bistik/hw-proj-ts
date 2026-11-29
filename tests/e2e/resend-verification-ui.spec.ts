import { expect, test } from "@playwright/test";
import { loginViaUi, signUpViaApi } from "./helpers/auth";
import { isMailpitAvailable, waitForMailpitMessage } from "./helpers/mailpit";
import {
  extractVerificationToken,
  uniqueUser,
  waitPastTokenIssueSecond,
} from "./helpers/verification-email";
import { TEST_USER } from "./test-user";

// Issue #59: a UI entry point that re-sends the verification email. The
// re-send endpoint exists (POST /api/auth/send-verification-email, covered
// by email-verification.spec.ts), but the UI does not call it. A user whose
// verification link expired must ask for a new email through the API.
//
// PR #108 review: the entry point lives on its own page, /verify-email,
// not on the dashboard. Features that require a verified email reject
// unverified users with EMAIL_UNVERIFIED_MESSAGE
// (src/routes/_authenticated/courses/route.tsx), and that message links
// to /verify-email.
//
// Contract this spec defines for the implementation:
// - The dashboard does not show a "Re-send verification email" button.
// - The /courses gate shows an unverified user the "Verify your email"
//   message, and that message links to /verify-email.
// - /verify-email shows the "Re-send verification email" button to an
//   unverified user, and the click calls the re-send endpoint. The page
//   then shows a "verification email sent" notice (role="status").
// - The button is invisible to verified users.

/** The entry point's accessible name. One regex, so every test asserts the same name. */
const RESEND_BUTTON_NAME = /re-?send verification email/i;

// A fresh user per run (helpers/verification-email.ts): the mailbox for
// that address then holds only the emails this run produced.
function uniqueResendUser() {
  return uniqueUser({
    name: "Resend Verify User",
    emailPrefix: "resend-verify",
    password: "resend-verify-password-1234",
  });
}

test.describe("re-send verification email UI", () => {
  test("routes an unverified user from the /courses gate to the re-send page", async ({
    page,
  }) => {
    // signUpViaApi leaves the email_verified flag alone, so this user is
    // unverified — the exact user the issue describes.
    const user = uniqueResendUser();
    await signUpViaApi(user);

    // The normal login path: no ?signUp=true. A user whose verification
    // link expired arrives this way and lands on /dashboard.
    await loginViaUi(page, user);
    await expect(page).toHaveURL(/\/dashboard/);

    // PR #108 review: the dashboard does not carry the re-send button.
    await expect(
      page.getByRole("button", { name: RESEND_BUTTON_NAME }),
      "the dashboard no longer shows the re-send entry point",
    ).toHaveCount(0);

    // The feature that requires a verified email rejects the user and
    // shows the "check your inbox" message with a link (courses/route.tsx
    // throws UnauthorizedError with EMAIL_UNVERIFIED_MESSAGE).
    await page.goto("/courses");
    const gate = page
      .getByRole("heading", { name: "Verify your email" })
      .locator("..");
    await expect(
      gate,
      "the /courses gate should show the email-unverified message",
    ).toContainText(/check your inbox for the verification link/i);

    // The message links to the re-send page.
    await page
      .getByRole("link", { name: RESEND_BUTTON_NAME })
      .click();
    await expect(page).toHaveURL(/\/verify-email/);

    await expect(
      page.getByRole("button", { name: RESEND_BUTTON_NAME }),
      "/verify-email should show the re-send entry point to an unverified user",
    ).toBeVisible();
  });

  test("hides the re-send entry point from a verified user", async ({ page }) => {
    // TEST_USER is seeded verified (global-setup.ts, ensureSignedUp).
    await loginViaUi(page, TEST_USER);
    await page.goto("/verify-email");

    await expect(
      page.getByRole("button", { name: RESEND_BUTTON_NAME }),
      "a verified user does not need the re-send entry point",
    ).toHaveCount(0);
    await expect(
      page.getByText(/your email address is already verified/i),
      "a verified user sees a confirmation instead",
    ).toBeVisible();
  });

  test("re-sends the verification email and shows feedback when the button is clicked", async ({
    page,
  }) => {
    test.skip(!(await isMailpitAvailable()), "Mailpit is not reachable, skipping");

    const user = uniqueResendUser();
    await signUpViaApi(user);

    // The sign-up itself sends the first verification email.
    const first = await waitForMailpitMessage(user.email, (message) =>
      /verif/i.test(message.Subject ?? ""),
    );
    expect(first, "the initial verification email").toBeTruthy();
    const firstToken = await extractVerificationToken(first!.ID);
    expect(firstToken, "the first link carries a signed token").toBeTruthy();

    // Two tokens issued within the same second are byte-identical, so wait
    // past the first token's issue second before the re-send
    // (helpers/verification-email.ts).
    await waitPastTokenIssueSecond(firstToken!);

    await loginViaUi(page, user);
    await page.goto("/verify-email");
    // Wait for hydration so the click is handled by React instead of
    // swallowed (the dev-mode race loginViaUi and dashboard.spec.ts
    // document).
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: RESEND_BUTTON_NAME }).click();

    // Feedback after the request: a notice with role="status", so screen
    // readers announce it.
    await expect(
      page.getByRole("status").filter({ hasText: /verification email sent/i }),
      "/verify-email should confirm that the email was sent",
    ).toBeVisible();

    // PR #108 review: the button stays disabled for a short cooldown after
    // "sent", so repeated clicks cannot burn the shared per-IP rate-limit
    // bucket (src/lib/email/rate-limit.ts). The per-address bucket does
    // not apply to this endpoint (see src/routes/api/auth/$.ts).
    await expect(
      page.getByRole("button", { name: RESEND_BUTTON_NAME }),
      "the button should cool down right after a successful send",
    ).toBeDisabled();

    // A new email must arrive, carrying a fresh token so an expired or used
    // first link cannot stand in for it.
    const second = await waitForMailpitMessage(user.email, (message) => {
      return message.ID !== first!.ID && /verif/i.test(message.Subject ?? "");
    });
    expect(
      second,
      `re-sent verification email to ${user.email} should appear in Mailpit`,
    ).toBeTruthy();
    const secondToken = await extractVerificationToken(second!.ID);
    expect(secondToken, "the re-sent link carries a signed token").toBeTruthy();
    expect(secondToken).not.toBe(firstToken);
  });
});
