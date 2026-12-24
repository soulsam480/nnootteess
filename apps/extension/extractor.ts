import { extractPageClip } from "./extract-page";
import { buildLinkOnlyClipPayload, EXTRACTION_RESULT_KEY } from "./clip-payload";
import type { ClipPayload } from "./clip-protocol";

let payload: ClipPayload;

try {
  const title = typeof document.title === "string" ? document.title : "";
  let selection = "";

  try {
    selection = window.getSelection()?.toString() ?? "";
  } catch {
    selection = "";
  }

  payload = extractPageClip({
    document,
    url: window.location.href,
    title,
    selection,
  });
} catch {
  payload = buildLinkOnlyClipPayload({ title: "", url: "", selection: "" });
}

(globalThis as Record<string, unknown>)[EXTRACTION_RESULT_KEY] = payload;
