/**
 * Hardware dialogs [HW-01, HW-03]: inserting a catalog item, and the hardware list (a table that
 * follows the model, with CSV export).
 */

import { createMemo, createSignal, For, Show } from "solid-js";
import type { Session } from "../../app/session.ts";
import { createPart } from "../../commands/partCommands.ts";
import {
  CATEGORY_NAMES,
  HARDWARE,
  type HardwareCategory,
  hardwareDims,
  hardwareMaterial,
} from "../../hardware/catalog.ts";
import { formatForSettings } from "../../model/format.ts";
import { newId } from "../../model/ids.ts";
import { modelBox } from "../../model/transforms.ts";
import type { InstId, Vec3 } from "../../model/types.ts";
import { hardwareList, hardwareListCsv, hardwareSizeText } from "../../outputs/hardwareList.ts";
import { saveCsv } from "./cutList.tsx";

/** Pick an item and size; it goes in beside the model, selected. Resolves to the new part. */
export async function runInsertHardware(session: Session): Promise<InstId | undefined> {
  const { store, dialogs, ui } = session;
  const m = store.current();
  const units = m.settings.units;
  const categories = [...new Set(HARDWARE.map((h) => h.category))];
  const [category, setCategory] = createSignal<HardwareCategory>("hinge", { ownedWrite: true });
  const items = () => HARDWARE.filter((h) => h.category === category());
  const [itemId, setItemId] = createSignal(items()[0]?.id ?? "", { ownedWrite: true });
  const item = () => HARDWARE.find((h) => h.id === itemId());
  const [sizeId, setSizeId] = createSignal(item()?.sizes[0]?.id ?? "", { ownedWrite: true });
  const pickCategory = (c: HardwareCategory) => {
    setCategory(c);
    setItemId(items()[0]?.id ?? "");
    setSizeId(item()?.sizes[0]?.id ?? "");
  };
  const pickItem = (id: string) => {
    setItemId(id);
    setSizeId(item()?.sizes[0]?.id ?? "");
  };
  const select = (
    label: string,
    value: () => string,
    set: (v: string) => void,
    options: () => [string, string][],
  ) => (
    <label class="pref-row">
      <span>{label}</span>
      <select class="prop-select" aria-label={label} onChange={(e) => set(e.currentTarget.value)}>
        <For each={options()}>
          {([v, name]) => (
            <option value={v} selected={value() === v}>
              {name}
            </option>
          )}
        </For>
      </select>
    </label>
  );
  const answer = await dialogs.ask({
    title: "Insert hardware",
    message: "Generic hardware, sized from the catalog. Move it into place afterwards.",
    body: () => (
      <div class="array-form">
        {select(
          "Kind",
          category,
          (v) => pickCategory(v as HardwareCategory),
          () => categories.map((c) => [c, CATEGORY_NAMES[c]]),
        )}
        {select("Item", itemId, pickItem, () => items().map((h) => [h.id, h.name]))}
        {select("Size", sizeId, setSizeId, () =>
          (item()?.sizes ?? []).map((s) => [s.id, s.label[units]]),
        )}
      </div>
    ),
    buttons: [
      { label: "Insert", value: "ok", primary: true },
      { label: "Cancel", value: "cancel" },
    ],
    dismissValue: "cancel",
  });
  const it = item();
  const size = it?.sizes.find((s) => s.id === sizeId());
  if (answer !== "ok" || !it || !size) return undefined;
  const [length, width, thickness] = hardwareDims(it, size, units);
  const cur = store.current();
  const box = Object.keys(cur.instances).length ? modelBox(cur) : undefined;
  const room = units === "in" ? 2 : 50;
  const position: Vec3 = box ? [box.max.x + room, box.min.y, 0] : [...cur.ucsOrigin];
  const ids = { def: newId(), inst: newId() };
  const r = store.dispatch(createPart, {
    kind: "hardware",
    name: it.name,
    shape: { length, width, thickness, item: it.id, size: size.id },
    material: hardwareMaterial(it, cur.settings.defaultMaterial),
    placement: { position, rotation: [0, 0, 0, 1], mirrored: false },
    ids,
  } as never);
  if (!r.ok) {
    ui.notify(r.error, "error");
    return undefined;
  }
  return ids.inst as InstId;
}

export function HardwareListView(props: { session: Session }) {
  const { store, ui } = props.session;
  const rows = createMemo(() => hardwareList(store.model()));
  const fmt = (v: number) => formatForSettings(v, store.model().settings);
  const exportCsv = async () => {
    try {
      const r = await saveCsv(
        `${store.model().meta.title} hardware list`,
        hardwareListCsv(rows(), fmt),
      );
      if (r === "saved") ui.notify("Hardware list exported");
    } catch (e) {
      ui.notify(`The hardware list couldn't be saved: ${String(e)}`, "error");
    }
  };
  return (
    <div class="cutlist">
      <div class="cutlist-bar">
        <span class="cutlist-summary">
          {rows().reduce((n, r) => n + r.qty, 0)} pieces · {rows().length} rows
        </span>
        <button type="button" onClick={() => void exportCsv()}>
          Export CSV…
        </button>
      </div>
      <Show
        when={rows().length}
        fallback={<p class="cutlist-empty">No hardware is in the model yet.</p>}
      >
        <div class="cutlist-scroll">
          <table class="cutlist-table hardware-table">
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col" class="num">
                  Qty
                </th>
                <th scope="col">Size</th>
                <th scope="col">Material</th>
                <th scope="col">Notes</th>
              </tr>
            </thead>
            <tbody>
              <For each={rows()}>
                {(r) => (
                  <tr class={`hw-${r.kind}`}>
                    <td class="name">{r.name}</td>
                    <td class="num">{r.qty}</td>
                    <td class="size">{hardwareSizeText(r, fmt)}</td>
                    <td>{r.material}</td>
                    <td class="notes">{r.notes}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
    </div>
  );
}
