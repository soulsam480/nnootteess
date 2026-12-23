import { defineManifest } from "@crxjs/vite-plugin";
import pkg from "./package.json" with { type: "json" };
import { APP_TAB_PATTERNS } from "./apps/extension/clip-protocol.ts";

export default defineManifest({
  manifest_version: 3,
  name: process.env.NODE_ENV === "development" ? `${pkg.name}-dev` : pkg.name,
  version: pkg.version,
  icons: {
    16: "public/icon-16.png",
    32: "public/icon-32.png",
    48: "public/icon-48.png",
    128: "public/icon-128.png",
  },
  action: {
    default_title: "Clip to NOTESx2",
    default_icon: {
      16: "public/icon-16.png",
      32: "public/icon-32.png",
      48: "public/icon-48.png",
      128: "public/icon-128.png",
    },
  },
  background: {
    service_worker: "apps/extension/background.ts",
    type: "module",
  },
  content_scripts: [
    {
      matches: [...APP_TAB_PATTERNS],
      js: ["apps/extension/content.ts"],
      run_at: "document_idle",
    },
  ],
  permissions: ["activeTab", "scripting", "tabs"],
});
