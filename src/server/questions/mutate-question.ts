import { dbGetAssignment } from "@/db/assignments/get-assignment";
import { requireUserOwnsCourse } from "@/db/authz";
import {
  dbCreateQuestion,
  dbDeleteQuestion,
  dbShuffleQuestionOptions,
  dbUpdateQuestion,
} from "@/db/questions/mutate-question";
import { dbGetQuestionByIdAndAuthor } from "@/db/questions/get-questions";
import { authMiddleware } from "@/middlewares/auth-middleware";
import {
  deleteQuestionSchema,
  questionFormSchema,
  questionUpdateFormSchema,
  shuffleQuestionOptionsSchema,
} from "@/schemas/course-schema";
import { createServerFn } from "@tanstack/react-start";

export const createQuestion = createServerFn({ method: "POST" })
  .validator(questionFormSchema)
  .middleware([authMiddleware])
  .handler(async ({ data, context }) => {
    const assignment = await dbGetAssignment(data.assignmentId);
    if (!assignment?.courseId) {
      throw new Error("Course not found");
    }
    await requireUserOwnsCourse(assignment.courseId, context.user.id);
    try {
      const result = await dbCreateQuestion({
        assignmentId: data.assignmentId,
        questionText: data.questionText,
        questionType: data.questionType,
        answer: data.answer,
        options: data.options,
      });
      return result;
    } catch (err) {
      console.error("Error in inserting a question record", err);
      throw new Error("Could not create a question.", { cause: err });
    }
  });

export const updateQuestion = createServerFn({ method: "POST" })
  .validator(questionUpdateFormSchema)
  .middleware([authMiddleware])
  .handler(async ({ data, context }) => {
    const question = await dbGetQuestionByIdAndAuthor(
      data.questionId,
      context.user.id,
    );
    if (!question) throw new Error("Question not found");
    try {
      return await dbUpdateQuestion(
        {
          questionText: data.questionText,
          questionType: data.questionType,
          answer: data.answer,
          options: data.options,
          breakdown: data.breakdown,
        },
        data.questionId,
      );
    } catch (err) {
      console.error(`Error in updating question ${data.questionId}`, err);
      throw new Error("Could not update question", { cause: err });
    }
  });

/**
 * Shuffles the stored option order of a multiple-choice question. The
 * ownership check uses the session user. The function never changes the
 * question text, answer, or breakdown, and returns the new option order.
 */
export const shuffleQuestionOptions = createServerFn({ method: "POST" })
  .validator(shuffleQuestionOptionsSchema)
  .middleware([authMiddleware])
  .handler(async ({ data, context }) => {
    const question = await dbGetQuestionByIdAndAuthor(
      data.questionId,
      context.user.id,
    );
    if (!question) throw new Error("Question not found");
    if (question.questionType !== "multiple_choice") {
      throw new Error("Only multiple-choice questions can be shuffled");
    }
    try {
      return await dbShuffleQuestionOptions(data.questionId);
    } catch (err) {
      console.error(`Error in shuffling question ${data.questionId}`, err);
      throw new Error("Could not shuffle options", { cause: err });
    }
  });

/**
 * Deletes one question of an assignment (issue #54). The author check
 * runs first (dbGetQuestionByIdAndAuthor joins on the course author), so
 * a non-author gets "Question not found" without touching any row. The
 * validator carries only the questionId: the server derives the course
 * from the question's assignment and never trusts a client-sent course
 * id (same shape as deleteLesson).
 */
export const deleteQuestion = createServerFn({ method: "POST" })
  .validator(deleteQuestionSchema)
  .middleware([authMiddleware])
  .handler(async ({ data, context }) => {
    const question = await dbGetQuestionByIdAndAuthor(
      data.questionId,
      context.user.id,
    );
    if (!question) throw new Error("Question not found");
    try {
      return await dbDeleteQuestion(data.questionId);
    } catch (err) {
      console.error(`Error in deleting question ${data.questionId}`, err);
      throw new Error("Could not delete question", { cause: err });
    }
  });
