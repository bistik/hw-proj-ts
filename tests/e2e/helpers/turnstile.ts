import type { Page } from "@playwright/test";

export const E2E_TURNSTILE_TOKEN = "e2e-turnstile-token";

type MockTurnstileState = {
  renderCount: number;
  resetCount: number;
  removedCount: number;
};

type MockTurnstileWindow = Window & {
  turnstile?: {
    render: (
      container: HTMLElement | string,
      options: {
        callback?: (token: string) => void;
        [key: string]: unknown;
      },
    ) => string;
    reset: (widgetId: string) => void;
    remove: (widgetId: string) => void;
  };
  __turnstileMock?: MockTurnstileState;
};

type MockTurnstileOptions = {
  token?: string;
  autoIssue?: boolean;
};

/**
 * Installs a deterministic browser-side Turnstile stand-in. It keeps the
 * app's real widget lifecycle (render, reset, remove) and callback contract
 * while avoiding the external Cloudflare script in E2E runs.
 */
export async function installMockTurnstile(
  page: Page,
  { token = E2E_TURNSTILE_TOKEN, autoIssue = true }: MockTurnstileOptions = {},
): Promise<void> {
  await page.addInitScript(
    ({ token, autoIssue }) => {
      const mockWindow = window as unknown as MockTurnstileWindow;
      const state: MockTurnstileState = {
        renderCount: 0,
        resetCount: 0,
        removedCount: 0,
      };
      const widgets = new Map<
        string,
        { callback?: (token: string) => void }
      >();
      mockWindow.__turnstileMock = state;

      mockWindow.turnstile = {
        render(container, options) {
          state.renderCount += 1;
          const widgetId = `mock-turnstile-${state.renderCount}`;
          widgets.set(widgetId, options);
          const host =
            typeof container === "string"
              ? document.querySelector<HTMLElement>(container)
              : container;
          if (host) {
            const badge = document.createElement("div");
            badge.dataset.testid = "mock-turnstile";
            badge.textContent = "Verification passed";
            host.replaceChildren(badge);
          }
          if (autoIssue) {
            window.setTimeout(() => options.callback?.(token), 0);
          }
          return widgetId;
        },
        reset(widgetId) {
          state.resetCount += 1;
          const widget = widgets.get(widgetId);
          if (widget && autoIssue) {
            window.setTimeout(() => widget.callback?.(token), 0);
          }
        },
        remove(widgetId) {
          state.removedCount += 1;
          widgets.delete(widgetId);
        },
      };
    },
    { token, autoIssue },
  );
}

export async function readMockTurnstileState(
  page: Page,
): Promise<MockTurnstileState> {
  return page.evaluate(
    () =>
      (window as unknown as MockTurnstileWindow).__turnstileMock ?? {
        renderCount: 0,
        resetCount: 0,
        removedCount: 0,
      },
  );
}
