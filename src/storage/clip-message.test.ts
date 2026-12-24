import { expect, test } from "bun:test";
import { parseClipMessage } from "@/storage/clip-message";

const valid = {
  source: "notesx2-extension",
  kind: "notesx2-clip-request",
  requestId: "req-1",
  clip: {
    title: "Clip title",
    url: "https://example.com/page",
    selection: "selected text",
  },
};

test("parseClipMessage accepts a valid clip request", () => {
  expect(parseClipMessage(valid)).toEqual({
    requestId: "req-1",
    clip: {
      title: "Clip title",
      url: "https://example.com/page",
      selection: "selected text",
    },
  });
  expect(
    parseClipMessage({
      ...valid,
      clip: { title: "", url: "http://localhost:3000/x", selection: "" },
    }),
  ).toEqual({
    requestId: "req-1",
    clip: { title: "", url: "http://localhost:3000/x", selection: "" },
  });
});

test("parseClipMessage rejects a wrong source or kind", () => {
  expect(parseClipMessage({ ...valid, source: "notesx2-app" })).toBeNull();
  expect(parseClipMessage({ ...valid, source: undefined })).toBeNull();
  expect(parseClipMessage({ ...valid, kind: "notesx2-clip-result" })).toBeNull();
  expect(parseClipMessage({ ...valid, kind: undefined })).toBeNull();
  expect(parseClipMessage(null)).toBeNull();
  expect(parseClipMessage("string")).toBeNull();
  expect(parseClipMessage(42)).toBeNull();
});

test("parseClipMessage rejects a missing or empty requestId", () => {
  expect(parseClipMessage({ ...valid, requestId: "" })).toBeNull();
  expect(parseClipMessage({ ...valid, requestId: "   " })).toBeNull();
  expect(parseClipMessage({ ...valid, requestId: undefined })).toBeNull();
  expect(parseClipMessage({ ...valid, requestId: 42 })).toBeNull();
});

test("parseClipMessage caps requestId length while allowing normal ids", () => {
  expect(parseClipMessage({ ...valid, requestId: "a".repeat(10_000) })).toBeNull();
  expect(parseClipMessage({ ...valid, requestId: "a".repeat(129) })).toBeNull();

  const maxLengthId = "a".repeat(128);

  expect(parseClipMessage({ ...valid, requestId: maxLengthId })).toEqual({
    requestId: maxLengthId,
    clip: valid.clip,
  });
  expect(parseClipMessage({ ...valid, requestId: "req-1" })?.requestId).toBe("req-1");
});

const richClip = {
  title: "Clip title",
  url: "https://example.com/page",
  selection: "selected text",
  content: "# Heading\n\nBody",
  author: "Jane Doe",
  published: "2024-05-06T12:00:00Z",
  site: "Example",
  domain: "example.com",
  description: "Description",
  language: "en",
  wordCount: 42,
  clippedAt: "2026-12-24T10:00:00.000Z",
  extractorType: "article",
};

test("parseClipMessage accepts optional extraction fields", () => {
  expect(parseClipMessage({ ...valid, clip: richClip })).toEqual({
    requestId: "req-1",
    clip: richClip,
  });
  expect(
    parseClipMessage({
      ...valid,
      clip: { ...richClip, content: "", author: "", extractorType: "" },
    }),
  ).toEqual({
    requestId: "req-1",
    clip: {
      ...richClip,
      content: "",
      author: "",
      extractorType: "",
    },
  });
  expect(
    parseClipMessage({
      ...valid,
      clip: { ...valid.clip, content: undefined, author: undefined, wordCount: undefined },
    }),
  ).toEqual({
    requestId: "req-1",
    clip: valid.clip,
  });
});

test("parseClipMessage rejects malformed or oversized optional fields", () => {
  const invalidClips: Array<Record<string, unknown>> = [
    { ...valid.clip, content: 1 },
    { ...valid.clip, content: "a".repeat(1_000_001) },
    { ...valid.clip, author: null },
    { ...valid.clip, author: "a".repeat(2_001) },
    { ...valid.clip, description: "a".repeat(10_001) },
    { ...valid.clip, clippedAt: "not a date" },
    { ...valid.clip, clippedAt: 123 },
    { ...valid.clip, clippedAt: "a".repeat(65) },
    { ...valid.clip, extractorType: 42 },
    { ...valid.clip, wordCount: "42" },
    { ...valid.clip, wordCount: -1 },
    { ...valid.clip, wordCount: 1.5 },
    { ...valid.clip, wordCount: Number.NaN },
    { ...valid.clip, wordCount: 10_000_001 },
    { ...valid.clip, title: "a".repeat(2_001) },
    { ...valid.clip, selection: "a".repeat(1_000_001) },
    { ...valid.clip, url: "https://example.com/" + "a".repeat(8_200) },
  ];

  for (const clip of invalidClips) {
    expect(parseClipMessage({ ...valid, clip })).toBeNull();
  }
});

test("parseClipMessage ignores image and favicon fields", () => {
  expect(
    parseClipMessage({
      ...valid,
      clip: {
        ...valid.clip,
        image: "https://example.com/cover.jpg",
        favicon: "https://example.com/favicon.ico",
      },
    }),
  ).toEqual({
    requestId: "req-1",
    clip: valid.clip,
  });
});

test("parseClipMessage rejects malformed clips and non-http urls", () => {
  expect(parseClipMessage({ ...valid, clip: undefined })).toBeNull();
  expect(parseClipMessage({ ...valid, clip: "clip" })).toBeNull();
  expect(parseClipMessage({ ...valid, clip: { ...valid.clip, title: 1 } })).toBeNull();
  expect(parseClipMessage({ ...valid, clip: { ...valid.clip, selection: null } })).toBeNull();
  expect(parseClipMessage({ ...valid, clip: { ...valid.clip, url: 1 } })).toBeNull();

  for (const url of [
    "javascript:alert(1)",
    "ftp://example.com/a",
    "data:text/html,hi",
    "file:///tmp/a",
    "example.com",
    "https://",
  ]) {
    expect(parseClipMessage({ ...valid, clip: { ...valid.clip, url } })).toBeNull();
  }
});
