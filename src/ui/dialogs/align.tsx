/**
 * Align and distribute [SEL-19]: pick an axis and what to do; the last part picked stays put
 * when aligning, the outer two when distributing.
 */

import { createSignal, For } from "solid-js";
import type { Session } from "../../app/session.ts";
import {
  type AlignMode,
  alignParts,
  type DistributeMode,
  distributeParts,
  type WorldAxis,
} from "../../commands/align.ts";
import type { InstId } from "../../model/types.ts";

type Op = AlignMode | `distribute-${DistributeMode}`;

const SIDES: Record<WorldAxis, [string, string, string]> = {
  0: ["Left", "Centers", "Right"],
  1: ["Front", "Centers", "Back"],
  2: ["Bottom", "Centers", "Top"],
};
const AXES: [WorldAxis, string][] = [
  [0, "X (left to right)"],
  [1, "Y (front to back)"],
  [2, "Z (up and down)"],
];

export async function runAlignDialog(session: Session, insts: InstId[]): Promise<boolean> {
  const [axis, setAxis] = createSignal<WorldAxis>(0, { ownedWrite: true });
  const [op, setOp] = createSignal<Op>("min", { ownedWrite: true });
  const last = session.store.current().instances[insts.at(-1) ?? ""]?.name ?? "the last part";
  const ops = (): [Op, string, boolean][] => {
    const [lo, mid, hi] = SIDES[axis()];
    const three = insts.length >= 3;
    return [
      ["min", `${lo} faces flush`, true],
      ["center", `${mid} lined up`, true],
      ["max", `${hi} faces flush`, true],
      ["distribute-gaps", "Even gaps between", three],
      ["distribute-centers", "Even spacing of centers", three],
    ];
  };
  const answer = await session.dialogs.ask({
    title: "Align and distribute",
    message: `${insts.length} parts. Aligning moves the others to ${last} (the last picked); distributing keeps the outer two.`,
    body: () => (
      <div class="align-dialog">
        <label class="prop-row">
          <span>Axis</span>
          <select
            class="prop-select"
            aria-label="Axis"
            onChange={(e) => setAxis(Number(e.currentTarget.value) as WorldAxis)}
          >
            <For each={AXES}>
              {([a, label]) => (
                <option value={String(a)} selected={axis() === a}>
                  {label}
                </option>
              )}
            </For>
          </select>
        </label>
        <div role="radiogroup" aria-label="Arrangement" class="align-ops">
          <For each={ops()}>
            {([value, label, ok]) => (
              <label class={{ disabled: !ok }}>
                <input
                  type="radio"
                  name="align-op"
                  value={value}
                  disabled={!ok}
                  checked={op() === value}
                  onChange={() => setOp(value)}
                />
                {label}
              </label>
            )}
          </For>
        </div>
      </div>
    ),
    buttons: [
      { label: "Apply", value: "ok", primary: true },
      { label: "Cancel", value: "cancel" },
    ],
    dismissValue: "cancel",
  });
  if (answer !== "ok") return false;
  const o = op();
  const r = o.startsWith("distribute-")
    ? session.store.dispatch(distributeParts, {
        insts,
        axis: axis(),
        mode: o.slice("distribute-".length) as DistributeMode,
      })
    : session.store.dispatch(alignParts, { insts, axis: axis(), mode: o as AlignMode });
  if (!r.ok) session.ui.notify(r.error, "error");
  return r.ok;
}
