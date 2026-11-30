import { beforeAll, describe, expect, it } from "vitest";
import { dbGetSubmissionsByCourse } from "@/db/assignments/submissions/get-submission";
import {
  createSchema,
  seedAssignment,
  seedCourse,
  seedSubmission,
  seedUser,
} from "../helpers/db";

// Issue #110, test-driven development red phase: these tests fail until
// dbGetSubmissionsByCourse accepts an optional assignee filter. The
// contract:
// - Input: one course id and one optional user id (users.id is text).
// - Without a user id: every submission of the course, newest first.
// - With a user id: only the submissions whose assignee_id equals it.
// - Every row carries assigneeId, so the submissions card can build the
//   ?tab=submissions&user=<id> filter link (issue #110).
// - A filtered user without submissions yields an empty list.

describe("dbGetSubmissionsByCourse (issue #110)", () => {
  beforeAll(createSchema);

  it("returns every submission of the course with each assignee's user id", async () => {
    await seedUser("author-110a");
    await seedUser("student-110a");
    await seedUser("student-110b");
    await seedCourse(1100, "author-110a");
    await seedAssignment(11001, 1100);
    await seedAssignment(11002, 1100);

    const firstByA = await seedSubmission(11001, "student-110a");
    const secondByA = await seedSubmission(11002, "student-110a");
    const byB = await seedSubmission(11001, "student-110b");

    const rows = await dbGetSubmissionsByCourse(1100);

    // The unfiltered read keeps its current shape: one row per
    // submission of the course.
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.id)).toEqual(
      expect.arrayContaining([firstByA, secondByA, byB]),
    );
    // Each row also carries the assignee's user id, the value the card
    // needs for the user filter link.
    const assigneeIds = rows.map((row) => (row as { assigneeId?: string }).assigneeId);
    expect(assigneeIds).toEqual(
      expect.arrayContaining(["student-110a", "student-110b"]),
    );
  });

  it("returns only the given user's submissions", async () => {
    // Course 1100 holds student-110a's two submissions, student-110b's
    // one, and (seeded here) student-110a's submission in another course.
    await seedCourse(1101, "author-110a");
    await seedAssignment(11003, 1101);
    await seedSubmission(11003, "student-110a");

    const rows = await dbGetSubmissionsByCourse(1100, "student-110a");

    // Only the two course-1100 submissions of student-110a survive the
    // filter: not student-110b's row, and not student-110a's submission
    // in course 1101.
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect((row as { assigneeId?: string }).assigneeId).toBe("student-110a");
    }
  });

  it("returns an empty list when the filtered user has no submission in the course", async () => {
    await seedUser("student-110c");

    const rows = await dbGetSubmissionsByCourse(1100, "student-110c");

    expect(rows).toEqual([]);
  });
});
