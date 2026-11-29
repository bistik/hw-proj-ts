import { authClient } from "@/lib/auth-client";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

// PR #108 review: this page owns the re-send entry point (issue #59). The
// dashboard no longer carries the button. Features that require a
// verified email (example: the /courses routes) reject unverified users
// with EMAIL_UNVERIFIED_MESSAGE, and that message links here.

// Keep the button disabled for a short cooldown after a successful send.
// One click consumes one slot of the shared per-IP limit (default 100
// requests per 15 minutes, src/lib/email/rate-limit.ts). The per-address
// limit does not apply to this endpoint: JSON_BODY_ADDRESS_PATHS in
// src/routes/api/auth/$.ts lists only /api/auth/request-password-reset.
// The per-IP bucket is shared with sign-up and password-reset, so rapid
// clicks block those endpoints for every user behind the same IP. A click
// after the bucket is full answers 429 with a generic error.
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
  // better-auth checks the session-user match (EMAIL_MISMATCH) and the
  // verified state (EMAIL_ALREADY_VERIFIED) only when the request carries
  // a session cookie. Without a session, it looks up the address by email
  // and sends the email when an unverified user exists. This page always
  // passes the session user's address, so the UI flow stays correct.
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
