import FormErrorAlert from "@/components/form-error-alert";
import { authClient } from "@/lib/auth-client";
import {
  acceptInvitation,
  declineInvitation,
} from "@/server/enrollments/update-enrollment";
import { getInvitations } from "@/server/enrollments/get-enrollment";
import {
  createFileRoute,
  Link,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";

// The sign-up form navigates here with ?signUp=true (issue #60): the
// dashboard then confirms the registration and asks the user to verify
// the email address. TanStack Router serializes the boolean as the plain
// "true" string, and the default parser reads it back as a boolean.
const dashboardSearchSchema = z.object({
  signUp: z.boolean().optional(),
});

// PR #108 review: keep the button disabled for a short cooldown after a
// successful send. One click consumes one slot of the server's
// per-address limit (10 requests per 15 minutes,
// src/lib/email/rate-limit.ts). Rapid repeated clicks would burn the
// bucket, and the next click would answer 429 with a generic error.
const RESEND_COOLDOWN_MS = 60_000;

export const Route = createFileRoute("/_authenticated/dashboard")({
  validateSearch: (search: Record<string, unknown>) =>
    dashboardSearchSchema.catch({}).parse(search),
  loader: async () => {
    const invitations = await getInvitations();
    return { invitations };
  },
  component: RouteComponent,
});

function RouteComponent() {
  const { user } = Route.useRouteContext();
  const { invitations } = Route.useLoaderData();
  const { signUp } = Route.useSearch();
  const router = useRouter();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  // Issue #59: the re-send verification email entry point. "idle" before
  // the first click, "sending" while the request runs, then "sent" or
  // "error" from the result.
  const [resendState, setResendState] = useState<
    "idle" | "sending" | "sent" | "error"
  >("idle");
  // True while the post-send cooldown runs (see RESEND_COOLDOWN_MS).
  const [resendCooldown, setResendCooldown] = useState(false);
  // Cleared on unmount, so a navigation cannot leave the cooldown's
  // setTimeout pending against a gone component.
  const cooldownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
    },
    [],
  );

  // POST /api/auth/send-verification-email through better-auth's client.
  // The server sends the email only when the address matches the session
  // user and the address is not verified yet.
  const handleResendVerification = async () => {
    setResendState("sending");
    try {
      const { error: resendError } = await authClient.sendVerificationEmail({
        email: user.email,
        callbackURL: "/dashboard",
      });
      if (resendError) throw resendError;
      setResendState("sent");
      setResendCooldown(true);
      cooldownTimer.current = setTimeout(
        () => setResendCooldown(false),
        RESEND_COOLDOWN_MS,
      );
    } catch (err) {
      console.error("Failed to re-send verification email", err);
      setResendState("error");
    }
  };

  const handleAccept = async (courseId: number) => {
    setError(null);
    try {
      await acceptInvitation({ data: { courseId } });
    } catch (err) {
      console.error(`Failed to accept invitation for course ${courseId}`, err);
      setError("Could not accept invitation. Please try again.");
      return;
    }
    // Only redirect after the accept succeeded.
    await navigate({
      to: "/student/courses/$courseId",
      params: { courseId: String(courseId) },
    });
  };

  const handleDecline = async (courseId: number) => {
    setError(null);
    try {
      await declineInvitation({ data: { courseId } });
    } catch (err) {
      console.error(`Failed to decline invitation for course ${courseId}`, err);
      setError("Could not decline invitation. Please try again.");
      return;
    }
    await router.invalidate();
  };

  return (
    <div>
      <h2>Welcome back! {user.name}</h2>
      <p>dashboard"!</p>

      {/* Issue #60: shown only on the visit right after the sign-up
          form redirects here. States both facts: the registration
          succeeded, and the email address still needs verification. */}
      {signUp && (
        <div role="status" className="alert alert-success my-4">
          You registered successfully. Check your inbox and verify your email
          address.
        </div>
      )}

      {/* Issue #59: every unverified user gets the re-send entry point,
          also when the visit does not carry ?signUp=true (issue #60): a
          user whose verification link expired logs in through the normal
          form and lands here. */}
      {!user.emailVerified && (
        <div className="my-4">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={resendState === "sending" || resendCooldown}
            onClick={() => void handleResendVerification()}
          >
            Re-send verification email
          </button>
          {resendState === "sent" && (
            <div role="status" className="alert alert-success mt-2">
              Verification email sent. Check your inbox. Please wait one
              minute before you request a new email.
            </div>
          )}
          {resendState === "error" && (
            <div role="alert" className="alert alert-error mt-2">
              Could not send the verification email. Please try again.
            </div>
          )}
        </div>
      )}

      {error && <FormErrorAlert errorMsg={error} />}

      {invitations.length > 0 && (
        <section className="mb-6">
          <h3 className="mb-2 text-lg font-semibold">Pending invitations</h3>
          <ul className="flex flex-col space-y-2">
            {invitations.map((invitation) => (
              <li key={invitation.id} className="flex items-center gap-3">
                <span>You are invited to enroll in {invitation.course.title}</span>
                <button
                  type="button"
                  className="btn btn-sm btn-success"
                  onClick={() => void handleAccept(invitation.courseId)}
                >
                  accept
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline btn-error"
                  onClick={() => void handleDecline(invitation.courseId)}
                >
                  decline
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ul>
        <li className="space-x-2">
          <Link to="/student/courses" className="link">
            Enrolled courses
          </Link>
          <Link to="/courses" className="link">
            Courses
          </Link>
          <Link to="/courses/new" className="link">
            New course
          </Link>
          <Link to="/assignments/new" className="link">
            New assignment
          </Link>
        </li>
      </ul>
    </div>
  );
}
