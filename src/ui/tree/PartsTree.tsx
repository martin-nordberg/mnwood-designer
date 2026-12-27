/**
 * The parts tree [UI-01, SEL-22, VIEW-10, DUP-10, ORG-01, ORG-04]: assemblies and parts in model
 * order, each part with its label, joints and shaping ops. Click selects, Shift/Ctrl-click
 * toggles, double-click renames. Drag rows to regroup: onto an assembly's middle to put them in
 * it, above or below a row to put them beside it. Parts and assemblies have visibility, lock and
 * isolate toggles. Right click (or a pen held still) opens a menu for the row, acting on the
 * selection; a row not yet selected becomes the selection first [UI-01, INPUT-06, INPUT-14].
 */

import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import { ActionsContext } from "../../app/context.ts";
import type { SelItem } from "../../app/selection.ts";
import { SessionContext } from "../../app/session.ts";
import type { ContextItem } from "../../app/ui.ts";
import { moveItems, updateAssembly } from "../../commands/assemblyCommands.ts";
import { updateInstances } from "../../commands/partCommands.ts";
import { HOLD_MS } from "../../input/pointer.ts";
import { containerOf, instancesUnder, refKey, sameRef, treeOrder } from "../../model/assemblies.ts";
import type {
  AsmId,
  Assembly,
  InstId,
  ItemRef,
  Joint,
  JointId,
  PartInstance,
  ShapingOpId,
} from "../../model/types.ts";
import { Icon } from "../icons.tsx";
import { createPartLabels } from "../partLabels.ts";
import { useEdit } from "../properties/fields.tsx";
import { JOINT_NAMES } from "../properties/labels.ts";
import { shapingName } from "../properties/ShapingProperties.tsx";

export function PartsTree() {
  const { store, selection, ui, prefs } = useContext(SessionContext);
  const actions = useContext(ActionsContext);
  const edit = useEdit();
  const m = () => store.model();
  const parts = createMemo(() => treeOrder(m()).flatMap((id) => m().instances[id] ?? []));
  const labels = createPartLabels(m);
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
  /** Assemblies start open; this holds the closed ones. */
  const [closed, setClosed] = createSignal<ReadonlySet<AsmId>>(new Set());
  const [renaming, setRenaming] = createSignal<string | undefined>(undefined);

  // ---- Drag and drop to regroup [ORG-01] ---------------------------------------------------
  type Drop = { target: ItemRef | null; mode: "before" | "after" | "into" };
  const [drop, setDrop] = createSignal<Drop | undefined>(undefined);
  let dragging: ItemRef[] = [];
  const selectedRefs = (): ItemRef[] =>
    selection
      .items()
      .flatMap((s) => (s.kind === "inst" || s.kind === "asm" ? [{ kind: s.kind, id: s.id }] : []));
  const dragStart = (ref: ItemRef, e: DragEvent) => {
    const sel = selectedRefs();
    dragging = sel.some((r) => sameRef(r, ref)) ? sel : [ref];
    e.dataTransfer?.setData("text/plain", dragging.map(refKey).join(" "));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
  };
  const dragOver = (ref: ItemRef, e: DragEvent) => {
    if (!dragging.length) return;
    e.preventDefault();
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const f = (e.clientY - r.top) / r.height;
    const mode =
      ref.kind === "asm"
        ? f < 0.25
          ? "before"
          : f > 0.75
            ? "after"
            : "into"
        : f < 0.5
          ? "before"
          : "after";
    setDrop({ target: ref, mode });
  };
  const dropHere = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const d = drop();
    const items = dragging;
    dragging = [];
    setDrop(undefined);
    if (!d || !items.length) return;
    if (!d.target) return edit.run(moveItems, { items, into: null });
    if (d.mode === "into") return edit.run(moveItems, { items, into: d.target.id });
    const c = containerOf(m(), d.target);
    const into = c?.asm ?? null;
    if (d.mode === "before") return edit.run(moveItems, { items, into, before: d.target });
    const list = c?.items ?? [];
    const i = list.findIndex((r) => sameRef(r, d.target as ItemRef));
    const next = list.slice(i + 1).find((r) => !items.some((x) => sameRef(x, r)));
    edit.run(moveItems, next ? { items, into, before: next } : { items, into });
  };
  const dragEnd = () => {
    dragging = [];
    setDrop(undefined);
  };
  const dropClass = (ref: ItemRef) => {
    const d = drop();
    if (!d?.target || !sameRef(d.target, ref)) return {};
    return { [`drop-${d.mode}`]: true };
  };
  const dragProps = (ref: ItemRef) => ({
    draggable: "true" as const,
    onDragStart: (e: DragEvent) => dragStart(ref, e),
    onDragOver: (e: DragEvent) => dragOver(ref, e),
    onDrop: dropHere,
    onDragEnd: dragEnd,
  });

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

  // Each part's joints, once per model state: not a scan of every joint in every row [NFR-02].
  const jointsByInst = createMemo(() => {
    const map = new Map<InstId, Joint[]>();
    for (const j of Object.values(m().joints))
      for (const id of new Set([j.host.inst, j.guest.inst])) {
        const list = map.get(id);
        if (list) list.push(j);
        else map.set(id, [j]);
      }
    return map;
  });

  // ---- Context menu [UI-01, INPUT-06, INPUT-14] --------------------------------------------
  /** The tree item a row element stands for, from its data attributes. */
  const itemOf = (el: Element | null): SelItem | undefined => {
    const row = el?.closest<HTMLElement>("[data-item]");
    const d = row?.dataset;
    if (!d) return undefined;
    if (d.item === "inst" && d.id) return { kind: "inst", id: d.id as InstId };
    if (d.item === "asm" && d.id) return { kind: "asm", id: d.id as AsmId };
    if (d.item === "joint" && d.id) return { kind: "joint", id: d.id as JointId };
    if (d.item === "shaping" && d.inst && d.op)
      return { kind: "shaping", inst: d.inst as InstId, op: d.op as ShapingOpId };
    return undefined;
  };
  /** Hide these parts, or show them when all are hidden. */
  const visibility = (ids: InstId[]): ContextItem => {
    const hidden = ids.length > 0 && ids.every((id) => !m().instances[id]?.visible);
    return {
      label: hidden ? "Show" : "Hide",
      run: () => edit.run(updateInstances, { insts: ids, changes: { visible: hidden } }),
    };
  };
  const selectInsts = (ids: InstId[]) =>
    selection.set(ids.map((id) => ({ kind: "inst" as const, id })));
  const deleteItem = (label: string): ContextItem => ({
    label,
    shortcut: "Delete",
    run: () => actions.get("edit.delete").run(),
  });
  /**
   * The menu for a right-clicked item; `items` is what it acts on: the selection, or the item
   * alone when it wasn't selected (the new selection isn't readable until the next flush).
   */
  const menuFor = (item: SelItem | undefined, items: SelItem[]): (string | ContextItem)[] => {
    const insts = [
      ...new Set(
        items.flatMap((s) =>
          s.kind === "inst" ? [s.id] : s.kind === "asm" ? instancesUnder(m(), s) : [],
        ),
      ),
    ];
    if (item?.kind === "inst") {
      const link = linkInfo().get(item.id);
      return [
        { label: "Rename", shortcut: "F2", run: () => setRenaming(item.id) },
        "view.fitSelection",
        "-",
        "edit.cut",
        "edit.copy",
        "edit.duplicate",
        "edit.delete",
        "-",
        visibility(insts),
        "sel.isolate",
        "sel.lock",
        "-",
        "sel.group",
        ...(link
          ? [
              {
                label: "Select linked copies",
                run: () =>
                  selectInsts(
                    parts()
                      .filter((p) => p.link?.groupId === link.groupId)
                      .map((p) => p.id),
                  ),
              },
              "sel.makeUnique",
            ]
          : []),
        "sel.saveToLibrary",
      ];
    }
    if (item?.kind === "asm")
      return [
        { label: "Rename", shortcut: "F2", run: () => setRenaming(item.id) },
        "view.fitSelection",
        { label: "Select parts", run: () => selectInsts(instancesUnder(m(), item)) },
        "-",
        visibility(insts),
        "sel.isolate",
        "sel.lock",
        "-",
        "sel.ungroup",
        "edit.copy",
        "edit.duplicate",
        "edit.delete",
        "sel.saveToLibrary",
      ];
    if (item?.kind === "joint") {
      const joints = items.flatMap((s) => (s.kind === "joint" ? [s.id] : []));
      const partsOf = () =>
        [
          ...new Set(
            joints.flatMap((id) => {
              const j = m().joints[id];
              return j ? [j.host.inst, j.guest.inst] : [];
            }),
          ),
        ] as InstId[];
      return [
        {
          label: joints.length > 1 ? "Zoom to joints" : "Zoom to joint",
          run: () => ui.viewRequests.emit({ kind: "fitSelection", ids: partsOf() }),
        },
        { label: "Select joined parts", run: () => selectInsts(partsOf()) },
        "-",
        deleteItem(joints.length > 1 ? "Delete joints" : "Delete joint"),
      ];
    }
    if (item?.kind === "shaping")
      return [
        { label: "Select part", run: () => selectInsts([item.inst]) },
        "-",
        deleteItem("Delete"),
      ];
    return [
      "edit.selectAll",
      "edit.paste",
      "view.showAll",
      "-",
      {
        label: "Expand all",
        run: () => {
          setExpanded(new Set(parts().map((p) => p.id)));
          setClosed(new Set<AsmId>());
        },
      },
      {
        label: "Collapse all",
        run: () => {
          setExpanded(new Set<InstId>());
          setClosed(new Set(Object.keys(m().assemblies) as AsmId[]));
        },
      },
    ];
  };
  const openMenu = (el: Element | null, x: number, y: number) => {
    const item = itemOf(el);
    // A row not yet selected becomes the selection, as in the views.
    const items = item && !selection.has(item) ? [item] : selection.items();
    if (item && !selection.has(item)) selection.set([item]);
    ui.openContextMenu({ x, y, items: menuFor(item, items) });
  };
  /** A pen held still on the tree opens the menu; its release then isn't a click [INPUT-14]. */
  let hold: { timer: ReturnType<typeof setTimeout>; x: number; y: number } | undefined;
  let held = false;
  const stopHold = () => {
    if (hold) clearTimeout(hold.timer);
    hold = undefined;
  };
  const menuProps = {
    onContextMenu: (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return; // the field's own menu
      e.preventDefault();
      openMenu(e.target as Element, e.clientX, e.clientY);
    },
    onPointerDown: (e: PointerEvent) => {
      held = false;
      stopHold();
      if (e.pointerType !== "pen" || e.button !== 0) return;
      const target = e.target as Element;
      const { clientX: x, clientY: y } = e;
      hold = {
        x,
        y,
        timer: setTimeout(() => {
          hold = undefined;
          held = true;
          openMenu(target, x, y);
        }, HOLD_MS),
      };
    },
    onPointerMove: (e: PointerEvent) => {
      if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > prefs.current().jitter.pen)
        stopHold();
    },
    onPointerUp: stopHold,
    onPointerCancel: stopHold,
    onDragStart: stopHold,
    // The release after a hold isn't a click on the row: caught before the row sees it.
    ref: (el: HTMLElement) =>
      el.addEventListener(
        "click",
        (e) => {
          if (!held) return;
          held = false;
          e.stopPropagation();
          e.preventDefault();
        },
        true,
      ),
  };

  const Row = (props: { part: PartInstance }) => {
    const p = () => props.part;
    const def = () => m().definitions[p().defId];
    const joints = () => jointsByInst().get(p().id) ?? [];
    const childCount = () => joints().length + (def()?.shaping.length ?? 0);
    const link = () => linkInfo().get(p().id);
    const selected = () => selection.has({ kind: "inst", id: p().id });
    const sibling = () => !selected() && !!link() && selectedGroups().has(link()?.groupId ?? "");
    const open = () => expanded().has(p().id);
    const hidden = () => !p().visible || (!!ui.isolated() && !ui.isolated()?.has(p().id));
    const ref: ItemRef = { kind: "inst", id: props.part.id };
    return (
      <li>
        <div
          {...dragProps(ref)}
          data-item="inst"
          data-id={p().id}
          class={[
            "tree-row",
            { selected: selected(), sibling: sibling(), hidden: hidden(), locked: p().locked },
            dropClass(ref),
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
                <Show when={p().label || labels().get(p().id)}>
                  {(l) => (
                    <span class="tree-label" aria-hidden="true">
                      {l()}
                    </span>
                  )}
                </Show>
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
                    data-item="joint"
                    data-id={j.id}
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
                    data-item="shaping"
                    data-inst={p().id}
                    data-op={op.id}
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
                        : op.type === "arc" || op.type === "raisedPanel"
                          ? op.face
                          : op.type === "outline"
                            ? `${op.points.length} sides`
                            : op.type === "hole"
                              ? `${op.face}${op.repeat && op.repeat.count > 1 ? ` ×${op.repeat.count}` : ""}`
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

  const AsmRow = (props: { asm: Assembly }) => {
    const a = () => props.asm;
    const ref: ItemRef = { kind: "asm", id: props.asm.id };
    const insts = () => instancesUnder(m(), ref).flatMap((id) => m().instances[id] ?? []);
    const allVisible = () => insts().every((i) => i.visible);
    const allLocked = () => insts().length > 0 && insts().every((i) => i.locked);
    const open = () => !closed().has(a().id);
    const selected = () => selection.has(ref);
    const isolatedHere = () => {
      const iso = ui.isolated();
      return (
        !!iso &&
        insts().length > 0 &&
        insts().every((i) => iso.has(i.id)) &&
        iso.size === insts().length
      );
    };
    const ids = () => insts().map((i) => i.id);
    return (
      <li>
        <div
          {...dragProps(ref)}
          data-item="asm"
          data-id={a().id}
          class={[
            "tree-row",
            "tree-asm",
            { selected: selected(), hidden: !allVisible() },
            dropClass(ref),
          ]}
        >
          <button
            type="button"
            class="tree-caret"
            tabindex="-1"
            aria-label={open() ? "Collapse" : "Expand"}
            aria-expanded={open() ? "true" : "false"}
            onClick={() =>
              setClosed((cur) => {
                const next = new Set(cur);
                next.has(a().id) ? next.delete(a().id) : next.add(a().id);
                return next;
              })
            }
          >
            {open() ? "▾" : "▸"}
          </button>
          <Show
            when={renaming() === a().id}
            fallback={
              <button
                type="button"
                class="tree-name"
                aria-pressed={selected() ? "true" : "false"}
                onClick={(e) => pick(ref, e)}
                onDblClick={() => setRenaming(a().id)}
                onKeyDown={(e) => {
                  if (e.key === "F2") setRenaming(a().id);
                }}
                title={`${a().name}: ${insts().length} parts`}
              >
                <span class="tree-asm-icon" aria-hidden="true">
                  ▣
                </span>
                {a().name}
              </button>
            }
          >
            <input
              class="tree-rename"
              aria-label="Rename assembly"
              value={a().name}
              ref={(el) => queueMicrotask(() => el.select())}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") {
                  e.currentTarget.value = a().name;
                  e.currentTarget.blur();
                }
              }}
              onBlur={(e) => {
                const name = e.currentTarget.value.trim();
                setRenaming(undefined);
                if (name && name !== a().name)
                  edit.run(updateAssembly, { asm: a().id, changes: { name } });
              }}
            />
          </Show>
          <span class="tree-badge" title="Parts in this assembly">
            {insts().length}
          </span>
          <button
            type="button"
            class={["tree-toggle", { off: !allVisible() }]}
            aria-label={allVisible() ? `Hide ${a().name}` : `Show ${a().name}`}
            title={allVisible() ? "Hide" : "Show"}
            aria-pressed={allVisible() ? "true" : "false"}
            onClick={() =>
              edit.run(updateInstances, { insts: ids(), changes: { visible: !allVisible() } })
            }
          >
            <Icon name={allVisible() ? "eye" : "eyeOff"} />
          </button>
          <button
            type="button"
            class={["tree-toggle", { on: allLocked() }]}
            aria-label={allLocked() ? `Unlock ${a().name}` : `Lock ${a().name}`}
            title={allLocked() ? "Unlock" : "Lock against edits"}
            aria-pressed={allLocked() ? "true" : "false"}
            onClick={() =>
              edit.run(updateInstances, { insts: ids(), changes: { locked: !allLocked() } })
            }
          >
            <Icon name={allLocked() ? "lock" : "unlock"} />
          </button>
          <button
            type="button"
            class={["tree-toggle", { on: isolatedHere() }]}
            aria-label={`Isolate ${a().name}`}
            title="Show only this assembly"
            aria-pressed={isolatedHere() ? "true" : "false"}
            onClick={() => ui.setIsolated(isolatedHere() ? undefined : ids())}
          >
            <Icon name="isolate" />
          </button>
        </div>
        <Show when={open()}>
          <ul class="tree-children" aria-label={`${a().name} parts`}>
            <For each={a().children}>{(r) => <Item item={r} />}</For>
          </ul>
        </Show>
      </li>
    );
  };

  const Item = (props: { item: ItemRef }) => (
    <Show
      when={props.item.kind === "asm" ? m().assemblies[props.item.id] : undefined}
      fallback={
        <Show when={props.item.kind === "inst" ? m().instances[props.item.id] : undefined}>
          {(p) => <Row part={p()} />}
        </Show>
      }
    >
      {(asm) => <AsmRow asm={asm()} />}
    </Show>
  );

  return (
    <div class="parts-tree" {...menuProps}>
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
        <ul
          class={["tree", { "drop-root": drop()?.target === null }]}
          aria-label="Parts"
          onDragOver={(e) => {
            if (!dragging.length) return;
            e.preventDefault();
            setDrop({ target: null, mode: "into" });
          }}
          onDrop={dropHere}
        >
          <For each={m().rootItems}>{(r) => <Item item={r} />}</For>
        </ul>
      </Show>
    </div>
  );
}
