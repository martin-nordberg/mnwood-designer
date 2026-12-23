/** Joint properties [PROP-03, JOIN-02, JOIN-07]: type, the two parts, parameters, reset. */

import { For, Show, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import { resetJointParams, setJointParam } from "../../commands/partCommands.ts";
import { formatForSettings } from "../../model/format.ts";
import type { JointId, ParamValue } from "../../model/types.ts";
import { MeasureInput } from "../measure/MeasureInput.tsx";
import { Check, Row, Section, useEdit } from "./fields.tsx";
import { faceLabel, JOINT_NAMES, paramLabel } from "./labels.ts";

/** One parameter: auto, or a pinned value. Numbers are lengths at joinery precision. */
export function ParamField(props: {
  name: string;
  value: ParamValue;
  onChange: (v: ParamValue) => void;
  resolved?: number;
}) {
  const { store } = useContext(SessionContext);
  const s = () => store.model().settings;
  const isAuto = () => "auto" in props.value;
  const pinned = () => ("value" in props.value ? props.value.value : undefined);
  return (
    <Row label={paramLabel(props.name)}>
      <div class="param">
        <Check
          label="Auto"
          checked={isAuto()}
          onChange={(auto) =>
            props.onChange(
              auto
                ? { auto: true }
                : {
                    value:
                      props.resolved ??
                      (typeof pinned() === "number" ? (pinned() as number) : 0.25),
                  },
            )
          }
        />
        <Show
          when={!isAuto() && typeof pinned() === "number"}
          fallback={
            <span class="prop-readonly">
              {isAuto()
                ? props.resolved !== undefined
                  ? formatForSettings(props.resolved, s(), { joinery: true })
                  : "auto"
                : String(pinned())}
            </span>
          }
        >
          <MeasureInput
            label={paramLabel(props.name)}
            field="thickness"
            joinery
            slider={false}
            value={pinned() as number}
            settings={s()}
            onCommit={(v) => props.onChange({ value: v })}
          />
        </Show>
      </div>
    </Row>
  );
}

export function JointParams(props: { joint: JointId }) {
  const { store } = useContext(SessionContext);
  const edit = useEdit();
  const joint = () => store.model().joints[props.joint];
  const family = () => {
    const j = joint();
    return j ? store.model().jointFamilies[j.familyId] : undefined;
  };
  return (
    <Show when={family()}>
      {(f) => (
        <>
          <For each={Object.keys(f().params).sort()}>
            {(key) => (
              <ParamField
                name={key}
                value={f().params[key] ?? { auto: true }}
                onChange={(value) => edit.run(setJointParam, { family: f().id, key, value })}
              />
            )}
          </For>
          <div class="prop-actions">
            <button type="button" onClick={() => edit.run(resetJointParams, { family: f().id })}>
              Reset to defaults
            </button>
          </div>
        </>
      )}
    </Show>
  );
}

export function JointProperties(props: { joint: JointId }) {
  const { store, selection } = useContext(SessionContext);
  const m = () => store.model();
  const joint = () => m().joints[props.joint];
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
