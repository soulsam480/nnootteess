import { PRIORITY } from "@/components/commands/state";
import { CommandConfig } from "@/components/commands/types";
import { db, sm } from "@/storage/db";
import { decryptLegacySec, deriveLegacyKey, isLegacySec } from "@/storage/legacy-crypto";
import { openNote } from "@/storage/tabGroups";
import { getPrivateKey, user } from "@/storage/user";
import { NodeObject } from "genosdb";
import { noteQuery } from "@/storage/note-query";
import { kebabCase } from "scule";
import { onBeforeUnmount, Ref, ref, shallowRef, ShallowRef, watch } from "vue";
import CarbonSearch from "~icons/carbon/search";

import CarbonDocument from "~icons/carbon/document";
import CarbonCode from "~icons/carbon/code";

const CURRENT_VERSION = 1;

export class LegacyKeyRequiredError extends Error {
  constructor() {
    super("Open the vault with your vault key to finish the security upgrade");
  }
}

let legacyCache: { privateKey: string; key: Promise<CryptoKey> } | null = null;

export function forgetLegacyKey(): void {
  legacyCache = null;
}

async function legacyKey(): Promise<CryptoKey> {
  const privateKey = getPrivateKey();

  if (!privateKey) {
    throw new LegacyKeyRequiredError();
  }

  if (!legacyCache || legacyCache.privateKey !== privateKey) {
    legacyCache = { privateKey, key: deriveLegacyKey(privateKey) };
  }

  return await legacyCache.key;
}

interface CommonNote {
  name: string;
  content: string;
  created_at: number;
  updated_at: number;
  meta: Record<string, string>;
  owner: string;
  pinned: boolean | undefined;
  sec: {
    content: string;
  };
  version: number;
}

interface TextNote extends CommonNote {
  type: "note";
}

export interface CodeNote extends CommonNote {
  type: "code";
  language: Language;
}

export type Note = TextNote | CodeNote;

export type TListNote = Omit<Note, "content"> & { content?: string };

const LANGUAGES = [
  "json",
  "javascript",
  "typescript",
  "jsx",
  "tsx",
  "css",
  "html",
  "markdown",
] as const;

export type Language = (typeof LANGUAGES)[number];

export interface INotesState {
  notes: NodeObject<TListNote>[];
  index: Map<string, NodeObject<TListNote>>;
}

const LANGUAGE_TO_EXT: Record<Language, string> = {
  json: "json",
  javascript: "js",
  typescript: "ts",
  css: "css",
  html: "html",
  markdown: "md",
  jsx: "jsx",
  tsx: "tsx",
};

const notes = shallowRef<INotesState>({
  index: new Map(),
  notes: [],
});

export const lastFocusedNote = ref<string | null>(null);

watch(
  lastFocusedNote,
  (noteId) => {
    let title = document.head.querySelector("title");

    if (!title) {
      title = document.createElement("title");

      document.head.appendChild(title);
    }

    if (!noteId) {
      title.innerText = "NOTESx2";
      return;
    }

    const note = notes.value.index.get(noteId);

    title.innerText = note?.value.name ?? "NOTESx2";
  },
  { immediate: true },
);

export function makeNoteCommands(notes: NodeObject<TListNote>[]): CommandConfig[] {
  return [
    {
      id: "sesrch-notes",
      name: "Find notes...",
      actions: {
        default: {
          shortcut: "$mod+f",
        },
      },
      priority: PRIORITY.regular,
      icon: CarbonSearch,
      placeholder: "Search notes...",
    },
    ...notes.map(
      (note) =>
        ({
          id: note.id,
          name: note.value.name,
          parent: "sesrch-notes",
          actions: {
            default: {
              perform: async (command) => {
                openNote(command.id);
              },
            },
          },
          icon: note.value.type === "note" ? CarbonDocument : CarbonCode,
        }) satisfies CommandConfig,
    ),
  ];
}

const noteToBeDeleted = ref<NodeObject<TListNote> | null>(null);

async function unwrapNote(note: NodeObject): Promise<NodeObject<Note>> {
  const {
    value: { sec, ...restValue },
    ...rest
  } = note;

  let unwrapped: unknown;

  try {
    unwrapped = await sm().decryptDataForCurrentUser(sec);
  } catch (error) {
    if (!isLegacySec(sec)) {
      throw error;
    }

    unwrapped = await decryptLegacySec(sec, await legacyKey());
  }

  return {
    ...rest,
    value: {
      ...restValue,
      version: restValue.version ?? 1,
      sec: unwrapped as Note["sec"],
      content: (unwrapped as Note["sec"]).content,
    },
  };
}

async function wrapNote(note: Note): Promise<NodeObject["value"]> {
  const { sec, content: _, ...restValue } = note;

  return {
    ...restValue,
    // NOTE: for existing, if it's nothing, it's v1
    version: restValue.version ?? 1,
    sec: await sm().encryptDataForCurrentUser(sec),
  };
}

function toListNotes(results: NodeObject[]): NodeObject<TListNote>[] {
  // NOTE: avoid loading massive data into memory for all notes
  return results.map((it) => {
    const { sec: _, ...rest } = it.value;

    return { ...it, value: { ...rest, sec: {} } };
  });
}

async function startNotes(userId: string, isLoggedIn: Ref<boolean>) {
  let active = true;

  notes.value = { index: new Map(), notes: [] };

  async function sync() {
    if (!isLoggedIn.value || !active) {
      return;
    }

    const state = await all(userId);

    if (!isLoggedIn.value || !active) {
      return;
    }

    notes.value = {
      index: state.reduce((acc, curr) => {
        acc.set(curr.id, curr);

        return acc;
      }, new Map<string, NodeObject<TListNote>>()),
      notes: state,
    };
  }

  const { results, unsubscribe } = await db().map(noteQuery(userId), (event) => {
    if (event.action === "initial" || !active || !isLoggedIn.value) return;

    void sync();
  });

  if (!isLoggedIn.value || !active) {
    unsubscribe?.();

    return () => {
      active = false;
    };
  }

  const state = toListNotes(results);

  notes.value = {
    index: state.reduce((acc, curr) => {
      acc.set(curr.id, curr);

      return acc;
    }, new Map<string, NodeObject<TListNote>>()),
    notes: state,
  };

  return () => {
    active = false;
    unsubscribe?.();
  };
}

export interface NoteView {
  note: ShallowRef<NodeObject<Note> | undefined>;
  error: Ref<Error | null>;
}

async function useNote(id: string, onRemove: (id: string) => void): Promise<NoteView> {
  const note = shallowRef<NodeObject<Note>>();
  const error = ref<Error | null>(null);

  let unsub: (() => void) | undefined;
  let arrived = false;
  let removeTimer: ReturnType<typeof setTimeout> | null = null;
  let latestTimestamp: { physical: number; logical: number } | null = null;

  const isNewer = (timestamp: { physical: number; logical: number } | null | undefined) => {
    if (!timestamp) return false;
    if (!latestTimestamp) return true;
    if (timestamp.physical !== latestTimestamp.physical) {
      return timestamp.physical > latestTimestamp.physical;
    }

    return timestamp.logical > latestTimestamp.logical;
  };

  const fail = (reason: unknown) => {
    error.value = reason instanceof Error ? reason : new Error(String(reason));
  };

  onBeforeUnmount(() => {
    unsub?.();

    if (removeTimer) {
      clearTimeout(removeTimer);
    }
  });

  const { unsubscribe, result } = await db().get(id, (node) => {
    if (node?.value) {
      arrived = true;

      if (removeTimer) {
        clearTimeout(removeTimer);
        removeTimer = null;
      }

      const timestamp = node.timestamp as { physical: number; logical: number } | undefined;

      if (isNewer(timestamp)) {
        latestTimestamp = timestamp ?? null;
      }

      unwrapNote(node).then((unwrapped) => {
        if (timestamp && latestTimestamp && timestamp !== latestTimestamp) {
          return;
        }

        note.value = unwrapped;
        error.value = null;
      }, fail);
      return;
    }

    if (arrived) {
      onRemove(id);
    }
  });

  unsub = unsubscribe;

  if (result?.value) {
    arrived = true;
    latestTimestamp =
      (result.timestamp as { physical: number; logical: number } | undefined) ?? null;

    try {
      note.value = await unwrapNote(result);
    } catch (reason) {
      fail(reason);
    }
  } else {
    removeTimer = setTimeout(() => {
      if (!arrived) {
        onRemove(id);
      }
    }, 5000);
  }

  return { note, error };
}

async function all(
  userId: string,
): Promise<NodeObject<Omit<Note, "content"> & { content?: string }>[]> {
  const { results } = await db().map(noteQuery(userId));

  return toListNotes(results) as NodeObject<Omit<Note, "content"> & { content?: string }>[];
}

async function createCode(name: string, language: Language): Promise<NodeObject<Note>> {
  const userId = user.id;

  if (!userId) {
    throw new Error("user not logged in");
  }

  const noteId = await db().put(
    await wrapNote({
      meta: {},
      name,
      created_at: Date.now(),
      type: "code",
      language,
      owner: userId,
      updated_at: Date.now(),
      sec: { content: "" },
      content: "",
      pinned: false,
      version: CURRENT_VERSION,
    } satisfies Note),
  );

  return await find(noteId);
}

async function create(name: string): Promise<NodeObject<Note>> {
  const userId = user.id;

  if (!userId) {
    throw new Error("user not logged in");
  }

  const noteId = await db().put(
    await wrapNote({
      meta: {},
      name,
      owner: userId,
      created_at: Date.now(),
      type: "note",
      updated_at: Date.now(),
      pinned: false,
      sec: {
        content: "",
      },
      content: "",
      version: CURRENT_VERSION,
    } satisfies Note),
  );

  return await find(noteId);
}

async function requireOwnedNote(id: string, action: "update" | "delete"): Promise<NodeObject> {
  const userId = user.id;

  if (!userId) {
    throw new Error("user not logged in");
  }

  const { result } = await db().get(id);

  if (!result) {
    throw new Error("note not found");
  }

  if (!result.value || (result.value.type !== "note" && result.value.type !== "code")) {
    throw new Error("node is not a note");
  }

  if (result.value.owner !== userId) {
    throw new Error(`not allowed to ${action} this note`);
  }

  return result;
}

async function update(id: string, note: Note): Promise<NodeObject<Note>> {
  const existing = await requireOwnedNote(id, "update");

  if (!("content" in note.sec)) {
    throw new Error("content not found in sec");
  }

  await db().put(
    await wrapNote({
      ...note,
      name: typeof note.name === "string" ? note.name : existing.value.name,
      owner: existing.value.owner,
      created_at: existing.value.created_at,
      type: existing.value.type,
      version: existing.value.version ?? CURRENT_VERSION,
      updated_at: Date.now(),
    }),
    id,
  );

  return await find(id);
}

async function find(id: string): Promise<NodeObject<Note>> {
  const { result } = await db().get(id);

  if (!result) {
    throw new Error("note not found");
  }

  return await unwrapNote(result);
}

async function delete_(id: string): Promise<void> {
  await requireOwnedNote(id, "delete");

  return await db().remove(id);
}

function normalizeName(name: string): string {
  return kebabCase(name.replaceAll(/(\s|\?|\!)+/g, "-"));
}

function noteToFileName(note: CodeNote): string {
  return `${normalizeName(note.name)}.${LANGUAGE_TO_EXT[note.language]}`;
}

async function exportNotes() {
  const userId = user.id;

  if (!userId) {
    throw new Error("user not logged in");
  }

  const { Zip } = await import("@greggman/zipup");

  const { results } = await db().map(noteQuery(userId));

  const zip = new Zip();

  for (const node of await Promise.all(results.map(unwrapNote))) {
    const { value: note } = node;

    zip.addFile(
      {
        name: note.type == "code" ? noteToFileName(note) : `${normalizeName(note.name)}.md`,
      },
      note.content,
    );
  }

  const blob = await zip.finalize();

  const a = document.createElement("a");
  document.body.appendChild(a);
  a.style.display = "none";

  const url = window.URL.createObjectURL(blob);
  a.href = url;
  a.download = `nnotesx2-export-${new Date().toDateString()}.zip`;
  a.click();
}

async function importNotes(files: FileList) {
  //@ts-expect-error old dom types
  for (const file of files) {
    // TODO: do
  }
}

export {
  all as allNotes,
  create,
  update,
  find,
  delete_ as delete,
  createCode,
  useNote,
  LANGUAGES,
  notes,
  startNotes,
  LANGUAGE_TO_EXT,
  noteToFileName,
  noteToBeDeleted,
  exportNotes,
  importNotes,
  wrapNote,
  unwrapNote,
};
