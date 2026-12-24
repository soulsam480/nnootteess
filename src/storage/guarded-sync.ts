export interface GuardedSyncOptions<T> {
  isCurrent: () => boolean;
  load: () => Promise<T>;
  apply: (value: T) => void;
  retryDelayMs?: number;
  schedule?: (callback: () => void, delay: number) => void;
}

export async function guardedSync<T>(options: GuardedSyncOptions<T>): Promise<void> {
  if (!options.isCurrent()) return;

  const value = await options.load();

  if (!options.isCurrent()) return;

  try {
    options.apply(value);
  } catch {
    options.schedule?.(() => {
      if (options.isCurrent()) options.apply(value);
    }, options.retryDelayMs ?? 1000);
  }
}
