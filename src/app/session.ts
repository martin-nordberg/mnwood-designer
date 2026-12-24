/**
 * A window's session (design §15.2): one model per window, its store, the user's preferences
 * and the UI state that isn't part of undo [HIST-03]. Provided to the UI through context.
 */

import { createContext } from "solid-js";
import { createModelStore, type ModelStore } from "../commands/store.ts";
import { createGeometryClient, type GeometryApi, type GeometryClient } from "../geometry/client.ts";
import { createEmptyModel } from "../model/factory.ts";
import type { Model } from "../model/types.ts";
import { createDialogs, type Dialogs } from "./dialogs.ts";
import { createFileOps, type FileOps } from "./files.ts";
import { createLibraryStore, type LibraryStore } from "./library.ts";
import { createPaletteStore, type PaletteStore } from "./palettes.ts";
import type { PrefsStore } from "./prefs.ts";
import { createProblems, type Problems } from "./problems.ts";
import { createSelection, type Selection } from "./selection.ts";
import { createUiState, type UiState } from "./ui.ts";

export interface Session {
  store: ModelStore;
  prefs: PrefsStore;
  /** Paint palettes and recent colors, shared by every model in this browser [MAT-13]. */
  palettes: PaletteStore;
  /** Saved assemblies and joint presets, shared by every model in this browser [LIB-02]. */
  library: LibraryStore;
  ui: UiState;
  selection: Selection;
  problems: Problems;
  dialogs: Dialogs;
  /** The window's file: Open, Save, Save As [FILE-01..05]. */
  files: FileOps;
  /** Evaluated geometry; absent where there is no worker (unit tests). */
  geometry?: GeometryClient;
}

export function createSession(prefs: PrefsStore, model?: Model, worker?: GeometryApi): Session {
  const p = prefs.current();
  const units = p.newModelUnits;
  const steps = p.steps[units];
  const initial =
    model ??
    createEmptyModel({
      units,
      settings: steps ? { sliderStep: steps.slider, arrowStep: steps.arrow } : undefined,
    });
  const store = createModelStore(initial);
  const session = {
    store,
    prefs,
    palettes: createPaletteStore(typeof indexedDB !== "undefined"),
    library: createLibraryStore(typeof indexedDB !== "undefined"),
    ui: createUiState(initial.settings.units),
    selection: createSelection(store.model),
    problems: createProblems(),
    dialogs: createDialogs(),
    geometry: worker
      ? createGeometryClient(store, worker, {
          onError: (e) => console.error("Geometry evaluation failed", e),
        })
      : undefined,
  } as Omit<Session, "files"> as Session;
  session.files = createFileOps(session);
  return session;
}

export const SessionContext = createContext<Session>();
