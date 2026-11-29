import {
  isEmailUnverified,
  isUnauthorized,
} from "@/lib/errors";
import { Link } from "@tanstack/react-router";

export function ErrorBoundaryCard({ error }: { error: unknown }) {
  if (isUnauthorized(error)) {
    return (
      <div className="p-4 alert alert-warning">
        <h3>Please login</h3>
        <a href="/login" className="btn">
          Sign in again
        </a>
      </div>
    );
  }
  if (isEmailUnverified(error)) {
    return (
      <div className="p-4 alert alert-info">
        <h3>Verify your email</h3>
        <p>
          Your account email hasn&apos;t been verified yet. Please check your
          inbox for the verification link.
        </p>
        {/* PR #108 review: the re-send entry point lives on its own page
            (issue #59), so this message links there. Solid, not
            btn-outline: the dracula theme gives btn-outline near-white
            text, which is hard to read on the light alert-info
            background. */}
        <Link to="/verify-email" className="btn btn-sm mt-2">
          Re-send verification email
        </Link>
      </div>
    );
  }
  const errorMessage =
    error instanceof Error ? error.message : "An unknown error occurred.";
  return (
    <div className="p-4 alert alert-danger">
      <h3>Oops! Something went wrong</h3>
      <p>{errorMessage}</p>
      <button onClick={() => window.location.reload()} className="btn">
        Try Again
      </button>
    </div>
  );
}
