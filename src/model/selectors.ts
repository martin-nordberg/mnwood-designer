/**
 * Fine-grained reads of the immutable model (design §6.1, ADR 0004). Each selector is a Solid
 * memo per ID; memos compare by reference, and Immer keeps unchanged parts by reference, so an
 * edit re-runs only the memos of what changed.
 */

import { type Accessor, createMemo, createRoot } from "solid-js";
import { resolvedPlacement } from "./transforms.ts";
import type { DefId, InstId, Model, PartDefinition, PartInstance, Placement } from "./types.ts";

export interface Selectors {
  instance(id: InstId): PartInstance | undefined;
  definition(id: DefId): PartDefinition | undefined;
  /** op ∘ base for linked copies; compared by value, so an unchanged placement doesn't fire. */
  placement(id: InstId): Placement | undefined;
  instanceIds: Accessor<InstId[]>;
  dispose(): void;
}

const samePlacement = (a: Placement | undefined, b: Placement | undefined) =>
  a === b ||
  (!!a &&
    !!b &&
    a.mirrored === b.mirrored &&
    a.position.every((x, i) => x === b.position[i]) &&
    a.rotation.every((x, i) => x === b.rotation[i]));

const sameIds = (a: InstId[], b: InstId[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

export function createSelectors(model: Accessor<Model>): Selectors {
  return createRoot((dispose) => {
    const instances = new Map<InstId, Accessor<PartInstance | undefined>>();
    const definitions = new Map<DefId, Accessor<PartDefinition | undefined>>();
    const placements = new Map<InstId, Accessor<Placement | undefined>>();
    const instanceIds = createMemo(() => Object.keys(model().instances), { equals: sameIds });

    const instance = (id: InstId) => {
      let m = instances.get(id);
      if (!m) {
        m = createRoot(() => createMemo(() => model().instances[id]));
        instances.set(id, m);
      }
      return m();
    };
    const definition = (id: DefId) => {
      let m = definitions.get(id);
      if (!m) {
        m = createRoot(() => createMemo(() => model().definitions[id]));
        definitions.set(id, m);
      }
      return m();
    };
    const placement = (id: InstId) => {
      let m = placements.get(id);
      if (!m) {
        m = createRoot(() =>
          createMemo(
            () => {
              const inst = instance(id);
              if (!inst) return undefined;
              const group = inst.link ? model().linkGroups[inst.link.groupId] : undefined;
              void group; // tracked through model(); resolvedPlacement reads it
              return resolvedPlacement(model(), inst);
            },
            { equals: samePlacement },
          ),
        );
        placements.set(id, m);
      }
      return m();
    };
    return { instance, definition, placement, instanceIds, dispose };
  });
}
