import { parseClipMessage, type ClipRequest } from "@/storage/clip-message";

const MAX_REMEMBERED_REQUESTS = 100;

export interface ClipResultMessage {
  source: "notesx2-app";
  kind: "notesx2-clip-result";
  requestId: string;
  handled: true;
}

export interface ClipReceiverOptions {
  source: unknown;
  origin: string;
  isAuthenticated: () => boolean;
  postMessage: (message: ClipResultMessage, targetOrigin: string) => void;
  createClip: (clip: ClipRequest["clip"]) => Promise<unknown>;
  onError?: (error: unknown) => void;
  maxSeen?: number;
}

export interface ClipReceiverController {
  handleMessage: (event: { source: unknown; origin: string; data: unknown }) => void;
}

export function createClipReceiverController(options: ClipReceiverOptions): ClipReceiverController {
  const seen = new Set<string>();
  const maxSeen = options.maxSeen ?? MAX_REMEMBERED_REQUESTS;
  const onError =
    options.onError ??
    ((error: unknown) => console.error("[clip-receiver] could not save clip", error));

  function ack(requestId: string) {
    options.postMessage(
      {
        source: "notesx2-app",
        kind: "notesx2-clip-result",
        requestId,
        handled: true,
      },
      options.origin,
    );
  }

  function remember(requestId: string) {
    seen.add(requestId);

    while (seen.size > maxSeen) {
      const oldest = seen.values().next().value;

      if (oldest === undefined) {
        break;
      }

      seen.delete(oldest);
    }
  }

  function handleMessage(event: { source: unknown; origin: string; data: unknown }) {
    if (event.source !== options.source || event.origin !== options.origin) {
      return;
    }

    const request = parseClipMessage(event.data);

    if (!request) {
      return;
    }

    if (!options.isAuthenticated()) {
      return;
    }

    if (seen.has(request.requestId)) {
      ack(request.requestId);
      return;
    }

    remember(request.requestId);
    ack(request.requestId);

    try {
      void options.createClip(request.clip).catch(onError);
    } catch (error) {
      onError(error);
    }
  }

  return { handleMessage };
}
