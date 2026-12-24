/**
 * Drawing sheets [OUT-01]: undoable edits. A model shows the default sheet set until its first
 * sheet edit, which stores that set in the model and then changes it.
 */

import type { Draft } from "immer";
import type { Model, Sheet, SheetAnnotation, SheetView } from "../model/types.ts";
import { defaultSheets } from "../outputs/sheets/layout.ts";
import { type CommandError, defineCommand } from "./command.ts";

function own(draft: Draft<Model>): Sheet[] {
  if (!draft.sheets) draft.sheets = defaultSheets(draft as Model);
  return draft.sheets as Sheet[];
}

const noSheet: CommandError = { error: "The sheet no longer exists." };
const noView: CommandError = { error: "The view no longer exists." };

export const addSheet = defineCommand<{ sheet: Sheet }>({
  id: "sheet.add",
  label: () => "Add sheet",
  apply(draft, { sheet }) {
    own(draft).push(structuredClone(sheet));
    return undefined;
  },
});

export const updateSheet = defineCommand<{
  sheet: string;
  changes: Partial<Pick<Sheet, "name" | "paper" | "orientation" | "partsTable" | "titleBlock">>;
}>({
  id: "sheet.update",
  label: () => "Edit sheet",
  apply(draft, { sheet, changes }) {
    const s = own(draft).find((x) => x.id === sheet);
    if (!s) return noSheet;
    Object.assign(s, structuredClone(changes));
    return undefined;
  },
});

export const removeSheet = defineCommand<{ sheet: string }>({
  id: "sheet.remove",
  label: () => "Delete sheet",
  apply(draft, { sheet }) {
    const list = own(draft);
    const i = list.findIndex((x) => x.id === sheet);
    if (i < 0) return noSheet;
    list.splice(i, 1);
    return undefined;
  },
});

/** Back to the default sheet set, which follows the model again. */
export const resetSheets = defineCommand<Record<string, never>>({
  id: "sheet.reset",
  label: () => "Reset sheets",
  apply(draft) {
    draft.sheets = null;
    return undefined;
  },
});

export const addView = defineCommand<{ sheet: string; view: SheetView }>({
  id: "sheet.addView",
  label: () => "Add view",
  apply(draft, { sheet, view }) {
    const s = own(draft).find((x) => x.id === sheet);
    if (!s) return noSheet;
    s.views.push(structuredClone(view));
    return undefined;
  },
});

export const updateView = defineCommand<{
  sheet: string;
  view: string;
  changes: Partial<Omit<SheetView, "id">>;
}>({
  id: "sheet.updateView",
  label: (a) =>
    a.changes.position && Object.keys(a.changes).length === 1 ? "Move view" : "Edit view",
  apply(draft, { sheet, view, changes }) {
    const v = own(draft)
      .find((x) => x.id === sheet)
      ?.views.find((x) => x.id === view);
    if (!v) return noView;
    for (const [k, val] of Object.entries(changes)) {
      if (val === undefined) delete (v as unknown as Record<string, unknown>)[k];
      else (v as unknown as Record<string, unknown>)[k] = structuredClone(val);
    }
    return undefined;
  },
});

export const removeView = defineCommand<{ sheet: string; view: string }>({
  id: "sheet.removeView",
  label: () => "Delete view",
  apply(draft, { sheet, view }) {
    const s = own(draft).find((x) => x.id === sheet);
    const i = s?.views.findIndex((x) => x.id === view) ?? -1;
    if (!s || i < 0) return noView;
    s.views.splice(i, 1);
    return undefined;
  },
});

export const addAnnotation = defineCommand<{ sheet: string; annotation: SheetAnnotation }>({
  id: "sheet.addAnnotation",
  label: (a) => (a.annotation.kind === "dim" ? "Add dimension" : "Add note"),
  apply(draft, { sheet, annotation }) {
    const s = own(draft).find((x) => x.id === sheet);
    if (!s) return noSheet;
    s.annotations ??= [];
    s.annotations.push(structuredClone(annotation));
    return undefined;
  },
});

export const updateAnnotation = defineCommand<{
  sheet: string;
  id: string;
  changes: Partial<{
    a: [number, number];
    b: [number, number];
    offset: number;
    at: [number, number];
    text: string;
    leader: [number, number] | undefined;
  }>;
}>({
  id: "sheet.updateAnnotation",
  label: () => "Edit annotation",
  apply(draft, { sheet, id, changes }) {
    const n = own(draft)
      .find((x) => x.id === sheet)
      ?.annotations?.find((x) => x.id === id);
    if (!n) return { error: "The annotation no longer exists." };
    for (const [k, val] of Object.entries(changes)) {
      if (val === undefined) delete (n as unknown as Record<string, unknown>)[k];
      else (n as unknown as Record<string, unknown>)[k] = structuredClone(val);
    }
    return undefined;
  },
});

export const removeAnnotation = defineCommand<{ sheet: string; id: string }>({
  id: "sheet.removeAnnotation",
  label: () => "Delete annotation",
  apply(draft, { sheet, id }) {
    const s = own(draft).find((x) => x.id === sheet);
    const i = s?.annotations?.findIndex((x) => x.id === id) ?? -1;
    if (!s?.annotations || i < 0) return { error: "The annotation no longer exists." };
    s.annotations.splice(i, 1);
    return undefined;
  },
});
