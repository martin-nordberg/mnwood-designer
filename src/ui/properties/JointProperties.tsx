/** Joint properties [PROP-03, JOIN-02, JOIN-07]: type, the two parts, parameters, reset. */

import { For, Match, Show, Switch, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import { applyJointPreset, resetJointParams, setJointParam } from "../../commands/partCommands.ts";
import { derivedItems, derivedLabel } from "../../joints/contributions.ts";
import { JOINT_PARAMS, type ParamSpec } from "../../joints/params.ts";
import { jointState } from "../../joints/state.ts";
import { formatForSettings } from "../../model/format.ts";
import { presetFromFamily, presetParams, uniqueLibraryName } from "../../model/library.ts";
import type { JointId, ParamValue } from "../../model/types.ts";
import { MeasureInput } from "../measure/MeasureInput.tsx";
import { Check, Choice, Row, Section, useEdit } from "./fields.tsx";
import { faceLabel, JOINT_NAMES } from "./labels.ts";

/** One parameter: auto, or a pinned value. Lengths are at joinery precision. */
export function ParamField(props: {
  spec: ParamSpec;
  value: ParamValue;
  onChange: (v: ParamValue) => void;
  resolved?: number | boolean;
  unmatched?: boolean;
}) {
  const { store } = useContext(SessionContext);
  const s = () => store.model().settings;
  const isAuto = () => "auto" in props.value;
  const current = () => ("value" in props.value ? props.value.value : props.resolved);
  const shown = () => {
    const v = current();
    if (typeof v === "boolean") return v ? "Yes" : "No";
    if (typeof v !== "number") return "auto";
    return props.spec.kind === "count" ? String(v) : formatForSettings(v, s(), { joinery: true });
  };
  return (
    <Row label={props.spec.label}>
      <div class="param" data-param={props.spec.key}>
        <Check
          label="Auto"
          checked={isAuto()}
          onChange={(auto) =>
            props.onChange(
              auto
                ? { auto: true }
                : { value: props.resolved ?? (props.spec.kind === "bool" ? false : 0) },
            )
          }
        />
        <Show when={!isAuto()} fallback={<span class="prop-readonly">{shown()}</span>}>
          <Switch>
            <Match when={props.spec.kind === "bool"}>
              <Check
                label={props.spec.label}
                checked={current() === true}
                onChange={(v) => props.onChange({ value: v })}
              />
            </Match>
            <Match when={props.spec.kind === "count"}>
              <input
                type="number"
                class="param-count"
                min="1"
                step="1"
                aria-label={props.spec.label}
                value={String(current() ?? 1)}
                onChange={(e) => {
                  const n = Math.round(Number(e.currentTarget.value));
                  if (n >= 1) props.onChange({ value: n });
                }}
              />
            </Match>
            <Match when={props.spec.kind === "length"}>
              <MeasureInput
                label={props.spec.label}
                field="thickness"
                joinery
                slider={false}
                value={typeof current() === "number" ? (current() as number) : 0}
                settings={s()}
                onCommit={(v) => props.onChange({ value: v })}
              />
            </Match>
          </Switch>
        </Show>
        <Show when={props.unmatched}>
          <span class="param-warning" title="Not a size in the tool inventory [JOIN-08]">
            No matching tool
          </span>
        </Show>
      </div>
    </Row>
  );
}

const NONE = "none";

export function JointParams(props: { joint: JointId }) {
  const { store, library, dialogs, ui } = useContext(SessionContext);
  const edit = useEdit();
  const presets = () => {
    const j = joint();
    return j ? library.data().presets.filter((p) => p.type === j.type) : [];
  };
  const applyPreset = (familyId: string, presetId: string) => {
    const p = library.current().presets.find((x) => x.id === presetId);
    if (!p) return edit.run(resetJointParams, { family: familyId });
    edit.run(applyJointPreset, {
      family: familyId,
      presetId: p.id,
      name: p.name,
      params: presetParams(p, store.model().settings.units),
    });
  };
  const saveAsPreset = async () => {
    const f = family();
    if (!f) return;
    const { askText } = await import("../dialogs/prompt.tsx");
    const name = await askText(dialogs, {
      title: "Save joint preset",
      label: "Name",
      value: `My ${JOINT_NAMES[f.type].toLowerCase()}`,
      ok: "Save",
      message: "The values you've set are saved; the rest stay automatic.",
    });
    if (!name) return;
    const id = `jp${Date.now().toString(36)}`;
    library.update((d) => {
      const preset = presetFromFamily(
        f,
        uniqueLibraryName(
          name,
          d.presets.map((p) => p.name),
        ),
        store.model().settings.units,
        id,
      );
      d.presets.push(preset);
    });
    applyPreset(f.id, id);
    ui.notify(`Saved preset ${library.current().presets.find((p) => p.id === id)?.name ?? name}`);
  };
  const joint = () => store.model().joints[props.joint];
  const family = () => {
    const j = joint();
    return j ? store.model().jointFamilies[j.familyId] : undefined;
  };
  const state = () => {
    const j = joint();
    return j ? jointState(store.model(), j) : undefined;
  };
  const resolved = () => {
    const st = state();
    return st?.ok ? st.resolved : undefined;
  };
  const specs = () => {
    const j = joint();
    if (!j) return [];
    const r = resolved();
    return JOINT_PARAMS[j.type].filter(
      (p) => (!p.when || r?.values[p.when] === true) && (!p.unless || r?.values[p.unless] !== true),
    );
  };
  return (
    <Show when={family()}>
      {(f) => (
        <>
          <Show when={state() && !state()?.ok}>
            <p class="prop-problem" role="alert">
              {(state() as { reason?: string } | undefined)?.reason}
            </p>
          </Show>
          <Show when={specs().length} fallback={<p class="prop-sub">No parameters.</p>}>
            <For each={specs()}>
              {(spec) => (
                <ParamField
                  spec={spec}
                  value={f().params[spec.key] ?? { auto: true }}
                  resolved={resolved()?.values[spec.key]}
                  unmatched={resolved()?.unmatched.includes(spec.key)}
                  onChange={(value) =>
                    edit.run(setJointParam, { family: f().id, key: spec.key, value })
                  }
                />
              )}
            </For>
            <Row label="Preset" hint="Saved settings for this kind of joint [JOIN-11]">
              <Choice
                label="Joint preset"
                value={presets().some((p) => p.id === f().presetId) ? (f().presetId ?? NONE) : NONE}
                options={[
                  { value: NONE, label: presets().length ? "None" : "None saved" },
                  ...presets().map((p) => ({ value: p.id, label: p.name })),
                ]}
                onChange={(id) => applyPreset(f().id, id)}
              />
            </Row>
            <div class="prop-actions">
              <button type="button" onClick={() => void saveAsPreset()}>
                Save as preset…
              </button>
              <button type="button" onClick={() => edit.run(resetJointParams, { family: f().id })}>
                Reset to defaults
              </button>
            </div>
          </Show>
        </>
      )}
    </Show>
  );
}

export function JointProperties(props: { joint: JointId }) {
  const { store, selection } = useContext(SessionContext);
  const m = () => store.model();
  const joint = () => m().joints[props.joint];
  const derived = () => derivedItems(m(), [props.joint]);
  const shared = () => {
    const j = joint();
    return j ? Object.values(m().joints).filter((o) => o.familyId === j.familyId).length : 0;
  };
  return (
    <Show when={joint()}>
      {(j) => (
        <div class="props" data-context="joint">
          <Section title={JOINT_NAMES[j().type]}>
            <Row label="Host">
              <button
                type="button"
                class="link"
                onClick={() => selection.set([{ kind: "inst", id: j().host.inst }])}
              >
                {m().instances[j().host.inst]?.name}
              </button>
              <span class="prop-sub">{faceLabel(j().host.face)}</span>
            </Row>
            <Row label="Guest">
              <button
                type="button"
                class="link"
                onClick={() => selection.set([{ kind: "inst", id: j().guest.inst }])}
              >
                {m().instances[j().guest.inst]?.name}
              </button>
              <span class="prop-sub">{faceLabel(j().guest.face)}</span>
            </Row>
            <Show when={shared() > 1}>
              <Row label="Shared with">
                <span class="prop-readonly">{shared() - 1} linked joints</span>
              </Row>
            </Show>
            <Show when={derived().length}>
              <Row label="Makes">
                <span class="prop-readonly" data-derived>
                  {derived()
                    .map((d) =>
                      derivedLabel(d, (v) => formatForSettings(v, m().settings, { joinery: true })),
                    )
                    .join("; ")}
                </span>
              </Row>
            </Show>
            <Row label="Fit clearance" hint="A model setting [JOIN-07]">
              <span class="prop-readonly">
                {formatForSettings(m().settings.fitClearance, m().settings, {
                  joinery: true,
                  withUnit: true,
                })}
              </span>
            </Row>
          </Section>
          <Section title="Parameters">
            <JointParams joint={props.joint} />
          </Section>
        </div>
      )}
    </Show>
  );
}
