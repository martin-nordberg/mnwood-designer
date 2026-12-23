/**
 * The tool host (design §11.4): owns the active tool, turns viewport pointer events into tool
 * events, gives the tool the first look at keys, and runs the exact-entry box [SEL-15].
 */

import { type Accessor, createSignal } from "solid-js";
import type { ToolId } from "../app/ui.ts";
import { parseLength } from "../model/parse.ts";
import type { Units } from "../model/units.ts";
import type { Tool, ToolPointer } from "./tool.ts";

export interface EntryState {
  labels: string[];
  /** Client coordinates to show the box at. */
  x: number;
  y: number;
  /** The text typed so far (starts with the key that opened it). */
  initial: string;
  error?: string;
}

export interface ToolHostOptions {
  units: () => Units;
  factories: Partial<Record<ToolId, () => Tool>>;
  fallback: () => Tool;
}

/** Split an entry like "24, 3 1/2" into lengths; one per label. */
export function parseEntry(
  text: string,
  count: number,
  units: Units,
): { values: number[] } | { error: string } {
  const parts = text.split(/[,;]|\s+x\s+/i).map((s) => s.trim());
  if (parts.length > count)
    return { error: `Enter at most ${count} value${count === 1 ? "" : "s"}` };
  const values: number[] = [];
  for (const part of parts) {
    if (!part) return { error: "A value is missing" };
    const r = parseLength(part, units);
    if (!r.ok) return { error: r.message };
    values.push(r.value);
  }
  return { values };
}

/** Keys that start an exact entry: digits, a decimal point, a sign, a fraction or a paren. */
export const ENTRY_START = /^[0-9.\-(]$/;

export class ToolHost {
  readonly tool: Accessor<Tool>;
  readonly entry: Accessor<EntryState | undefined>;
  private readonly setToolSignal: (t: Tool) => void;
  private readonly setEntry: (e: EntryState | undefined) => void;
  private pressed = false;
  private last: { client: { x: number; y: number } } = { client: { x: 0, y: 0 } };

  constructor(private readonly options: ToolHostOptions) {
    const [tool, setTool] = createSignal<Tool>(options.fallback(), { ownedWrite: true });
    const [entry, setEntry] = createSignal<EntryState | undefined>(undefined, { ownedWrite: true });
    this.tool = tool;
    this.entry = entry;
    this.setToolSignal = (t) => setTool(() => t);
    this.setEntry = (e) => setEntry(() => e);
    this.current = tool();
  }

  /** The tool now running (the signal lags by a microtask). */
  private current: Tool;

  get active(): Tool {
    return this.current;
  }

  setTool(id: ToolId): void {
    if (this.current.id === id) return;
    this.cancel();
    this.current.dispose?.();
    this.current = this.options.factories[id]?.() ?? this.options.fallback();
    this.setToolSignal(this.current);
  }

  hover(p: ToolPointer, client: { x: number; y: number }): void {
    this.last.client = client;
    if (!this.pressed) this.current.onHover?.(p);
  }

  down(p: ToolPointer, client: { x: number; y: number }): void {
    this.last.client = client;
    this.closeEntry();
    this.pressed = true;
    this.current.onDown?.(p);
  }

  drag(p: ToolPointer, client: { x: number; y: number }): void {
    this.last.client = client;
    if (this.pressed) this.current.onDrag?.(p);
  }

  up(p: ToolPointer, click: boolean): void {
    if (!this.pressed) return;
    this.pressed = false;
    // An open entry box keeps the drag's state; the release then waits for Enter.
    if (this.entry()) return;
    this.current.onUp?.(p, click);
  }

  /** Abandon the tool's operation and any entry. */
  cancel(): void {
    this.pressed = false;
    this.closeEntry();
    this.current.onCancel?.();
  }

  /** Keys while the pointer is over the drawing area or a tool is busy. True when used. */
  key(e: KeyboardEvent): boolean {
    if (this.entry()) return false; // the entry box handles its own keys
    const spec = this.current.entry?.();
    if (spec && !e.ctrlKey && !e.metaKey && !e.altKey && ENTRY_START.test(e.key)) {
      this.setEntry({
        labels: spec.labels,
        x: this.last.client.x,
        y: this.last.client.y,
        initial: e.key,
      });
      return true;
    }
    if (this.current.onKey?.(e)) return true;
    return false;
  }

  /** Apply the typed values; keeps the box open with an error when they don't parse. */
  submitEntry(text: string): boolean {
    const state = this.entry();
    if (!state) return false;
    const r = parseEntry(text, state.labels.length, this.options.units());
    if ("error" in r) {
      this.setEntry({ ...state, initial: text, error: r.error });
      return false;
    }
    this.setEntry(undefined);
    this.pressed = false;
    this.current.onEntry?.(r.values);
    return true;
  }

  closeEntry(): void {
    if (this.entry()) this.setEntry(undefined);
  }

  dispose(): void {
    this.cancel();
    this.current.dispose?.();
  }
}
