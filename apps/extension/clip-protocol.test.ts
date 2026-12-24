import { expect, test } from "bun:test";
import {
  APP_MESSAGE_SOURCE,
  APP_TAB_PATTERNS,
  CLIP_REQUEST_KIND,
  CLIP_RESULT_KIND,
  DEVELOPMENT_APP_TAB_PATTERNS,
  EXTENSION_MESSAGE_SOURCE,
  PRODUCTION_APP_TAB_PATTERNS,
  appTabPatterns,
  createRequestId,
  isClipableUrl,
} from "./clip-protocol";

test("protocol constants match the message contract", () => {
  expect(CLIP_REQUEST_KIND).toBe("notesx2-clip-request");
  expect(CLIP_RESULT_KIND).toBe("notesx2-clip-result");
  expect(EXTENSION_MESSAGE_SOURCE).toBe("notesx2-extension");
  expect(APP_MESSAGE_SOURCE).toBe("notesx2-app");
});

test("production app tab patterns include only the production origin", () => {
  expect([...PRODUCTION_APP_TAB_PATTERNS]).toEqual(["https://notes.sambitsahoo.com/*"]);
  expect(appTabPatterns(false)).toEqual(["https://notes.sambitsahoo.com/*"]);

  const production = appTabPatterns(false).join(" ");

  for (const devOrigin of ["notesx2.test", "127.0.0.1", "localhost", ":5173", ":5174"]) {
    expect(production).not.toContain(devOrigin);
  }
});

test("development app tab patterns keep local development origins", () => {
  expect([...DEVELOPMENT_APP_TAB_PATTERNS]).toEqual([
    "https://notes.sambitsahoo.com/*",
    "https://notesx2.test/*",
    "http://127.0.0.1:5173/*",
    "http://localhost:5173/*",
    "http://127.0.0.1:5174/*",
    "http://localhost:5174/*",
  ]);
  expect(appTabPatterns(true)).toEqual([...DEVELOPMENT_APP_TAB_PATTERNS]);
  expect([...APP_TAB_PATTERNS]).toEqual(appTabPatterns(Boolean(import.meta.env?.DEV)));
});

test("isClipableUrl accepts http and https pages only", () => {
  expect(isClipableUrl("http://example.com/page")).toBe(true);
  expect(isClipableUrl("https://example.com/page?q=1#section")).toBe(true);
  expect(isClipableUrl("https://notes.sambitsahoo.com/")).toBe(true);

  expect(isClipableUrl(undefined)).toBe(false);
  expect(isClipableUrl("")).toBe(false);
  expect(isClipableUrl("not a url")).toBe(false);
  expect(isClipableUrl("chrome://extensions/")).toBe(false);
  expect(isClipableUrl("chrome-extension://abc/apps/extension/index.html")).toBe(false);
  expect(isClipableUrl("file:///Users/me/notes.md")).toBe(false);
  expect(isClipableUrl("about:blank")).toBe(false);
  expect(isClipableUrl("view-source:https://example.com/")).toBe(false);
  expect(isClipableUrl("https://chromewebstore.google.com/detail/example")).toBe(false);
  expect(isClipableUrl("https://chrome.google.com/webstore/detail/example")).toBe(false);
  expect(isClipableUrl("https://chrome.google.com/search?q=notes")).toBe(true);
});

test("createRequestId returns a fresh id for every clip", () => {
  const first = createRequestId();
  const second = createRequestId();

  expect(first).toEqual(expect.any(String));
  expect(first.length).toBeGreaterThan(0);
  expect(second).not.toBe(first);
});
