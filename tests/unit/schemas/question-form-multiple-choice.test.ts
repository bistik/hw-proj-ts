import { describe, expect, it } from "vitest";
import {
  questionFormSchema,
  questionUpdateFormSchema,
} from "@/schemas/course-schema";

// Issue #114, test-driven development red phase: these tests fail until
// the question payloads support multiple-choice questions. The contract:
// - questionType is "free_text" or "multiple_choice".
// - Free text keeps its current shape: questionText, answer, assignmentId.
// - Multiple choice carries options in display order: each option has
//   optionText and isCorrect.
// - Only one answer is correct: exactly one option has isCorrect true.
// - A multiple-choice question needs at least two non-empty options.
// - The update payload holds the same type, answer/options, and questionId.

const freeTextPayload = {
  questionType: "free_text",
  questionText: "What is 2 + 2?",
  answer: "4",
  assignmentId: 7,
};

const multipleChoicePayload = {
  questionType: "multiple_choice",
  questionText: "1 + 1 = ?",
  assignmentId: 7,
  options: [
    { optionText: "1", isCorrect: false },
    { optionText: "2", isCorrect: true },
    { optionText: "3", isCorrect: false },
  ],
};

describe("questionFormSchema multiple choice (issue #114)", () => {
  it("accepts and keeps a free-text question", () => {
    const result = questionFormSchema.safeParse(freeTextPayload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.questionType).toBe("free_text");
      expect(result.data.answer).toBe("4");
    }
  });

  it("accepts and keeps a multiple-choice question with ordered options", () => {
    const result = questionFormSchema.safeParse(multipleChoicePayload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.questionType).toBe("multiple_choice");
      expect(result.data.options).toEqual(multipleChoicePayload.options);
    }
  });

  it("accepts the minimum of two options", () => {
    const result = questionFormSchema.safeParse({
      ...multipleChoicePayload,
      options: [
        { optionText: "Yes", isCorrect: true },
        { optionText: "No", isCorrect: false },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("rejects a multiple-choice question with fewer than two options", () => {
    const result = questionFormSchema.safeParse({
      ...multipleChoicePayload,
      options: [{ optionText: "Only one", isCorrect: true }],
    });
    expect(result.success).toBe(false);
  });

  it("rejects a multiple-choice question with no correct option", () => {
    const result = questionFormSchema.safeParse({
      ...multipleChoicePayload,
      options: multipleChoicePayload.options.map((option) => ({
        ...option,
        isCorrect: false,
      })),
    });
    expect(result.success).toBe(false);
  });

  it("rejects multiple correct options", () => {
    const result = questionFormSchema.safeParse({
      ...multipleChoicePayload,
      options: [
        { optionText: "1", isCorrect: true },
        { optionText: "2", isCorrect: true },
        { optionText: "3", isCorrect: false },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("rejects an empty option text", () => {
    const result = questionFormSchema.safeParse({
      ...multipleChoicePayload,
      options: [
        { optionText: "   ", isCorrect: false },
        { optionText: "2", isCorrect: true },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("reports an empty option error on the options field", () => {
    const result = questionFormSchema.safeParse({
      ...multipleChoicePayload,
      options: [
        { optionText: "   ", isCorrect: false },
        { optionText: "2", isCorrect: true },
      ],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["options"],
          message: "Option text is required",
        }),
      );
    }
  });

  it("rejects duplicate option texts after trimming", () => {
    const result = questionFormSchema.safeParse({
      ...multipleChoicePayload,
      options: [
        { optionText: "Yes", isCorrect: true },
        { optionText: "  Yes  ", isCorrect: false },
      ],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["options"],
          message: "Option texts must be unique",
        }),
      );
    }
  });

  it("rejects a missing options list for multiple choice", () => {
    const result = questionFormSchema.safeParse({
      questionType: "multiple_choice",
      questionText: "1 + 1 = ?",
      assignmentId: 7,
    });
    expect(result.success).toBe(false);
  });

  it("rejects an unknown question type", () => {
    const result = questionFormSchema.safeParse({
      ...multipleChoicePayload,
      questionType: "true_false",
    });
    expect(result.success).toBe(false);
  });
});

describe("questionUpdateFormSchema multiple choice (issue #114)", () => {
  const freeTextUpdate = {
    questionId: 11,
    breakdown: "",
    ...freeTextPayload,
  };
  const multipleChoiceUpdate = {
    questionId: 11,
    breakdown: "",
    ...multipleChoicePayload,
  };

  it("accepts a free-text update", () => {
    const result = questionUpdateFormSchema.safeParse(freeTextUpdate);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.questionType).toBe("free_text");
    }
  });

  it("accepts a multiple-choice update and keeps its options", () => {
    const result = questionUpdateFormSchema.safeParse(multipleChoiceUpdate);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.questionType).toBe("multiple_choice");
      expect(result.data.options).toEqual(multipleChoicePayload.options);
    }
  });

  it("rejects multiple correct options on update", () => {
    const result = questionUpdateFormSchema.safeParse({
      ...multipleChoiceUpdate,
      options: [
        { optionText: "1", isCorrect: true },
        { optionText: "2", isCorrect: true },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("rejects duplicate option texts on update", () => {
    const result = questionUpdateFormSchema.safeParse({
      ...multipleChoiceUpdate,
      options: [
        { optionText: "1", isCorrect: true },
        { optionText: " 1 ", isCorrect: false },
      ],
    });
    expect(result.success).toBe(false);
  });
});
