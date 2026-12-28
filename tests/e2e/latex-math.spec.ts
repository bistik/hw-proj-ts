import { expect, type Page, test } from "@playwright/test";
import { ensureSignedUp, loginViaUi } from "./helpers/auth";
import {
  seedAssignments,
  seedCourse,
  seedCourseItems,
  seedEnrollment,
  seedMultipleChoiceQuestion,
  seedQuestionWithBreakdown,
  seedQuestions,
  seedSubmission,
  seedSubmissionAnswer,
} from "./helpers/db";
import { OTHER_USER, TEST_USER } from "./test-user";

// Issue #121, test-driven development red phase: these specs fail until
// LaTeX math renders as formatted math. The contract:
// - The example display equation renders on the student question page.
// - The same equation renders in the author assignment Questions tab.
// - Math renders in multiple-choice options.
// - Math renders in the student answer, correct answer, and breakdown.

const DISPLAY_EXAMPLE = String.raw`$$T = \frac{12}{0.30} = 40\text{ L}$$`;

let titleSequence = 0;

function nextTitle(prefix: string) {
  titleSequence += 1;
  return `${prefix} ${Date.now()}-${titleSequence}`;
}

async function seedStudentAssignment(
  seedQuestionsForAssignment: (assignmentId: number) => Promise<void>,
) {
  await ensureSignedUp(OTHER_USER);
  const courseId = await seedCourse(OTHER_USER.email, {
    title: nextTitle("LaTeX math student course"),
    description: "Course for LaTeX math student specs.",
  });
  const [assignmentId] = await seedAssignments(courseId, [
    "LaTeX math assignment",
  ]);
  await seedCourseItems(courseId, [
    { itemType: "assignment", itemId: assignmentId, position: 0 },
  ]);
  await seedQuestionsForAssignment(assignmentId);
  return { courseId, assignmentId };
}

async function openStudentQuestion(
  page: Page,
  courseId: number,
  assignmentId: number,
  questionId: number,
) {
  await seedEnrollment(TEST_USER.email, courseId);
  await loginViaUi(page, TEST_USER);
  await page.goto(
    `/student/assignments/${assignmentId}/questions/${questionId}`,
  );
  await page.waitForLoadState("networkidle");
}

test.describe("LaTeX math rendering (issue #121)", () => {
  test("renders the example equation on the student question page", async ({
    page,
  }) => {
    let questionId = 0;
    const { courseId, assignmentId } = await seedStudentAssignment(
      async (assignmentId) => {
        [questionId] = await seedQuestions(assignmentId, [DISPLAY_EXAMPLE]);
      },
    );
    await seedSubmission(assignmentId, TEST_USER.email);

    await openStudentQuestion(page, courseId, assignmentId, questionId);

    const questionHeading = page
      .locator("h3")
      .filter({ has: page.locator(".katex") });
    await expect(questionHeading).toBeVisible();
    await expect(questionHeading.locator(".katex-display")).toBeVisible();
  });

  test("renders the example equation in the author assignment Questions tab", async ({
    page,
  }) => {
    await ensureSignedUp(TEST_USER);
    const courseId = await seedCourse(TEST_USER.email, {
      title: nextTitle("LaTeX math author course"),
      description: "Course for LaTeX math author specs.",
    });
    const [assignmentId] = await seedAssignments(courseId, [
      "LaTeX math author assignment",
    ]);
    await seedQuestions(assignmentId, [DISPLAY_EXAMPLE]);

    await loginViaUi(page, TEST_USER);
    await page.goto(`/assignments/${assignmentId}`);
    await page.waitForLoadState("networkidle");
    await page.getByRole("radio", { name: "Questions", exact: true }).click();

    const questionRow = page
      .locator("ul li")
      .filter({ has: page.locator(".katex") });
    await expect(questionRow).toHaveCount(1);
    await expect(questionRow.locator(".katex-display")).toBeVisible();
    await expect(
      questionRow.getByRole("link", { name: "Edit question" }),
    ).toBeVisible();
  });

  test("renders math in multiple-choice question options", async ({ page }) => {
    let questionId = 0;
    const { courseId, assignmentId } = await seedStudentAssignment(
      async (assignmentId) => {
        questionId = await seedMultipleChoiceQuestion(
          assignmentId,
          "Which volume is correct?",
          [
            { optionText: String.raw`$40\text{ L}$`, isCorrect: true },
            { optionText: String.raw`$30\text{ L}$`, isCorrect: false },
          ],
          0,
        );
      },
    );
    await seedSubmission(assignmentId, TEST_USER.email);

    await openStudentQuestion(page, courseId, assignmentId, questionId);

    const mathOptions = page
      .locator("label")
      .filter({ has: page.locator(".katex") });
    await expect(mathOptions).toHaveCount(2);
    await expect(mathOptions.first()).toBeVisible();
  });

  test("renders math in student answer, correct answer, and breakdown", async ({
    page,
  }) => {
    let questionId = 0;
    const questionText = nextTitle("Math breakdown question");
    const { courseId, assignmentId } = await seedStudentAssignment(
      async (assignmentId) => {
        questionId = await seedQuestionWithBreakdown(
          assignmentId,
          questionText,
          String.raw`$40\text{ L}$`,
          DISPLAY_EXAMPLE,
          0,
        );
      },
    );
    await seedSubmission(assignmentId, TEST_USER.email, Date.now());
    await seedSubmissionAnswer(
      assignmentId,
      TEST_USER.email,
      questionId,
      String.raw`$30\text{ L}$`,
    );

    await openStudentQuestion(page, courseId, assignmentId, questionId);

    await expect(
      page.getByRole("heading", { name: questionText }),
    ).toBeVisible();

    const yourAnswerLine = page.getByText(/^Your answer: /);
    await expect(yourAnswerLine).toBeVisible();
    await expect(yourAnswerLine.locator(".katex").first()).toBeVisible();

    const correctAnswerLine = page.getByText(/^Correct answer: /);
    await expect(correctAnswerLine).toBeVisible();
    await expect(correctAnswerLine.locator(".katex").first()).toBeVisible();

    await expect(page.locator(".katex-display")).toHaveCount(0);
    const breakdownToggle = page.getByRole("button", {
      name: "Solution step-by-step",
    });
    await expect(breakdownToggle).toBeVisible();
    await breakdownToggle.click();
    await expect(page.locator(".katex-display")).toBeVisible();
  });
});
