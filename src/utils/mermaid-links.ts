import { safeExternalUrl } from "@atomic-editor/editor";

export const MERMAID_DIAGRAM_SELECTOR = ".cm-atomic-mermaid-diagram";

const SAFE_EXTERNAL_SCHEME = /^(?:https?|mailto|tel):/i;

export function safeMermaidExternalUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;

  const trimmed = raw.trim();

  if (!trimmed || !SAFE_EXTERNAL_SCHEME.test(trimmed)) return null;

  return safeExternalUrl(trimmed);
}

export function mermaidAnchorFromEvent(target: EventTarget | null): Element | null {
  if (!target || typeof (target as Element).closest !== "function") return null;

  const anchor = (target as Element).closest("a");

  if (!anchor || !anchor.closest(MERMAID_DIAGRAM_SELECTOR)) return null;

  return anchor;
}

export function openMermaidAnchor(anchor: Element): boolean {
  if (!anchor.closest(MERMAID_DIAGRAM_SELECTOR)) return false;

  const href = anchor.getAttribute("href") ?? anchor.getAttribute("xlink:href");
  const safe = safeMermaidExternalUrl(href);

  if (!safe) return false;

  try {
    window.open(safe, "_blank", "noopener,noreferrer");
    return true;
  } catch {
    return false;
  }
}

function suppressEvent(event: Event): void {
  event.preventDefault();
  event.stopPropagation();

  if (typeof event.stopImmediatePropagation === "function") {
    event.stopImmediatePropagation();
  }
}

function handleMermaidPointer(event: MouseEvent): void {
  if (event.type === "click" && event.button !== 0) return;
  if (event.type === "auxclick" && event.button !== 1) return;

  const anchor = mermaidAnchorFromEvent(event.target);

  if (!anchor) return;

  suppressEvent(event);
  openMermaidAnchor(anchor);
}

function handleMermaidKeydown(event: KeyboardEvent): void {
  if (event.key !== "Enter" && event.key !== " ") return;

  const anchor = mermaidAnchorFromEvent(event.target);

  if (!anchor) return;

  suppressEvent(event);
  openMermaidAnchor(anchor);
}

export function installMermaidLinkHandler(doc: Document = document): () => void {
  doc.addEventListener("click", handleMermaidPointer, true);
  doc.addEventListener("auxclick", handleMermaidPointer, true);
  doc.addEventListener("keydown", handleMermaidKeydown, true);

  return () => {
    doc.removeEventListener("click", handleMermaidPointer, true);
    doc.removeEventListener("auxclick", handleMermaidPointer, true);
    doc.removeEventListener("keydown", handleMermaidKeydown, true);
  };
}
