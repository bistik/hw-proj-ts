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

// Match HTML tags whose attributes use name="value" syntax. Comparison
// text such as "x<y and y>z" does not match and stays plain text.
const HTML_TAG_PATTERN =
  /<\/?[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z_:][A-Za-z0-9_.:-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))*\s*\/?>/g;

// Single-dollar inline math must stay on one line, must not start or end
// with whitespace, and must not end before a digit. Currency text such as
// "$5 and $10" therefore stays plain text.
const INLINE_DOLLAR_MATH =
  /(?<!\\)\$(?!\$)(?!\s)((?:\\\$|[^$\n])+?)(?<!\s)\$(?![\d$])/g;

function escapeUnknownHtmlTags(text: string): string {
  let result = "";
  let lastIndex = 0;
  for (const match of text.matchAll(HTML_TAG_PATTERN)) {
    const index = match.index ?? 0;
    result += text.slice(lastIndex, index).replace(/</g, "&lt;");
    result += match[0];
    lastIndex = index + match[0].length;
  }
  result += text.slice(lastIndex).replace(/</g, "&lt;");
  return result;
}

/**
 * remark-math only reads block math when the $$ fences sit on their own
 * lines. Question content often writes display math inline ($$...$$) or
 * uses LaTeX delimiters (\(...\) and \[...\]). Normalize those forms to
 * the fences remark-math understands. Invalid or incomplete syntax stays
 * as plain text.
 */
function normalizeMath(content: string): string {
  const protectedValues: string[] = [];
  const protect = (value: string) => {
    const token = `\uE000${protectedValues.length}\uE001`;
    protectedValues.push(value);
    return token;
  };

  // Extract math first, so list markers and HTML escaping never change
  // math content.
  const withProtectedMath = content
    .replace(/\\\[([\s\S]+?)\\\]/g, (_match, math: string) =>
      protect("\n\n$$\n" + math + "\n$$\n\n"),
    )
    .replace(/\$\$([\s\S]+?)\$\$/g, (_match, math: string) =>
      protect("\n\n$$\n" + math + "\n$$\n\n"),
    )
    .replace(/\\\(([^\n]+?)\\\)/g, (_match, math: string) =>
      protect("$" + math + "$"),
    )
    .replace(INLINE_DOLLAR_MATH, (_match, math: string) =>
      protect("$" + math + "$"),
    );

  // Escape other dollar signs, so currency text stays plain text.
  const withEscapedDollars = withProtectedMath.replace(
    /(?<!\\)\$/g,
    () => "\\$",
  );

  // Escape comparison operators that Markdown could read as HTML tags.
  const withEscapedHtml = escapeUnknownHtmlTags(withEscapedDollars);

  // Escape list markers only in text outside math, so plain line-based
  // content such as step lists keeps its text and line breaks.
  const withEscapedLists = withEscapedHtml
    .replace(/^(\s*)(\d+)\.(\s)/gm, "$1$2\\.$3")
    .replace(/^(\s*)([-+*])(\s)/gm, "$1\\$2$3");

  return withEscapedLists.replace(
    /\uE000(\d+)\uE001/g,
    (_match, index: string) => protectedValues[Number(index)] ?? "",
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
