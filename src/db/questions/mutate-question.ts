import { asc, max, eq } from "drizzle-orm";
import { db } from "@/db/";
import { shuffleItems } from "@/lib/shuffle";
import {
  questionOptionsTable,
  questionsTable,
  type QuestionType,
} from "../schema";

export type QuestionOptionInput = {
  optionText: string;
  isCorrect: boolean;
};

function correctOptionText(options: QuestionOptionInput[]): string {
  // PR #117 review: the answer stores the correct option text, so
  // duplicate trimmed texts would grade both options as correct.
  const optionTexts = options.map((option) => option.optionText.trim());
  if (new Set(optionTexts).size !== optionTexts.length) {
    throw new Error("Option texts must be unique");
  }
  const correctOptions = options.filter((option) => option.isCorrect);
  if (correctOptions.length !== 1) {
    throw new Error("A multiple-choice question needs exactly one correct option");
  }
  return correctOptions[0]!.optionText;
}

async function insertQuestionOptions(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  questionId: number,
  options: QuestionOptionInput[],
) {
  if (options.length === 0) return;
  await tx.insert(questionOptionsTable).values(
    options.map((option, position) => ({
      questionId,
      optionText: option.optionText,
      position,
      isCorrect: option.isCorrect,
    })),
  );
}

export async function dbCreateQuestion(data: {
  questionText: string;
  answer?: string;
  assignmentId: number;
  questionType?: QuestionType;
  options?: QuestionOptionInput[];
}) {
  const questionType = data.questionType ?? "free_text";
  const options = data.options ?? [];
  const answer =
    questionType === "multiple_choice"
      ? correctOptionText(options)
      : (data.answer ?? "");

  return db.transaction(async (tx) => {
    // next position = highest existing position for this assignment + 1
    const [{ maxPosition }] = await tx
      .select({ maxPosition: max(questionsTable.position) })
      .from(questionsTable)
      .where(eq(questionsTable.assignmentId, data.assignmentId));

    const created = await tx
      .insert(questionsTable)
      .values({
        questionText: data.questionText,
        assignmentId: data.assignmentId,
        answer,
        questionType,
        position: (maxPosition ?? -1) + 1,
      })
      .returning({ questionId: questionsTable.id })
      .then((res) => res[0]);

    if (questionType === "multiple_choice") {
      await insertQuestionOptions(tx, created!.questionId, options);
    }

    return created;
  });
}

/**
 * Inserts every question item in one transaction (issue #73). The
 * positions start after the highest existing position of the assignment,
 * then increase by one in input order. A failure rolls back the whole
 * insert, so the assignment never keeps a partial list of questions.
 *
 * Issue #116: an item may ask for a multiple-choice question. The
 * question type defaults to free_text. A multiple-choice item stores its
 * type, its ordered options, and the single correct option's text as the
 * answer.
 */
export async function dbCreateQuestions(data: {
  assignmentId: number;
  questions: {
    questionText: string;
    answer?: string;
    questionType?: QuestionType;
    options?: QuestionOptionInput[];
  }[];
}) {
  const prepared = data.questions.map((question) => {
    const questionType = question.questionType ?? "free_text";
    const options = question.options ?? [];
    const answer =
      questionType === "multiple_choice"
        ? correctOptionText(options)
        : (question.answer ?? "");
    return {
      questionText: question.questionText,
      questionType,
      answer,
      options,
    };
  });

  return db.transaction(async (tx) => {
    const [{ maxPosition }] = await tx
      .select({ maxPosition: max(questionsTable.position) })
      .from(questionsTable)
      .where(eq(questionsTable.assignmentId, data.assignmentId));

    // PR #117 review: SQLite does not guarantee the row order of a
    // multi-row INSERT ... RETURNING. Insert each question and its
    // options one at a time, so every option attaches to the right id.
    const created = [];
    for (const [index, question] of prepared.entries()) {
      const row = await tx
        .insert(questionsTable)
        .values({
          questionText: question.questionText,
          answer: question.answer,
          questionType: question.questionType,
          assignmentId: data.assignmentId,
          position: (maxPosition ?? -1) + 1 + index,
        })
        .returning({ questionId: questionsTable.id })
        .then((res) => res[0]!);

      if (question.questionType === "multiple_choice") {
        await insertQuestionOptions(tx, row.questionId, question.options);
      }
      created.push(row);
    }

    return created;
  });
}

export async function dbUpdateQuestion(
  data: {
    questionText: string;
    answer?: string;
    questionType?: QuestionType;
    options?: QuestionOptionInput[];
    breakdown?: string;
  },
  questionId: number,
) {
  const questionType = data.questionType ?? "free_text";
  const options = data.options ?? [];
  const answer =
    questionType === "multiple_choice"
      ? correctOptionText(options)
      : (data.answer ?? "");

  return db.transaction(async (tx) => {
    const updated = await tx
      .update(questionsTable)
      .set({
        questionText: data.questionText,
        answer,
        questionType,
        breakdown: data.breakdown ?? null,
      })
      .where(eq(questionsTable.id, questionId))
      .returning()
      .then((res) => res[0]);

    if (!updated) return updated;

    await tx
      .delete(questionOptionsTable)
      .where(eq(questionOptionsTable.questionId, questionId));

    if (questionType === "multiple_choice") {
      await insertQuestionOptions(tx, questionId, options);
    }

    return updated;
  });
}

/**
 * Shuffles the stored option order of a multiple-choice question. The
 * options are read in position order, shuffled as whole objects (so the
 * correct flag stays with its option text), then replaced in one
 * transaction. The questions row is never updated: question text,
 * answer, type, and breakdown stay unchanged.
 */
export async function dbShuffleQuestionOptions(questionId: number) {
  return db.transaction(async (tx) => {
    const options = await tx
      .select({
        optionText: questionOptionsTable.optionText,
        isCorrect: questionOptionsTable.isCorrect,
      })
      .from(questionOptionsTable)
      .where(eq(questionOptionsTable.questionId, questionId))
      .orderBy(asc(questionOptionsTable.position));

    if (options.length < 2) {
      throw new Error("A multiple-choice question needs at least two options");
    }

    const shuffled = shuffleItems(options);

    // Delete and reinsert instead of updating positions in place: the
    // unique (question_id, position) index rejects a direct permutation.
    await tx
      .delete(questionOptionsTable)
      .where(eq(questionOptionsTable.questionId, questionId));
    await insertQuestionOptions(tx, questionId, shuffled);

    return shuffled;
  });
}

// The delete also removes the question's submission_answers rows through
// the submission_answers.question_id foreign key, which references
// questions.id (onDelete: "cascade"), and its question_options rows
// through the question_options.question_id foreign key, so a deleted
// question cannot leave orphaned answers or options behind.
export async function dbDeleteQuestion(questionId: number) {
  return db
    .delete(questionsTable)
    .where(eq(questionsTable.id, questionId))
    .returning()
    .then((res) => res[0]);
}
