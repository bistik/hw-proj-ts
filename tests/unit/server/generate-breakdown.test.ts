import { beforeEach, describe, expect, it, vi } from "vitest";
import { dbGetQuestionByIdAndAuthor } from "@/db/questions/get-questions";
import { dbUpdateQuestion } from "@/db/questions/mutate-question";
import * as promptModule from "@/lib/ai/prompt";
import * as llmModule from "@/lib/ai/llm";
import { executeServerFn, loadServerFnStub } from "../helpers/server-fn";

// Issue #118, test-driven development red phase: these tests fail until
// generateBreakdown exists in src/server/questions/generate-breakdown.ts.
// The contract:
// - The fn declares POST as its HTTP method.
// - The payload passes a Zod validator carrying questionId, question
//   text, question type, answer, and options.
// - An empty question text or answer is rejected before the database or
//   the LLM is touched.
// - The fn checks ownership through dbGetQuestionByIdAndAuthor with the
//   session user. A non-author is rejected and the LLM is not called.
// - The prompt and LLM call receive the current form values, not the
//   stored row, so an unsaved edit is part of the breakdown.
// - The fn returns the text only. It does not write to the database.
// - An LLM failure becomes a clear breakdown error and keeps the
//   original error as its cause.

vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn(async () => ({ id: "user-1" })),
}));

vi.mock("@/db/questions/get-questions", () => ({
  dbGetQuestionByIdAndAuthor: vi.fn(async () => ({
    id: 11,
    assignmentId: 7,
    questionText: "Stored question text",
    answer: "Stored answer",
    questionType: "free_text",
    breakdown: null,
    position: 0,
    options: [],
  })),
}));

vi.mock("@/db/questions/mutate-question", () => ({
  dbUpdateQuestion: vi.fn(),
}));

vi.mock("@/lib/ai/prompt", () => ({
  buildBreakdownPrompt: vi.fn(() => [
    { role: "system", content: "system prompt" },
    { role: "user", content: "user prompt" },
  ]),
}));

vi.mock("@/lib/ai/llm", () => ({
  generateBreakdownWithLlm: vi.fn(
    async () => "1. Add 2 and 2.\n2. Write the sum.",
  ),
}));

const prompt = promptModule as unknown as {
  buildBreakdownPrompt: ReturnType<typeof vi.fn>;
};
const llm = llmModule as unknown as {
  generateBreakdownWithLlm: ReturnType<typeof vi.fn>;
};

const dbGetQuestionByIdAndAuthorMock = vi.mocked(dbGetQuestionByIdAndAuthor);
const dbUpdateQuestionMock = vi.mocked(dbUpdateQuestion);
const buildBreakdownPromptMock = prompt.buildBreakdownPrompt;
const generateBreakdownWithLlmMock = llm.generateBreakdownWithLlm;

const promptMessages = [
  { role: "system", content: "system prompt" },
  { role: "user", content: "user prompt" },
];

const BREAKDOWN = "1. Add 2 and 2.\n2. Write the sum.";

const payload = {
  questionId: 11,
  questionType: "free_text",
  questionText: "What is 2 + 2?",
  answer: "4",
  options: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  dbGetQuestionByIdAndAuthorMock.mockResolvedValue({
    id: 11,
    assignmentId: 7,
    questionText: "Stored question text",
    answer: "Stored answer",
    questionType: "free_text",
    breakdown: null,
    position: 0,
    options: [],
  } as unknown as Awaited<ReturnType<typeof dbGetQuestionByIdAndAuthor>>);
  buildBreakdownPromptMock.mockReturnValue(promptMessages);
  generateBreakdownWithLlmMock.mockResolvedValue(BREAKDOWN);
});

describe("generateBreakdown (issue #118)", () => {
  it("declares POST as its HTTP method", async () => {
    const serverModule = await import(
      "@/server/questions/generate-breakdown"
    );
    const fn = (serverModule as Record<string, unknown>).generateBreakdown as
      | { method: string }
      | undefined;
    expect(fn?.method).toBe("POST");
  });

  it("returns the generated breakdown for the current form values without saving", async () => {
    const fn = await loadServerFnStub(
      "@/server/questions/generate-breakdown.ts",
      "generateBreakdown",
    );
    const response = await executeServerFn(fn, payload);

    expect(response.result).toBe(BREAKDOWN);
    expect(dbGetQuestionByIdAndAuthorMock).toHaveBeenCalledWith(11, "user-1");
    expect(buildBreakdownPromptMock).toHaveBeenCalledWith({
      questionText: payload.questionText,
      questionType: payload.questionType,
      answer: payload.answer,
      options: payload.options,
    });
    expect(generateBreakdownWithLlmMock).toHaveBeenCalledTimes(1);
    expect(generateBreakdownWithLlmMock).toHaveBeenCalledWith(promptMessages, {
      session: "hw-proj-ts-question-11",
    });
    expect(dbUpdateQuestionMock).not.toHaveBeenCalled();
  });

  it("passes multiple-choice options and the current answer to the prompt", async () => {
    const multipleChoicePayload = {
      questionId: 11,
      questionType: "multiple_choice",
      questionText: "1 + 1 = ?",
      answer: "Two",
      options: [
        { optionText: "One", isCorrect: false },
        { optionText: "Two", isCorrect: true },
      ],
    };
    const fn = await loadServerFnStub(
      "@/server/questions/generate-breakdown.ts",
      "generateBreakdown",
    );

    const response = await executeServerFn(fn, multipleChoicePayload);

    expect(response.result).toBe(BREAKDOWN);
    expect(buildBreakdownPromptMock).toHaveBeenCalledWith({
      questionText: multipleChoicePayload.questionText,
      questionType: multipleChoicePayload.questionType,
      answer: multipleChoicePayload.answer,
      options: multipleChoicePayload.options,
    });
    expect(dbUpdateQuestionMock).not.toHaveBeenCalled();
  });

  it("rejects a non-author before calling the LLM", async () => {
    dbGetQuestionByIdAndAuthorMock.mockResolvedValueOnce(undefined);
    const fn = await loadServerFnStub(
      "@/server/questions/generate-breakdown.ts",
      "generateBreakdown",
    );

    const response = await executeServerFn(fn, payload);
    const error = response.error as Error;

    expect(error.message).toBe("Question not found");
    expect(buildBreakdownPromptMock).not.toHaveBeenCalled();
    expect(generateBreakdownWithLlmMock).not.toHaveBeenCalled();
    expect(dbUpdateQuestionMock).not.toHaveBeenCalled();
  });

  it("rejects an empty question text before any database or LLM work", async () => {
    const fn = await loadServerFnStub(
      "@/server/questions/generate-breakdown.ts",
      "generateBreakdown",
    );

    for (const questionText of ["", "   "]) {
      const response = await executeServerFn(fn, {
        ...payload,
        questionText,
      });
      expect(response.error).toBeDefined();
    }
    expect(dbGetQuestionByIdAndAuthorMock).not.toHaveBeenCalled();
    expect(buildBreakdownPromptMock).not.toHaveBeenCalled();
    expect(generateBreakdownWithLlmMock).not.toHaveBeenCalled();
  });

  it("rejects an empty answer before any database or LLM work", async () => {
    const fn = await loadServerFnStub(
      "@/server/questions/generate-breakdown.ts",
      "generateBreakdown",
    );

    for (const answer of ["", "   "]) {
      const response = await executeServerFn(fn, { ...payload, answer });
      expect(response.error).toBeDefined();
    }
    expect(dbGetQuestionByIdAndAuthorMock).not.toHaveBeenCalled();
    expect(buildBreakdownPromptMock).not.toHaveBeenCalled();
    expect(generateBreakdownWithLlmMock).not.toHaveBeenCalled();
  });

  it("rejects an unknown question type before any database or LLM work", async () => {
    const fn = await loadServerFnStub(
      "@/server/questions/generate-breakdown.ts",
      "generateBreakdown",
    );

    const response = await executeServerFn(fn, {
      ...payload,
      questionType: "true_false",
    });

    expect(response.error).toBeDefined();
    expect(dbGetQuestionByIdAndAuthorMock).not.toHaveBeenCalled();
    expect(buildBreakdownPromptMock).not.toHaveBeenCalled();
    expect(generateBreakdownWithLlmMock).not.toHaveBeenCalled();
  });

  it("wraps an LLM failure in a clear breakdown error", async () => {
    const cause = new Error("Connection reset");
    generateBreakdownWithLlmMock.mockRejectedValueOnce(cause);
    const fn = await loadServerFnStub(
      "@/server/questions/generate-breakdown.ts",
      "generateBreakdown",
    );

    const response = await executeServerFn(fn, payload);
    const error = response.error as Error;

    expect(error.message).toMatch(/could not generate.*breakdown/i);
    expect(error.cause).toBe(cause);
    expect(dbUpdateQuestionMock).not.toHaveBeenCalled();
  });

  it("wraps an empty LLM response in the same clear breakdown error", async () => {
    const cause = new Error("The model returned an empty response.");
    generateBreakdownWithLlmMock.mockRejectedValueOnce(cause);
    const fn = await loadServerFnStub(
      "@/server/questions/generate-breakdown.ts",
      "generateBreakdown",
    );

    const response = await executeServerFn(fn, payload);
    const error = response.error as Error;

    expect(error.message).toMatch(/could not generate.*breakdown/i);
    expect(error.cause).toBe(cause);
  });
});
