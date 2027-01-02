import { authClient } from "@/lib/auth-client";
import { TURNSTILE_CAPTCHA_HEADER } from "@/lib/turnstile-constants";
import FormErrorAlert from "@/components/form-error-alert";
import {
  TurnstileWidget,
  type TurnstileWidgetHandle,
} from "@/components/turnstile-widget";
import { getTurnstileConfig } from "@/server/turnstile/get-turnstile-config";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { z } from "zod";

export const Route = createFileRoute("/_auth/sign-up")({
  loader: async () => await getTurnstileConfig(),
  component: RouteComponent,
});

interface FormCredentials {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
}

const defaultCredentials: FormCredentials = {
  name: "",
  email: "",
  password: "",
  confirmPassword: "",
};

const formSchema = z
  .object({
    name: z.string().min(1, { message: "Name is required" }),
    email: z.email(),
    password: z
      .string()
      .min(8, { message: "Password must be atleast 8 characters" }),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

function RouteComponent() {
  const navigate = useNavigate();
  const turnstileConfig = Route.useLoaderData();
  const turnstileRef = useRef<TurnstileWidgetHandle>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const createUser = async ({ value }: { value: FormCredentials }) => {
    if (turnstileConfig.enabled && !turnstileToken) {
      setSubmitError("Please complete the verification before signing up.");
      return;
    }
    setSubmitError(null);

    try {
      await authClient.signUp.email(
        {
          email: value.email,
          name: value.name,
          password: value.password,
        },
        {
          ...(turnstileConfig.enabled
            ? {
                headers: {
                  [TURNSTILE_CAPTCHA_HEADER]: turnstileToken ?? "",
                },
              }
            : {}),
          onSuccess: async (ctx) => {
            // The flag tells the dashboard that this visit comes from a
            // successful sign-up, so it greets the user and asks them to
            // verify the email address (issue #60).
            await navigate({
              to: "/dashboard",
              search: { signUp: true },
              replace: true,
            });
          },
          onError: (ctx) => {
            alert(ctx.error.message);
          },
        },
      );
    } finally {
      // Turnstile tokens are single-use: after any attempt the widget must
      // issue a new token before the user can submit again.
      if (turnstileConfig.enabled) {
        setTurnstileToken(null);
        turnstileRef.current?.reset();
      }
    }
  };
  const form = useForm({
    defaultValues: defaultCredentials,
    onSubmit: createUser,
    validators: {
      // Whole-schema validation only on submit (issue #64): a
      // form-level onBlur validator would run the whole schema on
      // every field blur and attach errors to fields the user has
      // not reached yet. Each form.Field below carries its own
      // field-scoped onBlur validator instead.
      onSubmit: formSchema,
    },
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        form.handleSubmit();
      }}
    >
      <h2 className="text-2xl my-4">Sign up</h2>
      {submitError && <FormErrorAlert errorMsg={submitError} />}
      <form.Field
        name="name"
        validators={{ onBlur: formSchema.shape.name }}
      >
        {(field) => {
          const { errors, isTouched } = field.state.meta;
          return (
            <fieldset className="fieldset">
              <legend className="fieldset-legend">Name</legend>
              <input
                value={field.state.value}
                onBlur={(e) => field.handleBlur()}
                onChange={(e) => field.handleChange(e.target.value)}
                type="text"
                className="input"
                placeholder="Name"
              />
              {errors.length > 0 && isTouched && (
                <p className="label text-error">{errors[0]?.message}</p>
              )}
            </fieldset>
          );
        }}
      </form.Field>
      <form.Field
        name="email"
        validators={{ onBlur: formSchema.shape.email }}
      >
        {(field) => {
          const { errors, isTouched } = field.state.meta;
          return (
            <fieldset className="fieldset">
              <legend className="fieldset-legend">Email</legend>
              <input
                value={field.state.value}
                onBlur={(e) => field.handleBlur()}
                onChange={(e) => field.handleChange(e.target.value)}
                type="email"
                className="input"
                placeholder="Email"
              />
              {errors.length > 0 && isTouched && (
                <p className="label text-error">{errors[0]?.message}</p>
              )}
            </fieldset>
          );
        }}
      </form.Field>
      <form.Field
        name="password"
        validators={{ onBlur: formSchema.shape.password }}
      >
        {(field) => {
          const { errors, isTouched } = field.state.meta;
          return (
            <fieldset className="fieldset">
              {/* Direct text in every legend (no span wrapper): the
                  e2e locators address each input through
                  legend:text-is(...), and Playwright matches the
                  smallest element holding the text. */}
              <legend className="fieldset-legend">Password</legend>
              <input
                value={field.state.value}
                onBlur={(e) => field.handleBlur()}
                onChange={(e) => field.handleChange(e.target.value)}
                type="password"
                className="input"
                placeholder="Password"
              />
              {errors.length > 0 && isTouched && (
                <p className="label text-error">{errors[0]?.message}</p>
              )}
            </fieldset>
          );
        }}
      </form.Field>
      {/* No field-scoped onBlur validator here: the only rule on
          confirmPassword is the cross-field refine ("Passwords do not
          match"), which lives on the whole-schema onSubmit validator. A
          blur of this field must not run it (issue #64). */}
      <form.Field name="confirmPassword">
        {(field) => {
          const { errors, isTouched } = field.state.meta;
          return (
            <fieldset className="fieldset">
              <legend className="fieldset-legend">Confirm Password</legend>
              <input
                value={field.state.value}
                onBlur={(e) => field.handleBlur()}
                onChange={(e) => field.handleChange(e.target.value)}
                type="password"
                className="input"
                placeholder="Password"
              />
              {errors.length > 0 && isTouched && (
                <p className="label text-error">{errors[0]?.message}</p>
              )}
            </fieldset>
          );
        }}
      </form.Field>
      {turnstileConfig.enabled && turnstileConfig.siteKey && (
        <div className="my-2">
          <TurnstileWidget
            ref={turnstileRef}
            siteKey={turnstileConfig.siteKey}
            action={turnstileConfig.action}
            onToken={(token) => {
              setTurnstileToken(token);
              if (token) setSubmitError(null);
            }}
          />
        </div>
      )}
      {/* Issue #60: the button must not accept a second submission
          while better-auth creates the account. The label stays
          "Signup" (no "Signing up..." swap) so the accessible name is
          stable during the pending window; the daisyUI loading spinner
          marks the pending state instead. */}
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          <button
            className="btn bg-primary mt-2"
            type="submit"
            disabled={isSubmitting}
          >
            {isSubmitting && <span className="loading loading-spinner"></span>}
            Signup
          </button>
        )}
      </form.Subscribe>
    </form>
  );
}
