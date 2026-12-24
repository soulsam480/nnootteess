import {
  APP_TAB_PATTERNS,
  CLIP_REQUEST_KIND,
  createRequestId,
  isClipableUrl,
  type ClipPayload,
  type ClipRequestMessage,
  type ClipResponse,
} from "./clip-protocol";
import {
  buildExtractedClipPayload,
  buildLinkOnlyClipPayload,
  EXTRACTION_RESULT_KEY,
  EXTRACTOR_FILE,
} from "./clip-payload";

interface AppTab {
  id?: number;
  lastAccessed?: number;
}

chrome.action.onClicked.addListener((tab) => handleActionClick(tab));

const clipsInFlight = new Set<number>();

async function handleActionClick(tab: chrome.tabs.Tab): Promise<void> {
  const url = tab.url;
  const tabId = tab.id;
  if (typeof tabId !== "number" || tabId < 0 || !isClipableUrl(url) || clipsInFlight.has(tabId)) {
    return;
  }

  clipsInFlight.add(tabId);
  try {
    const request: ClipRequestMessage = {
      kind: CLIP_REQUEST_KIND,
      requestId: createRequestId(),
      clip: await extractClip(tabId, tab, url),
    };
    const appTabs = await chrome.tabs.query({ url: [...APP_TAB_PATTERNS] });
    await dispatchClipRequest(request, appTabs);
  } catch {
    // A failed tab query means no app tab received the clip.
  } finally {
    clipsInFlight.delete(tabId);
  }
}

async function extractClip(tabId: number, tab: chrome.tabs.Tab, url: string): Promise<ClipPayload> {
  const fallback = { title: tab.title ?? "", url };
  const raw = await readExtraction(tabId);
  const extracted = buildExtractedClipPayload(raw, fallback);

  if (extracted) return extracted;

  const rawSelection =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>).selection : undefined;
  const selection = typeof rawSelection === "string" ? rawSelection : await readSelection(tabId);

  return buildLinkOnlyClipPayload({ ...fallback, selection });
}

async function readExtraction(tabId: number): Promise<unknown> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [EXTRACTOR_FILE],
    });
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: (key: string) => {
        const holder = globalThis as unknown as Record<string, unknown>;
        const value = holder[key];

        delete holder[key];

        return value;
      },
      args: [EXTRACTION_RESULT_KEY],
    });

    return results[0]?.result ?? null;
  } catch {
    return null;
  }
}

async function readSelection(tabId: number): Promise<string> {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => window.getSelection()?.toString() ?? "",
    });
    const selection = results[0]?.result;

    return typeof selection === "string" ? selection : "";
  } catch {
    return "";
  }
}

async function dispatchClipRequest(request: ClipRequestMessage, tabs: AppTab[]): Promise<boolean> {
  const seen = new Set<number>();

  for (const tab of orderByMostRecent(tabs)) {
    if (typeof tab.id !== "number" || seen.has(tab.id)) continue;
    seen.add(tab.id);

    try {
      const response = (await chrome.tabs.sendMessage(tab.id, request)) as ClipResponse | undefined;
      if (response?.handled === true) return true;
    } catch {
      // Tabs without a live content script reject; try the next app tab.
    }
  }

  return false;
}

function orderByMostRecent(tabs: AppTab[]): AppTab[] {
  const hasLastAccessed = tabs.some((tab) => typeof tab.lastAccessed === "number");
  if (!hasLastAccessed) return tabs;
  return [...tabs].sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
}
