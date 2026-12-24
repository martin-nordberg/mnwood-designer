/** A bent lamination's path, stack thickness and plies [PART-06]. */

import { useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import { setLamination } from "../../commands/partCommands.ts";
import { formatForSettings } from "../../model/format.ts";
import type { BentLamShape, DefId, InstId } from "../../model/types.ts";
import { MeasureInput } from "../measure/MeasureInput.tsx";
import { Row, Section, useEdit } from "./fields.tsx";

export function LaminationFields(props: { inst: InstId; def: DefId; shape: BentLamShape }) {
  const session = useContext(SessionContext);
  const edit = useEdit();
  const settings = () => session.store.model().settings;
  const set = (changes: Partial<BentLamShape>) =>
    edit.run(setLamination, { def: props.def, changes });
  return (
    <Section title="Lamination">
      <Row label="Thickness" hint="The glued-up stack of plies">
        <MeasureInput
          label="Lamination thickness"
          field="thickness"
          slider={false}
          value={props.shape.stack}
          settings={settings()}
          onCommit={(stack) => set({ stack })}
        />
      </Row>
      <Row label="Plies">
        <input
          class="prop-number"
          type="number"
          min="1"
          max="100"
          step="1"
          aria-label="Plies"
          value={props.shape.plies}
          onChange={(e) => {
            const plies = Math.round(Number(e.currentTarget.value));
            if (plies >= 1) set({ plies });
          }}
        />
      </Row>
      <Row label="Each ply">
        <span class="prop-readonly">
          {formatForSettings(props.shape.stack / props.shape.plies, settings(), {
            withUnit: true,
          })}
        </span>
      </Row>
      <div class="prop-actions">
        <button
          type="button"
          onClick={async () => {
            const { editLamination } = await import("../dialogs/partCurves.tsx");
            await editLamination(session, props.inst);
          }}
        >
          Edit path…
        </button>
      </div>
    </Section>
  );
}
