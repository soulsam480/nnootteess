import { expect, test } from "bun:test";
import { stripMarkdownImages } from "./markdown-images";

test("strips inline images with titles, nested parens and multiline destinations", () => {
  expect(stripMarkdownImages("Before ![alt](https://example.com/a.png) after")).toBe(
    "Before alt after",
  );
  expect(
    stripMarkdownImages(
      '![alt](https://example.com/a_(b_(c)).png "A (nested) title") and [normal](https://example.com/page)',
    ),
  ).toBe("alt and [normal](https://example.com/page)");
  expect(
    stripMarkdownImages('![alt](https://example.com/image.png\n  "title on next line"\n)'),
  ).toBe("alt");
  expect(stripMarkdownImages("![alt](<https://example.com/a b.png> 'title')")).toBe("alt");
  expect(stripMarkdownImages("![a \\] b](https://example.com/x.png)")).toBe("a \\] b");
  expect(stripMarkdownImages("![](https://example.com/empty.png)")).toBe("");
});

test("handles nested alt brackets, link-wrapped images and nested image text", () => {
  expect(stripMarkdownImages("![outer [inner] text](https://example.com/x.png)")).toBe(
    "outer [inner] text",
  );
  expect(
    stripMarkdownImages("[![thumb](https://example.com/t.png)](https://example.com/link)"),
  ).toBe("[thumb](https://example.com/link)");
  expect(
    stripMarkdownImages("![a ![b](https://example.com/b.png) c](https://example.com/c.png)"),
  ).toBe("a [b](https://example.com/b.png) c");
  expect(stripMarkdownImages("\\![not an image](https://example.com/x.png)")).toBe(
    "\\![not an image](https://example.com/x.png)",
  );
});

test("preserves fenced code blocks and inline code spans", () => {
  const fenced = [
    "Before",
    "```markdown",
    "![inside fence](https://example.com/fence.png)",
    "```",
    "After ![outside](https://example.com/out.png)",
  ].join("\n");

  expect(stripMarkdownImages(fenced)).toBe(
    [
      "Before",
      "```markdown",
      "![inside fence](https://example.com/fence.png)",
      "```",
      "After outside",
    ].join("\n"),
  );

  const tildeFence =
    "~~~\n![inside](https://example.com/a.png)\n~~~\n![out](https://example.com/b.png)";

  expect(stripMarkdownImages(tildeFence)).toBe(
    "~~~\n![inside](https://example.com/a.png)\n~~~\nout",
  );

  const longerFence =
    "````md\n```\n![inside](https://example.com/a.png)\n```\n````\n![out](https://example.com/b.png)";

  expect(stripMarkdownImages(longerFence)).toBe(
    "````md\n```\n![inside](https://example.com/a.png)\n```\n````\nout",
  );

  expect(stripMarkdownImages("Inline `![code](https://example.com/a.png)` keeps `code`.")).toBe(
    "Inline `![code](https://example.com/a.png)` keeps `code`.",
  );
  expect(
    stripMarkdownImages(
      "``![code ` tick](https://example.com/a.png)`` and ![out](https://example.com/b.png)",
    ),
  ).toBe("``![code ` tick](https://example.com/a.png)`` and out");
});

test("strips full, collapsed and shortcut reference images and cleans their definitions", () => {
  const full =
    'Intro\n\n![cover image][cover]\n\n[cover]: https://cdn.example.com/cover.jpg "Title"\n\nBody';
  const fullResult = stripMarkdownImages(full);

  expect(fullResult).not.toContain("![");
  expect(fullResult).not.toContain("[cover]:");
  expect(fullResult).toContain("cover image");
  expect(fullResult).toContain("Body");

  const collapsed = "Intro\n\n![cover][]\n\n[cover]: https://cdn.example.com/cover.jpg\n";
  const collapsedResult = stripMarkdownImages(collapsed);

  expect(collapsedResult).not.toContain("![");
  expect(collapsedResult).not.toContain("[cover]:");
  expect(collapsedResult).toContain("cover");

  const shortcut = "Intro\n\n![cover]\n\n[cover]: https://cdn.example.com/cover.jpg\n";
  const shortcutResult = stripMarkdownImages(shortcut);

  expect(shortcutResult).not.toContain("![");
  expect(shortcutResult).not.toContain("[cover]:");
  expect(shortcutResult).toContain("cover");

  const nestedAltRef = "![a [b] c][Cover Image]\n\n[cover   image]: https://cdn.example.com/x.jpg";
  const nestedResult = stripMarkdownImages(nestedAltRef);

  expect(nestedResult.trimEnd()).toBe("a [b] c");
  expect(nestedResult).not.toContain("[cover   image]:");

  const unresolvedReference = "![Reference cover][cover] stays";

  expect(stripMarkdownImages(unresolvedReference)).toBe("Reference cover stays");
});

test("preserves reference definitions used by normal links and normal links themselves", () => {
  const shared = [
    "![cover][shared]",
    "",
    "[read more][shared]",
    "",
    "[shared]: https://example.com/shared",
  ].join("\n");

  expect(stripMarkdownImages(shared)).toBe(
    ["cover", "", "[read more][shared]", "", "[shared]: https://example.com/shared"].join("\n"),
  );

  const collapsedLink = [
    "![cover][label]",
    "",
    "[label][]",
    "",
    "[label]: https://example.com/label",
  ].join("\n");

  expect(stripMarkdownImages(collapsedLink)).toBe(
    ["cover", "", "[label][]", "", "[label]: https://example.com/label"].join("\n"),
  );

  const shortcutLink = [
    "![cover][label]",
    "",
    "[label]",
    "",
    "[label]: https://example.com/label",
  ].join("\n");

  expect(stripMarkdownImages(shortcutLink)).toBe(
    ["cover", "", "[label]", "", "[label]: https://example.com/label"].join("\n"),
  );

  const inlineLink = "![cover](https://example.com/img.png) and [normal](https://example.com/page)";

  expect(stripMarkdownImages(inlineLink)).toBe("cover and [normal](https://example.com/page)");

  const defsInCode = [
    "![cover][cover]",
    "",
    "```",
    "[cover]: https://example.com/keep-in-code",
    "```",
    "",
    "[cover]: https://example.com/cover.jpg",
  ].join("\n");
  const defsInCodeResult = stripMarkdownImages(defsInCode);

  expect(defsInCodeResult).toContain("cover");
  expect(defsInCodeResult).toContain("```\n[cover]: https://example.com/keep-in-code\n```");
  expect(defsInCodeResult).not.toContain("https://example.com/cover.jpg");
  expect(defsInCodeResult).not.toContain("![cover][cover]");
});

test("does not remove definitions that were not used by removed images", () => {
  const content = [
    "![cover][cover]",
    "",
    "[cover]: https://example.com/cover.jpg",
    "[other]: https://example.com/other",
    "",
    "No link here.",
  ].join("\n");
  const result = stripMarkdownImages(content);

  expect(result).not.toContain("![cover][cover]");
  expect(result).not.toContain("https://example.com/cover.jpg");
  expect(result).toContain("[other]: https://example.com/other");
  expect(result).toContain("No link here.");
});

test("handles adversarial bracket and paren inputs in linear time", () => {
  const inputs = [
    "![".repeat(50_000),
    "![".repeat(50_000) + "]".repeat(50_000),
    "![a](".repeat(20_000),
    "![a](".repeat(20_000) + ")".repeat(20_000),
  ];

  for (const input of inputs) {
    const started = performance.now();
    const result = stripMarkdownImages(input);
    const elapsed = performance.now() - started;

    expect(typeof result).toBe("string");
    expect(elapsed).toBeLessThan(250);
  }

  const oneMegabyte = "![".repeat(333_334) + "]".repeat(333_334);
  const started = performance.now();
  const result = stripMarkdownImages(oneMegabyte);
  const elapsed = performance.now() - started;

  expect(typeof result).toBe("string");
  expect(elapsed).toBeLessThan(1000);
});
