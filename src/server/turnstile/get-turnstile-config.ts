import { createServerFn } from "@tanstack/react-start";
import { env } from "@/lib/env";
import { TURNSTILE_ACTION } from "@/lib/turnstile-constants";

export type TurnstileConfig = {
  siteKey: string;
  action: string;
};

/**
 * Returns the public widget settings for /sign-up. The Turnstile secret
 * stays on the server and is used only by better-auth siteverify.
 */
export const getTurnstileConfig = createServerFn({
  method: "GET",
}).handler(async (): Promise<TurnstileConfig> => {
  return {
    siteKey: env("TURNSTILE_SITE_KEY"),
    action: TURNSTILE_ACTION,
  };
});
