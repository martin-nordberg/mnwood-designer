/**
 * Palette manager [MAT-08, MAT-13, MAT-14]: create, rename, edit and delete the user's palettes;
 * copy a built-in one to edit it; hide built-ins; import and export palette files (JSON).
 */

import { createSignal, For, Show, untrack } from "solid-js";
import type { PaletteStore } from "../../app/palettes.ts";
import {
  type Palette,
  type PaletteColor,
  paletteFile,
  parsePaletteFile,
  uniqueName,
} from "../../model/paint.ts";

const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PaletteManager(props: { palettes: PaletteStore; notify: (m: string) => void }) {
  const store = props.palettes;
  void store.loadBuiltIns();
  const all = () => store.all(true);
  const [selectedId, setSelectedId] = createSignal(untrack(() => all()[0]?.id ?? ""));
  const selected = (): Palette | undefined => all().find((p) => p.id === selectedId());
  const editable = () => !!selected() && !selected()?.builtIn;
  const names = () => all().map((p) => p.name);
  const edit = (fn: (p: Palette) => void) =>
    store.update((d) => {
      const p = d.palettes.find((x) => x.id === selectedId());
      if (p) fn(p);
    });
  const editColor = (i: number, change: Partial<PaletteColor>) =>
    edit((p) => {
      const c = p.colors[i];
      if (c) Object.assign(c, change);
    });
  const create = (base?: Palette) => {
    const id = newId();
    store.update((d) => {
      d.palettes.push({
        id,
        name: uniqueName(base ? `${base.name} copy` : "New palette", names()),
        colors: base ? structuredClone(base.colors) : [],
        ...(base?.approximate ? { approximate: true } : {}),
      });
    });
    setSelectedId(id);
  };
  let fileInput: HTMLInputElement | undefined;
  const importFile = async (file: File) => {
    const r = parsePaletteFile(await file.text());
    if (!r.ok) {
      props.notify(r.message);
      return;
    }
    let first = "";
    store.update((d) => {
      const taken = [...names()];
      for (const p of r.palettes) {
        const name = uniqueName(p.name, taken);
        taken.push(name);
        const id = newId() + d.palettes.length;
        first ||= id;
        d.palettes.push({ ...p, id, name });
      }
    });
    if (first) setSelectedId(first);
    props.notify(`Imported ${r.palettes.length} palette${r.palettes.length === 1 ? "" : "s"}.`);
  };
  return (
    <div class="palette-manager">
      <div class="palette-list">
        <select
          size={8}
          aria-label="Palettes"
          onChange={(e) => setSelectedId(e.currentTarget.value)}
        >
          <For each={all()}>
            {(p) => (
              <option value={p.id} selected={p.id === selectedId()}>
                {p.name}
                {p.builtIn ? " (built in)" : ""}
              </option>
            )}
          </For>
        </select>
        <div class="palette-list-buttons">
          <button type="button" onClick={() => create()}>
            New
          </button>
          <button type="button" disabled={!selected()} onClick={() => create(selected())}>
            Duplicate
          </button>
          <button
            type="button"
            class="danger"
            disabled={!editable()}
            onClick={() => {
              const id = selectedId();
              store.update((d) => {
                d.palettes = d.palettes.filter((p) => p.id !== id);
              });
              setSelectedId(all()[0]?.id ?? "");
            }}
          >
            Delete
          </button>
        </div>
        <div class="palette-list-buttons">
          <button type="button" onClick={() => fileInput?.click()}>
            Import…
          </button>
          <button
            type="button"
            disabled={!selected()}
            onClick={() => {
              const p = selected();
              if (p) download(`${p.name}.palette.json`, paletteFile([p]));
            }}
          >
            Export…
          </button>
          <input
            type="file"
            accept=".json,application/json"
            hidden
            aria-label="Palette file"
            ref={(el) => (fileInput = el)}
            onChange={(e) => {
              const f = e.currentTarget.files?.[0];
              if (f) void importFile(f);
              e.currentTarget.value = "";
            }}
          />
        </div>
      </div>
      <Show when={selected()} keyed>
        {(p) => (
          <div class="palette-detail">
            <Show
              when={!p.builtIn}
              fallback={
                <div class="palette-builtin">
                  <p>
                    A built-in palette{p.approximate ? "; its colors are approximate" : ""}.
                    Duplicate it to make an editable copy.
                  </p>
                  <label class="prop-check">
                    <input
                      type="checkbox"
                      checked={!store.data().hidden.includes(p.id)}
                      onChange={(e) => {
                        const show = e.currentTarget.checked;
                        store.update((d) => {
                          d.hidden = d.hidden.filter((h) => h !== p.id);
                          if (!show) d.hidden.push(p.id);
                        });
                      }}
                    />
                    Show in the paint picker
                  </label>
                </div>
              }
            >
              <label class="pref-row">
                <span>Name</span>
                <input
                  type="text"
                  aria-label="Palette name"
                  ref={(el) => (el.value = p.name)}
                  onChange={(e) => {
                    const name = e.currentTarget.value.trim();
                    if (name)
                      edit(
                        (x) =>
                          (x.name = uniqueName(
                            name,
                            names().filter((n) => n !== x.name),
                          )),
                      );
                  }}
                />
              </label>
            </Show>
            <table class="palette-colors">
              <thead>
                <tr>
                  <th>Color</th>
                  <th>Number</th>
                  <th>Name</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                <For each={p.colors.slice(0, 500)}>
                  {(c, i) => (
                    <tr>
                      <td>
                        <input
                          type="color"
                          aria-label={`Color ${i() + 1}`}
                          disabled={p.builtIn}
                          value={c.hex}
                          onChange={(e) => editColor(i(), { hex: e.currentTarget.value })}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          aria-label={`Number ${i() + 1}`}
                          disabled={p.builtIn}
                          ref={(el) => (el.value = c.number)}
                          onChange={(e) => editColor(i(), { number: e.currentTarget.value })}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          aria-label={`Name ${i() + 1}`}
                          disabled={p.builtIn}
                          ref={(el) => (el.value = c.name)}
                          onChange={(e) => editColor(i(), { name: e.currentTarget.value })}
                        />
                      </td>
                      <td>
                        <Show when={!p.builtIn}>
                          <button
                            type="button"
                            class="icon-button"
                            aria-label={`Remove color ${i() + 1}`}
                            onClick={() => edit((x) => x.colors.splice(i(), 1))}
                          >
                            ×
                          </button>
                        </Show>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
            <Show when={p.colors.length > 500}>
              <p class="paint-note">Showing the first 500 of {p.colors.length} colors.</p>
            </Show>
            <Show when={!p.builtIn}>
              <button
                type="button"
                onClick={() =>
                  edit((x) => x.colors.push({ number: "", name: "New color", hex: "#808080" }))
                }
              >
                Add color
              </button>
            </Show>
          </div>
        )}
      </Show>
    </div>
  );
}
