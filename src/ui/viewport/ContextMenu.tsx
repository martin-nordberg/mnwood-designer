/** The viewport context menu [INPUT-06, INPUT-14]: right click, or press and hold with the pen. */

import { For, onSettled, Show, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import { MenuItem } from "../menubar/MenuBar.tsx";

const PART_ITEMS = [
  "edit.copy",
  "edit.cut",
  "edit.duplicate",
  "sel.arrayLinear",
  "sel.arrayPolar",
  "sel.align",
  "edit.delete",
  "-",
  "sel.group",
  "sel.selectAssembly",
  "sel.saveToLibrary",
  "-",
  "sel.hide",
  "sel.isolate",
  "sel.makeUnique",
  "sel.lock",
  "-",
  "view.fitSelection",
];
const EMPTY_ITEMS = ["edit.pasteAtCursor", "edit.selectAll", "-", "view.fit", "view.showAll"];

export function ContextMenu() {
  const { ui } = useContext(SessionContext);
  return (
    <Show when={ui.contextMenu()}>
      {(state) => {
        let el: HTMLDivElement | undefined;
        onSettled(() => {
          // Keep the menu inside the window and give it the keyboard.
          if (el) {
            const r = el.getBoundingClientRect();
            el.style.left = `${Math.min(state().x, window.innerWidth - r.width - 4)}px`;
            el.style.top = `${Math.min(state().y, window.innerHeight - r.height - 4)}px`;
            el.querySelector<HTMLElement>(
              '[role^="menuitem"]:not([aria-disabled="true"])',
            )?.focus();
          }
          const close = (e: Event) => {
            if (el && e.target instanceof Node && el.contains(e.target)) return;
            ui.closeContextMenu();
          };
          document.addEventListener("pointerdown", close, true);
          window.addEventListener("blur", ui.closeContextMenu);
          return () => {
            document.removeEventListener("pointerdown", close, true);
            window.removeEventListener("blur", ui.closeContextMenu);
          };
        });
        const items = () => (state().target ? PART_ITEMS : EMPTY_ITEMS);
        return (
          <div
            ref={(d) => (el = d)}
            class="menu-list context-menu"
            role="menu"
            aria-label="Context menu"
            style={{ position: "fixed", left: `${state().x}px`, top: `${state().y}px` }}
            onKeyDown={(e) => {
              const list = [
                ...(el?.querySelectorAll<HTMLElement>(
                  '[role^="menuitem"]:not([aria-disabled="true"])',
                ) ?? []),
              ];
              const i = list.indexOf(document.activeElement as HTMLElement);
              if (e.key === "ArrowDown") list[(i + 1) % list.length]?.focus();
              else if (e.key === "ArrowUp") list[(i - 1 + list.length) % list.length]?.focus();
              else if (e.key === "Escape") ui.closeContextMenu();
              else return;
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            <For each={items()}>
              {(id) =>
                id === "-" ? (
                  <hr class="menu-sep" />
                ) : (
                  <MenuItem id={id} onDone={() => ui.closeContextMenu()} />
                )
              }
            </For>
          </div>
        );
      }}
    </Show>
  );
}
