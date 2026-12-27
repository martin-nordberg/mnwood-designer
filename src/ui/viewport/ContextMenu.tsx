/** The viewport context menu [INPUT-06, INPUT-14]: right click, or press and hold with the pen. */

import { For, Match, onSettled, Show, Switch, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import type { ContextItem } from "../../app/ui.ts";
import { MenuItem } from "../menubar/MenuBar.tsx";

export const PART_ITEMS = [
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
        const items = (): (string | ContextItem)[] =>
          state().items ?? (state().target ? PART_ITEMS : EMPTY_ITEMS);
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
              {(item) =>
                item === "-" ? (
                  <hr class="menu-sep" />
                ) : typeof item === "string" ? (
                  <MenuItem id={item} onDone={() => ui.closeContextMenu()} />
                ) : "heading" in item ? (
                  <div class="menu-heading" role="presentation">
                    {item.heading}
                  </div>
                ) : (
                  <CommandItem item={item} onDone={() => ui.closeContextMenu()} />
                )
              }
            </For>
          </div>
        );
      }}
    </Show>
  );
}

/** A menu entry that runs its own function, styled as a registered action's. */
function CommandItem(props: {
  item: Extract<ContextItem, { run: () => void }>;
  onDone: () => void;
}) {
  const run = () => {
    if (props.item.disabled) return;
    props.onDone();
    props.item.run();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      run();
      e.preventDefault();
    }
  };
  const content = () => (
    <>
      <span class="menu-check">{props.item.checked ? "✓" : ""}</span>
      <span class="menu-label">{props.item.label}</span>
      <span class="menu-shortcut">{props.item.shortcut ?? ""}</span>
    </>
  );
  const checked = () => (props.item.checked ? "true" : "false");
  return (
    <Switch
      fallback={
        <div
          class="menu-item"
          role="menuitem"
          tabindex="-1"
          aria-disabled={props.item.disabled ? "true" : undefined}
          onClick={run}
          onKeyDown={onKeyDown}
        >
          {content()}
        </div>
      }
    >
      <Match when={props.item.checked !== undefined && props.item.radio}>
        <div
          class="menu-item"
          role="menuitemradio"
          aria-checked={checked()}
          tabindex="-1"
          aria-disabled={props.item.disabled ? "true" : undefined}
          onClick={run}
          onKeyDown={onKeyDown}
        >
          {content()}
        </div>
      </Match>
      <Match when={props.item.checked !== undefined}>
        <div
          class="menu-item"
          role="menuitemcheckbox"
          aria-checked={checked()}
          tabindex="-1"
          aria-disabled={props.item.disabled ? "true" : undefined}
          onClick={run}
          onKeyDown={onKeyDown}
        >
          {content()}
        </div>
      </Match>
    </Switch>
  );
}
