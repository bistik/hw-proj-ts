import { expect, test, type Page } from "@playwright/test";
import { ensureSignedUp, loginViaUi } from "./helpers/auth";
import { createCourseViaUi } from "./helpers/course";
import { getUserIdByEmail, seedAssignments, seedSubmission } from "./helpers/db";
import { OTHER_USER, TEST_USER } from "./test-user";

// Issue #110, test-driven development red phase: these specs fail until
// the submissions tab offers a per-user filter. The contract:
// - Each submission card shows the assignee's name as a link.
// - The link targets the same submissions tab with a user search param:
//   /courses/<id>?tab=submissions&user=<assignee user id>.
// - With the param set, the tab lists only that user's submissions.
// - With the param set, the tab shows a "Clear filter" link, and the
//   link drops the user param (review of PR #111).
// - With the param set to a user without submissions, the tab shows the
//   filtered empty state: "No submissions for this student".

/**
 * Logs TEST_USER in, authors a fresh course, and seeds one submission
 * per user: TEST_USER on the first assignment, OTHER_USER on the
 * second. The two assignment titles stay distinct so a spec can tell
 * the two cards apart by their title links.
 */
async function seedTwoUserSubmissions(
  page: Page,
): Promise<{
  coursePath: string;
  firstAssignmentTitle: string;
  secondAssignmentTitle: string;
}> {
  await ensureSignedUp(OTHER_USER);
  await loginViaUi(page);

  const title = `User filter course ${Date.now()}`;
  const coursePath = await createCourseViaUi(page, {
    title,
    description: "Course with one submission per seeded user.",
  });
  const courseId = Number(coursePath.split("/")[2]);

  const firstAssignmentTitle = "User filter first assignment";
  const secondAssignmentTitle = "User filter second assignment";
  const [firstAssignmentId, secondAssignmentId] = await seedAssignments(
    courseId,
    [firstAssignmentTitle, secondAssignmentTitle],
  );
  await seedSubmission(firstAssignmentId, TEST_USER.email, Date.now());
  await seedSubmission(secondAssignmentId, OTHER_USER.email, Date.now());

  return { coursePath, firstAssignmentTitle, secondAssignmentTitle };
}

test.describe("submissions tab user filter (issue #110)", () => {
  test("the assignee name on each submission card links to the user filter", async ({
    page,
  }) => {
    const { coursePath, firstAssignmentTitle } =
      await seedTwoUserSubmissions(page);
    const testUserId = await getUserIdByEmail(TEST_USER.email);
    const otherUserId = await getUserIdByEmail(OTHER_USER.email);

    await page.goto(`${coursePath}?tab=submissions`);
    await expect(page).toHaveURL(/tab=submissions/);

    // Each card's assignee name is a link to the submissions tab
    // filtered to that user. The href is the contract: it carries the
    // user's id in the user search param.
    const testUserNameLink = page.locator(
      `a[href="${coursePath}?tab=submissions&user=${testUserId}"]`,
    );
    await expect(testUserNameLink).toBeVisible();
    await expect(testUserNameLink).toContainText(TEST_USER.name);

    const otherUserNameLink = page.locator(
      `a[href="${coursePath}?tab=submissions&user=${otherUserId}"]`,
    );
    await expect(otherUserNameLink).toBeVisible();
    await expect(otherUserNameLink).toContainText(OTHER_USER.name);

    // The card titles keep linking to their submission review pages.
    await expect(
      page.getByRole("link", { name: firstAssignmentTitle }),
    ).toBeVisible();
  });

  test("clicking the assignee name lists only that user's submissions", async ({
    page,
  }) => {
    const { coursePath, firstAssignmentTitle, secondAssignmentTitle } =
      await seedTwoUserSubmissions(page);
    const otherUserId = await getUserIdByEmail(OTHER_USER.email);

    await page.goto(`${coursePath}?tab=submissions`);
    // Let the route's loaders (and React hydration) settle before
    // clicking the name link: a click issued while the initial loaders
    // are still pending can be dropped by the router.
    await page.waitForLoadState("networkidle");

    const otherUserNameLink = page.locator(
      `a[href="${coursePath}?tab=submissions&user=${otherUserId}"]`,
    );
    await expect(otherUserNameLink).toBeVisible();
    await otherUserNameLink.click();

    // The URL now carries the user filter.
    await expect(page).toHaveURL(
      `${coursePath}?tab=submissions&user=${otherUserId}`,
    );

    // Only OTHER_USER's submission stays listed; TEST_USER's card is
    // filtered out. Each card is identified by its title link.
    await expect(
      page.getByRole("link", { name: secondAssignmentTitle }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: firstAssignmentTitle }),
    ).toHaveCount(0);

    // The filtered state offers a way back to the full list (review of
    // PR #111): the clear-filter link drops the user param and every
    // submission is listed again.
    await page.getByRole("link", { name: "Clear filter" }).click();
    await expect(page).toHaveURL(`${coursePath}?tab=submissions`);
    await expect(
      page.getByRole("link", { name: firstAssignmentTitle }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: secondAssignmentTitle }),
    ).toBeVisible();
  });

  test("a user filter with no matching submissions shows the empty state", async ({
    page,
  }) => {
    const { coursePath, firstAssignmentTitle, secondAssignmentTitle } =
      await seedTwoUserSubmissions(page);
    // A syntactically valid user id that owns no submission in this
    // course (no such user row exists).
    const unknownUserId = "00000000-0000-4000-8000-000000000000";
    const filterPath = `${coursePath}?tab=submissions&user=${unknownUserId}`;

    await page.goto(filterPath);
    await expect(page).toHaveURL(
      new RegExp(`tab=submissions&user=${unknownUserId}`),
    );

    // No submission matches the filter, so the tab names the filter
    // (review of PR #111), not the course's real submissions.
    await expect(
      page.getByText("No submissions for this student"),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: firstAssignmentTitle }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: secondAssignmentTitle }),
    ).toHaveCount(0);

    // The clear-filter link works from the filtered empty state too:
    // it drops the user param and lists every submission again.
    await page.getByRole("link", { name: "Clear filter" }).click();
    await expect(page).toHaveURL(`${coursePath}?tab=submissions`);
    await expect(
      page.getByRole("link", { name: firstAssignmentTitle }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: secondAssignmentTitle }),
    ).toBeVisible();
  });

  test("an empty user param means no filter", async ({ page }) => {
    const { coursePath, firstAssignmentTitle, secondAssignmentTitle } =
      await seedTwoUserSubmissions(page);

    // A hand-written URL with an empty user value must show the full
    // list, not a filter to the empty id (review of PR #111).
    await page.goto(`${coursePath}?tab=submissions&user=`);
    await expect(page).toHaveURL(/tab=submissions/);
    await expect(
      page.getByRole("link", { name: firstAssignmentTitle }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: secondAssignmentTitle }),
    ).toBeVisible();
    // No filter bar: no filter is active.
    await expect(
      page.getByRole("link", { name: "Clear filter" }),
    ).toHaveCount(0);
  });
});
