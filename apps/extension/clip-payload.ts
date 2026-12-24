import type { ClipPayload } from "./clip-protocol";

export const EXTRACTOR_FILE = "extractor.js";
export const EXTRACTION_RESULT_KEY = "__notesx2_clip_extraction__";

export const CLIP_LIMITS = {
  title: 2_000,
  selection: 1_000_000,
  url: 8_192,
  content: 1_000_000,
  metadata: 2_000,
  description: 10_000,
  clippedAt: 64,
  extractorType: 100,
  wordCount: 10_000_000,
} as const;

export interface ClipFallback {
  title: string;
  url: string;
  selection?: string;
}

function textValue(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function selectionValue(value: unknown): string {
  return typeof value === "string" ? value.slice(0, CLIP_LIMITS.selection) : "";
}

const MARKDOWN_IMAGE_PATTERN = /!\[([^\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g;
const MARKDOWN_REFERENCE_IMAGE_PATTERN = /!\[([^\]\n]*)\]\[[^\]\n]*\]/g;

function stripMarkdownImages(content: string): string {
  return content
    .replace(MARKDOWN_IMAGE_PATTERN, "$1")
    .replace(MARKDOWN_REFERENCE_IMAGE_PATTERN, "$1");
}

function contentValue(value: unknown): string {
  return typeof value === "string" ? stripMarkdownImages(value).slice(0, CLIP_LIMITS.content) : "";
}

function normalizeWordCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;

  return Math.min(Math.trunc(value), CLIP_LIMITS.wordCount);
}

function normalizeClippedAt(value: unknown): string {
  if (typeof value !== "string") return "";

  const trimmed = value.trim();

  if (!trimmed || trimmed.length > CLIP_LIMITS.clippedAt) return "";
  if (Number.isNaN(Date.parse(trimmed))) return "";

  return trimmed;
}

export function normalizeHttpUrl(value: unknown): string {
  if (typeof value !== "string") return "";

  const trimmed = value.trim();

  if (!trimmed || trimmed.length > CLIP_LIMITS.url) return "";

  try {
    const parsed = new URL(trimmed);

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";

    return parsed.href;
  } catch {
    return "";
  }
}

export function buildExtractedClipPayload(
  raw: unknown,
  fallback: ClipFallback,
): ClipPayload | null {
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const content = contentValue(record.content);
  const wordCount = normalizeWordCount(record.wordCount);

  if (!content.trim() || wordCount <= 0) return null;

  const url = normalizeHttpUrl(record.url) || normalizeHttpUrl(fallback.url);

  if (!url) return null;

  const payload: ClipPayload = {
    title:
      textValue(record.title, CLIP_LIMITS.title) || textValue(fallback.title, CLIP_LIMITS.title),
    url,
    selection: selectionValue(record.selection) || selectionValue(fallback.selection),
    content,
    author: textValue(record.author, CLIP_LIMITS.metadata),
    published: textValue(record.published, CLIP_LIMITS.metadata),
    site: textValue(record.site, CLIP_LIMITS.metadata),
    domain: textValue(record.domain, CLIP_LIMITS.metadata),
    description: textValue(record.description, CLIP_LIMITS.description),
    language: textValue(record.language, CLIP_LIMITS.metadata),
    wordCount,
    clippedAt: normalizeClippedAt(record.clippedAt) || new Date().toISOString(),
  };

  const extractorType = textValue(record.extractorType, CLIP_LIMITS.extractorType);

  if (extractorType) payload.extractorType = extractorType;

  return payload;
}

export function buildLinkOnlyClipPayload(fallback: ClipFallback): ClipPayload {
  return {
    title: typeof fallback.title === "string" ? fallback.title.slice(0, CLIP_LIMITS.title) : "",
    url: typeof fallback.url === "string" ? fallback.url : "",
    selection: selectionValue(fallback.selection),
  };
}
