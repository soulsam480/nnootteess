import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import type { Ref } from "vue";
import {
  createVaultSession,
  PASS_KEY,
  type VaultIdentity,
  type VaultSecurityManager,
  type VaultSessionUser,
} from "@/storage/vault-session";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const T0 = new Date("2026-12-24T10:00:00.000Z").getTime();

class FakeStorage {
  readonly values = new Map<string, string>();

  async get<T>(key: string): Promise<T | null> {
    const value = this.values.get(key);

    return value === undefined ? null : (JSON.parse(value) as T);
  }

  async set<T>(key: string, value: T): Promise<void> {
    this.values.set(key, JSON.stringify(value));
  }

  async remove(key: string): Promise<void> {
    this.values.delete(key);
  }
}

interface SecurityState {
  isActive: boolean;
  activeAddress: string | null;
}

function setup() {
  const user: VaultSessionUser = { id: null, state: "inactive" };
  const storage = new FakeStorage();
  const serviceCalls: string[] = [];
  const unsubscribed: string[] = [];
  const startedSessions: Array<{ name: string; address: string; session: Ref<boolean> }> = [];
  const smCalls: string[] = [];
  let securityCallback: ((state: SecurityState) => void) | null = null;
  let loginImplementation: (mnemonic: string) => Promise<VaultIdentity | null> = async (
    mnemonic,
  ) => ({
    address: "0xabc",
    mnemonic,
    privateKey: "0xprivate",
  });
  let registrationImplementation: () => Promise<VaultIdentity | null> = async () => ({
    address: "0xabc",
    mnemonic: "new vault phrase",
    privateKey: "0xprivate",
  });
  let clearSecurityImplementation: () => Promise<void> = async () => {
    securityCallback?.({ isActive: false, activeAddress: null });
  };

  const fakeSm: VaultSecurityManager & {
    setSecurityStateChangeCallback(callback: (state: SecurityState) => void): void;
  } = {
    setSecurityStateChangeCallback(callback) {
      securityCallback = callback;
    },
    loginOrRecoverUserWithMnemonic: async (mnemonic: string) => {
      smCalls.push(`recover:${mnemonic}`);
      return await loginImplementation(mnemonic);
    },
    startNewUserRegistration: async () => {
      smCalls.push("register");
      return await registrationImplementation();
    },
    clearSecurity: async () => {
      smCalls.push("clearSecurity");
      await clearSecurityImplementation();
    },
  };

  function serviceRecorder(name: string) {
    return async (address: string, session: Ref<boolean>) => {
      serviceCalls.push(`${name}:${address}`);
      startedSessions.push({ name, address, session });

      return () => {
        unsubscribed.push(`${name}:${address}`);
      };
    };
  }

  const controller = createVaultSession({
    user,
    sm: () => fakeSm,
    db: () => ({}),
    migrateNotes: async () => ({ scanned: 0, migrated: 0, skipped: 0, failed: 0 }),
    forgetLegacyKey: () => {
      serviceCalls.push("forgetLegacyKey");
    },
    startState: serviceRecorder("state"),
    startNotes: serviceRecorder("notes"),
    startClips: serviceRecorder("clips"),
    startDirectory: serviceRecorder("directory"),
    startTabGroups: async (address: string, session: Ref<boolean>) => {
      serviceCalls.push(`tabs:${address}`);
      startedSessions.push({ name: "tabs", address, session });
    },
  });

  fakeSm.setSecurityStateChangeCallback(controller.handleSecurityState);

  return {
    controller,
    storage,
    user,
    serviceCalls,
    unsubscribed,
    startedSessions,
    smCalls,
    emitSecurity(state: SecurityState) {
      securityCallback?.(state);
    },
    setLoginImplementation(fn: (mnemonic: string) => Promise<VaultIdentity | null>) {
      loginImplementation = fn;
    },
    setRegistrationImplementation(fn: () => Promise<VaultIdentity | null>) {
      registrationImplementation = fn;
    },
    setClearSecurityImplementation(fn: () => Promise<void>) {
      clearSecurityImplementation = fn;
    },
  };
}

async function flush() {
  for (let index = 0; index < 8; index++) {
    await Promise.resolve();
  }
}

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(T0) });
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

test("login persists the selected TTL and expiry clears the pass, auth state and listeners", async () => {
  const ctx = setup();
  const result = await ctx.controller.login(ctx.storage, undefined, "15m");

  expect(result).toEqual({ address: "0xabc", mnemonic: "new vault phrase" });
  expect(ctx.user.state).toBe("authenticated");
  expect(ctx.user.id).toBe("0xabc");
  expect(ctx.controller.getPrivateKey()).toBe("0xprivate");
  expect(ctx.storage.values.get(PASS_KEY)).toBe(
    JSON.stringify({ mnemonic: "new vault phrase", at: T0, ttl: "15m" }),
  );
  expect(ctx.smCalls).toEqual(["register", "recover:new vault phrase"]);
  expect(ctx.serviceCalls).toEqual([
    "state:0xabc",
    "notes:0xabc",
    "clips:0xabc",
    "directory:0xabc",
    "tabs:0xabc",
  ]);

  jest.advanceTimersByTime(15 * MINUTE - 1);
  await flush();
  expect(ctx.storage.values.has(PASS_KEY)).toBe(true);
  expect(ctx.user.state).toBe("authenticated");

  jest.advanceTimersByTime(1);
  await flush();

  expect(ctx.storage.values.has(PASS_KEY)).toBe(false);
  expect(ctx.user.state).toBe("inactive");
  expect(ctx.user.id).toBeNull();
  expect(ctx.controller.getPrivateKey()).toBeNull();
  expect(ctx.smCalls).toContain("clearSecurity");
  expect(ctx.unsubscribed.sort()).toEqual([
    "clips:0xabc",
    "directory:0xabc",
    "notes:0xabc",
    "state:0xabc",
  ]);
  expect(ctx.serviceCalls).toContain("forgetLegacyKey");
});

test("recovery preserves the stored at and ttl and expires after the remaining time", async () => {
  const ctx = setup();
  const storedAt = T0 - 10 * MINUTE;
  const mnemonic = "existing vault phrase";

  await ctx.storage.set(PASS_KEY, { mnemonic, at: storedAt, ttl: "1h" });
  await ctx.controller.tryRecoverAndLogin(ctx.storage);

  expect(ctx.smCalls).toEqual([`recover:${mnemonic}`]);
  expect(ctx.user.state).toBe("authenticated");
  expect(ctx.user.id).toBe("0xabc");
  expect(ctx.storage.values.get(PASS_KEY)).toBe(
    JSON.stringify({ mnemonic, at: storedAt, ttl: "1h" }),
  );

  jest.advanceTimersByTime(50 * MINUTE - 1);
  await flush();
  expect(ctx.storage.values.has(PASS_KEY)).toBe(true);
  expect(ctx.user.state).toBe("authenticated");

  jest.advanceTimersByTime(1);
  await flush();
  expect(ctx.storage.values.has(PASS_KEY)).toBe(false);
  expect(ctx.user.state).toBe("inactive");
  expect(ctx.unsubscribed).toContain("notes:0xabc");
});

test("recovery clears invalid or expired persisted records without logging in", async () => {
  const invalidRecords: unknown[] = [
    { mnemonic: "phrase", at: T0, ttl: "2h" },
    { mnemonic: "phrase", at: T0, ttl: 15 },
    { mnemonic: "phrase", at: T0 },
    { mnemonic: "phrase", at: "yesterday", ttl: "15m" },
    { mnemonic: "phrase", at: T0 + 1, ttl: "15m" },
    { mnemonic: "   ", at: T0, ttl: "15m" },
    { mnemonic: "a".repeat(1025), at: T0, ttl: "15m" },
    { mnemonic: "phrase", at: T0 - 16 * MINUTE, ttl: "15m" },
    "not an object",
  ];

  for (const record of invalidRecords) {
    const ctx = setup();

    await ctx.storage.set(PASS_KEY, record);
    await ctx.controller.tryRecoverAndLogin(ctx.storage);

    expect(ctx.storage.values.has(PASS_KEY)).toBe(false);
    expect(ctx.user.state).toBe("inactive");
    expect(ctx.smCalls).toEqual([]);
    expect(ctx.serviceCalls).toEqual([]);
  }
});

test("logout clears the persisted pass, timer and vault listeners", async () => {
  const ctx = setup();

  await ctx.controller.login(ctx.storage, "known phrase", "1h");
  expect(ctx.storage.values.has(PASS_KEY)).toBe(true);
  expect(ctx.serviceCalls).toContain("notes:0xabc");

  await ctx.controller.logout(ctx.storage);

  expect(ctx.storage.values.has(PASS_KEY)).toBe(false);
  expect(ctx.user.state).toBe("inactive");
  expect(ctx.user.id).toBeNull();
  expect(ctx.controller.getPrivateKey()).toBeNull();
  expect(ctx.serviceCalls).toContain("forgetLegacyKey");
  expect(ctx.unsubscribed.sort()).toEqual([
    "clips:0xabc",
    "directory:0xabc",
    "notes:0xabc",
    "state:0xabc",
  ]);

  const clearsAfterLogout = ctx.smCalls.filter((call) => call === "clearSecurity").length;

  jest.advanceTimersByTime(HOUR);
  await flush();

  expect(ctx.smCalls.filter((call) => call === "clearSecurity").length).toBe(clearsAfterLogout);
  expect(ctx.unsubscribed).toHaveLength(4);
});

test("passkey activation and vault switches clean up the previous listeners", async () => {
  const ctx = setup();

  ctx.controller.handleSecurityState({ isActive: true, activeAddress: "0xpasskey" });
  await flush();

  expect(ctx.user.state).toBe("authenticated");
  expect(ctx.user.id).toBe("0xpasskey");
  expect(ctx.serviceCalls).toEqual([
    "state:0xpasskey",
    "notes:0xpasskey",
    "clips:0xpasskey",
    "directory:0xpasskey",
    "tabs:0xpasskey",
  ]);
  expect(ctx.unsubscribed).toEqual([]);

  const firstSession = ctx.startedSessions[0]?.session;

  expect(firstSession?.value).toBe(true);

  ctx.controller.handleSecurityState({ isActive: true, activeAddress: "0xsecond" });
  await flush();

  expect(ctx.user.id).toBe("0xsecond");
  expect(firstSession?.value).toBe(false);
  expect(ctx.unsubscribed.sort()).toEqual([
    "clips:0xpasskey",
    "directory:0xpasskey",
    "notes:0xpasskey",
    "state:0xpasskey",
  ]);
  expect(ctx.serviceCalls.slice(-5)).toEqual([
    "state:0xsecond",
    "notes:0xsecond",
    "clips:0xsecond",
    "directory:0xsecond",
    "tabs:0xsecond",
  ]);
});

test("deactivate clears the persisted pass, timer and listeners", async () => {
  const ctx = setup();

  await ctx.controller.login(ctx.storage, "known phrase", "1h");
  expect(ctx.storage.values.has(PASS_KEY)).toBe(true);

  ctx.controller.handleSecurityState({ isActive: false, activeAddress: null });
  await flush();

  expect(ctx.user.state).toBe("inactive");
  expect(ctx.user.id).toBeNull();
  expect(ctx.storage.values.has(PASS_KEY)).toBe(false);
  expect(ctx.unsubscribed.sort()).toEqual([
    "clips:0xabc",
    "directory:0xabc",
    "notes:0xabc",
    "state:0xabc",
  ]);

  jest.advanceTimersByTime(HOUR);
  await flush();
  expect(ctx.storage.values.has(PASS_KEY)).toBe(false);
  expect(ctx.unsubscribed).toHaveLength(4);
});

test("login falls back to the default TTL for an invalid runtime TTL value", async () => {
  const ctx = setup();

  await ctx.controller.login(ctx.storage, "known phrase", "" as never);

  expect(ctx.storage.values.get(PASS_KEY)).toBe(
    JSON.stringify({ mnemonic: "known phrase", at: T0, ttl: "15m" }),
  );
});

test("an initial inactive security callback keeps the persisted pass for recovery", async () => {
  const ctx = setup();
  const record = { mnemonic: "existing phrase", at: T0, ttl: "15m" };

  await ctx.storage.set(PASS_KEY, record);
  ctx.controller.handleSecurityState({ isActive: false, activeAddress: null });
  await flush();

  expect(ctx.user.state).toBe("inactive");
  expect(ctx.storage.values.get(PASS_KEY)).toBe(JSON.stringify(record));
});

test("recovery clears the persisted pass when the stored phrase cannot be recovered", async () => {
  const ctx = setup();

  await ctx.storage.set(PASS_KEY, { mnemonic: "broken phrase", at: T0, ttl: "15m" });
  ctx.setLoginImplementation(async () => {
    throw new Error("invalid mnemonic");
  });

  await expect(ctx.controller.tryRecoverAndLogin(ctx.storage)).resolves.toBeUndefined();

  expect(ctx.storage.values.has(PASS_KEY)).toBe(false);
  expect(ctx.user.state).toBe("inactive");
  expect(ctx.smCalls).toEqual(["recover:broken phrase"]);

  jest.advanceTimersByTime(HOUR);
  await flush();
  expect(ctx.smCalls).toEqual(["recover:broken phrase"]);
});

test("recovery accepts a mnemonic at the persisted length limit", async () => {
  const ctx = setup();
  const mnemonic = "a".repeat(1024);

  await ctx.storage.set(PASS_KEY, { mnemonic, at: T0, ttl: "15m" });
  await ctx.controller.tryRecoverAndLogin(ctx.storage);

  expect(ctx.user.state).toBe("authenticated");
  expect(ctx.smCalls).toEqual([`recover:${mnemonic}`]);
});

test("a failed login leaves no persisted pass and does not activate", async () => {
  const ctx = setup();

  ctx.setRegistrationImplementation(async () => null);

  const result = await ctx.controller.login(ctx.storage, undefined, "15m");

  expect(result).toBeUndefined();
  expect(ctx.storage.values.has(PASS_KEY)).toBe(false);
  expect(ctx.user.state).toBe("inactive");
  expect(ctx.serviceCalls).toEqual([]);
});
