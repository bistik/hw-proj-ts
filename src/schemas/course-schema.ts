import { z } from "zod";

export const courseFormSchema = z.object({
  title: z.string().min(1, { message: "Title is required" }),
  description: z.string(),
});

export const defaultCourse: z.input<typeof courseFormSchema> = {
  title: "",
  description: "",
};

export const lessonFormSchema = z.object({
  title: z.string().min(1, { message: "Title is required" }),
  content: z.string().min(1, { message: "Content is required" }),
  courseId: z
    .number({
      error: "Please select a course",
    })
    .int()
    .positive("Please select a valid course"),
});

export const lessonUpdateFormSchema = lessonFormSchema
  .omit({ courseId: true })
  .extend({
    lessonId: z
      .number({
        error: "Please select a lesson",
      })
      .int()
      .positive("Please select a valid lesson"),
  });

export const assignmentFormSchema = z.object({
  title: z.string().min(1, { message: "Title is required" }),
  example: z.string(),
  courseId: z
    .number({
      error: "Please select a course",
    })
    .int()
    .positive("Please select a valid course"),
  // Issue #84: an assignment gets a points field. The form's "points"
  // dropdown offers exactly 1 to 10, so a payload cannot ask for points
  // outside the dropdown. The points are required: the detail page
  // displays them below the assignment title.
  points: z
    .number({
      error: "Please select the points",
    })
    .int()
    .min(1, { message: "Select at least one point" })
    .max(10, { message: "Select at most 10 points" }),
  // Issue #86: the assignment's "Check answers on submit" toggle. The
  // field is required: the form always submits the checkbox value, so a
  // payload without the field cannot come from the real form.
  checkOnSubmit: z.boolean(),
});

export const defaultValuesAssignment: z.input<typeof assignmentFormSchema> = {
  title: "",
  example: "",
  courseId: 0,
  points: 1,
  // Issue #86: the checkbox is off/unchecked by default.
  checkOnSubmit: false,
};

export const questionTypes = ["free_text", "multiple_choice"] as const;

export const questionOptionSchema = z.object({
  optionText: z.string().trim(),
  isCorrect: z.boolean(),
});

const questionBaseSchema = z.object({
  questionType: z.enum(questionTypes, {
    message: "Please select a question type",
  }),
  questionText: z.string().min(1, { message: "Question text is required" }),
  answer: z.string().optional(),
  options: z.array(questionOptionSchema).optional(),
  assignmentId: z
    .number({
      error: "Please select an assignment",
    })
    .int()
    .positive("Please select a valid assignment"),
});

function validateQuestionPayload(
  data: {
    questionType: (typeof questionTypes)[number];
    answer?: string;
    options?: Array<{ optionText: string; isCorrect: boolean }>;
  },
  ctx: z.RefinementCtx,
) {
  if (data.questionType === "free_text") {
    if (!data.answer || data.answer.trim().length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["answer"],
        message: "Answer is required",
      });
    }
    return;
  }

  if (!data.options) {
    ctx.addIssue({
      code: "custom",
      path: ["options"],
      message: "Options are required for a multiple-choice question",
    });
    return;
  }

  if (data.options.length < 2) {
    ctx.addIssue({
      code: "custom",
      path: ["options"],
      message: "A multiple-choice question needs at least two options",
    });
  }

  // PR #115 review: the form reads errors for the "options" field, so
  // each option issue uses the ["options"] path to stay visible.
  // Duplicate trimmed texts are rejected because the answer stores the
  // option text, not an option id: two equal options would grade both.
  const seenOptionTexts = new Set<string>();
  data.options.forEach((option) => {
    const optionText = option.optionText.trim();
    if (optionText.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: "Option text is required",
      });
      return;
    }
    if (seenOptionTexts.has(optionText)) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: "Option texts must be unique",
      });
    }
    seenOptionTexts.add(optionText);
  });

  const correctCount = data.options.filter((option) => option.isCorrect).length;
  if (correctCount !== 1) {
    ctx.addIssue({
      code: "custom",
      path: ["options"],
      message: "Select exactly one correct option",
    });
  }
}

export const questionFormSchema = questionBaseSchema.superRefine(
  validateQuestionPayload,
);

export const freeTextAnswerSchema = z
  .string()
  .trim()
  .min(1, { message: "Answer is required" });

// Issue #79: the AI questions generate form. The count matches the AI
// tab's "Number of questions" dropdown (issue #70: 1 to 20), so a
// payload cannot ask for more questions than the dropdown allows. The
// filter narrows the scope of the generated questions and answers
// ("limit answers to whole numbers under 100") and is capped at 300
// characters: enough room for one clear filter, no room for a long
// prompt-injection text. The example is not part of the payload: the
// server fn reads it from the assignment row, so a client cannot swap
// in its own.
export const aiQuestionsFormSchema = z.object({
  assignmentId: z
    .number({
      error: "Please select an assignment",
    })
    .int()
    .positive("Please select a valid assignment"),
  count: z
    .number({
      error: "Please select the number of questions",
    })
    .int()
    .min(1, { message: "Select at least one question" })
    .max(20, { message: "Select at most 20 questions" }),
  filter: z.string().max(300, { message: "The filter is too long" }),
  // Issue #116: the AI generate form asks for free text or multiple
  // choice. A missing type keeps the free-text behavior.
  questionType: z.enum(questionTypes).default("free_text"),
});

// The form always carries a question type, so its validator requires the
// field while the server schema defaults a missing value.
export const aiQuestionsFormValidator = aiQuestionsFormSchema.extend({
  questionType: z.enum(questionTypes),
});

export const questionUpdateFormSchema = questionBaseSchema
  .omit({ assignmentId: true })
  .extend({
    questionId: z
      .number({
        error: "Please select a question",
      })
      .int()
      .positive("Please select a valid question"),
    // Issue #118: the edit form always sends the solution breakdown.
    // Empty is valid, so the author can clear the field. The text is
    // kept unchanged, including its line breaks.
    breakdown: z
      .string({ error: "Solution breakdown is required" })
      .max(20000, { message: "Solution breakdown is too long" }),
  })
  .superRefine(validateQuestionPayload);

export const courseByIdSchema = z.object({
  courseId: z.number().int().positive("Invalid course id"),
});

// Only the lessonId: the deleteLesson server fn derives the courseId from
// the lesson row, so a client-sent course id cannot point the delete at a
// lesson of another course.
export const deleteLessonSchema = z.object({
  lessonId: z.number().int().positive("Invalid lesson id"),
});

// Only the questionId: the deleteQuestion server fn derives the courseId
// from the question's assignment row (same shape as deleteLessonSchema),
// so a client-sent course id cannot point the delete at another course's
// question.
export const deleteQuestionSchema = z.object({
  questionId: z.number().int().positive("Invalid question id"),
});

// Only the questionId: the shuffleQuestionOptions server fn derives the
// question type and options from the stored row, so a client-sent option
// list cannot change the question text, answer, or breakdown.
export const shuffleQuestionOptionsSchema = z.object({
  questionId: z.number().int().positive("Invalid question id"),
});

// Only the assignmentId: the deleteAssignment server fn derives the
// courseId from the assignment row (same shape as deleteLessonSchema),
// so a client-sent course id cannot point the delete at an assignment
// of another course.
export const deleteAssignmentSchema = z.object({
  assignmentId: z.number().int().positive("Invalid assignment id"),
});

// Only the item coordinates: the move server fns derive the courseId from
// the course_items row (same shape as deleteLessonSchema), so a
// client-sent course id cannot point the move at another course's outline.
// The two direction fns share one schema; the aliases keep the per-fn
// names without duplicating the shape.
export const moveCourseItemSchema = z.object({
  itemType: z.enum(["lesson", "assignment"]),
  itemId: z.number().int().positive("Invalid item id"),
});

export const moveCourseItemDownSchema = moveCourseItemSchema;
export const moveCourseItemUpSchema = moveCourseItemSchema;

// Exactly one of the two invite inputs is required: the registered-student
// select (userId) or the email text field for an unregistered invitee
// (inviteEmail, issue #31). "Exactly one of two fields" cannot live on a
// single field, so every violation is reported as a form-level issue and
// rendered through FormErrorAlert.
export const enrollmentFormSchema = z
  .object({
    courseId: z.number().int().positive("Invalid course id"),
    userId: z.string().trim(),
    inviteEmail: z.string().trim(),
  })
  .superRefine((data, ctx) => {
    const hasUser = data.userId.length > 0;
    const hasEmail = data.inviteEmail.length > 0;
    const reject = (message: string) =>
      ctx.addIssue({ code: "custom", message });

    if (hasUser && hasEmail) {
      reject(
        "Choose a registered student or enter an email address, not both.",
      );
    } else if (!hasUser && !hasEmail) {
      reject("Select a student or enter an email address to invite.");
    } else if (hasEmail && !z.email().safeParse(data.inviteEmail).success) {
      reject("Enter a valid email address.");
    }
  });

export const submitAnswerFormSchema = z.object({
  assignmentId: z.number().int().positive("Invalid assignment id"),
  questionId: z.number().int().positive("Invalid question id"),
  answer: z.string().trim().min(1, { message: "Answer is required" }),
});

export const assignmentUpdateFormSchema = z.object({
  assignmentId: z.number().int().positive("Invalid assignment id"),
  title: z.string().trim().min(1, { message: "Title is required" }),
  example: z.string(),
  // Issue #84: the update payload holds the same points field with the
  // same bounds as the create payload, so the edit form cannot save
  // points outside the dropdown.
  points: z
    .number({
      error: "Please select the points",
    })
    .int()
    .min(1, { message: "Select at least one point" })
    .max(10, { message: "Select at most 10 points" }),
  // Issue #86: the update payload holds the same toggle field as the
  // create payload, so the edit form cannot lose or skip the checkbox.
  checkOnSubmit: z.boolean(),
});

export const courseUpdateFormSchema = z.object({
  courseId: z.number().int().positive("Invalid course id"),
  title: z.string().trim().min(1, { message: "Title is required" }),
  description: z.string(),
});
