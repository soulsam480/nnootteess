import { beforeEach, expect, test } from "bun:test";
import {
  APP_MESSAGE_SOURCE,
  CLIP_REQUEST_KIND,
  CLIP_RESULT_KIND,
  CLIP_RESULT_TIMEOUT_MS,
  EXTENSION_MESSAGE_SOURCE,
} from "./clip-protocol";

type RuntimeListener = (
  message: unknown,
  sender: unknown,
  sendResponse: (response: unknown) => void,
) => boolean | void;

const runtimeListeners: RuntimeListener[] = [];

class FakeWindow {
  location = { origin: "https://notesx2.test" };
  listeners = new Set<(event: MessageEvent) => void>();
  posted: Array<{ data: unknown; targetOrigin: string }> = [];

  addEventListener(type: string, listener: (event: MessageEvent) => void) {
    if (type === "message") this.listeners.add(listener);
  }

  removeEventListener(type: string, listener: (event: MessageEvent) => void) {
    if (type === "message") this.listeners.delete(listener);
  }

  postMessage(data: unknown, targetOrigin: string) {
    this.posted.push({ data, targetOrigin });
  }

  dispatch(data: unknown, options: { origin?: string; source?: unknown } = {}) {
    const event = {
      data,
      origin: options.origin ?? this.location.origin,
      source: "source" in options ? options.source : this,
    } as MessageEvent;

    for (const listener of [...this.listeners]) listener(event);
  }
}

const fakeWindow = new FakeWindow();

(globalThis as { chrome?: unknown }).chrome = {
  runtime: {
    onMessage: {
      addListener(listener: RuntimeListener) {
        runtimeListeners.push(listener);
      },
    },
  },
};
(globalThis as { window?: unknown }).window = fakeWindow;

await import("./content");

const listener = runtimeListeners[0];
const clip = { title: "Reading", url: "https://example.com/post", selection: "quoted" };

function sendRequest(requestId = "request-1", payload: Record<string, unknown> = clip) {
  const responses: unknown[] = [];
  const result = listener(
    { kind: CLIP_REQUEST_KIND, requestId, clip: payload },
    { id: "test-extension" },
    (response) => responses.push(response),
  );
  return { responses, result };
}

function resultMessage(requestId: string, handled: boolean) {
  return { source: APP_MESSAGE_SOURCE, kind: CLIP_RESULT_KIND, requestId, handled };
}

beforeEach(() => {
  fakeWindow.listeners.clear();
  fakeWindow.posted.length = 0;
});

test("forwards the request to the page and resolves handled true", () => {
  const { responses, result } = sendRequest("req-ack");

  expect(result).toBe(true);
  expect(fakeWindow.posted).toEqual([
    {
      data: {
        source: EXTENSION_MESSAGE_SOURCE,
        kind: CLIP_REQUEST_KIND,
        requestId: "req-ack",
        clip,
      },
      targetOrigin: fakeWindow.location.origin,
    },
  ]);
  expect(responses).toEqual([]);
  expect(fakeWindow.listeners.size).toBe(1);

  fakeWindow.dispatch(resultMessage("req-ack", true));

  expect(responses).toEqual([{ handled: true }]);
  expect(fakeWindow.listeners.size).toBe(0);
});

test("passes a handled false answer back to the extension", () => {
  const { responses, result } = sendRequest("req-unhandled");

  expect(result).toBe(true);

  fakeWindow.dispatch(resultMessage("req-unhandled", false));

  expect(responses).toEqual([{ handled: false }]);
  expect(fakeWindow.listeners.size).toBe(0);
});

test("ignores chrome messages that are not clip requests", () => {
  const responses: unknown[] = [];
  const result = listener({ kind: "other-message" }, {}, (response) => responses.push(response));

  expect(result).toBeUndefined();
  expect(fakeWindow.posted).toEqual([]);
  expect(responses).toEqual([]);
});

test("ignores page results from the wrong source, origin, or request id", () => {
  const { responses, result } = sendRequest("req-check");

  expect(result).toBe(true);

  fakeWindow.dispatch(resultMessage("req-check", true), { source: "another-window" });
  fakeWindow.dispatch(resultMessage("req-check", true), { origin: "https://evil.example" });
  fakeWindow.dispatch(resultMessage("other", true));
  fakeWindow.dispatch({ ...resultMessage("req-check", true), source: "other-source" });
  expect(responses).toEqual([]);

  fakeWindow.dispatch(resultMessage("req-check", true));
  expect(responses).toEqual([{ handled: true }]);
  expect(fakeWindow.listeners.size).toBe(0);
});

test("answers once even if the page posts a duplicate result", () => {
  const { responses } = sendRequest("req-dup");

  fakeWindow.dispatch(resultMessage("req-dup", false));
  fakeWindow.dispatch(resultMessage("req-dup", true));

  expect(responses).toEqual([{ handled: false }]);
});

test("keeps concurrent requests separate by request id", () => {
  const first = sendRequest("req-a");
  const second = sendRequest("req-b");

  expect(fakeWindow.listeners.size).toBe(2);

  fakeWindow.dispatch(resultMessage("req-b", true));
  expect(first.responses).toEqual([]);
  expect(second.responses).toEqual([{ handled: true }]);

  fakeWindow.dispatch(resultMessage("req-a", false));
  expect(first.responses).toEqual([{ handled: false }]);
  expect(fakeWindow.listeners.size).toBe(0);
});

test("content script timeout matches the shared protocol timeout", async () => {
  const source = await Bun.file(new URL("./content.ts", import.meta.url)).text();
  const timeout = source.match(/const RESULT_TIMEOUT_MS\s*=\s*(\d+)\s*;/)?.[1];

  expect(timeout).toBe(String(CLIP_RESULT_TIMEOUT_MS));
});

test("ignores clip requests with overlong or empty request ids", () => {
  const longId = "a".repeat(10_000);
  const long = sendRequest(longId);
  const empty = sendRequest("   ");

  expect(long.result).toBeUndefined();
  expect(empty.result).toBeUndefined();
  expect(fakeWindow.posted).toEqual([]);
  expect(long.responses).toEqual([]);
  expect(empty.responses).toEqual([]);

  const maxLengthId = "a".repeat(128);
  const accepted = sendRequest(maxLengthId);

  expect(accepted.result).toBe(true);
  expect(fakeWindow.posted).toHaveLength(1);
  expect(fakeWindow.posted[0].data).toMatchObject({ requestId: maxLengthId });
  fakeWindow.dispatch(resultMessage(maxLengthId, true));
  expect(accepted.responses).toEqual([{ handled: true }]);
});

test("forwards extraction fields and drops malformed optional fields", () => {
  const rich = {
    ...clip,
    content: "# Hello\n\nBody",
    author: "Jane",
    published: "2024-05-06T12:00:00Z",
    site: "Example",
    domain: "example.com",
    description: "A description",
    language: "en",
    wordCount: 42,
    clippedAt: "2026-12-24T10:00:00.000Z",
    extractorType: "article",
    extra: "dropped",
  };

  sendRequest("req-rich", rich);

  expect(fakeWindow.posted).toEqual([
    {
      data: {
        source: EXTENSION_MESSAGE_SOURCE,
        kind: CLIP_REQUEST_KIND,
        requestId: "req-rich",
        clip: {
          title: clip.title,
          url: clip.url,
          selection: clip.selection,
          content: rich.content,
          author: rich.author,
          published: rich.published,
          site: rich.site,
          domain: rich.domain,
          description: rich.description,
          language: rich.language,
          wordCount: rich.wordCount,
          clippedAt: rich.clippedAt,
          extractorType: rich.extractorType,
        },
      },
      targetOrigin: fakeWindow.location.origin,
    },
  ]);

  sendRequest("req-invalid", {
    ...clip,
    content: 123,
    author: null,
    site: 5,
    wordCount: "42",
    clippedAt: {},
    extractorType: 7,
  });

  expect(fakeWindow.posted[1].data).toEqual({
    source: EXTENSION_MESSAGE_SOURCE,
    kind: CLIP_REQUEST_KIND,
    requestId: "req-invalid",
    clip,
  });
});

test("answers handled false when the page never replies", async () => {
  const { responses, result } = sendRequest("req-timeout");

  expect(result).toBe(true);
  expect(fakeWindow.listeners.size).toBe(1);

  await new Promise((resolve) => setTimeout(resolve, CLIP_RESULT_TIMEOUT_MS + 50));

  expect(responses).toEqual([{ handled: false }]);
  expect(fakeWindow.listeners.size).toBe(0);

  fakeWindow.dispatch(resultMessage("req-timeout", true));
  expect(responses).toEqual([{ handled: false }]);
});
