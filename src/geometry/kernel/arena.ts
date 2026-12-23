/** Scoped ownership of kernel solids: everything created in the scope is freed at its end [NFR-23]. */

import type { Kernel, Solid } from "./interface.ts";

export interface Arena {
  own<S extends Solid>(s: S): S;
  /** Take a solid out of the arena, so it outlives the scope. */
  keep<S extends Solid>(s: S): S;
}

export function withArena<T>(k: Kernel, fn: (a: Arena) => T): T {
  const owned = new Set<Solid>();
  const arena: Arena = {
    own: (s) => {
      owned.add(s);
      return s;
    },
    keep: (s) => {
      owned.delete(s);
      return s;
    },
  };
  try {
    return fn(arena);
  } finally {
    k.dispose(...owned);
  }
}
