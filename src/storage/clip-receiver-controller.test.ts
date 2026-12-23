import { expect, test } from "bun:test";
import {
  createClipReceiverController,
  type ClipResultMessage,
} from "@/storage/clip-receiver-controller";

const origin = "https://notes.example";
const fakeWindow = { name: "window" };
const clip = {
  title: "Clip title",
  url: "https://example.com/page",
  selection: "selected text",
};

function validEvent(requestId = "req-1") {
  return {
    source: fakeWindow,
    origin,
    data: {
      source: "notesx2-extension",
      kind: "notesx2-clip-request",
      requestId,
      clip,
    },
  };
}

interface SetupOptions {
  authenticated?: boolean;
  createClip?: (payload: typeof clip) => Promise<unknown>;
  maxSeen?: number;
}

function setup(options: SetupOptions = {}) {
  const acks: Array<{ message: ClipResultMessage; targetOrigin: string }> = [];
  const calls: Array<typeof clip> = [];
  const errors: unknown[] = [];
  let authenticated = options.authenticated ?? true;
  const createClip =
    options.createClip ??
    (async () => {
      return;
    });
  const controller = createClipReceiverController({
    source: fakeWindow,
    origin,
    isAuthenticated: () => authenticated,
    postMessage: (message, targetOrigin) => {
      acks.push({ message, targetOrigin });
    },
    createClip: (received) => {
      calls.push(received);

      return createClip(received);
    },
    onError: (error) => {
      errors.push(error);
    },
    maxSeen: options.maxSeen,
  });

  return {
    controller,
    acks,
    calls,
    errors,
    setAuthenticated(value: boolean) {
      authenticated = value;
    },
  };
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

test("acks immediately before createClip settles", async () => {
  let resolveCreate: (() => void) | undefined;
  const saving = new Promise<void>((resolve) => {
    resolveCreate = resolve;
  });
  const h = setup({ createClip: () => saving });

  h.controller.handleMessage(validEvent("req-slow"));

  expect(h.acks).toEqual([
    {
      message: {
        source: "notesx2-app",
        kind: "notesx2-clip-result",
        requestId: "req-slow",
        handled: true,
      },
      targetOrigin: origin,
    },
  ]);
  expect(h.calls).toEqual([clip]);
  expect(h.errors).toEqual([]);

  resolveCreate?.();
  await settle();
});

test("createClip failures are caught and do not post another ack", async () => {
  const failure = new Error("disk full");
  const h = setup({
    createClip: async () => {
      throw failure;
    },
  });

  h.controller.handleMessage(validEvent("req-fail"));
  await settle();

  expect(h.acks).toHaveLength(1);
  expect(h.acks[0].message).toMatchObject({
    requestId: "req-fail",
    handled: true,
  });
  expect(h.errors).toEqual([failure]);
});

test("synchronous createClip errors are caught after the ack", () => {
  const failure = new Error("sync failure");
  const h = setup({
    createClip: () => {
      throw failure;
    },
  });

  h.controller.handleMessage(validEvent("req-sync"));

  expect(h.acks).toHaveLength(1);
  expect(h.errors).toEqual([failure]);
});

test("duplicate requestIds ack again without saving twice", async () => {
  const h = setup();

  h.controller.handleMessage(validEvent("req-dup"));
  h.controller.handleMessage(validEvent("req-dup"));
  await settle();

  expect(h.calls).toHaveLength(1);
  expect(h.acks).toHaveLength(2);
  expect(h.acks.map((item) => item.message)).toEqual([
    {
      source: "notesx2-app",
      kind: "notesx2-clip-result",
      requestId: "req-dup",
      handled: true,
    },
    {
      source: "notesx2-app",
      kind: "notesx2-clip-result",
      requestId: "req-dup",
      handled: true,
    },
  ]);
});

test("remembered requestIds are bounded", async () => {
  const h = setup({ maxSeen: 2 });

  for (const requestId of ["a", "b", "c", "a"]) {
    h.controller.handleMessage(validEvent(requestId));
  }
  await settle();

  expect(h.calls).toHaveLength(4);
  expect(h.acks.map((item) => item.message.requestId)).toEqual(["a", "b", "c", "a"]);
});

test("a logged-out receiver does not ack or save and does not remember the request", async () => {
  const h = setup({ authenticated: false });

  h.controller.handleMessage(validEvent("req-out"));
  await settle();

  expect(h.acks).toEqual([]);
  expect(h.calls).toEqual([]);

  h.setAuthenticated(true);
  h.controller.handleMessage(validEvent("req-out"));
  await settle();

  expect(h.acks).toHaveLength(1);
  expect(h.calls).toEqual([clip]);
});

test("ignores invalid payloads and wrong event source or origin", async () => {
  const h = setup();
  const base = validEvent("req-1");
  const invalidEvents = [
    { ...base, source: { name: "other" } },
    { ...base, origin: "https://evil.example" },
    { ...base, data: { ...base.data, source: "notesx2-app" } },
    { ...base, data: { ...base.data, kind: "notesx2-clip-result" } },
    { ...base, data: { ...base.data, requestId: "" } },
    { ...base, data: { ...base.data, requestId: "   " } },
    { ...base, data: { ...base.data, clip: { ...clip, title: undefined as never } } },
    { ...base, data: { ...base.data, clip: { ...clip, url: "javascript:alert(1)" } } },
    { ...base, data: { ...base.data, clip: { ...clip, selection: 42 as never } } },
  ];

  for (const event of invalidEvents) {
    h.controller.handleMessage(event);
  }
  await settle();

  expect(h.acks).toEqual([]);
  expect(h.calls).toEqual([]);

  h.controller.handleMessage(base);
  await settle();

  expect(h.acks).toHaveLength(1);
  expect(h.calls).toEqual([clip]);
});
