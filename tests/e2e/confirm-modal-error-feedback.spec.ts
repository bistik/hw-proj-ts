import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  ensureSignedUp,
  loginViaUi,
  logoutViaUi,
} from "./helpers/auth";
import { createCourseViaUi } from "./helpers/course";
import {
  getSubmissionRow,
  seedAssignments,
  seedCourseItems,
  seedEnrollment,
  seedQuestions,
  seedSubmission,
} from "./helpers/db";
import { OTHER_USER, TEST_USER } from "./test-user";

// Issue #46: ConfirmModal gives no feedback when the server fn behind
// it fails. Acceptance items:
// 1. The modal shows an error message when the action behind it fails.
// 2. The user can retry the action from the modal.
// 3. The user can cancel out of the modal after a failure.
//
// The tests use the student submit flow on the assignment overview
// page. Its onConfirm awaits submitAssignment without its own catch
// (PR #96 review), so a failed submit rejects straight through the
// modal. This is the consumer from the issue comment. The fix belongs
// in ConfirmModal itself, so every consumer gets the feedback.
//
// A route intercept fails the submit /_serverFn POST with the copy the
// real fn throws ("Could not submit assignment.", mutate-submission
// ts). The client-side fetcher turns a non-OK plain-text response into
// an Error whose message is the response body, so the rejection is
// deterministic and matches the real failure.
//
// Test-driven development red phase: ConfirmModal does not catch the
// rejected onConfirm today. The spinner stops, the modal stays open,
// and the rejection stays unhandled. Every test below fails at the
// missing error message until the modal handles the failure.

const ASSIGNMENT_TITLE = "Error feedback submit assignment";

// Must equal the copy submitAssignment throws, so the intercepted
// failure is indistinguishable from the real one.
const SUBMIT_ERROR_MESSAGE = "Could not submit assignment.";

/**
 * Creates a course authored by OTHER_USER with one seeded stored-off
 * assignment holding one question, and returns the course, assignment
 * and question ids. The course is deliberately NOT TEST_USER's: the
 * only route to its student pages must be the enrollment row.
 */
async function createCourseWithAssignment(page: Page) {
  await ensureSignedUp(OTHER_USER);
  await loginViaUi(page, OTHER_USER);
  const coursePath = await createCourseViaUi(page, {
    title: `Error feedback course ${Date.now()}`,
    description: "Authored by the second E2E user.",
  });
  const courseId = Number(/\/courses\/(\d+)$/.exec(coursePath)![1]);
  const [assignmentId] = await seedAssignments(courseId, [
    ASSIGNMENT_TITLE,
  ]);
  // The student course page lists items by course_items.position, so
  // the assignment needs an outline row for its link to show up there.
  await seedCourseItems(courseId, [
    { itemType: "assignment", itemId: assignmentId, position: 0 },
  ]);
  const questionIds = await seedQuestions(
    assignmentId,
    ["Error feedback question one"],
    ["Correct answer one"],
  );
  await logoutViaUi(page);
  return { courseId, assignmentId, questionIds };
}

/**
 * Seeds TEST_USER's enrollment and in-progress submission on the
 * assignment, and returns the submission id. The submission makes the
 * overview page submittable (canSubmit: a submission row exists and
 * submitted_at is null).
 */
async function seedStudentInProgressSubmission(
  courseId: number,
  assignmentId: number,
) {
  await seedEnrollment(TEST_USER.email, courseId);
  return seedSubmission(assignmentId, TEST_USER.email);
}

/**
 * Fails the first `failures` POST server fn calls with the copy the
 * real submitAssignment fn throws, then lets later calls through.
 * Install it after the author-side setup (createCourseViaUi posts a
 * create server fn) and before the student flow. GET loaders pass
 * through untouched, and login posts to /api/auth, not /_serverFn, so
 * neither is affected.
 */
async function failSubmitServerFn(page: Page, failures: number) {
  let failed = 0;
  await page.route("**/_serverFn/**", (route) => {
    if (route.request().method() === "POST" && failed < failures) {
      failed += 1;
      return route.fulfill({
        status: 500,
        // The client-side fetcher throws new Error(body) for a non-OK
        // plain-text response, so the body becomes the Error message.
        headers: { "content-type": "text/plain" },
        body: SUBMIT_ERROR_MESSAGE,
      });
    }
    return route.continue();
  });
}

/**
 * Logs TEST_USER in and walks to the assignment overview page like a
 * real student: course page → assignment card link. Waits for
 * hydration before the assignment link click, like the sibling submit
 * specs, so React handles the client-side navigation.
 */
async function openAssignmentOverview(
  page: Page,
  courseId: number,
  assignmentId: number,
) {
  await loginViaUi(page, TEST_USER);
  await page.goto(`/student/courses/${courseId}`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: ASSIGNMENT_TITLE }).click();
  await expect(page).toHaveURL(
    new RegExp(`/student/assignments/${assignmentId}$`),
  );
}

/**
 * Clicks the overview page's "Submit assignment" button until the
 * confirmation modal opens, and returns the modal locator. Like the
 * sibling specs: hydration in dev can lag the SSR-rendered button, so
 * a click that falls through does nothing and the test must retry
 * until the modal is open.
 */
async function openSubmitConfirmModal(page: Page) {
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
  return confirmModal;
}

/**
 * Clicks the modal's Okay button until the submission actually starts.
 *
 * Like the sibling submit spec (student-question-submit-assignment
 * spec.ts): in dev the first click can race the module graph load and
 * do nothing. The submission has started once the page posts the
 * submitAssignment server fn call to /_serverFn. That POST fires
 * before any error UI could exist, and this page makes no other POST
 * server fn call: the loader and its invalidation use GET, and login
 * posts to /api/auth.
 */
async function clickOkayUntilSubmitStarts(page: Page, okayButton: Locator) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const submitStarted = page
      .waitForRequest(
        (request) =>
          request.method() === "POST" &&
          request.url().includes("/_serverFn/"),
        { timeout: 2000 },
      )
      .catch(() => null);
    await okayButton.click();
    if (await submitStarted) return;
    // The click raced hydration and did nothing; click again.
  }
  throw new Error(
    "clickOkayUntilSubmitStarts: the submission never started after 3 attempts",
  );
}

test.describe("confirm modal error feedback (issue #46)", () => {
  // Issue #46 acceptance item 1: the modal shows the failed action's
  // error message, and stays open with working actions (the spinner
  // stops, both buttons accept clicks again), so the outcome is not
  // ambiguous.
  test("the confirm modal shows the submit error message and stays open when the submit fails", async ({
    page,
  }) => {
    const { courseId, assignmentId } = await createCourseWithAssignment(
      page,
    );
    const submissionId = await seedStudentInProgressSubmission(
      courseId,
      assignmentId,
    );
    // Every submit attempt fails: the test observes the failed state.
    await failSubmitServerFn(page, Number.POSITIVE_INFINITY);
    await openAssignmentOverview(page, courseId, assignmentId);

    const confirmModal = await openSubmitConfirmModal(page);
    const okayButton = confirmModal.getByRole("button", { name: "Okay" });
    await clickOkayUntilSubmitStarts(page, okayButton);

    // The modal shows the failed action's error message, like the
    // FormErrorAlert pattern elsewhere in the app. Nothing shows
    // today: the rejection stays unhandled behind the open modal.
    await expect(
      confirmModal.getByText(SUBMIT_ERROR_MESSAGE),
    ).toBeVisible();

    // The modal stays open over the page: the user decides what to do
    // about the failure.
    await expect(confirmModal).toBeVisible();

    // The pending state is over: the spinner is gone and both actions
    // accept clicks again, so a retry or a cancel is possible.
    await expect(okayButton).toBeEnabled();
    await expect(okayButton.locator(".loading")).toHaveCount(0);
    await expect(
      confirmModal.getByRole("button", { name: "Cancel" }),
    ).toBeEnabled();

    // The submit did not land: the submission stays in progress.
    const row = await getSubmissionRow(submissionId);
    expect(row?.submitted_at).toBe(null);
  });

  // Issue #46 acceptance item 2: after a failure, the user can retry
  // the action from the modal and the retry can succeed.
  test("the student can retry the submit from the modal after a failure", async ({
    page,
  }) => {
    const { courseId, assignmentId } = await createCourseWithAssignment(
      page,
    );
    const submissionId = await seedStudentInProgressSubmission(
      courseId,
      assignmentId,
    );
    // Only the first submit fails; the retry goes to the real server.
    await failSubmitServerFn(page, 1);
    await openAssignmentOverview(page, courseId, assignmentId);

    const confirmModal = await openSubmitConfirmModal(page);
    const okayButton = confirmModal.getByRole("button", { name: "Okay" });

    // The first submit fails and the modal says so.
    await clickOkayUntilSubmitStarts(page, okayButton);
    await expect(
      confirmModal.getByText(SUBMIT_ERROR_MESSAGE),
    ).toBeVisible();

    // The retry: a second Okay click runs the submit again. This
    // time the server fn answers, the modal closes...
    await clickOkayUntilSubmitStarts(page, okayButton);
    await expect(confirmModal).not.toBeVisible();

    // ...the submission is submitted, and the page reflects it: the
    // route reloads and the submit option disappears.
    const row = await getSubmissionRow(submissionId);
    expect(row?.submitted_at).not.toBe(null);
    await expect(
      page.getByRole("button", { name: "Submit assignment" }),
    ).toHaveCount(0);
  });

  // Issue #46 acceptance item 3: after a failure, the user can cancel
  // out of the modal. The cancel must not submit anything, and the
  // page must stay usable for another attempt.
  test("the student can cancel out of the modal after a failed submit", async ({
    page,
  }) => {
    const { courseId, assignmentId } = await createCourseWithAssignment(
      page,
    );
    const submissionId = await seedStudentInProgressSubmission(
      courseId,
      assignmentId,
    );
    // Every submit attempt fails: the test cancels out of the failed
    // state, not around it.
    await failSubmitServerFn(page, Number.POSITIVE_INFINITY);
    await openAssignmentOverview(page, courseId, assignmentId);

    const confirmModal = await openSubmitConfirmModal(page);
    const okayButton = confirmModal.getByRole("button", { name: "Okay" });
    await clickOkayUntilSubmitStarts(page, okayButton);
    await expect(
      confirmModal.getByText(SUBMIT_ERROR_MESSAGE),
    ).toBeVisible();

    // Cancel closes the modal without submitting.
    await confirmModal.getByRole("button", { name: "Cancel" }).click();
    await expect(confirmModal).not.toBeVisible();

    // The submission stays in progress, and the page stays usable:
    // the submit option remains for another try.
    const row = await getSubmissionRow(submissionId);
    expect(row?.submitted_at).toBe(null);
    await expect(
      page.getByRole("button", { name: "Submit assignment" }),
    ).toBeVisible();
  });
});
