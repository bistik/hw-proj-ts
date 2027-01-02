import { Link, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import ConfirmModal from "@/components/confirm-modal";
import FormErrorAlert from "@/components/form-error-alert";
import { deleteAssignment } from "@/server/assignments/mutate-assignment";
import { deleteLesson } from "@/server/lessons/mutate-lesson";

/** Identifies one outline row: the coordinates the move server fn takes. */
export type CourseItemRef = {
  itemType: "lesson" | "assignment";
  itemId: number;
};

type AuthorCourseItemCardProps = {
  itemType: "lesson" | "assignment";
  /** Id of the lesson/assignment row the outline row points at. */
  itemId: number;
  title: string;
  /** Number of questions in the assignment; assignment cards only. */
  questionCount?: number;
  courseId: string;
  /** No item sits above the first card, so it shows no "Move up". */
  isFirst: boolean;
  /** No item sits below the last card, so it shows no "Move down". */
  isLast: boolean;
  /** The outline move in flight, or null while no move runs. Every move
   * button disables while any move runs (issue #43), and the clicked
   * button on the moving card shows the loading spinner. One object holds
   * the item and the direction together, because they always change at
   * the same time. */
  moving: { item: CourseItemRef; direction: "up" | "down" } | null;
  /** Click handler for the [Move up] button (issue #44). */
  onMoveUp: () => void;
  /** Click handler for the [Move down] button (issue #43). */
  onMoveDown: () => void;
};

/** daisyUI badge class per item type, so the two types are told apart at a glance. */
function itemTypeBadgeClass(itemType: "lesson" | "assignment") {
  // badge-outline keeps both types subtle (border + text color only, no
  // filled background); the color class still tells the types apart.
  return itemType === "lesson"
    ? "badge-outline badge-accent"
    : "badge-outline badge-primary";
}

/**
 * One course item on the author's Course Details tab (issue #33): a daisyUI
 * card in the SubmissionCard / AnswerCard style, with the item's title in
 * the .card-title and move up / move down buttons.
 *
 * The [Move down] button is wired to the moveCourseItemDown server fn
 * (issue #43) and the [Move up] button to the moveCourseItemUp server fn
 * (issue #44): clicking either swaps the item's course_items position with
 * the neighboring item, then reloads the route data so the outline
 * re-renders in the new order. The route owns the in-flight state and
 * hands it down as moving, so while any move runs, every move button
 * disables and the clicked button shows a loading spinner — a second
 * reorder cannot start before the first one lands.
 *
 * Lesson cards carry a "Delete lesson" action (issue #40) and assignment
 * cards a "Delete assignment" action (issue #41): each opens the
 * ConfirmModal and, on Okay, deletes the item row and its course_items
 * outline row through the matching server fn, then reloads the route
 * data. The assignment delete refuses to run while a student of the
 * course has not submitted: the server fn answers with an error, the
 * modal closes, and the card shows the message through FormErrorAlert.
 */
export default function AuthorCourseItemCard({
  itemType,
  itemId,
  title,
  questionCount,
  courseId,
  isFirst,
  isLast,
  moving,
  onMoveUp,
  onMoveDown,
}: AuthorCourseItemCardProps) {
  const router = useRouter();
  const [deleteOpen, setDeleteOpen] = useState(false);
  // The error message from the last delete attempt, or null when it
  // worked. The card shows it through FormErrorAlert, like the route's
  // move error (issue #43).
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const showMoveUp = !isFirst;
  const showMoveDown = !isLast;
  // Every move button disables while any outline move is in flight, so a
  // second reorder cannot start before the first one lands (issue #43).
  const moveDisabled = moving !== null;
  // The moving card is the one whose coordinates match the move in flight.
  const isMovingCard =
    moving !== null &&
    moving.item.itemType === itemType &&
    moving.item.itemId === itemId;
  // Only the clicked button shows the spinner; the other move buttons on
  // the same card disable without one.
  const moveUpPending = isMovingCard && moving.direction === "up";
  const moveDownPending = isMovingCard && moving.direction === "down";
  // The delete action label and confirm text depend on the item type,
  // so each modal names what the delete removes.
  const itemTypeName = itemType === "lesson" ? "lesson" : "assignment";

  // Deletes the item row and its outline row through the matching
  // server fn, then reloads the route so the outline drops the card.
  // The catch keeps the ConfirmModal's flow intact: the fn's message
  // (e.g. "Cannot delete an assignment with unsubmitted work.") shows
  // on the card instead of an unhandled rejection behind the modal.
  const handleDelete = async () => {
    try {
      if (itemType === "lesson") {
        await deleteLesson({ data: { lessonId: itemId } });
      } else {
        await deleteAssignment({ data: { assignmentId: itemId } });
      }
    } catch (err) {
      console.error(`Error in deleting ${itemType} ${itemId}`, err);
      setDeleteError(
        err instanceof Error
          ? err.message
          : `Could not delete the ${itemTypeName}. Please try again.`,
      );
      return;
    }
    setDeleteError(null);
    await router.invalidate();
  };
  return (
    <div className="card w-full bg-base-100 border-2 border-base-300 shadow-md">
      {/* Header strip: item title link, with the type badge on the right
          (like the status badge on the student course page cards). */}
      <div className="flex items-center justify-between bg-base-300 px-4 py-2.5 rounded-t-[14px] border-b-2 border-base-300">
        <h2 className="card-title">
          {itemType === "lesson" ? (
            <Link
              to="/courses/$courseId/lessons/$lessonId/edit"
              params={{ courseId, lessonId: String(itemId) }}
              className="link hover:font-bold hover:text-primary"
            >
              {title}
            </Link>
          ) : (
            <Link
              to="/assignments/$assignmentId"
              params={{ assignmentId: String(itemId) }}
              className="link hover:font-bold hover:text-primary"
            >
              {title}
            </Link>
          )}
        </h2>
        <span className={`badge capitalize ${itemTypeBadgeClass(itemType)}`}>
          {itemType}
        </span>
      </div>

      {/* Main window content area: the question count (assignment cards
          only) on the left, and the move controls and delete action on
          the right. [Move down] calls the moveCourseItemDown server fn
          through the route's onMoveDown handler (issue #43); [Move up]
          calls the moveCourseItemUp server fn through the route's
          onMoveUp handler (issue #44). Both item types carry a delete
          action (issues #40 and #41), so the body always renders. */}
      <div className="card-body">
        {deleteError !== null && <FormErrorAlert errorMsg={deleteError} />}
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm">
            {itemType === "assignment" && questionCount !== undefined
              ? `${questionCount} ${questionCount === 1 ? "question" : "questions"}`
              : null}
          </span>
          <div className="card-actions">
            {showMoveUp && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={moveDisabled}
                onClick={onMoveUp}
              >
                {moveUpPending ? (
                  // daisyUI spinner while the move server fn runs, like the
                  // ConfirmModal's Okay button (issue #43).
                  <span className="loading loading-spinner"></span>
                ) : (
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    className="inline-block h-4 w-4 stroke-current"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2.25"
                      d="M4.5 10.5 12 3m0 0 7.5 7.5M12 3v18"
                    />
                  </svg>
                )}
                Move up
              </button>
            )}
            {showMoveDown && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={moveDisabled}
                onClick={onMoveDown}
              >
                {moveDownPending ? (
                  // daisyUI spinner while the move server fn runs, like the
                  // ConfirmModal's Okay button (issue #43).
                  <span className="loading loading-spinner"></span>
                ) : (
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    className="inline-block h-4 w-4 stroke-current"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2.25"
                      d="M19.5 13.5 12 21m0 0-7.5-7.5M12 21V3"
                    />
                  </svg>
                )}
                Move down
              </button>
            )}
            <button
              type="button"
              className="btn btn-error btn-sm"
              onClick={() => {
                // A new delete attempt clears the error from the
                // previous one, so the alert always shows the outcome
                // of the latest attempt.
                setDeleteError(null);
                setDeleteOpen(true);
              }}
            >
              {itemType === "lesson" ? "Delete lesson" : "Delete assignment"}
            </button>
          </div>
        </div>
      </div>

      {/* The ConfirmModal exists in the DOM only while it is open: the
          outline holds one card per item, and a permanently mounted
          dialog per card would give the page several .modal-box
          elements, so a spec that locates the open modal by class
          would match all of them at once. */}
      {deleteOpen && (
        <ConfirmModal
          open={deleteOpen}
          message={`Delete ${itemTypeName} "${title}"? This cannot be undone.`}
          onConfirm={handleDelete}
          onClose={() => setDeleteOpen(false)}
        />
      )}
    </div>
  );
}
