/**
 * Helpers for the better-auth verification email, shared by
 * email-verification.spec.ts and resend-verification-ui.spec.ts
 * (PR #108 review: the two specs duplicated this logic).
 *
 * The verification email carries a link to better-auth's verify-email
 * endpoint with a signed token, rendered as the action button's href
 * (src/lib/email/templates/layout.ts) and repeated in the plain text body.
 */

import { getMailpitMessage } from "./mailpit";

/**
 * A fresh user per run, so the mailbox for that address holds only the
 * emails this run produced and the tokens below are unambiguous.
 */
export function uniqueUser({
  name,
  emailPrefix,
  password,
}: {
  name: string;
  emailPrefix: string;
  password: string;
}) {
  const now = Date.now();
  return {
    name,
    email: `${emailPrefix}-${now}@example.test`,
    password,
  };
}

/** Matches the verification link inside an email body. */
export const VERIFY_URL_PATTERN =
  /(https?:\/\/[^\s"'<>]+verify-email\?[^"'<>\s]+)/;

/** Matches the signed token inside the verification link. */
export const TOKEN_PATTERN = /verify-email\?token=([^&\s"'<>]+)/;

/** Returns the verification link inside a Mailpit message, or null. */
export async function extractVerificationUrl(
  messageId: string,
): Promise<string | null> {
  const message = await getMailpitMessage(messageId);
  if (!message) return null;
  const body = `${message.HTML ?? ""}\n${message.Text ?? ""}`;
  return body.match(VERIFY_URL_PATTERN)?.[1] ?? null;
}

/** Returns the signed token inside a Mailpit message's link, or null. */
export async function extractVerificationToken(
  messageId: string,
): Promise<string | null> {
  return (await extractVerificationUrl(messageId))?.match(TOKEN_PATTERN)?.[1] ??
    null;
}

/** Reads the payload of a JWT token. Specs only read iat, no verification. */
function decodeJwtPayload(token: string): { iat: number; exp: number } {
  return JSON.parse(
    Buffer.from(token.split(".")[1], "base64url").toString("utf8"),
  );
}

/**
 * The token is a JWT whose payload carries only the email and iat/exp at
 * second granularity, so two tokens issued within the same second are
 * byte-identical. Waits past `token`'s issue second, so a re-send after
 * this call is guaranteed to produce a token that differs from `token`.
 */
export async function waitPastTokenIssueSecond(token: string): Promise<void> {
  const firstIat = decodeJwtPayload(token).iat;
  const waitMs = (firstIat + 1) * 1000 - Date.now() + 50;
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}
