import { beforeEach, describe, expect, mock, test } from "bun:test";
import fixture from "@/storage/fixtures/legacy-sec-v2.json";
import type { NodeObject, QueryOptions } from "genosdb";

const address = fixture.address;
const CLIP_URL = "https://example.com/articles/one?token=abc#section";
const SELECTION = "A private highlighted passage";

const EMPTY_METADATA = {
  content: "",
  author: "",
  published: "",
  site: "",
  domain: "",
  description: "",
  language: "",
  wordCount: 0,
  clippedAt: "",
  extractorType: "",
};

const fakeUser: { id: string | null; state: "authenticated" | "inactive" | "copying" } = {
  id: address,
  state: "authenticated",
};

type StoredNode = NodeObject<Record<string, unknown>>;

const store = new Map<string, StoredNode>();
const puts: Array<{ id?: string; value: Record<string, unknown> }> = [];
const queries: QueryOptions[] = [];
const removed: string[] = [];
let encryptCalls = 0;
let decryptCalls = 0;
let nextId = 0;

function seal(data: unknown): string {
  encryptCalls++;

  return `sealed-${encryptCalls}-${Buffer.from(JSON.stringify(data), "utf8").toString("base64")}`;
}

function open(sec: string): unknown {
  const match = /^sealed-\d+-(.+)$/.exec(sec);

  if (!match) {
    throw new Error("cannot decrypt");
  }

  return JSON.parse(Buffer.from(match[1], "base64").toString("utf8"));
}

const fakeSm = {
  encryptDataForCurrentUser: async (data: unknown) => seal(data),
  decryptDataForCurrentUser: async (sec: unknown) => {
    decryptCalls++;

    if (typeof sec !== "string") {
      throw new Error("cannot decrypt");
    }

    return open(sec);
  },
};

interface TestDb {
  map: (
    query: QueryOptions,
    callback?: (event: unknown) => unknown,
  ) => Promise<{ results: StoredNode[]; unsubscribe: () => void }>;
  get: (
    id: string,
    callback?: (node: StoredNode | null) => void,
  ) => Promise<{ result: StoredNode | null; unsubscribe: () => void }>;
  put: (value: Record<string, unknown>, id?: string) => Promise<string>;
  remove: (id: string) => Promise<void>;
}

const defaultMap: TestDb["map"] = async (query, callback) => {
  queries.push(query);
  const results = [...store.values()].map((node) => structuredClone(node));

  await callback?.({ action: "initial" });

  return { results, unsubscribe: () => {} };
};

const defaultGet: TestDb["get"] = async (id, callback) => {
  const node = store.get(id);
  const result = node ? structuredClone(node) : null;

  callback?.(result);

  return { result, unsubscribe: () => {} };
};

const fakeDb: TestDb = {
  map: defaultMap,
  get: defaultGet,
  put: async (value, id) => {
    const key = id ?? `${String(value.owner)}:clip-${++nextId}`;

    puts.push({ id, value: structuredClone(value) });
    store.set(key, {
      id: key,
      value: structuredClone(value),
      edges: [],
      timestamp: { physical: ++nextId, logical: 0 },
    });

    return key;
  },
  remove: async (id) => {
    removed.push(id);
    store.delete(id);
  },
};

mock.module("@/storage/db", () => ({ db: () => fakeDb, sm: () => fakeSm }));
// Keep every runtime export so other test files sharing Bun's module cache keep a
// consistent module shape when they replace this mock.
mock.module("@/storage/user", () => ({
  user: fakeUser,
  getPrivateKey: () => null,
  login: async () => {},
  logout: async () => {},
  tryRecoverAndLogin: async () => {},
  PASS_KEY: "__pass__",
}));

const vue = await import("vue");
let unmount: (() => void) | null = null;

mock.module("vue", () => ({
  ...vue,
  onBeforeUnmount: (fn: () => void) => {
    unmount = fn;
  },
}));

const { clipQuery } = await import("@/storage/clip-query");
const clipsAPI = await import("@/storage/clips");
const stateAPI = await import("@/storage/state");
const directoryAPI = await import("@/storage/directory");

function makeNode(id: string, value: Record<string, unknown>, physical: number): StoredNode {
  return {
    id,
    value,
    edges: [],
    timestamp: { physical, logical: 0 },
  };
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  store.clear();
  puts.length = 0;
  queries.length = 0;
  removed.length = 0;
  encryptCalls = 0;
  decryptCalls = 0;
  nextId = 0;
  fakeUser.id = address;
  fakeUser.state = "authenticated";
  fakeDb.map = defaultMap;
  fakeDb.get = defaultGet;
  clipsAPI.clips.value = { index: new Map(), clips: [] };
  unmount = null;
});

describe("clipQuery", () => {
  test("filters by clip type and owner and sorts newest first", () => {
    expect(clipQuery(address)).toEqual({
      query: { type: "clip", owner: address },
      field: "created_at",
      order: "desc",
    });
  });
});

describe("createFromClip", () => {
  test("throws when logged out", async () => {
    fakeUser.id = null;

    await expect(
      clipsAPI.createFromClip({ title: "Title", url: CLIP_URL, selection: SELECTION }),
    ).rejects.toThrow("user not logged in");
    expect(puts).toHaveLength(0);
  });

  test("rejects invalid and non-http urls", async () => {
    for (const url of [
      "not a url",
      "javascript:alert(1)",
      "ftp://example.com/file",
      "file:///tmp/clip",
      "https://",
    ]) {
      await expect(
        clipsAPI.createFromClip({ title: "Title", url, selection: SELECTION }),
      ).rejects.toThrow("valid http or https URL");
    }

    expect(puts).toHaveLength(0);
  });

  test("encrypts url and selection and stores only public clip fields", async () => {
    const before = Date.now();
    const node = await clipsAPI.createFromClip({
      title: "  My Clip  ",
      url: CLIP_URL,
      selection: SELECTION,
    });

    expect(node.value.type).toBe("clip");
    expect(node.value.name).toBe("My Clip");
    expect(node.value.url).toBe(CLIP_URL);
    expect(node.value.selection).toBe(SELECTION);
    expect(node.value.content).toBe("");
    expect(node.value.author).toBe("");
    expect(node.value.wordCount).toBe(0);
    expect(node.value.clippedAt).toBe("");
    expect(node.value.sec).toEqual({
      url: CLIP_URL,
      selection: SELECTION,
      ...EMPTY_METADATA,
    });
    expect(Object.keys(node.value).sort()).toEqual(
      [
        "author",
        "clippedAt",
        "content",
        "created_at",
        "description",
        "domain",
        "extractorType",
        "language",
        "name",
        "owner",
        "published",
        "sec",
        "selection",
        "site",
        "type",
        "updated_at",
        "url",
        "version",
        "wordCount",
      ].sort(),
    );
    expect(node.value.owner).toBe(address);
    expect(node.value.version).toBe(1);
    expect(node.value.created_at).toBeGreaterThanOrEqual(before);
    expect(node.value.updated_at).toBeGreaterThanOrEqual(node.value.created_at);

    expect(puts).toHaveLength(1);
    const stored = puts[0].value;

    expect(stored).toMatchObject({
      type: "clip",
      name: "My Clip",
      owner: address,
      version: 1,
      created_at: node.value.created_at,
      updated_at: node.value.updated_at,
    });
    expect(Object.keys(stored).sort()).toEqual(
      ["created_at", "name", "owner", "sec", "type", "updated_at", "version"].sort(),
    );
    expect(typeof stored.sec).toBe("string");
    expect(stored.sec).not.toContain(CLIP_URL);
    expect(stored.sec).not.toContain(SELECTION);
    expect(JSON.stringify(stored)).not.toContain(CLIP_URL);
    expect(JSON.stringify(stored)).not.toContain(SELECTION);
    expect(open(stored.sec as string)).toEqual({
      url: CLIP_URL,
      selection: SELECTION,
      ...EMPTY_METADATA,
    });
  });

  test("stores extracted content and metadata encrypted inside sec only", async () => {
    const metadata = {
      content: "# Article heading\n\nArticle body",
      author: "Jane Doe",
      published: "2024-05-06T12:00:00Z",
      site: "Example Site",
      domain: "example.com",
      description: "A description",
      language: "en",
      wordCount: 123,
      clippedAt: "2026-12-24T10:00:00.000Z",
      extractorType: "article",
    };
    const node = await clipsAPI.createFromClip({
      title: "Extracted article",
      url: CLIP_URL,
      selection: SELECTION,
      ...metadata,
    });

    expect(node.value.name).toBe("Extracted article");
    expect(node.value.sec).toEqual({ url: CLIP_URL, selection: SELECTION, ...metadata });
    for (const [key, value] of Object.entries(metadata)) {
      expect(node.value[key as keyof typeof metadata]).toBe(value);
    }
    expect(node.value.version).toBe(1);

    expect(puts).toHaveLength(1);
    const stored = puts[0].value;

    expect(Object.keys(stored).sort()).toEqual(
      ["created_at", "name", "owner", "sec", "type", "updated_at", "version"].sort(),
    );
    expect(typeof stored.sec).toBe("string");
    expect(JSON.stringify(stored)).not.toContain("Article body");
    expect(JSON.stringify(stored)).not.toContain("Jane Doe");
    expect(JSON.stringify(stored)).not.toContain(CLIP_URL);
    expect(open(stored.sec as string)).toEqual({
      url: CLIP_URL,
      selection: SELECTION,
      ...metadata,
    });
  });

  test("falls back to the url host when the title is blank", async () => {
    const node = await clipsAPI.createFromClip({
      title: "   ",
      url: "https://sub.example.com:8443/path",
      selection: SELECTION,
    });

    expect(node.value.name).toBe("sub.example.com:8443");
  });
});

describe("unwrap and find", () => {
  test("unwrapClip decrypts sec and lifts url and selection", async () => {
    const sec = seal({ url: CLIP_URL, selection: SELECTION });
    const node = makeNode(
      `${address}:clip-unwrap`,
      {
        type: "clip",
        name: "Wrapped",
        owner: address,
        version: 1,
        created_at: 1,
        updated_at: 1,
        sec,
      },
      1,
    );

    const unwrapped = await clipsAPI.unwrapClip(node);

    expect(unwrapped.value.url).toBe(CLIP_URL);
    expect(unwrapped.value.selection).toBe(SELECTION);
    expect(unwrapped.value.content).toBe("");
    expect(unwrapped.value.author).toBe("");
    expect(unwrapped.value.wordCount).toBe(0);
    expect(unwrapped.value.clippedAt).toBe("");
    expect(unwrapped.value.sec).toEqual({
      url: CLIP_URL,
      selection: SELECTION,
      ...EMPTY_METADATA,
    });
  });

  test("unwrapClip normalizes malformed optional fields to safe defaults", async () => {
    const node = makeNode(
      `${address}:clip-unwrap-malformed`,
      {
        type: "clip",
        name: "Legacy",
        owner: address,
        version: 1,
        created_at: 1,
        updated_at: 1,
        sec: seal({
          url: CLIP_URL,
          selection: SELECTION,
          content: 42,
          author: null,
          wordCount: -5,
          clippedAt: {},
          description: [],
          image: "https://example.com/cover.jpg",
          favicon: "https://example.com/favicon.ico",
        }),
      },
      1,
    );

    const unwrapped = await clipsAPI.unwrapClip(node);

    expect(unwrapped.value.sec).toEqual({
      url: CLIP_URL,
      selection: SELECTION,
      ...EMPTY_METADATA,
    });
  });

  test("find decrypts a stored clip and rejects non-clip nodes", async () => {
    const created = await clipsAPI.createFromClip({
      title: "Found",
      url: CLIP_URL,
      selection: SELECTION,
    });
    const found = await clipsAPI.find(created.id);

    expect(found.value.url).toBe(CLIP_URL);
    expect(found.value.selection).toBe(SELECTION);

    const noteId = `${address}:note-1`;
    store.set(
      noteId,
      makeNode(noteId, { type: "note", name: "Not a clip", owner: address, sec: "none" }, 1),
    );

    await expect(clipsAPI.find(noteId)).rejects.toThrow("node is not a clip");
  });

  test("rejects stored clips with non-http urls in unwrapClip and find", async () => {
    for (const [index, url] of [
      "javascript:alert(1)",
      "ftp://example.com/file",
      "not a url",
    ].entries()) {
      const id = `${address}:clip-bad-${index}`;
      const node = makeNode(
        id,
        {
          type: "clip",
          name: "Bad clip",
          owner: address,
          version: 1,
          created_at: 1,
          updated_at: 1,
          sec: seal({ url, selection: SELECTION }),
        },
        index + 1,
      );
      store.set(id, node);

      await expect(clipsAPI.unwrapClip(node)).rejects.toThrow(
        "clip URL must be a valid http or https URL",
      );
      await expect(clipsAPI.find(id)).rejects.toThrow("clip URL must be a valid http or https URL");
    }
  });
});

describe("all and startClips", () => {
  test("allClips strips sec without exposing or decrypting url and selection", async () => {
    const created = await clipsAPI.createFromClip({
      title: "Listed",
      url: CLIP_URL,
      selection: SELECTION,
    });
    const decryptsBefore = decryptCalls;
    const list = await clipsAPI.allClips(address);

    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(created.id);
    expect(list[0].value.sec).toEqual({});
    expect("url" in list[0].value).toBe(false);
    expect("selection" in list[0].value).toBe(false);
    expect("content" in list[0].value).toBe(false);
    expect("author" in list[0].value).toBe(false);
    expect(JSON.stringify(list[0].value)).not.toContain(CLIP_URL);
    expect(JSON.stringify(list[0].value)).not.toContain(SELECTION);
    expect(decryptCalls).toBe(decryptsBefore);
    expect(queries.at(-1)).toEqual(clipQuery(address));
  });

  test("startClips populates the clips list and index", async () => {
    const a = await clipsAPI.createFromClip({
      title: "A",
      url: CLIP_URL,
      selection: SELECTION,
    });
    const b = await clipsAPI.createFromClip({
      title: "B",
      url: "https://other.example/path",
      selection: "Other selection",
    });

    await clipsAPI.startClips(address, vue.ref(true));
    await settle();

    expect(clipsAPI.clips.value.clips.map((clip) => clip.id).sort()).toEqual([a.id, b.id].sort());
    expect(clipsAPI.clips.value.index.get(a.id)?.value.name).toBe("A");
    expect(clipsAPI.clips.value.index.get(b.id)?.value.name).toBe("B");

    for (const clip of clipsAPI.clips.value.clips) {
      expect(clip.value.sec).toEqual({});
      expect("url" in clip.value).toBe(false);
      expect("selection" in clip.value).toBe(false);
      expect("content" in clip.value).toBe(false);
    }
  });

  test("startClips does nothing while logged out", async () => {
    await clipsAPI.createFromClip({ title: "Hidden", url: CLIP_URL, selection: SELECTION });
    const queriesBefore = queries.length;

    await clipsAPI.startClips(address, vue.ref(false));
    await settle();

    expect(queries).toHaveLength(queriesBefore + 1);
    expect(clipsAPI.clips.value.clips).toEqual([]);
    expect(clipsAPI.clips.value.index.size).toBe(0);
  });

  test("startClips returns cleanup that unsubscribes and drops in-flight syncs", async () => {
    let mapCallback: ((event: unknown) => void) | undefined;
    let unsubscribed = false;
    let resolveList:
      | ((value: { results: StoredNode[]; unsubscribe: () => void }) => void)
      | undefined;
    let listQueries = 0;

    fakeDb.map = async (query, callback) => {
      queries.push(query);

      if (callback) {
        mapCallback = callback as (event: unknown) => void;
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
        resolveList = resolve;
      });
    };

    const stop = await clipsAPI.startClips(address, vue.ref(true));
    await settle();

    expect(typeof stop).toBe("function");
    expect(listQueries).toBe(0);

    mapCallback?.({ action: "updated" });
    await settle();
    expect(listQueries).toBe(1);

    stop?.();
    expect(unsubscribed).toBe(true);

    mapCallback?.({ action: "updated" });
    resolveList?.({
      results: [
        {
          id: `${address}:stale`,
          value: { type: "clip", name: "Stale", owner: address, sec: "sealed" },
          edges: [],
          timestamp: { physical: 1, logical: 0 },
        },
      ],
      unsubscribe: () => {},
    });
    await settle();

    expect(listQueries).toBe(1);
    expect(clipsAPI.clips.value.clips).toEqual([]);
    expect(clipsAPI.clips.value.index.size).toBe(0);
  });
});

describe("update and rename", () => {
  test("rename preserves url and selection and re-encrypts sec", async () => {
    const created = await clipsAPI.createFromClip({
      title: "Old name",
      url: CLIP_URL,
      selection: SELECTION,
    });
    const firstSec = puts[0].value.sec as string;
    const encryptsBefore = encryptCalls;

    const renamed = await clipsAPI.rename(created.id, "New name");

    expect(renamed.value.name).toBe("New name");
    expect(renamed.value.url).toBe(CLIP_URL);
    expect(renamed.value.selection).toBe(SELECTION);
    expect(renamed.value.sec).toEqual({
      url: CLIP_URL,
      selection: SELECTION,
      ...EMPTY_METADATA,
    });
    expect(encryptCalls).toBeGreaterThan(encryptsBefore);
    expect(puts).toHaveLength(2);

    const stored = puts[1].value;

    expect(stored.name).toBe("New name");
    expect("url" in stored).toBe(false);
    expect("selection" in stored).toBe(false);
    expect(stored.sec).not.toBe(firstSec);
    expect(open(stored.sec as string)).toEqual({
      url: CLIP_URL,
      selection: SELECTION,
      ...EMPTY_METADATA,
    });
  });

  test("update preserves extracted content and metadata and re-encrypts sec", async () => {
    const metadata = {
      content: "Original content",
      author: "Jane Doe",
      published: "2024-05-06",
      site: "Example",
      domain: "example.com",
      description: "Desc",
      language: "en",
      wordCount: 50,
      clippedAt: "2026-12-24T10:00:00.000Z",
      extractorType: "article",
    };
    const created = await clipsAPI.createFromClip({
      title: "Original",
      url: CLIP_URL,
      selection: SELECTION,
      ...metadata,
    });
    const found = await clipsAPI.find(created.id);
    const nextContent = "Edited content";
    const updated = await clipsAPI.update(created.id, {
      ...found.value,
      content: nextContent,
      sec: { ...found.value.sec, content: nextContent },
    });

    expect(updated.value.content).toBe(nextContent);
    expect(updated.value.author).toBe("Jane Doe");
    expect(updated.value.sec).toEqual({
      url: CLIP_URL,
      selection: SELECTION,
      ...metadata,
      content: nextContent,
    });
    expect(Object.keys(puts[1].value).sort()).toEqual(
      ["created_at", "name", "owner", "sec", "type", "updated_at", "version"].sort(),
    );
    expect(open(puts[1].value.sec as string)).toEqual({
      url: CLIP_URL,
      selection: SELECTION,
      ...metadata,
      content: nextContent,
    });
  });

  test("update requires sec and re-encrypts changed url and selection", async () => {
    const created = await clipsAPI.createFromClip({
      title: "Original",
      url: CLIP_URL,
      selection: SELECTION,
    });
    const found = await clipsAPI.find(created.id);
    const encryptsBefore = encryptCalls;

    await expect(clipsAPI.update(created.id, { ...found.value, sec: {} as never })).rejects.toThrow(
      "url and selection not found in sec",
    );
    expect(puts).toHaveLength(1);
    expect(encryptCalls).toBe(encryptsBefore);

    const nextUrl = "https://example.org/next";
    const nextSelection = "Updated selection";
    const updated = await clipsAPI.update(created.id, {
      ...found.value,
      name: "Updated",
      url: nextUrl,
      selection: nextSelection,
      sec: { ...found.value.sec, url: nextUrl, selection: nextSelection },
    });

    expect(updated.value.name).toBe("Updated");
    expect(updated.value.url).toBe(nextUrl);
    expect(updated.value.selection).toBe(nextSelection);
    expect(updated.value.sec).toEqual({
      url: nextUrl,
      selection: nextSelection,
      ...EMPTY_METADATA,
    });
    expect(encryptCalls).toBeGreaterThan(encryptsBefore);
    expect(open(puts[1].value.sec as string)).toEqual({
      url: nextUrl,
      selection: nextSelection,
      ...EMPTY_METADATA,
    });
  });

  test("update rejects non-http(s) urls before writing", async () => {
    const created = await clipsAPI.createFromClip({
      title: "Original",
      url: CLIP_URL,
      selection: SELECTION,
    });
    const found = await clipsAPI.find(created.id);
    const encryptsBefore = encryptCalls;

    for (const url of ["javascript:alert(1)", "ftp://example.com/file", "not a url"]) {
      await expect(
        clipsAPI.update(created.id, {
          ...found.value,
          url,
          sec: { ...found.value.sec, url, selection: SELECTION },
        }),
      ).rejects.toThrow("clip URL must be a valid http or https URL");
    }

    await expect(
      clipsAPI.update(created.id, {
        ...found.value,
        url: "javascript:alert(1)",
      }),
    ).rejects.toThrow("clip URL must be a valid http or https URL");

    expect(puts).toHaveLength(1);
    expect(encryptCalls).toBe(encryptsBefore);

    const unchanged = await clipsAPI.find(created.id);

    expect(unchanged.value.name).toBe("Original");
    expect(unchanged.value.url).toBe(CLIP_URL);
    expect(unchanged.value.selection).toBe(SELECTION);
    expect(unchanged.value.sec).toEqual({
      url: CLIP_URL,
      selection: SELECTION,
      ...EMPTY_METADATA,
    });
  });
});

describe("delete", () => {
  test("delete removes the clip node", async () => {
    const created = await clipsAPI.createFromClip({
      title: "Delete me",
      url: CLIP_URL,
      selection: SELECTION,
    });

    await clipsAPI.delete_(created.id);

    expect(removed).toEqual([created.id]);
    expect(store.has(created.id)).toBe(false);
  });
});

describe("ownership", () => {
  test("rejects update, rename and delete from another user without writing", async () => {
    const created = await clipsAPI.createFromClip({
      title: "Owned",
      url: CLIP_URL,
      selection: SELECTION,
    });
    const found = await clipsAPI.find(created.id);

    fakeUser.id = `0x${"11".repeat(20)}`;

    await expect(clipsAPI.update(created.id, found.value)).rejects.toThrow(
      "not allowed to update this clip",
    );
    await expect(clipsAPI.rename(created.id, "Hijacked")).rejects.toThrow(
      "not allowed to update this clip",
    );
    await expect(clipsAPI.delete_(created.id)).rejects.toThrow("not allowed to delete this clip");

    expect(puts).toHaveLength(1);
    expect(removed).toEqual([]);
    expect(store.has(created.id)).toBe(true);
    expect((await clipsAPI.find(created.id)).value.name).toBe("Owned");
  });

  test("rejects update and delete when logged out or missing", async () => {
    const created = await clipsAPI.createFromClip({
      title: "Owned",
      url: CLIP_URL,
      selection: SELECTION,
    });
    const found = await clipsAPI.find(created.id);

    fakeUser.id = null;

    await expect(clipsAPI.update(created.id, found.value)).rejects.toThrow("user not logged in");
    await expect(clipsAPI.delete_(created.id)).rejects.toThrow("user not logged in");

    fakeUser.id = address;

    await expect(clipsAPI.update("missing", found.value)).rejects.toThrow("clip not found");
    await expect(clipsAPI.delete_("missing")).rejects.toThrow("clip not found");
    expect(puts).toHaveLength(1);
    expect(removed).toEqual([]);
  });

  test("owner update preserves immutable owner, created_at, type and version", async () => {
    const created = await clipsAPI.createFromClip({
      title: "Original",
      url: CLIP_URL,
      selection: SELECTION,
    });
    const found = await clipsAPI.find(created.id);
    const tampered = {
      ...found.value,
      name: "Updated",
      owner: `0x${"22".repeat(20)}`,
      created_at: 1,
      updated_at: 1,
      type: "note" as never,
      version: 99,
    };
    const updated = await clipsAPI.update(created.id, tampered);

    expect(updated.value.name).toBe("Updated");
    expect(updated.value.owner).toBe(address);
    expect(updated.value.created_at).toBe(created.value.created_at);
    expect(updated.value.type).toBe("clip");
    expect(updated.value.version).toBe(created.value.version);
    expect(updated.value.updated_at).toBeGreaterThanOrEqual(created.value.updated_at);

    const stored = puts.at(-1)?.value as Record<string, unknown>;

    expect(stored.owner).toBe(address);
    expect(stored.created_at).toBe(created.value.created_at);
    expect(stored.type).toBe("clip");
    expect(stored.version).toBe(created.value.version);
  });
});

describe("vault listener guards", () => {
  test("startDirectory returns early while logged out without registering a listener", async () => {
    const queriesBefore = queries.length;
    const cleanup = await directoryAPI.startDirectory(address, vue.ref(false));

    expect(cleanup).toBeUndefined();
    expect(queries).toHaveLength(queriesBefore);
  });

  test("startDirectory unsubscribes when the session ends during the initial map", async () => {
    let resolveMap:
      | ((value: { results: StoredNode[]; unsubscribe: () => void }) => void)
      | undefined;
    let mapCallback: ((event: unknown) => void) | undefined;
    let unsubscribed = false;
    const originalMap = fakeDb.map;

    fakeDb.map = async (query, callback) => {
      queries.push(query);

      if (!callback) return { results: [], unsubscribe: () => {} };

      mapCallback = callback as (event: unknown) => void;

      return await new Promise((resolve) => {
        resolveMap = resolve;
      });
    };

    try {
      const loggedIn = vue.ref(true);
      const pending = directoryAPI.startDirectory(address, loggedIn);

      await settle();
      loggedIn.value = false;
      resolveMap?.({
        results: [],
        unsubscribe: () => {
          unsubscribed = true;
        },
      });

      const cleanup = await pending;

      expect(cleanup).toBeUndefined();
      expect(unsubscribed).toBe(true);

      const queriesBefore = queries.length;

      mapCallback?.({ action: "updated" });
      await settle();
      expect(queries).toHaveLength(queriesBefore);
    } finally {
      fakeDb.map = originalMap;
    }
  });

  test("startState resets state and drops stale initial results", async () => {
    stateAPI.state.id = "old-state";
    stateAPI.state.theme = "dark";
    stateAPI.state.owner = "0xold";

    let resolveMap:
      | ((value: { results: StoredNode[]; unsubscribe: () => void }) => void)
      | undefined;
    const originalMap = fakeDb.map;

    fakeDb.map = async (query) => {
      queries.push(query);

      return await new Promise((resolve) => {
        resolveMap = resolve;
      });
    };

    try {
      const loggedIn = vue.ref(true);
      const pending = stateAPI.startState(address, loggedIn);

      expect(stateAPI.state.id).toBeUndefined();
      expect(stateAPI.state.theme).toBeNull();
      expect(stateAPI.state.owner).toBe("");

      loggedIn.value = false;
      resolveMap?.({
        results: [
          makeNode("state-1", { type: "state", owner: address, theme: "light", version: 1 }, 1),
        ],
        unsubscribe: () => {},
      });

      const cleanup = await pending;

      expect(cleanup).toBeUndefined();
      expect(stateAPI.state.id).toBeUndefined();
      expect(stateAPI.state.theme).toBeNull();
    } finally {
      fakeDb.map = originalMap;
    }
  });

  test("startState returns cleanup that unsubscribes and ignores stale update events", async () => {
    const stateNode = makeNode(
      "state-1",
      { type: "state", owner: address, theme: "light", version: 1 },
      1,
    );
    let mapCallback: ((event: unknown) => void) | undefined;
    let unsubscribed = false;
    const originalMap = fakeDb.map;

    fakeDb.map = async (query, callback) => {
      queries.push(query);

      if (callback) {
        mapCallback = callback as (event: unknown) => void;

        return {
          results: [stateNode],
          unsubscribe: () => {
            unsubscribed = true;
          },
        };
      }

      return { results: [stateNode], unsubscribe: () => {} };
    };

    try {
      const cleanup = await stateAPI.startState(address, vue.ref(true));

      expect(stateAPI.state.id).toBe("state-1");
      expect(stateAPI.state.theme).toBe("light");
      expect(typeof cleanup).toBe("function");

      cleanup?.();
      expect(unsubscribed).toBe(true);

      const queriesBefore = queries.length;

      mapCallback?.({ action: "updated" });
      await settle();
      expect(queries).toHaveLength(queriesBefore);
    } finally {
      fakeDb.map = originalMap;
    }
  });
});

describe("useClip", () => {
  test("loads and decrypts a clip through db.get", async () => {
    const created = await clipsAPI.createFromClip({
      title: "Saved",
      url: CLIP_URL,
      selection: SELECTION,
    });

    const view = await clipsAPI.useClip(created.id, () => {});

    expect(view.error.value).toBeNull();
    expect(view.clip.value?.value.name).toBe("Saved");
    expect(view.clip.value?.value.url).toBe(CLIP_URL);
    expect(view.clip.value?.value.selection).toBe(SELECTION);
    expect(view.clip.value?.value.sec).toEqual({
      url: CLIP_URL,
      selection: SELECTION,
      ...EMPTY_METADATA,
    });
  });

  test("loads extracted content and metadata through useClip", async () => {
    const created = await clipsAPI.createFromClip({
      title: "Saved article",
      url: CLIP_URL,
      selection: SELECTION,
      content: "Body",
      author: "Jane",
      wordCount: 1,
      clippedAt: "2026-12-24T10:00:00.000Z",
    });

    const view = await clipsAPI.useClip(created.id, () => {});

    expect(view.error.value).toBeNull();
    expect(view.clip.value?.value.content).toBe("Body");
    expect(view.clip.value?.value.author).toBe("Jane");
    expect(view.clip.value?.value.wordCount).toBe(1);
    expect(view.clip.value?.value.clippedAt).toBe("2026-12-24T10:00:00.000Z");
    expect(view.clip.value?.value.sec.content).toBe("Body");
  });

  test("reports an error when the node is not a clip", async () => {
    const id = `${address}:note-1`;
    store.set(
      id,
      makeNode(id, { type: "note", name: "Not a clip", owner: address, sec: "none" }, 1),
    );

    const view = await clipsAPI.useClip(id, () => {});

    expect(view.clip.value).toBeUndefined();
    expect(view.error.value?.message).toMatch(/not a clip/);
  });

  test("reports a stored clip with a javascript: url as an error", async () => {
    const id = `${address}:clip-js-url`;
    store.set(
      id,
      makeNode(
        id,
        {
          type: "clip",
          name: "Unsafe",
          owner: address,
          version: 1,
          created_at: 1,
          updated_at: 1,
          sec: seal({ url: "javascript:alert(1)", selection: SELECTION }),
        },
        1,
      ),
    );

    const view = await clipsAPI.useClip(id, () => {});

    expect(view.clip.value).toBeUndefined();
    expect(view.error.value?.message).toBe("clip URL must be a valid http or https URL");
    unmount?.();
  });

  test("ignores stale updates, reports removal, and unsubscribes on unmount", async () => {
    const id = `${address}:clip-live`;
    let listener: ((node: StoredNode | null) => void) | undefined;
    let unsubscribed = false;
    const first = makeNode(
      id,
      {
        type: "clip",
        name: "First",
        owner: address,
        version: 1,
        created_at: 1,
        updated_at: 1,
        sec: seal({ url: CLIP_URL, selection: "first" }),
      },
      2,
    );
    const stale = makeNode(
      id,
      {
        type: "clip",
        name: "Stale",
        owner: address,
        version: 1,
        created_at: 1,
        updated_at: 1,
        sec: seal({ url: CLIP_URL, selection: "stale" }),
      },
      1,
    );
    const next = makeNode(
      id,
      {
        type: "clip",
        name: "Next",
        owner: address,
        version: 1,
        created_at: 1,
        updated_at: 2,
        sec: seal({ url: CLIP_URL, selection: "next" }),
      },
      3,
    );

    fakeDb.get = async (_id, callback) => {
      listener = callback;

      return {
        result: first,
        unsubscribe: () => {
          unsubscribed = true;
        },
      };
    };
    let removedId: string | null = null;
    const view = await clipsAPI.useClip(id, (removed) => {
      removedId = removed;
    });

    expect(view.clip.value?.value.name).toBe("First");
    expect(view.clip.value?.value.selection).toBe("first");

    listener?.(stale);
    await settle();
    expect(view.clip.value?.value.name).toBe("First");
    expect(view.clip.value?.value.selection).toBe("first");
    expect(view.error.value).toBeNull();

    listener?.(next);
    await settle();
    expect(view.clip.value?.value.name).toBe("Next");
    expect(view.clip.value?.value.selection).toBe("next");

    listener?.(null);
    expect(removedId as string | null).toBe(id);

    unmount?.();
    expect(unsubscribed).toBe(true);
  });

  test("does not remove on an initial null and clears the timer on unmount", async () => {
    let unsubscribed = false;
    const cleared: unknown[] = [];
    const originalClearTimeout = globalThis.clearTimeout;

    fakeDb.get = async () => ({
      result: null,
      unsubscribe: () => {
        unsubscribed = true;
      },
    });
    globalThis.clearTimeout = ((timer?: ReturnType<typeof setTimeout>) => {
      cleared.push(timer);

      return originalClearTimeout(timer);
    }) as typeof clearTimeout;

    try {
      let removedId: string | null = null;
      const view = await clipsAPI.useClip("missing", (removed) => {
        removedId = removed;
      });

      expect(view.clip.value).toBeUndefined();
      expect(view.error.value).toBeNull();
      expect(removedId).toBeNull();

      unmount?.();
      expect(unsubscribed).toBe(true);
      expect(cleared.length).toBeGreaterThan(0);
    } finally {
      globalThis.clearTimeout = originalClearTimeout;
    }
  });
});
