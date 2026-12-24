import DefuddleFull from "defuddle/full";
import { buildExtractedClipPayload, buildLinkOnlyClipPayload } from "./clip-payload";
import type { ClipPayload } from "./clip-protocol";

const createMarkdownContent = (
  DefuddleFull as unknown as {
    createMarkdownContent?: (content: string, url: string) => string;
  }
).createMarkdownContent;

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
    const result = new DefuddleFull(doc, {
      url,
      useAsync: false,
      removeImages: true,
    }).parse();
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
