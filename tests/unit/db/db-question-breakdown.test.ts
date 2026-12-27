import { readFileSync } from "node:fs";
import { getTableColumns, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db/";
import { questionsTable } from "@/db/schema";
import {
  dbGetQuestionByIdAndAssignment,
  dbGetQuestionByIdAndAuthor,
  dbGetQuestionsForStudent,
} from "@/db/questions/get-questions";
import {
  dbCreateQuestion,
  dbCreateQuestions,
  dbUpdateQuestion,
} from "@/db/questions/mutate-question";
import {
  createQuestionsTables,
  getQuestionBreakdown,
  seedAssignment,
  seedCourse,
  seedQuestionWithBreakdown,
  seedUser,
} from "../helpers/db";

// Issue #118, test-driven development red phase: these tests fail until
// questions carry a nullable breakdown column and the question reads and
// writes support it. The contract:
// - Migration drizzle/0010_add-breakdown-to-questions.sql adds the
//   nullable breakdown column to questions.
// - questionsTable declares breakdown as a nullable text column.
// - New questions store a null breakdown.
// - dbUpdateQuestion saves the breakdown value.
// - dbGetQuestionByIdAndAuthor and dbGetQuestionByIdAndAssignment return
//   the breakdown column.
// - dbGetQuestionsForStudent does not return breakdown.

const BREAKDOWN = "1. Add 2 and 2.\n2. The sum is 4.";

describe("question solution breakdown storage (issue #118)", () => {
  beforeAll(createQuestionsTables);

  it("adds the nullable breakdown column in migration 0010", async () => {
    const migration = readFileSync(
      new URL(
        "../../../drizzle/0010_add-breakdown-to-questions.sql",
        import.meta.url,
      ),
      "utf8",
    );
    expect(migration).toMatch(/breakdown/i);
    expect(migration).toMatch(/questions/i);

    const rows = (await db.all(
      sql`PRAGMA table_info('questions')`,
    )) as Array<{ name: string; notnull: number }>;
    const column = rows.find((row) => row.name === "breakdown");
    expect(column).toBeDefined();
    expect(column?.notnull).toBe(0);
  });

  it("declares breakdown as a nullable column on questionsTable", () => {
    const columns = getTableColumns(questionsTable) as Record<
      string,
      { notNull?: boolean } | undefined
    >;
    expect(columns.breakdown).toBeDefined();
    expect(columns.breakdown?.notNull).toBe(false);
  });

  it("stores a null breakdown for new questions", async () => {
    await seedAssignment(11801);
    const created = await dbCreateQuestion({
      assignmentId: 11801,
      questionText: "New single question",
      answer: "New answer",
      questionType: "free_text",
    });
    expect(await getQuestionBreakdown(created.questionId)).toBeNull();

    await seedAssignment(11802);
    const createdBatch = await dbCreateQuestions({
      assignmentId: 11802,
      questions: [
        { questionText: "Batch question", answer: "Batch answer" },
      ],
    });
    expect(await getQuestionBreakdown(createdBatch[0]!.questionId)).toBeNull();
  });

  it("saves the breakdown on update and returns it to the author", async () => {
    await seedUser("author-118");
    await seedCourse(11810, "author-118");
    await seedAssignment(11811, 11810);
    const questionId = await seedQuestionWithBreakdown(
      11811,
      "Old question",
      "Old answer",
      null,
      0,
    );

    await dbUpdateQuestion(
      {
        questionText: "What is 2 + 2?",
        questionType: "free_text",
        answer: "4",
        breakdown: BREAKDOWN,
      },
      questionId,
    );

    expect(await getQuestionBreakdown(questionId)).toBe(BREAKDOWN);
    const authorQuestion = await dbGetQuestionByIdAndAuthor(
      questionId,
      "author-118",
    );
    expect(authorQuestion?.breakdown).toBe(BREAKDOWN);
  });

  it("includes breakdown in the student question read before the server gate", async () => {
    await seedAssignment(11820);
    const questionId = await seedQuestionWithBreakdown(
      11820,
      "What is 3 + 3?",
      "6",
      BREAKDOWN,
      0,
    );

    const question = await dbGetQuestionByIdAndAssignment(11820, questionId);
    expect(question?.breakdown).toBe(BREAKDOWN);
  });

  it("does not return breakdown from dbGetQuestionsForStudent", async () => {
    await seedAssignment(11830);
    await seedQuestionWithBreakdown(
      11830,
      "Student list question",
      "Answer",
      BREAKDOWN,
      0,
    );

    const rows = await dbGetQuestionsForStudent(11830);

    expect(rows).toHaveLength(1);
    expect("breakdown" in rows[0]!).toBe(false);
    expect(
      (rows[0] as Record<string, unknown>).breakdown,
    ).toBeUndefined();
  });
});
