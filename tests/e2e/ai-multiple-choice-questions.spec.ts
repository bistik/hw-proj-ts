import { expect, test } from "@playwright/test";
import { ensureSignedUp, loginViaUi } from "./helpers/auth";
import { seedAssignments, seedCourse } from "./helpers/db";
import { TEST_USER } from "./test-user";

// Issue #116, test-driven development red phase: the AI questions tab has
// a "Question type" dropdown. The contract:
// - The dropdown offers "Free text" (value free_text) and "Multiple
//   choice" (value multiple_choice).
// - Free text stays the default, so the current behavior stays the same.

test.describe("AI multiple-choice questions (issue #116)", () => {
  test("the AI questions tab has a Question type dropdown with free text as the default", async ({
    page,
  }) => {
    await ensureSignedUp(TEST_USER);
    const courseId = await seedCourse(TEST_USER.email, {
      title: `AI question type course ${Date.now()}`,
      description: "Course for the AI question type dropdown.",
    });
    const [assignmentId] = await seedAssignments(courseId, [
      "AI question type assignment",
    ]);

    await loginViaUi(page, TEST_USER);
    await page.goto(`/assignments/${assignmentId}?tab=ai-questions`);
    await page.waitForLoadState("networkidle");

    // Scope to the active AI panel: the add-question panel stays mounted
    // and also has a "Question type" fieldset.
    const aiQuestionsPanel = page
      .locator("div.tab-content")
      .filter({ has: page.getByRole("heading", { name: "AI questions" }) });
    await expect(aiQuestionsPanel).toBeVisible();
    const questionType = aiQuestionsPanel
      .locator("fieldset")
      .filter({
        has: page.locator("legend", { hasText: /^Question type$/ }),
      })
      .locator("select");

    await expect(questionType).toBeVisible();
    await expect(questionType).toHaveValue("free_text");
    await expect(
      questionType.getByRole("option", { name: "Free text", exact: true }),
    ).toHaveAttribute("value", "free_text");
    await expect(
      questionType.getByRole("option", {
        name: "Multiple choice",
        exact: true,
      }),
    ).toHaveAttribute("value", "multiple_choice");

    await questionType.selectOption({ label: "Multiple choice" });
    await expect(questionType).toHaveValue("multiple_choice");
  });
});
