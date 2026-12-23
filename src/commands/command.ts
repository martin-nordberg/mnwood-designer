/** Commands: named, undoable model changes (design §6.2). */

import type { Draft } from "immer";
import type { Model } from "../model/types.ts";

/** Returned by a command that can't run; nothing changes. */
export interface CommandError {
  error: string;
}

export interface CommandCtx {
  /** New IDs; deterministic in tests. */
  newId(): string;
  now(): Date;
}

export interface Command<A> {
  id: string;
  /** Undo-history label, e.g. "Stretch Leg" [HIST-04]. */
  label: (args: A, model: Model) => string;
  apply: (draft: Draft<Model>, args: A, ctx: CommandCtx) => undefined | CommandError;
}

export function defineCommand<A>(command: Command<A>): Command<A> {
  return command;
}

export const isCommandError = (x: unknown): x is CommandError =>
  typeof x === "object" &&
  x !== null &&
  "error" in x &&
  typeof (x as CommandError).error === "string";
