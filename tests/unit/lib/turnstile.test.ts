import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createTurnstileCaptchaPlugin,
  getTurnstileAllowedHostnames,
  isTurnstileEnabled,
} from "@/lib/turnstile";

const ENV_NAMES = [
  "TURNSTILE_SITE_KEY",
  "TURNSTILE_SECRET",
  "TURNSTILE_HOSTNAMES",
  "TURNSTILE_SITEVERIFY_URL",
  "BETTER_AUTH_URL",
] as const;

const savedEnv = new Map<string, string | undefined>();

beforeEach(() => {
  for (const name of ENV_NAMES) {
    savedEnv.set(name, process.env[name]);
    delete process.env[name];
  }
});

afterEach(() => {
  for (const name of ENV_NAMES) {
    const value = savedEnv.get(name);
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
});

describe("Turnstile configuration", () => {
  it("stays disabled when the site key or secret is missing", () => {
    expect(isTurnstileEnabled()).toBe(false);

    process.env.TURNSTILE_SITE_KEY = "site-key";
    expect(isTurnstileEnabled()).toBe(false);

    delete process.env.TURNSTILE_SITE_KEY;
    process.env.TURNSTILE_SECRET = "secret";
    expect(isTurnstileEnabled()).toBe(false);
  });

  it("enables Turnstile when both the site key and secret are set", () => {
    process.env.TURNSTILE_SITE_KEY = "site-key";
    process.env.TURNSTILE_SECRET = "secret";

    expect(isTurnstileEnabled()).toBe(true);
  });

  it("uses a trimmed comma-separated TURNSTILE_HOSTNAMES allowlist", () => {
    process.env.TURNSTILE_HOSTNAMES = " app.example.com, localhost ,,";

    expect(getTurnstileAllowedHostnames()).toEqual([
      "app.example.com",
      "localhost",
    ]);
  });

  it("falls back to the BETTER_AUTH_URL hostname", () => {
    process.env.BETTER_AUTH_URL = "http://localhost:3000";

    expect(getTurnstileAllowedHostnames()).toEqual(["localhost"]);
  });

  it("creates the sign-up captcha plugin with action and hostname checks", () => {
    process.env.TURNSTILE_SITE_KEY = "site-key";
    process.env.TURNSTILE_SECRET = "secret";
    process.env.TURNSTILE_HOSTNAMES = "localhost";
    process.env.TURNSTILE_SITEVERIFY_URL = "http://127.0.0.1:9999/siteverify";

    const plugin = createTurnstileCaptchaPlugin();

    expect(plugin).not.toBeNull();
    expect(plugin?.options).toMatchObject({
      provider: "cloudflare-turnstile",
      secretKey: "secret",
      endpoints: ["/sign-up/email"],
      expectedAction: "signup",
      allowedHostnames: ["localhost"],
      siteVerifyURLOverride: "http://127.0.0.1:9999/siteverify",
    });
  });

  it("does not create the captcha plugin while Turnstile is disabled", () => {
    expect(createTurnstileCaptchaPlugin()).toBeNull();
  });
});
