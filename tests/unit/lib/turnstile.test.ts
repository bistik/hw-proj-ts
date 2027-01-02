import { describe, expect, it } from "vitest";
import {
  getTurnstileAllowedHostnames,
  parseTurnstileHostnames,
} from "@/lib/turnstile";

describe("Turnstile hostname configuration", () => {
  it("parses a comma-separated hostname list", () => {
    expect(
      parseTurnstileHostnames(" localhost, example.com ,, ldh.bianes.dev "),
    ).toEqual(["localhost", "example.com", "ldh.bianes.dev"]);
  });

  it("treats empty or missing configuration as no hostnames", () => {
    expect(parseTurnstileHostnames(undefined)).toEqual([]);
    expect(parseTurnstileHostnames("  ,  ")).toEqual([]);
  });

  it("prefers TURNSTILE_HOSTNAMES over BETTER_AUTH_URL", () => {
    expect(
      getTurnstileAllowedHostnames({
        TURNSTILE_HOSTNAMES: "app.example.com",
        BETTER_AUTH_URL: "http://localhost:3000",
      }),
    ).toEqual(["app.example.com"]);
  });

  it("derives the hostname from BETTER_AUTH_URL when no list is set", () => {
    expect(
      getTurnstileAllowedHostnames({
        BETTER_AUTH_URL: "http://localhost:3100",
      }),
    ).toEqual(["localhost"]);
  });

  it("returns no hostnames when both variables are missing or invalid", () => {
    expect(getTurnstileAllowedHostnames({})).toEqual([]);
    expect(
      getTurnstileAllowedHostnames({ BETTER_AUTH_URL: "not a url" }),
    ).toEqual([]);
  });
});
