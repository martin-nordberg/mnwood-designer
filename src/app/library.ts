/**
 * The personal library as a user preference [ORG-03, LIB-02, JOIN-11]: shared by every model in
 * this browser, stored in IndexedDB (`library` store).
 */

import { type Accessor, createSignal } from "solid-js";
import { emptyLibrary, type LibraryData } from "../model/library.ts";
import { idbGet, idbPut } from "../persistence/idb.ts";

const KEY = "user";

export interface LibraryStore {
  data: Accessor<LibraryData>;
  /** The latest value, including an update made a moment ago (signals settle later). */
  current(): LibraryData;
  update(fn: (draft: LibraryData) => void): void;
}

export function createLibraryStore(persist = true): LibraryStore {
  let value = emptyLibrary();
  const [data, setData] = createSignal(value, { equals: false, ownedWrite: true });
  // Saved at once: library edits are rare, and the page may close right after one.
  const save = () => {
    if (persist) void idbPut("library", KEY, value).catch(() => {});
  };
  if (persist)
    void idbGet<LibraryData>("library", KEY)
      .then((saved) => {
        if (saved?.version !== 1) return;
        value = { ...emptyLibrary(), ...saved };
        setData(() => value);
      })
      .catch(() => {});
  return {
    data,
    current: () => value,
    update(fn) {
      const next = structuredClone(value);
      fn(next);
      value = next;
      setData(() => next);
      save();
    },
  };
}
