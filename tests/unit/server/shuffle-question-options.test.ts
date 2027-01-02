import { beforeEach, describe, expect, it, vi } from "vitest";
import { dbGetQuestionByIdAndAuthor } from "@/db/questions/get-questions";
import { dbShuffleQuestionOptions } from "@/db/questions/mutate-question";
import * as serverModule from "@/server/questions/mutate-question";
import { executeServerFn, loadServerFnStub } from "../helpers/server-fn";

// Shuffle options contract:
// - The fn declares POST and accepts only a positive questionId.
// - Ownership runs first through dbGetQuestionByIdAndAuthor.
// - A free-text question is rejected before any shuffle work.
// - The stored breakdown and question row stay untouched; only the
//   options order changes through dbShuffleQuestionOptions.
// - A database failure becomes "Could not shuffle options" with the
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
    questionType: "multiple_choice",
    breakdown: "Stored breakdown",
    position: 0,
    options: [
      { optionText: "One", position: 0, isCorrect: false },
      { optionText: "Two", position: 1, isCorrect: true },
    ],
  })),
}));

vi.mock("@/db/questions/mutate-question", () => ({
  dbCreateQuestion: vi.fn(),
  dbDeleteQuestion: vi.fn(),
  dbUpdateQuestion: vi.fn(),
  dbShuffleQuestionOptions: vi.fn(async () => [
    { optionText: "Two", isCorrect: true },
    { optionText: "One", isCorrect: false },
  ]),
}));

const payload = { questionId: 11 };
const dbGetQuestionByIdAndAuthorMock = vi.mocked(dbGetQuestionByIdAndAuthor);
const dbShuffleQuestionOptionsMock = vi.mocked(dbShuffleQuestionOptions);

beforeEach(() => {
  vi.clearAllMocks();
  dbGetQuestionByIdAndAuthorMock.mockResolvedValue({
    id: 11,
    assignmentId: 7,
    questionText: "Stored question text",
    answer: "Stored answer",
    questionType: "multiple_choice",
    breakdown: "Stored breakdown",
    position: 0,
    options: [
      { optionText: "One", position: 0, isCorrect: false },
      { optionText: "Two", position: 1, isCorrect: true },
    ],
  } as unknown as Awaited<ReturnType<typeof dbGetQuestionByIdAndAuthor>>);
  dbShuffleQuestionOptionsMock.mockResolvedValue([
    { optionText: "Two", isCorrect: true },
    { optionText: "One", isCorrect: false },
  ]);
});

describe("shuffleQuestionOptions", () => {
  it("declares POST as its HTTP method", () => {
    const fn = (serverModule as Record<string, unknown>)
      .shuffleQuestionOptions as { method: string } | undefined;
    expect(fn?.method).toBe("POST");
  });

  it("shuffles the stored options of an owned multiple-choice question", async () => {
    const fn = await loadServerFnStub(
      "@/server/questions/mutate-question.ts",
      "shuffleQuestionOptions",
    );
    const response = await executeServerFn(fn, payload);

    expect(response.result).toEqual([
      { optionText: "Two", isCorrect: true },
      { optionText: "One", isCorrect: false },
    ]);
    expect(dbGetQuestionByIdAndAuthorMock).toHaveBeenCalledWith(11, "user-1");
    expect(dbShuffleQuestionOptionsMock).toHaveBeenCalledWith(11);
  });

  it("answers 'Question not found' for a non-author or unknown id", async () => {
    dbGetQuestionByIdAndAuthorMock.mockResolvedValueOnce(undefined);
    const fn = await loadServerFnStub(
      "@/server/questions/mutate-question.ts",
      "shuffleQuestionOptions",
    );
    const response = await executeServerFn(fn, payload);

    expect((response.error as Error).message).toBe("Question not found");
    expect(dbShuffleQuestionOptionsMock).not.toHaveBeenCalled();
  });

  it("rejects a free-text question before any shuffle work", async () => {
    dbGetQuestionByIdAndAuthorMock.mockResolvedValueOnce({
      id: 11,
      assignmentId: 7,
      questionText: "Stored question text",
      answer: "Stored answer",
      questionType: "free_text",
      breakdown: "Stored breakdown",
      position: 0,
      options: [],
    } as unknown as Awaited<ReturnType<typeof dbGetQuestionByIdAndAuthor>>);
    const fn = await loadServerFnStub(
      "@/server/questions/mutate-question.ts",
      "shuffleQuestionOptions",
    );
    const response = await executeServerFn(fn, payload);

    expect((response.error as Error).message).toBe(
      "Only multiple-choice questions can be shuffled",
    );
    expect(dbShuffleQuestionOptionsMock).not.toHaveBeenCalled();
  });

  it("wraps a database failure in a clear error", async () => {
    const cause = new Error("SQLITE_BUSY");
    dbShuffleQuestionOptionsMock.mockRejectedValueOnce(cause);
    const fn = await loadServerFnStub(
      "@/server/questions/mutate-question.ts",
      "shuffleQuestionOptions",
    );
    const response = await executeServerFn(fn, payload);
    const error = response.error as Error;

    expect(error.message).toBe("Could not shuffle options");
    expect(error.cause).toBe(cause);
  });

  it("rejects an invalid payload before any database call", async () => {
    const fn = await loadServerFnStub(
      "@/server/questions/mutate-question.ts",
      "shuffleQuestionOptions",
    );
    const response = await executeServerFn(fn, { questionId: -1 });

    expect(response.error).toBeDefined();
    expect(dbGetQuestionByIdAndAuthorMock).not.toHaveBeenCalled();
    expect(dbShuffleQuestionOptionsMock).not.toHaveBeenCalled();
  });
});
