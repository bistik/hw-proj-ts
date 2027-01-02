// Shared Turnstile constants. This module has no server imports so the
// browser widget and the better-auth server plugin use the same values.
export const TURNSTILE_ACTION = "signup";
export const TURNSTILE_SIGNUP_ENDPOINT = "/sign-up/email";
export const TURNSTILE_CAPTCHA_HEADER = "x-captcha-response";
