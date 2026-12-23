/**
 * The parts tree [UI-01, SEL-22, VIEW-10, DUP-10]: parts in model order (assemblies arrive in
 * Phase 3), each with its joints and shaping ops. Click selects, Shift/Ctrl-click toggles,
 * double-click renames. Each part has visibility, lock and isolate toggles.
 */

import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import type { SelItem } from "../../app/selection.ts";
import { SessionContext } from "../../app/session.ts";
import { updateInstances } from "../../commands/partCommands.ts";
import type { InstId, PartInstance } from "../../model/types.ts";
import { Icon } from "../icons.tsx";
import { useEdit } from "../properties/fields.tsx";
import { JOINT_NAMES } from "../properties/labels.ts";
import { shapingName } from "../properties/ShapingProperties.tsx";

export function PartsTree() {
  const { store, selection, ui } = useContext(SessionContext);
  const edit = useEdit();
  const m = () => store.model();
  const parts = createMemo(() =>
    m().rootItems.flatMap((r) => (r.kind === "inst" ? (m().instances[r.id] ?? []) : [])),
  );
  /** Group sizes and each part's place in its link group: "2 of 4" [DUP-10]. */
  const linkInfo = createMemo(() => {
    const groups = new Map<string, InstId[]>();
    for (const p of parts())
      if (p.link) groups.set(p.link.groupId, [...(groups.get(p.link.groupId) ?? []), p.id]);
    const info = new Map<InstId, { index: number; count: number; groupId: string }>();
    for (const [groupId, ids] of groups)
      for (const [k, id] of ids.entries())
        info.set(id, { index: k + 1, count: ids.length, groupId });
    return info;
  });
  const selectedGroups = createMemo(
    () => new Set(selection.instances().flatMap((id) => linkInfo().get(id)?.groupId ?? [])),
  );
  const [expanded, setExpanded] = createSignal<ReadonlySet<InstId>>(new Set());
  const [renaming, setRenaming] = createSignal<InstId | undefined>(undefined);

  const pick = (item: SelItem, e: MouseEvent) => {
    if (e.shiftKey || e.ctrlKey || e.metaKey) selection.toggle(item);
    else selection.set([item]);
  };
  const toggleExpanded = (id: InstId) =>
    setExpanded((cur) => {
      const next = new Set(cur);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  const isolate = (id: InstId) => {
    const iso = ui.isolated();
    if (iso?.size === 1 && iso.has(id)) ui.setIsolated(undefined);
    else ui.setIsolated(selection.instances().includes(id) ? selection.instances() : [id]);
  };

  const Row = (props: { part: PartInstance }) => {
    const p = () => props.part;
    const def = () => m().definitions[p().defId];
    const joints = () =>
      Object.values(m().joints).filter((j) => j.host.inst === p().id || j.guest.inst === p().id);
    const childCount = () => joints().length + (def()?.shaping.length ?? 0);
    const link = () => linkInfo().get(p().id);
    const selected = () => selection.has({ kind: "inst", id: p().id });
    const sibling = () => !selected() && !!link() && selectedGroups().has(link()?.groupId ?? "");
    const open = () => expanded().has(p().id);
    const hidden = () => !p().visible || (!!ui.isolated() && !ui.isolated()?.has(p().id));
    return (
      <li>
        <div
          class={[
            "tree-row",
            { selected: selected(), sibling: sibling(), hidden: hidden(), locked: p().locked },
          ]}
          onPointerEnter={() => ui.setHover({ kind: "inst", id: p().id })}
          onPointerLeave={() => ui.setHover(undefined)}
        >
          <button
            type="button"
            class="tree-caret"
            tabindex="-1"
            aria-label={open() ? "Collapse" : "Expand"}
            aria-expanded={open() ? "true" : "false"}
            disabled={!childCount()}
            onClick={() => toggleExpanded(p().id)}
          >
            {childCount() ? (open() ? "▾" : "▸") : ""}
          </button>
          <Show
            when={renaming() === p().id}
            fallback={
              <button
                type="button"
                class="tree-name"
                aria-pressed={selected() ? "true" : "false"}
                onClick={(e) => pick({ kind: "inst", id: p().id }, e)}
                onDblClick={() => setRenaming(p().id)}
                onKeyDown={(e) => {
                  if (e.key === "F2") setRenaming(p().id);
                  if (e.key === "ArrowRight" && childCount() && !open()) toggleExpanded(p().id);
                  if (e.key === "ArrowLeft" && open()) toggleExpanded(p().id);
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    const all = [
                      ...document.querySelectorAll<HTMLElement>(".parts-tree .tree-name"),
                    ];
                    const i = all.indexOf(e.currentTarget);
                    all[i + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
                    e.preventDefault();
                  }
                }}
                title={p().locked ? `${p().name} (locked)` : p().name}
              >
                {p().label ? <span class="tree-label">{p().label}</span> : null}
                {p().name}
              </button>
            }
          >
            <input
              class="tree-rename"
              aria-label="Rename part"
              value={p().name}
              ref={(el) => queueMicrotask(() => el.select())}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") {
                  e.currentTarget.value = p().name;
                  e.currentTarget.blur();
                }
              }}
              onBlur={(e) => {
                const name = e.currentTarget.value.trim();
                setRenaming(undefined);
                if (name && name !== p().name)
                  edit.run(updateInstances, { insts: [p().id], changes: { name } });
              }}
            />
          </Show>
          <Show when={link()}>
            {(l) => (
              <span class="tree-badge" title="Linked copy">
                {l().index} of {l().count}
              </span>
            )}
          </Show>
          <button
            type="button"
            class={["tree-toggle", { off: !p().visible }]}
            aria-label={p().visible ? `Hide ${p().name}` : `Show ${p().name}`}
            title={p().visible ? "Hide" : "Show"}
            aria-pressed={p().visible ? "true" : "false"}
            onClick={() =>
              edit.run(updateInstances, { insts: [p().id], changes: { visible: !p().visible } })
            }
          >
            <Icon name={p().visible ? "eye" : "eyeOff"} />
          </button>
          <button
            type="button"
            class={["tree-toggle", { on: p().locked }]}
            aria-label={p().locked ? `Unlock ${p().name}` : `Lock ${p().name}`}
            title={p().locked ? "Unlock" : "Lock against edits"}
            aria-pressed={p().locked ? "true" : "false"}
            onClick={() =>
              edit.run(updateInstances, { insts: [p().id], changes: { locked: !p().locked } })
            }
          >
            <Icon name={p().locked ? "lock" : "unlock"} />
          </button>
          <button
            type="button"
            class={["tree-toggle", { on: !!ui.isolated()?.has(p().id) }]}
            aria-label={`Isolate ${p().name}`}
            title="Show only this part (and the other selected parts)"
            aria-pressed={ui.isolated()?.has(p().id) ? "true" : "false"}
            onClick={() => isolate(p().id)}
          >
            <Icon name="isolate" />
          </button>
        </div>
        <Show when={open() && childCount()}>
          <ul class="tree-children">
            <For each={joints()}>
              {(j) => (
                <li>
                  <button
                    type="button"
                    class={[
                      "tree-row",
                      "tree-child",
                      { selected: selection.has({ kind: "joint", id: j.id }) },
                    ]}
                    aria-pressed={selection.has({ kind: "joint", id: j.id }) ? "true" : "false"}
                    onClick={(e) => pick({ kind: "joint", id: j.id }, e)}
                  >
                    {JOINT_NAMES[j.type]}
                    <span class="tree-sub">
                      {m().instances[j.host.inst === p().id ? j.guest.inst : j.host.inst]?.name}
                    </span>
                  </button>
                </li>
              )}
            </For>
            <For each={def()?.shaping ?? []}>
              {(op) => (
                <li>
                  <button
                    type="button"
                    class={[
                      "tree-row",
                      "tree-child",
                      { selected: selection.has({ kind: "shaping", inst: p().id, op: op.id }) },
                    ]}
                    aria-pressed={
                      selection.has({ kind: "shaping", inst: p().id, op: op.id }) ? "true" : "false"
                    }
                    onClick={(e) => pick({ kind: "shaping", inst: p().id, op: op.id }, e)}
                  >
                    {shapingName(op.type)}
                    <span class="tree-sub">
                      {op.type === "taper"
                        ? op.faces.join(" ")
                        : op.edges.length === 1
                          ? op.edges[0]
                          : `${op.edges.length} edges`}
                    </span>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </li>
    );
  };

  return (
    <div class="parts-tree">
      <div class="tree-head">
        <span>Parts</span>
        <span class="tree-count">{parts().length}</span>
      </div>
      <Show when={ui.isolated()}>
        <div class="tree-isolated">
          Showing {ui.isolated()?.size} of {parts().length}
          <button type="button" class="small" onClick={() => ui.setIsolated(undefined)}>
            Show all
          </button>
        </div>
      </Show>
      <Show
        when={parts().length}
        fallback={
          <p class="tree-empty">
            No parts yet. Pick a shape and stock size on the toolbar, then drag in a view.
          </p>
        }
      >
        <ul class="tree" aria-label="Parts">
          <For each={parts()}>{(part) => <Row part={part} />}</For>
        </ul>
      </Show>
    </div>
  );
}
