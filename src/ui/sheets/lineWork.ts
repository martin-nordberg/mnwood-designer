/**
 * Line work for sheet views, from the geometry worker [OUT-02]. Results are cached per model
 * state and view; while a new result is computed, the last one for that view stays on screen.
 * `load` waits for a view's lines (printing and export need all of them).
 */

import { createSignal } from "solid-js";
import type { Session } from "../../app/session.ts";
import type { Model, SheetView } from "../../model/types.ts";
import type { V3, ViewLines } from "../../outputs/drawing/hlr.ts";
import { type SheetSource, scopeInstances } from "../../outputs/sheets/layout.ts";
import { viewBasis } from "../../render/views.ts";

export interface LineWork {
  (model: Model, v: SheetView): ViewLines | undefined;
  load(model: Model, v: SheetView): Promise<ViewLines>;
}

export function createLineWork(session: Session): LineWork {
  const [version, setVersion] = createSignal(0, { ownedWrite: true });
  const ids = new WeakMap<object, number>();
  let next = 0;
  let current = 0;
  const cache = new Map<string, ViewLines>();
  const last = new Map<string, ViewLines>();
  const pending = new Map<string, Promise<ViewLines>>();

  const keys = (model: Model, v: SheetView) => {
    let mid = ids.get(model);
    if (mid === undefined) {
      mid = ++next;
      ids.set(model, mid);
    }
    if (mid !== current) {
      current = mid;
      cache.clear(); // older model states; `last` keeps them on screen meanwhile
    }
    const viewKey = JSON.stringify([v.source, v.scope, v.explode ?? 0]);
    return { mid, viewKey, key: `${mid}|${viewKey}` };
  };

  const load = (model: Model, v: SheetView): Promise<ViewLines> => {
    const { viewKey, key } = keys(model, v);
    const hit = cache.get(key);
    if (hit) return Promise.resolve(hit);
    const inFlight = pending.get(key);
    if (inFlight) return inFlight;
    if (!session.geometry) return Promise.reject(new Error("The geometry engine isn't running."));
    const b = viewBasis(v.source as SheetSource);
    const { ids: scope, local } = scopeInstances(model, v.scope);
    const p = session.geometry
      .viewLines({
        view: {
          right: b.right.toArray() as V3,
          up: b.up.toArray() as V3,
          dir: b.dir.toArray() as V3,
        },
        scope,
        local,
        explode: v.explode,
      })
      .then((l) => {
        last.set(viewKey, l);
        if (ids.get(model) === current) cache.set(key, l);
        setVersion((x) => x + 1);
        return l;
      })
      .finally(() => pending.delete(key));
    pending.set(key, p);
    return p;
  };

  const lines = ((model: Model, v: SheetView) => {
    version();
    const { viewKey, key } = keys(model, v);
    const hit = cache.get(key);
    if (hit) return hit;
    load(model, v).catch(() => undefined);
    return last.get(viewKey);
  }) as LineWork;
  lines.load = load;
  return lines;
}
