import { expect, test } from "bun:test";
import type { Ref } from "vue";
import { syncTabGroups } from "@/storage/tab-group-sync";
import type { ITabGroup } from "@/storage/indexeddb";

function group(id: string): ITabGroup {
  return { id: 1, owner: "0xabc", active: id, created_at: 1, notes: [id] };
}

test("startTabGroups clears groups and returns early while logged out", async () => {
  const applied: ITabGroup[][] = [];
  let loads = 0;

  await syncTabGroups({
    isCurrent: () => false,
    listGroups: async () => {
      loads++;
      return [group("old")];
    },
    setGroups: (groups) => {
      applied.push(groups);
    },
    clear: true,
  });

  expect(applied).toEqual([[]]);
  expect(loads).toBe(0);
});

test("startTabGroups ignores stale group loads after the vault session ends", async () => {
  let current = true;
  let resolveLoad!: (groups: ITabGroup[]) => void;
  const applied: ITabGroup[][] = [];

  const pending = syncTabGroups({
    isCurrent: () => current,
    listGroups: () =>
      new Promise<ITabGroup[]>((resolve) => {
        resolveLoad = resolve;
      }),
    setGroups: (groups) => {
      applied.push(groups);
    },
    clear: true,
  });

  expect(applied).toEqual([[]]);
  current = false;
  resolveLoad([group("old vault")]);
  await pending;

  expect(applied).toEqual([[]]);
});

test("startTabGroups applies current groups and supports the logged-in ref guard", async () => {
  const applied: ITabGroup[][] = [];
  const loggedIn: Ref<boolean> = { value: true } as Ref<boolean>;

  await syncTabGroups({
    isCurrent: () => loggedIn.value,
    listGroups: async () => [group("current vault")],
    setGroups: (groups) => {
      applied.push(groups);
    },
    clear: true,
  });

  expect(applied).toEqual([[], [group("current vault")]]);
});
