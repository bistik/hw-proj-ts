export type TurnstileWidgetOptions = {
  sitekey: string;
  action?: string;
  callback?: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: () => void;
  "timeout-callback"?: () => void;
};

export type TurnstileApi = {
  render: (
    container: HTMLElement | string,
    options: TurnstileWidgetOptions,
  ) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

type TurnstileWindow = Window & { turnstile?: TurnstileApi };

const TURNSTILE_SCRIPT_URL =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let scriptPromise: Promise<TurnstileApi> | null = null;

/**
 * Loads the Turnstile script once and resolves with the global API.
 * Explicit rendering keeps the widget under React lifecycle control, so
 * the form can reset its single-use token after a failed submission.
 */
export function loadTurnstileScript(): Promise<TurnstileApi> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Turnstile loads only in the browser"));
  }

  const turnstileWindow = window as TurnstileWindow;
  if (turnstileWindow.turnstile) {
    return Promise.resolve(turnstileWindow.turnstile);
  }

  if (!scriptPromise) {
    scriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = TURNSTILE_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.onload = () => {
        if (turnstileWindow.turnstile) {
          resolve(turnstileWindow.turnstile);
        } else {
          script.remove();
          scriptPromise = null;
          reject(new Error("Turnstile script loaded without its API"));
        }
      };
      script.onerror = () => {
        script.remove();
        scriptPromise = null;
        reject(new Error("Could not load the Turnstile script"));
      };
      document.head.appendChild(script);
    });
  }

  return scriptPromise;
}
