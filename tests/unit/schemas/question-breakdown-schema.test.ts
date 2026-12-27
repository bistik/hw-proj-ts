import { describe, expect, it } from "vitest";
import { questionUpdateFormSchema } from "@/schemas/course-schema";

// Issue #118, test-driven development red phase: the question update
// payload carries the solution breakdown. The contract:
// - breakdown is a string of at most 20000 characters.
// - The schema keeps the string, including line breaks.
// - An empty breakdown is valid, so the author can clear the field.

const basePayload = {
  questionId: 11,
  questionType: "free_text" as const,
  questionText: "What is 2 + 2?",
  answer: "4",
};

describe("questionUpdateFormSchema breakdown (issue #118)", () => {
  it("accepts and keeps a breakdown with line breaks", () => {
    const breakdown = "1. Add the numbers.\n2. Write the sum.";
    const result = questionUpdateFormSchema.safeParse({
      ...basePayload,
      breakdown,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.breakdown).toBe(breakdown);
    }
  });

  it("accepts an empty breakdown so the author can clear it", () => {
    const result = questionUpdateFormSchema.safeParse({
      ...basePayload,
      breakdown: "",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.breakdown).toBe("");
    }
  });

  it("rejects a missing breakdown", () => {
    const result = questionUpdateFormSchema.safeParse(basePayload);
    expect(result.success).toBe(false);
  });

  it("accepts a breakdown of exactly 20000 characters", () => {
    const breakdown = "a".repeat(20000);
    const result = questionUpdateFormSchema.safeParse({
      ...basePayload,
      breakdown,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.breakdown).toHaveLength(20000);
    }
  });

  it("rejects a breakdown longer than 20000 characters", () => {
    const result = questionUpdateFormSchema.safeParse({
      ...basePayload,
      breakdown: "a".repeat(20001),
    });
    expect(result.success).toBe(false);
  });
});
