import { expect, test } from "bun:test";
import {
  DEVELOPMENT_APP_TAB_PATTERNS,
  PRODUCTION_APP_TAB_PATTERNS,
} from "./apps/extension/clip-protocol";
import { createManifest } from "./manifest.config";

test("production manifest only matches the production app origin", () => {
  const manifest = createManifest(false) as {
    name?: string;
    content_scripts?: Array<{ matches?: string[] }>;
  };

  expect(manifest.name).toBe("notesx2");
  expect(manifest.content_scripts?.[0]?.matches).toEqual([...PRODUCTION_APP_TAB_PATTERNS]);
});

test("development manifest keeps local app origins", () => {
  const manifest = createManifest(true) as {
    name?: string;
    content_scripts?: Array<{ matches?: string[] }>;
  };

  expect(manifest.name).toBe("notesx2-dev");
  expect(manifest.content_scripts?.[0]?.matches).toEqual([...DEVELOPMENT_APP_TAB_PATTERNS]);
});
