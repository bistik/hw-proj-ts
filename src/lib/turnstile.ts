import { captcha } from "better-auth/plugins";
import { env } from "@/lib/env";
import {
  TURNSTILE_ACTION,
  TURNSTILE_SIGNUP_ENDPOINT,
} from "@/lib/turnstile-constants";

function readEnv(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

/**
 * Parses the comma-separated TURNSTILE_HOSTNAMES allowlist.
 * Empty entries and surrounding whitespace are ignored.
 */
export function parseTurnstileHostnames(
  value: string | undefined,
): string[] {
  return (value ?? "")
    .split(",")
    .map((hostname) => hostname.trim())
    .filter(Boolean);
}

/**
 * Frontend hostnames accepted from Cloudflare siteverify. An explicit
 * TURNSTILE_HOSTNAMES list wins; otherwise use the hostname from
 * BETTER_AUTH_URL so each deployment accepts only its own frontend.
 */
export function getTurnstileAllowedHostnames(
  envVars: Record<string, string | undefined> = process.env,
): string[] {
  const configured = parseTurnstileHostnames(envVars.TURNSTILE_HOSTNAMES);
  if (configured.length > 0) return configured;

  const baseUrl = envVars.BETTER_AUTH_URL?.trim();
  if (!baseUrl) return [];
  try {
    const hostname = new URL(baseUrl).hostname;
    return hostname ? [hostname] : [];
  } catch {
    return [];
  }
}

/**
 * Builds the better-auth captcha plugin for the sign-up endpoint.
 * Cloudflare siteverify must report success, the expected action, and an
 * approved frontend hostname. Missing configuration fails at startup rather
 * than silently disabling bot protection.
 */
export function createTurnstileCaptchaPlugin() {
  const allowedHostnames = getTurnstileAllowedHostnames();
  if (allowedHostnames.length === 0) {
    throw new Error(
      "Missing TURNSTILE_HOSTNAMES or BETTER_AUTH_URL for Turnstile verification.",
    );
  }

  // Local E2E tests point this at a mock siteverify server. Production always
  // uses the canonical Cloudflare endpoint.
  const siteVerifyURL =
    readEnv("E2E") === "1" ? readEnv("TURNSTILE_SITEVERIFY_URL") : null;

  return captcha({
    provider: "cloudflare-turnstile",
    secretKey: env("TURNSTILE_SECRET"),
    endpoints: [TURNSTILE_SIGNUP_ENDPOINT],
    expectedAction: TURNSTILE_ACTION,
    allowedHostnames,
    ...(siteVerifyURL ? { siteVerifyURLOverride: siteVerifyURL } : {}),
  });
}
