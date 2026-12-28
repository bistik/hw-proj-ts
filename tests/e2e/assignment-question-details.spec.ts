import { expect, test, type Locator } from "@playwright/test";
import { loginViaUi } from "./helpers/auth";
import {
  seedAssignments,
  seedCourse,
  seedMultipleChoiceQuestion,
  seedQuestionWithBreakdown,
} from "./helpers/db";
import { TEST_USER } from "./test-user";

// Issue #120, test-driven development red phase: the Questions tab on
// the author's assignment detail page shows only question text and the
// edit/delete actions. Each row must also show:
// - its number based on list order (1, 2, ...),
// - the stored answer, with a letter for multiple-choice questions,
// - its question type ("Free text" or "Multiple choice") on the
//   breakdown line,
// - whether a solution breakdown exists ("Yes" for non-empty trimmed
//   text, "No" for null, empty, or whitespace only).
//
// Contract:
// - A list with two questions shows numbers 1 and 2 in display order.
// - A free-text row shows "Answer: <answer>".
// - A multiple-choice row shows "Answer: <letter>. <answer>".
// - A row with a non-empty breakdown shows "Breakdown: Yes".
// - A row without a breakdown (null or whitespace only) shows
//   "Breakdown: No".
// - Every row keeps its Edit question link and Delete question button.

async function seedAuthorAssignment() {
  const courseId = await seedCourse(TEST_USER.email, {
    title: `Question details course ${Date.now()}`,
    description: "Course for assignment question row details specs.",
  });
  const [assignmentId] = await seedAssignments(courseId, [
    "Question details assignment",
  ]);
  return assignmentId;
}

async function openQuestionsTab(page: import("@playwright/test").Page, assignmentId: number) {
  await loginViaUi(page);
  await page.goto(`/assignments/${assignmentId}`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("radio", { name: "Questions", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Questions", exact: true }),
  ).toBeVisible();
}

function rowWithText(page: import("@playwright/test").Page, text: string): Locator {
  return page.locator("ul li").filter({ hasText: text });
}

// Accepts common number labels such as "1.", "1)", "Question 1", or "#1".
function hasNumber(number: number): RegExp {
  return new RegExp(`(?:^|\\s|#)${number}(?:[.):]|\\s|$)`);
}

test.describe("assignment Questions tab row details (issue #120)", () => {
  test("shows row numbers, free-text answer, multiple-choice letter, and breakdown status", async ({
    page,
  }) => {
    const assignmentId = await seedAuthorAssignment();
    // Non-consecutive positions prove the displayed number comes from
    // the row order, not from the stored position.
    const freeText = "Free-text question about Paris";
    const multipleChoice = "Multiple-choice question about size";
    await seedQuestionWithBreakdown(
      assignmentId,
      freeText,
      "Paris",
      "Step one\nStep two",
      2,
    );
    await seedMultipleChoiceQuestion(
      assignmentId,
      multipleChoice,
      [
        { optionText: "One", isCorrect: false },
        { optionText: "Two", isCorrect: true },
        { optionText: "Three", isCorrect: false },
      ],
      5,
    );

    await openQuestionsTab(page, assignmentId);

    const firstRow = rowWithText(page, freeText);
    const secondRow = rowWithText(page, multipleChoice);
    await expect(firstRow).toBeVisible();
    await expect(secondRow).toBeVisible();

    // Numbers follow display order: 1 and 2, not the stored positions.
    await expect(firstRow).toContainText(hasNumber(1));
    await expect(secondRow).toContainText(hasNumber(2));
    const firstBox = await firstRow.boundingBox();
    const secondBox = await secondRow.boundingBox();
    expect(firstBox).not.toBeNull();
    expect(secondBox).not.toBeNull();
    expect(secondBox!.y).toBeGreaterThan(firstBox!.y);

    // Free-text row: stored answer, question type, and a non-empty
    // breakdown on the same line.
    await expect(firstRow).toContainText(/Answer:\s*Paris/);
    await expect(firstRow).toContainText(
      /Question type:\s*Free text\s+Breakdown:\s*Yes/,
    );

    // Multiple-choice row: correct option letter B plus the answer text,
    // question type, and no breakdown.
    await expect(secondRow).toContainText(/Answer:\s*B\.\s*Two/);
    await expect(secondRow).toContainText(
      /Question type:\s*Multiple choice\s+Breakdown:\s*No/,
    );

    // Existing actions stay on every row.
    for (const row of [firstRow, secondRow]) {
      await expect(
        row.getByRole("link", { name: "Edit question" }),
      ).toBeVisible();
      await expect(
        row.getByRole("button", { name: "Delete question" }),
      ).toBeVisible();
    }
  });

  test("shows Breakdown: No for a whitespace-only breakdown", async ({
    page,
  }) => {
    const assignmentId = await seedAuthorAssignment();
    const questionText = "Question with blank breakdown";
    await seedQuestionWithBreakdown(
      assignmentId,
      questionText,
      "Visible answer",
      "   \n\t  ",
      0,
    );

    await openQuestionsTab(page, assignmentId);

    const row = rowWithText(page, questionText);
    await expect(row).toBeVisible();
    await expect(row).toContainText(/Answer:\s*Visible answer/);
    await expect(row).toContainText(
      /Question type:\s*Free text\s+Breakdown:\s*No/,
    );
  });
});
