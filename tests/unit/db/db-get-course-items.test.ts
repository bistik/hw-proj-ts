import { beforeAll, describe, expect, it } from "vitest";
import { dbGetCourseItemsByCourse } from "@/db/course-items/get-course-items";
import {
  createSchema,
  seedAssignment,
  seedCourse,
  seedCourseItem,
  seedQuestion,
  seedUser,
} from "../helpers/db";

// The author's Course Details tab shows the question count on each
// assignment card. The outline read counts questions per assignment in
// the same query, including assignments with zero questions.
describe("dbGetCourseItemsByCourse", () => {
  beforeAll(createSchema);

  it("returns the question count for each assignment outline item", async () => {
    await seedUser("author-140a");
    await seedCourse(1400, "author-140a");
    await seedAssignment(14001, 1400);
    await seedAssignment(14002, 1400);
    await seedAssignment(14003, 1400);
    await seedQuestion(14001, "First question", "Answer 1", 0);
    await seedQuestion(14001, "Second question", "Answer 2", 1);
    await seedQuestion(14002, "Only question", "Answer", 0);
    await seedCourseItem(1400, "assignment", 14002, 0);
    await seedCourseItem(1400, "assignment", 14001, 1);
    await seedCourseItem(1400, "assignment", 14003, 2);

    const items = await dbGetCourseItemsByCourse(1400, "author-140a");

    expect(items).not.toBeNull();
    expect(items).toHaveLength(3);
    expect(items).toEqual([
      {
        itemType: "assignment",
        id: 14002,
        title: "Test assignment",
        position: 0,
        questionCount: 1,
      },
      {
        itemType: "assignment",
        id: 14001,
        title: "Test assignment",
        position: 1,
        questionCount: 2,
      },
      {
        itemType: "assignment",
        id: 14003,
        title: "Test assignment",
        position: 2,
        questionCount: 0,
      },
    ]);
  });
});
