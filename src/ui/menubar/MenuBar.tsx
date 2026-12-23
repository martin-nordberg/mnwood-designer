/**
 * Pull-down menu bar [UI-02] (design §12.2): click to open, hover to switch while open, arrow keys
 * to move, Enter or Space to run, Escape to close. No Alt accelerator: Alt is for orbiting.
 */

import { createSignal, For, onSettled, Show, useContext } from "solid-js";
import { ActionsContext } from "../../app/context.ts";
import { SessionContext } from "../../app/session.ts";
import { MENUS } from "./menus.ts";

export function MenuBar() {
  const [open, setOpen] = createSignal<number | undefined>(undefined);
  let bar: HTMLDivElement | undefined;

  const items = (menu: number) =>
    bar?.querySelectorAll<HTMLElement>(
      `[data-menu="${menu}"] [role^="menuitem"]:not([aria-disabled="true"])`,
    ) ?? [];
  const focusItem = (menu: number, index: number) => {
    const list = [...items(menu)];
    if (!list.length) return;
    list[(index + list.length) % list.length]?.focus();
  };
  const close = (refocus = false) => {
    const m = open();
    setOpen(undefined);
    if (refocus && m !== undefined) bar?.querySelectorAll<HTMLElement>(".menu-top")[m]?.focus();
  };
  const openMenu = (m: number, focusFirst: boolean) => {
    setOpen(m);
    if (focusFirst) queueMicrotask(() => focusItem(m, 0));
  };

  onSettled(() => {
    const onDown = (e: PointerEvent) => {
      if (open() !== undefined && bar && !bar.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  });

  const onMenuKey = (e: KeyboardEvent, m: number) => {
    const list = [...items(m)];
    const i = list.indexOf(document.activeElement as HTMLElement);
    const n = MENUS.length;
    switch (e.key) {
      case "ArrowDown":
        focusItem(m, i + 1);
        break;
      case "ArrowUp":
        focusItem(m, i - 1);
        break;
      case "ArrowRight":
        openMenu((m + 1) % n, true);
        break;
      case "ArrowLeft":
        openMenu((m - 1 + n) % n, true);
        break;
      case "Home":
        focusItem(m, 0);
        break;
      case "End":
        focusItem(m, -1);
        break;
      case "Escape":
        close(true);
        break;
      case "Tab":
        close();
        return;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div class="menubar" role="menubar" ref={(el) => (bar = el)}>
      <For each={MENUS}>
        {(menu, index) => (
          <div class="menu" data-menu={index()}>
            <button
              type="button"
              class={["menu-top", { open: open() === index() }]}
              role="menuitem"
              aria-haspopup="true"
              aria-expanded={open() === index() ? "true" : "false"}
              onClick={() => (open() === index() ? close() : openMenu(index(), false))}
              onPointerEnter={(e) => {
                if (open() !== undefined && open() !== index()) {
                  setOpen(index());
                  e.currentTarget.focus();
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
                  openMenu(index(), true);
                  e.preventDefault();
                } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                  const tops = bar?.querySelectorAll<HTMLElement>(".menu-top");
                  const next =
                    (index() + (e.key === "ArrowRight" ? 1 : -1) + MENUS.length) % MENUS.length;
                  tops?.[next]?.focus();
                  if (open() !== undefined) setOpen(next);
                  e.preventDefault();
                } else if (e.key === "Escape") close();
              }}
            >
              {menu.label}
            </button>
            <Show when={open() === index()}>
              <div
                class="menu-list"
                role="menu"
                aria-label={menu.label}
                onKeyDown={(e) => onMenuKey(e, index())}
              >
                <For each={menu.items}>
                  {(item) =>
                    item === "-" ? (
                      <hr class="menu-sep" />
                    ) : item === "@recent" ? (
                      <RecentFiles onDone={() => close()} />
                    ) : item.startsWith("#") ? (
                      <div class="menu-heading" role="presentation">
                        {item.slice(1)}
                      </div>
                    ) : (
                      <MenuItem id={item} onDone={() => close()} />
                    )
                  }
                </For>
              </div>
            </Show>
          </div>
        )}
      </For>
    </div>
  );
}

/** The recent files, newest first, with Clear at the end [FILE-06]. */
function RecentFiles(props: { onDone: () => void }) {
  const { files } = useContext(SessionContext);
  void files.refreshRecent();
  const pick = (run: () => void) => {
    props.onDone();
    run();
  };
  return (
    <Show when={files.recent().length}>
      <hr class="menu-sep" />
      <div class="menu-heading" role="presentation">
        Recent files
      </div>
      <For each={files.recent().slice(0, 9)}>
        {(r, i) => (
          <div
            class="menu-item recent-item"
            role="menuitem"
            tabindex="-1"
            title={r.title ? `${r.title} (${r.name})` : r.name}
            onClick={() => pick(() => void files.openRecent(r))}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                pick(() => void files.openRecent(r));
              }
            }}
          >
            <span class="menu-check">{i() + 1}</span>
            <span class="menu-label">{r.name}</span>
            <span class="menu-shortcut" />
          </div>
        )}
      </For>
      <div
        class="menu-item"
        role="menuitem"
        tabindex="-1"
        onClick={() => pick(() => void files.clearRecent())}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            pick(() => void files.clearRecent());
          }
        }}
      >
        <span class="menu-check" />
        <span class="menu-label">Clear recent files</span>
        <span class="menu-shortcut" />
      </div>
    </Show>
  );
}

export function MenuItem(props: { id: string; onDone: () => void }) {
  const actions = useContext(ActionsContext);
  const action = () => actions.get(props.id);
  // Tools and creation kinds report "checked" for the toolbar; in menus they are plain items.
  const isToggle = () => action().isToggle() && !/^(tool|create)\./.test(props.id);
  const run = () => {
    if (!action().enabled()) return;
    props.onDone();
    action().run();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      run();
      e.preventDefault();
    }
  };
  const content = () => (
    <>
      <span class="menu-check">{isToggle() && action().checked?.() ? "✓" : ""}</span>
      <span class="menu-label">{action().label}</span>
      <span class="menu-shortcut">{action().shortcut ?? ""}</span>
    </>
  );
  return (
    <Show
      when={isToggle()}
      fallback={
        <div
          class={["menu-item", { disabled: !action().enabled() }]}
          role="menuitem"
          aria-disabled={action().enabled() ? undefined : "true"}
          tabindex="-1"
          title={action().hint}
          onClick={run}
          onKeyDown={onKeyDown}
        >
          {content()}
        </div>
      }
    >
      <div
        class={["menu-item", { disabled: !action().enabled() }]}
        role="menuitemcheckbox"
        aria-checked={action().checked?.() ? "true" : "false"}
        aria-disabled={action().enabled() ? undefined : "true"}
        tabindex="-1"
        title={action().hint}
        onClick={run}
        onKeyDown={onKeyDown}
      >
        {content()}
      </div>
    </Show>
  );
}
