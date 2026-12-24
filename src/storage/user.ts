// NOTE:
// Vault identity and ownership are not server-enforced:
// 1. As soon as you register/login, you promote yourself to superadmin.
// 2. All of your logins across devices can then have full access to your data.
// 3. The mnemonic is stored in sessionStorage only for the selected TTL and is cleared on expiry/logout.

import { db, sm } from "@/storage/db";
import { migrateNotesForCurrentUser } from "@/storage/migration";
import { forgetLegacyKey } from "@/storage/notes";
import { startState } from "@/storage/state";
import { reactive } from "vue";
import { startClips } from "@/storage/clips";
import { startNotes } from "@/storage/notes";
import { startTabGroups } from "@/storage/tabGroups";
import { startDirectory } from "@/storage/directory";
import {
  createVaultSession,
  PASS_KEY,
  type PersistedMemonic,
  type Ttl,
  type VaultSessionUser,
} from "@/storage/vault-session";

export type { PersistedMemonic, Ttl };

const user = reactive<VaultSessionUser>({
  id: null,
  state: "inactive",
});

const session = createVaultSession({
  user,
  sm,
  db,
  migrateNotes: migrateNotesForCurrentUser,
  forgetLegacyKey,
  startState,
  startNotes,
  startClips,
  startDirectory,
  startTabGroups,
});

sm().setSecurityStateChangeCallback(session.handleSecurityState);

const { login, logout, tryRecoverAndLogin, getPrivateKey } = session;

export { login, user, tryRecoverAndLogin, logout, getPrivateKey, PASS_KEY };
