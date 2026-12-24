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
    for (const p of problems.all()) {
      const list = map.get(p.kind);
      if (list) list.push(p);
      else map.set(p.kind, [p]);
    }
    return [...map.entries()];
  });
  const open = (p: Problem) => {
    selection.set(p.items);
    ui.viewRequests.emit({ kind: "fitSelection" });
  };
  return (
    <Show when={groups().length} fallback={<p class="problems-empty">No problems found.</p>}>
      <div class="problems">
        {/* Keyed by group and by problem: every evaluation makes the problems anew, and the
            rows that are still there stay as they are (hundreds of them) [NFR-02]. */}
        <For each={groups()} keyed={([kind]) => kind}>
          {(group) => (
            <section>
              <h4>
                {PROBLEM_GROUPS[group()[0]]} <span class="problems-count">{group()[1].length}</span>
              </h4>
              <ul>
                <For each={group()[1]} keyed={(p) => p.id}>
                  {(p) => (
                    <li>
                      <button
                        type="button"
                        class={["problem", p().severity]}
                        onClick={() => open(p())}
                        title="Select and zoom to the parts"
                      >
                        <span class="problem-icon" aria-hidden="true">
                          {p().severity === "error" ? "✖" : "▲"}
                        </span>
                        {p().message}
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
