import { beforeEach, expect, test } from "bun:test";
import { APP_TAB_PATTERNS, CLIP_REQUEST_KIND } from "./clip-protocol";

type ClickListener = (tab: chrome.tabs.Tab) => unknown;

interface InjectedScript {
  target: { tabId: number };
  func: () => unknown;
}

interface SentClipRequest {
  kind: string;
  requestId: string;
  clip: { title: string; url: string; selection: string };
}

const clickedListeners: ClickListener[] = [];
const executeScriptCalls: InjectedScript[] = [];
const queryCalls: Array<{ url: string[] }> = [];
const sendMessageCalls: Array<{ tabId: number; message: SentClipRequest }> = [];

let executeScriptHandler: (
  injection: InjectedScript,
) => Promise<Array<{ result?: unknown }>> = async () => [{ result: "selected text" }];
let queryHandler: (query: { url: string[] }) => Promise<chrome.tabs.Tab[]> = async () => [
  appTab(10),
];
let sendMessageHandler: (
  tabId: number,
  message: SentClipRequest,
) => Promise<unknown> = async () => ({
  handled: true,
});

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
      return executeScriptHandler(injection);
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
  executeScriptHandler = async () => [{ result: "selected text" }];
  queryHandler = async () => [appTab(10)];
  sendMessageHandler = async () => ({ handled: true });
});

test("registers one click listener and sends a clip request to an app tab", async () => {
  expect(clickedListeners).toHaveLength(1);

  let injectionResult: unknown;
  const previousWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    getSelection: () => ({ toString: () => "quoted passage" }),
  };
  try {
    await click(clipTab({ id: 5, title: "Reading", url: "https://example.com/post" }));
    injectionResult = executeScriptCalls[0].func();
  } finally {
    if (previousWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = previousWindow;
  }

  expect(injectionResult).toBe("quoted passage");
  expect(executeScriptCalls).toHaveLength(1);
  expect(executeScriptCalls[0].target).toEqual({ tabId: 5 });
  expect(queryCalls).toEqual([{ url: [...APP_TAB_PATTERNS] }]);
  expect(sendMessageCalls).toHaveLength(1);
  expect(sendMessageCalls[0].tabId).toBe(10);
  expect(sendMessageCalls[0].message).toEqual({
    kind: CLIP_REQUEST_KIND,
    requestId: expect.any(String),
    clip: {
      title: "Reading",
      url: "https://example.com/post",
      selection: "selected text",
    },
  });
  expect(sendMessageCalls[0].message.requestId.length).toBeGreaterThan(0);
});

test("continues with an empty selection when selection scripting fails", async () => {
  executeScriptHandler = async () => {
    throw new Error("Cannot access contents of the page");
  };

  await click(clipTab({ id: 6, title: "Locked", url: "https://example.com/locked" }));

  expect(sendMessageCalls).toHaveLength(1);
  expect(sendMessageCalls[0].message.clip).toEqual({
    title: "Locked",
    url: "https://example.com/locked",
    selection: "",
  });
});

test("treats a missing or non-string selection result as empty", async () => {
  executeScriptHandler = async () => [{ result: null }];
  await click(clipTab());

  executeScriptHandler = async () => [];
  await click(clipTab());

  expect(sendMessageCalls.map((call) => call.message.clip.selection)).toEqual(["", ""]);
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
  expect(executeScriptCalls).toHaveLength(1);
  expect(queryCalls).toHaveLength(1);
  expect(sendMessageCalls).toHaveLength(1);

  resolveSend({ handled: true });
  await firstClick;

  sendMessageHandler = async () => ({ handled: true });
  await click(clipTab({ id: 11, url: "https://example.org/first" }));
  expect(executeScriptCalls).toHaveLength(2);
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

  expect(executeScriptCalls.map((call) => call.target.tabId)).toEqual([11, 12]);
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
