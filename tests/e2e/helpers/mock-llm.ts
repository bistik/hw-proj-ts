import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

// The E2E webServer gets OPENCODE_BASE_URL pointed at this local service
// (see playwright.config.ts), so the breakdown specs exercise the real
// server fn and OpenAI client without a network call to the real model.
export const MOCK_LLM_PORT = 3199;
export const MOCK_LLM_BASE_URL = `http://127.0.0.1:${MOCK_LLM_PORT}/v1`;

export type MockLlmRequest = {
  model: string;
  messages: Array<{ role: string; content: string }>;
};

export type MockLlmResult = {
  status?: number;
  content?: string;
};

export type MockLlm = {
  requests: MockLlmRequest[];
  close: () => Promise<void>;
};

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      body += chunk;
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function sendJson(
  res: ServerResponse,
  status: number,
  payload: unknown,
): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(payload));
}

/**
 * Starts a mock OpenAI-compatible chat completions server on the fixed
 * E2E port. The handler decides the status and message content for each
 * request, so a spec can return a breakdown, fail, or return an empty
 * response. The server captures every request body for assertions.
 */
export async function startMockLlm(
  handler: (
    request: MockLlmRequest,
  ) => MockLlmResult | Promise<MockLlmResult>,
): Promise<MockLlm> {
  const requests: MockLlmRequest[] = [];
  const server = createServer(async (req, res) => {
    if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw) as MockLlmRequest;
      requests.push(body);
      const result = await handler(body);
      const status = result.status ?? 200;
      if (status !== 200) {
        res.writeHead(status, { "content-type": "text/plain" });
        res.end("mock LLM failure");
        return;
      }
      sendJson(res, 200, {
        id: "chatcmpl-e2e-mock",
        object: "chat.completion",
        created: 1730000000,
        model: body.model,
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: result.content ?? "" },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
      });
    } catch (err) {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end(String(err));
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(MOCK_LLM_PORT, "127.0.0.1", resolve);
  });

  return {
    requests,
    close: async () => {
      server.closeAllConnections?.();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}
