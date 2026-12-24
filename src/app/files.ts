/**
 * The window's file (design §15.1) [FILE-01..05, FILE-12, NFR-21, NFR-22]: Open, Save and Save
 * As through the File System Access API; the dirty marker in the title and the unload prompt;
 * the changed-on-disk question before saving over a file; and errors that never leave half a
 * model loaded (a file is decoded, migrated and validated before the store is touched).
 */

import { type Accessor, createSignal } from "solid-js";
import { wrapFile } from "../model/factory.ts";
import { EXTENSION } from "../model/schema.ts";
import type { Model } from "../model/types.ts";
import {
  ensurePermission,
  fileSystemAccessSupported,
  type OpenedFile,
  pickFile,
  readHandle,
  type SaveResult,
  saveAs as saveAsPicker,
  saveToHandle,
} from "../persistence/files.ts";
import {
  addRecent,
  clearRecent,
  listRecent,
  type RecentFile,
  removeRecent,
} from "../persistence/recent.ts";
import { openInNewWindow, takeHandoff } from "../persistence/windows.ts";
import type { Session } from "./session.ts";

export interface FileOps {
  /** The file this window's model came from or was last saved to. */
  opened: Accessor<OpenedFile | undefined>;
  /** The file's name without the extension, if any. */
  fileName: Accessor<string | undefined>;
  open(): Promise<void>;
  /** Load a handle (from Open, a launch or another window) into this window. */
  openHandle(handle: FileSystemFileHandle): Promise<boolean>;
  /**
   * Open a handle where it belongs: here if this window is pristine, otherwise in a new window
   * (one model per window) [FILE-11].
   */
  openSomewhere(handle: FileSystemFileHandle): Promise<void>;
  /** Load the file handed to this window by another one, if any. */
  adoptHandoff(): Promise<void>;
  /** Take a recovered model as unsaved work, with the file it came from, if any. */
  adopt(model: Model, file?: OpenedFile): void;
  /** Recent files, newest first [FILE-06]; reloaded after each open or save. */
  recent: Accessor<RecentFile[]>;
  refreshRecent(): Promise<void>;
  openRecent(entry: RecentFile): Promise<void>;
  clearRecent(): Promise<void>;
  /** An empty model, or a template's [LIB-01], in a new window. */
  newWindow(template?: string): void;
  save(): Promise<boolean>;
  saveAs(): Promise<boolean>;
  /** True when this window holds a new, untouched model, so a file can replace it. */
  isPristine(): boolean;
}

/** A model nobody has worked on: no parts, nothing to undo, never saved. */
export function isPristineModel(model: Model, dirty: boolean, saved: boolean): boolean {
  return (
    !dirty &&
    !saved &&
    Object.keys(model.instances).length === 0 &&
    Object.keys(model.definitions).length === 0
  );
}

const stripExt = (name: string) =>
  name.toLowerCase().endsWith(EXTENSION) ? name.slice(0, -EXTENSION.length) : name;

export function createFileOps(session: Session): FileOps {
  const { store, dialogs, ui } = session;
  const [opened, setOpened] = createSignal<OpenedFile | undefined>(undefined, { ownedWrite: true });
  const fileName = () => {
    const o = opened();
    return o ? stripExt(o.handle.name) : undefined;
  };

  const showError = (title: string, message: string, details: string[] = []) =>
    dialogs.ask({
      title,
      message: details.length ? `${message}\n\n${details.slice(0, 8).join("\n")}` : message,
      buttons: [{ label: "OK", value: "ok", primary: true }],
      dismissValue: "ok",
    });

  const unsupported = () =>
    showError(
      "Files aren't available",
      "This browser can't open or save files. Use a current version of Chrome or Edge.",
    );

  const isPristine = () => isPristineModel(store.current(), store.dirty(), !!opened());

  const openHandle = async (handle: FileSystemFileHandle): Promise<boolean> => {
    let result: Awaited<ReturnType<typeof readHandle>>;
    try {
      result = await readHandle(handle);
    } catch (e) {
      await showError(`Couldn't open ${handle.name}`, "The file couldn't be read.", [String(e)]);
      return false;
    }
    if (!result.ok) {
      await showError(`Couldn't open ${handle.name}`, result.message, result.details);
      return false;
    }
    // Only now, with a complete and valid model, does the window change [NFR-22].
    session.selection.clear();
    store.reset(result.file.model);
    setOpened(result.opened);
    void addRecent(handle, result.file.model.meta.title).then(bumpRecent);
    if (result.migratedFrom !== undefined)
      ui.notify(`${handle.name} was upgraded from an older version; saving keeps the upgrade.`);
    return true;
  };

  const open = async () => {
    if (!fileSystemAccessSupported()) return void (await unsupported());
    let handle: FileSystemFileHandle | undefined;
    try {
      handle = await pickFile();
    } catch (e) {
      return void (await showError("Couldn't open a file", "The file picker failed.", [String(e)]));
    }
    if (handle) await openSomewhere(handle);
  };

  const openSomewhere = async (handle: FileSystemFileHandle) => {
    if (isPristine()) return void (await openHandle(handle));
    const win = await openInNewWindow(handle).catch(() => null);
    if (win) return;
    // Pop-ups blocked: offer this window instead, keeping unsaved work safe.
    const answer = await dialogs.ask({
      title: "Open in this window?",
      message: `A new window couldn't be opened for ${handle.name}.${
        store.dirty() ? ` “${store.current().meta.title}” has changes that haven't been saved.` : ""
      }`,
      buttons: [
        ...(store.dirty() ? [{ label: "Save, then open", value: "save", primary: true }] : []),
        {
          label: store.dirty() ? "Discard and open" : "Open here",
          value: "here",
          danger: store.dirty(),
          primary: !store.dirty(),
        },
        { label: "Cancel", value: "cancel" },
      ],
      dismissValue: "cancel",
    });
    if (answer === "cancel") return;
    if (answer === "save" && !(await save())) return;
    await openHandle(handle);
  };

  const adoptHandoff = async () => {
    const handle = await takeHandoff().catch(() => undefined);
    if (handle) await openHandle(handle);
  };

  const [recent, setRecent] = createSignal<RecentFile[]>([], { ownedWrite: true });
  const refreshRecent = async () => {
    setRecent(await listRecent());
  };
  const bumpRecent = () => void refreshRecent();
  const openRecent = async (entry: RecentFile) => {
    let ok = false;
    try {
      ok = await ensurePermission(entry.handle, false);
      if (ok) await entry.handle.getFile();
    } catch {
      const answer = await dialogs.ask({
        title: `Couldn't find ${entry.name}`,
        message: "The file was moved, renamed or deleted.",
        buttons: [
          { label: "Remove from the list", value: "remove", primary: true },
          { label: "Keep it", value: "keep" },
        ],
        dismissValue: "keep",
      });
      if (answer === "remove") await removeRecent(entry.id).then(bumpRecent);
      return;
    }
    if (!ok)
      return void (await showError(
        `Couldn't open ${entry.name}`,
        "Permission to read the file was refused.",
      ));
    await openSomewhere(entry.handle);
  };
  const clearRecentFiles = async () => {
    await clearRecent();
    await refreshRecent();
  };

  const adopt = (model: Model, file?: OpenedFile) => {
    session.selection.clear();
    store.reset(model, { dirty: true });
    setOpened(file);
  };

  const newWindow = (template?: string) => {
    const url = new URL("/", location.origin);
    if (template) url.searchParams.set("template", template);
    for (const [k, v] of new URLSearchParams(location.search))
      if (k === "e2e") url.searchParams.set(k, v);
    window.open(url, "_blank");
  };

  const finish = (r: SaveResult & { ok: true }) => {
    setOpened(r.opened);
    void addRecent(r.opened.handle, store.current().meta.title).then(bumpRecent);
    store.markSaved();
    ui.notify(`Saved ${r.opened.handle.name}`);
    return true;
  };

  const saveAs = async (): Promise<boolean> => {
    if (!fileSystemAccessSupported()) {
      await unsupported();
      return false;
    }
    const m = store.current();
    try {
      const r = await saveAsPicker(
        wrapFile(m),
        fileName() ?? m.meta.title,
        m.settings.compressOnSave,
      );
      if (r.ok) return finish(r);
      if (r.reason === "denied")
        await showError("Couldn't save", "Permission to write the file was refused.");
      return false;
    } catch (e) {
      await showError("Couldn't save", "The file couldn't be written; the model is unchanged.", [
        String(e),
      ]);
      return false;
    }
  };

  const save = async (): Promise<boolean> => {
    const o = opened();
    if (!o) return saveAs();
    const m = store.current();
    try {
      let r = await saveToHandle(o, wrapFile(m), { compress: m.settings.compressOnSave });
      if (!r.ok && r.reason === "changed-on-disk") {
        const answer = await dialogs.ask({
          title: "The file changed on disk",
          message: `${o.handle.name} was changed by another program since it was opened here. Saving will replace those changes.`,
          buttons: [
            { label: "Replace it", value: "replace", danger: true },
            { label: "Save As…", value: "saveAs", primary: true },
            { label: "Cancel", value: "cancel" },
          ],
          dismissValue: "cancel",
        });
        if (answer === "cancel") return false;
        if (answer === "saveAs") return saveAs();
        r = await saveToHandle(o, wrapFile(m), {
          compress: m.settings.compressOnSave,
          force: true,
        });
      }
      if (r.ok) return finish(r);
      if (r.reason === "denied")
        await showError("Couldn't save", "Permission to write the file was refused.");
      return false;
    } catch (e) {
      await showError("Couldn't save", "The file couldn't be written; the model is unchanged.", [
        String(e),
      ]);
      return false;
    }
  };

  return {
    opened,
    fileName,
    open,
    openHandle,
    openSomewhere,
    adoptHandoff,
    adopt,
    recent,
    refreshRecent,
    openRecent,
    clearRecent: clearRecentFiles,
    newWindow,
    save,
    saveAs,
    isPristine,
  };
}

/** The window title: a dot while there are unsaved changes [FILE-05]. */
export function windowTitle(title: string, dirty: boolean): string {
  return `${dirty ? "• " : ""}${title} — Emmenwood Designer`;
}
