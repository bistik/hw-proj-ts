import { expect, type Page, test } from "@playwright/test";
import {
  ensureSignedUp,
  loginViaUi,
  logoutViaUi,
} from "./helpers/auth";
import {
  getAnswerIsCorrect,
  getAnswerRow,
  getQuestionOptions,
  getQuestionType,
  seedAssignments,
  seedCourse,
  seedCourseItems,
  seedEnrollment,
  seedMultipleChoiceQuestion,
  seedSubmission,
  seedSubmissionAnswer,
  setAssignmentCheckOnSubmit,
} from "./helpers/db";
import { OTHER_USER, TEST_USER } from "./test-user";

// Issue #114, test-driven development red phase: these specs fail until
// multiple-choice questions exist. The contract:
// - The add and edit forms have a "Question type" select with the options
//   "Free text" (value free_text) and "Multiple choice" (value
//   multiple_choice). Free text stays the default.
// - In multiple-choice mode the form shows option text inputs with
//   accessible names "Option 1", "Option 2", ... and a correct-answer
//   radio "Option N is correct" for each option. It starts with two
//   options; "Add option" adds the next option. Only one option is correct.
// - The database keeps the options in position order, with the correct
//   flag on the single correct option.
// - On the student question page the options render as radio buttons in
//   order, labelled with the option text only. The stored answer is the
//   selected option's text.
// - Auto-check grades a multiple-choice answer by its correct option.
// - After submission the student sees "Your answer: <text>" and
//   "Correct answer: <text>", with no answer form.
// - The author review page shows the student's answer and the correct
//   option.

function fieldWithLegend(page: Page, legend: string) {
  return page
    .locator("fieldset")
    .filter({ has: page.locator("legend", { hasText: new RegExp(`^${legend}$`) }) });
}

function questionIdFromEditHref(href: string | null): number {
  const match = /\/questions\/(\d+)\/edit$/.exec(href ?? "");
  if (!match) {
    throw new Error(`no question id in edit link "${href}"`);
  }
  return Number(match[1]);
}

async function openAddQuestionTab(page: Page, assignmentId: number) {
  await page.goto(`/assignments/${assignmentId}?tab=add-question`);
  await page.waitForLoadState("networkidle");
}

async function seedAuthorCourseWithAssignment(page: Page) {
  await ensureSignedUp(TEST_USER);
  const courseId = await seedCourse(TEST_USER.email, {
    title: `Multiple-choice course ${Date.now()}`,
    description: "Course for multiple-choice question specs.",
  });
  const [assignmentId] = await seedAssignments(courseId, [
    "Multiple-choice assignment",
  ]);
  return { courseId, assignmentId };
}

async function seedStudentCourseWithAssignment(page: Page) {
  await ensureSignedUp(OTHER_USER);
  const title = `Multiple-choice student course ${Date.now()}`;
  const courseId = await seedCourse(OTHER_USER.email, {
    title,
    description: "Course authored by the second E2E user.",
  });
  const [assignmentId] = await seedAssignments(courseId, [
    "Multiple-choice student assignment",
  ]);
  await seedCourseItems(courseId, [
    { itemType: "assignment", itemId: assignmentId, position: 0 },
  ]);
  await seedEnrollment(TEST_USER.email, courseId);
  return { courseId, assignmentId };
}

test.describe("multiple-choice questions (issue #114)", () => {
  test("the author creates a multiple-choice question with options and a correct option", async ({
    page,
  }) => {
    const { assignmentId } = await seedAuthorCourseWithAssignment(page);
    await loginViaUi(page);
    await openAddQuestionTab(page, assignmentId);

    const questionType = fieldWithLegend(page, "Question type").locator(
      "select",
    );
    await questionType.selectOption({ label: "Multiple choice" });
    await expect(questionType).toHaveValue("multiple_choice");

    const questionText = `1 + 1 = ? ${Date.now()}`;
    await fieldWithLegend(page, "Question")
      .locator("textarea")
      .fill(questionText);

    await page.getByLabel("Option 1", { exact: true }).fill("1");
    await page.getByLabel("Option 2", { exact: true }).fill("2");
    await page.getByRole("button", { name: "Add option" }).click();
    await page.getByLabel("Option 3", { exact: true }).fill("3");

    const correctOption = page.getByRole("radio", {
      name: "Option 2 is correct",
      exact: true,
    });
    await correctOption.check();
    await expect(correctOption).toBeChecked();

    await page.getByRole("button", { name: "Add question" }).click();

    const row = page.locator("ul li").filter({ hasText: questionText });
    await expect(row).toBeVisible();
    const questionId = questionIdFromEditHref(
      await row.getByRole("link", { name: "Edit question" }).getAttribute("href"),
    );

    expect(await getQuestionType(questionId)).toBe("multiple_choice");
    expect(await getQuestionOptions(questionId)).toEqual([
      { optionText: "1", position: 0, isCorrect: false },
      { optionText: "2", position: 1, isCorrect: true },
      { optionText: "3", position: 2, isCorrect: false },
    ]);
  });

  test("the add form defaults to free text and creates a free-text question with no options", async ({
    page,
  }) => {
    const { assignmentId } = await seedAuthorCourseWithAssignment(page);
    await loginViaUi(page);
    await openAddQuestionTab(page, assignmentId);

    const questionType = fieldWithLegend(page, "Question type").locator(
      "select",
    );
    await expect(questionType).toHaveValue("free_text");

    const questionText = `Free-text question ${Date.now()}`;
    await fieldWithLegend(page, "Question")
      .locator("textarea")
      .fill(questionText);
    await fieldWithLegend(page, "Answer")
      .locator("input, textarea")
      .fill("Free-text answer");
    await page.getByRole("button", { name: "Add question" }).click();

    const row = page.locator("ul li").filter({ hasText: questionText });
    await expect(row).toBeVisible();
    const questionId = questionIdFromEditHref(
      await row.getByRole("link", { name: "Edit question" }).getAttribute("href"),
    );

    expect(await getQuestionType(questionId)).toBe("free_text");
    expect(await getQuestionOptions(questionId)).toEqual([]);
  });

  test("the edit page prefills the question type on direct load", async ({
    page,
  }) => {
    const { assignmentId } = await seedAuthorCourseWithAssignment(page);
    const questionId = await seedMultipleChoiceQuestion(
      assignmentId,
      "Direct-load multiple-choice question",
      [
        { optionText: "One", isCorrect: false },
        { optionText: "Two", isCorrect: true },
      ],
      0,
    );

    await loginViaUi(page);
    await page.goto(
      `/assignments/${assignmentId}/questions/${questionId}/edit`,
    );
    await page.waitForLoadState("networkidle");

    const questionType = fieldWithLegend(page, "Question type").locator(
      "select",
    );
    await expect(questionType).toHaveValue("multiple_choice");
    await expect(page.getByLabel("Option 1", { exact: true })).toHaveValue(
      "One",
    );
    await expect(page.getByLabel("Option 2", { exact: true })).toHaveValue(
      "Two",
    );
  });

  test("the author edits the options and the correct option", async ({
    page,
  }) => {
    const { assignmentId } = await seedAuthorCourseWithAssignment(page);
    const questionId = await seedMultipleChoiceQuestion(
      assignmentId,
      "Original multiple-choice question",
      [
        { optionText: "One", isCorrect: false },
        { optionText: "Two", isCorrect: true },
        { optionText: "Three", isCorrect: false },
      ],
      0,
    );

    await loginViaUi(page);
    await page.goto(`/assignments/${assignmentId}`);
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: "Edit question" }).click();
    await expect(page).toHaveURL(
      new RegExp(`/assignments/${assignmentId}/questions/${questionId}/edit$`),
    );

    const questionType = fieldWithLegend(page, "Question type").locator(
      "select",
    );
    await expect(questionType).toHaveValue("multiple_choice");
    await expect(page.getByLabel("Option 1", { exact: true })).toHaveValue(
      "One",
    );
    await expect(page.getByLabel("Option 2", { exact: true })).toHaveValue(
      "Two",
    );
    await expect(page.getByLabel("Option 3", { exact: true })).toHaveValue(
      "Three",
    );
    const option2Radio = page.getByRole("radio", {
      name: "Option 2 is correct",
      exact: true,
    });
    const option3Radio = page.getByRole("radio", {
      name: "Option 3 is correct",
      exact: true,
    });
    await expect(option2Radio).toBeChecked();

    const editedQuestionText = `Edited multiple-choice question ${Date.now()}`;
    await fieldWithLegend(page, "Question")
      .locator("textarea")
      .fill(editedQuestionText);
    await page.getByLabel("Option 3", { exact: true }).fill("Four");
    await option3Radio.check();
    await expect(option3Radio).toBeChecked();
    await expect(option2Radio).not.toBeChecked();
    await page.getByRole("button", { name: "Update question" }).click();

    await expect(page).toHaveURL(
      new RegExp(`/assignments/${assignmentId}$`),
    );
    await expect(
      page.locator("ul li").filter({ hasText: editedQuestionText }),
    ).toBeVisible();
    expect(await getQuestionOptions(questionId)).toEqual([
      { optionText: "One", position: 0, isCorrect: false },
      { optionText: "Two", position: 1, isCorrect: false },
      { optionText: "Four", position: 2, isCorrect: true },
    ]);
  });

  test("the add form shows option errors for empty and duplicate options", async ({
    page,
  }) => {
    const { assignmentId } = await seedAuthorCourseWithAssignment(page);
    await loginViaUi(page);
    await openAddQuestionTab(page, assignmentId);

    const questionType = fieldWithLegend(page, "Question type").locator(
      "select",
    );
    await questionType.selectOption({ label: "Multiple choice" });
    await fieldWithLegend(page, "Question")
      .locator("textarea")
      .fill("1 + 1 = ?");

    // Both option texts start empty. Mark Option 2 correct and submit:
    // the empty-option error must show under the options field and the
    // form must not create a question (review of PR #115).
    await page
      .getByRole("radio", { name: "Option 2 is correct", exact: true })
      .check();
    await page.getByRole("button", { name: "Add question" }).click();
    await expect(page.getByText("Option text is required")).toBeVisible();
    await expect(page).toHaveURL(
      new RegExp(`/assignments/${assignmentId}(\\?|$)`),
    );

    // Duplicate option texts are rejected too, so the answer text cannot
    // identify two options and grade the wrong one (review of PR #115).
    await page.getByLabel("Option 1", { exact: true }).fill("Same");
    await page.getByLabel("Option 2", { exact: true }).fill("  Same  ");
    await page.getByRole("button", { name: "Add question" }).click();
    await expect(page.getByText("Option texts must be unique")).toBeVisible();
    await expect(page).toHaveURL(
      new RegExp(`/assignments/${assignmentId}(\\?|$)`),
    );
  });

  test("the student selects options, submits them, and auto-check grades correct and incorrect choices", async ({
    page,
  }) => {
    const { courseId, assignmentId } =
      await seedStudentCourseWithAssignment(page);
    await setAssignmentCheckOnSubmit(assignmentId, true);
    const assignmentTitle = "Multiple-choice student assignment";
    const firstQuestionId = await seedMultipleChoiceQuestion(
      assignmentId,
      "1 + 1 = ?",
      [
        { optionText: "One", isCorrect: false },
        { optionText: "Two", isCorrect: true },
        { optionText: "Three", isCorrect: false },
      ],
      0,
    );
    const secondQuestionId = await seedMultipleChoiceQuestion(
      assignmentId,
      "What is the sky color?",
      [
        { optionText: "Red", isCorrect: false },
        { optionText: "Blue", isCorrect: true },
        { optionText: "Green", isCorrect: false },
      ],
      1,
    );
    const submissionId = await seedSubmission(assignmentId, TEST_USER.email);

    await loginViaUi(page, TEST_USER);
    await page.goto(`/student/courses/${courseId}`);
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: assignmentTitle }).click();
    await expect(page).toHaveURL(
      new RegExp(`/student/assignments/${assignmentId}$`),
    );
    await page.getByRole("link", { name: "Go to question #1" }).click();
    await expect(page).toHaveURL(
      new RegExp(
        `/student/assignments/${assignmentId}/questions/${firstQuestionId}$`,
      ),
    );
    await expect(
      page.getByRole("heading", { name: "1 + 1 = ?" }),
    ).toBeVisible();
    await expect(
      page.getByRole("radio", { name: "One", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("radio", { name: "Three", exact: true }),
    ).toBeVisible();

    const correctChoice = page.getByRole("radio", {
      name: "Two",
      exact: true,
    });
    await correctChoice.check();
    await page.getByRole("button", { name: "Submit answer" }).click();

    await expect(page).toHaveURL(
      new RegExp(
        `/student/assignments/${assignmentId}/questions/${secondQuestionId}$`,
      ),
    );
    await expect(
      page.getByRole("heading", { name: "What is the sky color?" }),
    ).toBeVisible();
    await page
      .getByRole("radio", { name: "Red", exact: true })
      .check();
    await page.getByRole("button", { name: "Submit answer" }).click();

    await expect
      .poll(async () => (await getAnswerRow(secondQuestionId, submissionId))?.answer)
      .toBe("Red");
    expect((await getAnswerRow(firstQuestionId, submissionId))?.answer).toBe(
      "Two",
    );

    await page.getByRole("link", { name: "Back to assignment" }).click();
    await expect(page).toHaveURL(
      new RegExp(`/student/assignments/${assignmentId}$`),
    );
    const submitButton = page.getByRole("button", {
      name: "Submit assignment",
    });
    await expect(submitButton).toBeVisible();
    const confirmModal = page
      .locator("dialog.modal")
      .filter({ hasText: "Submit this assignment?" });
    await expect
      .poll(
        async () => {
          await submitButton.click();
          return confirmModal.isVisible();
        },
        { timeout: 15_000 },
      )
      .toBe(true);
    await confirmModal.getByRole("button", { name: "Okay" }).click();

    const scoreModal = page
      .locator("dialog.modal[open]")
      .filter({ hasText: "Your score" });
    await expect(scoreModal).toBeVisible();
    await expect(scoreModal.getByText("Your score: 1/2")).toBeVisible();
    expect(
      await getAnswerIsCorrect(firstQuestionId, submissionId),
    ).toBe(true);
    expect(await getAnswerIsCorrect(secondQuestionId, submissionId)).toBe(
      false,
    );

    await scoreModal.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL(
      new RegExp(`/student/courses/${courseId}$`),
    );
  });

  test("a submitted student sees the selected option and the correct option, with no answer form", async ({
    page,
  }) => {
    const { assignmentId } = await seedStudentCourseWithAssignment(page);
    const questionId = await seedMultipleChoiceQuestion(
      assignmentId,
      "1 + 1 = ?",
      [
        { optionText: "One", isCorrect: false },
        { optionText: "Two", isCorrect: true },
        { optionText: "Three", isCorrect: false },
      ],
      0,
    );
    await seedSubmission(assignmentId, TEST_USER.email, Date.now());
    await seedSubmissionAnswer(
      assignmentId,
      TEST_USER.email,
      questionId,
      "One",
    );

    await loginViaUi(page, TEST_USER);
    await page.goto(
      `/student/assignments/${assignmentId}/questions/${questionId}`,
    );
    await expect(
      page.getByRole("heading", { name: "1 + 1 = ?" }),
    ).toBeVisible();

    const yourAnswerLine = page.getByText(/^Your answer: /);
    await expect(yourAnswerLine).toBeVisible();
    await expect(yourAnswerLine).toContainText("One");
    const correctAnswerLine = page.getByText(/^Correct answer: /);
    await expect(correctAnswerLine).toBeVisible();
    await expect(correctAnswerLine).toContainText("Two");

    await expect(page.getByRole("radio")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Submit answer" }),
    ).toHaveCount(0);
  });

  test("the author review page shows the selected option and the correct option", async ({
    page,
  }) => {
    await ensureSignedUp(OTHER_USER);
    const courseId = await seedCourse(OTHER_USER.email, {
      title: `Multiple-choice review course ${Date.now()}`,
      description: "Course for multiple-choice review specs.",
    });
    const [assignmentId] = await seedAssignments(courseId, [
      "Multiple-choice review assignment",
    ]);
    const questionText = `Review question ${Date.now()}`;
    const questionId = await seedMultipleChoiceQuestion(
      assignmentId,
      questionText,
      [
        { optionText: "One", isCorrect: false },
        { optionText: "Two", isCorrect: true },
        { optionText: "Three", isCorrect: false },
      ],
      0,
    );
    const submissionId = await seedSubmission(
      assignmentId,
      TEST_USER.email,
      Date.now(),
    );
    await seedSubmissionAnswer(
      assignmentId,
      TEST_USER.email,
      questionId,
      "One",
    );
    await logoutViaUi(page);

    await loginViaUi(page, OTHER_USER);
    await page.goto(
      `/courses/${courseId}/assignments/${assignmentId}/submissions/${submissionId}`,
    );

    const card = page.locator(".card").filter({ hasText: questionText });
    await expect(card).toBeVisible();
    const studentAnswerLine = card
      .locator("p")
      .filter({ hasText: /^Student answer:/ });
    await expect(studentAnswerLine).toBeVisible();
    await expect(studentAnswerLine).toContainText("One");
    const correctAnswerLine = card
      .locator("p")
      .filter({ hasText: /^Correct answer:/ });
    await expect(correctAnswerLine).toBeVisible();
    await expect(correctAnswerLine).toContainText("Two");
  });
});
