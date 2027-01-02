import { createClient } from "@libsql/client";

// The same local libsql file the E2E webServer points at
// (see playwright.config.ts). Lets tests touch seeded rows directly, e.g.
// for flags the app expects but no signup API path sets.
const client = createClient({
  url: "file:./tests/e2e/e2e-test.db",
  // Wait for a held file lock instead of failing fast with SQLITE_BUSY:
  // the dev-server process and this process both write to the same e2e DB
  // file, so a write here can legitimately collide with the app's writes.
  timeout: 10_000,
});

/**
 * Marks a user's email as verified in the e2e database.
 *
 * The /_authenticated/courses layout gate (src/routes/_authenticated/courses/
 * route.tsx) rejects unverified users, so API signup alone would leave e2e
 * users unable to reach any /courses page. The direct DB flip keeps the e2e
 * setup fast and independent of Mailpit.
 */
export async function ensureEmailVerified(email: string) {
  await client.execute({
    sql: "UPDATE users SET email_verified = 1 WHERE email = ?",
    args: [email],
  });
}

/**
 * Reads a user's email_verified flag from the e2e database.
 *
 * The email-verification spec uses this to assert that following the link in
 * the verification email really flips the flag, instead of trusting the
 * verify endpoint's HTTP status alone.
 */
export async function isEmailVerified(email: string): Promise<boolean> {
  const result = await client.execute({
    sql: "SELECT email_verified FROM users WHERE email = ?",
    args: [email],
  });
  return Boolean(result.rows[0]?.email_verified);
}

/**
 * Inserts a course directly into the e2e database, bypassing the
 * /courses/new form, and returns its id. The author is located by email (the
 * seeded users' ids are unstable across runs — see seedEnrollment).
 *
 * Only columns notNull in src/db/schema.ts are filled; created_at/updated_at
 * must be given explicitly because drizzle-kit push emits them WITHOUT
 * DB-level defaults ($defaultFn/$onUpdate are app-level only).
 */
export async function seedCourse(
  authorEmail: string,
  course: { title: string; description: string },
): Promise<number> {
  const author = await client.execute({
    sql: "SELECT id FROM users WHERE email = ?",
    args: [authorEmail],
  });
  const authorId = author.rows[0]?.id;
  if (!authorId) {
    throw new Error(`[e2e] no user found for email ${authorEmail}`);
  }
  const now = Date.now();
  const inserted = await client.execute({
    sql: "INSERT INTO courses (title, description, author_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?) RETURNING id",
    args: [course.title, course.description, authorId, now, now],
  });
  return Number(inserted.rows[0]!.id);
}

/**
 * Inserts lessons directly into the e2e database, bypassing the
 * /courses/<id>/lessons/new form (walks around form hydration).
 *
 * Only columns notNull in src/db/schema.ts are filled; created_at/updated_at
 * must be given explicitly because drizzle-kit push emits them WITHOUT
 * DB-level defaults ($defaultFn/$onUpdate are app-level only). Timestamps
 * are ms (drizzle mode: timestamp / timestamp_ms) re-derived per row.
 *
 * The list page's counts come from dbGetCoursesWithItemCountsByUser's
 * correlated subqueries (src/db/courses/get-course.ts), which read the
 * lessons/assignments tables directly and need no course_items outline rows.
 */
export async function seedLessons(
  courseId: number,
  titles: string[],
): Promise<void> {
  let i = 0;
  for (const title of titles) {
    i += 1;
    await client.execute({
      sql: "INSERT INTO lessons (title, content, course_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      args: [
        title,
        `Content for e2e lesson ${title}`,
        courseId,
        nowPlus(i),
        nowPlus(i),
      ],
    });
  }
}

/**
 * Inserts one lesson directly into the e2e database and returns its id.
 * Like seedLessons but for tests that need the lesson id (e.g. to name
 * the /lessons/<id> and /courses/<id>/lessons/<id> routes).
 *
 * Only columns notNull in src/db/schema.ts are filled; created_at/updated_at
 * must be given explicitly because drizzle-kit push emits them WITHOUT
 * DB-level defaults ($defaultFn/$onUpdate are app-level only).
 */
export async function seedLesson(
  courseId: number,
  lesson: { title: string; content: string },
): Promise<number> {
  const now = Date.now();
  const inserted = await client.execute({
    sql: "INSERT INTO lessons (title, content, course_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?) RETURNING id",
    args: [lesson.title, lesson.content, courseId, now, now],
  });
  return Number(inserted.rows[0]!.id);
}

/**
 * Seeds course_items outline rows directly into the e2e database.
 *
 * Each entry becomes one outline row; `position` comes from the entry, so a
 * test can insert rows out of order (or with non-consecutive positions) and
 * prove the page sorts by course_items.position rather than by row order,
 * id, or created_at. Positions must stay unique per course — the
 * course_items_course_position_unique index enforces that in the schema.
 *
 * itemType/itemId are stored as given; the seeder does not check that the
 * referenced lesson/assignment row exists (failures surface through the
 * page under test instead).
 *
 * Only columns notNull in src/db/schema.ts are filled; created_at/updated_at
 * are given explicitly like the other seeders (drizzle-kit push emits no
 * DB-level defaults).
 */
export async function seedCourseItems(
  courseId: number,
  items: Array<{
    itemType: "lesson" | "assignment";
    itemId: number;
    position: number;
  }>,
): Promise<void> {
  let i = 0;
  for (const item of items) {
    i += 1;
    await client.execute({
      sql: "INSERT INTO course_items (course_id, item_type, item_id, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      args: [courseId, item.itemType, item.itemId, item.position, nowPlus(i), nowPlus(i)],
    });
  }
}

/**
 * Inserts an enrollment row directly into the e2e database.
 *
 * `status` defaults to "active" to match the existing callers, but tests can
 * pass any status (e.g. "dropped", "invited") to seed a roster whose badges
 * show mixed enrollment states.
 *
 * The user is located by email (the seeded users' ids are unstable across
 * runs, since they are created through the better-auth sign-up API in
 * global-setup.ts). Only columns notNull in src/db/schema.ts are filled;
 * enrolled_at/created_at/updated_at must be given explicitly because
 * drizzle-kit push emits them WITHOUT DB-level defaults ($defaultFn is
 * app-level only).
 */
export async function seedEnrollment(
  email: string,
  courseId: number,
  status: string = "active",
): Promise<void> {
  const now = Date.now();
  await client.execute({
    sql: `INSERT INTO enrollments (user_id, course_id, status, enrolled_at, created_at, updated_at)
          SELECT users.id, ?, ?, ?, ?, ? FROM users WHERE users.email = ?`,
    args: [courseId, status, now, now, now, email],
  });
}

/**
 * Enrolls every registered user in a course directly, bypassing the invite
 * form. Fills a roster to the point where dbGetUnenrolledUsers returns an
 * empty list — the state in which the invite form must still offer the
 * email path (issue #31).
 *
 * The course must be fresh (no enrollments yet), so the insert cannot hit
 * the (user, course) unique index. Like seedEnrollment, timestamps are
 * given explicitly because drizzle-kit push emits no DB-level defaults.
 */
export async function seedEnrollmentForAllUsers(
  courseId: number,
  status: string = "active",
): Promise<void> {
  const now = Date.now();
  await client.execute({
    sql: `INSERT INTO enrollments (user_id, course_id, status, enrolled_at, created_at, updated_at)
          SELECT users.id, ?, ?, ?, ?, ? FROM users`,
    args: [courseId, status, now, now, now],
  });
}

/**
 * The Example text seedAssignments writes for each assignment (PR #71
 * review). Specs that assert on the Example text quote this helper
 * instead of rebuilding the string, so a change to the seeder text
 * cannot leave a stale copy in a spec.
 */
export function seedAssignmentExample(title: string): string {
  return `Example for e2e assignment ${title}`;
}

/** Same as seedLessons but for assignments (example column). */
export async function seedAssignments(
  courseId: number,
  titles: string[],
  points: number = 1,
): Promise<number[]> {
  let i = 0;
  const ids: number[] = [];
  for (const title of titles) {
    i += 1;
    const inserted = await client.execute({
      sql: "INSERT INTO assignments (title, example, points, course_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
      args: [
        title,
        seedAssignmentExample(title),
        points,
        courseId,
        nowPlus(i),
        nowPlus(i),
      ],
    });
    ids.push(Number(inserted.rows[0]!.id));
  }
  return ids;
}

/**
 * Sets an assignment's example text directly in the e2e database.
 * Specs use this to seed multiline examples without the edit form.
 */
export async function setAssignmentExample(
  assignmentId: number,
  example: string,
): Promise<void> {
  await client.execute({
    sql: "UPDATE assignments SET example = ? WHERE id = ?",
    args: [example, assignmentId],
  });
}

/**
 * Clears an assignment's example (sets it to NULL). For specs that pin
 * the no-example UI: the AI questions tab disables the generate form
 * until the assignment has an example (PR #80 review).
 */
export async function clearAssignmentExample(
  assignmentId: number,
): Promise<void> {
  await client.execute({
    sql: "UPDATE assignments SET example = NULL WHERE id = ?",
    args: [assignmentId],
  });
}

/**
 * Seeds questions for an assignment directly in the e2e database, with
 * consecutive positions 0..n-1 (the student page orders questions by
 * position and derives the displayed Q# from it).
 *
 * `answers` optionally overrides the correct answer per question
 * (same length and order as `questionTexts`). The author's submission
 * review page shows this answer as the "correct answer", so tests pass
 * distinct texts there to keep their assertions unambiguous. Defaults to
 * the generated "Answer for e2e question <n>" texts.
 *
 * Returns the inserted question ids in insertion (position) order. The
 * question page lives at /student/assignments/<assignment_id>/questions/
 * <question_id>, so tests need the ids, not just the texts. Existing
 * callers ignore the return value, so this stays backward compatible.
 *
 * Only columns notNull in src/db/schema.ts are filled; created_at/updated_at
 * are given explicitly like for the other seeders (their drizzle-kit push
 * emits no DB-level defaults).
 */
export async function seedQuestions(
  assignmentId: number,
  questionTexts: string[],
  answers?: string[],
): Promise<number[]> {
  let i = 0;
  const ids: number[] = [];
  for (const questionText of questionTexts) {
    i += 1;
    const inserted = await client.execute({
      sql: "INSERT INTO questions (question_text, answer, assignment_id, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
      args: [
        questionText,
        answers?.[i - 1] ?? `Answer for e2e question ${i}`,
        assignmentId,
        i - 1,
        nowPlus(i),
        nowPlus(i),
      ],
    });
    ids.push(Number(inserted.rows[0]!.id));
  }
  return ids;
}

/**
 * Seeds one free-text question with a stored solution breakdown (issue
 * #118). The dedicated helper keeps the older seedQuestions helper free
 * of the new column, so unrelated specs do not fail before the migration.
 */
export async function seedQuestionWithBreakdown(
  assignmentId: number,
  questionText: string,
  answer: string,
  breakdown: string | null,
  position: number = 0,
): Promise<number> {
  const inserted = await client.execute({
    sql: "INSERT INTO questions (question_text, answer, assignment_id, breakdown, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id",
    args: [
      questionText,
      answer,
      assignmentId,
      breakdown,
      position,
      nowPlus(position + 1),
      nowPlus(position + 1),
    ],
  });
  return Number(inserted.rows[0]!.id);
}

/** Reads the stored solution breakdown of one question (issue #118). */
export async function getQuestionBreakdown(
  questionId: number,
): Promise<string | null> {
  const result = await client.execute({
    sql: "SELECT breakdown FROM questions WHERE id = ?",
    args: [questionId],
  });
  const row = result.rows[0];
  if (row === undefined || row.breakdown === null || row.breakdown === undefined) {
    return null;
  }
  return String(row.breakdown);
}

/** Sets the stored solution breakdown of one question. */
export async function setQuestionBreakdown(
  questionId: number,
  breakdown: string | null,
): Promise<void> {
  await client.execute({
    sql: "UPDATE questions SET breakdown = ? WHERE id = ?",
    args: [breakdown, questionId],
  });
}

/** Reads the stored answer text of one question. */
export async function getQuestionAnswer(
  questionId: number,
): Promise<string | null> {
  const result = await client.execute({
    sql: "SELECT answer FROM questions WHERE id = ?",
    args: [questionId],
  });
  const row = result.rows[0];
  return row === undefined ? null : String(row.answer);
}

/**
 * Seeds one multiple-choice question for an assignment directly in the e2e
 * database (issue #114). The question gets the given position and stores
 * the correct option's text in `answer`. Options insert in array order with
 * consecutive positions starting at 0. Exactly one option must be correct.
 *
 * Returns the inserted question id.
 */
export async function seedMultipleChoiceQuestion(
  assignmentId: number,
  questionText: string,
  options: Array<{ optionText: string; isCorrect: boolean }>,
  position: number = 0,
): Promise<number> {
  const correctOptions = options.filter((option) => option.isCorrect);
  if (correctOptions.length !== 1) {
    throw new Error(
      "seedMultipleChoiceQuestion needs exactly one correct option",
    );
  }
  const inserted = await client.execute({
    sql: "INSERT INTO questions (question_text, answer, assignment_id, position, question_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id",
    args: [
      questionText,
      correctOptions[0]!.optionText,
      assignmentId,
      position,
      "multiple_choice",
      nowPlus(1),
      nowPlus(1),
    ],
  });
  const questionId = Number(inserted.rows[0]!.id);

  let optionPosition = 0;
  for (const option of options) {
    await client.execute({
      sql: "INSERT INTO question_options (question_id, option_text, position, is_correct, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      args: [
        questionId,
        option.optionText,
        optionPosition,
        option.isCorrect ? 1 : 0,
        nowPlus(optionPosition + 2),
        nowPlus(optionPosition + 2),
      ],
    });
    optionPosition += 1;
  }
  return questionId;
}

/** Reads the stored question_type of one question (issue #114). */
export async function getQuestionType(
  questionId: number,
): Promise<string | null> {
  const result = await client.execute({
    sql: "SELECT question_type FROM questions WHERE id = ?",
    args: [questionId],
  });
  const row = result.rows[0];
  return row === undefined ? null : String(row.question_type);
}

export type QuestionOptionRow = {
  optionText: string;
  position: number;
  isCorrect: boolean;
};

/** Returns one question's options in position order (issue #114). */
export async function getQuestionOptions(
  questionId: number,
): Promise<QuestionOptionRow[]> {
  const result = await client.execute({
    sql: "SELECT option_text, position, is_correct FROM question_options WHERE question_id = ? ORDER BY position",
    args: [questionId],
  });
  return result.rows.map((row) => ({
    optionText: String(row.option_text),
    position: Number(row.position),
    isCorrect: Boolean(row.is_correct),
  }));
}

/**
 * Seeds an assignment submission for the user identified by email.
 *
 * The user is located by email like the row-level seeders above. Only
 * columns notNull in src/db/schema.ts are filled; started_at/created_at/
 * updated_at must be given explicitly (drizzle-kit push emits no DB-level
 * defaults and $defaultFn is app-level only).
 *
 * submittedAt defaults to null — an in-progress submission, which is what
 * makes the student assignment page render its "Submit assignment" button.
 * Pass a ms timestamp to seed an already-submitted record instead.
 *
 * Returns the seeded submission's id (needed by tests whose target page is
 * addressed by submission id, e.g. the author's submission review page).
 * Existing callers ignore the return value, so this stays backward
 * compatible.
 */
export async function seedSubmission(
  assignmentId: number,
  email: string,
  submittedAt: number | null = null,
): Promise<number> {
  const now = Date.now();
  const inserted = await client.execute({
    sql: `INSERT INTO assignment_submissions (assignment_id, assignee_id, started_at, submitted_at, created_at, updated_at)
          SELECT ?, users.id, ?, ?, ?, ? FROM users WHERE users.email = ?
          RETURNING id`,
    args: [assignmentId, now, submittedAt, now, now, email],
  });
  return Number(inserted.rows[0]!.id);
}

/**
 * Seeds a saved answer (a submission_answers row) for the user identified by
 * email, attached to the user's assignment_submissions row for the given
 * assignment. Mirrors how the app stores answers: one row per (question_id,
 * submission_id) pair, enforced by the submission_answers_question_submission_unique
 * index.
 *
 * Rounds/regrades read this row to display the student's answer with the
 * question, and the question page's form uses it as the default value.
 *
 * The optional isCorrect sets the answer's grade the way the author's
 * review does (issue #89: student course points): true stores 1, false
 * stores 0, and the default null stores an ungraded answer.
 *
 * Only columns notNull in src/db/schema.ts are filled; created_at/updated_at
 * are given explicitly like the other seeders (drizzle-kit push emits no
 * DB-level defaults).
 */
export async function seedSubmissionAnswer(
  assignmentId: number,
  email: string,
  questionId: number,
  answer: string,
  isCorrect: boolean | null = null,
): Promise<void> {
  const now = Date.now();
  await client.execute({
    sql: `INSERT INTO submission_answers (answer, is_correct, question_id, submission_id, created_at, updated_at)
          SELECT ?, ?, ?, assignment_submissions.id, ?, ?
          FROM assignment_submissions
          JOIN users ON users.id = assignment_submissions.assignee_id
          WHERE assignment_submissions.assignment_id = ? AND users.email = ?`,
    args: [
      answer,
      isCorrect === null ? null : isCorrect ? 1 : 0,
      questionId,
      now,
      now,
      assignmentId,
      email,
    ],
  });
}

/**
 * Reads the id of the user row with the given email, so tests can build
 * URLs that address a user directly (issue #110: the submissions tab
 * user filter, ?tab=submissions&user=<id>). Throws when the row is
 * missing, because that is always a test bug (a wrong email), not the
 * behaviour under test.
 */
export async function getUserIdByEmail(email: string): Promise<string> {
  const result = await client.execute({
    sql: "SELECT id FROM users WHERE email = ?",
    args: [email],
  });
  const id = result.rows[0]?.id;
  if (id === undefined) {
    throw new Error(`[e2e] no user found for email ${email}`);
  }
  return String(id);
}

/**
 * Reads the id of the lesson row with the given title in a course, so tests
 * can address the lesson created through the create lesson form (its id is
 * never shown in the UI; the student lesson page lives at /student/lessons/
 * <id>). Throws when the row is missing, because that is always a test bug
 * (a wrong title or course id), not the behaviour under test.
 */
export async function getLessonIdByTitle(
  courseId: number,
  title: string,
): Promise<number> {
  const result = await client.execute({
    sql: "SELECT id FROM lessons WHERE course_id = ? AND title = ?",
    args: [courseId, title],
  });
  const id = result.rows[0]?.id;
  if (id === undefined) {
    throw new Error(
      `[e2e] no lesson found with title "${title}" in course ${courseId}`,
    );
  }
  return Number(id);
}

/**
 * Reads the id of the assignment row with the given title in a course, so
 * tests can address the assignment created through the create assignment
 * form (its id is never shown in the UI; the student assignment page lives
 * at /student/assignments/<id>). Throws when the row is missing, because
 * that is always a test bug (a wrong title or course id), not the
 * behaviour under test.
 */
export async function getAssignmentIdByTitle(
  courseId: number,
  title: string,
): Promise<number> {
  const result = await client.execute({
    sql: "SELECT id FROM assignments WHERE course_id = ? AND title = ?",
    args: [courseId, title],
  });
  const id = result.rows[0]?.id;
  if (id === undefined) {
    throw new Error(
      `[e2e] no assignment found with title "${title}" in course ${courseId}`,
    );
  }
  return Number(id);
}

/**
 * Reads the course_items outline row that points at the given item.
 * Returns null when the row is missing — which is the behaviour under test
 * in issue #35, so this read helper (unlike the seeders) must not throw.
 */
export async function getCourseItemRow(
  itemType: "lesson" | "assignment",
  itemId: number,
): Promise<{ course_id: number; position: number } | null> {
  const result = await client.execute({
    sql: "SELECT course_id, position FROM course_items WHERE item_type = ? AND item_id = ?",
    args: [itemType, itemId],
  });
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return { course_id: Number(row.course_id), position: Number(row.position) };
}

/**
 * Reads the lesson row with the given id. Returns null when the row is
 * missing — which is the behaviour under test in issue #40 (delete a
 * lesson), so this read helper (unlike the seeders) must not throw.
 */
export async function getLessonRow(
  lessonId: number,
): Promise<{ course_id: number; title: string } | null> {
  const result = await client.execute({
    sql: "SELECT course_id, title FROM lessons WHERE id = ?",
    args: [lessonId],
  });
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return { course_id: Number(row.course_id), title: String(row.title) };
}

/**
 * Reads the assignment row with the given id. Returns null when the row
 * is missing — which is the behaviour under test in issue #41 (delete
 * an assignment), so this read helper (unlike the seeders) must not
 * throw.
 */
export async function getAssignmentRow(
  assignmentId: number,
): Promise<{ course_id: number; title: string } | null> {
  const result = await client.execute({
    sql: "SELECT course_id, title FROM assignments WHERE id = ?",
    args: [assignmentId],
  });
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return { course_id: Number(row.course_id), title: String(row.title) };
}

/**
 * Reads the stored value of an assignment's check_on_submit column
 * (issue #86). The author sets it through the "Check answers on submit"
 * checkbox on the create and edit forms. Throws when the row is
 * missing, because that is always a test bug (a wrong id), not the
 * behaviour under test.
 */
export async function getAssignmentCheckOnSubmit(
  assignmentId: number,
): Promise<boolean> {
  const result = await client.execute({
    sql: "SELECT check_on_submit FROM assignments WHERE id = ?",
    args: [assignmentId],
  });
  const value = result.rows[0]?.check_on_submit;
  if (value === undefined) {
    throw new Error(`[e2e] no assignment found with id ${assignmentId}`);
  }
  return Boolean(value);
}

/**
 * Sets an assignment's check_on_submit column (the issue #86 toggle).
 * Issue #95: the student's submit flow auto-checks answers only while
 * this toggle is on, so specs flip it directly instead of walking the
 * author's create form.
 */
export async function setAssignmentCheckOnSubmit(
  assignmentId: number,
  checkOnSubmit: boolean,
): Promise<void> {
  await client.execute({
    sql: "UPDATE assignments SET check_on_submit = ? WHERE id = ?",
    args: [checkOnSubmit ? 1 : 0, assignmentId],
  });
}

/**
 * Reads the stored is_correct grade of one submission_answers row
 * (issue #95: the auto-check on submit writes it). Returns null when
 * the row is missing or its grade is not set, so a test can tell an
 * ungraded answer from a graded-wrong one (false).
 */
export async function getAnswerIsCorrect(
  questionId: number,
  submissionId: number,
): Promise<boolean | null> {
  const result = await client.execute({
    sql: "SELECT is_correct FROM submission_answers WHERE question_id = ? AND submission_id = ?",
    args: [questionId, submissionId],
  });
  const value = result.rows[0]?.is_correct;
  return value === undefined || value === null ? null : Boolean(value);
}

/**
 * Reads the assignment_submissions row with the given id. Returns null
 * when the row is missing — which is the cascade behaviour under test
 * in issue #41 (delete an assignment), so this read helper (unlike the
 * seeders) must not throw.
 */
export async function getSubmissionRow(
  submissionId: number,
): Promise<{ assignment_id: number; submitted_at: number | null } | null> {
  const result = await client.execute({
    sql: "SELECT assignment_id, submitted_at FROM assignment_submissions WHERE id = ?",
    args: [submissionId],
  });
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return {
    assignment_id: Number(row.assignment_id),
    submitted_at: row.submitted_at === null ? null : Number(row.submitted_at),
  };
}

/**
 * Reads the question row with the given id. Returns null when the row is
 * missing — which is the behaviour under test in issue #54 (delete a
 * question), so this read helper (unlike the seeders) must not throw.
 */
export async function getQuestionRow(
  questionId: number,
): Promise<{ assignment_id: number; question_text: string } | null> {
  const result = await client.execute({
    sql: "SELECT assignment_id, question_text FROM questions WHERE id = ?",
    args: [questionId],
  });
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return {
    assignment_id: Number(row.assignment_id),
    question_text: String(row.question_text),
  };
}

/**
 * Reads the submission_answers row for the given (questionId, submissionId)
 * pair. Returns null when the row is missing — which is the cascade
 * behaviour under test in issue #54 (delete a question), so this read
 * helper (unlike the seeders) must not throw.
 */
export async function getAnswerRow(
  questionId: number,
  submissionId: number,
): Promise<{ answer: string } | null> {
  const result = await client.execute({
    sql: "SELECT answer FROM submission_answers WHERE question_id = ? AND submission_id = ?",
    args: [questionId, submissionId],
  });
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return { answer: String(row.answer) };
}

/** Now in ms, nudged by i so rows never collide on created_at. */
function nowPlus(i: number): number {
  return Date.now() + i;
}
