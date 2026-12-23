import { clipQuery } from "@/storage/clip-query";
import { parseHttpUrl } from "@/storage/clip-message";
import { db, sm } from "@/storage/db";
import { user } from "@/storage/user";
import { NodeObject } from "genosdb";
import { onBeforeUnmount, ref, Ref, shallowRef, ShallowRef } from "vue";

export const CURRENT_VERSION = 1;

export interface ClipSec {
  url: string;
  selection: string;
}

export interface Clip {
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

export type TListClip = Omit<Clip, "url" | "selection" | "sec"> & {
  url?: string;
  selection?: string;
  sec: Partial<ClipSec>;
};

export interface IClipsState {
  clips: NodeObject<TListClip>[];
  index: Map<string, NodeObject<TListClip>>;
}

export interface CreateClipInput {
  title: string;
  url: string;
  selection: string;
}

export interface ClipView {
  clip: ShallowRef<NodeObject<Clip> | undefined>;
  error: Ref<Error | null>;
}

const clips = shallowRef<IClipsState>({
  index: new Map(),
  clips: [],
});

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

  const unwrapped = (await sm().decryptDataForCurrentUser(sec)) as ClipSec | null;

  if (!unwrapped || typeof unwrapped.url !== "string" || typeof unwrapped.selection !== "string") {
    throw new Error("clip sec is malformed");
  }

  requireHttpUrl(unwrapped.url);

  return {
    ...rest,
    value: {
      ...restValue,
      version: restValue.version ?? CURRENT_VERSION,
      sec: unwrapped,
      url: unwrapped.url,
      selection: unwrapped.selection,
    },
  };
}

async function wrapClip(clip: Clip): Promise<NodeObject["value"]> {
  const { sec, url: _url, selection: _selection, ...restValue } = clip;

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

async function startClips(userId: string, isLoggedIn: Ref<boolean>) {
  async function sync() {
    if (!isLoggedIn.value) {
      return;
    }

    const state = await all(userId);

    clips.value = {
      index: state.reduce((acc, curr) => {
        acc.set(curr.id, curr);

        return acc;
      }, new Map<string, NodeObject<TListClip>>()),
      clips: state,
    };
  }

  db().map(clipQuery(userId), sync);
}

async function all(userId: string): Promise<NodeObject<TListClip>[]> {
  const { results } = await db().map(clipQuery(userId));

  return results.map((it) => {
    const { sec: _, ...rest } = it.value;

    return { ...it, value: { ...rest, sec: {} } };
  });
}

async function createFromClip({
  title,
  url,
  selection,
}: CreateClipInput): Promise<NodeObject<Clip>> {
  const userId = user.id;

  if (!userId) {
    throw new Error("user not logged in");
  }

  const parsedUrl = requireHttpUrl(url);

  const name = clipName(title, parsedUrl, url);
  const now = Date.now();

  const clipId = await db().put(
    await wrapClip({
      type: "clip",
      name,
      url,
      selection,
      created_at: now,
      updated_at: now,
      owner: userId,
      version: CURRENT_VERSION,
      sec: { url, selection },
    } satisfies Clip),
  );

  return await find(clipId);
}

async function update(id: string, clip: Clip): Promise<NodeObject<Clip>> {
  if (!clip.sec || typeof clip.sec.url !== "string" || typeof clip.sec.selection !== "string") {
    throw new Error("url and selection not found in sec");
  }

  requireHttpUrl(clip.sec.url);
  requireHttpUrl(clip.url);

  await db().put(
    await wrapClip({
      ...clip,
      updated_at: Date.now(),
    }),
    id,
  );

  return await find(id);
}

async function rename(id: string, name: string): Promise<NodeObject<Clip>> {
  const clip = await find(id);

  return await update(id, {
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
