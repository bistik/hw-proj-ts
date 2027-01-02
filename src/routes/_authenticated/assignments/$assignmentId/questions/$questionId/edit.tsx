import FormErrorAlert from "@/components/form-error-alert";
import { QuestionFormFields } from "@/components/question-form-fields";
import {
  freeTextAnswerSchema,
  questionUpdateFormSchema,
} from "@/schemas/course-schema";
import type { QuestionType } from "@/db/schema";
import { generateBreakdown } from "@/server/questions/generate-breakdown";
import { getQuestion } from "@/server/questions/get-questions";
import {
  shuffleQuestionOptions,
  updateQuestion,
} from "@/server/questions/mutate-question";
import { useForm } from "@tanstack/react-form";
import {
  createFileRoute,
  notFound,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { useState } from "react";
import z from "zod";

export const Route = createFileRoute(
  "/_authenticated/assignments/$assignmentId/questions/$questionId/edit",
)({
  loader: async ({ params }) => {
    const questionId = Number(params.questionId);
    const assignmentId = Number(params.assignmentId);
    if (!Number.isInteger(assignmentId) || !Number.isInteger(questionId)) {
      throw notFound();
    }
    const question = await getQuestion({ data: Number(params.questionId) });
    if (!question || question.assignmentId !== assignmentId) throw notFound();
    return { question };
  },
  component: RouteComponent,
});

function getBreakdownInput(values: z.input<typeof questionUpdateFormSchema>) {
  const options =
    values.questionType === "multiple_choice" ? (values.options ?? []) : [];
  const selectedOption = options.find((option) => option.isCorrect);
  const answer =
    values.questionType === "multiple_choice"
      ? (selectedOption?.optionText ?? "")
      : (values.answer ?? "");
  return {
    questionType: values.questionType,
    questionText: values.questionText,
    answer,
    options,
  };
}

type Question = NonNullable<Awaited<ReturnType<typeof getQuestion>>>;

function RouteComponent() {
  const { question } = Route.useLoaderData();
  const [shuffleNotice, setShuffleNotice] = useState<string | null>(null);
  // Key the form by the loaded question and option order, so a question
  // change or a shuffle remounts the form with fresh defaultValues.
  const optionKey = question.options
    .map((option) => `${option.optionText}:${option.isCorrect ? 1 : 0}`)
    .join("\u0000");
  return (
    <>
      {shuffleNotice && (
        <div role="status" className="alert alert-success mb-4">
          {shuffleNotice}
        </div>
      )}
      <QuestionEditForm
        key={`${question.id}:${question.questionType}:${optionKey}`}
        question={question}
        onShuffleStart={() => setShuffleNotice(null)}
        onShuffled={() => setShuffleNotice("Options shuffled.")}
      />
    </>
  );
}

function QuestionEditForm({
  question,
  onShuffleStart,
  onShuffled,
}: {
  question: Question;
  onShuffleStart: () => void;
  onShuffled: () => void;
}) {
  const { assignmentId } = Route.useParams();
  const navigate = useNavigate();
  const router = useRouter();
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [isShuffling, setIsShuffling] = useState(false);
  const [shuffleError, setShuffleError] = useState<string | null>(null);
  const handleSubmit = async ({
    value,
  }: {
    value: z.infer<typeof questionUpdateFormSchema>;
  }) => {
    const result = await updateQuestion({ data: value });
    if (result) {
      navigate({
        to: "/assignments/$assignmentId",
        params: { assignmentId: assignmentId },
      });
    }
  };
  const storedOptions =
    question.options && question.options.length > 0
      ? question.options.map((option) => ({
          optionText: option.optionText,
          isCorrect: option.isCorrect,
        }))
      : [
          { optionText: "", isCorrect: false },
          { optionText: "", isCorrect: false },
        ];
  const form = useForm({
    defaultValues: {
      questionId: question.id,
      questionType: (question.questionType ?? "free_text") as QuestionType,
      questionText: question.questionText,
      answer: question.answer,
      // Issue #118: the stored breakdown loads again on the edit page.
      breakdown: question.breakdown ?? "",
      options: storedOptions,
    } as z.input<typeof questionUpdateFormSchema>,
    validators: {
      // Whole-schema validation only on submit (issue #64): the
      // field-scoped onBlur validators on the form.Field elements
      // below keep a blur scoped to the blurred field.
      onSubmit: questionUpdateFormSchema,
    },
    listeners: {
      // Issue #118: changing the question text, answer, or options
      // clears the breakdown, because the old breakdown no longer
      // matches the edited question.
      onChange: ({ formApi, fieldApi }) => {
        if (
          fieldApi.name === "questionText" ||
          fieldApi.name === "answer" ||
          fieldApi.name === "options" ||
          fieldApi.name === "questionType"
        ) {
          formApi.setFieldValue("breakdown", "");
        }
      },
    },
    onSubmit: handleSubmit,
  });

  const handleShuffle = async () => {
    if (isShuffling) return;
    setShuffleError(null);
    onShuffleStart();
    setIsShuffling(true);
    try {
      await shuffleQuestionOptions({ data: { questionId: question.id } });
      onShuffled();
      await router.invalidate();
    } catch (err) {
      console.error("Error in shuffling question options", err);
      setShuffleError("Could not shuffle options.");
    } finally {
      setIsShuffling(false);
    }
  };

  const handleGenerate = async () => {
    const values = form.state.values;
    const input = getBreakdownInput(values);
    const payload = {
      questionId: question.id,
      ...input,
      breakdown: values.breakdown ?? "",
    };
    const validation = questionUpdateFormSchema.safeParse(payload);
    if (!validation.success) {
      setGenerateError(
        validation.error.issues[0]?.message ??
          "Question text and answer are required.",
      );
      return;
    }
    // PR #119 review: the request can run for up to 30 seconds. Capture
    // the question input before the request, so a late response cannot
    // overwrite a breakdown after the author edits the question.
    const snapshot = JSON.stringify(input);
    setGenerateError(null);
    setIsGenerating(true);
    try {
      const breakdown = await generateBreakdown({
        data: {
          questionId: payload.questionId,
          questionType: payload.questionType,
          questionText: payload.questionText,
          answer: payload.answer,
          options: payload.options,
        },
      });
      if (JSON.stringify(getBreakdownInput(form.state.values)) === snapshot) {
        form.setFieldValue("breakdown", breakdown);
      }
    } catch (err) {
      const message =
        err instanceof Error && /breakdown/i.test(err.message)
          ? err.message
          : "Could not generate the solution breakdown.";
      setGenerateError(message);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        form.handleSubmit();
      }}
    >
      <form.Field name="questionType">
        {(questionTypeField) => (
          <form.Field
            name="questionText"
            validators={{ onBlur: questionUpdateFormSchema.shape.questionText }}
          >
            {(questionTextField) => (
              <form.Field
                name="answer"
                validators={{
                  onBlur:
                    questionTypeField.state.value === "free_text"
                      ? freeTextAnswerSchema
                      : undefined,
                }}
              >
                {(answerField) => (
                  <form.Field name="options">
                    {(optionsField) => (
                      <QuestionFormFields
                        questionTypeField={questionTypeField}
                        questionTextField={questionTextField}
                        answerField={answerField}
                        optionsField={optionsField}
                        onShuffleOptions={
                          question.questionType === "multiple_choice"
                            ? handleShuffle
                            : undefined
                        }
                        isShuffling={isShuffling}
                      />
                    )}
                  </form.Field>
                )}
              </form.Field>
            )}
          </form.Field>
        )}
      </form.Field>
      {shuffleError && <FormErrorAlert errorMsg={shuffleError} />}
      <form.Field name="breakdown">
        {(breakdownField) => (
          <fieldset className="fieldset">
            <legend className="fieldset-legend">Solution breakdown</legend>
            <textarea
              className="textarea"
              rows={6}
              name={breakdownField.name}
              value={breakdownField.state.value}
              onBlur={() => breakdownField.handleBlur()}
              onChange={(e) => breakdownField.handleChange(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm mt-2 justify-self-start"
              disabled={isGenerating}
              onClick={handleGenerate}
            >
              {isGenerating && (
                <span
                  className="loading loading-spinner"
                  aria-hidden="true"
                ></span>
              )}
              Generate breakdown
            </button>
            {generateError && <FormErrorAlert errorMsg={generateError} />}
          </fieldset>
        )}
      </form.Field>
      <button type="submit" className="btn btn-primary">
        Update question
      </button>
    </form>
  );
}
