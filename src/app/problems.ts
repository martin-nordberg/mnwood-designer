/**
 * Problems [UI-04]: features contribute lists (collisions, invalid joints, grain warnings), and
 * the drawer shows them grouped, with a count badge, click to select.
 */

import { type Accessor, createMemo, createSignal } from "solid-js";
import type { SelItem } from "./selection.ts";

export type ProblemKind = "overlap" | "joint" | "grain" | "movement" | "geometry" | "other";

export interface Problem {
  /** Stable for the same problem across evaluations. */
  id: string;
  kind: ProblemKind;
  severity: "error" | "warning";
  message: string;
  /** What to select when the problem is clicked. */
  items: SelItem[];
}

export const PROBLEM_GROUPS: Record<ProblemKind, string> = {
  overlap: "Overlapping parts",
  joint: "Invalid joints",
  grain: "Grain direction",
  movement: "Wood movement",
  geometry: "Geometry",
  other: "Other",
};

export interface Problems {
  all: Accessor<Problem[]>;
  /** Add a source of problems; returns a function that removes it. */
  register(source: string, problems: Accessor<Problem[]>): () => void;
}

export function createProblems(): Problems {
  const [sources, setSources] = createSignal<ReadonlyMap<string, Accessor<Problem[]>>>(new Map());
  const all = createMemo(() => {
    const out: Problem[] = [];
    for (const get of sources().values()) out.push(...get());
    return out.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "error" ? -1 : 1));
  });
  return {
    all,
    register(source, problems) {
      setSources((cur) => new Map(cur).set(source, problems));
      return () =>
        setSources((cur) => {
          const next = new Map(cur);
          next.delete(source);
          return next;
        });
    },
  };
}
