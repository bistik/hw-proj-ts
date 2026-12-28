import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

// Issue #121, test-driven development red phase: these tests fail until
// a shared math content component exists. The contract:
// - src/components/math-content.tsx exports MathContent with a content
//   prop.
// - Display math ($$...$$) renders as formatted display math.
// - Inline math ($...$ and \(...\)) renders as formatted inline math.
// - Plain text stays unchanged and gets no math markup.
// - Invalid or incomplete math syntax does not throw.
// - Untrusted HTML and unsafe links never reach the output as active
//   markup.

type MathContentProps = {
  content: string;
};

type MathContentComponent = (props: MathContentProps) => ReactElement;

async function loadMathContent(): Promise<MathContentComponent> {
  const module = await import("@/components/math-content");
  const component = (module as Record<string, unknown>).MathContent;
  if (typeof component !== "function") {
    throw new Error(
      "MathContent is not exported from src/components/math-content.tsx",
    );
  }
  return component as MathContentComponent;
}

async function renderMathContent(content: string): Promise<string> {
  const MathContent = await loadMathContent();
  return renderToStaticMarkup(createElement(MathContent, { content }));
}

const DISPLAY_EXAMPLE = String.raw`$$T = \frac{12}{0.30} = 40\text{ L}$$`;

function hasRenderedMath(html: string): boolean {
  return /class="[^"]*\bkatex\b/.test(html) || /<math[\s>]/.test(html);
}

function hasDisplayMath(html: string): boolean {
  return (
    /class="[^"]*\bkatex-display\b/.test(html) ||
    /<math[^>]*display="block"/.test(html)
  );
}

describe("MathContent (issue #121)", () => {
  it("renders display math as formatted display math", async () => {
    const html = await renderMathContent(DISPLAY_EXAMPLE);

    expect(hasRenderedMath(html)).toBe(true);
    expect(hasDisplayMath(html)).toBe(true);
    expect(html).not.toContain("$$");
  });

  it("renders inline dollar math as formatted inline math", async () => {
    const html = await renderMathContent(
      String.raw`The volume is $40\text{ L}$.`,
    );

    expect(hasRenderedMath(html)).toBe(true);
    expect(hasDisplayMath(html)).toBe(false);
    expect(html).toContain("The volume is");
    expect(html).not.toContain("$40");
  });

  it("renders inline backslash-parenthesis math", async () => {
    const html = await renderMathContent(
      String.raw`Use \(x^2 + y^2 = z^2\) here.`,
    );

    expect(hasRenderedMath(html)).toBe(true);
    expect(hasDisplayMath(html)).toBe(false);
    expect(html).toContain("Use");
    expect(html).toContain("here.");
    expect(html).not.toContain("\\(");
    expect(html).not.toContain("\\)");
  });

  it("keeps plain text unchanged and adds no math markup", async () => {
    const html = await renderMathContent("What is 2 + 2?");

    expect(html).toContain("What is 2 + 2?");
    expect(hasRenderedMath(html)).toBe(false);
  });

  it("does not throw on invalid or incomplete math syntax", async () => {
    const html = await renderMathContent(
      String.raw`Broken $$T = \frac{12}{ and unmatched $x`,
    );

    expect(html).toContain("Broken");
  });

  it("does not let untrusted HTML or unsafe links reach the output", async () => {
    const html = await renderMathContent(
      '<img src="x" onerror="alert(1)"><script>alert(2)</script>' +
        "[link](javascript:alert(3))",
    );

    expect(html).not.toMatch(/<script\b/i);
    expect(html).not.toMatch(/\son\w+\s*=/i);
    expect(html).not.toContain("javascript:");
  });
});
