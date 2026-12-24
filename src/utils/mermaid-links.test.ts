import { expect, test } from "bun:test";
import { parseHTML } from "linkedom";
import {
  installMermaidLinkHandler,
  mermaidAnchorFromEvent,
  openMermaidAnchor,
  safeMermaidExternalUrl,
} from "@/utils/mermaid-links";

function withFakeWindow<T>(run: (opened: unknown[][]) => T): T {
  const opened: unknown[][] = [];
  const previousWindow = (globalThis as { window?: unknown }).window;

  (globalThis as { window?: unknown }).window = {
    open: (...args: unknown[]) => {
      opened.push(args);
      return null;
    },
  };

  try {
    return run(opened);
  } finally {
    if (previousWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = previousWindow;
    }
  }
}

const diagramHtml = `<div>
  <div class="cm-atomic-mermaid-diagram">
    <a id="ok" href="https://example.com/docs">Docs</a>
    <a id="bad" href="javascript:alert(1)">Bad</a>
    <a id="mail" xlink:href="mailto:jane@example.com"><span id="mail-child">Mail</span></a>
  </div>
  <a id="outside" href="https://example.com/outer">Outside</a>
</div>`;

test("safeMermaidExternalUrl allows explicit safe schemes and rejects everything else", () => {
  expect(safeMermaidExternalUrl("https://example.com/docs")).toBe("https://example.com/docs");
  expect(safeMermaidExternalUrl(" http://example.com/ ")).toBe("http://example.com/");
  expect(safeMermaidExternalUrl("mailto:jane@example.com")).toBe("mailto:jane@example.com");
  expect(safeMermaidExternalUrl("tel:+15551234567")).toBe("tel:+15551234567");
  expect(safeMermaidExternalUrl("HTTPS://EXAMPLE.COM/a")).toBe("https://example.com/a");

  for (const value of [
    null,
    undefined,
    "",
    "   ",
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "data:text/html,hi",
    "vbscript:msgbox(1)",
    "//evil.example/path",
    "\\\\evil.example\\path",
    "/relative/path",
    "relative/path",
    "example.com",
    "file:///tmp/a",
    "java\nscript:alert(1)",
    "https://",
    "mailto:",
    "tel:",
  ]) {
    expect(safeMermaidExternalUrl(value)).toBeNull();
  }
});

test("finds anchors only inside mermaid diagrams and opens safe urls", () => {
  const { document } = parseHTML(diagramHtml);

  expect(mermaidAnchorFromEvent(document.querySelector("#ok"))?.id).toBe("ok");
  expect(mermaidAnchorFromEvent(document.querySelector("#mail-child"))?.id).toBe("mail");
  expect(mermaidAnchorFromEvent(document.querySelector("#outside"))).toBeNull();
  expect(mermaidAnchorFromEvent(null)).toBeNull();

  withFakeWindow((opened) => {
    expect(openMermaidAnchor(document.querySelector("#ok")!)).toBe(true);
    expect(openMermaidAnchor(document.querySelector("#bad")!)).toBe(false);
    expect(openMermaidAnchor(document.querySelector("#outside")!)).toBe(false);
    expect(opened).toEqual([["https://example.com/docs", "_blank", "noopener,noreferrer"]]);
  });
});

test("falls back to xlink:href when href is empty", () => {
  const { document } = parseHTML(
    '<div class="cm-atomic-mermaid-diagram"><a id="empty" href="" xlink:href="mailto:jane@example.com">Mail</a></div>',
  );

  withFakeWindow((opened) => {
    expect(openMermaidAnchor(document.querySelector("#empty")!)).toBe(true);
    expect(opened).toEqual([["mailto:jane@example.com", "_blank", "noopener,noreferrer"]]);
  });
});

test("installed handler intercepts click, auxclick and keyboard on mermaid anchors", () => {
  const { document } = parseHTML(diagramHtml);
  const listeners = new Map<string, Set<(event: Record<string, unknown>) => void>>();
  const fakeDocument = {
    addEventListener(type: string, listener: (event: Record<string, unknown>) => void) {
      const group = listeners.get(type) ?? new Set();

      group.add(listener);
      listeners.set(type, group);
    },
    removeEventListener(type: string, listener: (event: Record<string, unknown>) => void) {
      listeners.get(type)?.delete(listener);
    },
  } as unknown as Document;

  withFakeWindow((opened) => {
    const uninstall = installMermaidLinkHandler(fakeDocument);

    function dispatch(
      type: string,
      target: Element,
      extra: Record<string, unknown> = {},
    ): { prevented: number; stopped: number; immediate: number } {
      const result = { prevented: 0, stopped: 0, immediate: 0 };
      const event = {
        type,
        button: 0,
        target,
        preventDefault: () => {
          result.prevented++;
        },
        stopPropagation: () => {
          result.stopped++;
        },
        stopImmediatePropagation: () => {
          result.immediate++;
        },
        ...extra,
      };

      for (const listener of listeners.get(type) ?? []) {
        listener(event);
      }

      return result;
    }

    const ok = document.querySelector("#ok")!;
    const bad = document.querySelector("#bad")!;
    const outside = document.querySelector("#outside")!;

    expect(dispatch("click", ok)).toEqual({ prevented: 1, stopped: 1, immediate: 1 });
    expect(dispatch("auxclick", ok, { button: 1 })).toEqual({
      prevented: 1,
      stopped: 1,
      immediate: 1,
    });
    expect(dispatch("keydown", ok, { key: "Enter" })).toEqual({
      prevented: 1,
      stopped: 1,
      immediate: 1,
    });
    expect(dispatch("keydown", ok, { key: " " })).toEqual({
      prevented: 1,
      stopped: 1,
      immediate: 1,
    });

    expect(opened).toHaveLength(4);
    for (const call of opened) {
      expect(call).toEqual(["https://example.com/docs", "_blank", "noopener,noreferrer"]);
    }

    expect(dispatch("click", bad)).toEqual({ prevented: 1, stopped: 1, immediate: 1 });
    expect(dispatch("auxclick", bad, { button: 1 })).toEqual({
      prevented: 1,
      stopped: 1,
      immediate: 1,
    });
    expect(opened).toHaveLength(4);

    expect(dispatch("click", outside)).toEqual({ prevented: 0, stopped: 0, immediate: 0 });
    expect(dispatch("click", ok, { button: 2 })).toEqual({
      prevented: 0,
      stopped: 0,
      immediate: 0,
    });
    expect(dispatch("auxclick", ok, { button: 2 })).toEqual({
      prevented: 0,
      stopped: 0,
      immediate: 0,
    });
    expect(dispatch("keydown", ok, { key: "a" })).toEqual({
      prevented: 0,
      stopped: 0,
      immediate: 0,
    });

    uninstall();

    for (const group of listeners.values()) {
      expect(group.size).toBe(0);
    }
  });
});
