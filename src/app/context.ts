/** Contexts shared by the UI. */

import { createContext } from "solid-js";
import type { ActionRegistry } from "./actions.ts";

export const ActionsContext = createContext<ActionRegistry>();
