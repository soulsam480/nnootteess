import DefuddleFull from "defuddle/full";
import { buildExtractedClipPayload, buildLinkOnlyClipPayload } from "./clip-payload";
import type { ClipPayload } from "./clip-protocol";

const createMarkdownContent = (
  DefuddleFull as unknown as {
    createMarkdownContent?: (content: string, url: string) => string;
  }
).createMarkdownContent;

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const SVG_DESCRIPTION_PREFIX = "Chart description: ";
const MAX_SVG_DESCRIPTION_LENGTH = 300;
const INLINE_SVG_PARENT_TAGS = new Set([
  "a",
  "abbr",
  "b",
  "bdi",
  "bdo",
  "blockquote",
  "button",
  "caption",
  "cite",
  "code",
  "dd",
  "del",
  "dfn",
  "dt",
  "em",
  "figcaption",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "i",
  "ins",
  "kbd",
  "label",
  "legend",
  "li",
  "mark",
  "option",
  "p",
  "pre",
  "q",
  "s",
  "samp",
  "small",
  "span",
  "strong",
  "sub",
  "summary",
  "sup",
  "td",
  "th",
  "time",
  "u",
  "var",
]);

function truncateSvgDescription(value: string, maxLength: number): string {
  const sliced = value.slice(0, maxLength);

  if (!sliced) return sliced;

  const lastCode = sliced.charCodeAt(sliced.length - 1);

  return lastCode >= 0xd800 && lastCode <= 0xdbff ? sliced.slice(0, -1) : sliced;
}

function sanitizeSvgDescription(value: string): string {
  const budget = MAX_SVG_DESCRIPTION_LENGTH - SVG_DESCRIPTION_PREFIX.length;
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/</g, "(")
    .replace(/>/g, ")")
    .replace(/\[/g, "(")
    .replace(/\]/g, ")")
    .replace(/`/g, "'")
    .replace(/~~/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const plain = truncateSvgDescription(cleaned, budget).trim();

  return plain ? `${SVG_DESCRIPTION_PREFIX}${plain}` : "";
}

function readSvgTitle(svg: Element): string {
  for (const child of Array.from(svg.children)) {
    if (child.localName.toLowerCase() === "title" && child.namespaceURI === SVG_NAMESPACE) {
      return child.textContent ?? "";
    }
  }

  return "";
}

function readSvgDescription(svg: Element): string {
  if ((svg.getAttribute("aria-hidden") ?? "").trim().toLowerCase() === "true") return "";

  const ariaLabel = svg.getAttribute("aria-label");

  if (ariaLabel) {
    const description = sanitizeSvgDescription(ariaLabel);

    if (description) return description;
  }

  return sanitizeSvgDescription(readSvgTitle(svg));
}

function stripSvgElements(clone: Document): void {
  const svgElements = Array.from(clone.querySelectorAll("svg")).filter(
    (svg) => !svg.parentElement?.closest("svg"),
  );

  for (const svg of svgElements) {
    const description = readSvgDescription(svg);

    if (!description) {
      svg.remove();
      continue;
    }

    const parentTag = svg.parentElement?.tagName.toLowerCase() ?? "";
    const replacement = clone.createElement(INLINE_SVG_PARENT_TAGS.has(parentTag) ? "span" : "p");

    replacement.textContent = description;
    svg.replaceWith(replacement);
  }
}

export interface PageExtractionInput {
  document: Document;
  url: string;
  title: string;
  selection: string;
}

export function extractPageClip({
  document: doc,
  url,
  title,
  selection,
}: PageExtractionInput): ClipPayload {
  try {
    // Defuddle mutates the document it parses, so sanitize a clone and leave the live page intact.
    const clone = doc.cloneNode(true) as Document;

    stripSvgElements(clone);

    const result = new DefuddleFull(clone, { url, useAsync: false }).parse();
    const content =
      typeof createMarkdownContent === "function" && typeof result.content === "string"
        ? createMarkdownContent(result.content, url)
        : "";
    const extracted = buildExtractedClipPayload(
      {
        title: result.title,
        url,
        selection,
        content,
        author: result.author,
        published: result.published,
        site: result.site,
        domain: result.domain,
        description: result.description,
        language: result.language,
        wordCount: result.wordCount,
        clippedAt: new Date().toISOString(),
        extractorType: result.extractorType,
      },
      { title, url, selection },
    );

    if (extracted) return extracted;
  } catch {
    // Extraction is best effort; the background falls back to a link-only clip.
  }

  return buildLinkOnlyClipPayload({ title, url, selection });
}
