/**
 * Part labels for the UI [ORG-04]. They come from the cut list, which is too slow to redo on
 * every frame of a drag, so they refresh once edits pause.
 */

import { type Accessor, createEffect, createSignal, onCleanup } from "solid-js";
import type { InstId, Model } from "../model/types.ts";
import { partLabels } from "../outputs/cutlist.ts";

export function createPartLabels(
  model: Accessor<Model>,
  delay = 250,
): Accessor<ReadonlyMap<InstId, string>> {
  const [labels, setLabels] = createSignal<ReadonlyMap<InstId, string>>(new Map(), {
    ownedWrite: true,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let first = true;
  createEffect(model, (m) => {
    clearTimeout(timer);
    const run = () => {
      try {
        setLabels(partLabels(m));
      } catch {
        setLabels(new Map());
      }
    };
    if (first) {
      first = false;
      timer = setTimeout(run, 0);
    } else timer = setTimeout(run, delay);
  });
  onCleanup(() => clearTimeout(timer));
  return labels;
}
