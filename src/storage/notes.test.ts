import { beforeEach, expect, mock, test } from "bun:test";
import fixture from "@/storage/fixtures/legacy-sec-v2.json";

const title = { innerText: "" };
(globalThis as { document?: unknown }).document = {
  head: { querySelector: () => title, appendChild: () => {} },
  createElement: () => title,
};

let privateKey: string | null = fixture.privateKey;

const fakeSm = {
  decryptDataForCurrentUser: async (sec: unknown) => {
    if (typeof sec === "string" && sec.startsWith("sealed:")) {
      return JSON.parse(Buffer.from(sec.slice("sealed:".length), "base64").toString("utf8"));
    }

    if (sec && typeof sec === "object" && "content" in sec) {
      return sec;
    }

    if (typeof sec === "string" && sec.includes("aes-gcm-self-ssm-v2")) {
      throw new Error("Unsupported encryption type or incorrect version");
    }

    return { content: "v3 content" };
  },
  encryptDataForCurrentUser: async (data: unknown) =>
    `sealed:${Buffer.from(JSON.stringify(data), "utf8").toString("base64")}`,
};

const defaultGet = async () => ({ result: null, unsubscribe: () => {} });

const fakeDb: {
  map: () => Promise<{ results: unknown[] }>;
  get: (
    id: string,
    callback?: (node: unknown) => void,
  ) => Promise<{ result: unknown; unsubscribe: () => void }>;
  put: (value: Record<string, unknown>, id?: string) => Promise<string>;
  remove: (id: string) => Promise<void>;
} = {
  map: async () => ({ results: [] }),
  get: defaultGet,
  put: async () => "",
  remove: async () => {},
};

mock.module("@/storage/db", () => ({ db: () => fakeDb, sm: () => fakeSm }));
const fakeUser: { id: string | null; state: "authenticated" } = {
  id: fixture.address,
  state: "authenticated",
};
mock.module("@/storage/user", () => ({
  user: fakeUser,
  getPrivateKey: () => privateKey,
}));
mock.module("@/storage/tabGroups", () => ({ openNote: () => {} }));
mock.module("@/components/commands/state", () => ({ PRIORITY: { regular: 0 } }));
mock.module("~icons/carbon/search", () => ({ default: () => null }));
mock.module("~icons/carbon/document", () => ({ default: () => null }));
mock.module("~icons/carbon/code", () => ({ default: () => null }));

const vue = await import("vue");
mock.module("vue", () => ({ ...vue, onBeforeUnmount: () => {} }));

const {
  unwrapNote,
  useNote,
  update: updateNote,
  delete: deleteNote,
  LegacyKeyRequiredError,
  forgetLegacyKey,
} = await import("@/storage/notes");

beforeEach(() => {
  fakeUser.id = fixture.address;
  fakeDb.map = async () => ({ results: [] });
  fakeDb.get = defaultGet;
  fakeDb.put = async () => "";
  fakeDb.remove = async () => {};
});

function noteNode(id: string, owner = fixture.address) {
  return {
    id,
    value: {
      name: "A note",
      type: "note",
      owner,
      created_at: 100,
      updated_at: 100,
      meta: {},
      pinned: false,
      version: 1,
      content: "old",
      sec: { content: "old" },
    },
  };
}

function node(sec: unknown) {
  return {
    id: "0xabc:note-1",
    value: { name: "A note", type: "note", owner: fixture.address, sec, content: "old" },
  };
}

test("unwrapNote falls back to the v2 reader", async () => {
  forgetLegacyKey();
  privateKey = fixture.privateKey;
  const result = await unwrapNote(node(fixture.sec) as never);

  expect(result.value.content).toBe("hello legacy");
  expect(result.value.sec).toEqual(fixture.plaintext);
});

test("unwrapNote rejects with a clear error when no key is held", async () => {
  forgetLegacyKey();
  privateKey = null;

  expect(unwrapNote(node(fixture.sec) as never)).rejects.toBeInstanceOf(LegacyKeyRequiredError);
});

test("unwrapNote uses the native reader for v3 fields", async () => {
  forgetLegacyKey();
  privateKey = null;
  const result = await unwrapNote(node('{"type":"aes-gcm-self-ssm-v3"}') as never);

  expect(result.value.content).toBe("v3 content");
});

test("useNote keeps the tab open on an initial null from db.get", async () => {
  let removed = false;

  fakeDb.get = async (_id, callback) => {
    callback?.(null);
    return { result: null, unsubscribe: () => {} };
  };

  const view = await useNote("0xabc:note-1", () => {
    removed = true;
  });

  expect(view.note.value).toBeUndefined();
  expect(view.error.value).toBeNull();
  expect(removed).toBe(false);
});

function memoryNoteDb(initial: ReturnType<typeof noteNode>) {
  const store = new Map<string, ReturnType<typeof noteNode>>([[initial.id, initial]]);
  const puts: Array<{ id?: string; value: Record<string, unknown> }> = [];
  const removes: string[] = [];

  fakeDb.get = async (id: string) => {
    const existing = store.get(id);

    return {
      result: existing ? structuredClone(existing) : null,
      unsubscribe: () => {},
    };
  };
  fakeDb.put = async (value: Record<string, unknown>, id?: string) => {
    const key = id ?? "new-note";

    puts.push({ id, value: structuredClone(value) });
    store.set(key, {
      id: key,
      value: structuredClone(value) as ReturnType<typeof noteNode>["value"],
    });

    return key;
  };
  fakeDb.remove = async (id: string) => {
    removes.push(id);
    store.delete(id);
  };

  return { store, puts, removes };
}

test("update and delete reject another user's note without writing", async () => {
  const id = "0xabc:note-owned";
  const initial = noteNode(id);
  const { store, puts, removes } = memoryNoteDb(initial);
  const current = (await unwrapNote(initial as never)).value;

  fakeUser.id = `0x${"33".repeat(20)}`;

  await expect(updateNote(id, current)).rejects.toThrow("not allowed to update this note");
  await expect(deleteNote(id)).rejects.toThrow("not allowed to delete this note");

  expect(puts).toEqual([]);
  expect(removes).toEqual([]);
  expect(store.get(id)?.value.content).toBe("old");
});

test("update and delete require a logged in user and an existing note", async () => {
  const id = "0xabc:note-existing";
  const initial = noteNode(id);
  const { puts, removes } = memoryNoteDb(initial);
  const current = (await unwrapNote(initial as never)).value;

  fakeUser.id = null;

  await expect(updateNote(id, current)).rejects.toThrow("user not logged in");
  await expect(deleteNote(id)).rejects.toThrow("user not logged in");

  fakeUser.id = fixture.address;

  await expect(updateNote("missing", current)).rejects.toThrow("note not found");
  await expect(deleteNote("missing")).rejects.toThrow("note not found");
  expect(puts).toEqual([]);
  expect(removes).toEqual([]);
});

test("owner update preserves immutable fields and delete removes the note", async () => {
  const id = "0xabc:note-mine";
  const initial = noteNode(id);
  const { store, puts, removes } = memoryNoteDb(initial);
  const current = (await unwrapNote(initial as never)).value;
  const updated = await updateNote(id, {
    ...current,
    name: "Renamed",
    content: "new content",
    owner: `0x${"44".repeat(20)}`,
    created_at: 1,
    updated_at: 1,
    type: "code",
    version: 99,
    sec: { content: "new content" },
  } as never);

  expect(updated.value.name).toBe("Renamed");
  expect(updated.value.content).toBe("new content");
  expect(updated.value.owner).toBe(fixture.address);
  expect(updated.value.created_at).toBe(100);
  expect(updated.value.type).toBe("note");
  expect(updated.value.version).toBe(1);
  expect(updated.value.updated_at).toBeGreaterThanOrEqual(100);

  expect(puts).toHaveLength(1);
  const stored = puts[0].value;

  expect(stored.owner).toBe(fixture.address);
  expect(stored.created_at).toBe(100);
  expect(stored.type).toBe("note");
  expect(stored.version).toBe(1);
  expect(JSON.stringify(stored)).not.toContain("new content");
  expect(store.get(id)?.value.name).toBe("Renamed");

  await deleteNote(id);

  expect(removes).toEqual([id]);
  expect(store.has(id)).toBe(false);
});

test("startNotes returns cleanup that unsubscribes and ignores stale sync results", async () => {
  let unsubscribed = false;
  let mapCallback: ((event: unknown) => void) | undefined;
  let resolveList: ((value: { results: unknown[] }) => void) | undefined;
  let listQueries = 0;

  fakeDb.map = (async (...args: unknown[]) => {
    const callback = args.find((arg) => typeof arg === "function") as
      | ((event: unknown) => void)
      | undefined;

    if (callback) {
      mapCallback = callback;
      callback({ action: "initial" });

      return {
        results: [],
        unsubscribe: () => {
          unsubscribed = true;
        },
      };
    }

    listQueries++;

    return await new Promise((resolve) => {
      resolveList = resolve as (value: { results: unknown[] }) => void;
    });
  }) as typeof fakeDb.map;

  const { startNotes, notes } = await import("@/storage/notes");
  const stop = await startNotes(fixture.address, (await import("vue")).ref(true));

  for (let index = 0; index < 4; index++) {
    await Promise.resolve();
  }

  expect(typeof stop).toBe("function");
  expect(listQueries).toBe(0);

  mapCallback?.({ action: "updated" });
  for (let index = 0; index < 4; index++) {
    await Promise.resolve();
  }

  expect(listQueries).toBe(1);

  stop?.();
  expect(unsubscribed).toBe(true);

  mapCallback?.({ action: "updated" });
  resolveList?.({
    results: [
      {
        id: "0xabc:stale-note",
        value: { type: "note", name: "Stale", owner: fixture.address, sec: {} },
      },
    ],
  });

  for (let index = 0; index < 4; index++) {
    await Promise.resolve();
  }

  expect(listQueries).toBe(1);
  expect(notes.value.notes).toEqual([]);
  expect(notes.value.index.size).toBe(0);
});
