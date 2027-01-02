// Shared Turnstile constants. This module stays free of server imports so
// both the browser widget and the better-auth server plugin use the same
// action and endpoint values.
export const TURNSTILE_ACTION = "signup";
export const TURNSTILE_SIGNUP_ENDPOINT = "/sign-up/email";
export const TURNSTILE_CAPTCHA_HEADER = "x-captcha-response";
