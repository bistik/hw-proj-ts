import { db } from "@/db/";
import {
  assignmentsTable,
  coursesTable,
  questionOptionsTable,
  questionsTable,
} from "../schema";
import { and, asc, eq, gt, lt } from "drizzle-orm";

/**
 * Returns the answer letter for one multiple-choice question (issue
 * #120). The letter comes from the correct option's position in display
 * order. When no option is marked correct, the option that matches the
 * stored answer text supplies the letter.
 */
async function dbGetCorrectOptionLetter(
  questionId: number,
  answer: string,
): Promise<string | null> {
  const options = await db
    .select({
      optionText: questionOptionsTable.optionText,
      isCorrect: questionOptionsTable.isCorrect,
    })
    .from(questionOptionsTable)
    .where(eq(questionOptionsTable.questionId, questionId))
    .orderBy(asc(questionOptionsTable.position));

  let correctIndex = options.findIndex((option) => option.isCorrect);
  if (correctIndex === -1) {
    const trimmedAnswer = answer.trim();
    correctIndex = options.findIndex(
      (option) => option.optionText.trim() === trimmedAnswer,
    );
  }
  if (correctIndex === -1) return null;
  return String.fromCharCode(65 + correctIndex);
}

export async function dbGetQuestionsByAssignment(assignmentId: number) {
  const questions = await db
    .select()
    .from(questionsTable)
    .where(eq(questionsTable.assignmentId, assignmentId))
    .orderBy(asc(questionsTable.position));

  return Promise.all(
    questions.map(async (question) => ({
      ...question,
      // Issue #120: the author Questions tab shows the correct option
      // letter for a multiple-choice question. Only the letter leaves
      // this read; the options stay out of the response.
      correctOptionLetter:
        question.questionType === "multiple_choice"
          ? await dbGetCorrectOptionLetter(question.id, question.answer)
          : null,
    })),
  );
}

export async function dbGetQuestionByIdAndAuthor(
  questionId: number,
  authorId: string,
) {
  const rows = await db
    .select({ question: questionsTable })
    .from(questionsTable)
    .innerJoin(
      assignmentsTable,
      eq(assignmentsTable.id, questionsTable.assignmentId),
    )
    .innerJoin(coursesTable, eq(coursesTable.id, assignmentsTable.courseId))
    .where(
      and(
        eq(questionsTable.id, questionId),
        eq(coursesTable.authorId, authorId),
      ),
    )
    .limit(1);

  const question = rows[0]?.question;
  if (!question) return undefined;
  if (question.questionType !== "multiple_choice") {
    return { ...question, options: [] };
  }
  return { ...question, options: await dbGetQuestionOptions(question.id) };
}

export async function dbGetQuestionsForStudent(assignmentId: number) {
  return db
    .select({
      id: questionsTable.id,
      questionText: questionsTable.questionText,
      position: questionsTable.position,
      assignmentId: questionsTable.assignmentId,
    })
    .from(questionsTable)
    .where(eq(questionsTable.assignmentId, assignmentId))
    .orderBy(asc(questionsTable.position));
}

export async function dbGetQuestionByIdAndAssignment(
  assignmentId: number,
  questionId: number,
) {
  const question = await db.query.questionsTable.findFirst({
    columns: {
      id: true,
      questionText: true,
      assignmentId: true,
      position: true,
      // Issue #114: the student question page renders multiple-choice
      // options as radios only for this question type.
      questionType: true,
      // Issue #104: the student question page shows the correct
      // answer once the student submitted the assignment.
      // getStudentQuestion strips the column for a caller whose
      // submission is still in progress, so the internal reads here
      // (next/prev question, answer upsert) never leak it.
      answer: true,
      // Issue #118: the student question page shows the solution
      // breakdown after submission. getStudentQuestion strips the
      // column with the same gate as the answer.
      breakdown: true,
    },
    where: (questionsTable, { and, eq }) =>
      and(
        eq(questionsTable.assignmentId, assignmentId),
        eq(questionsTable.id, questionId),
      ),
  });
  if (!question) return undefined;
  if (question.questionType !== "multiple_choice") {
    return { ...question, options: [] };
  }
  // Student reads never need the correct flag; send only the option
  // text and order so an in-progress answer form cannot reveal it.
  const options = await dbGetQuestionOptions(questionId);
  return {
    ...question,
    options: options.map((option) => ({
      optionText: option.optionText,
      position: option.position,
    })),
  };
}

export async function dbGetNextQuestionByPosition(
  assignmentId: number,
  position: number,
) {
  return db.query.questionsTable.findFirst({
    columns: { id: true, questionText: true, assignmentId: true },
    where: (questionsTable, { and, eq }) =>
      and(
        eq(questionsTable.assignmentId, assignmentId),
        gt(questionsTable.position, position),
      ),
    orderBy: (questionsTable, { asc }) => [asc(questionsTable.position)],
  });
}

export async function dbGetPreviousQuestionByPosition(
  assignmentId: number,
  position: number,
) {
  return db.query.questionsTable.findFirst({
    columns: { id: true, questionText: true, assignmentId: true },
    where: (questionsTable, { and, eq }) =>
      and(
        eq(questionsTable.assignmentId, assignmentId),
        lt(questionsTable.position, position),
      ),
    orderBy: (questionsTable, { desc }) => [desc(questionsTable.position)],
  });
}

/** Returns one question's options in display order (issue #114). */
export async function dbGetQuestionOptions(questionId: number) {
  return db
    .select({
      optionText: questionOptionsTable.optionText,
      position: questionOptionsTable.position,
      isCorrect: questionOptionsTable.isCorrect,
    })
    .from(questionOptionsTable)
    .where(eq(questionOptionsTable.questionId, questionId))
    .orderBy(asc(questionOptionsTable.position));
}
