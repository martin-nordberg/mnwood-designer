/** The model's weight estimate as the UI sees it: evaluated volumes, refreshed as they land. */

import type { Session } from "../app/session.ts";
import type { InstId } from "../model/types.ts";
import { formatWeight, partWeight, totalWeight } from "../outputs/weight.ts";

/** Tracks the geometry client so it re-runs as evaluations land. */
const volumeOf = (session: Session) => {
  session.geometry?.instances();
  return (id: InstId) => session.geometry?.partOf(id)?.volume;
};

/** "About 24 lb" for the piece, or for the given instances [MAT-11]. */
export function weightText(session: Session, insts?: readonly InstId[]): string {
  const m = session.store.model();
  const t = totalWeight(m, volumeOf(session), insts);
  return `about ${formatWeight(t.kg, m.settings.units)}`;
}

/** One instance's weight. */
export function partWeightText(session: Session, inst: InstId): string {
  const m = session.store.model();
  const kg = partWeight(m, inst, volumeOf(session)(inst));
  return `about ${formatWeight(kg, m.settings.units)}`;
}
