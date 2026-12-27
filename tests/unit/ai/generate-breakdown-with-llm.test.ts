import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as llmModule from "@/lib/ai/llm";

// Issue #118, test-driven development red phase: these tests fail until
// generateBreakdownWithLlm exists in src/lib/ai/llm.ts. The contract:
// - The fn wraps the OpenAI SDK chat completions API like
//   generateQuestionsWithLlm: OPENCODE_API_KEY, OPENCODE_MODEL,
//   OPENCODE_BASE_URL, the 30-second timeout, no retries, the custom
//   user agent, and the x-opencode-session header.
// - The fn returns the plain text breakdown and keeps its line breaks.
// - An empty or whitespace-only response is rejected.
// - The output length is bounded to the 20000-character form maximum.
// - A failed request is not retried.

type ChatMessage = { role: string; content: string };
type BreakdownOptions = { session: string };

function generateBreakdownWithLlm(
  messages: ChatMessage[],
  options: BreakdownOptions,
): Promise<string> {
  const fn = (llmModule as Record<string, unknown>)
    .generateBreakdownWithLlm as
    | ((messages: ChatMessage[], options: BreakdownOptions) => Promise<string>)
    | undefined;
  if (typeof fn !== "function") {
    throw new Error(
      "generateBreakdownWithLlm is not exported from src/lib/ai/llm.ts",
    );
  }
  return fn(messages, options);
}

const messages = [
  { role: "system", content: "system prompt" },
  { role: "user", content: "user prompt" },
];

const defaultOptions = { session: "unit-breakdown-session" };

const validContent = "1. Add 2 and 2.\n2. Write the sum.";

let respondContent = validContent;
let respondStatus = 200;

type CapturedRequest = {
  url: string;
  method: string;
  authorization: string | null;
  userAgent: string | null;
  session: string | null;
  body: {
    model: string;
    messages: Array<{ role: string; content: string }>;
  };
};

const capturedRequests: CapturedRequest[] = [];

function chatCompletionResponse(content: string): Response {
  return new Response(
    JSON.stringify({
      id: "chatcmpl-breakdown-unit-test",
      object: "chat.completion",
      created: 1730000000,
      model: "mimo-v2.6-flash",
      choices: [
        {
          index: 0,
          message: { role: "assistant", content },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

async function fetchMock(
  input: unknown,
  init?: RequestInit,
): Promise<Response> {
  const request =
    input instanceof Request ? input : new Request(String(input), init);
  capturedRequests.push({
    url: request.url,
    method: request.method,
    authorization: request.headers.get("authorization"),
    userAgent: request.headers.get("user-agent"),
    session: request.headers.get("x-opencode-session"),
    body: await request.json(),
  });
  if (respondStatus !== 200) {
    return new Response("upstream error", { status: respondStatus });
  }
  return chatCompletionResponse(respondContent);
}

beforeEach(() => {
  capturedRequests.length = 0;
  respondContent = validContent;
  respondStatus = 200;
  process.env.OPENCODE_API_KEY = "unit-test-key";
  delete process.env.OPENCODE_MODEL;
  delete process.env.OPENCODE_BASE_URL;
  vi.stubGlobal("fetch", vi.fn(fetchMock));
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.OPENCODE_API_KEY;
  delete process.env.OPENCODE_MODEL;
  delete process.env.OPENCODE_BASE_URL;
});

describe("generateBreakdownWithLlm (issue #118)", () => {
  it("posts the messages and returns the plain text breakdown with line breaks", async () => {
    const breakdown = await generateBreakdownWithLlm(messages, defaultOptions);

    expect(breakdown).toBe(validContent);
    expect(capturedRequests).toHaveLength(1);
    const request = capturedRequests[0]!;
    expect(request.url).toContain("/chat/completions");
    expect(request.method).toBe("POST");
    expect(request.authorization).toBe("Bearer unit-test-key");
    expect(request.body.model).toBe("mimo-v2.6-flash");
    expect(request.body.messages).toEqual(messages);
    expect(request.userAgent).toBe("hw-proj-ts/1.0");
    expect(request.session).toBe("unit-breakdown-session");
  });

  it("uses OPENCODE_MODEL and OPENCODE_BASE_URL when they are set", async () => {
    process.env.OPENCODE_MODEL = "unit-breakdown-model";
    process.env.OPENCODE_BASE_URL = "https://mock.example/v1";

    await generateBreakdownWithLlm(messages, defaultOptions);

    expect(capturedRequests).toHaveLength(1);
    expect(capturedRequests[0]!.url.startsWith("https://mock.example/v1")).toBe(
      true,
    );
    expect(capturedRequests[0]!.body.model).toBe("unit-breakdown-model");
  });

  it("throws a clear error when OPENCODE_API_KEY is not set", async () => {
    delete process.env.OPENCODE_API_KEY;

    await expect(
      generateBreakdownWithLlm(messages, defaultOptions),
    ).rejects.toThrow(/OPENCODE_API_KEY/);
    expect(capturedRequests).toHaveLength(0);
  });

  it("rejects an empty or whitespace-only response", async () => {
    respondContent = "   \n\t  ";

    await expect(
      generateBreakdownWithLlm(messages, defaultOptions),
    ).rejects.toThrow(/empty|breakdown/i);
  });

  it("bounds the returned breakdown to 20000 characters", async () => {
    respondContent = `1. ${"a".repeat(25000)}`;

    const breakdown = await generateBreakdownWithLlm(messages, defaultOptions);

    expect(breakdown.length).toBeLessThanOrEqual(20000);
    expect(breakdown.startsWith("1. ")).toBe(true);
  });

  it("does not retry a failed request", async () => {
    respondStatus = 500;

    await expect(
      generateBreakdownWithLlm(messages, defaultOptions),
    ).rejects.toThrow();
    expect(capturedRequests).toHaveLength(1);
  });
});
