import { expect, type Page, test } from "@playwright/test";
import { ensureSignedUp, loginViaUi } from "./helpers/auth";
import {
  getQuestionBreakdown,
  seedAssignments,
  seedCourse,
  seedCourseItems,
  seedEnrollment,
  seedMultipleChoiceQuestion,
  seedQuestions,
  seedQuestionWithBreakdown,
  seedSubmission,
  seedSubmissionAnswer,
} from "./helpers/db";
import { startMockLlm, type MockLlm } from "./helpers/mock-llm";
import { OTHER_USER, TEST_USER } from "./test-user";

// Issue #118, test-driven development red phase: these specs fail until
// the solution breakdown feature exists. The contract:
// - The question edit page has a "Solution breakdown" textarea below
//   the question field and a type="button" "Generate breakdown" button
//   below it.
// - The button sends the current form values, fills the textarea with
//   the returned text, and does not save the question.
// - The author can edit the generated text and save it with "Update
//   question"; the stored text loads again on the edit page.
// - Changing the question text, answer, or multiple-choice options
//   clears the breakdown field.
// - The button is disabled while the request runs.
// - A failed or empty LLM response shows an error and keeps the textarea.
// - Empty question text or answer shows a validation error and no LLM
//   call happens.
// - A submitted student sees "Solution breakdown" below "Correct
//   answer", with line breaks preserved; an unsubmitted student does
//   not receive it.

const GENERATED_BREAKDOWN = "1. Add the numbers.\n2. Write the sum.";

function fieldWithLegend(page: Page, legend: string) {
  return page
    .locator("fieldset")
    .filter({
      has: page.locator("legend", { hasText: new RegExp(`^${legend}$`) }),
    });
}

function breakdownTextarea(page: Page) {
  return fieldWithLegend(page, "Solution breakdown").locator("textarea");
}

function generateButton(page: Page) {
  return page.getByRole("button", { name: "Generate breakdown" });
}

let titleSequence = 0;
function nextTitle(prefix: string) {
  titleSequence += 1;
  return `${prefix} ${Date.now()}-${titleSequence}`;
}

let activeMock: MockLlm | undefined;

test.afterEach(async () => {
  if (activeMock) {
    await activeMock.close();
    activeMock = undefined;
  }
});

async function installMock(
  handler: Parameters<typeof startMockLlm>[0],
): Promise<MockLlm> {
  activeMock = await startMockLlm(handler);
  return activeMock;
}

async function seedAuthorAssignment() {
  await ensureSignedUp(TEST_USER);
  const courseId = await seedCourse(TEST_USER.email, {
    title: nextTitle("Solution breakdown author course"),
    description: "Course for solution breakdown author specs.",
  });
  const [assignmentId] = await seedAssignments(courseId, [
    "Solution breakdown assignment",
  ]);
  return { courseId, assignmentId };
}

async function openEditQuestion(
  page: Page,
  assignmentId: number,
  questionId: number,
) {
  await loginViaUi(page, TEST_USER);
  await page.goto(
    `/assignments/${assignmentId}/questions/${questionId}/edit`,
  );
  await page.waitForLoadState("networkidle");
  await expect(
    page.getByRole("button", { name: "Update question" }),
  ).toBeVisible();
}

async function seedStudentQuestion(breakdown: string | null) {
  await ensureSignedUp(OTHER_USER);
  const questionText = nextTitle("Student breakdown question?");
  const answer = "The student correct answer";
  const courseId = await seedCourse(OTHER_USER.email, {
    title: nextTitle("Solution breakdown student course"),
    description: "Course for solution breakdown student specs.",
  });
  const [assignmentId] = await seedAssignments(courseId, [
    "Solution breakdown assignment",
  ]);
  await seedCourseItems(courseId, [
    { itemType: "assignment", itemId: assignmentId, position: 0 },
  ]);
  const questionId = await seedQuestionWithBreakdown(
    assignmentId,
    questionText,
    answer,
    breakdown,
    0,
  );
  await seedEnrollment(TEST_USER.email, courseId);
  return { courseId, assignmentId, questionId, questionText, answer };
}

test.describe("solution breakdown author page (issue #118)", () => {
  test("the edit page shows an empty Solution breakdown textarea and a non-submitting button below it", async ({
    page,
  }) => {
    const { assignmentId } = await seedAuthorAssignment();
    const [questionId] = await seedQuestions(
      assignmentId,
      ["What is 2 + 2?"],
      ["4"],
    );
    await openEditQuestion(page, assignmentId, questionId!);

    const questionTextarea = fieldWithLegend(page, "Question").locator(
      "textarea",
    );
    const breakdownField = fieldWithLegend(page, "Solution breakdown");
    const textarea = breakdownField.locator("textarea");
    const button = generateButton(page);

    await expect(textarea).toBeVisible();
    await expect(textarea).toHaveValue("");
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute("type", "button");

    const questionBox = await questionTextarea.boundingBox();
    const textareaBox = await textarea.boundingBox();
    const buttonBox = await button.boundingBox();
    expect(questionBox).not.toBeNull();
    expect(textareaBox).not.toBeNull();
    expect(buttonBox).not.toBeNull();
    expect(textareaBox!.y).toBeGreaterThan(questionBox!.y);
    expect(buttonBox!.y).toBeGreaterThan(textareaBox!.y);
  });

  test("Generate breakdown fills the textarea without saving, and Update question saves the edited breakdown", async ({
    page,
  }) => {
    const { assignmentId } = await seedAuthorAssignment();
    const [questionId] = await seedQuestions(
      assignmentId,
      ["What is 6 x 7?"],
      ["42"],
    );
    const mock = await installMock(() => ({ content: GENERATED_BREAKDOWN }));

    await openEditQuestion(page, assignmentId, questionId!);
    await generateButton(page).click();
    const textarea = breakdownTextarea(page);

    await expect(textarea).toHaveValue(GENERATED_BREAKDOWN);
    // Generating fills the textarea only; it does not save the question.
    expect(await getQuestionBreakdown(questionId!)).toBeNull();

    expect(mock.requests).toHaveLength(1);
    const sentPrompt = mock.requests[0]!.messages
      .map((message) => message.content)
      .join("\n");
    expect(sentPrompt).toContain("What is 6 x 7?");
    expect(sentPrompt).toContain("42");

    const editedBreakdown =
      "1. Multiply 6 by 7.\n2. The product is 42.\n3. Check the answer.";
    await textarea.fill(editedBreakdown);
    await expect(textarea).toHaveValue(editedBreakdown);

    await page.getByRole("button", { name: "Update question" }).click();
    await expect(page).toHaveURL(
      new RegExp(`/assignments/${assignmentId}$`),
    );
    await expect
      .poll(async () => await getQuestionBreakdown(questionId!))
      .toBe(editedBreakdown);

    await page.goto(
      `/assignments/${assignmentId}/questions/${questionId}/edit`,
    );
    await page.waitForLoadState("networkidle");
    await expect(breakdownTextarea(page)).toHaveValue(editedBreakdown);

    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(breakdownTextarea(page)).toHaveValue(editedBreakdown);
  });

  test("changing the question text or answer clears the breakdown field", async ({
    page,
  }) => {
    const { assignmentId } = await seedAuthorAssignment();
    const [questionId] = await seedQuestions(
      assignmentId,
      ["What is 2 + 2?"],
      ["4"],
    );
    await installMock(() => ({ content: GENERATED_BREAKDOWN }));
    await openEditQuestion(page, assignmentId, questionId!);

    const textarea = breakdownTextarea(page);
    await generateButton(page).click();
    await expect(textarea).toHaveValue(GENERATED_BREAKDOWN);

    await fieldWithLegend(page, "Question")
      .locator("textarea")
      .fill("What is 3 + 3?");
    await expect(textarea).toHaveValue("");

    await generateButton(page).click();
    await expect(textarea).toHaveValue(GENERATED_BREAKDOWN);
    await fieldWithLegend(page, "Answer")
      .locator("textarea")
      .fill("6");
    await expect(textarea).toHaveValue("");
  });

  test("changing a multiple-choice option or its correct flag clears the breakdown field", async ({
    page,
  }) => {
    const { assignmentId } = await seedAuthorAssignment();
    const questionId = await seedMultipleChoiceQuestion(
      assignmentId,
      "1 + 1 = ?",
      [
        { optionText: "One", isCorrect: false },
        { optionText: "Two", isCorrect: true },
      ],
      0,
    );
    await installMock(() => ({ content: GENERATED_BREAKDOWN }));
    await openEditQuestion(page, assignmentId, questionId);

    const textarea = breakdownTextarea(page);
    await generateButton(page).click();
    await expect(textarea).toHaveValue(GENERATED_BREAKDOWN);

    await page.getByLabel("Option 1", { exact: true }).fill("Uno");
    await expect(textarea).toHaveValue("");

    await generateButton(page).click();
    await expect(textarea).toHaveValue(GENERATED_BREAKDOWN);
    await page
      .getByRole("radio", { name: "Option 1 is correct", exact: true })
      .check();
    await expect(textarea).toHaveValue("");
  });

  test("Generate breakdown disables the button while the request runs", async ({
    page,
  }) => {
    const { assignmentId } = await seedAuthorAssignment();
    const [questionId] = await seedQuestions(
      assignmentId,
      ["What is 2 + 2?"],
      ["4"],
    );
    await installMock(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      return { content: GENERATED_BREAKDOWN };
    });
    await openEditQuestion(page, assignmentId, questionId!);

    const button = generateButton(page);
    await button.click();
    await expect(button).toBeDisabled();
    await expect(breakdownTextarea(page)).toHaveValue(GENERATED_BREAKDOWN, {
      timeout: 10_000,
    });
    await expect(button).toBeEnabled();
  });

  test("a late response does not overwrite the breakdown after the question changes", async ({
    page,
  }) => {
    const { assignmentId } = await seedAuthorAssignment();
    const [questionId] = await seedQuestions(
      assignmentId,
      ["What is 2 + 2?"],
      ["4"],
    );
    await installMock(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      return { content: GENERATED_BREAKDOWN };
    });
    await openEditQuestion(page, assignmentId, questionId!);

    const button = generateButton(page);
    const textarea = breakdownTextarea(page);
    await button.click();
    await expect(button).toBeDisabled();

    await fieldWithLegend(page, "Question")
      .locator("textarea")
      .fill("What is 3 + 3?");
    await expect(button).toBeEnabled({ timeout: 10_000 });
    await expect(textarea).toHaveValue("");
  });

  test("an LLM failure shows an error alert and keeps the current textarea value", async ({
    page,
  }) => {
    const { assignmentId } = await seedAuthorAssignment();
    const [questionId] = await seedQuestions(
      assignmentId,
      ["What is 2 + 2?"],
      ["4"],
    );
    await installMock(() => ({ status: 500 }));
    await openEditQuestion(page, assignmentId, questionId!);

    const textarea = breakdownTextarea(page);
    await textarea.fill("My current breakdown");
    await generateButton(page).click();

    await expect(
      page.getByRole("alert").filter({ hasText: /breakdown/i }),
    ).toBeVisible();
    await expect(textarea).toHaveValue("My current breakdown");
    await expect(generateButton(page)).toBeEnabled();
  });

  test("an empty LLM response shows an error and keeps the current textarea value", async ({
    page,
  }) => {
    const { assignmentId } = await seedAuthorAssignment();
    const [questionId] = await seedQuestions(
      assignmentId,
      ["What is 2 + 2?"],
      ["4"],
    );
    await installMock(() => ({ content: "   \n  " }));
    await openEditQuestion(page, assignmentId, questionId!);

    const textarea = breakdownTextarea(page);
    await textarea.fill("Keep this breakdown");
    await generateButton(page).click();

    await expect(
      page.getByRole("alert").filter({ hasText: /breakdown/i }),
    ).toBeVisible();
    await expect(textarea).toHaveValue("Keep this breakdown");
  });

  test("Generate breakdown with an empty question or answer shows a validation error and does not call the LLM", async ({
    page,
  }) => {
    const { assignmentId } = await seedAuthorAssignment();
    const [questionId] = await seedQuestions(
      assignmentId,
      ["Original question"],
      ["Original answer"],
    );
    const mock = await installMock(() => ({
      content: GENERATED_BREAKDOWN,
    }));
    await openEditQuestion(page, assignmentId, questionId!);

    const questionInput = fieldWithLegend(page, "Question").locator(
      "textarea",
    );
    const answerInput = fieldWithLegend(page, "Answer").locator("textarea");

    await questionInput.fill("");
    await generateButton(page).click();
    await expect(
      page
        .locator("[role='alert'], .text-error")
        .filter({ hasText: /required/i })
        .first(),
    ).toBeVisible();
    expect(mock.requests).toHaveLength(0);

    await questionInput.fill("Original question");
    await answerInput.fill("");
    await generateButton(page).click();
    await expect(
      page
        .locator("[role='alert'], .text-error")
        .filter({ hasText: /required/i })
        .first(),
    ).toBeVisible();
    expect(mock.requests).toHaveLength(0);
  });
});

test.describe("solution breakdown student page (issue #118)", () => {
  test("a submitted student sees the breakdown below Correct answer with line breaks preserved", async ({
    page,
  }) => {
    const breakdown =
      "1. UNIQUE-STEP-ONE\n2. UNIQUE-STEP-TWO\n3. UNIQUE-STEP-THREE";
    const { assignmentId, questionId, questionText, answer } =
      await seedStudentQuestion(breakdown);
    const submissionId = await seedSubmission(
      assignmentId,
      TEST_USER.email,
      Date.now(),
    );
    expect(submissionId).toBeGreaterThan(0);
    await seedSubmissionAnswer(
      assignmentId,
      TEST_USER.email,
      questionId,
      "Student answer",
    );

    await loginViaUi(page, TEST_USER);
    await page.goto(
      `/student/assignments/${assignmentId}/questions/${questionId}`,
    );
    await page.waitForLoadState("networkidle");
    await expect(
      page.getByRole("heading", { name: questionText }),
    ).toBeVisible();

    const correctAnswerLine = page.getByText(/^Correct answer: /);
    await expect(correctAnswerLine).toBeVisible();
    await expect(correctAnswerLine).toContainText(answer);

    const breakdownLink = page.getByRole("button", {
      name: "Solution step-by-step",
    });
    await expect(breakdownLink).toBeVisible();
    const breakdownBlock = page
      .locator(".whitespace-pre-wrap")
      .filter({ hasText: "UNIQUE-STEP-ONE" });
    await expect(breakdownBlock).toHaveCount(0);

    const correctBox = await correctAnswerLine.boundingBox();
    const linkBox = await breakdownLink.boundingBox();
    expect(correctBox).not.toBeNull();
    expect(linkBox).not.toBeNull();
    expect(linkBox!.y).toBeGreaterThan(correctBox!.y);

    await breakdownLink.click();
    await expect(breakdownBlock).toBeVisible();
    expect(await breakdownBlock.textContent()).toBe(breakdown);

    const breakdownBox = await breakdownBlock.boundingBox();
    expect(breakdownBox).not.toBeNull();
    expect(breakdownBox!.y).toBeGreaterThan(linkBox!.y);

    await breakdownLink.click();
    await expect(breakdownBlock).toHaveCount(0);
  });

  test("a submitted student with the correct answer does not see the breakdown link", async ({
    page,
  }) => {
    const breakdown =
      "1. CORRECT-ANSWER-HIDDEN-STEP-ONE\n2. CORRECT-ANSWER-HIDDEN-STEP-TWO";
    const { assignmentId, questionId, answer } =
      await seedStudentQuestion(breakdown);
    await seedSubmission(assignmentId, TEST_USER.email, Date.now());
    await seedSubmissionAnswer(
      assignmentId,
      TEST_USER.email,
      questionId,
      answer,
    );

    await loginViaUi(page, TEST_USER);
    await page.goto(
      `/student/assignments/${assignmentId}/questions/${questionId}`,
    );
    await expect(page.getByText(/^Correct answer: /)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Solution step-by-step" }),
    ).toHaveCount(0);
    await expect(
      page.getByText("CORRECT-ANSWER-HIDDEN-STEP-ONE"),
    ).toHaveCount(0);
  });

  test("a submitted student does not see an empty breakdown", async ({
    page,
  }) => {
    const { assignmentId, questionId } = await seedStudentQuestion("");
    await seedSubmission(assignmentId, TEST_USER.email, Date.now());
    await seedSubmissionAnswer(
      assignmentId,
      TEST_USER.email,
      questionId,
      "Student answer",
    );

    await loginViaUi(page, TEST_USER);
    await page.goto(
      `/student/assignments/${assignmentId}/questions/${questionId}`,
    );
    await expect(page.getByText(/^Correct answer: /)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Solution step-by-step" }),
    ).toHaveCount(0);
  });

  test("an unsubmitted student does not receive the breakdown in the server payload", async ({
    page,
  }) => {
    const breakdown =
      "1. HIDDEN-BREAKDOWN-MARKER-ONE\n2. HIDDEN-BREAKDOWN-MARKER-TWO";
    const { courseId, assignmentId, questionId, questionText } =
      await seedStudentQuestion(breakdown);
    await seedSubmission(assignmentId, TEST_USER.email, null);

    const responseBodies: Promise<string>[] = [];
    page.on("response", (response) => {
      if (response.url().includes("/_serverFn/")) {
        responseBodies.push(
          response
            .body()
            .then((body) => body.toString())
            .catch(() => ""),
        );
      }
    });

    await loginViaUi(page, TEST_USER);
    await page.goto(`/student/courses/${courseId}`);
    await page.waitForLoadState("networkidle");
    await page
      .getByRole("link", { name: "Solution breakdown assignment" })
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/student/assignments/${assignmentId}$`),
    );
    await page.getByRole("link", { name: "Go to question #1" }).click();
    await expect(page).toHaveURL(
      new RegExp(
        `/student/assignments/${assignmentId}/questions/${questionId}$`,
      ),
    );
    await expect(
      page.getByRole("button", { name: "Submit answer" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Solution step-by-step" }),
    ).toHaveCount(0);
    await expect(page.getByText("HIDDEN-BREAKDOWN-MARKER-ONE")).toHaveCount(0);

    const bodies = await Promise.all(responseBodies);
    expect(bodies.some((body) => body.includes(questionText))).toBe(true);
    for (const body of bodies) {
      expect(body).not.toContain("HIDDEN-BREAKDOWN-MARKER-ONE");
      expect(body).not.toContain("HIDDEN-BREAKDOWN-MARKER-TWO");
    }
  });
});
