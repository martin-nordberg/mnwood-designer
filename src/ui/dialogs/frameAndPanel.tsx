/**
 * The frame-and-panel dialog [JOIN-T22]: the frame previews in the views while the values are
 * typed; OK keeps it as one undo step, Cancel takes it away.
 */

import { createSignal, For, Show } from "solid-js";
import type { Session } from "../../app/session.ts";
import {
  type FrameAndPanelArgs,
  frameAndPanel,
  frameAndPanelDefaults,
} from "../../commands/frameAndPanel.ts";
import { formatForSettings } from "../../model/format.ts";
import { newId } from "../../model/ids.ts";
import { seasonalMovement, suggestedPanelGap } from "../../model/movement.ts";
import { parameterValues } from "../../model/parameters.ts";
import { parseLength } from "../../model/parse.ts";
import { modelBox } from "../../model/transforms.ts";
import type { AsmId, Vec3 } from "../../model/types.ts";

type LengthKey =
  | "width"
  | "height"
  | "stile"
  | "rail"
  | "thickness"
  | "panelThickness"
  | "grooveWidth"
  | "grooveDepth"
  | "gap";

interface Field {
  key: LengthKey | "sides";
  label: string;
  /** Shown for this shape only. */
  shape?: "rect" | "polygon";
}

const FIELDS: Field[] = [
  { key: "sides", label: "Sides", shape: "polygon" },
  { key: "width", label: "Width (across the flats)", shape: "polygon" },
  { key: "width", label: "Width", shape: "rect" },
  { key: "height", label: "Height", shape: "rect" },
  { key: "stile", label: "Stile width" },
  { key: "rail", label: "Rail width", shape: "rect" },
  { key: "thickness", label: "Frame thickness" },
  { key: "panelThickness", label: "Panel thickness" },
  { key: "grooveWidth", label: "Groove width" },
  { key: "grooveDepth", label: "Groove depth" },
  { key: "gap", label: "Panel gap (each side)" },
];

/** Show the dialog; resolves to the new assembly once it closes, if one was made. */
export async function runFrameAndPanelDialog(session: Session): Promise<AsmId | undefined> {
  const { store, dialogs, ui } = session;
  const m = store.current();
  const fmt = (v: number) => formatForSettings(v, m.settings);
  const fine = (v: number) => formatForSettings(v, m.settings, { joinery: true, withUnit: true });
  const d = frameAndPanelDefaults(m.settings.units);
  // The panel's width across its grain, and the gap its movement calls for [GRAIN-03].
  const mat = m.settings.defaultMaterial;
  const panelWidth = (a: Pick<FrameAndPanelArgs, "width" | "stile" | "groove">) =>
    a.width - 2 * a.stile + 2 * a.groove.depth;
  const gapFor = (a: Pick<FrameAndPanelArgs, "width" | "stile" | "groove">) =>
    suggestedPanelGap(m.settings, mat, panelWidth(a));
  d.gap = gapFor(d);
  // Beside whatever is there already, on the ground.
  const ids = Object.keys(m.instances);
  const box = ids.length ? modelBox(m) : undefined;
  const room = m.settings.units === "in" ? 4 : 100;
  const origin: Vec3 = box ? [box.max.x + room, box.min.y, 0] : [...m.ucsOrigin];
  const initial: Record<string, string> = {
    sides: String(d.sides),
    width: fmt(d.width),
    height: fmt(d.height),
    stile: fmt(d.stile),
    rail: fmt(d.rail),
    thickness: fmt(d.thickness),
    panelThickness: fmt(d.panelThickness),
    grooveWidth: fmt(d.groove.width),
    grooveDepth: fmt(d.groove.depth),
    gap: fmt(d.gap),
  };
  const text = { ...initial };
  const [shape, setShape] = createSignal<"rect" | "polygon">("rect", { ownedWrite: true });
  const [corners, setCorners] = createSignal(d.corners, { ownedWrite: true });
  const [panel, setPanel] = createSignal(d.panel, { ownedWrite: true });
  const [plane, setPlane] = createSignal(d.plane, { ownedWrite: true });
  const [errors, setErrors] = createSignal<Record<string, string>>({}, { ownedWrite: true });
  const [problem, setProblem] = createSignal("", { ownedWrite: true });
  // The gap follows the panel's width until it's typed.
  // A plain flag: update() reads it straight after it's set, before signals flush.
  let gapAuto = true;
  const [gapText, setGapText] = createSignal(initial.gap ?? "", { ownedWrite: true });
  const [note, setNote] = createSignal("", { ownedWrite: true });
  const asm = newId() as AsmId;
  let valid = false;

  const update = () => {
    const values: Record<string, number> = {};
    const errs: Record<string, string> = {};
    for (const f of FIELDS) {
      if (f.shape && f.shape !== shape()) continue;
      if (f.key === "gap" && gapAuto) continue;
      const raw = text[f.key] ?? "";
      if (f.key === "sides") {
        const n = Number(raw.trim());
        if (Number.isInteger(n) && n >= 3 && n <= 12) values.sides = n;
        else errs.sides = "A whole number, 3 to 12";
        continue;
      }
      const r = parseLength(raw, m.settings.units, parameterValues(store.current()));
      if (r.ok) values[f.key] = r.value;
      else errs[f.key] = r.message;
    }
    const sized = {
      width: values.width ?? d.width,
      stile: values.stile ?? d.stile,
      groove: { width: 0, depth: values.grooveDepth ?? 0 },
    };
    const movement = seasonalMovement(m.settings, mat, panelWidth(sized));
    setNote(
      movement === undefined
        ? ""
        : `The panel moves about ${fine(movement)} across its width with the seasons.`,
    );
    if (gapAuto) {
      values.gap = gapFor(sized);
      text.gap = fmt(values.gap);
      setGapText(text.gap);
    }
    setErrors(errs);
    valid = false;
    if (Object.keys(errs).length) return setProblem("");
    const args: FrameAndPanelArgs & { asm: AsmId } = {
      ...d,
      shape: shape(),
      sides: values.sides ?? d.sides,
      width: values.width ?? d.width,
      height: values.height ?? d.height,
      stile: values.stile ?? d.stile,
      rail: values.rail ?? d.rail,
      thickness: values.thickness ?? d.thickness,
      panelThickness: values.panelThickness ?? d.panelThickness,
      groove: { width: values.grooveWidth ?? 0, depth: values.grooveDepth ?? 0 },
      gap: values.gap ?? 0,
      corners: shape() === "polygon" ? "miter" : corners(),
      panel: shape() === "polygon" ? "flat" : panel(),
      plane: plane(),
      origin,
      asm,
    };
    const r = store.preview(frameAndPanel, args);
    setProblem(r.ok ? "" : r.error);
    valid = r.ok;
  };

  store.beginPreview();
  const answer = await dialogs.ask({
    title: "Frame and panel",
    message:
      "Stiles, rails and a panel in a groove, joined and grouped as an assembly. Edit them afterwards like any other parts.",
    body: () => {
      queueMicrotask(update);
      const choice = <T extends string>(
        label: string,
        value: () => T,
        set: (v: T) => void,
        options: [T, string][],
      ) => (
        <label class="pref-row">
          <span>{label}</span>
          <select
            class="prop-select"
            aria-label={label}
            onChange={(e) => {
              set(e.currentTarget.value as T);
              update();
            }}
          >
            <For each={options}>
              {([v, name]) => (
                <option value={v} selected={value() === v}>
                  {name}
                </option>
              )}
            </For>
          </select>
        </label>
      );
      return (
        <div class="array-form">
          {choice("Shape", shape, setShape, [
            ["rect", "Rectangle (a door)"],
            ["polygon", "Polygon, mitered (a trivet)"],
          ])}
          {choice("Lies", plane, setPlane, [
            ["XZ", "Standing, facing front"],
            ["XY", "Flat, facing up"],
          ])}
          <Show when={shape() === "rect"}>
            {choice("Corners", corners, setCorners, [
              ["mortiseTenon", "Mortise and tenon"],
              ["copeStick", "Cope and stick"],
              ["miter", "Mitered"],
            ])}
            {choice("Panel", panel, setPanel, [
              ["raised", "Raised"],
              ["flat", "Flat"],
            ])}
          </Show>
          <For each={FIELDS}>
            {(f) => (
              <Show when={!f.shape || f.shape === shape()}>
                <label class="pref-row">
                  <span>{f.label}</span>
                  <input
                    type="text"
                    class={["prop-text", { invalid: !!errors()[f.key] }]}
                    aria-label={f.label}
                    aria-invalid={errors()[f.key] ? "true" : undefined}
                    title={errors()[f.key]}
                    value={f.key === "gap" ? gapText() : (text[f.key] ?? "")}
                    onInput={(e) => {
                      text[f.key] = e.currentTarget.value;
                      if (f.key === "gap") {
                        gapAuto = false;
                        setGapText(e.currentTarget.value);
                      }
                      update();
                    }}
                  />
                </label>
              </Show>
            )}
          </For>
          <Show when={note()}>
            <p class="dialog-note">{note()}</p>
          </Show>
          <Show when={Object.values(errors())[0] ?? problem()}>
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
    return asm;
  }
  store.cancel();
  if (answer === "ok") ui.notify("No frame was made: check the values.", "error");
  return undefined;
}
