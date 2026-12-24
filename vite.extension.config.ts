import { crx } from "@crxjs/vite-plugin";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build as viteBuild, defineConfig, type Plugin } from "vite";
import zip from "vite-plugin-zip-pack";
import { createManifest } from "./manifest.config.ts";
import { name } from "./package.json" with { type: "json" };

function stripContentScriptWar(): Plugin {
  return {
    name: "notesx2-strip-content-script-war",
    apply: "build",
    enforce: "post",
    async writeBundle(options) {
      const manifestPath = resolve(options.dir ?? "dist-extension", "manifest.json");
      const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as {
        content_scripts?: Array<{ js?: string[] }>;
        web_accessible_resources?: Array<{ resources?: string[] }>;
      };
      const contentScriptFiles = new Set(
        (manifest.content_scripts ?? []).flatMap((script) => script.js ?? []),
      );
      const resources = manifest.web_accessible_resources;

      if (!resources || contentScriptFiles.size === 0) return;

      const remaining = resources
        .map((entry) => ({
          ...entry,
          resources: (entry.resources ?? []).filter(
            (resource) => !contentScriptFiles.has(resource),
          ),
        }))
        .filter((entry) => (entry.resources?.length ?? 0) > 0);

      if (
        remaining.length === resources.length &&
        remaining.every(
          (entry, index) => entry.resources?.length === resources[index]?.resources?.length,
        )
      ) {
        return;
      }

      if (remaining.length === 0) {
        delete manifest.web_accessible_resources;
      } else {
        manifest.web_accessible_resources = remaining;
      }

      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    },
  };
}

function clipExtractor(): Plugin {
  async function buildExtractor() {
    await viteBuild({
      configFile: false,
      root: import.meta.dirname,
      publicDir: false,
      logLevel: "warn",
      build: {
        outDir: "dist-extension",
        emptyOutDir: false,
        target: "es2022",
        lib: {
          entry: resolve(import.meta.dirname, "apps/extension/extractor.ts"),
          name: "Notesx2ClipExtractor",
          formats: ["iife"],
          fileName: () => "extractor.js",
        },
      },
    });
  }

  return {
    name: "notesx2-clip-extractor",
    enforce: "post",
    async configureServer() {
      await buildExtractor();
    },
    closeBundle: {
      sequential: true,
      async handler() {
        await buildExtractor();
      },
    },
  };
}

export default defineConfig(({ mode }) => ({
  publicDir: "public",
  build: {
    outDir: "dist-extension",
    copyPublicDir: false,
  },
  plugins: [
    crx({ manifest: createManifest(mode === "development") }),
    clipExtractor(),
    stripContentScriptWar(),
    zip({ inDir: "dist-extension", outDir: "release", outFileName: `${name}.zip` }),
  ],
  server: {
    port: 5175,
    strictPort: true,
    cors: {
      origin: [/chrome-extension:\/\//],
    },
  },
}));
