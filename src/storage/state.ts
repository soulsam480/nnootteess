import { db } from "@/storage/db";
import { useStorage } from "@vueuse/core";
import { NodeObject } from "genosdb";
import { Ref, shallowReactive, toRaw } from "vue";

const CURRENT_VERSION = 1;

interface State {
  id?: string;
  owner: string;
  type: "state";
  version: number;
  theme: string | null;
}

const state = shallowReactive<State>({
  id: undefined,
  type: "state",
  theme: null,
  version: CURRENT_VERSION,
  owner: "",
});

const drawerOpen = useStorage("drawer_open", false);

function makeQuery(userId: string) {
  return {
    query: {
      type: { $eq: "state" },
      owner: { $eq: userId },
    },
    $limit: 1,
  };
}

async function sync(userId: string) {
  const { results } = await db().map(makeQuery(userId));

  let result = results[0];

  if (!result) {
    const id = await db().put({
      type: "state",
      theme: null,
      owner: userId,
      version: CURRENT_VERSION,
    } satisfies State);

    const value = await db().get(id);

    return value.result;
  }

  return result;
}

function setValues(node: NodeObject) {
  state.id = node.id;
  state.theme = node.value.theme;
  state.owner = node.value.owner;
  state.type = "state";
  state.version = node.value.version ?? CURRENT_VERSION;
}

function resetState() {
  state.id = undefined;
  state.theme = null;
  state.owner = "";
  state.type = "state";
  state.version = CURRENT_VERSION;
}

async function startState(userId: string, isLoggedIn: Ref<boolean>) {
  resetState();

  if (!isLoggedIn.value) {
    return;
  }

  const result = await sync(userId);

  if (!isLoggedIn.value || !result?.value) {
    return;
  }

  setValues(result);

  let active = true;
  const { unsubscribe } = await db().map(makeQuery(userId), (event) => {
    if (!active || !isLoggedIn.value || event.action === "initial") {
      return;
    }

    void sync(userId).then((next) => {
      if (active && isLoggedIn.value && next) {
        setValues(next);
      }
    });
  });

  return () => {
    active = false;
    unsubscribe?.();
  };
}

async function updateState({ id, ...state }: State): Promise<void> {
  await db().put(state, id);
}

function setTheme(theme: string | null): void {
  state.theme = theme;
  updateState(toRaw(state));
}

function toggleDrawer(value?: boolean) {
  drawerOpen.value = value ?? !drawerOpen.value;
}

export { state, setTheme, startState, toggleDrawer, drawerOpen };
