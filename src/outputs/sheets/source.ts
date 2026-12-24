/**
 * What a sheet view draws [OUT-02, VIEW-08]: a standard view or iso, or a saved view (its
 * camera's direction, its parts' visibility and its explode).
 */

import { Quaternion } from "three";
import type { Model, SheetView } from "../../model/types.ts";
import { type Basis, quaternionToBasis, viewBasis } from "../../render/views.ts";
import { type SheetSource, scopeInstances } from "./layout.ts";

const STANDARD = new Set(["front", "back", "left", "right", "top", "bottom", "iso"]);

/** The direction the view looks, its up and its right. */
export function sourceBasis(model: Model, source: string): Basis {
  const saved = model.savedViews[source];
  if (saved) return quaternionToBasis(new Quaternion(...saved.camera.rotation));
  return viewBasis(STANDARD.has(source) ? (source as SheetSource) : "front");
}

/** The parts drawn: the scope's, shown or hidden as the saved view had them. */
export function sourceInstances(
  model: Model,
  view: Pick<SheetView, "source" | "scope">,
): ReturnType<typeof scopeInstances> {
  const scoped = scopeInstances(model, view.scope);
  const saved = model.savedViews[view.source];
  if (!saved || scoped.local) return scoped;
  const all = view.scope === "model" ? Object.keys(model.instances) : scoped.ids;
  return {
    ids: all.filter(
      (id) => saved.visibility[id] ?? model.instances[id as keyof Model["instances"]]?.visible,
    ) as typeof scoped.ids,
    local: false,
  };
}

/** The sheet view's own explode, or else its saved view's. */
export function sourceExplode(
  model: Model,
  view: Pick<SheetView, "source" | "explode">,
): number | undefined {
  return view.explode ?? (model.savedViews[view.source]?.explode || undefined);
}

/** "Front", or a saved view's name. */
export function sourceName(model: Model, source: string): string {
  return model.savedViews[source]?.name ?? source.charAt(0).toUpperCase() + source.slice(1);
}
