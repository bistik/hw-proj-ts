import { useEffect, useRef, useState } from "react";
import FormErrorAlert from "@/components/form-error-alert";

/**
 * Generic confirmation modal with [Okay] and [Cancel] buttons.
 *
 * onConfirm may be async: while it is pending, the Okay button shows a
 * spinner and both actions are disabled — the modal also stays open over
 * the page, which double-clicks-proofs the confirmed action until it
 * resolves (e.g. while the page reloads behind it).
 *
 * If onConfirm rejects, the modal stays open and shows the error
 * message (issue #46): the spinner stops, both actions accept clicks
 * again, and the user can retry the action or cancel out of the modal.
 *
 * Usage:
 *   const [open, setOpen] = useState(false);
 *
 *   <ConfirmModal
 *     open={open}
 *     message="This action cannot be undone. Delete it?"
 *     onConfirm={handleDelete}
 *     onClose={() => setOpen(false)}
 *   />
 */
export default function ConfirmModal({
  open,
  message,
  onConfirm,
  onClose,
}: {
  open: boolean;
  message: string;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      // Start every opening clean: Esc can close the dialog while a
      // confirm is in flight, and the rejection lands after the close
      // event. Clear the error here, or the reopened modal shows that
      // stale message (PR #107 review).
      setError(null);
      dialog.showModal();
    } else {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      onClose={() => {
        // The dialog closed (Okay succeeded or Cancel clicked): drop a
        // stale error so a reopened modal starts clean.
        setError(null);
        onClose();
      }}
    >
      <div className="modal-box">
        <p className="py-4">{message}</p>
        {error && <FormErrorAlert errorMsg={error} />}
        <div className="modal-action">
          <form method="dialog">
            <button className="btn btn-ghost" disabled={confirming}>
              Cancel
            </button>
          </form>
          <button
            className="btn btn-primary"
            disabled={confirming}
            onClick={async () => {
              setConfirming(true);
              setError(null);
              try {
                await onConfirm();
              } catch (cause) {
                // Keep the modal open: the user reads the error, then
                // retries or cancels (issue #46).
                setError(
                  cause instanceof Error ? cause.message : String(cause),
                );
                return;
              } finally {
                setConfirming(false);
              }
              dialogRef.current?.close();
            }}
          >
            {confirming ? (
              <>
                <span className="loading loading-spinner"></span>
                Okay
              </>
            ) : (
              "Okay"
            )}
          </button>
        </div>
      </div>
    </dialog>
  );
}
