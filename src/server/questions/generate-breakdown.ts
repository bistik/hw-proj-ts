import { dbGetQuestionByIdAndAuthor } from "@/db/questions/get-questions";
import { generateBreakdownWithLlm } from "@/lib/ai/llm";
import { buildBreakdownPrompt } from "@/lib/ai/prompt";
import { authMiddleware } from "@/middlewares/auth-middleware";
import { questionTypes } from "@/schemas/course-schema";
import { createServerFn } from "@tanstack/react-start";
import z from "zod";

const generateBreakdownSchema = z.object({
  questionId: z.number().int().positive("Invalid question id"),
  questionType: z.enum(questionTypes, {
    message: "Please select a question type",
  }),
  questionText: z
    .string()
    .trim()
    .min(1, { message: "Question text is required" }),
  answer: z.string().trim().min(1, { message: "Answer is required" }),
  options: z
    .array(
      z.object({
        optionText: z.string(),
        isCorrect: z.boolean(),
      }),
    )
    .default([]),
});

/**
 * Generates a solution breakdown for the author's question edit form
 * (issue #118).
 *
 * The validator rejects an empty question text, an empty answer, or an
 * unknown question type before any database or LLM work. The ownership
 * check uses the session user. The prompt receives the current form
 * values, not the stored row, so an unsaved edit is part of the
 * breakdown. The function returns the text only and never writes to the
 * database: the author saves the edited breakdown with Update question.
 * An LLM failure becomes "Could not generate the solution breakdown."
 * with the original error as its cause.
 */
export const generateBreakdown = createServerFn({ method: "POST" })
  .validator(generateBreakdownSchema)
  .middleware([authMiddleware])
  .handler(async ({ data, context }) => {
    const question = await dbGetQuestionByIdAndAuthor(
      data.questionId,
      context.user.id,
    );
    if (!question) throw new Error("Question not found");

    const messages = buildBreakdownPrompt({
      questionText: data.questionText,
      questionType: data.questionType,
      answer: data.answer,
      options: data.options,
    });

    try {
      // One stable session id per question, like the assignment generate
      // keeps one per assignment.
      return await generateBreakdownWithLlm(messages, {
        session: `hw-proj-ts-question-${data.questionId}`,
      });
    } catch (err) {
      console.error(
        `Error in generating breakdown for question ${data.questionId}`,
        err,
      );
      throw new Error("Could not generate the solution breakdown.", {
        cause: err,
      });
    }
  });
