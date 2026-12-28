import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  createQuestionsTables,
  seedAssignment,
  seedCourse,
  seedMultipleChoiceQuestion,
  seedMultipleChoiceQuestionWithoutCorrectOption,
  seedQuestion,
  seedUser,
} from "../helpers/db";
import { executeServerFn, loadServerFnStub } from "../helpers/server-fn";

// Issue #120, test-driven development red phase: the author assignment
// Questions tab needs each question row's number, answer, and breakdown
// status. For a multiple-choice question the answer shows its option
// letter (A, B, C, ...) from the correct option's display position.
//
// Contract:
// - getQuestions adds correctOptionLetter to a multiple-choice row.
// - The letter comes from the correct option position in display order,
//   so the third option maps to "C".
// - A free-text row has no correct option letter (null or undefined).
// - The existing question fields (answer, breakdown) stay on the result.

vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn(async () => ({ id: "author-120" })),
}));

describe("getQuestions row details (issue #120)", () => {
  beforeAll(async () => {
    await createQuestionsTables();
    await seedUser("author-120");
  });

  it("returns the correct option letter for a multiple-choice question", async () => {
    await seedCourse(12000, "author-120");
    await seedAssignment(12001, 12000);

    const freeTextId = await seedQuestion(
      12001,
      "What is the capital of France?",
      "Paris",
      0,
    );
    const multipleChoiceId = await seedMultipleChoiceQuestion(
      12001,
      "Pick the largest number",
      [
        { optionText: "One", isCorrect: false },
        { optionText: "Two", isCorrect: false },
        { optionText: "Three", isCorrect: true },
      ],
      1,
    );

    const fn = await loadServerFnStub(
      "@/server/questions/get-questions.ts",
      "getQuestions",
    );
    const response = await executeServerFn(fn, 12001);
    const rows = response.result as Array<Record<string, unknown>>;

    expect(response.error).toBeUndefined();
    expect(rows).toHaveLength(2);

    const freeText = rows.find((row) => row.id === freeTextId);
    const multipleChoice = rows.find(
      (row) => row.id === multipleChoiceId,
    );

    expect(freeText?.answer).toBe("Paris");
    expect(freeText?.correctOptionLetter ?? null).toBeNull();

    expect(multipleChoice?.answer).toBe("Three");
    expect(multipleChoice?.correctOptionLetter).toBe("C");
  });

  it("falls back to matching the answer text when no option is marked correct", async () => {
    await seedCourse(12002, "author-120");
    await seedAssignment(12003, 12002);

    const multipleChoiceId = await seedMultipleChoiceQuestionWithoutCorrectOption(
      12003,
      "Pick the second option",
      ["Alpha", "Beta", "Gamma"],
      "Beta",
      0,
    );

    const fn = await loadServerFnStub(
      "@/server/questions/get-questions.ts",
      "getQuestions",
    );
    const response = await executeServerFn(fn, 12003);
    const rows = response.result as Array<Record<string, unknown>>;
    const row = rows.find((candidate) => candidate.id === multipleChoiceId);

    expect(response.error).toBeUndefined();
    expect(row?.correctOptionLetter).toBe("B");
  });
});
