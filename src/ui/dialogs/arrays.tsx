/**
 * Linear and polar array dialogs [DUP-05, DUP-06]: the copies preview in the views while the
 * values are typed; OK keeps them as one undo step, Cancel takes them away.
 */

import { createSignal, For, Show } from "solid-js";
import type { Session } from "../../app/session.ts";
import { arrayLinear, arrayPolar } from "../../commands/linkCommands.ts";
import { formatForSettings } from "../../model/format.ts";
import { parameterValues } from "../../model/parameters.ts";
import { parseLength } from "../../model/parse.ts";
import type { InstId, Vec3 } from "../../model/types.ts";

export type ArrayKind = "linear" | "polar";

interface Field {
  key: string;
  label: string;
  initial: string;
  kind: "count" | "length" | "angle";
}

function parse(f: Field, text: string, session: Session): number | string {
  const m = session.store.current();
  if (f.kind === "count") {
    const n = Number(text.trim());
    return Number.isInteger(n) && n >= 2 ? n : "A whole number, 2 or more";
  }
  if (f.kind === "angle") {
    const n = Number(text.trim().replace(/°$/, ""));
    return Number.isFinite(n) && n !== 0 ? n : "An angle in degrees";
  }
  const r = parseLength(text, m.settings.units, parameterValues(m));
  return r.ok ? r.value : r.message;
}

/** Show the dialog for the selected parts; resolves once it closes. */
export async function runArrayDialog(
  session: Session,
  kind: ArrayKind,
  insts: InstId[],
): Promise<boolean> {
  const { store, dialogs, ui } = session;
  const m = store.current();
  const fmt = (v: number) => formatForSettings(v, m.settings);
  const fields: Field[] =
    kind === "linear"
      ? [
          { key: "count", label: "Count, with the original", initial: "3", kind: "count" },
          { key: "x", label: "X", initial: fmt(0), kind: "length" },
          { key: "y", label: "Y", initial: fmt(0), kind: "length" },
          { key: "z", label: "Z", initial: fmt(0), kind: "length" },
        ]
      : [
          { key: "count", label: "Count, with the original", initial: "6", kind: "count" },
          { key: "cx", label: "Center X", initial: fmt(0), kind: "length" },
          { key: "cy", label: "Center Y", initial: fmt(0), kind: "length" },
          { key: "cz", label: "Center Z", initial: fmt(0), kind: "length" },
          { key: "angle", label: "Angle (360: a full turn)", initial: "360", kind: "angle" },
        ];
  const text: Record<string, string> = Object.fromEntries(fields.map((f) => [f.key, f.initial]));
  const [errors, setErrors] = createSignal<Record<string, string>>({}, { ownedWrite: true });
  const [spread, setSpread] = createSignal(false, { ownedWrite: true });
  const [axis, setAxis] = createSignal<0 | 1 | 2>(2, { ownedWrite: true });
  let valid = false;

  const update = () => {
    const values: Record<string, number> = {};
    const errs: Record<string, string> = {};
    for (const f of fields) {
      const v = parse(f, text[f.key] ?? "", session);
      if (typeof v === "string") errs[f.key] = v;
      else values[f.key] = v;
    }
    setErrors(errs);
    valid = false;
    if (Object.keys(errs).length) return;
    const o = store.current().ucsOrigin;
    const r =
      kind === "linear"
        ? store.preview(arrayLinear, {
            insts,
            count: values.count ?? 2,
            step: [values.x ?? 0, values.y ?? 0, values.z ?? 0],
            spread: spread(),
          })
        : store.preview(arrayPolar, {
            insts,
            count: values.count ?? 2,
            center: [
              (values.cx ?? 0) + o[0],
              (values.cy ?? 0) + o[1],
              (values.cz ?? 0) + o[2],
            ] as Vec3,
            axis: [axis() === 0 ? 1 : 0, axis() === 1 ? 1 : 0, axis() === 2 ? 1 : 0],
            angle: values.angle ?? 360,
          });
    if (!r.ok) setErrors({ count: r.error });
    valid = r.ok;
  };

  store.beginPreview();
  const answer = await dialogs.ask({
    title: kind === "linear" ? "Linear array" : "Polar array",
    message:
      kind === "linear"
        ? "Linked copies in a row. Each one this far from the last, or the last one this far away."
        : "Linked copies around an axis, evenly over a full turn or from 0 to the angle.",
    body: () => {
      queueMicrotask(update);
      return (
        <div class="array-form">
          <For each={fields}>
            {(f) => (
              <label class="pref-row">
                <span>{f.label}</span>
                <input
                  type="text"
                  class={["prop-text", { invalid: !!errors()[f.key] }]}
                  aria-label={f.label}
                  aria-invalid={errors()[f.key] ? "true" : undefined}
                  title={errors()[f.key]}
                  value={f.initial}
                  onInput={(e) => {
                    text[f.key] = e.currentTarget.value;
                    update();
                  }}
                />
              </label>
            )}
          </For>
          <Show when={kind === "linear"}>
            <label class="prop-check">
              <input
                type="checkbox"
                aria-label="Spread over the distance"
                checked={spread()}
                onChange={(e) => {
                  setSpread(e.currentTarget.checked);
                  update();
                }}
              />
              The last copy at that distance, the rest evenly between
            </label>
          </Show>
          <Show when={kind === "polar"}>
            <label class="pref-row">
              <span>Axis</span>
              <select
                class="prop-select"
                aria-label="Axis"
                onChange={(e) => {
                  setAxis(Number(e.currentTarget.value) as 0 | 1 | 2);
                  update();
                }}
              >
                <option value="2" selected>
                  Z (vertical)
                </option>
                <option value="0">X</option>
                <option value="1">Y</option>
              </select>
            </label>
          </Show>
          <Show when={Object.values(errors())[0]}>
            {(e) => (
              <p class="prop-problem" role="alert">
                {e()}
              </p>
            )}
          </Show>
        </div>
      );
    },
    buttons: [
      { label: "OK", value: "ok", primary: true },
      { label: "Cancel", value: "cancel" },
    ],
    dismissValue: "cancel",
  });
  if (answer === "ok" && valid) {
    store.commit();
    return true;
  }
  store.cancel();
  if (answer === "ok") ui.notify("Nothing was copied: check the values.", "error");
  return false;
}
