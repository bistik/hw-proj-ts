import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db/";
import { sql } from "drizzle-orm";
import {
  dbCreateQuestion,
  dbDeleteQuestion,
  dbShuffleQuestionOptions,
  dbUpdateQuestion,
} from "@/db/questions/mutate-question";
import {
  createQuestionsTables,
  getQuestionOptions,
  getQuestionType,
  seedAssignment,
  seedMultipleChoiceQuestion,
} from "../helpers/db";

// Issue #114, test-driven development red phase: these tests fail until
// questions carry a type and multiple-choice questions keep their options.
// The contract:
// - questions has a question_type column: "free_text" or "multiple_choice".
//   Existing rows default to "free_text".
// - question_options has question_id, option_text, position, and
//   is_correct. The option order comes from position.
// - dbCreateQuestion stores the type and every option of a multiple-choice
//   question. Free-text questions keep no option rows.
// - dbUpdateQuestion replaces the options and the correct option.
// - dbDeleteQuestion removes the question's options through the cascade.
// - Only one option is correct.

const options = [
  { optionText: "1", isCorrect: false },
  { optionText: "2", isCorrect: true },
  { optionText: "3", isCorrect: false },
];

describe("multiple-choice question storage (issue #114)", () => {
  beforeAll(createQuestionsTables);

  it("defaults existing rows to the free_text question type", async () => {
    await seedAssignment(11401);
    const rows = (await db.all(sql`INSERT INTO \`questions\` (
      \`question_text\`, \`assignment_id\`, \`answer\`, \`position\`, \`created_at\`, \`updated_at\`
    ) VALUES ('Legacy question', 11401, 'Legacy answer', 0, 0, 0)
    RETURNING \`question_type\``)) as Array<{ question_type: string }>;

    expect(rows[0]?.question_type).toBe("free_text");
  });

  it("stores a free-text question with no options", async () => {
    await seedAssignment(11402);
    const created = await dbCreateQuestion({
      assignmentId: 11402,
      questionText: "Free-text question",
      answer: "Free-text answer",
      questionType: "free_text",
    });

    expect(await getQuestionType(created.questionId)).toBe("free_text");
    expect(await getQuestionOptions(created.questionId)).toEqual([]);
  });

  it("stores a multiple-choice question and its ordered options", async () => {
    await seedAssignment(11403);
    const created = await dbCreateQuestion({
      assignmentId: 11403,
      questionText: "1 + 1 = ?",
      questionType: "multiple_choice",
      options,
    });

    expect(await getQuestionType(created.questionId)).toBe("multiple_choice");
    expect(await getQuestionOptions(created.questionId)).toEqual([
      { optionText: "1", position: 0, isCorrect: false },
      { optionText: "2", position: 1, isCorrect: true },
      { optionText: "3", position: 2, isCorrect: false },
    ]);
  });

  it("replaces the options and the correct option on update", async () => {
    await seedAssignment(11404);
    const questionId = await seedMultipleChoiceQuestion(
      11404,
      "1 + 1 = ?",
      options,
      0,
    );

    await dbUpdateQuestion(
      {
        questionText: "1 + 3 = ?",
        questionType: "multiple_choice",
        options: [
          { optionText: "3", isCorrect: false },
          { optionText: "4", isCorrect: true },
        ],
      },
      questionId,
    );

    expect(await getQuestionOptions(questionId)).toEqual([
      { optionText: "3", position: 0, isCorrect: false },
      { optionText: "4", position: 1, isCorrect: true },
    ]);
  });

  it("shuffles the stored option order and keeps the correct flag on its text", async () => {
    await seedAssignment(11406);
    const questionId = await seedMultipleChoiceQuestion(
      11406,
      "1 + 1 = ?",
      options,
      0,
    );
    await db.run(
      sql`UPDATE \`questions\` SET \`breakdown\` = 'Because 1 + 1 = 2.' WHERE \`id\` = ${questionId}`,
    );

    await dbShuffleQuestionOptions(questionId);

    const shuffled = await getQuestionOptions(questionId);
    expect(shuffled).not.toEqual([
      { optionText: "1", position: 0, isCorrect: false },
      { optionText: "2", position: 1, isCorrect: true },
      { optionText: "3", position: 2, isCorrect: false },
    ]);
    expect(shuffled.map((option) => option.position)).toEqual([0, 1, 2]);
    expect(
      shuffled.filter((option) => option.isCorrect).map((option) => option.optionText),
    ).toEqual(["2"]);
    expect([...shuffled.map((option) => option.optionText)].sort()).toEqual([
      "1",
      "2",
      "3",
    ]);

    const questionRows = (await db.all(sql`SELECT
      \`question_text\`, \`answer\`, \`breakdown\`, \`question_type\`
      FROM \`questions\` WHERE \`id\` = ${questionId}`)) as Array<{
      question_text: string;
      answer: string;
      breakdown: string | null;
      question_type: string;
    }>;
    expect(questionRows[0]).toEqual({
      question_text: "1 + 1 = ?",
      answer: "2",
      breakdown: "Because 1 + 1 = 2.",
      question_type: "multiple_choice",
    });
  });

  it("removes the options when the question is deleted", async () => {
    await seedAssignment(11405);
    const questionId = await seedMultipleChoiceQuestion(
      11405,
      "Delete me",
      options,
      0,
    );

    await dbDeleteQuestion(questionId);

    expect(await getQuestionOptions(questionId)).toEqual([]);
  });
});
