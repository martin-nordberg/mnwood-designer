/** Assembly properties [PROP-06]: name, members, visibility, explode spacing; ungroup or delete. */

import { useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import {
  deleteAssembly,
  dissolveAssembly,
  updateAssembly,
} from "../../commands/assemblyCommands.ts";
import { updateInstances } from "../../commands/partCommands.ts";
import { assembliesUnder, instancesUnder } from "../../model/assemblies.ts";
import type { AsmId } from "../../model/types.ts";
import { Check, Row, Section, TextField, useEdit } from "./fields.tsx";

export function AssemblyProperties(props: { asm: AsmId }) {
  const { store, selection } = useContext(SessionContext);
  const edit = useEdit();
  const m = () => store.model();
  const a = () => m().assemblies[props.asm];
  const insts = () => instancesUnder(m(), { kind: "asm", id: props.asm });
  const subs = () => assembliesUnder(m(), props.asm).length;
  const allVisible = () => insts().every((id) => m().instances[id]?.visible);
  const factor = () => a()?.explode?.factor ?? 1;
  const setFactor = (v: number, preview = false) => {
    const changes = { explode: v === 1 ? undefined : { factor: v } };
    if (preview) edit.preview(updateAssembly, { asm: props.asm, changes });
    else edit.run(updateAssembly, { asm: props.asm, changes });
  };
  return (
    <div class="props" data-context="assembly">
      <Section title="Assembly">
        <Row label="Name">
          <TextField
            label="Assembly name"
            value={a()?.name ?? ""}
            onCommit={(name) => edit.run(updateAssembly, { asm: props.asm, changes: { name } })}
          />
        </Row>
        <Row label="Members">
          <span class="prop-readonly">
            {insts().length} {insts().length === 1 ? "part" : "parts"}
            {subs() ? `, ${subs()} ${subs() === 1 ? "assembly" : "assemblies"}` : ""}
          </span>
        </Row>
        <Row label="Visible">
          <Check
            label="Assembly visible"
            checked={allVisible()}
            onChange={(visible) =>
              edit.run(updateInstances, { insts: insts(), changes: { visible } })
            }
          />
        </Row>
        <Row
          label="Explode"
          hint="How far this assembly's own parts spread in the exploded view: 0 keeps it together"
        >
          <input
            type="range"
            class="prop-range"
            aria-label="Explode spacing"
            min="0"
            max="2"
            step="0.1"
            value={String(factor())}
            onInput={(e) => setFactor(Number(e.currentTarget.value), true)}
            onChange={(e) => setFactor(Number(e.currentTarget.value))}
          />
          <span class="prop-sub">×{factor().toFixed(1)}</span>
        </Row>
        <div class="prop-actions">
          <button
            type="button"
            onClick={() => {
              const children = a()?.children ?? [];
              edit.run(dissolveAssembly, { asm: props.asm });
              selection.set(children.map((c) => ({ kind: c.kind, id: c.id })));
            }}
          >
            Ungroup
          </button>
          <button type="button" onClick={() => edit.run(deleteAssembly, { asm: props.asm })}>
            Delete
          </button>
        </div>
      </Section>
    </div>
  );
}
