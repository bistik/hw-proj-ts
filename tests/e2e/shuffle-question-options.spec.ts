import { expect, type Page, test } from "@playwright/test";
import { ensureSignedUp, loginViaUi } from "./helpers/auth";
import {
  getQuestionAnswer,
  getQuestionBreakdown,
  getQuestionOptions,
  seedAssignments,
  seedCourse,
  seedMultipleChoiceQuestion,
  seedQuestionWithBreakdown,
  setQuestionBreakdown,
} from "./helpers/db";
import { TEST_USER } from "./test-user";

const ORIGINAL_OPTIONS = [
  { optionText: "$\\frac{1}{2}$", isCorrect: false },
  { optionText: "$\\frac{3}{4}$", isCorrect: true },
  { optionText: "$\\frac{5}{6}$", isCorrect: false },
];
const BREAKDOWN = "Step 1: compare the fractions.\nStep 2: pick the largest value.";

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

let titleSequence = 0;
function nextTitle(prefix: string) {
  titleSequence += 1;
  return `${prefix} ${Date.now()}-${titleSequence}`;
}

async function seedAuthorAssignment() {
  await ensureSignedUp(TEST_USER);
  const courseId = await seedCourse(TEST_USER.email, {
    title: nextTitle("Shuffle options author course"),
    description: "Course for shuffle options specs.",
  });
  const [assignmentId] = await seedAssignments(courseId, [
    "Shuffle options assignment",
  ]);
  return { courseId, assignmentId };
}

test.describe("shuffle multiple-choice options", () => {
  test("shuffles saved options, keeps the correct flag and breakdown, reloads the form, and shows a status alert", async ({
    page,
  }) => {
    const { assignmentId } = await seedAuthorAssignment();
    const questionId = await seedMultipleChoiceQuestion(
      assignmentId,
      nextTitle("Which fraction is the largest?"),
      ORIGINAL_OPTIONS,
      0,
    );
    await setQuestionBreakdown(questionId, BREAKDOWN);
    await openEditQuestion(page, assignmentId, questionId);

    const shuffleButton = page.getByRole("button", {
      name: "Shuffle options",
    });
    await expect(shuffleButton).toBeVisible();
    await shuffleButton.click();

    await expect(page.getByRole("status")).toHaveText("Options shuffled.");

    // Wait for the database order to change. The helper guarantees that
    // the new order differs from the old order.
    const originalOrder = ORIGINAL_OPTIONS.map(
      (option) => option.optionText,
    ).join("|");
    await expect
      .poll(async () =>
        (await getQuestionOptions(questionId))
          .map((option) => option.optionText)
          .join("|"),
      )
      .not.toBe(originalOrder);

    const storedOptions = await getQuestionOptions(questionId);
    expect(storedOptions.map((option) => option.position)).toEqual([0, 1, 2]);
    expect(
      storedOptions
        .map((option) => ({
          optionText: option.optionText,
          isCorrect: option.isCorrect,
        }))
        .sort((a, b) => a.optionText.localeCompare(b.optionText)),
    ).toEqual(
      [...ORIGINAL_OPTIONS].sort((a, b) =>
        a.optionText.localeCompare(b.optionText),
      ),
    );
    expect(
      storedOptions.find((option) => option.isCorrect)?.optionText,
    ).toBe("$\\frac{3}{4}$");

    const reloadedOrder = storedOptions
      .map((option) => option.optionText)
      .join("|");
    await expect
      .poll(async () =>
        (
          await Promise.all(
            [1, 2, 3].map((index) =>
              page.getByLabel(`Option ${index}`, { exact: true }).inputValue(),
            ),
          )
        ).join("|"),
      )
      .toBe(reloadedOrder);

    const correctIndex = storedOptions.findIndex(
      (option) => option.isCorrect,
    );
    await expect(
      page.getByRole("radio", {
        name: `Option ${correctIndex + 1} is correct`,
        exact: true,
      }),
    ).toBeChecked();

    await expect(breakdownTextarea(page)).toHaveValue(BREAKDOWN);
    expect(await getQuestionBreakdown(questionId)).toBe(BREAKDOWN);
    expect(await getQuestionAnswer(questionId)).toBe("$\\frac{3}{4}$");
    await expect(page).toHaveURL(
      new RegExp(`/assignments/${assignmentId}/questions/${questionId}/edit$`),
    );
    await expect(
      page.getByRole("button", { name: "Shuffle options" }),
    ).toBeEnabled();
  });

  test("does not show Shuffle options on a free-text question", async ({
    page,
  }) => {
    const { assignmentId } = await seedAuthorAssignment();
    const questionId = await seedQuestionWithBreakdown(
      assignmentId,
      nextTitle("Free-text question"),
      "Free-text answer",
      "Free-text breakdown",
      0,
    );
    await openEditQuestion(page, assignmentId, questionId);

    await expect(
      page.getByRole("button", { name: "Shuffle options" }),
    ).toHaveCount(0);
  });
});
