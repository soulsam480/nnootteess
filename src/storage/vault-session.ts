import { securityAction, type SecuritySnapshot, type UserState } from "@/storage/auth-state";
import { ref, type Ref } from "vue";

export type Ttl = "15m" | "1h" | "8h" | "1d";

export interface PersistedMemonic {
  mnemonic: string;
  at: number;
  ttl: Ttl;
}

export interface VaultSessionUser {
  id: string | null;
  state: UserState;
}

export interface PassStorage {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface VaultIdentity {
  address: string;
  mnemonic: string;
  privateKey?: string;
}

export interface VaultSecurityManager {
  loginOrRecoverUserWithMnemonic(mnemonic: string): Promise<VaultIdentity | null>;
  startNewUserRegistration(): Promise<VaultIdentity | null>;
  clearSecurity(): Promise<void>;
}

export type VaultStop = () => void;

export interface VaultSessionDeps<Db, Sm extends VaultSecurityManager> {
  user: VaultSessionUser;
  sm: () => Sm;
  db: () => Db;
  migrateNotes: (input: {
    db: Db;
    sm: Sm;
    address: string;
    privateKey: string;
  }) => Promise<unknown>;
  forgetLegacyKey: () => void;
  startState: (userId: string, isLoggedIn: Ref<boolean>) => Promise<VaultStop | undefined | void>;
  startNotes: (userId: string, isLoggedIn: Ref<boolean>) => Promise<VaultStop | undefined | void>;
  startClips: (userId: string, isLoggedIn: Ref<boolean>) => Promise<VaultStop | undefined | void>;
  startDirectory: (
    userId: string,
    isLoggedIn: Ref<boolean>,
  ) => Promise<VaultStop | undefined | void>;
  startTabGroups: (userId: string, isLoggedIn: Ref<boolean>) => Promise<void>;
}

const TTL_TO_MS: Record<Ttl, number> = {
  "15m": 15 * 60 * 1000,
  "1h": 60 * 60 * 1000,
  "8h": 8 * 60 * 60 * 1000,
  "1d": 24 * 60 * 60 * 1000,
};

export const PASS_KEY = "__pass__";
const DEFAULT_TTL: Ttl = "15m";
const MAX_PERSISTED_MNEMONIC_LENGTH = 1024;

function normalizeTtl(value: unknown): Ttl {
  return typeof value === "string" && Object.hasOwn(TTL_TO_MS, value)
    ? (value as Ttl)
    : DEFAULT_TTL;
}

function parsePersistedMnemonic(value: unknown, now: number): PersistedMemonic | null {
  if (!value || typeof value !== "object") return null;

  const { mnemonic, at, ttl } = value as Record<string, unknown>;

  if (
    typeof mnemonic !== "string" ||
    mnemonic.trim().length === 0 ||
    mnemonic.length > MAX_PERSISTED_MNEMONIC_LENGTH
  ) {
    return null;
  }
  if (typeof at !== "number" || !Number.isFinite(at) || at <= 0 || at > now) return null;
  if (typeof ttl !== "string" || !Object.hasOwn(TTL_TO_MS, ttl)) return null;

  return { mnemonic, at, ttl: ttl as Ttl };
}

export function createVaultSession<Db, Sm extends VaultSecurityManager>(
  deps: VaultSessionDeps<Db, Sm>,
) {
  const { user, sm, db, migrateNotes, forgetLegacyKey, startState, startNotes, startClips } = deps;
  const { startDirectory, startTabGroups } = deps;

  let privateKey: string | null = null;
  let activating = false;
  let passStorage: PassStorage | null = null;
  let passExpiryTimer: ReturnType<typeof setTimeout> | null = null;
  let vaultSession: Ref<boolean> | null = null;
  let vaultStops: VaultStop[] = [];

  function getPrivateKey(): string | null {
    return privateKey;
  }

  function clearPassExpiryTimer() {
    if (passExpiryTimer !== null) {
      clearTimeout(passExpiryTimer);
      passExpiryTimer = null;
    }
  }

  function removeStoredPass() {
    const storage = passStorage;

    if (storage) {
      try {
        void storage.remove(PASS_KEY).catch((error) => {
          console.warn("[auth] could not clear persisted mnemonic", error);
        });
      } catch (error) {
        console.warn("[auth] could not clear persisted mnemonic", error);
      }
      return;
    }

    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.removeItem(PASS_KEY);
      }
    } catch {}
  }

  function schedulePassExpiry(storage: PassStorage, at: number, ttl: Ttl) {
    clearPassExpiryTimer();
    passStorage = storage;

    const remaining = at + TTL_TO_MS[ttl] - Date.now();

    if (!Number.isFinite(remaining) || remaining <= 0) {
      void expirePersistedPass(storage);
      return;
    }

    passExpiryTimer = setTimeout(() => {
      passExpiryTimer = null;
      void expirePersistedPass(storage);
    }, remaining);
  }

  async function expirePersistedPass(storage: PassStorage) {
    try {
      await logout(storage);
    } catch (error) {
      console.warn("[auth] could not expire vault session", error);
    }
  }

  function stopVaultServices() {
    if (vaultSession) {
      vaultSession.value = false;
      vaultSession = null;
    }

    const stops = vaultStops;

    vaultStops = [];

    for (const stop of stops) {
      try {
        stop();
      } catch (error) {
        console.error("[vault] failed to stop listener", error);
      }
    }
  }

  function trackVaultStart(start: Promise<VaultStop | undefined | void>, session: Ref<boolean>) {
    start
      .then((stop) => {
        if (typeof stop !== "function") return;

        if (vaultSession !== session) {
          try {
            stop();
          } catch (error) {
            console.error("[vault] failed to stop listener", error);
          }
          return;
        }

        vaultStops.push(stop);
      })
      .catch((error) => console.error("[vault] failed to start listener", error));
  }

  function activate(activeAddress: string) {
    if (user.state === "copying") {
      return;
    }

    if (user.state === "authenticated" && user.id === activeAddress) {
      return;
    }

    stopVaultServices();

    const session = ref(true);

    vaultSession = session;
    user.id = activeAddress;
    user.state = "authenticated";

    trackVaultStart(startState(activeAddress, session), session);
    trackVaultStart(startNotes(activeAddress, session), session);
    trackVaultStart(startClips(activeAddress, session), session);
    trackVaultStart(startDirectory(activeAddress, session), session);
    startTabGroups(activeAddress, session).catch((error) =>
      console.error("[vault] failed to start tab groups", error),
    );
  }

  function deactivate() {
    const hadSession =
      user.state === "authenticated" || privateKey !== null || vaultSession !== null;

    stopVaultServices();
    clearPassExpiryTimer();
    user.id = null;
    user.state = "inactive";
    privateKey = null;

    if (hadSession) {
      removeStoredPass();
    }
  }

  function handleSecurityState(authState: SecuritySnapshot) {
    const action = securityAction(user.state, authState, activating);

    if (action.kind === "activate") {
      activate(action.address);
    } else if (action.kind === "deactivate") {
      deactivate();
    }
  }

  async function login(storage: PassStorage, previousMemonic?: string, ttl: Ttl = DEFAULT_TTL) {
    return await loginWithTiming(storage, previousMemonic, normalizeTtl(ttl), Date.now());
  }

  async function loginWithTiming(
    storage: PassStorage,
    previousMemonic: string | undefined,
    ttl: Ttl,
    persistedAt: number,
  ) {
    activating = true;
    passStorage = storage;
    let activatedAddress: string | null = null;

    try {
      const identity: VaultIdentity | null = previousMemonic
        ? await sm().loginOrRecoverUserWithMnemonic(previousMemonic)
        : await sm().startNewUserRegistration();

      if (!identity) {
        return;
      }

      const { address, mnemonic } = identity;
      activatedAddress = address;
      let activeIdentity: VaultIdentity | null = identity;

      if (!previousMemonic) {
        activeIdentity = await sm().loginOrRecoverUserWithMnemonic(mnemonic);
      }

      if (activeIdentity?.privateKey) {
        privateKey = activeIdentity.privateKey;

        try {
          await migrateNotes({ db: db(), sm: sm(), address, privateKey });
        } catch (error) {
          console.error("[migration] sweep failed", error);
        }
      }

      await persistMnemonicUnsafe(mnemonic, storage, ttl, persistedAt);

      return { address, mnemonic };
    } finally {
      if (activatedAddress) {
        activate(activatedAddress);
      }

      activating = false;
    }
  }

  async function logout(storage: PassStorage) {
    passStorage = storage;
    clearPassExpiryTimer();

    try {
      await sm().clearSecurity();
    } finally {
      try {
        await storage.remove(PASS_KEY);
      } finally {
        deactivate();
        forgetLegacyKey();
      }
    }
  }

  async function persistMnemonicUnsafe(
    mnemonic: string,
    storage: PassStorage,
    ttl: Ttl,
    at = Date.now(),
  ) {
    passStorage = storage;
    const safeAt = Number.isFinite(at) && at > 0 ? at : Date.now();

    await storage.set(PASS_KEY, {
      mnemonic,
      at: safeAt,
      ttl,
    } satisfies PersistedMemonic);
    schedulePassExpiry(storage, safeAt, ttl);
  }

  async function tryRecoverAndLogin(storage: PassStorage) {
    passStorage = storage;
    const stored = await storage.get<unknown>(PASS_KEY);

    if (stored === null || stored === undefined) {
      clearPassExpiryTimer();
      return;
    }

    const now = Date.now();
    const record = parsePersistedMnemonic(stored, now);

    if (!record || record.at + TTL_TO_MS[record.ttl] <= now) {
      clearPassExpiryTimer();
      await storage.remove(PASS_KEY);
      return;
    }

    try {
      await loginWithTiming(storage, record.mnemonic, record.ttl, record.at);
    } catch (error) {
      clearPassExpiryTimer();

      try {
        await storage.remove(PASS_KEY);
      } catch {}

      console.warn("[auth] could not recover persisted vault session", error);
    }
  }

  return {
    activate,
    deactivate,
    getPrivateKey,
    handleSecurityState,
    login,
    logout,
    tryRecoverAndLogin,
  };
}
