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

const svgArticleHtml = `<!doctype html>
<html lang="en">
  <head>
    <title>SVG Article - Example Site</title>
    <meta name="author" content="Jane Doe" />
    <meta property="article:published_time" content="2024-05-06T12:00:00Z" />
    <meta property="og:site_name" content="Example Site" />
    <meta name="description" content="An article with inline SVG charts" />
  </head>
  <body>
    <article>
      <h1>SVG Article</h1>
      <p>Intro paragraph with enough words for Defuddle to select this article as the main content instead of navigation or boilerplate around it.</p>
      <figure class="card">
        <div class="card-title">Chart Title</div>
        <div class="card-body">
          <svg role="img" aria-label="Chart about [accuracy] &lt;script&gt;attack&lt;/script&gt; and *formatting* and ~~strike~~">
            <script>window.__svgScriptRan = true;</script>
            <rect width="10" height="10" onload="window.__svgHandlerRan = true"></rect>
          </svg>
          <svg aria-hidden="true" aria-label="Decorative icon label">
            <title>Decorative icon title</title>
            <rect width="1" height="1"></rect>
          </svg>
          <svg class="icon"><path d="M0 0h10v10z"></path></svg>
          <svg role="img">
            <title>Title-only chart summary</title>
            <circle r="5"></circle>
          </svg>
          <svg aria-hidden="true" aria-label="Hidden meaningful label"><rect></rect></svg>
        </div>
        <figcaption><strong>Figure 1.</strong> Caption text for the chart.</figcaption>
      </figure>
      <p>Following paragraph with more words so the extracted article keeps a healthy word count and stays the main content candidate.</p>
    </article>
  </body>
</html>`;

test("strips SVG elements from a clone and keeps plain chart descriptions", async () => {
  const pageUrl = "https://example.com/svg-article";

  const result = await withDom(svgArticleHtml, pageUrl, async (document) => {
    const { extractPageClip } = await import("./extract-page");
    const originalSvgCount = document.querySelectorAll("svg").length;
    const originalSvgHtml = document.querySelector("svg")?.outerHTML ?? "";
    const payload = extractPageClip({
      document,
      url: pageUrl,
      title: "SVG Article - Example Site",
      selection: "",
    });

    return {
      payload,
      originalSvgCount,
      remainingSvgCount: document.querySelectorAll("svg").length,
      originalSvgHtml,
      remainingSvgHtml: document.querySelector("svg")?.outerHTML ?? "",
      remainingHasScript: document.querySelector("svg script") !== null,
      remainingOnload: document.querySelector("svg rect")?.getAttribute("onload") ?? "",
    };
  });

  const content = result.payload.content ?? "";

  expect(content).not.toMatch(/<svg/i);
  expect(content).not.toMatch(/<script/i);
  expect(content).not.toContain("onload");
  expect(content).not.toContain("Decorative icon");
  expect(content).not.toContain("Hidden meaningful");
  expect(content).not.toContain("[accuracy]");
  expect(content).not.toContain("~~");
  expect(content).toContain("Chart Title");
  expect(content).toContain("Figure 1.");
  expect(content).toContain("Caption text for the chart.");
  expect(content).toContain("Chart description: Chart about (accuracy) (script)attack(/script)");
  expect(content).toContain("strike");
  expect(content).toContain("Chart description: Title-only chart summary");
  expect((content.match(/Chart description:/g) ?? []).length).toBe(2);
  expect(result.originalSvgCount).toBe(5);
  expect(result.remainingSvgCount).toBe(5);
  expect(result.remainingSvgHtml).toBe(result.originalSvgHtml);
  expect(result.remainingSvgHtml).toContain("window.__svgScriptRan");
  expect(result.remainingHasScript).toBe(true);
  expect(result.remainingOnload).toBe("window.__svgHandlerRan = true");
});

function svgTestHtml(body: string): string {
  return `<!doctype html>
<html lang="en">
  <head><title>SVG Test - Example Site</title></head>
  <body>
    <article>
      <h1>SVG Test</h1>
      <p>Intro paragraph with enough words for Defuddle to select this article as the main content candidate instead of navigation or boilerplate around it.</p>
      ${body}
      <p>Closing paragraph with more words so the extracted article keeps a healthy word count and stays the main content candidate.</p>
    </article>
  </body>
</html>`;
}

test("keeps inline SVG descriptions inline inside links and emphasis", async () => {
  const pageUrl = "https://example.com/inline-svg";
  const html = svgTestHtml(`
    <p>
      Read the <a href="/docs"><svg role="img" aria-label="documentation icon"></svg> Documentation</a> and the
      <strong>Bold <svg role="img" aria-label="strong svg"></svg> tail</strong> and
      <a href="/only-icon"><svg role="img" aria-label="Only icon"></svg></a>.
    </p>
  `);

  const payload = await withDom(html, pageUrl, async (document) => {
    const { extractPageClip } = await import("./extract-page");

    return extractPageClip({
      document,
      url: pageUrl,
      title: document.title,
      selection: "",
    });
  });

  const content = payload.content ?? "";

  expect(content).not.toContain("<svg");
  expect(content).toMatch(
    /\[Chart description: documentation icon\s+Documentation\]\(https:\/\/example\.com\/docs\)/,
  );
  expect(content).toContain("**Bold Chart description: strong svg tail**");
  expect(content).toContain("[Chart description: Only icon](https://example.com/only-icon)");
});

test("ignores titles from nested SVGs and foreignObject", async () => {
  const pageUrl = "https://example.com/svg-titles";
  const html = svgTestHtml(`
    <figure>
      <svg role="img"><svg><title>Nested chart title</title></svg></svg>
      <svg role="img" aria-label="Outer labeled chart"><foreignObject><title>Foreign chart title</title></foreignObject></svg>
      <svg role="img"><foreignObject><title>Foreign only title</title></foreignObject></svg>
      <figcaption><strong>Figure 1.</strong> Caption stays.</figcaption>
    </figure>
  `);

  const payload = await withDom(html, pageUrl, async (document) => {
    const { extractPageClip } = await import("./extract-page");

    return extractPageClip({
      document,
      url: pageUrl,
      title: document.title,
      selection: "",
    });
  });

  const content = payload.content ?? "";

  expect(content).not.toContain("<svg");
  expect(content).not.toContain("Nested chart title");
  expect(content).not.toContain("Foreign chart title");
  expect(content).not.toContain("Foreign only title");
  expect(content).toContain("Chart description: Outer labeled chart");
  expect((content.match(/Chart description:/g) ?? []).length).toBe(1);
  expect(content).toContain("Figure 1.");
  expect(content).toContain("Caption stays.");
});

function hasLoneSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);

    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);

      if (next < 0xdc00 || next > 0xdfff) return true;

      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }

  return false;
}

test("truncates SVG descriptions without leaving a lone surrogate", async () => {
  const pageUrl = "https://example.com/svg-surrogate";
  const boundaryLabel = `${"a".repeat(280)}😀`;
  const html = svgTestHtml(`<p><svg role="img" aria-label="${boundaryLabel}"></svg></p>`);

  const payload = await withDom(html, pageUrl, async (document) => {
    const { extractPageClip } = await import("./extract-page");

    return extractPageClip({
      document,
      url: pageUrl,
      title: document.title,
      selection: "",
    });
  });

  const content = payload.content ?? "";
  const description = content.match(/Chart description: [^\n]+/)?.[0] ?? "";

  expect(description).toBe(`Chart description: ${"a".repeat(280)}`);
  expect(description.length).toBeLessThanOrEqual(300);
  expect(hasLoneSurrogate(content)).toBe(false);
});

test("strips a huge SVG aria-label and many SVGs without hanging", async () => {
  const pageUrl = "https://example.com/huge-svg";
  const manySvgs = Array.from(
    { length: 400 },
    () => `<svg aria-hidden="true"><rect width="1" height="1"></rect></svg>`,
  ).join("");
  const hugeLabel = "Huge chart label ".repeat(8_000);
  const html = `<!doctype html>
<html lang="en">
  <head><title>Huge SVG Article - Example Site</title></head>
  <body>
    <article>
      <h1>Huge SVG Article</h1>
      <p>Intro paragraph with enough words for Defuddle to keep this article as the main content candidate while testing many SVG elements.</p>
      <div>
        ${manySvgs}
        <svg role="img" aria-label="${hugeLabel}"><rect width="10" height="10"></rect></svg>
      </div>
      <p>Closing paragraph with more words after the huge SVG so the article body stays intact.</p>
    </article>
  </body>
</html>`;

  const result = await withDom(html, pageUrl, async (document) => {
    const { extractPageClip } = await import("./extract-page");
    const originalSvgCount = document.querySelectorAll("svg").length;
    const payload = extractPageClip({
      document,
      url: pageUrl,
      title: "Huge SVG Article - Example Site",
      selection: "",
    });

    return {
      payload,
      originalSvgCount,
      remainingSvgCount: document.querySelectorAll("svg").length,
    };
  });

  const content = result.payload.content ?? "";
  const descriptions = content.match(/Chart description: [^\n]+/g) ?? [];

  expect(result.originalSvgCount).toBe(401);
  expect(result.remainingSvgCount).toBe(401);
  expect(content).not.toContain("<svg");
  expect(content).not.toContain("<rect");
  expect(content).toContain("Intro paragraph");
  expect(content).toContain("Closing paragraph");
  expect(descriptions).toHaveLength(1);
  expect(descriptions[0]?.length).toBeLessThanOrEqual(300);
  expect(descriptions[0]).toContain("Huge chart label");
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
