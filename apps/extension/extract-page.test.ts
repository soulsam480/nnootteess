import { expect, test } from "bun:test";
import { parseHTML } from "linkedom";

function withDom<T>(
  html: string,
  url: string,
  run: (document: Document, window: Record<string, unknown>) => Promise<T> | T,
): Promise<T> | T {
  const dom = parseHTML(html);
  const previousDocument = (globalThis as { document?: unknown }).document;
  const previousWindow = (globalThis as { window?: unknown }).window;
  const window = dom.window as unknown as Record<string, unknown>;

  window.location = { href: url };
  (globalThis as { document?: unknown }).document = dom.document;
  (globalThis as { window?: unknown }).window = window;

  const restore = () => {
    if (previousDocument === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = previousDocument;
    if (previousWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = previousWindow;
  };

  try {
    const result = run(dom.document as unknown as Document, window);

    if (result instanceof Promise) {
      return result.finally(restore);
    }

    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}

const articleHtml = `<!doctype html>
<html lang="en">
  <head>
    <title>Test Article - Example Site</title>
    <meta name="author" content="Jane Doe" />
    <meta property="article:published_time" content="2024-05-06T12:00:00Z" />
    <meta property="og:site_name" content="Example Site" />
    <meta name="description" content="A test description" />
    <meta property="og:image" content="https://example.com/cover.jpg" />
    <link rel="icon" href="/favicon.ico" />
  </head>
  <body>
    <article>
      <h1>Test Article</h1>
      <p>Hello <strong>world</strong>, this is a long paragraph with enough words to be extracted as main content by Defuddle.</p>
      <p>Second paragraph with a <a href="/link">link</a> and more text for the article body.</p>
    </article>
  </body>
</html>`;

test("extracts article markdown and metadata with Defuddle", async () => {
  const pageUrl = "https://example.com/post";

  const payload = await withDom(articleHtml, pageUrl, async (document) => {
    const { extractPageClip } = await import("./extract-page");

    return extractPageClip({
      document,
      url: pageUrl,
      title: "Test Article - Example Site",
      selection: "Selected quote",
    });
  });

  expect(payload.title).toBe("Test Article");
  expect(payload.url).toBe(pageUrl);
  expect(payload.selection).toBe("Selected quote");
  expect(payload.content).toContain("Hello **world**");
  expect(payload.content).toContain("[link](https://example.com/link)");
  expect(payload.content).not.toContain("<article>");
  expect(payload.author).toBe("Jane Doe");
  expect(payload.published).toBe("2024-05-06T12:00:00Z");
  expect(payload.site).toBe("Example Site");
  expect(payload.domain).toBe("example.com");
  expect(payload.description).toBe("A test description");
  expect(payload.language).toBe("en");
  expect("image" in payload).toBe(false);
  expect("favicon" in payload).toBe(false);
  expect(payload.wordCount).toBeGreaterThan(0);
  expect(Number.isNaN(Date.parse(payload.clippedAt ?? ""))).toBe(false);
  expect(payload.extractorType).toBeUndefined();
  expect("metaTags" in payload).toBe(false);
  expect("schemaOrgData" in payload).toBe(false);
  expect("fullHtml" in payload).toBe(false);
});

const imageArticleHtml = `<!doctype html>
<html lang="en">
  <head>
    <title>Photo Article - Example Site</title>
    <meta name="author" content="Jane Doe" />
    <meta property="og:image" content="https://cdn.example.com/cover.jpg" />
  </head>
  <body>
    <article>
      <h1>Photo Article</h1>
      <figure>
        <img src="https://cdn.example.com/hero-large.jpg" alt="Remote hero" width="1200" height="800" />
        <figcaption>A caption under the hero image</figcaption>
      </figure>
      <p>First paragraph of the article with enough words for Defuddle to keep it as the main readable content.</p>
      <p><img src="https://cdn.example.com/inline.png" alt="Inline remote image" /> Second paragraph continues after the inline image.</p>
      <p>Closing paragraph with a <a href="/reference">link</a> and a few more words.</p>
    </article>
  </body>
</html>`;

test("extracts article markdown without remote image embeds", async () => {
  const pageUrl = "https://example.com/photo-post";

  const payload = await withDom(imageArticleHtml, pageUrl, async (document) => {
    const { extractPageClip } = await import("./extract-page");

    return extractPageClip({
      document,
      url: pageUrl,
      title: "Photo Article - Example Site",
      selection: "Selected quote",
    });
  });

  expect(payload.url).toBe(pageUrl);
  expect(payload.title).toContain("Photo Article");
  expect(payload.content).toContain("First paragraph");
  expect(payload.content).toContain("[link](https://example.com/reference)");
  expect(payload.content).not.toContain("![");
  expect(payload.content).not.toContain("<img");
  expect(payload.content).not.toContain("cdn.example.com");
  expect(payload.wordCount).toBeGreaterThan(0);
});

test("returns a link-only payload when nothing can be extracted", async () => {
  const pageUrl = "https://example.com/empty";

  const payload = await withDom(
    "<!doctype html><html><head><title>Empty</title></head><body></body></html>",
    pageUrl,
    async (document) => {
      const { extractPageClip } = await import("./extract-page");

      return extractPageClip({
        document,
        url: pageUrl,
        title: "Empty",
        selection: "",
      });
    },
  );

  expect(payload).toEqual({
    title: "Empty",
    url: pageUrl,
    selection: "",
  });
});
