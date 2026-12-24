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

export interface ClipRequest {
  requestId: string;
  clip: ClipPayload;
}

export const CLIP_REQUEST_ID_MAX_LENGTH = 128;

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

export function parseHttpUrl(value: string): URL | null {
  try {
    const url = new URL(value);

    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function parseOptionalString(
  value: unknown,
  maxLength: number,
  validate?: (value: string) => boolean,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length > maxLength) return null;
  if (value.length > 0 && validate && !validate(value)) return null;

  return value;
}

const OPTIONAL_STRING_FIELDS = [
  { key: "content", maxLength: CLIP_LIMITS.content },
  { key: "author", maxLength: CLIP_LIMITS.metadata },
  { key: "published", maxLength: CLIP_LIMITS.metadata },
  { key: "site", maxLength: CLIP_LIMITS.metadata },
  { key: "domain", maxLength: CLIP_LIMITS.metadata },
  { key: "description", maxLength: CLIP_LIMITS.description },
  { key: "language", maxLength: CLIP_LIMITS.metadata },
  {
    key: "clippedAt",
    maxLength: CLIP_LIMITS.clippedAt,
    validate: (value: string) => !Number.isNaN(Date.parse(value)),
  },
  { key: "extractorType", maxLength: CLIP_LIMITS.extractorType },
] as const;

export function parseClipMessage(data: unknown): ClipRequest | null {
  if (!data || typeof data !== "object") {
    return null;
  }

  const message = data as Record<string, unknown>;

  if (message.source !== "notesx2-extension" || message.kind !== "notesx2-clip-request") {
    return null;
  }

  if (
    typeof message.requestId !== "string" ||
    message.requestId.trim().length === 0 ||
    message.requestId.length > CLIP_REQUEST_ID_MAX_LENGTH
  ) {
    return null;
  }

  const clip = message.clip;

  if (!clip || typeof clip !== "object") {
    return null;
  }

  const source = clip as Record<string, unknown>;
  const { title, url, selection } = source;

  if (typeof title !== "string" || typeof url !== "string" || typeof selection !== "string") {
    return null;
  }

  if (
    title.length > CLIP_LIMITS.title ||
    selection.length > CLIP_LIMITS.selection ||
    url.length > CLIP_LIMITS.url
  ) {
    return null;
  }

  if (!parseHttpUrl(url)) {
    return null;
  }

  const parsed: ClipPayload = { title, url, selection };

  for (const field of OPTIONAL_STRING_FIELDS) {
    const value = parseOptionalString(
      source[field.key],
      field.maxLength,
      "validate" in field ? field.validate : undefined,
    );

    if (value === null) {
      return null;
    }

    if (value !== undefined) {
      parsed[field.key] = value;
    }
  }

  if (source.wordCount !== undefined) {
    const wordCount = source.wordCount;

    if (
      typeof wordCount !== "number" ||
      !Number.isInteger(wordCount) ||
      wordCount < 0 ||
      wordCount > CLIP_LIMITS.wordCount
    ) {
      return null;
    }

    parsed.wordCount = wordCount;
  }

  return {
    requestId: message.requestId,
    clip: parsed,
  };
}
