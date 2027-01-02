import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { TurnstileApi } from "@/lib/turnstile-client";
import { loadTurnstileScript } from "@/lib/turnstile-client";

export type TurnstileWidgetHandle = {
  /** Clears the widget and asks Turnstile for a fresh single-use token. */
  reset: () => void;
};

type TurnstileWidgetProps = {
  siteKey: string;
  action: string;
  onToken: (token: string | null) => void;
};

/**
 * Renders one Cloudflare Turnstile widget in explicit mode.
 *
 * The parent stores the token and calls reset() after a failed request.
 * Turnstile tokens are single-use, so a failed sign-up must not reuse one.
 */
export const TurnstileWidget = forwardRef<
  TurnstileWidgetHandle,
  TurnstileWidgetProps
>(function TurnstileWidget({ siteKey, action, onToken }, ref) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const turnstileRef = useRef<TurnstileApi | null>(null);
  const onTokenRef = useRef(onToken);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  useImperativeHandle(
    ref,
    () => ({
      reset() {
        const turnstile = turnstileRef.current;
        const widgetId = widgetIdRef.current;
        if (!turnstile || !widgetId) return;
        onTokenRef.current(null);
        turnstile.reset(widgetId);
      },
    }),
    [],
  );

  useEffect(() => {
    let cancelled = false;
    onTokenRef.current(null);
    setLoadError(false);

    loadTurnstileScript()
      .then((turnstile) => {
        if (cancelled || !containerRef.current) return;
        turnstileRef.current = turnstile;
        const widgetId = turnstile.render(containerRef.current, {
          sitekey: siteKey,
          action,
          callback: (token) => onTokenRef.current(token),
          "expired-callback": () => onTokenRef.current(null),
          "timeout-callback": () => onTokenRef.current(null),
          "error-callback": () => onTokenRef.current(null),
        });
        widgetIdRef.current = widgetId;
        if (cancelled) {
          turnstile.remove(widgetId);
          widgetIdRef.current = null;
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error("Could not load Turnstile", error);
        onTokenRef.current(null);
        setLoadError(true);
      });

    return () => {
      cancelled = true;
      const turnstile = turnstileRef.current;
      const widgetId = widgetIdRef.current;
      if (turnstile && widgetId) {
        turnstile.remove(widgetId);
      }
      widgetIdRef.current = null;
      turnstileRef.current = null;
    };
  }, [siteKey, action]);

  return (
    <div>
      <div
        ref={containerRef}
        className="cf-turnstile"
        data-sitekey={siteKey}
        data-action={action}
      />
      {loadError && (
        <p role="alert" className="label text-error">
          Could not load the verification widget. Reload the page and try
          again.
        </p>
      )}
    </div>
  );
});
