/**
 * A window's session (design §15.2): one model per window, its store, the user's preferences
 * and the UI state that isn't part of undo [HIST-03]. Provided to the UI through context.
 */

import { createContext } from "solid-js";
import { createModelStore, type ModelStore } from "../commands/store.ts";
import { createEmptyModel } from "../model/factory.ts";
import type { Model } from "../model/types.ts";
import type { PrefsStore } from "./prefs.ts";
import { createUiState, type UiState } from "./ui.ts";

export interface Session {
  store: ModelStore;
  prefs: PrefsStore;
  ui: UiState;
}

export function createSession(prefs: PrefsStore, model?: Model): Session {
  const p = prefs.current();
  const units = p.newModelUnits;
  const steps = p.steps[units];
  const initial =
    model ??
    createEmptyModel({
      units,
      settings: steps ? { sliderStep: steps.slider, arrowStep: steps.arrow } : undefined,
    });
  return { store: createModelStore(initial), prefs, ui: createUiState(initial.settings.units) };
}

export const SessionContext = createContext<Session>();
