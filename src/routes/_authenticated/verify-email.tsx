import { authClient } from "@/lib/auth-client";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

// PR #108 review: this page owns the re-send entry point (issue #59). The
// dashboard no longer carries the button. Features that require a
// verified email (example: the /courses routes) reject unverified users
// with EMAIL_UNVERIFIED_MESSAGE, and that message links here.

// Keep the button disabled for a short cooldown after a successful send.
// One click consumes one slot of the server's per-address limit
// (10 requests per 15 minutes, src/lib/email/rate-limit.ts). Rapid
// repeated clicks would burn the bucket, and the next click would
// answer 429 with a generic error.
const RESEND_COOLDOWN_MS = 60_000;

export const Route = createFileRoute("/_authenticated/verify-email")({
  component: RouteComponent,
});

function RouteComponent() {
  const { user } = Route.useRouteContext();
  // "idle" before the first click, "sending" while the request runs,
  // then "sent" or "error" from the result.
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

  if (user.emailVerified) {
    return (
      <div>
        <h2>Verify your email</h2>
        <div role="status" className="alert alert-success my-4">
          Your email address is already verified. You do not need a new
          verification email.
        </div>
      </div>
    );
  }

  return (
    <div>
      <h2>Verify your email</h2>
      <p className="my-4">
        Please check your inbox for the verification link we sent to{" "}
        {user.email}.
      </p>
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
          Verification email sent. Check your inbox. Please wait one minute
          before you request a new email.
        </div>
      )}
      {resendState === "error" && (
        <div role="alert" className="alert alert-error mt-2">
          Could not send the verification email. Please try again.
        </div>
      )}
    </div>
  );
}
