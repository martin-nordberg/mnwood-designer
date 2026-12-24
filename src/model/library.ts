/**
 * The personal library [ORG-03, LIB-02, JOIN-11]: saved assemblies (clipboard-format parts) and
 * joint presets, shared by every model in this browser, and exported or imported as JSON files.
 */

import type { ClipParts } from "../commands/clipboardCommands.ts";
import { JOINT_PARAMS, scaleParamLengths } from "../joints/params.ts";
import { modelBox } from "./transforms.ts";
import type { JointFamily, JointTypeId, Model, ParamValue, Units, Vec3 } from "./types.ts";

export interface LibraryAssembly {
  id: string;
  name: string;
  /** ISO time saved. */
  saved: string;
  clip: ClipParts;
}

export interface JointPreset {
  id: string;
  name: string;
  type: JointTypeId;
  units: Units;
  /** Only the pinned parameters; the rest stay automatic. */
  params: Record<string, ParamValue>;
}

export interface LibraryData {
  version: 1;
  assemblies: LibraryAssembly[];
  presets: JointPreset[];
}

export const LIBRARY_FORMAT = "emmenwood-library";

export const emptyLibrary = (): LibraryData => ({ version: 1, assemblies: [], presets: [] });

/** A preset from a joint family: its pinned values. */
export function presetFromFamily(
  family: JointFamily,
  name: string,
  units: Units,
  id: string,
): JointPreset {
  const params: Record<string, ParamValue> = {};
  for (const [k, v] of Object.entries(family.params))
    if (!("auto" in v)) params[k] = structuredClone(v);
  return { id, name, type: family.type, units, params };
}

/** A preset's parameters in a model's units: lengths convert, counts and switches don't. */
export function presetParams(preset: JointPreset, units: Units): Record<string, ParamValue> {
  const f = preset.units === units ? 1 : preset.units === "in" ? 25.4 : 1 / 25.4;
  return scaleParamLengths(preset.type, preset.params, f);
}

/** "Name", "Name 2", "Name 3"…: the first not in `taken`. */
export function uniqueLibraryName(name: string, taken: readonly string[]): string {
  const base = name.trim() || "Untitled";
  if (!taken.includes(base)) return base;
  const stem = base.replace(/\s+\d+$/, "");
  for (let n = 2; ; n++) if (!taken.includes(`${stem} ${n}`)) return `${stem} ${n}`;
}

/** Where to insert library parts: beside the model, on the floor, clear of what's there. */
export function insertOffset(model: Model, clip: ClipParts): Vec3 {
  const f = clip.units === model.settings.units ? 1 : clip.units === "in" ? 25.4 : 1 / 25.4;
  const clipModel = {
    ...model,
    instances: Object.fromEntries(clip.instances.map((i) => [i.id, i])),
    linkGroups: Object.fromEntries(clip.linkGroups.map((g) => [g.id, g])),
    definitions: Object.fromEntries(clip.definitions.map((d) => [d.id, d])),
  } as Model;
  const box = modelBox(
    clipModel,
    clip.instances.map((i) => i.id),
  );
  const min = [box.min.x * f, box.min.y * f, box.min.z * f];
  const ids = Object.keys(model.instances);
  const gap = model.settings.units === "in" ? 4 : 100;
  if (!ids.length) return [-(min[0] ?? 0), -(min[1] ?? 0), -(min[2] ?? 0)];
  const there = modelBox(model, ids);
  return [there.max.x + gap - (min[0] ?? 0), there.min.y - (min[1] ?? 0), -(min[2] ?? 0)];
}

/** A library file: everything, or a chosen part of it. */
export function libraryFile(data: Pick<LibraryData, "assemblies" | "presets">): string {
  return JSON.stringify(
    { format: LIBRARY_FORMAT, version: 1, assemblies: data.assemblies, presets: data.presets },
    null,
    1,
  );
}

export type LibraryImport =
  | { ok: true; assemblies: LibraryAssembly[]; presets: JointPreset[] }
  | { ok: false; message: string };

export function parseLibraryFile(text: string): LibraryImport {
  let d: unknown;
  try {
    d = JSON.parse(text);
  } catch {
    return { ok: false, message: "This isn't a library file (it isn't JSON)." };
  }
  const o = d as Partial<LibraryData> & { format?: string };
  if (o?.format !== LIBRARY_FORMAT)
    return { ok: false, message: "This isn't an Emmenwood library file." };
  if (o.version !== 1)
    return { ok: false, message: "This library file is from a newer version of the app." };
  const assemblies = (Array.isArray(o.assemblies) ? o.assemblies : []).filter(
    (a) =>
      typeof a?.name === "string" &&
      a.clip?.format === "emmenwood-parts" &&
      Array.isArray(a.clip.instances),
  );
  const presets = (Array.isArray(o.presets) ? o.presets : []).filter(
    (p) =>
      typeof p?.name === "string" &&
      typeof p.type === "string" &&
      p.type in JOINT_PARAMS &&
      typeof p.params === "object",
  );
  return { ok: true, assemblies, presets };
}
