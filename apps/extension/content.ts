import type { ClipPayload } from "./clip-protocol";

// Kept inline so the content script bundles with no imports and runs as-is.
const REQUEST_KIND = "notesx2-clip-request";
const RESULT_KIND = "notesx2-clip-result";
const EXTENSION_SOURCE = "notesx2-extension";
const APP_SOURCE = "notesx2-app";
const RESULT_TIMEOUT_MS = 400;
const MAX_REQUEST_ID_LENGTH = 128;

const OPTIONAL_STRING_FIELDS = [
  "content",
  "author",
  "published",
  "site",
  "domain",
  "description",
  "language",
  "clippedAt",
  "extractorType",
] as const;

interface ClipRequest {
  requestId: string;
  clip: ClipPayload;
}

function readClipRequest(message: unknown): ClipRequest | null {
  if (!message || typeof message !== "object") return null;

  const candidate = message as { kind?: unknown; requestId?: unknown; clip?: unknown };
  if (
    candidate.kind !== REQUEST_KIND ||
    typeof candidate.requestId !== "string" ||
    candidate.requestId.trim().length === 0 ||
    candidate.requestId.length > MAX_REQUEST_ID_LENGTH
  ) {
    return null;
  }
  if (!candidate.clip || typeof candidate.clip !== "object") return null;

  const clip = candidate.clip as Record<string, unknown>;
  const forwarded: ClipPayload = {
    title: typeof clip.title === "string" ? clip.title : "",
    url: typeof clip.url === "string" ? clip.url : "",
    selection: typeof clip.selection === "string" ? clip.selection : "",
  };

  for (const field of OPTIONAL_STRING_FIELDS) {
    if (typeof clip[field] === "string") forwarded[field] = clip[field] as string;
  }

  if (typeof clip.wordCount === "number") {
    forwarded.wordCount = clip.wordCount;
  }

  return {
    requestId: candidate.requestId,
    clip: forwarded,
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const request = readClipRequest(message);
  if (!request) return;

  let settled = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;

  const finish = (handled: boolean) => {
    if (settled) return;
    settled = true;
    window.removeEventListener("message", onPageMessage);
    if (timeout !== undefined) clearTimeout(timeout);
    sendResponse({ handled });
  };

  const onPageMessage = (event: MessageEvent) => {
    if (event.source !== window || event.origin !== window.location.origin) return;

    const data = event.data as {
      source?: unknown;
      kind?: unknown;
      requestId?: unknown;
      handled?: unknown;
    } | null;
    if (!data || typeof data !== "object") return;
    if (data.source !== APP_SOURCE || data.kind !== RESULT_KIND) return;
    if (data.requestId !== request.requestId) return;

    finish(data.handled === true);
  };

  timeout = setTimeout(() => finish(false), RESULT_TIMEOUT_MS);
  window.addEventListener("message", onPageMessage);

  try {
    window.postMessage(
      {
        source: EXTENSION_SOURCE,
        kind: REQUEST_KIND,
        requestId: request.requestId,
        clip: request.clip,
      },
      window.location.origin,
    );
  } catch {
    finish(false);
  }

  return !settled;
});
