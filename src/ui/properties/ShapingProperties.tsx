/** Shaping op properties [PROP-05, SHAPE-*]: type, edges or faces, parameters. */

import { For, Show, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import { removeShaping, updateShaping } from "../../commands/partCommands.ts";
import { type ToolCategory, toolSizes } from "../../data/index.ts";
import { AXIS_NAMES, faceAxes } from "../../geometry/holes.ts";
import { edgeFrame, edgeOpSize } from "../../geometry/shaping.ts";
import { formatForSettings } from "../../model/format.ts";
import { bodySize } from "../../model/transforms.ts";
import type { EdgeName, InstId, ShapingOpId } from "../../model/types.ts";
import { MeasureInput } from "../measure/MeasureInput.tsx";
import { Check, Row, useEdit } from "./fields.tsx";
import { ParamField } from "./JointProperties.tsx";

const SHAPING_NAMES = {
  roundover: "Roundover",
  chamfer: "Chamfer",
  cove: "Cove",
  ogee: "Ogee",
  bead: "Bead",
  bevel: "Bevel",
  taper: "Taper",
  arc: "Arc",
  raisedPanel: "Raised panel",
  outline: "Outline",
  hole: "Hole",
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
    return o && "edges" in o ? o : undefined;
  };
  const panelOp = () => {
    const o = op();
    return o?.type === "raisedPanel" ? o : undefined;
  };
  /** A bevel's angle off square, from its first edge. */
  const bevelAngle = (size: number, edge: EdgeName) => {
    const def = m().definitions[defId()];
    if (!def) return "";
    const across = bodySize(def)[edgeFrame(edge).j] ?? 1;
    return `${((Math.atan(size / across) * 180) / Math.PI).toFixed(1)}°`;
  };
  const arcOp = () => {
    const o = op();
    return o?.type === "arc" ? o : undefined;
  };
  const holeOp = () => {
    const o = op();
    return o?.type === "hole" ? o : undefined;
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
                  spec={{
                    key: "size",
                    label: edge().type === "bevel" ? "In from the face" : "Size",
                    kind: "length",
                  }}
                  value={edge().params.size}
                  onChange={(size) => update({ params: { size } })}
                />
                <Show when={edge().type === "bevel" && edge().edges[0]}>
                  {(first) => {
                    const s0 = () => {
                      const p = edge().params.size;
                      const def = m().definitions[defId()];
                      if ("value" in p && typeof p.value === "number") return p.value;
                      return def
                        ? edgeOpSize(edge(), bodySize(def), s().units === "in" ? 0.002 : 0.05)
                        : 0;
                    };
                    return (
                      <Row label="Angle">
                        <span class="prop-readonly">{bevelAngle(s0(), first())}</span>
                      </Row>
                    );
                  }}
                </Show>
                <Show when={edge().type !== "bevel"}>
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
                      <For each={toolSizes(edge().type as ToolCategory, s().units)}>
                        {(v) => (
                          <option value={String(v)}>
                            {formatForSettings(v, s(), { joinery: true })}
                          </option>
                        )}
                      </For>
                    </select>
                  </Row>
                </Show>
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
          <Show when={panelOp()}>
            {(panel) => (
              <>
                <Row label="Raised side">
                  <span class="prop-readonly">{panel().face}</span>
                </Row>
                <Row label="Profile">
                  <select
                    class="prop-select"
                    aria-label="Raised panel profile"
                    onChange={(e) => update({ style: e.currentTarget.value as "bevel" | "cove" })}
                  >
                    <option value="bevel" selected={panel().style === "bevel"}>
                      Bevel
                    </option>
                    <option value="cove" selected={panel().style === "cove"}>
                      Cove
                    </option>
                  </select>
                </Row>
                <For
                  each={
                    [
                      ["bevel", "Fall width"],
                      ["edge", "Edge thickness"],
                      ["shoulder", "Shoulder"],
                    ] as const
                  }
                >
                  {([key, label]) => (
                    <ParamField
                      spec={{ key, label, kind: "length" }}
                      value={panel().params[key]}
                      onChange={(v) => update({ params: { ...panel().params, [key]: v } })}
                    />
                  )}
                </For>
              </>
            )}
          </Show>
          <Show when={holeOp()}>
            {(hole) => {
              const axes = () => faceAxes(hole().face);
              const axisName = (k: "u" | "v") => AXIS_NAMES[axes()[k]];
              /** The face's longer direction: where a new row of holes runs. */
              const longer = (): "u" | "v" => {
                const def = m().definitions[defId()];
                const size = def ? bodySize(def) : [1, 1, 1];
                return (size[axes().u] ?? 0) >= (size[axes().v] ?? 0) ? "u" : "v";
              };
              const len = (label: string, value: number, commit: (v: number) => void, min = 0) => (
                <Row label={label}>
                  <MeasureInput
                    label={`Hole ${label.toLowerCase()}`}
                    field="thickness"
                    slider={false}
                    min={min}
                    value={value}
                    settings={s()}
                    onCommit={commit}
                  />
                </Row>
              );
              return (
                <>
                  <Row label="Face">
                    <span class="prop-readonly">{hole().face}</span>
                  </Row>
                  <Row label="Shape">
                    <select
                      class="prop-select"
                      aria-label="Hole shape"
                      onChange={(e) => {
                        const shape = e.currentTarget.value as "round" | "rect";
                        const d = hole().size[0];
                        update({ shape, size: [d, d] });
                      }}
                    >
                      <option value="round" selected={hole().shape === "round"}>
                        Round
                      </option>
                      <option value="rect" selected={hole().shape === "rect"}>
                        Rectangular
                      </option>
                    </select>
                  </Row>
                  {len(`From ${axisName("u").toLowerCase()} edge`, hole().at[0], (u) =>
                    update({ at: [u, hole().at[1]] }),
                  )}
                  {len(`From ${axisName("v").toLowerCase()} edge`, hole().at[1], (v) =>
                    update({ at: [hole().at[0], v] }),
                  )}
                  <Show
                    when={hole().shape === "rect"}
                    fallback={len("Diameter", hole().size[0], (d) => update({ size: [d, d] }))}
                  >
                    {len(`Along ${axisName("u").toLowerCase()}`, hole().size[0], (w) =>
                      update({ size: [w, hole().size[1]] }),
                    )}
                    {len(`Along ${axisName("v").toLowerCase()}`, hole().size[1], (h) =>
                      update({ size: [hole().size[0], h] }),
                    )}
                  </Show>
                  <Row label="Through">
                    <Check
                      label="Through"
                      checked={hole().depth === null}
                      onChange={(through) => {
                        const def = m().definitions[defId()];
                        const t = def ? (bodySize(def)[axes().n] ?? 1) : 1;
                        update({ depth: through ? null : Math.round(t * 50) / 100 });
                      }}
                    />
                  </Row>
                  <Show when={hole().depth !== null}>
                    {len("Depth", hole().depth ?? 0, (depth) => update({ depth }))}
                  </Show>
                  <Row label="Holes in a row">
                    <input
                      class="prop-number"
                      type="number"
                      min="1"
                      max="200"
                      step="1"
                      aria-label="Holes in a row"
                      value={hole().repeat?.count ?? 1}
                      onChange={(e) => {
                        const count = Math.round(Number(e.currentTarget.value));
                        if (!(count >= 1)) return;
                        const r = hole().repeat;
                        update({
                          repeat:
                            count === 1
                              ? undefined
                              : {
                                  count,
                                  spacing: r?.spacing || (s().units === "in" ? 1.25 : 32),
                                  along: r?.along ?? longer(),
                                },
                        });
                      }}
                    />
                  </Row>
                  <Show when={hole().repeat}>
                    {(r) => (
                      <>
                        {len("Spacing", r().spacing, (spacing) =>
                          update({ repeat: { ...r(), spacing } }),
                        )}
                        <Row label="Row along">
                          <select
                            class="prop-select"
                            aria-label="Row along"
                            onChange={(e) =>
                              update({
                                repeat: { ...r(), along: e.currentTarget.value as "u" | "v" },
                              })
                            }
                          >
                            <option value="u" selected={r().along === "u"}>
                              {axisName("u")}
                            </option>
                            <option value="v" selected={r().along === "v"}>
                              {axisName("v")}
                            </option>
                          </select>
                        </Row>
                      </>
                    )}
                  </Show>
                </>
              );
            }}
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
