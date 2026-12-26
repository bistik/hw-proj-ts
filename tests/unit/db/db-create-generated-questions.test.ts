import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db/";
import { dbCreateQuestions } from "@/db/questions/mutate-question";
import {
  createQuestionsTables,
  getQuestionOptions,
  getQuestionType,
  getQuestions,
  seedAssignment,
  seedQuestion,
} from "../helpers/db";

// Issue #116, test-driven development red phase: generated questions keep
// their question type and multiple-choice options in one transaction.
// The contract:
// - dbCreateQuestions accepts free-text and multiple-choice items.
// - An omitted type defaults to free_text.
// - A multiple-choice item stores question_type "multiple_choice".
// - The stored answer is the single correct option's text.
// - The option rows keep the input order with is_correct on one option.
// - Positions continue after the existing question positions.
// - A validation or insert failure rolls back every question and option.

const multipleChoiceOptions = [
  { optionText: "One", isCorrect: false },
  { optionText: "Two", isCorrect: true },
  { optionText: "Three", isCorrect: false },
];

describe("dbCreateQuestions generated questions (issue #116)", () => {
  beforeAll(createQuestionsTables);

  it("stores an omitted question type as free text with no options", async () => {
    await seedAssignment(11601);
    const created = await dbCreateQuestions({
      assignmentId: 11601,
      questions: [{ questionText: "Free question", answer: "Free answer" }],
    });

    expect(await getQuestionType(created[0]!.questionId)).toBe("free_text");
    expect(await getQuestionOptions(created[0]!.questionId)).toEqual([]);
  });

  it("stores generated multiple-choice questions with ordered options", async () => {
    await seedAssignment(11602);
    await seedQuestion(11602, "Existing", "Existing answer", 0);

    const created = await dbCreateQuestions({
      assignmentId: 11602,
      questions: [
        {
          questionText: "1 + 1 = ?",
          questionType: "multiple_choice",
          options: multipleChoiceOptions,
        },
        {
          questionText: "2 + 2 = ?",
          questionType: "multiple_choice",
          options: [
            { optionText: "Four", isCorrect: true },
            { optionText: "Five", isCorrect: false },
          ],
        },
      ],
    });

    expect(created).toHaveLength(2);
    const rows = await getQuestions(11602);
    expect(
      rows.map((row) => [row.questionText, row.answer, row.position]),
    ).toEqual([
      ["Existing", "Existing answer", 0],
      ["1 + 1 = ?", "Two", 1],
      ["2 + 2 = ?", "Four", 2],
    ]);
    expect(await getQuestionType(created[0]!.questionId)).toBe(
      "multiple_choice",
    );
    expect(await getQuestionOptions(created[0]!.questionId)).toEqual([
      { optionText: "One", position: 0, isCorrect: false },
      { optionText: "Two", position: 1, isCorrect: true },
      { optionText: "Three", position: 2, isCorrect: false },
    ]);
    expect(await getQuestionType(created[1]!.questionId)).toBe(
      "multiple_choice",
    );
    expect(await getQuestionOptions(created[1]!.questionId)).toEqual([
      { optionText: "Four", position: 0, isCorrect: true },
      { optionText: "Five", position: 1, isCorrect: false },
    ]);
  });

  it("inserts nothing when a multiple-choice item has no single correct option", async () => {
    await seedAssignment(11603);

    await expect(
      dbCreateQuestions({
        assignmentId: 11603,
        questions: [
          {
            questionText: "Valid item",
            questionType: "multiple_choice",
            options: [
              { optionText: "Rollback valid option", isCorrect: true },
              { optionText: "Rollback other option", isCorrect: false },
            ],
          },
          {
            questionText: "Invalid item",
            questionType: "multiple_choice",
            options: [
              { optionText: "Correct A", isCorrect: true },
              { optionText: "Correct B", isCorrect: true },
            ],
          },
        ],
      }),
    ).rejects.toThrow(/exactly one correct option/);

    expect(await getQuestions(11603)).toEqual([]);
    const optionRows = await db.all(sql`SELECT
      \`id\`
    FROM \`question_options\` WHERE \`option_text\` IN (
      'Rollback valid option',
      'Rollback other option',
      'Correct A',
      'Correct B'
    )`);
    expect(optionRows).toEqual([]);
  });

  it("inserts nothing when a multiple-choice item has duplicate option texts", async () => {
    await seedAssignment(11605);

    // PR #117 review: the answer stores the option text, so duplicate
    // trimmed texts would grade both choices as correct.
    await expect(
      dbCreateQuestions({
        assignmentId: 11605,
        questions: [
          {
            questionText: "Valid item",
            questionType: "multiple_choice",
            options: [
              { optionText: "Rollback unique option", isCorrect: true },
              { optionText: "Rollback other option", isCorrect: false },
            ],
          },
          {
            questionText: "Duplicate item",
            questionType: "multiple_choice",
            options: [
              { optionText: "Same", isCorrect: false },
              { optionText: "  Same  ", isCorrect: true },
            ],
          },
        ],
      }),
    ).rejects.toThrow(/unique/);

    expect(await getQuestions(11605)).toEqual([]);
  });

  it("rolls back questions and options when an option insert fails", async () => {
    await seedAssignment(11604);

    await expect(
      dbCreateQuestions({
        assignmentId: 11604,
        questions: [
          {
            questionText: "First generated item",
            questionType: "multiple_choice",
            options: [
              { optionText: "Atomic option A", isCorrect: false },
              { optionText: "Atomic option B", isCorrect: true },
            ],
          },
          {
            questionText: "Broken generated item",
            questionType: "multiple_choice",
            options: [
              { optionText: null as unknown as string, isCorrect: true },
              { optionText: "Atomic option C", isCorrect: false },
            ],
          },
        ],
      }),
    ).rejects.toThrow();

    expect(await getQuestions(11604)).toEqual([]);
    const optionRows = await db.all(sql`SELECT
      \`id\`
    FROM \`question_options\` WHERE \`option_text\` IN (
      'Atomic option A',
      'Atomic option B',
      'Atomic option C'
    )`);
    expect(optionRows).toEqual([]);
  });
});
