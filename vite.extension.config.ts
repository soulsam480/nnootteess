import { crx } from "@crxjs/vite-plugin";
import { defineConfig } from "vite";
import zip from "vite-plugin-zip-pack";
import manifest from "./manifest.config.ts";
import { name } from "./package.json" with { type: "json" };

export default defineConfig({
  publicDir: "public",
  build: {
    outDir: "dist-extension",
    copyPublicDir: false,
  },
  plugins: [
    crx({ manifest }),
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
