import { defaultSchema } from "hast-util-sanitize";
import "katex/dist/katex.min.css";
import rehypeKatex from "rehype-katex";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

// Same safe markdown schema as MarkdownView: dangerous elements,
// attributes, and link protocols never reach the DOM.
const sanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    a: [...(defaultSchema.attributes?.a ?? []), "target", "rel"],
  },
};

/**
 * remark-math only reads block math when the $$ fences sit on their own
 * lines. Question content often writes display math inline ($$...$$) or
 * uses LaTeX delimiters (\(...\) and \[...\]). Normalize those forms to
 * the fences remark-math understands. Invalid or incomplete syntax stays
 * as plain text.
 */
function normalizeMath(content: string): string {
  // Escape list markers so plain line-based content such as step lists
  // keeps its text and line breaks instead of becoming a markdown list.
  const withEscapedLists = content
    .replace(/^(\s*)(\d+)\.(\s)/gm, "$1$2\\.$3")
    .replace(/^(\s*)([-+*])(\s)/gm, "$1\\$2$3");
  const withParens = withEscapedLists.replace(
    /\\\(([\s\S]+?)\\\)/g,
    (_match, math: string) => "$" + math + "$",
  );
  const withBrackets = withParens.replace(
    /\\\[([\s\S]+?)\\\]/g,
    (_match, math: string) => "\n\n$$\n" + math + "\n$$\n\n",
  );
  return withBrackets.replace(
    /\$\$([\s\S]+?)\$\$/g,
    (_match, math: string) => "\n\n$$\n" + math + "\n$$\n\n",
  );
}

// Plain text stays a plain text node, so existing question, option, answer,
// and breakdown content keeps its exact text and line breaks.
const RICH_CONTENT_PATTERN = /[$]|\\\(|\\\[|<\/?[A-Za-z!]|\[[^\]]*\]\(/;

type MathContentProps = {
  content: string;
};

/**
 * Renders plain text or markdown with LaTeX math as safe HTML (issue #121).
 *
 * Raw HTML is sanitized before KaTeX runs, so untrusted markup cannot
 * reach the DOM. KaTeX then replaces math nodes with its own safe output.
 * Paragraph wrappers are unwrapped, so the component fits inside headings
 * and inline answer lines.
 */
export function MathContent({ content }: MathContentProps) {
  if (!RICH_CONTENT_PATTERN.test(content)) {
    return <span className="math-content">{content}</span>;
  }
  return (
    <span className="math-content">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[
          rehypeRaw,
          [rehypeSanitize, sanitizeSchema],
          [rehypeKatex, { throwOnError: false, strict: "ignore" }],
        ]}
        components={{
          p({ node: _node, children }) {
            return <>{children}</>;
          },
          a({ node: _node, ...props }) {
            return (
              <a
                {...props}
                target={props.target ?? "_blank"}
                rel={props.rel ?? "noopener noreferrer"}
              />
            );
          },
        }}
      >
        {normalizeMath(content)}
      </ReactMarkdown>
    </span>
  );
}
