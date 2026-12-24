/**
 * Selection [SEL-08..10, PROP-07, PROP-08]: UI state, never part of undo [HIST-03]. Items that
 * no longer exist in the model drop out of `items()` automatically.
 */

import { type Accessor, createMemo, createSignal } from "solid-js";
import { instancesUnder } from "../model/assemblies.ts";
import type {
  AsmId,
  DimKey,
  EdgeName,
  FaceName,
  InstId,
  JointId,
  Model,
  ShapingOpId,
} from "../model/types.ts";

export type SelItem =
  | { kind: "inst"; id: InstId }
  /** An assembly: selecting it selects its parts as a unit [ORG-01]. */
  | { kind: "asm"; id: AsmId }
  | { kind: "joint"; id: JointId }
  | { kind: "shaping"; inst: InstId; op: ShapingOpId }
  | { kind: "face"; inst: InstId; face: FaceName }
  | { kind: "edge"; inst: InstId; edge: EdgeName }
  | { kind: "dim"; key: DimKey };

export const selKey = (s: SelItem): string => {
  switch (s.kind) {
    case "inst":
    case "asm":
    case "joint":
      return `${s.kind}:${s.id}`;
    case "shaping":
      return `shaping:${s.inst}:${s.op}`;
    case "face":
      return `face:${s.inst}:${s.face}`;
    case "edge":
      return `edge:${s.inst}:${s.edge}`;
    case "dim":
      return `dim:${s.key}`;
  }
};

function exists(model: Model, s: SelItem): boolean {
  switch (s.kind) {
    case "inst":
      return !!model.instances[s.id];
    case "asm":
      return !!model.assemblies[s.id];
    case "joint":
      return !!model.joints[s.id];
    case "shaping": {
      const inst = model.instances[s.inst];
      return !!inst && !!model.definitions[inst.defId]?.shaping.some((o) => o.id === s.op);
    }
    case "face":
    case "edge":
      return !!model.instances[s.inst];
    case "dim":
      return true;
  }
}

export interface Selection {
  items: Accessor<SelItem[]>;
  /** Selected instance IDs, with every part of a selected assembly. */
  instances: Accessor<InstId[]>;
  set(items: SelItem[]): void;
  add(items: SelItem[]): void;
  toggle(item: SelItem): void;
  clear(): void;
  has(item: SelItem): boolean;
}

export function createSelection(model: Accessor<Model>): Selection {
  const [raw, setRaw] = createSignal<SelItem[]>([]);
  const items = createMemo(
    () => {
      const m = model();
      return raw().filter((s) => exists(m, s));
    },
    {
      equals: (a, b) =>
        a.length === b.length && a.every((x, i) => selKey(x) === selKey(b[i] as SelItem)),
    },
  );
  const instances = createMemo(
    () => {
      const m = model();
      return [
        ...new Set(
          items().flatMap((s) =>
            s.kind === "inst" ? [s.id] : s.kind === "asm" ? instancesUnder(m, s) : [],
          ),
        ),
      ];
    },
    {
      equals: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]),
    },
  );
  const keys = createMemo(() => new Set(items().map(selKey)));
  const dedupe = (list: SelItem[]) => {
    const seen = new Set<string>();
    return list.filter((s) => {
      const k = selKey(s);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };
  return {
    items,
    instances,
    set: (list) => setRaw(dedupe(list)),
    add: (list) => setRaw((cur) => dedupe([...cur, ...list])),
    toggle: (item) =>
      setRaw((cur) =>
        cur.some((s) => selKey(s) === selKey(item))
          ? cur.filter((s) => selKey(s) !== selKey(item))
          : [...cur, item],
      ),
    clear: () => setRaw([]),
    has: (item) => keys().has(selKey(item)),
  };
}
