export const CLIP_REQUEST_KIND = "notesx2-clip-request";
export const CLIP_RESULT_KIND = "notesx2-clip-result";
export const EXTENSION_MESSAGE_SOURCE = "notesx2-extension";
export const APP_MESSAGE_SOURCE = "notesx2-app";

export const CLIP_RESULT_TIMEOUT_MS = 400;

export const PRODUCTION_APP_TAB_PATTERNS = ["https://notes.sambitsahoo.com/*"] as const;

export const DEVELOPMENT_APP_TAB_PATTERNS = [
  ...PRODUCTION_APP_TAB_PATTERNS,
  "https://notesx2.test/*",
  "http://127.0.0.1:5173/*",
  "http://localhost:5173/*",
  "http://127.0.0.1:5174/*",
  "http://localhost:5174/*",
] as const;

export function appTabPatterns(isDev: boolean): string[] {
  return [...(isDev ? DEVELOPMENT_APP_TAB_PATTERNS : PRODUCTION_APP_TAB_PATTERNS)];
}

export const APP_TAB_PATTERNS: readonly string[] = import.meta.env?.DEV
  ? DEVELOPMENT_APP_TAB_PATTERNS
  : PRODUCTION_APP_TAB_PATTERNS;

export interface ClipPayload {
  title: string;
  url: string;
  selection: string;
  content?: string;
  author?: string;
  published?: string;
  site?: string;
  domain?: string;
  description?: string;
  language?: string;
  wordCount?: number;
  clippedAt?: string;
  extractorType?: string;
}

export interface ClipRequestMessage {
  kind: typeof CLIP_REQUEST_KIND;
  requestId: string;
  clip: ClipPayload;
}

export interface ClipResponse {
  handled: boolean;
}

export interface ClipResultMessage {
  source: typeof APP_MESSAGE_SOURCE;
  kind: typeof CLIP_RESULT_KIND;
  requestId: string;
  handled: boolean;
}

export function createRequestId(): string {
  return crypto.randomUUID();
}

export function isClipableUrl(url: string | undefined): url is string {
  if (!url) return false;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  // Chrome blocks scripting on the Web Store, so there is nothing to clip there.
  if (parsed.hostname === "chromewebstore.google.com") return false;
  if (parsed.hostname === "chrome.google.com" && parsed.pathname.startsWith("/webstore")) {
    return false;
  }

  return true;
}
