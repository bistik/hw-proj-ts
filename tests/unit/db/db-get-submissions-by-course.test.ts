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
// - Each test seeds its own rows with its own ids (review of PR #111),
//   like db-has-unsubmitted-work.test.ts, so the test order or shuffling
//   cannot break the suite.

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
    // needs for the user filter link. The drizzle select already types
    // assigneeId as string, so no cast is needed (review of PR #111).
    expect(rows.map((row) => row.assigneeId)).toEqual(
      expect.arrayContaining(["student-110a", "student-110b"]),
    );
  });

  it("returns only the given user's submissions", async () => {
    // This test seeds its own course and users (review of PR #111), so
    // it no longer reads what the first test seeds.
    await seedUser("author-110b");
    await seedUser("student-110c");
    await seedUser("student-110d");
    await seedCourse(1110, "author-110b");
    await seedAssignment(11101, 1110);
    await seedAssignment(11102, 1110);
    await seedSubmission(11101, "student-110c");
    await seedSubmission(11102, "student-110c");
    await seedSubmission(11101, "student-110d");
    // student-110c also submitted in another course; that row must not
    // survive the course-1110 filter.
    await seedCourse(1111, "author-110b");
    await seedAssignment(11103, 1111);
    await seedSubmission(11103, "student-110c");

    const rows = await dbGetSubmissionsByCourse(1110, "student-110c");

    // Only student-110c's two course-1110 submissions survive the
    // filter: not student-110d's row, and not student-110c's submission
    // in course 1111.
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.assigneeId).toBe("student-110c");
    }
  });

  it("returns an empty list when the filtered user has no submission in the course", async () => {
    // This test seeds its own course and users (review of PR #111).
    await seedUser("author-110c");
    await seedUser("student-110e");
    await seedUser("student-110f");
    await seedCourse(1120, "author-110c");
    await seedAssignment(11201, 1120);
    // The course is not empty: another user's submission exists. The
    // filter still yields nothing for student-110f.
    await seedSubmission(11201, "student-110f");

    const rows = await dbGetSubmissionsByCourse(1120, "student-110e");

    expect(rows).toEqual([]);
  });
});
