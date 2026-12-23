/**
 * Finish [MAT-07, MAT-08]: natural or painted, per part. The picker offers the palettes'
 * colors, the recent colors and a free color picker; "Manage palettes…" opens the manager.
 */

import { createMemo, createSignal, For, Show, untrack, useContext } from "solid-js";
import { ActionsContext } from "../../app/context.ts";
import { SessionContext } from "../../app/session.ts";
import { setFinish } from "../../commands/finishCommands.ts";
import {
  colorLabel,
  customColor,
  type Palette,
  paintColor,
  STAIN_PRESETS,
} from "../../model/paint.ts";
import type { DefId, PaintColor } from "../../model/types.ts";
import { Row, useEdit } from "./fields.tsx";

export function FinishField(props: { defs: DefId[] }) {
  const session = useContext(SessionContext);
  const { store, palettes } = session;
  const edit = useEdit();
  const [open, setOpen] = createSignal(false);
  const finishes = () =>
    props.defs.map((id) => store.model().definitions[id]?.finish ?? { kind: "natural" as const });
  const kind = () => {
    const ks = new Set(finishes().map((f) => f.kind));
    return ks.size === 1 ? [...ks][0] : "";
  };
  const color = (): PaintColor | undefined => {
    const ids = new Set(finishes().map((f) => (f.kind === "paint" ? f.colorId : "")));
    const [only] = ids;
    return ids.size === 1 && only ? store.model().colors[only] : undefined;
  };
  const stain = () => {
    const f = finishes()[0];
    return f?.kind === "stain" ? f : undefined;
  };
  const apply = (c: PaintColor) => {
    edit.run(setFinish, { defs: props.defs, finish: { kind: "paint", colorId: c.id }, color: c });
    palettes.used(c);
  };
  return (
    <>
      <Row label="Finish">
        <div class="finish">
          <select
            class="prop-select"
            aria-label="Finish"
            onChange={(e) => {
              const v = e.currentTarget.value;
              if (v === "natural" || v === "stain") {
                const preset = STAIN_PRESETS[0] as (typeof STAIN_PRESETS)[number];
                edit.run(setFinish, {
                  defs: props.defs,
                  finish:
                    v === "natural"
                      ? { kind: "natural" }
                      : { kind: "stain", tint: preset.tint, strength: preset.strength },
                });
                setOpen(false);
              } else setOpen(true);
            }}
          >
            <Show when={kind() === ""}>
              <option value="" selected>
                (mixed)
              </option>
            </Show>
            <option value="natural" selected={kind() === "natural"}>
              Natural
            </option>
            <option value="paint" selected={kind() === "paint" || (open() && kind() !== "paint")}>
              Paint
            </option>
            <option value="stain" selected={kind() === "stain" && !open()}>
              Stain or clear finish
            </option>
          </select>
          <Show when={kind() === "paint" || open()}>
            <button
              type="button"
              class="paint-current"
              aria-expanded={open() ? "true" : "false"}
              aria-label={`Paint color: ${color() ? colorLabel(color() as PaintColor) : "choose"}`}
              onClick={() => setOpen(!open())}
            >
              <span class="swatch" style={{ background: color()?.hex ?? "transparent" }} />
              <span class="paint-name">
                {color() ? colorLabel(color() as PaintColor) : "Choose…"}
              </span>
            </button>
          </Show>
        </div>
      </Row>
      <Show when={open()}>
        <PaintPicker current={color()?.id} onPick={apply} />
      </Show>
      <Show when={kind() === "stain" && !open() && stain()}>
        {(st) => <StainFields defs={props.defs} tint={st().tint} strength={st().strength} />}
      </Show>
    </>
  );
}

/** Stain [MAT-09]: a preset or a free tint, and how strongly it takes. */
function StainFields(props: { defs: DefId[]; tint: string; strength: number }) {
  const edit = useEdit();
  const set = (tint: string, strength: number, preview = false) =>
    (preview ? edit.preview : edit.run)(setFinish, {
      defs: props.defs,
      finish: { kind: "stain", tint, strength },
    });
  const preset = () => STAIN_PRESETS.find((p) => p.tint === props.tint)?.name ?? "";
  return (
    <>
      <Row label="Stain">
        <select
          class="prop-select"
          aria-label="Stain"
          onChange={(e) => {
            const p = STAIN_PRESETS.find((x) => x.name === e.currentTarget.value);
            if (p) set(p.tint, p.strength);
          }}
        >
          <Show when={!preset()}>
            <option value="" selected>
              Custom tint
            </option>
          </Show>
          <For each={STAIN_PRESETS}>
            {(p) => (
              <option value={p.name} selected={p.name === preset()}>
                {p.name}
              </option>
            )}
          </For>
        </select>
        <input
          type="color"
          class="stain-tint"
          aria-label="Stain tint"
          value={props.tint}
          onChange={(e) => set(e.currentTarget.value, props.strength)}
        />
      </Row>
      <Row label="Strength">
        <input
          type="range"
          class="prop-range"
          aria-label="Stain strength"
          min="0.05"
          max="1"
          step="0.05"
          value={String(props.strength)}
          onInput={(e) => set(props.tint, Number(e.currentTarget.value), true)}
          onChange={(e) => set(props.tint, Number(e.currentTarget.value))}
        />
      </Row>
    </>
  );
}

function Swatch(props: { color: PaintColor; current?: string; onPick: (c: PaintColor) => void }) {
  const label = () => colorLabel(props.color);
  return (
    <button
      type="button"
      class={["swatch-cell", { current: props.current === props.color.id }]}
      style={{ background: props.color.hex }}
      title={label()}
      aria-label={label()}
      aria-pressed={props.current === props.color.id ? "true" : "false"}
      onClick={() => props.onPick(props.color)}
    />
  );
}

export function PaintPicker(props: { current?: string; onPick: (c: PaintColor) => void }) {
  const { palettes } = useContext(SessionContext);
  const actions = useContext(ActionsContext);
  void palettes.loadBuiltIns();
  const list = () => palettes.all();
  const [paletteId, setPaletteId] = createSignal(untrack(() => list()[0]?.id ?? ""));
  const [query, setQuery] = createSignal("");
  const palette = (): Palette | undefined => list().find((p) => p.id === paletteId()) ?? list()[0];
  const shown = createMemo(() => {
    const p = palette();
    if (!p) return [];
    const q = query().trim().toLowerCase();
    return p.colors
      .filter((c) => !q || `${c.number} ${c.name}`.toLowerCase().includes(q))
      .slice(0, 400)
      .map((c) => paintColor(p.name, c));
  });
  let custom: HTMLInputElement | undefined;
  return (
    <fieldset class="paint-picker" aria-label="Paint colors">
      <div class="paint-picker-head">
        <select
          class="prop-select"
          aria-label="Palette"
          onChange={(e) => setPaletteId(e.currentTarget.value)}
        >
          <For each={list()}>
            {(p) => (
              <option value={p.id} selected={p.id === palette()?.id}>
                {p.name}
              </option>
            )}
          </For>
        </select>
        <input
          type="search"
          class="prop-text"
          placeholder="Find a color"
          aria-label="Find a color"
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
      </div>
      <Show when={palette()?.approximate}>
        <p class="paint-note">Colors are approximate.</p>
      </Show>
      <div class="swatch-grid">
        <For each={shown()}>
          {(c) => <Swatch color={c} current={props.current} onPick={props.onPick} />}
        </For>
      </div>
      <Show when={palettes.data().recent.length > 0}>
        <div class="paint-picker-label">Recent</div>
        <div class="swatch-grid recent">
          <For each={palettes.data().recent}>
            {(c) => <Swatch color={c} current={props.current} onPick={props.onPick} />}
          </For>
        </div>
      </Show>
      <div class="paint-picker-foot">
        <input type="color" aria-label="Custom color" value="#808080" ref={(el) => (custom = el)} />
        <button
          type="button"
          onClick={() => {
            if (custom) props.onPick(customColor(custom.value));
          }}
        >
          Use this color
        </button>
        <button type="button" class="link" onClick={() => actions?.get("tools.palettes").run()}>
          Manage palettes…
        </button>
      </div>
    </fieldset>
  );
}
