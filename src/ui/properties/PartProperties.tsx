/**
 * Part properties [PROP-01, PROP-02, PROP-09]: name, type, L/W/T, position from the UCS origin,
 * rotation, material, grain, opacity, linked-copy info, rough stock, flags, notes, and the part's
 * joints and shaping ops in accordion sections.
 */

import { createSignal, For, onCleanup, Show, useContext } from "solid-js";
import { Euler, Quaternion } from "three";
import { SessionContext } from "../../app/session.ts";
import { stockSizes } from "../../app/ui.ts";
import { positionLimits, sizeLimit } from "../../collision/limits.ts";
import { makeUnique } from "../../commands/linkCommands.ts";
import {
  moveTo,
  setRotation,
  setSize,
  updateDefinitions,
  updateInstances,
} from "../../commands/partCommands.ts";
import { stretchFace } from "../../commands/propagate.ts";
import { EASE_SIZES, nominalThickness, species } from "../../data/index.ts";
import { extensions } from "../../joints/contributions.ts";
import { formatForSettings } from "../../model/format.ts";
import { moves, seasonalMovement } from "../../model/movement.ts";
import { bodySize, resolvedPlacement } from "../../model/transforms.ts";
import type { Axis, CreatableKind, Grain, InstId, Model, Vec3 } from "../../model/types.ts";
import { nominalLabel } from "../../outputs/roughlist.ts";
import { MeasureInput } from "../measure/MeasureInput.tsx";
import { createPartLabels } from "../partLabels.ts";
import { partWeightText } from "../weight.ts";
import { FinishField } from "./FinishField.tsx";
import {
  Accordion,
  Check,
  Choice,
  MaterialChoice,
  Row,
  Section,
  TextField,
  useEdit,
} from "./fields.tsx";
import { HardwareFields } from "./HardwareFields.tsx";
import { JointParams } from "./JointProperties.tsx";
import { LaminationFields } from "./LaminationFields.tsx";
import { faceLabel, JOINT_NAMES, KIND_NAMES } from "./labels.ts";
import { materialKey, parseMaterialKey } from "./materials.ts";
import { ShapingFields } from "./ShapingProperties.tsx";
import { TurningFields } from "./TurningFields.tsx";

/** How long the model must be still before the collision limits are worked out again. */
const LIMITS_SETTLE_MS = 250;

const DEG = 180 / Math.PI;

/** Common names offered while renaming [PART-10]. */
export const SUGGESTED_NAMES = [
  "Leg",
  "Apron",
  "Rail",
  "Stile",
  "Panel",
  "Top",
  "Side",
  "Shelf",
  "Back",
  "Bottom",
  "Divider",
  "Stretcher",
  "Drawer front",
  "Drawer side",
  "Drawer back",
  "Cleat",
  "Door",
  "Face frame",
];

const COORDS = ["x", "y", "z"] as const;

export function PartProperties(props: { inst: InstId }) {
  const session = useContext(SessionContext);
  const { store, selection } = session;
  const edit = useEdit();
  const m = () => store.model();
  const s = () => m().settings;
  const inst = () => m().instances[props.inst];
  const def = () => {
    const i = inst();
    return i ? m().definitions[i.defId] : undefined;
  };
  const size = () => {
    const d = def();
    return d ? bodySize(d) : ([0, 0, 0] as Vec3);
  };
  const placement = () => {
    const i = inst();
    return i ? resolvedPlacement(m(), i) : undefined;
  };
  const position = (k: 0 | 1 | 2) => (placement()?.position[k] ?? 0) - m().ucsOrigin[k];
  const euler = () => {
    const p = placement();
    if (!p) return [0, 0, 0];
    const e = new Euler().setFromQuaternion(new Quaternion(...p.rotation), "XYZ");
    return [e.x, e.y, e.z].map((r) => Math.round(r * DEG * 1000) / 1000);
  };
  const labels = createPartLabels(m);
  const autoLabel = () => labels().get(props.inst) ?? "";
  const linked = () => {
    const i = inst();
    if (!i?.link) return undefined;
    const members = Object.values(m().instances).filter((o) => o.link?.groupId === i.link?.groupId);
    return { index: members.findIndex((o) => o.id === i.id) + 1, count: members.length };
  };
  const joints = () =>
    Object.values(m().joints).filter(
      (j) => j.host.inst === props.inst || j.guest.inst === props.inst,
    );
  const rough = () => {
    const d = def();
    if (d?.material.kind !== "species" || d.kind === "solid") return undefined;
    return nominalThickness(size()[2], s().allowances.thickness, s().units, s().nominalThicknesses);
  };

  // Collision limits cap the sliders and arrows (typing goes past them) [MEAS-05, COLL-03];
  // none in sketch mode [COLL-07]. Each sweeps the part against every other part, so they're
  // worked out once the model has settled, not on every edit and drag frame [NFR-02].
  const [settled, setSettled] = createSignal(store.current(), { ownedWrite: true });
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  const offPatches = store.onPatches(() => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => setSettled(store.current()), LIMITS_SETTLE_MS);
  });
  onCleanup(() => {
    offPatches();
    clearTimeout(settleTimer);
  });
  // The fields read their limits on every change of value; each is worked out once per settled
  // model and part, and only when asked for.
  const limitCache = new Map<string, { model: Model; inst: InstId; value: unknown }>();
  const cached = <T,>(key: string, model: Model, work: () => T): T => {
    const hit = limitCache.get(key);
    if (hit && hit.model === model && hit.inst === props.inst) return hit.value as T;
    const value = work();
    limitCache.set(key, { model, inst: props.inst, value });
    return value;
  };
  const sizeMax = (axis: Axis) => {
    if (s().sketchMode) return undefined;
    const model = settled();
    if (!model.instances[props.inst]) return undefined;
    const max = cached(`size:${axis}`, model, () => sizeLimit(model, props.inst, axis));
    return max === undefined ? undefined : { max };
  };
  const positionLimit = (k: 0 | 1 | 2) => {
    if (s().sketchMode) return undefined;
    const model = settled();
    if (!model.instances[props.inst]) return undefined;
    const l = cached(`position:${k}`, model, () => positionLimits(model, props.inst, k));
    const o = m().ucsOrigin[k];
    return {
      min: l.min === undefined ? undefined : l.min - o,
      max: l.max === undefined ? undefined : l.max - o,
    };
  };

  // Overall length = body + tenons and tongues; editing it moves the body by the same amount
  // [§5.4, PART-13, JOIN-04, JOIN-12].
  const ext = () => {
    const e = extensions(m(), props.inst);
    return e["L-"] + e["L+"];
  };
  const lengthInput = () => (
    <>
      <Row label="Length" hint={ext() > 0 ? "Overall, with tenons and tongues" : undefined}>
        <MeasureInput
          label="Length"
          field="length"
          value={size()[0] + ext()}
          expr={ext() > 0 ? undefined : def()?.exprs?.L}
          settings={s()}
          limit={(() => {
            const l = sizeMax("L");
            return l?.max === undefined ? undefined : { max: l.max + ext() };
          })()}
          onPreview={(value) =>
            edit.preview(stretchFace, { inst: props.inst, face: "L+", value: value - ext() })
          }
          onCommit={(value, expr) =>
            edit.run(stretchFace, {
              inst: props.inst,
              face: "L+",
              value: value - ext(),
              // With tenons, an expression binds the body length ("Shoulder to shoulder").
              expr: ext() > 0 ? undefined : expr,
            })
          }
          onCancel={() => edit.cancel()}
        />
      </Row>
      <Show when={ext() > 0}>
        <Row label="Shoulder to shoulder" hint="The body, without tenons and tongues">
          <MeasureInput
            label="Shoulder to shoulder"
            field="length"
            value={size()[0]}
            expr={def()?.exprs?.L}
            settings={s()}
            limit={sizeMax("L")}
            onPreview={(value) =>
              edit.preview(stretchFace, { inst: props.inst, face: "L+", value })
            }
            onCommit={(value, expr) =>
              edit.run(stretchFace, { inst: props.inst, face: "L+", value, expr })
            }
            onCancel={() => edit.cancel()}
          />
        </Row>
      </Show>
    </>
  );

  const sizeInput = (axis: Axis, label: string, field: "length" | "thickness") => (
    <Row label={label}>
      <MeasureInput
        label={label}
        field={field}
        value={size()[axis === "L" ? 0 : axis === "W" ? 1 : 2]}
        expr={def()?.exprs?.[axis]}
        settings={s()}
        limit={sizeMax(axis)}
        quickPicks={
          field === "thickness" && def() && def()?.kind !== "hardware"
            ? stockSizes((def()?.kind ?? "board") as CreatableKind, s().units, def()?.material)
            : undefined
        }
        onPreview={(value) =>
          edit.preview(stretchFace, { inst: props.inst, face: `${axis}+`, value })
        }
        onCommit={(value, expr) =>
          edit.run(stretchFace, { inst: props.inst, face: `${axis}+`, value, expr })
        }
        onCancel={() => edit.cancel()}
      />
    </Row>
  );
  const positionInput = (k: 0 | 1 | 2) => (
    <Row label={"XYZ"[k] ?? ""}>
      <MeasureInput
        label={`Position ${"XYZ"[k]}`}
        field="position"
        slider={false}
        value={position(k)}
        expr={inst()?.exprs?.[COORDS[k]]}
        settings={s()}
        limit={positionLimit(k)}
        onCommit={(v, expr) => {
          const p = placement();
          if (!p) return;
          const next: Vec3 = [...p.position];
          next[k] = v + m().ucsOrigin[k];
          edit.run(moveTo, {
            inst: props.inst,
            position: next,
            exprs: { [COORDS[k]]: expr ?? "" },
          });
        }}
      />
    </Row>
  );
  const rotate = (k: 0 | 1 | 2, degrees: number) => {
    const e = euler();
    e[k] = degrees;
    const q = new Quaternion().setFromEuler(
      new Euler((e[0] ?? 0) / DEG, (e[1] ?? 0) / DEG, (e[2] ?? 0) / DEG, "XYZ"),
    );
    edit.run(setRotation, { inst: props.inst, rotation: [q.x, q.y, q.z, q.w] });
  };

  return (
    <Show when={inst() && def() ? { i: inst(), d: def() } : undefined}>
      {(both) => {
        const i = () => both().i as NonNullable<ReturnType<typeof inst>>;
        const d = () => both().d as NonNullable<ReturnType<typeof def>>;
        return (
          <div class="props" data-context="part">
            <Section title="Part">
              <Row label="Name">
                <TextField
                  label="Part name"
                  value={i().name}
                  suggestions={SUGGESTED_NAMES}
                  onCommit={(name) =>
                    edit.run(updateInstances, { insts: [props.inst], changes: { name } })
                  }
                />
              </Row>
              <Row
                label="Label"
                hint="The part's letter in the cut list, drawings and tree; leave empty for the automatic one [ORG-04]"
              >
                <TextField
                  label="Part label"
                  value={i().label ?? ""}
                  placeholder={autoLabel()}
                  onCommit={(label) =>
                    edit.run(updateInstances, {
                      insts: [props.inst],
                      changes: { label: label.trim() || undefined },
                    })
                  }
                />
              </Row>
              <Row label="Type">
                <span class="prop-readonly">{KIND_NAMES[d().kind]}</span>
              </Row>
              <Show when={linked()}>
                {(l) => (
                  <Row
                    label="Linked copy"
                    hint="Linked copies share size, joints and shaping [DUP-07]"
                  >
                    <span class="prop-readonly">
                      {l().index} of {l().count}
                    </span>
                    <button
                      type="button"
                      class="link"
                      onClick={() => edit.run(makeUnique, { inst: props.inst })}
                    >
                      Make unique
                    </button>
                  </Row>
                )}
              </Show>
            </Section>
            <Show
              when={(() => {
                const x = d();
                return x.kind === "hardware" ? x : undefined;
              })()}
            >
              {(hw) => <HardwareFields inst={props.inst} def={hw().id} shape={hw().shape} />}
            </Show>
            <Show when={d().kind !== "hardware"}>
              <Section title="Size">
                {lengthInput()}
                <Show
                  when={d().kind === "cylinder" || d().kind === "turned"}
                  fallback={
                    d().kind === "bentLam"
                      ? [sizeInput("W", "Plan depth", "length"), sizeInput("T", "Height", "length")]
                      : [
                          sizeInput("W", "Width", "length"),
                          sizeInput("T", "Thickness", "thickness"),
                        ]
                  }
                >
                  <Row label={d().kind === "turned" ? "Blank size" : "Diameter"}>
                    <MeasureInput
                      label={d().kind === "turned" ? "Blank size" : "Diameter"}
                      field="thickness"
                      value={size()[1]}
                      settings={s()}
                      limit={sizeMax("W")}
                      quickPicks={stockSizes("cylinder", s().units)}
                      onPreview={(value) =>
                        edit.preview(setSize, { inst: props.inst, axis: "W", value })
                      }
                      onCommit={(value) =>
                        edit.run(setSize, { inst: props.inst, axis: "W", value })
                      }
                      onCancel={() => edit.cancel()}
                    />
                  </Row>
                </Show>
                <Show when={d().material.kind === "species" && d().kind !== "solid"}>
                  <RoughStockFields inst={props.inst} auto={rough()?.label} />
                </Show>
              </Section>
            </Show>
            <Show
              when={(() => {
                const x = d();
                return x.kind === "turned" ? x : undefined;
              })()}
            >
              {(t) => <TurningFields inst={props.inst} def={t().id} shape={t().shape} />}
            </Show>
            <Show
              when={(() => {
                const x = d();
                return x.kind === "bentLam" ? x : undefined;
              })()}
            >
              {(b) => <LaminationFields inst={props.inst} def={b().id} shape={b().shape} />}
            </Show>
            <Show when={d().kind === "profile"}>
              <Section title="Outline">
                <div class="prop-actions">
                  <button
                    type="button"
                    onClick={async () => {
                      const { editOutline } = await import("../dialogs/partCurves.tsx");
                      await editOutline(session, props.inst);
                    }}
                  >
                    Edit outline…
                  </button>
                </div>
              </Section>
            </Show>
            <Section title="Position">
              {positionInput(0)}
              {positionInput(1)}
              {positionInput(2)}
              <Row label="Rotation" hint="Degrees about the X, Y and Z axes">
                <div class="rotation">
                  <For each={[0, 1, 2] as const}>
                    {(k) => (
                      <input
                        type="number"
                        class="prop-number"
                        aria-label={`Rotation ${"XYZ"[k]}`}
                        step="15"
                        value={String(euler()[k] ?? 0)}
                        onChange={(e) => {
                          const v = Number(e.currentTarget.value);
                          if (Number.isFinite(v)) rotate(k, v);
                        }}
                      />
                    )}
                  </For>
                </div>
              </Row>
            </Section>
            <Section title="Material">
              <Row label="Material">
                <MaterialChoice
                  value={materialKey(d().material)}
                  onChange={(k) => {
                    const ref = parseMaterialKey(k);
                    if (ref)
                      edit.run(updateDefinitions, { defs: [d().id], changes: { material: ref } });
                  }}
                />
              </Row>
              <Show when={d().material.kind === "species" && species(d().material.id)?.quartersawn}>
                <Row label="">
                  <Check
                    label="Quartersawn"
                    checked={
                      d().material.kind === "species" &&
                      !!(d().material as { quartersawn?: boolean }).quartersawn
                    }
                    onChange={(q) => {
                      const ref = parseMaterialKey(materialKey(d().material), q);
                      if (ref)
                        edit.run(updateDefinitions, { defs: [d().id], changes: { material: ref } });
                    }}
                  />
                </Row>
              </Show>
              <Row label="Grain">
                <Choice<Grain>
                  label="Grain direction"
                  value={d().grain}
                  options={[
                    { value: "L", label: "Along the length" },
                    { value: "W", label: "Across (along the width)" },
                    { value: "none", label: "None" },
                  ]}
                  onChange={(grain) =>
                    edit.run(updateDefinitions, { defs: [d().id], changes: { grain } })
                  }
                />
              </Row>
              <Show when={moves(d()) ? d() : undefined}>
                {(w) => {
                  // Seasonal movement across the grain, in the part's width [GRAIN-03].
                  const across = () => (w().grain === "W" ? 0 : 1);
                  const size = () => bodySize(w())[across()] ?? 0;
                  const fine = (v: number) =>
                    formatForSettings(v, store.model().settings, { joinery: true, withUnit: true });
                  return (
                    <Row
                      label="Movement"
                      hint={`Seasonal, across the grain, over ${store.model().settings.humidityRange.join("–")}% moisture content (File ▸ Model settings)`}
                    >
                      <span class="prop-readonly">
                        {`about ${fine(seasonalMovement(store.model().settings, w().material, size()) ?? 0)} across its ${across() === 1 ? "width" : "length"}`}
                      </span>
                    </Row>
                  );
                }}
              </Show>
              <Row
                label="Weight"
                hint="Estimated from its volume and its material's density [MAT-11]"
              >
                <span class="prop-readonly">{partWeightText(session, props.inst)}</span>
              </Row>
              <Show
                when={
                  d().material.kind === "species" &&
                  (d().kind === "board" ||
                    d().kind === "panel" ||
                    d().kind === "solid" ||
                    d().kind === "profile")
                }
              >
                <Row
                  label="Glued up"
                  hint="Cut from this many boards, listed in the cut list [GRAIN-05]"
                >
                  <input
                    class="prop-number"
                    type="number"
                    min="1"
                    max="50"
                    step="1"
                    aria-label="Boards glued up"
                    value={d().gluedUp?.boards ?? 1}
                    onChange={(e) => {
                      const boards = Math.round(Number(e.currentTarget.value));
                      if (!(boards >= 1)) return;
                      edit.run(updateDefinitions, {
                        defs: [d().id],
                        changes: { gluedUp: boards > 1 ? { boards } : undefined },
                      });
                    }}
                  />
                </Row>
              </Show>
              <FinishField defs={[d().id]} />
              <Row label="Opacity">
                <div class="opacity">
                  <input
                    type="range"
                    class="prop-range"
                    aria-label="Part opacity"
                    min="0.1"
                    max="1"
                    step="0.05"
                    value={String(i().opacity ?? s().opacity)}
                    onInput={(e) =>
                      edit.preview(updateInstances, {
                        insts: [props.inst],
                        changes: { opacity: Number(e.currentTarget.value) },
                      })
                    }
                    onChange={(e) =>
                      edit.run(updateInstances, {
                        insts: [props.inst],
                        changes: { opacity: Number(e.currentTarget.value) },
                      })
                    }
                  />
                  <Show when={i().opacity !== undefined}>
                    <button
                      type="button"
                      class="small"
                      title="Use the model's opacity"
                      onClick={() =>
                        edit.run(updateInstances, {
                          insts: [props.inst],
                          changes: { opacity: undefined },
                        })
                      }
                    >
                      Reset
                    </button>
                  </Show>
                </div>
              </Row>
            </Section>
            <Section title="Options">
              <Check
                label="In cut list"
                checked={i().inCutList}
                onChange={(inCutList) =>
                  edit.run(updateInstances, { insts: [props.inst], changes: { inCutList } })
                }
              />
              <Check
                label="Visible"
                checked={i().visible}
                onChange={(visible) =>
                  edit.run(updateInstances, { insts: [props.inst], changes: { visible } })
                }
              />
              <Check
                label="Locked"
                checked={i().locked}
                onChange={(locked) =>
                  edit.run(updateInstances, { insts: [props.inst], changes: { locked } })
                }
              />
            </Section>
            <Accordion title="Joints" count={joints().length}>
              <Show
                when={joints().length}
                fallback={<p class="prop-empty">No joints. Use the Joint tool where parts meet.</p>}
              >
                <For each={joints()}>
                  {(j) => {
                    const other = () => (j.host.inst === props.inst ? j.guest : j.host);
                    return (
                      <div class="joint-entry">
                        <button
                          type="button"
                          class="link"
                          onClick={() => selection.set([{ kind: "joint", id: j.id }])}
                        >
                          {JOINT_NAMES[j.type]}
                        </button>
                        <span class="prop-sub">
                          with {m().instances[other().inst]?.name} ·{" "}
                          {faceLabel(j.host.inst === props.inst ? j.host.face : j.guest.face)}
                        </span>
                        <JointParams joint={j.id} />
                      </div>
                    );
                  }}
                </For>
              </Show>
            </Accordion>
            <Accordion title="Shaping" count={d().shaping.length}>
              <Show when={d().kind === "board" || d().kind === "panel"}>
                <Row
                  label="Ease edges"
                  hint="A small chamfer on the edges no other shaping touches [SHAPE-11]"
                >
                  <Choice
                    label="Part ease edges"
                    value={d().ease === undefined ? "model" : String(d().ease)}
                    options={[
                      {
                        value: "model",
                        label: `As the model (${s().easeEdges ? formatForSettings(s().easeEdges ?? 0, s(), { joinery: true }) : "off"})`,
                      },
                      { value: "0", label: "Off" },
                      ...EASE_SIZES[s().units].map((v) => ({
                        value: String(v),
                        label: formatForSettings(v, s(), { joinery: true }),
                      })),
                    ]}
                    onChange={(v) =>
                      edit.run(updateDefinitions, {
                        defs: [d().id],
                        changes: { ease: v === "model" ? undefined : Number(v) },
                      })
                    }
                  />
                </Row>
              </Show>
              <Show
                when={d().shaping.length}
                fallback={
                  <p class="prop-empty">
                    No shaping. Use Shape edges to add a roundover, chamfer or taper.
                  </p>
                }
              >
                <For each={d().shaping}>
                  {(op) => <ShapingFields inst={props.inst} op={op.id} />}
                </For>
              </Show>
            </Accordion>
            <Section title="Notes">
              <TextField
                label="Part notes"
                multiline
                value={d().notes}
                onCommit={(notes) =>
                  edit.run(updateDefinitions, { defs: [d().id], changes: { notes } })
                }
              />
            </Section>
          </div>
        );
      }}
    </Show>
  );
}

/** The part's rough stock [PART-14]: a nominal thickness and allowances, else the model's. */
function RoughStockFields(props: { inst: InstId; auto: string | undefined }) {
  const { store } = useContext(SessionContext);
  const edit = useEdit();
  const m = () => store.model();
  const s = () => m().settings;
  const def = () => {
    const i = m().instances[props.inst];
    return i ? m().definitions[i.defId] : undefined;
  };
  const own = () => def()?.roughStock;
  const set = (ch: { nominal?: number | null; length?: number; width?: number }) => {
    const d = def();
    if (!d) return;
    const next = structuredClone(own() ?? {});
    if (ch.nominal === null) delete next.nominal;
    else if (ch.nominal !== undefined) next.nominal = ch.nominal;
    if (ch.length !== undefined || ch.width !== undefined)
      next.allowance = {
        ...next.allowance,
        ...(ch.length !== undefined ? { length: ch.length } : {}),
        ...(ch.width !== undefined ? { width: ch.width } : {}),
      };
    const empty = next.nominal === undefined && !next.allowance;
    edit.run(updateDefinitions, {
      defs: [d.id],
      changes: { roughStock: empty ? undefined : next },
    });
  };
  return (
    <>
      <Row label="Rough stock" hint="Nominal thickness for the rough lumber list [OUT-12, R-5]">
        <Choice
          label="Rough thickness"
          value={own()?.nominal ? String(own()?.nominal) : "auto"}
          options={[
            { value: "auto", label: `Auto (${props.auto ?? "thicker than nominal"})` },
            ...s().nominalThicknesses.map((n) => ({
              value: String(n),
              label: nominalLabel(n, s().units),
            })),
          ]}
          onChange={(v) => set({ nominal: v === "auto" ? null : Number(v) })}
        />
      </Row>
      <Row label="Length allowance">
        <MeasureInput
          label="Rough length allowance"
          field="thickness"
          value={own()?.allowance?.length ?? s().allowances.length}
          min={0}
          slider={false}
          settings={s()}
          onCommit={(length) => set({ length })}
        />
      </Row>
      <Row label="Width allowance">
        <MeasureInput
          label="Rough width allowance"
          field="thickness"
          value={own()?.allowance?.width ?? s().allowances.width}
          min={0}
          slider={false}
          settings={s()}
          onCommit={(width) => set({ width })}
        />
      </Row>
      <Show when={own()}>
        <Row label="">
          <button
            type="button"
            class="link"
            onClick={() => {
              const d = def();
              if (d)
                edit.run(updateDefinitions, { defs: [d.id], changes: { roughStock: undefined } });
            }}
          >
            Use the model's rough-stock settings
          </button>
        </Row>
      </Show>
    </>
  );
}
