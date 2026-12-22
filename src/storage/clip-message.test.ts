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
