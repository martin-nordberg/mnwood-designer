/** A turned part's profile and square sections [PART-04]. */

import { For, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import { setTurning } from "../../commands/partCommands.ts";
import type { DefId, InstId, TurnedShape } from "../../model/types.ts";
import { MeasureInput } from "../measure/MeasureInput.tsx";
import { Row, Section, useEdit } from "./fields.tsx";

export function TurningFields(props: { inst: InstId; def: DefId; shape: TurnedShape }) {
  const session = useContext(SessionContext);
  const edit = useEdit();
  const settings = () => session.store.model().settings;
  const squares = () => props.shape.squares;
  const setSquares = (next: TurnedShape["squares"]) =>
    edit.run(setTurning, { def: props.def, changes: { squares: next } });
  return (
    <Section title="Turning">
      <div class="prop-actions">
        <button
          type="button"
          onClick={async () => {
            const { editTurning } = await import("../dialogs/partCurves.tsx");
            await editTurning(session, props.inst);
          }}
        >
          Edit profile…
        </button>
      </div>
      <For each={squares()}>
        {(sq, i) => (
          <Row label={`Square ${i() + 1}`} hint="Left at full size for joinery, measured from L-">
            <div class="turning-square">
              <MeasureInput
                label={`Square ${i() + 1} from`}
                field="length"
                slider={false}
                min={0}
                value={sq.from}
                settings={settings()}
                onCommit={(from) =>
                  setSquares(squares().map((s, k) => (k === i() ? { ...s, from } : s)))
                }
              />
              <MeasureInput
                label={`Square ${i() + 1} to`}
                field="length"
                slider={false}
                value={sq.to}
                settings={settings()}
                onCommit={(to) =>
                  setSquares(squares().map((s, k) => (k === i() ? { ...s, to } : s)))
                }
              />
              <button
                type="button"
                class="turning-remove"
                aria-label={`Remove square ${i() + 1}`}
                onClick={() => setSquares(squares().filter((_, k) => k !== i()))}
              >
                ×
              </button>
            </div>
          </Row>
        )}
      </For>
      <div class="prop-actions">
        <button
          type="button"
          onClick={() => {
            // At the L- end if it's turned, else the L+ end, else the middle.
            const L = props.shape.length;
            const len = L * 0.15;
            const at = !squares().some((q) => q.from <= 1e-9)
              ? 0
              : !squares().some((q) => q.to >= L - 1e-9)
                ? L - len
                : (L - len) / 2;
            setSquares([...squares(), { from: at, to: at + len }]);
          }}
        >
          Add square section
        </button>
      </div>
    </Section>
  );
}
