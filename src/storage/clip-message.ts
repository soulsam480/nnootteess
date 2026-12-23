export interface ClipRequest {
  requestId: string;
  clip: {
    title: string;
    url: string;
    selection: string;
  };
}

export function parseHttpUrl(value: string): URL | null {
  try {
    const url = new URL(value);

    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

export function parseClipMessage(data: unknown): ClipRequest | null {
  if (!data || typeof data !== "object") {
    return null;
  }

  const message = data as Record<string, unknown>;

  if (message.source !== "notesx2-extension" || message.kind !== "notesx2-clip-request") {
    return null;
  }

  if (typeof message.requestId !== "string" || message.requestId.trim().length === 0) {
    return null;
  }

  const clip = message.clip;

  if (!clip || typeof clip !== "object") {
    return null;
  }

  const { title, url, selection } = clip as Record<string, unknown>;

  if (typeof title !== "string" || typeof url !== "string" || typeof selection !== "string") {
    return null;
  }

  if (!parseHttpUrl(url)) {
    return null;
  }

  return {
    requestId: message.requestId,
    clip: { title, url, selection },
  };
}
