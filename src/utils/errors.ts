export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  return fallback;
}

export function isNotFoundError(error: unknown, entity: "note" | "clip"): boolean {
  return error instanceof Error && error.message === `${entity} not found`;
}
