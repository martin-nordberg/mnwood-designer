/**
 * Saving and restoring views [VIEW-08]: the active viewport's camera and section plane [VIEW-09]
 * with the model's state.
 */

import { saveView, showViewParts } from "../commands/viewCommands.ts";
import { newId } from "../model/ids.ts";
import type { InstId, SavedView, ViewId } from "../model/types.ts";
import type { Session } from "./session.ts";

/** The active view as it stands, under a name (and an existing ID, to update it). */
export function captureView(session: Session, name: string, id?: ViewId): SavedView | undefined {
  const { store, ui } = session;
  let camera: SavedView["camera"] | undefined;
  ui.viewRequests.emit({ kind: "camera", done: (c) => (camera = c) });
  if (!camera) return undefined;
  const m = store.current();
  const visibility: Record<InstId, boolean> = {};
  for (const inst of Object.values(m.instances)) visibility[inst.id] = inst.visible;
  const section = ui.activeView()?.section;
  return {
    id: id ?? (newId() as ViewId),
    name,
    camera,
    visibility,
    explode: ui.explode(),
    xray: ui.xray(),
    ...(section ? { section } : {}),
  };
}

/** Save the active view; returns its ID, or an error. */
export function saveCurrentView(
  session: Session,
  name: string,
  id?: ViewId,
): { ok: true; id: ViewId } | { ok: false; error: string } {
  const view = captureView(session, name, id);
  if (!view) return { ok: false, error: "There is no view to save." };
  const r = session.store.dispatch(saveView, { view });
  return r.ok ? { ok: true, id: view.id } : { ok: false, error: r.error };
}

/**
 * Restore a saved view: its camera and section in the active (or given) viewport, its parts,
 * explode, X-ray. A view saved without a section clears the viewport's.
 */
export function restoreView(session: Session, id: ViewId, viewport?: number): boolean {
  const { store, ui } = session;
  const v = store.current().savedViews[id];
  if (!v) return false;
  store.dispatch(showViewParts, { id });
  ui.setExplode(v.explode);
  ui.setXray(v.xray);
  ui.viewRequests.emit({ kind: "restoreCamera", camera: v.camera, viewport });
  ui.viewRequests.emit({
    kind: "section",
    change: v.section ? { op: "set", section: v.section } : { op: "remove" },
    viewport,
  });
  return true;
}
