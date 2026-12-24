/** Shaping op properties [PROP-05, SHAPE-*]: type, edges or faces, parameters. */

import { For, Show, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import { removeShaping, updateShaping } from "../../commands/partCommands.ts";
import { toolSizes } from "../../data/index.ts";
import { formatForSettings } from "../../model/format.ts";
import type { InstId, ShapingOpId } from "../../model/types.ts";
import { MeasureInput } from "../measure/MeasureInput.tsx";
import { Check, Row, useEdit } from "./fields.tsx";
import { ParamField } from "./JointProperties.tsx";

const SHAPING_NAMES = {
  roundover: "Roundover",
  chamfer: "Chamfer",
  taper: "Taper",
  arc: "Arc",
} as const;
const SEG_NAMES = { line: "Straight", arc: "3-point arc", fair: "Fair curve" } as const;
export const shapingName = (type: keyof typeof SHAPING_NAMES) => SHAPING_NAMES[type];

export function ShapingFields(props: { inst: InstId; op: ShapingOpId }) {
  const session = useContext(SessionContext);
  const { store } = session;
  const edit = useEdit();
  const m = () => store.model();
  const defId = () => m().instances[props.inst]?.defId ?? "";
  const op = () => m().definitions[defId()]?.shaping.find((o) => o.id === props.op);
  const s = () => m().settings;
  const edgeOp = () => {
    const o = op();
    return o && (o.type === "roundover" || o.type === "chamfer") ? o : undefined;
  };
  const arcOp = () => {
    const o = op();
    return o?.type === "arc" ? o : undefined;
  };
  const taperOp = () => {
    const o = op();
    return o?.type === "taper" ? o : undefined;
  };
  const update = (changes: Parameters<typeof updateShaping.apply>[1]["changes"]) =>
    edit.run(updateShaping, { def: defId(), op: props.op, changes });

  return (
    <Show when={op()}>
      {(o) => (
        <div class="shaping" data-op={o().id}>
          <Row label="Type">
            <span class="prop-readonly">{shapingName(o().type)}</span>
          </Row>
          <Show when={edgeOp()}>
            {(edge) => (
              <>
                <Row label="Edges">
                  <span class="prop-readonly">{edge().edges.join(", ")}</span>
                </Row>
                <ParamField
                  spec={{ key: "size", label: "Size", kind: "length" }}
                  value={edge().params.size}
                  onChange={(size) => update({ params: { size } })}
                />
                <Row label="Router bit">
                  <select
                    class="prop-select"
                    aria-label="Router bit size"
                    onChange={(ev) => {
                      const size = Number(ev.currentTarget.value);
                      ev.currentTarget.selectedIndex = 0;
                      if (size) update({ params: { size: { value: size } } });
                    }}
                  >
                    <option value="">Pick a bit…</option>
                    <For each={toolSizes(edge().type, s().units)}>
                      {(v) => (
                        <option value={String(v)}>
                          {formatForSettings(v, s(), { joinery: true })}
                        </option>
                      )}
                    </For>
                  </select>
                </Row>
                <Row label="Stops">
                  <Check
                    label="Stop at joints"
                    checked={edge().stops.autoAtJoints}
                    onChange={(auto) =>
                      update({
                        stops: auto
                          ? { autoAtJoints: true, clearance: 0 }
                          : { autoAtJoints: false, start: 0, end: 0 },
                      })
                    }
                  />
                </Row>
              </>
            )}
          </Show>
          <Show when={taperOp()}>
            {(taper) => (
              <>
                <Row label="Faces">
                  <span class="prop-readonly">{taper().faces.join(", ")}</span>
                </Row>
                <Row label="Starts at">
                  <MeasureInput
                    label="Taper start"
                    field="length"
                    slider={false}
                    min={0}
                    value={taper().startOffset}
                    settings={s()}
                    onCommit={(startOffset) => update({ startOffset })}
                  />
                </Row>
                <Show when={taper().endSize.w !== undefined}>
                  <Row label="End width">
                    <MeasureInput
                      label="End width"
                      field="thickness"
                      slider={false}
                      value={taper().endSize.w ?? 0}
                      settings={s()}
                      onCommit={(w) => update({ endSize: { ...taper().endSize, w } })}
                    />
                  </Row>
                </Show>
                <Show when={taper().endSize.t !== undefined}>
                  <Row label="End thickness">
                    <MeasureInput
                      label="End thickness"
                      field="thickness"
                      slider={false}
                      value={taper().endSize.t ?? 0}
                      settings={s()}
                      onCommit={(t) => update({ endSize: { ...taper().endSize, t } })}
                    />
                  </Row>
                </Show>
              </>
            )}
          </Show>
          <Show when={arcOp()}>
            {(arc) => (
              <>
                <Row label="Cut from">
                  <span class="prop-readonly">{arc().face}</span>
                </Row>
                <Row label="Curve">
                  <span class="prop-readonly">
                    {arc()
                      .curve.segs.map((g) => SEG_NAMES[g.kind])
                      .join(", ")}
                  </span>
                </Row>
                <div class="prop-actions">
                  <button
                    type="button"
                    onClick={async () => {
                      const { editArc } = await import("../dialogs/curveEditor.tsx");
                      await editArc(session, props.inst, props.op);
                    }}
                  >
                    Edit curve…
                  </button>
                </div>
              </>
            )}
          </Show>
          <div class="prop-actions">
            <button
              type="button"
              onClick={() => edit.run(removeShaping, { def: defId(), op: props.op })}
            >
              Remove {shapingName(o().type).toLowerCase()}
            </button>
          </div>
        </div>
      )}
    </Show>
  );
}
