/** The properties pane: switches on what is selected [PROP-01..08]. */

import { Match, Switch, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import { AssemblyProperties } from "./AssemblyProperties.tsx";
import { Section } from "./fields.tsx";
import { JointProperties } from "./JointProperties.tsx";
import { ModelProperties } from "./ModelProperties.tsx";
import { MultiProperties } from "./MultiProperties.tsx";
import { PartProperties } from "./PartProperties.tsx";
import { ShapingFields } from "./ShapingProperties.tsx";

export function PropertiesPane() {
  const { selection, store } = useContext(SessionContext);
  const items = () => selection.items();
  const one = () => (items().length === 1 ? items()[0] : undefined);
  const instances = () => selection.instances();
  return (
    <Switch fallback={<ModelProperties />}>
      <Match when={one()?.kind === "asm" ? one() : undefined}>
        {(s) => <AssemblyProperties asm={(s() as { id: string }).id} />}
      </Match>
      <Match when={instances().length > 1 ? instances() : undefined}>
        {(ids) => <MultiProperties insts={ids()} />}
      </Match>
      <Match when={one()?.kind === "joint" ? one() : undefined}>
        {(s) => <JointProperties joint={(s() as { id: string }).id} />}
      </Match>
      <Match when={one()?.kind === "shaping" ? one() : undefined}>
        {(s) => {
          const item = () => s() as { inst: string; op: string };
          return (
            <div class="props" data-context="shaping">
              <Section title={store.model().instances[item().inst]?.name ?? ""}>
                <ShapingFields inst={item().inst} op={item().op} />
              </Section>
            </div>
          );
        }}
      </Match>
      <Match when={instances().length === 1 ? instances()[0] : undefined}>
        {(id) => <PartProperties inst={id()} />}
      </Match>
      <Match when={one() && (one()?.kind === "face" || one()?.kind === "edge") ? one() : undefined}>
        {(s) => {
          const item = () => s() as { inst: string; face?: string; edge?: string };
          return (
            <div class="props" data-context="subselection">
              <Section title={item().face ? `Face ${item().face}` : `Edge ${item().edge}`}>
                <p class="prop-empty">of {store.model().instances[item().inst]?.name}</p>
              </Section>
              <PartProperties inst={item().inst} />
            </div>
          );
        }}
      </Match>
    </Switch>
  );
}
