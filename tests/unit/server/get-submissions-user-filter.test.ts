import { beforeEach, describe, expect, it, vi } from "vitest";
import { dbGetSubmissionsByCourse } from "@/db/assignments/submissions/get-submission";
import { requireUserOwnsCourse } from "@/db/authz";
import * as serverModule from "@/server/assignments/submissions/get-submission";
import { executeServerFn, loadServerFnStub } from "../helpers/server-fn";

// Issue #110, test-driven development red phase: these tests fail until
// the getSubmissionsByCourse server fn accepts an optional userId. The
// contract:
// - The validator keeps courseId and adds an optional userId (users.id
//   is text, so the filter is a string).
// - The author guard (requireUserOwnsCourse) runs first, unchanged.
// - With userId: the db read runs scoped to that user.
// - Without userId: the db read keeps its unfiltered shape (the filter
//   is passed as undefined, not dropped).

vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn(async () => ({ id: "user-1" })),
}));

vi.mock("@/db/authz", () => ({
  requireUserOwnsCourse: vi.fn(async () => ({
    id: 7,
    authorId: "user-1",
  })),
  requireUserOwnsSubmission: vi.fn(),
  requireUserEnrolledInCourse: vi.fn(),
}));

vi.mock("@/db/assignments/submissions/get-submission", () => ({
  dbGetSubmissionsByCourse: vi.fn(async () => submissions),
  dbGetSubmissionByAssignmentAndStudent: vi.fn(),
  dbGetSubmissionForReview: vi.fn(),
}));

const submissions = [
  {
    id: 21,
    assignmentId: 7,
    assignmentTitle: "Filtered assignment",
    assigneeId: "user-2",
    assigneeName: "Second user",
    assigneeEmail: "user-2@example.com",
    startedAt: 0,
    submittedAt: 1000,
  },
];

const requireUserOwnsCourseMock = vi.mocked(requireUserOwnsCourse);
const dbGetSubmissionsByCourseMock = vi.mocked(dbGetSubmissionsByCourse);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getSubmissionsByCourse user filter (issue #110)", () => {
  it("declares GET as its HTTP method", () => {
    const fn = (serverModule as Record<string, unknown>)
      .getSubmissionsByCourse as { method: string } | undefined;
    expect(fn?.method).toBe("GET");
  });

  it("keeps the author guard and passes the userId filter to the db read", async () => {
    const fn = await loadServerFnStub(
      "@/server/assignments/submissions/get-submission.ts",
      "getSubmissionsByCourse",
    );
    const response = await executeServerFn(fn, { courseId: 7, userId: "user-2" });

    expect(response.result).toEqual(submissions);
    // The ownership check still runs first, against the caller's id.
    expect(requireUserOwnsCourseMock).toHaveBeenCalledWith(7, "user-1");
    // The db read is scoped to the requested user.
    expect(dbGetSubmissionsByCourseMock).toHaveBeenCalledWith(7, "user-2");
  });

  it("passes an undefined filter when no userId is sent", async () => {
    const fn = await loadServerFnStub(
      "@/server/assignments/submissions/get-submission.ts",
      "getSubmissionsByCourse",
    );
    await executeServerFn(fn, { courseId: 7 });

    // Without a filter the read stays unfiltered, with the second
    // argument explicit so the two call shapes cannot drift.
    expect(dbGetSubmissionsByCourseMock).toHaveBeenCalledWith(7, undefined);
  });
});
