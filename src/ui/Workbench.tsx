/** The main window: the shell filled with the menu bar, toolbar, panes and viewports. */

import { createEffect, createMemo, onCleanup, onSettled, Show, useContext } from "solid-js";
import { createActions } from "../app/actions.ts";
import { type Autosaver, offerRecovery, startAutosave } from "../app/autosave.tsx";
import { createCollisionWatcher, setCollisionWatcher } from "../app/collisions.ts";
import { ActionsContext } from "../app/context.ts";
import { windowTitle } from "../app/files.ts";
import { registerGrainProblems } from "../app/grainProblems.ts";
import { registerHardwareProblems } from "../app/hardwareProblems.ts";
import { registerJointProblems } from "../app/jointProblems.ts";
import type { Problem } from "../app/problems.ts";
import { SessionContext } from "../app/session.ts";
import { DialogHost, Toasts } from "./dialogs/DialogHost.tsx";
import { About, ExpressKeyCard, printExpressKeyCard, ShortcutReference } from "./dialogs/help.tsx";
import { MenuBar } from "./menubar/MenuBar.tsx";
import { Dimensions } from "./overlay/Dimensions.tsx";
import { GrainArrows } from "./overlay/GrainArrows.tsx";
import { OriginMarker } from "./overlay/OriginMarker.tsx";
import { registerOverlay } from "./overlay/overlays.tsx";
import { ProblemsDrawer, ProblemsTitle } from "./problems/ProblemsDrawer.tsx";
import { PropertiesPane } from "./properties/PropertiesPane.tsx";
import { Shell } from "./shell/Shell.tsx";
import { StatusBar } from "./status/StatusBar.tsx";
import { Toolbar } from "./toolbar/Toolbar.tsx";
import { PartsTree } from "./tree/PartsTree.tsx";
import { ContextMenu } from "./viewport/ContextMenu.tsx";
import { PieMenu } from "./viewport/PieMenu.tsx";
import { Viewports } from "./viewport/Viewports.tsx";

/** True when the key belongs to a text field rather than to a shortcut. */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return (
    target instanceof HTMLInputElement &&
    !["button", "checkbox", "radio", "range"].includes(target.type)
  );
}

export function Workbench() {
  const session = useContext(SessionContext);
  const actions = createActions(session);
  onSettled(() => registerOverlay("origin", OriginMarker, -10));
  onSettled(() => registerOverlay("dimensions", Dimensions, -5));
  onSettled(() => registerOverlay("grain", GrainArrows, -6));
  // The title shows unsaved changes; leaving with them asks first [FILE-05].
  createEffect(
    () =>
      windowTitle(
        session.files.fileName() ?? session.store.model().meta.title,
        session.store.dirty(),
      ),
    (title) => {
      document.title = title;
    },
  );
  // Autosave and crash recovery [FILE-08, NFR-20].
  onSettled(() => {
    const saver = startAutosave(session);
    if (!saver) return;
    if (new URLSearchParams(location.search).has("e2e"))
      (window as unknown as { __autosave: Autosaver }).__autosave = saver;
    void offerRecovery(session, saver);
    return () => saver.stop();
  });
  onSettled(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (!session.store.dirty()) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  });
  const geometry = session.geometry;
  if (geometry) {
    // Contained evaluation failures [NFR-23]: the part is shown without the failed feature.
    const failures = createMemo(() => {
      const out: Problem[] = [];
      const model = session.store.model();
      for (const [id, info] of geometry.instances())
        for (const e of geometry.part(info.key)?.errors ?? [])
          out.push({
            id: `geometry:${id}:${e.feature}`,
            kind: "geometry",
            severity: "error",
            message: `${model.instances[id]?.name ?? "Part"}: ${e.feature} could not be built (${e.message})`,
            items: [{ kind: "inst", id }],
          });
      return out;
    });
    session.problems.register("geometry", failures);
  }
  onCleanup(registerJointProblems(session));
  onCleanup(registerHardwareProblems(session));
  onCleanup(registerGrainProblems(session));
  // Overlaps after every change, and on demand [COLL-01, COLL-10].
  const collisions = createCollisionWatcher(session);
  setCollisionWatcher(collisions);
  onCleanup(() => collisions?.dispose());
  actions.bind("tools.checkModel", {
    run: async () => {
      if (!collisions) return;
      const found = await collisions.check();
      session.ui.notify(
        found.length
          ? `${found.length} overlapping pair${found.length === 1 ? "" : "s"}: see the problems drawer`
          : "No overlapping parts",
      );
      if (found.length && !session.prefs.current().layout.bottomOpen)
        actions.get("view.panel.problems").run();
    },
    enabled: () => !!collisions,
  });
  actions.bind("help.shortcuts", {
    run: () =>
      void session.dialogs.ask({
        title: "Shortcuts and pen reference",
        body: () => <ShortcutReference />,
        buttons: [{ label: "Close", value: "close", primary: true }],
        dismissValue: "close",
        wide: true,
      }),
  });
  actions.bind("help.expressKeys", {
    run: async () => {
      const a = await session.dialogs.ask({
        title: "ExpressKey card",
        body: () => <ExpressKeyCard />,
        buttons: [
          { label: "Print", value: "print" },
          { label: "Close", value: "close", primary: true },
        ],
        dismissValue: "close",
        wide: true,
      });
      if (a === "print") printExpressKeyCard();
    },
  });
  actions.bind("help.about", {
    run: () =>
      void session.dialogs.ask({
        title: "About",
        body: () => <About />,
        buttons: [{ label: "Close", value: "close", primary: true }],
        dismissValue: "close",
      }),
  });

  onSettled(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return;
      // A modal dialog owns the keyboard (Escape closes it).
      if (document.querySelector("dialog[open]")) return;
      // Undo/redo and save work everywhere; single-key shortcuts only outside text fields.
      if (isTyping(e.target) && !(e.ctrlKey || e.metaKey)) return;
      if (isTyping(e.target) && /^[zyxcva]$/i.test(e.key)) return; // the field's own clipboard/undo
      // Copy, cut and paste of parts go through the browser's clipboard events (below), so the
      // system clipboard carries them between windows without a permission prompt [FILE-11].
      if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[cxv]$/i.test(e.key)) {
        if (e.key.toLowerCase() === "v") {
          pasteShift = e.shiftKey;
          // Some environments send no paste event; fall back to the last copy.
          pastePending = setTimeout(() => {
            pastePending = undefined;
            actions.clipboard.paste(undefined, pasteShift);
          }, 150);
        }
        return;
      }
      if (actions.handleKey(e)) e.preventDefault();
    };
    let pasteShift = false;
    let pastePending: ReturnType<typeof setTimeout> | undefined;
    const typingIn = (e: Event) => isTyping(e.target) || isTyping(document.activeElement);
    const onCopy = (e: ClipboardEvent) => {
      if (typingIn(e)) return;
      const text = actions.clipboard.copyText();
      if (!text) return;
      e.clipboardData?.setData("text/plain", text);
      e.preventDefault();
      if (e.type === "cut") actions.clipboard.remove();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (typingIn(e)) return;
      clearTimeout(pastePending);
      pastePending = undefined;
      const text = e.clipboardData?.getData("text/plain");
      if (actions.clipboard.paste(text || undefined, pasteShift)) e.preventDefault();
    };
    // No browser menu outside text fields (and selected text): the views and the parts tree
    // have their own, and elsewhere a right click does nothing [INPUT-06].
    const onContextMenu = (e: MouseEvent) => {
      if (isTyping(e.target) || window.getSelection()?.toString()) return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("paste", onPaste);
      clearTimeout(pastePending);
    };
  });

  return (
    <ActionsContext value={actions}>
      <Shell
        menubar={
          <div class="menubar-row">
            <MenuBar />
            <span class="doc-title" data-dirty={session.store.dirty() ? "true" : "false"}>
              {session.store.dirty() ? "• " : ""}
              {session.store.model().meta.title}
              <Show when={session.files.fileName()}>
                {(name) => <span class="doc-file"> — {name()}.mnwd</span>}
              </Show>
            </span>
          </div>
        }
        toolbar={<Toolbar />}
        left={<PartsTree />}
        center={<Viewports />}
        right={<PropertiesPane />}
        bottomTitle={<ProblemsTitle />}
        bottom={<ProblemsDrawer />}
        status={<StatusBar />}
      />
      <ContextMenu />
      <PieMenu />
      <DialogHost />
      <Toasts />
    </ActionsContext>
  );
}
