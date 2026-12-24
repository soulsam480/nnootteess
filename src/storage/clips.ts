import { clipQuery } from "@/storage/clip-query";
import { parseHttpUrl } from "@/storage/clip-message";
import { db, sm } from "@/storage/db";
import { user } from "@/storage/user";
import { NodeObject } from "genosdb";
import { onBeforeUnmount, ref, Ref, shallowRef, ShallowRef } from "vue";

export const CURRENT_VERSION = 1;

export interface ClipMetadata {
  content: string;
  author: string;
  published: string;
  site: string;
  domain: string;
  description: string;
  language: string;
  wordCount: number;
  clippedAt: string;
  extractorType: string;
}

export interface ClipSec extends ClipMetadata {
  url: string;
  selection: string;
}

export interface Clip extends ClipMetadata {
  type: "clip";
  name: string;
  url: string;
  selection: string;
  created_at: number;
  updated_at: number;
  owner: string;
  version: number;
  sec: ClipSec;
}

export type TListClip = Omit<Clip, "url" | "selection" | keyof ClipMetadata | "sec"> & {
  url?: string;
  selection?: string;
  sec: Partial<ClipSec>;
};

export interface IClipsState {
  clips: NodeObject<TListClip>[];
  index: Map<string, NodeObject<TListClip>>;
}

export type CreateClipInput = {
  title: string;
  url: string;
  selection: string;
} & Partial<ClipMetadata>;

export interface ClipView {
  clip: ShallowRef<NodeObject<Clip> | undefined>;
  error: Ref<Error | null>;
}

const clips = shallowRef<IClipsState>({
  index: new Map(),
  clips: [],
});

function normalizeClipMetadata(value: unknown): ClipMetadata {
  const input = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const wordCount = input.wordCount;

  return {
    content: typeof input.content === "string" ? input.content : "",
    author: typeof input.author === "string" ? input.author : "",
    published: typeof input.published === "string" ? input.published : "",
    site: typeof input.site === "string" ? input.site : "",
    domain: typeof input.domain === "string" ? input.domain : "",
    description: typeof input.description === "string" ? input.description : "",
    language: typeof input.language === "string" ? input.language : "",
    wordCount:
      typeof wordCount === "number" && Number.isFinite(wordCount) && wordCount >= 0
        ? Math.trunc(wordCount)
        : 0,
    clippedAt: typeof input.clippedAt === "string" ? input.clippedAt : "",
    extractorType: typeof input.extractorType === "string" ? input.extractorType : "",
  };
}

function requireHttpUrl(value: string): URL {
  const url = parseHttpUrl(value);

  if (!url) {
    throw new Error("clip URL must be a valid http or https URL");
  }

  return url;
}

async function unwrapClip(clip: NodeObject): Promise<NodeObject<Clip>> {
  if (!clip.value || clip.value.type !== "clip") {
    throw new Error("node is not a clip");
  }

  const {
    value: { sec, ...restValue },
    ...rest
  } = clip;

  const unwrapped = (await sm().decryptDataForCurrentUser(sec)) as Record<string, unknown> | null;

  if (!unwrapped || typeof unwrapped.url !== "string" || typeof unwrapped.selection !== "string") {
    throw new Error("clip sec is malformed");
  }

  requireHttpUrl(unwrapped.url);

  const metadata = normalizeClipMetadata(unwrapped);
  const normalizedSec: ClipSec = {
    ...metadata,
    url: unwrapped.url,
    selection: unwrapped.selection,
  };

  return {
    ...rest,
    value: {
      ...restValue,
      version: restValue.version ?? CURRENT_VERSION,
      sec: normalizedSec,
      ...metadata,
      url: unwrapped.url,
      selection: unwrapped.selection,
    },
  };
}

async function wrapClip(clip: Clip): Promise<NodeObject["value"]> {
  const {
    sec,
    url: _url,
    selection: _selection,
    content: _content,
    author: _author,
    published: _published,
    site: _site,
    domain: _domain,
    description: _description,
    language: _language,
    wordCount: _wordCount,
    clippedAt: _clippedAt,
    extractorType: _extractorType,
    ...restValue
  } = clip;

  return {
    ...restValue,
    version: restValue.version ?? CURRENT_VERSION,
    sec: await sm().encryptDataForCurrentUser(sec),
  };
}

function clipName(title: string, url: URL, rawUrl: string): string {
  const trimmed = title.trim();

  if (trimmed) {
    return trimmed;
  }

  return url.host || rawUrl;
}

function toListClips(results: NodeObject[]): NodeObject<TListClip>[] {
  return results.map((it) => {
    const { sec: _, ...rest } = it.value;

    return { ...it, value: { ...rest, sec: {} } };
  });
}

async function startClips(userId: string, isLoggedIn: Ref<boolean>) {
  let active = true;

  clips.value = { index: new Map(), clips: [] };

  async function sync() {
    if (!isLoggedIn.value || !active) {
      return;
    }

    const state = await all(userId);

    if (!isLoggedIn.value || !active) {
      return;
    }

    clips.value = {
      index: state.reduce((acc, curr) => {
        acc.set(curr.id, curr);

        return acc;
      }, new Map<string, NodeObject<TListClip>>()),
      clips: state,
    };
  }

  const { results, unsubscribe } = await db().map(clipQuery(userId), (event) => {
    if (event.action === "initial" || !active || !isLoggedIn.value) return;

    void sync();
  });

  if (!isLoggedIn.value || !active) {
    unsubscribe?.();

    return () => {
      active = false;
    };
  }

  const state = toListClips(results);

  clips.value = {
    index: state.reduce((acc, curr) => {
      acc.set(curr.id, curr);

      return acc;
    }, new Map<string, NodeObject<TListClip>>()),
    clips: state,
  };

  return () => {
    active = false;
    unsubscribe?.();
  };
}

async function all(userId: string): Promise<NodeObject<TListClip>[]> {
  const { results } = await db().map(clipQuery(userId));

  return toListClips(results);
}

async function createFromClip(input: CreateClipInput): Promise<NodeObject<Clip>> {
  const { title, url, selection } = input;
  const userId = user.id;

  if (!userId) {
    throw new Error("user not logged in");
  }

  const parsedUrl = requireHttpUrl(url);

  const name = clipName(title, parsedUrl, url);
  const now = Date.now();
  const metadata = normalizeClipMetadata(input);
  const sec: ClipSec = { ...metadata, url, selection };
  const clip: Clip = {
    type: "clip",
    name,
    ...metadata,
    url,
    selection,
    created_at: now,
    updated_at: now,
    owner: userId,
    version: CURRENT_VERSION,
    sec,
  };

  const clipId = await db().put(await wrapClip(clip));

  return await find(clipId);
}

async function loadOwnedClip(id: string, action: "update" | "delete"): Promise<NodeObject> {
  const userId = user.id;

  if (!userId) {
    throw new Error("user not logged in");
  }

  const { result } = await db().get(id);

  if (!result) {
    throw new Error("clip not found");
  }

  if (!result.value || result.value.type !== "clip") {
    throw new Error("node is not a clip");
  }

  if (result.value.owner !== userId) {
    throw new Error(`not allowed to ${action} this clip`);
  }

  return result;
}

async function writeUpdate(
  id: string,
  existing: NodeObject,
  clip: Clip,
): Promise<NodeObject<Clip>> {
  if (!clip.sec || typeof clip.sec.url !== "string" || typeof clip.sec.selection !== "string") {
    throw new Error("url and selection not found in sec");
  }

  requireHttpUrl(clip.sec.url);
  requireHttpUrl(clip.url);

  const metadata = normalizeClipMetadata(clip.sec);

  await db().put(
    await wrapClip({
      ...clip,
      name: typeof clip.name === "string" ? clip.name : existing.value.name,
      owner: existing.value.owner,
      created_at: existing.value.created_at,
      type: "clip",
      version: existing.value.version ?? CURRENT_VERSION,
      ...metadata,
      sec: { ...metadata, url: clip.sec.url, selection: clip.sec.selection },
      updated_at: Date.now(),
    }),
    id,
  );

  return await find(id);
}

async function update(id: string, clip: Clip): Promise<NodeObject<Clip>> {
  const existing = await loadOwnedClip(id, "update");

  return await writeUpdate(id, existing, clip);
}

async function rename(id: string, name: string): Promise<NodeObject<Clip>> {
  const existing = await loadOwnedClip(id, "update");
  const clip = await unwrapClip(existing);

  return await writeUpdate(id, existing, {
    ...clip.value,
    name,
  });
}

async function find(id: string): Promise<NodeObject<Clip>> {
  const { result } = await db().get(id);

  if (!result) {
    throw new Error("clip not found");
  }

  return await unwrapClip(result);
}

async function delete_(id: string): Promise<void> {
  await loadOwnedClip(id, "delete");

  return await db().remove(id);
}

async function useClip(id: string, onRemove: (id: string) => void): Promise<ClipView> {
  const clip = shallowRef<NodeObject<Clip>>();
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

      unwrapClip(node).then((unwrapped) => {
        if (timestamp && latestTimestamp && timestamp !== latestTimestamp) {
          return;
        }

        clip.value = unwrapped;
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
      clip.value = await unwrapClip(result);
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

  return { clip, error };
}

export {
  all,
  all as allClips,
  clips,
  createFromClip,
  delete_,
  delete_ as delete,
  find,
  rename,
  startClips,
  unwrapClip,
  update,
  useClip,
  wrapClip,
};
