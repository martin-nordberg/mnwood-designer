/**
 * The library [ORG-03, LIB-02, JOIN-11]: saved assemblies to insert into this model, and joint
 * presets; rename, delete, export and import (JSON files).
 */

import { For, Show } from "solid-js";
import type { LibraryStore } from "../../app/library.ts";
import {
  type LibraryAssembly,
  libraryFile,
  parseLibraryFile,
  uniqueLibraryName,
} from "../../model/library.ts";
import { JOINT_NAMES } from "../properties/labels.ts";

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const newId = () => `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function LibraryManager(props: {
  library: LibraryStore;
  onInsert: (item: LibraryAssembly) => void;
  notify: (message: string, kind?: "error") => void;
}) {
  const lib = props.library;
  const data = () => lib.data();
  let fileInput: HTMLInputElement | undefined;
  const rename = (kind: "assemblies" | "presets", id: string, name: string) =>
    lib.update((d) => {
      const list = d[kind] as { id: string; name: string }[];
      const item = list.find((x) => x.id === id);
      const taken = list.filter((x) => x.id !== id).map((x) => x.name);
      if (item && name.trim()) item.name = uniqueLibraryName(name, taken);
    });
  const remove = (kind: "assemblies" | "presets", id: string) =>
    lib.update((d) => {
      (d[kind] as { id: string }[]).splice(
        (d[kind] as { id: string }[]).findIndex((x) => x.id === id),
        1,
      );
    });
  const importFile = async (file: File) => {
    const r = parseLibraryFile(await file.text());
    if (!r.ok) return props.notify(r.message, "error");
    lib.update((d) => {
      for (const a of r.assemblies)
        d.assemblies.push({
          ...a,
          id: newId(),
          name: uniqueLibraryName(
            a.name,
            d.assemblies.map((x) => x.name),
          ),
        });
      for (const p of r.presets)
        d.presets.push({
          ...p,
          id: newId(),
          name: uniqueLibraryName(
            p.name,
            d.presets.map((x) => x.name),
          ),
        });
    });
    props.notify(
      `Imported ${r.assemblies.length} assemblies and ${r.presets.length} joint presets`,
    );
  };
  const nameInput = (kind: "assemblies" | "presets", item: { id: string; name: string }) => (
    <input
      type="text"
      class="prop-text"
      aria-label={`Name of ${item.name}`}
      value={item.name}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      onBlur={(e) => {
        if (e.currentTarget.value !== item.name) rename(kind, item.id, e.currentTarget.value);
      }}
    />
  );
  return (
    <div class="library">
      <section>
        <h3>Assemblies</h3>
        <Show
          when={data().assemblies.length}
          fallback={
            <p class="prop-empty">
              None yet. Select an assembly or some parts, then Edit ▸ Save to library….
            </p>
          }
        >
          <table class="library-table" aria-label="Saved assemblies">
            <tbody>
              <For each={data().assemblies}>
                {(a) => (
                  <tr>
                    <td>{nameInput("assemblies", a)}</td>
                    <td class="library-info">
                      {a.clip.instances.length} parts, {a.clip.units === "in" ? "inches" : "mm"}
                    </td>
                    <td class="library-buttons">
                      <button type="button" class="primary" onClick={() => props.onInsert(a)}>
                        Insert
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          download(
                            `${a.name}.library.json`,
                            libraryFile({ assemblies: [a], presets: [] }),
                          )
                        }
                      >
                        Export…
                      </button>
                      <button
                        type="button"
                        class="danger"
                        aria-label={`Delete ${a.name}`}
                        onClick={() => remove("assemblies", a.id)}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </section>
      <section>
        <h3>Joint presets</h3>
        <Show
          when={data().presets.length}
          fallback={
            <p class="prop-empty">
              None yet. Select a joint, then Save as preset… in its properties.
            </p>
          }
        >
          <table class="library-table" aria-label="Joint presets">
            <tbody>
              <For each={data().presets}>
                {(p) => (
                  <tr>
                    <td>{nameInput("presets", p)}</td>
                    <td class="library-info">
                      {JOINT_NAMES[p.type]}, {Object.keys(p.params).length} set
                    </td>
                    <td class="library-buttons">
                      <button
                        type="button"
                        class="danger"
                        aria-label={`Delete ${p.name}`}
                        onClick={() => remove("presets", p.id)}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </section>
      <div class="palette-list-buttons">
        <button type="button" onClick={() => fileInput?.click()}>
          Import…
        </button>
        <button
          type="button"
          disabled={!data().assemblies.length && !data().presets.length}
          onClick={() => download("Emmenwood library.json", libraryFile(data()))}
        >
          Export all…
        </button>
        <input
          type="file"
          accept=".json,application/json"
          hidden
          ref={(el) => (fileInput = el)}
          aria-label="Library file"
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            if (f) void importFile(f);
            e.currentTarget.value = "";
          }}
        />
      </div>
    </div>
  );
}
