import { captcha } from "better-auth/plugins";
import {
  TURNSTILE_ACTION,
  TURNSTILE_SIGNUP_ENDPOINT,
} from "@/lib/turnstile-constants";

function readEnv(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

export function getTurnstileSiteKey(): string | null {
  return readEnv("TURNSTILE_SITE_KEY");
}

export function getTurnstileSecret(): string | null {
  return readEnv("TURNSTILE_SECRET");
}

// Turnstile stays off until both values exist, so local tests and existing
// deployments without a widget keep their current sign-up behavior.
export function isTurnstileEnabled(): boolean {
  return Boolean(getTurnstileSiteKey() && getTurnstileSecret());
}

/**
 * Frontend hostnames accepted from Cloudflare siteverify. An explicit
 * TURNSTILE_HOSTNAMES list wins; otherwise use the app hostname from
 * BETTER_AUTH_URL so local development accepts localhost and production
 * accepts only the deployed app hostname.
 */
export function getTurnstileAllowedHostnames(): string[] {
  const configured = readEnv("TURNSTILE_HOSTNAMES");
  if (configured) {
    return configured
      .split(",")
      .map((hostname) => hostname.trim())
      .filter(Boolean);
  }

  const baseURL = readEnv("BETTER_AUTH_URL");
  if (!baseURL) return [];
  try {
    const hostname = new URL(baseURL).hostname;
    return hostname ? [hostname] : [];
  } catch {
    return [];
  }
}

export function createTurnstileCaptchaPlugin(): ReturnType<typeof captcha> | null {
  if (!isTurnstileEnabled()) return null;

  const secretKey = getTurnstileSecret();
  if (!secretKey) return null;

  const allowedHostnames = getTurnstileAllowedHostnames();
  const siteVerifyURL = readEnv("TURNSTILE_SITEVERIFY_URL");

  return captcha({
    provider: "cloudflare-turnstile",
    secretKey,
    endpoints: [TURNSTILE_SIGNUP_ENDPOINT],
    expectedAction: TURNSTILE_ACTION,
    ...(allowedHostnames.length > 0 ? { allowedHostnames } : {}),
    // Local verification tests point this at a mock siteverify server.
    ...(siteVerifyURL ? { siteVerifyURLOverride: siteVerifyURL } : {}),
  });
}
