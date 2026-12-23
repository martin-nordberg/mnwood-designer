/**
 * The single compact toolbar [UI-03, UI-08] (design §12.2): standard views, create (part shape +
 * stock size), tools, display toggles. Buttons are at least 32 px for pens and have tooltips.
 */

import type { JSX } from "@solidjs/web";
import { For, useContext } from "solid-js";
import { ActionsContext } from "../../app/context.ts";
import { SessionContext } from "../../app/session.ts";
import { stockSizes } from "../../app/ui.ts";
import { setSettings } from "../../commands/modelCommands.ts";
import { formatForSettings } from "../../model/format.ts";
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
  const sizes = () => stockSizes(ui.create().kind, settings().units, ui.create().material);
  const label = (s: { label?: string; value: number }) =>
    s.label ?? formatForSettings(s.value, settings(), { withUnit: true });
  return (
    <select
      class="tb-stock"
      aria-label={ui.create().kind === "cylinder" ? "Stock diameter" : "Stock thickness"}
      title={
        ui.create().kind === "cylinder" ? "Diameter of the new part" : "Thickness of the new part"
      }
      onChange={(e) => {
        const value = Number(e.currentTarget.value);
        ui.setCreate({ ...ui.create(), size: value });
      }}
    >
      <For each={sizes()}>
        {(s) => (
          <option value={String(s.value)} selected={Math.abs(s.value - ui.create().size) < 1e-9}>
            {label(s)}
          </option>
        )}
      </For>
    </select>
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
        <ToolButton action="tool.shape" icon="shape" />
      </Group>
      <Group label="Dimension and measure">
        <ToolButton action="tool.dimension" icon="dimension" />
        <ToolButton action="tool.measure" icon="measure" />
        <ToolButton action="tool.origin" icon="origin" />
      </Group>
      <Group label="Display">
        <ToolButton action="view.dimensions" icon="dims" />
        <ToolButton action="view.xray" icon="xray" />
        <ToolButton action="view.jointHighlight" icon="highlight" />
        <OpacitySlider />
      </Group>
    </div>
  );
}
