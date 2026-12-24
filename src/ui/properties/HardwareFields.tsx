/** A hardware part's item and size, and a slide's clearance [HW-01, HW-04]. */

import { For, Show, useContext } from "solid-js";
import { slideGaps } from "../../app/hardwareProblems.ts";
import { SessionContext } from "../../app/session.ts";
import { setHardwareSize } from "../../commands/partCommands.ts";
import { hardwareItem } from "../../hardware/catalog.ts";
import { formatForSettings } from "../../model/format.ts";
import type { DefId, HardwareShape, InstId } from "../../model/types.ts";
import { Row, Section, useEdit } from "./fields.tsx";

export function HardwareFields(props: { inst: InstId; def: DefId; shape: HardwareShape }) {
  const session = useContext(SessionContext);
  const edit = useEdit();
  const item = () => hardwareItem(props.shape.item);
  const units = () => session?.store.model().settings.units ?? "in";
  const fmt = (v: number) =>
    session ? formatForSettings(v, session.store.model().settings) : String(v);
  const gap = () =>
    session ? slideGaps(session.store.model()).find((g) => g.inst === props.inst) : undefined;
  return (
    <Section title="Hardware">
      <Row label="Item">
        <span class="prop-readonly">{item()?.name ?? props.shape.item}</span>
      </Row>
      <Row label="Size">
        <select
          class="prop-select"
          aria-label="Hardware size"
          onChange={(e) =>
            edit.run(setHardwareSize, { def: props.def, size: e.currentTarget.value })
          }
        >
          <For each={item()?.sizes ?? []}>
            {(s) => (
              <option value={s.id} selected={s.id === props.shape.size}>
                {s.label[units()]}
              </option>
            )}
          </For>
        </select>
      </Row>
      <Row label="L × W × T">
        <span class="prop-readonly">
          {fmt(props.shape.length)} × {fmt(props.shape.width)} × {fmt(props.shape.thickness)}
        </span>
      </Row>
      <Show when={gap()}>
        {(g) => (
          <Row label="Side clearance" hint="Between the drawer's side and the case's [HW-04]">
            <span class="prop-readonly">
              {g().gap === undefined
                ? `needs ${fmt(g().required)}; put it between the drawer and the case`
                : `${fmt(g().gap ?? 0)} (needs ${fmt(g().required)})`}
            </span>
          </Row>
        )}
      </Show>
    </Section>
  );
}
