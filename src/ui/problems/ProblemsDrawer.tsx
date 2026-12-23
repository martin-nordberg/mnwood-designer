/** The problems drawer [UI-04]: grouped list, click to select and frame. */

import { createMemo, For, Show, useContext } from "solid-js";
import { PROBLEM_GROUPS, type Problem, type ProblemKind } from "../../app/problems.ts";
import { SessionContext } from "../../app/session.ts";

export function ProblemsTitle() {
  const { problems } = useContext(SessionContext);
  const errors = () => problems.all().filter((p) => p.severity === "error").length;
  const warnings = () => problems.all().length - errors();
  return (
    <span class="problems-title">
      Problems
      <Show when={problems.all().length} fallback={<span class="badge ok">0</span>}>
        <Show when={errors()}>
          <span class="badge error" title={`${errors()} errors`}>
            {errors()}
          </span>
        </Show>
        <Show when={warnings()}>
          <span class="badge warning" title={`${warnings()} warnings`}>
            {warnings()}
          </span>
        </Show>
      </Show>
    </span>
  );
}

export function ProblemsDrawer() {
  const { problems, selection, ui } = useContext(SessionContext);
  const groups = createMemo(() => {
    const map = new Map<ProblemKind, Problem[]>();
    for (const p of problems.all()) map.set(p.kind, [...(map.get(p.kind) ?? []), p]);
    return [...map.entries()];
  });
  const open = (p: Problem) => {
    selection.set(p.items);
    ui.viewRequests.emit({ kind: "fitSelection" });
  };
  return (
    <Show when={groups().length} fallback={<p class="problems-empty">No problems found.</p>}>
      <div class="problems">
        <For each={groups()}>
          {([kind, list]) => (
            <section>
              <h4>
                {PROBLEM_GROUPS[kind]} <span class="problems-count">{list.length}</span>
              </h4>
              <ul>
                <For each={list}>
                  {(p) => (
                    <li>
                      <button
                        type="button"
                        class={["problem", p.severity]}
                        onClick={() => open(p)}
                        title="Select and zoom to the parts"
                      >
                        <span class="problem-icon" aria-hidden="true">
                          {p.severity === "error" ? "✖" : "▲"}
                        </span>
                        {p.message}
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </section>
          )}
        </For>
      </div>
    </Show>
  );
}
