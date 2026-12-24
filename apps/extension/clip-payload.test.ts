import { expect, test } from "bun:test";
import {
  buildExtractedClipPayload,
  buildLinkOnlyClipPayload,
  CLIP_LIMITS,
  normalizeHttpUrl,
} from "./clip-payload";

const fallback = {
  title: "Fallback title",
  url: "https://example.com/article",
  selection: "Fallback selection",
};

test("builds a normalized extracted clip payload from Defuddle data", () => {
  const payload = buildExtractedClipPayload(
    {
      title: "  Article title  ",
      url: "https://example.com/post?q=1#section",
      selection: "Quoted text",
      content: "# Heading\n\nBody text.",
      author: "  Jane Doe  ",
      published: "2024-05-06T12:00:00Z",
      site: "Example Site",
      domain: "example.com",
      description: "  Article description  ",
      language: "en",
      wordCount: 321.9,
      clippedAt: "2026-12-24T10:00:00.000Z",
      extractorType: "article",
    },
    fallback,
  );

  expect(payload).toEqual({
    title: "Article title",
    url: "https://example.com/post?q=1#section",
    selection: "Quoted text",
    content: "# Heading\n\nBody text.",
    author: "Jane Doe",
    published: "2024-05-06T12:00:00Z",
    site: "Example Site",
    domain: "example.com",
    description: "Article description",
    language: "en",
    wordCount: 321,
    clippedAt: "2026-12-24T10:00:00.000Z",
    extractorType: "article",
  });
});

test("uses fallbacks, drops image fields, and sets an ISO clip timestamp", () => {
  const payload = buildExtractedClipPayload(
    {
      title: "",
      url: "javascript:alert(1)",
      selection: "",
      content: "Body",
      author: "",
      image: "https://example.com/cover.jpg",
      favicon: "https://example.com/favicon.ico",
      wordCount: 3,
    },
    fallback,
  );

  expect(payload).not.toBeNull();
  expect(payload?.title).toBe("Fallback title");
  expect(payload?.url).toBe("https://example.com/article");
  expect(payload?.selection).toBe("Fallback selection");
  expect(payload?.author).toBe("");
  expect(payload?.extractorType).toBeUndefined();
  expect("image" in (payload ?? {})).toBe(false);
  expect("favicon" in (payload ?? {})).toBe(false);
  expect(Number.isNaN(Date.parse(payload?.clippedAt ?? ""))).toBe(false);
  expect(payload?.clippedAt?.endsWith("Z")).toBe(true);
});

test("strips markdown image embeds while keeping alt text and surrounding content", () => {
  const payload = buildExtractedClipPayload(
    {
      title: "Images",
      url: "https://example.com/post",
      selection: "Quoted",
      content:
        "# Title\n\n![Remote hero](https://cdn.example.com/hero.jpg)\n\n[![Linked thumb](https://cdn.example.com/thumb.png)](https://example.com/link)\n\n![Reference cover][cover]\n\nBody text.",
      wordCount: 12,
    },
    fallback,
  );

  expect(payload?.content).not.toContain("![");
  expect(payload?.content).not.toContain("cdn.example.com");
  expect(payload?.content).toContain("Title");
  expect(payload?.content).toContain("Remote hero");
  expect(payload?.content).toContain("[Linked thumb](https://example.com/link)");
  expect(payload?.content).toContain("Reference cover");
  expect(payload?.content).toContain("Body text.");
});

test("handles adversarial content within the clip limit quickly", () => {
  const adversarial = "![".repeat(500_000) + "]".repeat(500_000);
  const started = performance.now();
  const payload = buildExtractedClipPayload(
    { ...fallback, content: adversarial, wordCount: 10 },
    fallback,
  );
  const elapsed = performance.now() - started;

  expect(payload).not.toBeNull();
  expect(payload?.content?.length ?? Infinity).toBeLessThanOrEqual(CLIP_LIMITS.content);
  expect(elapsed).toBeLessThan(500);
});

test("truncates oversized fields", () => {
  const longTitle = "a".repeat(CLIP_LIMITS.title + 100);
  const longContent = "b".repeat(CLIP_LIMITS.content + 100);
  const longSelection = "c".repeat(CLIP_LIMITS.selection + 100);
  const longDescription = "d".repeat(CLIP_LIMITS.description + 100);

  const payload = buildExtractedClipPayload(
    {
      ...fallback,
      title: longTitle,
      selection: longSelection,
      content: longContent,
      description: longDescription,
      wordCount: CLIP_LIMITS.wordCount + 10_000,
    },
    fallback,
  );

  expect(payload?.title).toHaveLength(CLIP_LIMITS.title);
  expect(payload?.content).toHaveLength(CLIP_LIMITS.content);
  expect(payload?.selection).toHaveLength(CLIP_LIMITS.selection);
  expect(payload?.description).toHaveLength(CLIP_LIMITS.description);
  expect(payload?.wordCount).toBe(CLIP_LIMITS.wordCount);
  expect(payload?.url).toBe(fallback.url);
});

test("rejects empty content, zero words, or unsafe urls", () => {
  expect(
    buildExtractedClipPayload({ ...fallback, content: "   ", wordCount: 10 }, fallback),
  ).toBeNull();
  expect(
    buildExtractedClipPayload({ ...fallback, content: "Body", wordCount: 0 }, fallback),
  ).toBeNull();
  expect(
    buildExtractedClipPayload(
      { content: "Body", wordCount: 10 },
      { title: "", url: "ftp://example.com/file" },
    ),
  ).toBeNull();
});

test("builds an exact link-only payload without extraction fields", () => {
  const payload = buildLinkOnlyClipPayload({
    title: "  Title  ",
    url: "https://example.com/article",
    selection: "Selected",
  });

  expect(payload).toEqual({
    title: "  Title  ",
    url: "https://example.com/article",
    selection: "Selected",
  });
  expect(Object.keys(payload).sort()).toEqual(["selection", "title", "url"]);
  expect(
    buildLinkOnlyClipPayload({ title: "x".repeat(3_000), url: "https://a.test" }).title,
  ).toHaveLength(CLIP_LIMITS.title);
});

test("normalizes only http(s) page urls", () => {
  expect(normalizeHttpUrl(" https://example.com/a ")).toBe("https://example.com/a");
  expect(normalizeHttpUrl("http://example.com")).toBe("http://example.com/");
  expect(normalizeHttpUrl("javascript:alert(1)")).toBe("");
  expect(normalizeHttpUrl("not a url")).toBe("");
  expect(normalizeHttpUrl(`https://example.com/${"a".repeat(CLIP_LIMITS.url)}`)).toBe("");
});
