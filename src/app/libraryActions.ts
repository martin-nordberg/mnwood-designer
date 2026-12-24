/** Saving to and inserting from the library [ORG-03, LIB-02]. */

import { createAssembly, updateAssembly } from "../commands/assemblyCommands.ts";
import { clipIds, clipRoots, copyParts, pasteParts } from "../commands/clipboardCommands.ts";
import { coveredAssemblies } from "../model/assemblies.ts";
import { newId } from "../model/ids.ts";
import { insertOffset, type LibraryAssembly, uniqueLibraryName } from "../model/library.ts";
import type { Session } from "./session.ts";

/** A name to offer when saving the selection: the assembly's, or the part's. */
export function suggestedName(session: Session): string {
  const m = session.store.current();
  const insts = session.selection.instances();
  const covered = coveredAssemblies(m, insts);
  if (covered.length === 1 && covered[0]) return m.assemblies[covered[0]]?.name ?? "Assembly";
  if (insts.length === 1 && insts[0]) return m.instances[insts[0]]?.name ?? "Part";
  return "Assembly";
}

/** Save the selected parts (with their assemblies and the joints between them) under `name`. */
export function saveSelectionToLibrary(
  session: Session,
  name: string,
): LibraryAssembly | undefined {
  const clip = copyParts(session.store.current(), session.selection.instances());
  if (!clip) return undefined;
  let item: LibraryAssembly | undefined;
  session.library.update((d) => {
    item = {
      id: newId(),
      name: uniqueLibraryName(
        name,
        d.assemblies.map((a) => a.name),
      ),
      saved: new Date().toISOString(),
      clip,
    };
    d.assemblies.push(item);
  });
  return item;
}

/**
 * Insert a library item beside the model, as one assembly (wrapping loose parts in one named
 * after the item), in one undo step; it ends up selected.
 */
export function insertFromLibrary(session: Session, item: LibraryAssembly): boolean {
  const { store, selection, ui } = session;
  const clip = item.clip;
  const ids = Object.fromEntries(clipIds(clip).map((id) => [id, newId()]));
  const offset = insertOffset(store.current(), clip);
  const roots = clipRoots(clip).map((r) => ({ kind: r.kind, id: ids[r.id] ?? r.id }));
  const single = roots.length === 1 && roots[0]?.kind === "asm" ? roots[0].id : undefined;
  const asm = single ?? newId();
  const r = store.group(`Insert ${item.name}`, (dispatch) => {
    if (!dispatch(pasteParts, { clip, offset, ids }).ok) return false;
    if (single) return dispatch(updateAssembly, { asm, changes: { name: item.name } }).ok;
    return dispatch(createAssembly, { items: roots, name: item.name, id: asm }).ok;
  });
  if (!r.ok) {
    ui.notify(r.error, "error");
    return false;
  }
  selection.set([{ kind: "asm", id: asm }]);
  return true;
}
