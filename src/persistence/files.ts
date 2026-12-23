/**
 * File System Access API wrappers [FILE-01..05, FILE-12, NFR-21]. Chromium only (ARCH-01).
 */

import { EXTENSION, MEDIA_TYPE } from "../model/schema.ts";
import type { MnwdFile } from "../model/types.ts";
import { type DecodeResult, decodeFile, encodeFile } from "./codec.ts";

const PICKER_TYPES: FilePickerAcceptType[] = [
  { description: "Emmenwood Designer model", accept: { [MEDIA_TYPE]: [EXTENSION] } },
];

/** A model file open in this window. */
export interface OpenedFile {
  handle: FileSystemFileHandle;
  /** `lastModified` when opened or last saved, to detect changes made elsewhere [FILE-12]. */
  lastModified: number;
}

export type ReadResult =
  (DecodeResult & { ok: true; opened: OpenedFile; ms: number }) | (DecodeResult & { ok: false });

export function fileSystemAccessSupported(): boolean {
  return typeof window !== "undefined" && "showOpenFilePicker" in window;
}

/** Ask for a file; undefined when the user cancels. */
export async function pickFile(): Promise<FileSystemFileHandle | undefined> {
  try {
    const [handle] = await window.showOpenFilePicker({
      types: PICKER_TYPES,
      excludeAcceptAllOption: false,
      multiple: false,
    });
    return handle;
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return undefined;
    throw e;
  }
}

/** Make sure we may read (and optionally write) a handle that came from storage or a launch. */
export async function ensurePermission(
  handle: FileSystemFileHandle,
  write: boolean,
): Promise<boolean> {
  const mode: FileSystemPermissionMode = write ? "readwrite" : "read";
  if (typeof handle.queryPermission !== "function") return true; // engines without the permission API
  if ((await handle.queryPermission({ mode })) === "granted") return true;
  return (await handle.requestPermission({ mode })) === "granted";
}

export async function readHandle(handle: FileSystemFileHandle): Promise<ReadResult> {
  const t0 = performance.now();
  if (!(await ensurePermission(handle, false)))
    return { ok: false, message: "Permission to read the file was refused.", details: [] };
  const file = await handle.getFile();
  const result = await decodeFile(new Uint8Array(await file.arrayBuffer()));
  if (!result.ok) return result;
  return {
    ...result,
    opened: { handle, lastModified: file.lastModified },
    ms: performance.now() - t0,
  };
}

export type SaveResult =
  | { ok: true; opened: OpenedFile; bytes: number }
  | { ok: false; reason: "changed-on-disk" | "cancelled" | "denied" };

/**
 * Save over an open file. Chrome writes a swap file and swaps it in on close, so the save is
 * atomic [NFR-21]. If the file changed since it was opened, refuse unless `force` [FILE-12].
 */
export async function saveToHandle(
  opened: OpenedFile,
  model: MnwdFile,
  options: { compress: boolean; force?: boolean },
): Promise<SaveResult> {
  if (!(await ensurePermission(opened.handle, true))) return { ok: false, reason: "denied" };
  const current = await opened.handle.getFile();
  if (!options.force && current.lastModified !== opened.lastModified)
    return { ok: false, reason: "changed-on-disk" };
  const bytes = await encodeFile(model, options.compress);
  const writable = await opened.handle.createWritable();
  await writable.write(bytes as unknown as FileSystemWriteChunkType);
  await writable.close();
  const after = await opened.handle.getFile();
  return {
    ok: true,
    opened: { handle: opened.handle, lastModified: after.lastModified },
    bytes: bytes.length,
  };
}

/** Save As: ask for a new location, then save there. */
export async function saveAs(
  model: MnwdFile,
  suggestedName: string,
  compress: boolean,
): Promise<SaveResult> {
  let handle: FileSystemFileHandle;
  try {
    handle = await window.showSaveFilePicker({
      suggestedName: `${suggestedName}${EXTENSION}`,
      types: PICKER_TYPES,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError")
      return { ok: false, reason: "cancelled" };
    throw e;
  }
  const file = await handle.getFile();
  return saveToHandle({ handle, lastModified: file.lastModified }, model, {
    compress,
    force: true,
  });
}
