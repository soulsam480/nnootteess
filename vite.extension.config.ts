import { crx } from "@crxjs/vite-plugin";
import { resolve } from "node:path";
import { build as viteBuild, defineConfig, type Plugin } from "vite";
import zip from "vite-plugin-zip-pack";
import manifest from "./manifest.config.ts";
import { name } from "./package.json" with { type: "json" };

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

export default defineConfig({
  publicDir: "public",
  build: {
    outDir: "dist-extension",
    copyPublicDir: false,
  },
  plugins: [
    crx({ manifest }),
    clipExtractor(),
    zip({ inDir: "dist-extension", outDir: "release", outFileName: `${name}.zip` }),
  ],
  server: {
    port: 5175,
    strictPort: true,
    cors: {
      origin: [/chrome-extension:\/\//],
    },
  },
});
