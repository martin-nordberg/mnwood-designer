/**
 * Main-thread side of geometry evaluation (design §7.1, §7.4). Sends every model patch to the
 * worker, asks for evaluation once per frame (coalescing requests; newest wins), and keeps a
 * cache of evaluated parts by key, shared by every instance with that key.
 */

import type { Patch } from "immer";
import { type Accessor, createSignal } from "solid-js";
import type { CheckResult } from "../collision/narrow.ts";
import type { ModelStore } from "../commands/store.ts";
import type { InstId, JointId, Model } from "../model/types.ts";
import type { ViewLines } from "../outputs/drawing/hlr.ts";
import type { EvalResponse, ViewRequest } from "../worker/service.ts";
import type { EvaluatedPart } from "./evaluate.ts";
import type { Cap, CapRequest } from "./sections.ts";

/** What the client needs from the worker (Comlink's Remote<…> of the worker API fits). */
export interface GeometryApi {
  init(model: Model): Promise<void>;
  applyPatches(patches: Patch[]): Promise<void>;
  evaluate(ids?: InstId[]): Promise<EvalResponse>;
  forget(keys: string[]): Promise<void>;
  checkOverlaps(ids?: InstId[]): Promise<CheckResult>;
  viewLines(req: ViewRequest): Promise<ViewLines>;
  sectionCaps(req: CapRequest): Promise<Cap[]>;
}

export interface InstanceGeometry {
  key: string;
  jointIds: JointId[];
}

export interface GeometryClient {
  /** Per-instance key and joint mapping; a new Map whenever anything changes. */
  instances: Accessor<ReadonlyMap<InstId, InstanceGeometry>>;
  part(key: string): EvaluatedPart | undefined;
  /** Of `instId`, through its key. */
  partOf(instId: InstId): EvaluatedPart | undefined;
  evaluating: Accessor<boolean>;
  lastStats: Accessor<EvalResponse["stats"] | undefined>;
  /** Resolves when no evaluation is pending or running. */
  idle(): Promise<void>;
  /** Overlapping parts as the model stands after every patch sent so far [COLL-01]. */
  checkOverlaps(ids?: InstId[]): Promise<CheckResult>;
  /** Drawing line work with hidden lines removed, as the model stands after every patch [OUT-02]. */
  viewLines(req: ViewRequest): Promise<ViewLines>;
  /** A section plane's cut faces, as the model stands after every patch [VIEW-09]. */
  sectionCaps(req: CapRequest): Promise<Cap[]>;
  dispose(): void;
}

export interface ClientOptions {
  /**
   * How to defer an evaluation. By default it goes at the end of the current task, so the worker
   * evaluates while the interface updates after a command; a drag's moves are coalesced by
   * evaluating again only once the evaluation in flight is back [NFR-02, NFR-03].
   */
  schedule?: (fn: () => void) => void;
  onError?: (e: unknown) => void;
}

export function createGeometryClient(
  store: ModelStore,
  api: GeometryApi,
  options: ClientOptions = {},
): GeometryClient {
  const schedule = options.schedule ?? queueMicrotask;
  const parts = new Map<string, EvaluatedPart>();
  let map = new Map<InstId, InstanceGeometry>();
  const [instances, setInstances] = createSignal<ReadonlyMap<InstId, InstanceGeometry>>(map, {
    equals: false,
  });
  const [evaluating, setEvaluating] = createSignal(false);
  const [lastStats, setLastStats] = createSignal<EvalResponse["stats"]>();

  let scheduled = false;
  let running = false;
  let again = false;
  let waiters: (() => void)[] = [];
  let disposed = false;
  /** Settles once everything sent so far has: a failed patch stops later calls being trusted. */
  let chain: Promise<unknown> = api.init(store.current());
  /**
   * Calls go to the worker at once, in order: it finishes each before it starts the next, so
   * patches and the evaluation after them travel together, not one round trip each through a
   * main thread busy updating the interface [NFR-02]. The answer comes once the chain settles.
   */
  const send = <T>(call: () => Promise<T>): Promise<T> => {
    const sent = call();
    // A failure shows through the chain; on its own it would be reported twice.
    sent.catch(() => undefined);
    return chain.then(() => sent);
  };

  const settle = () => {
    if (scheduled || running) return;
    const w = waiters;
    waiters = [];
    for (const fn of w) fn();
  };

  const run = async () => {
    scheduled = false;
    if (disposed) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    setEvaluating(true);
    try {
      const r = await send(() => api.evaluate());
      apply(r);
    } catch (e) {
      options.onError?.(e);
    } finally {
      running = false;
      if (again) {
        again = false;
        request();
      } else setEvaluating(false);
      settle();
    }
  };

  const request = () => {
    if (scheduled) return;
    scheduled = true;
    schedule(() => void run());
  };

  const apply = (r: EvalResponse) => {
    for (const [key, part] of Object.entries(r.parts)) parts.set(key, part);
    if (r.results.length) {
      map = new Map(map);
      for (const res of r.results) {
        if (res.key === undefined) map.delete(res.instId);
        else map.set(res.instId, { key: res.key, jointIds: res.jointIds ?? [] });
      }
      setInstances(map);
    }
    setLastStats(r.stats);
    // Drop parts no instance uses any more, beyond a small reserve (undo often brings them back).
    const used = new Set([...map.values()].map((g) => g.key));
    const spare = [...parts.keys()].filter((k) => !used.has(k));
    const reserve = Math.max(32, map.size);
    if (spare.length > reserve) {
      const drop = spare.slice(0, spare.length - reserve);
      for (const k of drop) parts.delete(k);
      chain = send(() => api.forget(drop));
    }
  };

  const unsubscribe = store.onPatches((patches) => {
    chain = send(() => api.applyPatches(patches));
    request();
  });
  request();

  return {
    instances,
    part: (key) => parts.get(key),
    partOf: (instId) => {
      const g = map.get(instId);
      return g ? parts.get(g.key) : undefined;
    },
    evaluating,
    lastStats,
    checkOverlaps: (ids) => {
      const r = send(() => api.checkOverlaps(ids));
      chain = r.catch(() => undefined);
      return r;
    },
    viewLines: (req) => {
      const r = send(() => api.viewLines(req));
      chain = r.catch(() => undefined);
      return r;
    },
    sectionCaps: (req) => {
      const r = send(() => api.sectionCaps(req));
      chain = r.catch(() => undefined);
      return r;
    },
    idle: () =>
      new Promise((resolve) => {
        waiters.push(resolve);
        settle();
      }),
    dispose() {
      disposed = true;
      unsubscribe();
    },
  };
}
