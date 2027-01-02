import { createServerFn } from "@tanstack/react-start";
import {
  getTurnstileSiteKey,
  isTurnstileEnabled,
} from "@/lib/turnstile";
import { TURNSTILE_ACTION } from "@/lib/turnstile-constants";

export type TurnstileClientConfig = {
  enabled: boolean;
  siteKey: string | null;
  action: string;
};

/**
 * Returns only the public widget settings. The secret stays on the server.
 * The /sign-up route uses this loader to decide whether to render Turnstile.
 */
export const getTurnstileConfig = createServerFn({
  method: "GET",
}).handler(async (): Promise<TurnstileClientConfig> => {
  const enabled = isTurnstileEnabled();
  return {
    enabled,
    siteKey: enabled ? getTurnstileSiteKey() : null,
    action: TURNSTILE_ACTION,
  };
});
