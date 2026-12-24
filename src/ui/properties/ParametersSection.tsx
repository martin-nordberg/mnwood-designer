/** The model's named parameters [PARAM-05]: name, expression and value; used in any numeric field. */

import { For, Show, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import {
  addParameter,
  removeParameter,
  updateParameter,
} from "../../commands/parameterCommands.ts";
import { formatForSettings } from "../../model/format.ts";
import { resolveParameters } from "../../model/parameters.ts";
import { Accordion, TextField, useEdit } from "./fields.tsx";

export function ParametersSection() {
  const { store } = useContext(SessionContext);
  const edit = useEdit();
  const m = () => store.model();
  const params = () => m().parameters ?? [];
  const resolved = () => resolveParameters(params(), m());
  const add = () => {
    const names = new Set(params().map((p) => p.name));
    let n = params().length + 1;
    while (names.has(`param${n}`)) n++;
    edit.run(addParameter, { name: `param${n}`, expr: m().settings.units === "in" ? "1" : "25" });
  };
  return (
    <Accordion title="Parameters" count={params().length} open={params().length > 0}>
      <p class="prop-sub">
        Use a parameter in any number field, such as <code>case_width - 2*stock</code>. Sizes and
        positions typed that way follow when a parameter changes.
      </p>
      <div class="param-list">
        <For each={params()}>
          {(p) => (
            <div class="param-row" data-param={p.name}>
              <TextField
                label={`Parameter name ${p.name}`}
                value={p.name}
                onCommit={(name) => edit.run(updateParameter, { name: p.name, next: { name } })}
              />
              <Show
                when={resolved().errors[p.name]}
                fallback={
                  <output class="param-value" aria-label={`Value of ${p.name}`}>
                    {formatForSettings(resolved().values[p.name] ?? 0, m().settings)}
                  </output>
                }
              >
                {(e) => (
                  <output class="param-value invalid" title={e()}>
                    ⚠
                  </output>
                )}
              </Show>
              <button
                type="button"
                class="small"
                title={`Delete ${p.name}`}
                aria-label={`Delete parameter ${p.name}`}
                onClick={() => edit.run(removeParameter, { name: p.name })}
              >
                ×
              </button>
              <span class="param-eq" aria-hidden="true">
                =
              </span>
              <div class="param-expr">
                <TextField
                  label={`Expression of ${p.name}`}
                  value={p.expr}
                  onCommit={(expr) => edit.run(updateParameter, { name: p.name, next: { expr } })}
                />
              </div>
            </div>
          )}
        </For>
      </div>
      <div class="prop-actions">
        <button type="button" onClick={add}>
          Add parameter
        </button>
      </div>
    </Accordion>
  );
}
