/** Shared properties of several selected parts [PROP-07]: edits apply to all, as one undo step. */

import { Show, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import { setSize, updateDefinitions, updateInstances } from "../../commands/partCommands.ts";
import { bodySize } from "../../model/transforms.ts";
import type { Axis, Grain, InstId } from "../../model/types.ts";
import { MeasureInput } from "../measure/MeasureInput.tsx";
import { FinishField } from "./FinishField.tsx";
import { Check, Choice, MaterialChoice, Row, Section } from "./fields.tsx";
import { materialKey, parseMaterialKey } from "./materials.ts";

/** The common value, or undefined when the values differ. */
function shared<T>(values: T[], key: (v: T) => string = String): T | undefined {
  const first = values[0];
  if (first === undefined) return undefined;
  return values.every((v) => key(v) === key(first)) ? first : undefined;
}

export function MultiProperties(props: { insts: InstId[] }) {
  const { store, ui } = useContext(SessionContext);
  const m = () => store.model();
  const s = () => m().settings;
  const insts = () => props.insts.flatMap((id) => m().instances[id] ?? []);
  const defs = () =>
    [...new Set(insts().map((i) => i.defId))].flatMap((id) => m().definitions[id] ?? []);
  const report = (r: { ok: boolean; error?: string }) => {
    if (!r.ok && r.error) ui.notify(r.error, "error");
  };
  const sizeOf = (axis: Axis) =>
    shared(defs().map((d) => bodySize(d)[axis === "L" ? 0 : axis === "W" ? 1 : 2]));
  const resize = (axis: Axis, value: number) => {
    // One undo step; each definition once (linked copies share theirs).
    const seen = new Set<string>();
    report(
      store.group(`Resize ${props.insts.length} parts`, (dispatch) => {
        for (const i of insts()) {
          if (seen.has(i.defId)) continue;
          seen.add(i.defId);
          if (!dispatch(setSize, { inst: i.id, axis, value }).ok) return false;
        }
        return true;
      }),
    );
  };
  const flag = (k: "visible" | "locked" | "inCutList") => shared(insts().map((i) => i[k]));

  return (
    <div class="props" data-context="multi">
      <Section title={`${props.insts.length} parts selected`}>
        <For3 axis="L" label="Length" field="length" />
        <For3 axis="W" label="Width" field="length" />
        <For3 axis="T" label="Thickness" field="thickness" />
      </Section>
      <Section title="Material">
        <Row label="Material">
          <MaterialChoice
            value={shared(defs().map((d) => materialKey(d.material))) ?? ""}
            onChange={(k) => {
              const ref = parseMaterialKey(k);
              if (ref)
                report(
                  store.dispatch(updateDefinitions, {
                    defs: defs().map((d) => d.id),
                    changes: { material: ref },
                  }),
                );
            }}
          />
        </Row>
        <Row label="Grain">
          <Choice<Grain>
            label="Grain direction"
            value={shared(defs().map((d) => d.grain)) ?? ""}
            options={[
              { value: "L", label: "Along the length" },
              { value: "W", label: "Across (along the width)" },
              { value: "none", label: "None" },
            ]}
            onChange={(grain) =>
              report(
                store.dispatch(updateDefinitions, {
                  defs: defs().map((d) => d.id),
                  changes: { grain },
                }),
              )
            }
          />
        </Row>
        <FinishField defs={defs().map((d) => d.id)} />
      </Section>
      <Section title="Options">
        <Check
          label="In cut list"
          checked={flag("inCutList") ?? false}
          mixed={flag("inCutList") === undefined}
          onChange={(inCutList) =>
            report(store.dispatch(updateInstances, { insts: props.insts, changes: { inCutList } }))
          }
        />
        <Check
          label="Visible"
          checked={flag("visible") ?? false}
          mixed={flag("visible") === undefined}
          onChange={(visible) =>
            report(store.dispatch(updateInstances, { insts: props.insts, changes: { visible } }))
          }
        />
        <Check
          label="Locked"
          checked={flag("locked") ?? false}
          mixed={flag("locked") === undefined}
          onChange={(locked) =>
            report(store.dispatch(updateInstances, { insts: props.insts, changes: { locked } }))
          }
        />
      </Section>
    </div>
  );

  function For3(p: { axis: Axis; label: string; field: "length" | "thickness" }) {
    return (
      <Row label={p.label}>
        <Show
          when={sizeOf(p.axis) !== undefined}
          fallback={
            <MeasureInput
              label={p.label}
              field={p.field}
              value={Number.NaN}
              settings={s()}
              slider={false}
              onCommit={(v) => resize(p.axis, v)}
            />
          }
        >
          <MeasureInput
            label={p.label}
            field={p.field}
            value={sizeOf(p.axis) ?? 0}
            settings={s()}
            slider={false}
            onCommit={(v) => resize(p.axis, v)}
          />
        </Show>
      </Row>
    );
  }
}
