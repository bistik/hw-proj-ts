import { beforeEach, describe, expect, it, vi } from "vitest";
import { dbGetQuestionByIdAndAssignment } from "@/db/questions/get-questions";
import { dbIsSubmissionSubmitted } from "@/db/assignments/submissions/get-submission";
import { executeServerFn, loadServerFnStub } from "../helpers/server-fn";

// Issue #118, test-driven development red phase: getStudentQuestion
// carries the breakdown to a student only after submission, using the
// exact gate as the correct answer. The contract:
// - While the submission is in progress, the returned question has
//   breakdown undefined (and answer undefined).
// - After the submission is submitted, the returned question includes
//   the stored breakdown with its line breaks.
// - dbGetQuestionsForStudent never returns breakdown.

vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn(async () => ({ id: "student-1" })),
}));

vi.mock("@/db/assignments/get-assignment", () => ({
  dbGetAssignment: vi.fn(async () => ({
    id: 7,
    courseId: 10,
  })),
  dbGetAssignmentByIdAndAuthor: vi.fn(),
}));

vi.mock("@/db/authz", () => ({
  requireUserEnrolledInCourse: vi.fn(async () => undefined),
}));

vi.mock("@/db/questions/get-questions", () => ({
  dbGetQuestionsByAssignment: vi.fn(),
  dbGetQuestionByIdAndAuthor: vi.fn(),
  dbGetQuestionsForStudent: vi.fn(),
  dbGetQuestionByIdAndAssignment: vi.fn(),
  dbGetNextQuestionByPosition: vi.fn(),
  dbGetPreviousQuestionByPosition: vi.fn(),
}));

vi.mock("@/db/assignments/submissions/get-submission", () => ({
  dbIsSubmissionSubmitted: vi.fn(async () => false),
}));

const BREAKDOWN = "1. Add 2 and 2.\n2. Write the sum as 4.";

const storedQuestion = {
  id: 11,
  assignmentId: 7,
  questionText: "What is 2 + 2?",
  answer: "4",
  breakdown: BREAKDOWN,
  questionType: "free_text",
  position: 0,
  options: [],
};

const dbGetQuestionByIdAndAssignmentMock = vi.mocked(
  dbGetQuestionByIdAndAssignment,
);
const dbIsSubmissionSubmittedMock = vi.mocked(dbIsSubmissionSubmitted);

const payload = { assignmentId: 7, questionId: 11 };

beforeEach(() => {
  vi.clearAllMocks();
  dbGetQuestionByIdAndAssignmentMock.mockResolvedValue(
    storedQuestion as unknown as Awaited<
      ReturnType<typeof dbGetQuestionByIdAndAssignment>
    >,
  );
  dbIsSubmissionSubmittedMock.mockResolvedValue(false);
});

describe("getStudentQuestion breakdown gate (issue #118)", () => {
  it("hides breakdown from an unsubmitted student", async () => {
    const fn = await loadServerFnStub(
      "@/server/questions/get-questions.ts",
      "getStudentQuestion",
    );

    const response = await executeServerFn(fn, payload);
    const result = response.result as {
      question: Record<string, unknown> & {
        breakdown?: unknown;
        answer?: unknown;
      };
    };

    expect(dbIsSubmissionSubmittedMock).toHaveBeenCalledWith(7, "student-1");
    expect(result.question.breakdown).toBeUndefined();
    expect(result.question.answer).toBeUndefined();
  });

  it("returns breakdown after the student submitted the assignment", async () => {
    dbIsSubmissionSubmittedMock.mockResolvedValueOnce(true);
    const fn = await loadServerFnStub(
      "@/server/questions/get-questions.ts",
      "getStudentQuestion",
    );

    const response = await executeServerFn(fn, payload);
    const result = response.result as {
      question: Record<string, unknown> & {
        breakdown?: unknown;
        answer?: unknown;
      };
    };

    expect(dbIsSubmissionSubmittedMock).toHaveBeenCalledWith(7, "student-1");
    expect(result.question.breakdown).toBe(BREAKDOWN);
    expect(result.question.answer).toBe("4");
  });
});
