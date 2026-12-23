/**
 * Palettes as a user preference [MAT-08, MAT-13]: shared by every model in this browser, stored in
 * IndexedDB (`palettes` store). Built-in palettes can't be edited but can be hidden [MAT-14].
 * Also the recent-colors list.
 */

import { type Accessor, createSignal } from "solid-js";
import { loadSherwinWilliams } from "../data/palettes/index.ts";
import { BASIC_PALETTE, type Palette } from "../model/paint.ts";
import type { PaintColor } from "../model/types.ts";
import { idbGet, idbPut } from "../persistence/idb.ts";

export interface PaletteData {
  version: 1;
  /** The user's own palettes. */
  palettes: Palette[];
  /** Ids of built-in palettes the user has hidden. */
  hidden: string[];
  /** Most recent first. */
  recent: PaintColor[];
}

export const RECENT_MAX = 12;
const KEY = "user";

export const emptyPaletteData = (): PaletteData => ({
  version: 1,
  palettes: [],
  hidden: [],
  recent: [],
});

export interface PaletteStore {
  data: Accessor<PaletteData>;
  /** Built-ins (visible or all) then the user's palettes. */
  all(includeHidden?: boolean): Palette[];
  update(fn: (draft: PaletteData) => void): void;
  /** Put a color at the front of the recent list. */
  used(color: PaintColor): void;
  /** Add a built-in palette (loaded on demand, like Sherwin-Williams). */
  addBuiltIn(p: Palette): void;
  /** Load the on-demand built-in palettes (once); call when a palette UI opens. */
  loadBuiltIns(): Promise<void>;
}

export function createPaletteStore(persist = true): PaletteStore {
  let value = emptyPaletteData();
  const [data, setData] = createSignal(value, { equals: false });
  const [builtIns, setBuiltIns] = createSignal<Palette[]>([BASIC_PALETTE]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let loading: Promise<void> | undefined;
  const save = () => {
    if (!persist) return;
    clearTimeout(timer);
    timer = setTimeout(() => void idbPut("palettes", KEY, value).catch(() => {}), 300);
  };
  const update = (fn: (draft: PaletteData) => void) => {
    const next = structuredClone(value);
    fn(next);
    value = next;
    setData(() => next);
    save();
  };
  if (persist)
    void idbGet<PaletteData>("palettes", KEY)
      .then((saved) => {
        if (saved?.version !== 1) return;
        value = { ...emptyPaletteData(), ...saved };
        setData(() => value);
      })
      .catch(() => {});
  return {
    data,
    update,
    all(includeHidden = false) {
      const d = data();
      return [
        ...builtIns().filter((p) => includeHidden || !d.hidden.includes(p.id)),
        ...d.palettes,
      ];
    },
    used(color) {
      update((d) => {
        d.recent = [color, ...d.recent.filter((c) => c.id !== color.id)].slice(0, RECENT_MAX);
      });
    },
    addBuiltIn(p) {
      setBuiltIns((list) => (list.some((x) => x.id === p.id) ? list : [...list, p]));
    },
    loadBuiltIns() {
      loading ??= loadSherwinWilliams()
        .then((p) => {
          if (p) setBuiltIns((list) => (list.some((x) => x.id === p.id) ? list : [...list, p]));
        })
        .catch(() => {
          loading = undefined; // offline before it was cached: try again next time
        });
      return loading;
    },
  };
}
