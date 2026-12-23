/**
 * The parts clipboard [SEL-21, FILE-11]. Keyboard copy, cut and paste go through the browser's own
 * clipboard events (no permission prompts, and they work between this app's windows); the menu
 * uses the async Clipboard API. The last copy is also kept in memory as a fallback.
 */

import {
  clipAnchor,
  clipIds,
  copyParts,
  deleteParts,
  parseClip,
  pasteParts,
} from "../commands/clipboardCommands.ts";
import { newId } from "../model/ids.ts";
import type { Vec3 } from "../model/types.ts";
import type { Session } from "./session.ts";

export interface PartsClipboard {
  /** The selection as clipboard text, or undefined when nothing is selected. */
  copyText(): string | undefined;
  copy(): boolean;
  cut(): boolean;
  /** Paste clipboard text (or the last copy); at the cursor, or in place. */
  paste(text?: string, atCursor?: boolean): boolean;
  /** Menu paste: reads the system clipboard if allowed. */
  pasteFromSystem(atCursor?: boolean): Promise<boolean>;
  remove(): boolean;
}

export function createClipboard(session: Session): PartsClipboard {
  const { store, selection, ui } = session;
  let memory: string | undefined;

  const copyText = () => {
    const clip = copyParts(store.current(), selection.instances());
    if (!clip) return undefined;
    memory = JSON.stringify(clip);
    return memory;
  };

  const api: PartsClipboard = {
    copyText,
    copy() {
      const text = copyText();
      if (!text) return false;
      navigator.clipboard?.writeText(text).catch(() => undefined);
      return true;
    },
    cut() {
      if (!api.copy()) return false;
      return api.remove();
    },
    paste(text, atCursor = false) {
      const clip =
        parseClip(text ?? memory ?? "") ??
        (text !== undefined && memory ? parseClip(memory) : undefined);
      if (!clip) return false;
      const ids = Object.fromEntries(clipIds(clip).map((id) => [id, newId()]));
      let offset: Vec3 = [0, 0, 0];
      const cursor = ui.cursor();
      if (atCursor && cursor) {
        const f =
          clip.units === store.current().settings.units ? 1 : clip.units === "in" ? 25.4 : 1 / 25.4;
        const a = clipAnchor(clip).map((v) => v * f);
        offset = [cursor[0] - (a[0] ?? 0), cursor[1] - (a[1] ?? 0), cursor[2] - (a[2] ?? 0)];
      }
      const r = store.dispatch(pasteParts, { clip, offset, ids });
      if (!r.ok) {
        ui.notify(r.error, "error");
        return false;
      }
      selection.set(
        clip.instances.map((i) => ({ kind: "inst" as const, id: ids[i.id] as string })),
      );
      return true;
    },
    async pasteFromSystem(atCursor = false) {
      let text: string | undefined;
      try {
        text = await navigator.clipboard?.readText();
      } catch {
        text = undefined;
      }
      return api.paste(text && parseClip(text) ? text : undefined, atCursor);
    },
    remove() {
      const insts = selection.instances();
      if (!insts.length) return false;
      const r = store.dispatch(deleteParts, { insts });
      if (!r.ok) {
        ui.notify(r.error, "error");
        return false;
      }
      selection.clear();
      return true;
    },
  };
  return api;
}
