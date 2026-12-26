import { QuestionFormFields } from "@/components/question-form-fields";
import { freeTextAnswerSchema, questionUpdateFormSchema } from "@/schemas/course-schema";
import type { QuestionType } from "@/db/schema";
import { getQuestion } from "@/server/questions/get-questions";
import { updateQuestion } from "@/server/questions/mutate-question";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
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

function RouteComponent() {
  const { question } = Route.useLoaderData();
  const { assignmentId } = Route.useParams();
  const navigate = useNavigate();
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
      options: storedOptions,
    } as z.input<typeof questionUpdateFormSchema>,
    validators: {
      // Whole-schema validation only on submit (issue #64): the
      // field-scoped onBlur validators on the form.Field elements
      // below keep a blur scoped to the blurred field.
      onSubmit: questionUpdateFormSchema,
    },
    onSubmit: handleSubmit,
  });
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
                      />
                    )}
                  </form.Field>
                )}
              </form.Field>
            )}
          </form.Field>
        )}
      </form.Field>
      <button type="submit" className="btn btn-primary">
        Update question
      </button>
    </form>
  );
}
