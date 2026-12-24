import { expect, test } from "bun:test";
import { guardedSync } from "@/storage/guarded-sync";

test("guardedSync skips loading when the session is already stale", async () => {
  let loads = 0;
  let applied = 0;

  await guardedSync({
    isCurrent: () => false,
    load: async () => {
      loads++;
      return "groups";
    },
    apply: () => {
      applied++;
    },
  });

  expect(loads).toBe(0);
  expect(applied).toBe(0);
});

test("guardedSync drops a load that finishes after the session becomes stale", async () => {
  let current = true;
  let resolveLoad!: (value: string) => void;
  let applied = 0;

  const pending = guardedSync({
    isCurrent: () => current,
    load: () =>
      new Promise<string>((resolve) => {
        resolveLoad = resolve;
      }),
    apply: () => {
      applied++;
    },
  });

  current = false;
  resolveLoad("old vault groups");
  await pending;

  expect(applied).toBe(0);
});

test("guardedSync retries a failed apply only while the session is current", async () => {
  let current = true;
  let attempts = 0;
  const scheduled: { callback?: () => void } = {};
  const applied: string[] = [];

  await guardedSync({
    isCurrent: () => current,
    load: async () => "groups",
    apply: (value) => {
      attempts++;

      if (attempts === 1) throw new Error("temporary apply failure");
      applied.push(value);
    },
    retryDelayMs: 250,
    schedule: (callback, delay) => {
      expect(delay).toBe(250);
      scheduled.callback = callback;
    },
  });

  expect(attempts).toBe(1);
  expect(scheduled.callback).toBeDefined();

  current = false;
  scheduled.callback?.();
  expect(attempts).toBe(1);

  current = true;
  scheduled.callback?.();
  expect(attempts).toBe(2);
  expect(applied).toEqual(["groups"]);
});
