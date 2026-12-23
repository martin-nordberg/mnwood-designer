/** New, empty models [MODEL-01..04, MODEL-10]. */

import { APP_VERSION } from "../app/version.ts";
import { newId } from "./ids.ts";
import type { MnwdFile, Model, ModelSettings, Units } from "./types.ts";

export const FORMAT_VERSION = 1;

/** Step sizes and other per-model defaults; user preferences may override them [MEAS-04]. */
export function defaultSettings(units: Units): ModelSettings {
  const inch = units === "in";
  return {
    units,
    display: inch ? "fraction" : "decimal",
    precisionGeneral: inch ? 16 : 1,
    precisionJoinery: inch ? 64 : 1,
    sliderStep: inch ? 1 / 8 : 5,
    arrowStep: inch ? 1 / 16 : 1,
    allowances: inch
      ? { length: 4, width: 0.5, thickness: 0.125 }
      : { length: 100, width: 12, thickness: 3 },
    nominalThicknesses: inch ? [1, 1.25, 1.5, 2, 2.5, 3, 4] : [25, 32, 38, 50, 63, 75, 100],
    opacity: 1,
    dimTextSize: 12,
    sketchMode: false,
    defaultMaterial: { kind: "species", id: "cherry" },
    fitClearance: inch ? 0.005 : 0.1,
    humidityRange: [6, 12],
    wasteFactor: 0.2,
    compressOnSave: false,
  };
}

export interface NewModelOptions {
  units?: Units;
  title?: string;
  now?: Date;
  settings?: Partial<ModelSettings>;
}

/**
 * An empty model. The origin is the front-left-bottom corner of the piece, on the floor
 * (Z = 0): new parts are placed in +X, +Y (away from the viewer) and +Z [MODEL-03].
 */
export function createEmptyModel(options: NewModelOptions = {}): Model {
  const units = options.units ?? "in";
  const now = (options.now ?? new Date()).toISOString();
  return {
    id: newId(),
    meta: {
      title: options.title ?? "Untitled",
      description: "",
      notes: "",
      created: now,
      modified: now,
    },
    settings: { ...defaultSettings(units), ...options.settings, units },
    ucsOrigin: [0, 0, 0],
    definitions: {},
    instances: {},
    linkGroups: {},
    jointFamilies: {},
    joints: {},
    assemblies: {},
    rootItems: [],
    dimensions: { overrides: {}, manual: {} },
    savedViews: {},
    sheets: null,
    colors: {},
    stock: { boards: [], sheets: [], kerf: units === "in" ? 0.125 : 3 },
  };
}

export function wrapFile(model: Model): MnwdFile {
  return { format: "mnwd", formatVersion: FORMAT_VERSION, appVersion: APP_VERSION, model };
}
