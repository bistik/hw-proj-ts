import { expect, test, type Page } from "@playwright/test";
import { BASE_URL, signUpViaApi } from "./helpers/auth";
import {
  E2E_TURNSTILE_TOKEN,
  installMockTurnstile,
  readMockTurnstileState,
} from "./helpers/turnstile";

type SignUpUser = { name: string; email: string; password: string };

function uniqueUser(label: string): SignUpUser {
  const now = Date.now();
  return {
    name: "Turnstile Signup User",
    email: `turnstile-signup-${label}-${now}@example.test`,
    password: "turnstile-signup-password-1234",
  };
}

async function fillSignUpForm(page: Page, user: SignUpUser): Promise<void> {
  await page
    .getByRole("group", { name: "Name", exact: true })
    .locator("input")
    .fill(user.name);
  await page
    .getByRole("group", { name: "Email", exact: true })
    .locator("input")
    .fill(user.email);
  await page
    .getByRole("group", { name: "Password", exact: true })
    .locator("input")
    .fill(user.password);
  await page
    .getByRole("group", { name: "Confirm Password", exact: true })
    .locator("input")
    .fill(user.password);
}

function postSignUp(user: SignUpUser, captchaToken?: string) {
  return fetch(`${BASE_URL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: BASE_URL,
      ...(captchaToken === undefined
        ? {}
        : { "x-captcha-response": captchaToken }),
    },
    body: JSON.stringify(user),
  });
}

test.describe("Turnstile on /sign-up", () => {
  test("renders the widget and sends its token to the server", async ({
    page,
  }) => {
    const user = uniqueUser("ui-header");
    await installMockTurnstile(page);
    await page.goto("/sign-up");
    await page.waitForLoadState("networkidle");

    await expect(page.getByTestId("mock-turnstile")).toBeVisible();
    await expect(page.locator(".cf-turnstile")).toHaveAttribute(
      "data-action",
      "signup",
    );
    await fillSignUpForm(page, user);

    const requestPromise = page.waitForRequest(
      (request) =>
        request.method() === "POST" &&
        request.url().includes("/api/auth/sign-up/email"),
    );
    await page.getByRole("button", { name: "Signup", exact: true }).click();
    const request = await requestPromise;

    expect(request.headers()["x-captcha-response"]).toBe(
      E2E_TURNSTILE_TOKEN,
    );
    await page.waitForURL(/\/dashboard/);
  });

  test("server rejects missing and invalid tokens, then accepts a valid one", async () => {
    const user = uniqueUser("server-verification");

    const missing = await postSignUp(user);
    expect(missing.status).toBe(400);

    const invalid = await postSignUp(user, "invalid-turnstile-token");
    expect(invalid.status).toBe(403);

    // The earlier rejected attempts must not create the account, so the
    // valid request below can still sign the same email up.
    const valid = await postSignUp(user, E2E_TURNSTILE_TOKEN);
    expect(valid.ok).toBe(true);
  });

  test("resets the widget after a failed request so retry gets a new token", async ({
    page,
  }) => {
    const user = uniqueUser("reset");
    await signUpViaApi(user);
    await installMockTurnstile(page);
    await page.goto("/sign-up");
    await page.waitForLoadState("networkidle");
    await fillSignUpForm(page, user);

    page.once("dialog", async (dialog) => {
      await dialog.accept();
    });
    await page.getByRole("button", { name: "Signup", exact: true }).click();

    await expect
      .poll(async () => (await readMockTurnstileState(page)).resetCount)
      .toBeGreaterThanOrEqual(1);

    // The reset issues a fresh token, so changing to a new address and
    // submitting again succeeds with the retry token.
    const retryUser = uniqueUser("reset-retry");
    await page
      .getByRole("group", { name: "Email", exact: true })
      .locator("input")
      .fill(retryUser.email);
    await page.getByRole("button", { name: "Signup", exact: true }).click();
    await page.waitForURL(/\/dashboard/);
  });
});
