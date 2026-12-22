import type { QueryOptions } from "genosdb";

export function clipQuery(address: string): QueryOptions {
  return {
    query: { type: "clip", owner: address },
    field: "created_at",
    order: "desc",
  };
}
