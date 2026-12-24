import { guardedSync } from "@/storage/guarded-sync";
import type { ITabGroup } from "@/storage/indexeddb";

export interface TabGroupSyncOptions {
  isCurrent: () => boolean;
  listGroups: () => Promise<ITabGroup[]>;
  setGroups: (groups: ITabGroup[]) => void;
  clear?: boolean;
  schedule?: (callback: () => void, delay: number) => void;
}

export async function syncTabGroups(options: TabGroupSyncOptions): Promise<void> {
  if (options.clear) options.setGroups([]);

  await guardedSync({
    isCurrent: options.isCurrent,
    load: options.listGroups,
    apply: options.setGroups,
    schedule: options.schedule,
  });
}
