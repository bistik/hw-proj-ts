import {
  int,
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { users } from "./auth-schema";
import { relations } from "drizzle-orm";

export const settingsTable = sqliteTable("settings", {
  id: int().primaryKey({ autoIncrement: true }),
  name: text().notNull(),
  value: text().notNull(),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),

  // Stored as milliseconds (JS millisecond timestamp)
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$onUpdate(() => new Date()),
});

export const courseItemTypes = ["lesson", "assignment"] as const;

export const coursesTable = sqliteTable("courses", {
  id: int().primaryKey({ autoIncrement: true }),
  title: text().notNull(),
  description: text(),
  authorId: text("author_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$onUpdate(() => new Date()),
});

export const lessonsTable = sqliteTable("lessons", {
  id: int().primaryKey({ autoIncrement: true }),
  title: text().notNull(),
  content: text().notNull(),
  courseId: int("course_id").references(() => coursesTable.id, {
    onDelete: "cascade",
  }),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$onUpdate(() => new Date()),
});

export const assignmentsTable = sqliteTable("assignments", {
  id: int().primaryKey({ autoIncrement: true }),
  title: text().notNull(),
  example: text(),
  // Issue #84: the assignment's points, chosen from the 1 to 10 dropdown
  // on the create and edit forms. The default keeps older rows and rows
  // inserted without points valid.
  points: int("points").notNull().default(1),
  // Issue #86: the author sets this toggle through the "Check answers
  // on submit" checkbox on the create and edit forms. The default keeps
  // older rows and rows inserted without the toggle valid (off).
  //
  // drizzle-kit push note (0.31.11): push reads `default: false` as "no
  // default" (a falsy check), so a FIRST push of this column against a
  // non-empty assignments table plans a destructive `delete from
  // assignments;` before the ADD COLUMN. Add the column once by hand
  // (see drizzle/0007_add-check-on-submit-to-assignments.sql) and every
  // later push reports no changes.
  checkOnSubmit: int("check_on_submit", { mode: "boolean" })
    .notNull()
    .default(false),
  courseId: int("course_id").references(() => coursesTable.id, {
    onDelete: "cascade",
  }),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$onUpdate(() => new Date()),
});

// Course outline: keeps the author-defined sequence of a course's items
// (lesson A → assignment X → lesson B, ...). One row per item, one ordered
// list per course.
//
// Row lifecycle:
//  - DELETE course  → rows cascade automatically (declared FK below)
//  - CREATE item attached to a course → row inserted in the create-lesson /
//    create-assignment transaction (position = max + 1, see course-items fns)
//  - DELETE lesson/assignment → row must be deleted in the same app-level
//    transaction (no FK on item_id: a column can only reference one table,
//    and lessons/assignments ids come from separate value spaces)
export const courseItemsTable = sqliteTable(
  "course_items",
  {
    id: int().primaryKey({ autoIncrement: true }),
    courseId: int("course_id")
      .notNull()
      .references(() => coursesTable.id, { onDelete: "cascade" }),
    itemType: text("item_type", { enum: courseItemTypes }).notNull(),
    itemId: int("item_id").notNull(),
    position: int().notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    // one row per (course, slot) — enables the max+1 insert pattern
    uniqueIndex("course_items_course_position_unique").on(
      table.courseId,
      table.position,
    ),
    // a lesson/assignment can appear in at most one course outline
    uniqueIndex("course_items_type_item_unique").on(
      table.itemType,
      table.itemId,
    ),
  ],
);

export const questionTypes = ["free_text", "multiple_choice"] as const;
export type QuestionType = (typeof questionTypes)[number];

export const questionsTable = sqliteTable(
  "questions",
  {
    id: int().primaryKey({ autoIncrement: true }),
    questionText: text("question_text").notNull(),
    assignmentId: int("assignment_id").references(() => assignmentsTable.id, {
      onDelete: "cascade",
    }),
    answer: text().notNull(),
    // Issue #118: the author's optional step-by-step solution breakdown.
    // The column is nullable so existing questions and new questions can
    // stay without a breakdown.
    breakdown: text(),
    // Issue #114: questions default to free text so every existing row
    // and every free-text insert keeps its current behavior.
    questionType: text("question_type", { enum: questionTypes })
      .notNull()
      .default("free_text"),
    position: int().notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("questions_assignment_position_unique").on(
      table.assignmentId,
      table.position,
    ),
  ],
);

// Issue #114: the ordered choices of a multiple-choice question. The
// question row stores the correct option's text in `answer`, so the
// existing review and display code can show it.
export const questionOptionsTable = sqliteTable(
  "question_options",
  {
    id: int().primaryKey({ autoIncrement: true }),
    questionId: int("question_id")
      .notNull()
      .references(() => questionsTable.id, { onDelete: "cascade" }),
    optionText: text("option_text").notNull(),
    position: int().notNull(),
    isCorrect: int("is_correct", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("question_options_question_position_unique").on(
      table.questionId,
      table.position,
    ),
    index("question_options_question_id_idx").on(table.questionId),
  ],
);

export const assignmentSubmissionsTable = sqliteTable(
  "assignment_submissions",
  {
    id: int().primaryKey({ autoIncrement: true }),
    assignmentId: int("assignment_id").references(() => assignmentsTable.id, {
      onDelete: "cascade",
    }),
    assigneeId: text("assignee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startedAt: integer("started_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    submittedAt: integer("submitted_at", { mode: "timestamp" }),
    // Set by the course author via the review page's "Mark as completed"
    // action: closes the review for further grading.
    completedAt: integer("completed_at", { mode: "timestamp" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("assignment_submissions_assignment_assignee_unique").on(
      table.assignmentId,
      table.assigneeId,
    ),
  ],
);

export const submissionAnswersTable = sqliteTable(
  "submission_answers",
  {
    id: int().primaryKey({ autoIncrement: true }),
    answer: text().notNull(),
    isCorrect: int("is_correct", { mode: "boolean" }),
    comment: text(),
    questionId: int("question_id").references(() => questionsTable.id, {
      onDelete: "cascade",
    }),
    submissionId: int("submission_id").references(
      () => assignmentSubmissionsTable.id,
      { onDelete: "cascade" },
    ),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("submission_answers_question_submission_unique").on(
      table.questionId,
      table.submissionId,
    ),
  ],
);

export const enrollmentsTable = sqliteTable(
  "enrollments",
  {
    id: int().primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    courseId: int("course_id")
      .notNull()
      .references(() => coursesTable.id, { onDelete: "cascade" }),
    status: text("status", {
      enum: ["invited", "active", "completed", "dropped", "declined"],
    })
      .notNull()
      .default("invited"),
    enrolledAt: integer("enrolled_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    // one enrollment per user/course; re-enrolling is ignored
    uniqueIndex("enrollments_user_course_unique").on(
      table.userId,
      table.courseId,
    ),
    // "who is enrolled in this course?" — the composite index above can't serve this
    index("enrollments_courseId_idx").on(table.courseId),
  ],
);

export const invitesTable = sqliteTable(
  "invites",
  {
    id: int().primaryKey({ autoIncrement: true }),
    courseId: int("course_id")
      .notNull()
      .references(() => coursesTable.id, { onDelete: "cascade" }),
    // Normalized (trim + lowercase) at every write and read, so lookups from
    // better-auth sign-ups match the stored row.
    email: text().notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    // One pending invite per course/email pair; re-inviting is a no-op.
    uniqueIndex("invites_course_email_unique").on(table.courseId, table.email),
    // "which pending invites exist for this address?" (sign-up hook)
    index("invites_email_idx").on(table.email),
  ],
);

export const coursesRelations = relations(coursesTable, ({ many }) => ({
  lessons: many(lessonsTable),
  assignments: many(assignmentsTable),
  enrollments: many(enrollmentsTable),
  items: many(courseItemsTable),
}));

export const courseItemsRelations = relations(courseItemsTable, ({ one }) => ({
  course: one(coursesTable, {
    fields: [courseItemsTable.courseId],
    references: [coursesTable.id],
  }),
}));

export const lessonsRelations = relations(lessonsTable, ({ one }) => ({
  course: one(coursesTable, {
    fields: [lessonsTable.courseId],
    references: [coursesTable.id],
  }),
}));

export const assignmentsRelations = relations(
  assignmentsTable,
  ({ one, many }) => ({
    course: one(coursesTable, {
      fields: [assignmentsTable.courseId],
      references: [coursesTable.id],
    }),
    submissions: many(assignmentSubmissionsTable),
    questions: many(questionsTable),
  }),
);

export const questionsRelations = relations(
  questionsTable,
  ({ one, many }) => ({
    assignment: one(assignmentsTable, {
      fields: [questionsTable.assignmentId],
      references: [assignmentsTable.id],
    }),
    options: many(questionOptionsTable),
  }),
);

export const questionOptionsRelations = relations(
  questionOptionsTable,
  ({ one }) => ({
    question: one(questionsTable, {
      fields: [questionOptionsTable.questionId],
      references: [questionsTable.id],
    }),
  }),
);

export const assignmentSubmissionsRelations = relations(
  assignmentSubmissionsTable,
  ({ one }) => ({
    assignment: one(assignmentsTable, {
      fields: [assignmentSubmissionsTable.assignmentId],
      references: [assignmentsTable.id],
    }),
  }),
);

export const enrollmentsRelations = relations(enrollmentsTable, ({ one }) => ({
  user: one(users, {
    fields: [enrollmentsTable.userId],
    references: [users.id],
  }),
  course: one(coursesTable, {
    fields: [enrollmentsTable.courseId],
    references: [coursesTable.id],
  }),
}));

export const invitesRelations = relations(invitesTable, ({ one }) => ({
  course: one(coursesTable, {
    fields: [invitesTable.courseId],
    references: [coursesTable.id],
  }),
}));

export * from "./auth-schema";
