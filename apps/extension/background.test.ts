import { beforeEach, expect, test } from "bun:test";
import { EXTRACTION_RESULT_KEY, EXTRACTOR_FILE } from "./clip-payload";
import { APP_TAB_PATTERNS, CLIP_REQUEST_KIND, type ClipPayload } from "./clip-protocol";

type ClickListener = (tab: chrome.tabs.Tab) => unknown;

interface InjectedScript {
  target: { tabId: number };
  func?: (...args: unknown[]) => unknown;
  files?: string[];
  args?: unknown[];
}

interface SentClipRequest {
  kind: string;
  requestId: string;
  clip: ClipPayload;
}

const clickedListeners: ClickListener[] = [];
const executeScriptCalls: InjectedScript[] = [];
const queryCalls: Array<{ url: string[] }> = [];
const sendMessageCalls: Array<{ tabId: number; message: SentClipRequest }> = [];

let executeScriptHandler:
  | ((injection: InjectedScript) => Promise<Array<{ result?: unknown }>>)
  | undefined;
let extractionResult: unknown = null;
let selectionResult: unknown = "selected text";
let filesError: Error | null = null;
let extractionReadError: Error | null = null;
let selectionError: Error | null = null;
let queryHandler: (query: { url: string[] }) => Promise<chrome.tabs.Tab[]> = async () => [
  appTab(10),
];
let sendMessageHandler: (
  tabId: number,
  message: SentClipRequest,
) => Promise<unknown> = async () => ({
  handled: true,
});

async function defaultExecuteScriptHandler(
  injection: InjectedScript,
): Promise<Array<{ result?: unknown }>> {
  if (injection.files) {
    if (filesError) throw filesError;

    return [];
  }

  if (injection.args !== undefined) {
    if (extractionReadError) throw extractionReadError;

    return [{ result: extractionResult }];
  }

  if (selectionError) throw selectionError;

  return [{ result: selectionResult }];
}

const fakeChrome = {
  action: {
    onClicked: {
      addListener(listener: ClickListener) {
        clickedListeners.push(listener);
      },
    },
  },
  scripting: {
    executeScript(injection: InjectedScript) {
      executeScriptCalls.push(injection);
      return (executeScriptHandler ?? defaultExecuteScriptHandler)(injection);
    },
  },
  tabs: {
    query(query: { url: string[] }) {
      queryCalls.push(query);
      return queryHandler(query);
    },
    sendMessage(tabId: number, message: SentClipRequest) {
      sendMessageCalls.push({ tabId, message });
      return sendMessageHandler(tabId, message);
    },
  },
};

(globalThis as { chrome?: unknown }).chrome = fakeChrome;

await import("./background");

function clipTab(overrides: Partial<chrome.tabs.Tab> = {}): chrome.tabs.Tab {
  return {
    id: 1,
    title: "Source page",
    url: "https://example.com/article",
    ...overrides,
  } as chrome.tabs.Tab;
}

function appTab(id: number, lastAccessed?: number): chrome.tabs.Tab {
  const tab: Record<string, unknown> = { id, url: "https://notesx2.test/", title: "NOTESx2" };
  if (lastAccessed !== undefined) tab.lastAccessed = lastAccessed;
  return tab as unknown as chrome.tabs.Tab;
}

function richExtraction() {
  return {
    title: "Article Title",
    url: "https://example.com/post",
    selection: "quoted passage",
    content: "# Article Title\n\nBody text.",
    author: "Jane Doe",
    published: "2024-05-06T12:00:00Z",
    site: "Example",
    domain: "example.com",
    description: "A description",
    language: "en",
    wordCount: 42,
    clippedAt: "2026-12-24T10:00:00.000Z",
    extractorType: "article",
  };
}

async function click(tab: chrome.tabs.Tab): Promise<void> {
  await Promise.resolve(clickedListeners[0](tab));
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  throw new Error("condition was not met");
}

beforeEach(() => {
  executeScriptCalls.length = 0;
  queryCalls.length = 0;
  sendMessageCalls.length = 0;
  executeScriptHandler = undefined;
  extractionResult = null;
  selectionResult = "selected text";
  filesError = null;
  extractionReadError = null;
  selectionError = null;
  queryHandler = async () => [appTab(10)];
  sendMessageHandler = async () => ({ handled: true });
  delete (globalThis as Record<string, unknown>)[EXTRACTION_RESULT_KEY];
});

test("registers one click listener and sends an extracted clip to an app tab", async () => {
  expect(clickedListeners).toHaveLength(1);
  extractionResult = richExtraction();

  await click(clipTab({ id: 5, title: "Reading", url: "https://example.com/post" }));

  expect(executeScriptCalls).toHaveLength(2);
  expect(executeScriptCalls[0]).toEqual({
    target: { tabId: 5 },
    files: [EXTRACTOR_FILE],
  });
  expect(executeScriptCalls[1].target).toEqual({ tabId: 5 });
  expect(typeof executeScriptCalls[1].func).toBe("function");
  expect(executeScriptCalls[1].args).toEqual([EXTRACTION_RESULT_KEY]);
  expect(queryCalls).toEqual([{ url: [...APP_TAB_PATTERNS] }]);
  expect(sendMessageCalls).toHaveLength(1);
  expect(sendMessageCalls[0].tabId).toBe(10);
  expect(sendMessageCalls[0].message).toEqual({
    kind: CLIP_REQUEST_KIND,
    requestId: expect.any(String),
    clip: richExtraction(),
  });
  expect(sendMessageCalls[0].message.requestId.length).toBeGreaterThan(0);
});

test("falls back to a link-only clip when extraction returns no payload", async () => {
  extractionResult = null;

  await click(clipTab({ id: 5, title: "Reading", url: "https://example.com/post" }));

  expect(executeScriptCalls).toHaveLength(3);
  expect(executeScriptCalls[2].args).toBeUndefined();
  expect(sendMessageCalls[0].message.clip).toEqual({
    title: "Reading",
    url: "https://example.com/post",
    selection: "selected text",
  });
  expect(Object.keys(sendMessageCalls[0].message.clip).sort()).toEqual([
    "selection",
    "title",
    "url",
  ]);
});

test("falls back to a link-only clip when extracted content is empty or has no words", async () => {
  for (const extraction of [
    { ...richExtraction(), content: "   \n\t" },
    { ...richExtraction(), content: "", wordCount: 0 },
    { ...richExtraction(), content: "# Heading", wordCount: 0 },
  ]) {
    extractionResult = extraction;

    await click(clipTab({ id: 5, title: "Reading", url: "https://example.com/post" }));
  }

  expect(sendMessageCalls).toHaveLength(3);
  for (const call of sendMessageCalls) {
    expect(call.message.clip).toEqual({
      title: "Reading",
      url: "https://example.com/post",
      selection: "quoted passage",
    });
  }
});

test("uses the selection from a failed extractor without reading it again", async () => {
  extractionResult = {
    title: "Page",
    url: "https://example.com/post",
    selection: "selected before extraction failed",
  };

  await click(clipTab({ id: 5, title: "Reading", url: "https://example.com/post" }));

  expect(executeScriptCalls).toHaveLength(2);
  expect(sendMessageCalls[0].message.clip).toEqual({
    title: "Reading",
    url: "https://example.com/post",
    selection: "selected before extraction failed",
  });
});

test("reads and clears the injected extraction result from the page", async () => {
  const rich = richExtraction();
  (globalThis as Record<string, unknown>)[EXTRACTION_RESULT_KEY] = rich;
  executeScriptHandler = async (injection) => {
    if (injection.files) return [];
    if (injection.args !== undefined && injection.func) {
      return [{ result: injection.func(...injection.args) }];
    }

    return [{ result: "should not be read" }];
  };

  await click(clipTab({ id: 5, title: "Reading", url: "https://example.com/post" }));

  expect(EXTRACTION_RESULT_KEY in globalThis).toBe(false);
  expect(executeScriptCalls).toHaveLength(2);
  expect(sendMessageCalls[0].message.clip).toEqual(richExtraction());
});

test("continues with an empty selection when extraction and selection scripting fail", async () => {
  filesError = new Error("Cannot access contents of the page");
  selectionError = new Error("Cannot access contents of the page");

  await click(clipTab({ id: 6, title: "Locked", url: "https://example.com/locked" }));

  expect(executeScriptCalls).toHaveLength(2);
  expect(sendMessageCalls).toHaveLength(1);
  expect(sendMessageCalls[0].message.clip).toEqual({
    title: "Locked",
    url: "https://example.com/locked",
    selection: "",
  });
});

test("treats a missing or non-string selection result as empty", async () => {
  selectionResult = null;
  await click(clipTab());
  selectionResult = 42;
  await click(clipTab());

  executeScriptHandler = async (injection) => {
    if (injection.files) return [];
    if (injection.args !== undefined) return [{ result: null }];

    return [];
  };
  await click(clipTab());

  expect(sendMessageCalls.map((call) => call.message.clip.selection)).toEqual(["", "", ""]);
});

test("uses an empty title when the tab has none", async () => {
  await click(clipTab({ title: undefined }));

  expect(sendMessageCalls[0].message.clip.title).toBe("");
});

test("ignores tabs without an id or with a non-http(s) or restricted URL", async () => {
  const skipped = [
    clipTab({ id: undefined }),
    clipTab({ id: -1 }),
    clipTab({ url: "chrome://extensions/" }),
    clipTab({ url: "file:///Users/me/notes.md" }),
    clipTab({ url: "chrome-extension://abcdefghijklmnop/apps/extension/index.html" }),
    clipTab({ url: "about:blank" }),
    clipTab({ url: "https://chromewebstore.google.com/detail/example" }),
    clipTab({ url: "https://chrome.google.com/webstore/detail/example" }),
    clipTab({ url: "not a url" }),
  ];

  for (const tab of skipped) await click(tab);

  expect(executeScriptCalls).toEqual([]);
  expect(queryCalls).toEqual([]);
  expect(sendMessageCalls).toEqual([]);
});

test("sends to app tabs sequentially and stops at the first handled response", async () => {
  queryHandler = async () => [appTab(1), appTab(2), appTab(3), appTab(4)];
  const events: string[] = [];
  sendMessageHandler = async (tabId) => {
    events.push(`start:${tabId}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
    events.push(`end:${tabId}`);
    if (tabId === 1) throw new Error("Receiving end does not exist");
    if (tabId === 2) return { handled: false };
    return { handled: true };
  };

  await click(clipTab({ title: "Reading", url: "https://example.com/post" }));

  expect(sendMessageCalls.map((call) => call.tabId)).toEqual([1, 2, 3]);
  expect(events).toEqual(["start:1", "end:1", "start:2", "end:2", "start:3", "end:3"]);
  expect(new Set(sendMessageCalls.map((call) => call.message.requestId)).size).toBe(1);
  for (const call of sendMessageCalls) {
    expect(call.message).toEqual({
      kind: CLIP_REQUEST_KIND,
      requestId: expect.any(String),
      clip: {
        title: "Reading",
        url: "https://example.com/post",
        selection: "selected text",
      },
    });
  }
});

test("prefers the most recently accessed app tab when lastAccessed is available", async () => {
  queryHandler = async () => [appTab(1, 100), appTab(2, 300), appTab(3, 200)];
  sendMessageHandler = async () => ({ handled: false });

  await click(clipTab());

  expect(sendMessageCalls.map((call) => call.tabId)).toEqual([2, 3, 1]);
});

test("never sends more than one message to the same tab in a single click", async () => {
  queryHandler = async () => [appTab(7), appTab(7), appTab(8), appTab(8)];
  sendMessageHandler = async () => ({ handled: false });

  await click(clipTab());

  expect(sendMessageCalls.map((call) => call.tabId)).toEqual([7, 8]);
});

test("ignores a repeated click on the same tab while it is still dispatching", async () => {
  queryHandler = async () => [appTab(1)];
  let resolveSend!: (value: unknown) => void;
  sendMessageHandler = () =>
    new Promise((resolve) => {
      resolveSend = resolve;
    });

  const firstClick = click(clipTab({ id: 11, url: "https://example.org/first" }));
  await waitFor(() => sendMessageCalls.length === 1);

  await click(clipTab({ id: 11, url: "https://example.org/first" }));
  expect(executeScriptCalls).toHaveLength(3);
  expect(queryCalls).toHaveLength(1);
  expect(sendMessageCalls).toHaveLength(1);

  resolveSend({ handled: true });
  await firstClick;

  sendMessageHandler = async () => ({ handled: true });
  await click(clipTab({ id: 11, url: "https://example.org/first" }));
  expect(executeScriptCalls).toHaveLength(6);
  expect(queryCalls).toHaveLength(2);
  expect(sendMessageCalls).toHaveLength(2);
});

test("lets concurrent clicks on different tabs both dispatch", async () => {
  queryHandler = async () => [appTab(1)];
  const resolvers: Array<(value: unknown) => void> = [];
  sendMessageHandler = () =>
    new Promise((resolve) => {
      resolvers.push(resolve);
    });

  const firstClick = click(clipTab({ id: 11, url: "https://example.com/one" }));
  await waitFor(() => sendMessageCalls.length === 1);
  const secondClick = click(clipTab({ id: 12, url: "https://example.com/two" }));
  await waitFor(() => sendMessageCalls.length === 2);

  expect(executeScriptCalls.filter((call) => call.files).map((call) => call.target.tabId)).toEqual([
    11, 12,
  ]);
  expect(queryCalls).toHaveLength(2);
  expect(new Set(sendMessageCalls.map((call) => call.message.requestId)).size).toBe(2);

  resolvers[0]({ handled: true });
  resolvers[1]({ handled: true });
  await Promise.all([firstClick, secondClick]);
});

test("saves nothing when no app tab answers", async () => {
  queryHandler = async () => [appTab(1), appTab(2)];
  sendMessageHandler = async () => {
    throw new Error("Receiving end does not exist");
  };

  await click(clipTab());

  expect(sendMessageCalls.map((call) => call.tabId)).toEqual([1, 2]);
});

test("tries every app tab when they all answer handled false", async () => {
  queryHandler = async () => [appTab(1), appTab(2), appTab(3)];
  sendMessageHandler = async () => ({ handled: false });

  await click(clipTab());

  expect(sendMessageCalls.map((call) => call.tabId)).toEqual([1, 2, 3]);
});
