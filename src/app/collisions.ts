/**
 * Overlap checking for the open model (design §9.1) [COLL-01, COLL-10, UI-04]: after every change
 * (300 ms after the last one, never mid-drag) the worker intersects the parts; each overlapping
 * pair becomes an error in the problems drawer, and its intersection is drawn red in the views.
 */

import { type Accessor, createSignal } from "solid-js";
import type { Overlap } from "../collision/narrow.ts";
import type { Problem } from "./problems.ts";
import type { Session } from "./session.ts";

export const CHECK_DELAY_MS = 300;

/** The window's watcher, for the viewports' red overlap meshes. */
export const [collisionWatcher, setCollisionWatcher] = createSignal<CollisionWatcher | undefined>(
  undefined,
  {
    ownedWrite: true,
  },
);

export interface CollisionWatcher {
  overlaps: Accessor<Overlap[]>;
  /** Check now; resolves with the overlaps found. */
  check(): Promise<Overlap[]>;
  dispose(): void;
}

export function createCollisionWatcher(session: Session): CollisionWatcher | undefined {
  const geometry = session.geometry;
  if (!geometry) return undefined;
  const { store } = session;
  const [overlaps, setOverlaps] = createSignal<Overlap[]>([], { ownedWrite: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<Overlap[]> | undefined;
  let again = false;
  let disposed = false;

  const check = async (): Promise<Overlap[]> => {
    if (running) {
      again = true;
      return running;
    }
    running = geometry
      .checkOverlaps()
      .then((r) => {
        if (!disposed) setOverlaps(r.overlaps);
        return r.overlaps;
      })
      .catch(() => overlaps())
      .finally(() => {
        running = undefined;
        if (again && !disposed) {
          again = false;
          schedule();
        }
      });
    return running;
  };

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      // Not while a drag is previewing: its result lands when it commits.
      if (store.inPreview()) return schedule();
      void check();
    }, CHECK_DELAY_MS);
  };

  const off = store.onPatches(() => schedule());
  schedule();

  const problems = () => {
    const m = store.model();
    const units = m.settings.units === "in" ? "in³" : "mm³";
    const named = (id: string) => m.instances[id]?.name ?? "";
    const sorted = [...overlaps()].sort((x, y) =>
      `${named(x.a)}${named(x.b)}`.localeCompare(`${named(y.a)}${named(y.b)}`, undefined, {
        numeric: true,
      }),
    );
    return sorted.flatMap((o): Problem[] => {
      const a = m.instances[o.a];
      const b = m.instances[o.b];
      if (!a || !b) return [];
      const volume = o.volume < 0.01 ? o.volume.toExponential(1) : o.volume.toFixed(2);
      return [
        {
          id: `overlap:${[o.a, o.b].sort().join(":")}`,
          kind: "overlap",
          severity: "error",
          message: `${[a.name, b.name].sort((x, y) => x.localeCompare(y, undefined, { numeric: true })).join(" and ")} overlap (${volume} ${units})`,
          items: [
            { kind: "inst", id: o.a },
            { kind: "inst", id: o.b },
          ],
        },
      ];
    });
  };
  const unregister = session.problems.register("overlap", problems);

  return {
    overlaps,
    check,
    dispose() {
      disposed = true;
      clearTimeout(timer);
      off();
      unregister();
    },
  };
}
