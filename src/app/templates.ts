/**
 * New from template [LIB-01]: blank in inches or millimetres, and the example projects (the
 * golden fixtures, so they're always ones the tests have checked).
 */

import bookcaseUrl from "../../tests/fixtures/bookcase.mnwd?url";
import cabinetUrl from "../../tests/fixtures/cabinet.mnwd?url";
import boxUrl from "../../tests/fixtures/dovetailed-box.mnwd?url";
import tableUrl from "../../tests/fixtures/shaker-table.mnwd?url";
import { createEmptyModel } from "../model/factory.ts";
import { newId } from "../model/ids.ts";
import type { Model, ModelSettings, Units } from "../model/types.ts";
import { decodeFile } from "../persistence/codec.ts";

export interface Template {
  id: string;
  name: string;
  description: string;
  units?: Units;
  url?: string;
}

export const TEMPLATES: readonly Template[] = [
  { id: "blank-in", name: "Blank (inches)", description: "An empty model in inches", units: "in" },
  {
    id: "blank-mm",
    name: "Blank (metric)",
    description: "An empty model in millimetres",
    units: "mm",
  },
  {
    id: "end-table",
    name: "Shaker end table",
    description: "Tapered legs, mortise-and-tenon aprons, a dovetailed drawer",
    url: tableUrl,
  },
  {
    id: "bookcase",
    name: "Bookcase",
    description: "Plywood: shelves in dadoes, a back in rabbets",
    url: bookcaseUrl,
  },
  {
    id: "box",
    name: "Dovetailed box",
    description: "Through dovetails, a bottom in grooves, a lid",
    url: boxUrl,
  },
  {
    id: "cabinet",
    name: "Cabinet",
    description: "A plywood case with two raised-panel doors, hinges and pulls",
    url: cabinetUrl,
  },
];

/** The template's model, as a new one: its own ID, created now. */
export async function loadTemplate(
  id: string,
  /** A blank model's settings for its units (the preferences' steps). */
  settingsFor?: (units: Units) => Partial<ModelSettings> | undefined,
): Promise<Model | undefined> {
  const t = TEMPLATES.find((x) => x.id === id);
  if (!t) return undefined;
  if (t.units) return createEmptyModel({ units: t.units, settings: settingsFor?.(t.units) });
  if (!t.url) return undefined;
  const res = await fetch(t.url);
  const r = await decodeFile(new Uint8Array(await res.arrayBuffer()));
  if (!r.ok) throw new Error(r.message);
  const now = new Date().toISOString();
  return {
    ...r.file.model,
    id: newId(),
    meta: { ...r.file.model.meta, created: now, modified: now },
  };
}
