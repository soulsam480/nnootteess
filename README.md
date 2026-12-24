### NOTESx2

[![GitHub Release](https://img.shields.io/github/v/release/soulsam480/nnootteess)](https://github.com/soulsam480/nnootteess/releases/latest)

> P2P synced and E2E encrypted note taking in all your browsers

### AI-assisted changes

The app was originally written without AI assistance. Later changes may be AI-assisted, including the GenosDB 0.37 migration.

### How to use

- Open the web app at https://notes.sambitsahoo.com and create a vault
- copy/save the vault key
- add notes/snippets

### Upgrading from 0.33.x

- Update every device that opens the vault. Old tabs cannot read the new format.
- Open with your vault key once. Notes are re-encrypted in place during login. If you close the tab, the next login finishes the rest.
- Passkeys from the old version are not read. Create a new one in Settings after the upgrade.

### Features

- Vaults open with a vault key, same key on any device, auto-unlock for 15m
- P2P sync over WebRTC, E2E encrypted, nothing stored on a server
- Markdown notes, JS/TS/JSON snippets
- Vim mode, Prettier with Mod-Shift-F
- Split panes, tabs, Cmd-K search, auto-save
- Sidebar and theme sync across devices
- Export all as zip

### Tech Stack

- Vue 3 + TypeScript
- @atomic-editor/editor (CodeMirror 6 markdown with inline live preview)
- CodeMirror 6 + Prettier (snippets)
- GenosDB (P2P sync + vault identity)

### Development

```bash
bun install
bun run dev
```

### Build

```bash
bun run build
```

Release zip will be in `release/`.

### Screenshots

<img width="1279" height="1133" alt="image" src="https://github.com/user-attachments/assets/28f6c6fa-39d8-4dfd-92b2-125ebd708ddd" />
<img width="1279" height="1133" alt="image" src="https://github.com/user-attachments/assets/5dbf3985-92f6-4177-a356-e887a861c838" />
<img width="1279" height="1133" alt="image" src="https://github.com/user-attachments/assets/009707bb-030e-49ee-a490-996938f9b9b0" />
<img width="1279" height="1133" alt="image" src="https://github.com/user-attachments/assets/1d9c36a3-8783-4277-9629-534cd72e1d8f" />
<img width="1279" height="1133" alt="image" src="https://github.com/user-attachments/assets/58ff36d7-89df-4567-af4f-405637dde547" />
<img width="1279" height="1133" alt="image" src="https://github.com/user-attachments/assets/d9c83512-a2ac-433c-8b72-90ee4d37a6fe" />
<img width="412" height="924" alt="image" src="https://github.com/user-attachments/assets/f9abcf7f-fa35-4486-99ac-25da345fd7a0" />
<img width="412" height="924" alt="image" src="https://github.com/user-attachments/assets/78133747-ddce-4fd5-be29-b7470330ad13" />
<img width="412" height="924" alt="image" src="https://github.com/user-attachments/assets/756a0af7-6cb1-458b-8ad1-6b80fcc2c512" />
