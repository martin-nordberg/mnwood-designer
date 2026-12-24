/**
 * The single compact toolbar [UI-03, UI-08] (design §12.2): standard views, create (part shape +
 * stock size), tools, display toggles. Buttons are at least 32 px for pens and have tooltips.
 */

import type { JSX } from "@solidjs/web";
import { createSignal, For, Show, useContext } from "solid-js";
import { ActionsContext } from "../../app/context.ts";
import { SessionContext } from "../../app/session.ts";
import type { ShapeType } from "../../app/ui.ts";
import { stockSizes } from "../../app/ui.ts";
import { setSettings } from "../../commands/modelCommands.ts";
import { NONWOOD, SHEET_MATERIALS } from "../../data/index.ts";
import { JOINT_TYPE_IDS, JOINT_TYPES } from "../../joints/registry.ts";
import { formatForSettings } from "../../model/format.ts";
import { parseLength } from "../../model/parse.ts";
import type { JointTypeId } from "../../model/types.ts";
import { Icon } from "../icons.tsx";
import { useEdit } from "../properties/fields.tsx";

function ToolButton(props: { action: string; icon?: string; text?: string }) {
  const actions = useContext(ActionsContext);
  const a = () => actions.get(props.action);
  const tip = () =>
    a().shortcut ? `${a().hint ?? a().label} (${a().shortcut})` : (a().hint ?? a().label);
  return (
    <button
      type="button"
      class={["tb-button", { "tb-text": !props.icon, active: a().checked?.() ?? false }]}
      disabled={!a().enabled()}
      aria-pressed={a().checked ? (a().checked?.() ? "true" : "false") : undefined}
      aria-label={a().label}
      title={tip()}
      onClick={() => a().run()}
    >
      {props.icon ? <Icon name={props.icon} /> : (props.text ?? a().label)}
    </button>
  );
}

function Group(props: { label: string; children: JSX.Element }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: role=group on a div is the toolbar pattern
    <div class="tb-group" role="group" aria-label={props.label}>
      {props.children}
    </div>
  );
}

/** Stock thickness or diameter for the Create tool [DP-03, SEL-02, SEL-03]. */
function StockPicker() {
  const { ui, store } = useContext(SessionContext);
  const settings = () => store.model().settings;
  const sizes = () => {
    const list = stockSizes(ui.create().kind, settings().units, ui.create().material);
    const size = ui.create().size;
    // A typed size that isn't stock still shows as the current choice [SEL-02].
    return list.some((s) => Math.abs(s.value - size) < 1e-9) ? list : [...list, { value: size }];
  };
  const label = (s: { label?: string; value: number }) =>
    s.label ?? formatForSettings(s.value, settings(), { withUnit: true });
  const [custom, setCustom] = createSignal(false);
  const [error, setError] = createSignal("");
  const what = () => (ui.create().kind === "cylinder" ? "diameter" : "thickness");
  return (
    <Show
      when={!custom()}
      fallback={
        <input
          class="tb-stock tb-stock-custom"
          aria-label={`Custom ${what()}`}
          aria-invalid={error() ? "true" : "false"}
          title={error() || `Type a ${what()}, then Enter`}
          ref={(el) => queueMicrotask(() => el.focus())}
          onKeyDown={(e) => {
            if (e.key === "Escape") setCustom(false);
            if (e.key !== "Enter") return;
            const r = parseLength(e.currentTarget.value, settings().units);
            if (!r.ok || !(r.value > 0)) {
              setError(r.ok ? "Must be greater than zero" : r.message);
              return;
            }
            setError("");
            ui.setCreate({ ...ui.create(), size: r.value });
            setCustom(false);
          }}
          onBlur={() => setCustom(false)}
        />
      }
    >
      <select
        class="tb-stock"
        aria-label={ui.create().kind === "cylinder" ? "Stock diameter" : "Stock thickness"}
        title={
          ui.create().kind === "cylinder" ? "Diameter of the new part" : "Thickness of the new part"
        }
        onChange={(e) => {
          if (e.currentTarget.value === "custom") {
            setCustom(true);
            return;
          }
          ui.setCreate({ ...ui.create(), size: Number(e.currentTarget.value) });
        }}
      >
        <For each={sizes()}>
          {(s) => (
            <option value={String(s.value)} selected={Math.abs(s.value - ui.create().size) < 1e-9}>
              {label(s)}
            </option>
          )}
        </For>
        <option value="custom">Other…</option>
      </select>
    </Show>
  );
}

/** Sheet material for panels, non-wood material for solids [PART-03, PART-08]. */
function CreateMaterial() {
  const { ui, store } = useContext(SessionContext);
  const options = () =>
    ui.create().kind === "panel"
      ? SHEET_MATERIALS.map((m) => ({ kind: "sheet" as const, id: m.id, name: m.name }))
      : ui.create().kind === "solid"
        ? NONWOOD.map((m) => ({ kind: "nonwood" as const, id: m.id, name: m.name }))
        : [];
  return (
    <Show when={options().length}>
      <select
        class="tb-material"
        aria-label="Material of the new part"
        onChange={(e) => {
          const m = options().find((o) => o.id === e.currentTarget.value);
          if (!m) return;
          const spec = { ...ui.create(), material: { kind: m.kind, id: m.id } };
          // A panel takes the new sheet's nearest actual thickness.
          if (m.kind === "sheet") {
            const list = stockSizes("panel", store.current().settings.units, spec.material);
            const near = list.reduce(
              (a, b) => (Math.abs(b.value - spec.size) < Math.abs(a.value - spec.size) ? b : a),
              list[0] ?? { value: spec.size },
            );
            spec.size = near.value;
          }
          ui.setCreate(spec);
        }}
      >
        <For each={options()}>
          {(o) => (
            <option value={o.id} selected={ui.create().material?.id === o.id}>
              {o.name}
            </option>
          )}
        </For>
      </select>
    </Show>
  );
}

/** Model-wide opacity [VIEW-05]: previews while dragging, one undo step on release. */
function OpacitySlider() {
  const { store } = useContext(SessionContext);
  const edit = useEdit();
  return (
    <label class="tb-opacity" title="Opacity of the whole model (parts can override it)">
      <span>Opacity</span>
      <input
        type="range"
        aria-label="Model opacity"
        min="0.1"
        max="1"
        step="0.05"
        value={String(store.model().settings.opacity)}
        onInput={(e) => edit.preview(setSettings, { opacity: Number(e.currentTarget.value) })}
        onChange={(e) => edit.run(setSettings, { opacity: Number(e.currentTarget.value) })}
      />
    </label>
  );
}

/** How far apart the exploded view moves the parts [VIEW-06]; shown while exploded. */
function ExplodeSlider() {
  const { ui } = useContext(SessionContext);
  return (
    <Show when={ui.explode() > 0}>
      <label class="tb-opacity" title="How far apart the parts move">
        <span>Explode</span>
        <input
          type="range"
          aria-label="Explode amount"
          min="0.05"
          max="1.5"
          step="0.05"
          value={String(ui.explode())}
          onInput={(e) => ui.setExplode(Number(e.currentTarget.value))}
        />
      </label>
    </Show>
  );
}

/** The type the Joint tool makes; choosing one starts the tool [JOIN-01]. */
function JointTypePicker() {
  const { ui } = useContext(SessionContext);
  return (
    <select
      class="tb-joint-type"
      aria-label="Joint type"
      value={ui.jointType()}
      onChange={(e) => {
        ui.setJointType(e.currentTarget.value as JointTypeId);
        ui.setTool("joint");
      }}
    >
      <For each={JOINT_TYPE_IDS}>{(id) => <option value={id}>{JOINT_TYPES[id].label}</option>}</For>
    </select>
  );
}

/** What the Shape tool adds; choosing one starts the tool [SHAPE-01..03]. */
function ShapeTypePicker() {
  const { ui } = useContext(SessionContext);
  return (
    <select
      class="tb-joint-type"
      aria-label="Shaping type"
      value={ui.shapeType()}
      onChange={(e) => {
        ui.setShapeType(e.currentTarget.value as ShapeType);
        ui.setTool("shape");
      }}
    >
      <option value="roundover">Roundover</option>
      <option value="chamfer">Chamfer</option>
      <option value="cove">Cove</option>
      <option value="ogee">Ogee</option>
      <option value="bead">Bead</option>
      <option value="bevel">Bevel</option>
      <option value="taper">Taper</option>
      <option value="arc">Arc from an edge</option>
      <option value="raisedPanel">Raised panel</option>
      <option value="hole">Hole or cutout</option>
    </select>
  );
}

export function Toolbar() {
  return (
    <div class="toolbar" role="toolbar" aria-label="Tools">
      <Group label="Standard views">
        <ToolButton action="view.front" text="Front" />
        <ToolButton action="view.back" text="Back" />
        <ToolButton action="view.left" text="Left" />
        <ToolButton action="view.right" text="Right" />
        <ToolButton action="view.top" text="Top" />
        <ToolButton action="view.bottom" text="Bottom" />
        <ToolButton action="view.iso" text="Iso" />
        <ToolButton action="view.fit" icon="fit" />
      </Group>
      <Group label="Layout">
        <ToolButton action="view.layout.single" icon="single" />
        <ToolButton action="view.layout.side" icon="side" />
        <ToolButton action="view.layout.quad" icon="quad" />
      </Group>
      <Group label="Create">
        <ToolButton action="create.board" icon="board" />
        <ToolButton action="create.panel" icon="panel" />
        <ToolButton action="create.cylinder" icon="cylinder" />
        <ToolButton action="create.solid" icon="solid" />
        <StockPicker />
        <CreateMaterial />
      </Group>
      <Group label="Edit">
        <ToolButton action="tool.select" icon="select" />
        <ToolButton action="tool.move" icon="move" />
        <ToolButton action="tool.rotate" icon="rotate" />
        <ToolButton action="tool.duplicate" icon="duplicate" />
        <ToolButton action="tool.mirror" icon="mirror" />
      </Group>
      <Group label="Joinery and shaping">
        <ToolButton action="tool.joint" icon="joint" />
        <JointTypePicker />
        <ToolButton action="tool.shape" icon="shape" />
        <ShapeTypePicker />
      </Group>
      <Group label="Dimension and measure">
        <ToolButton action="tool.dimension" icon="dimension" />
        <ToolButton action="tool.measure" icon="measure" />
        <ToolButton action="tool.origin" icon="origin" />
      </Group>
      <Group label="Display">
        <ToolButton action="view.dimensions" icon="dims" />
        <ToolButton action="view.xray" icon="xray" />
        <ToolButton action="view.hiddenLine" icon="hiddenLine" />
        <ToolButton action="view.explode" icon="explode" />
        <ExplodeSlider />
        <ToolButton action="view.jointHighlight" icon="highlight" />
        <ToolButton action="edit.sketchMode" icon="sketch" />
        <OpacitySlider />
      </Group>
    </div>
  );
}
