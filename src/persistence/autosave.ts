/**
 * Autosave storage (design §15.3) [FILE-08, NFR-20]: the model in OPFS at
 * `autosave/<sessionId>.json`, a small record (title, time, the original file) in IndexedDB, and
 * a Web Lock `session:<id>` held for as long as the window is open. An autosave whose lock no
 * one holds belongs to a window that crashed or was killed.
 */

import type { MnwdFile } from "../model/types.ts";
import { decodeFile, encodeFile } from "./codec.ts";
import { idbDelete, idbEntries, idbGet, idbPut } from "./idb.ts";

export interface AutosaveRecord {
  id: string;
  title: string;
  savedAt: number;
  parts: number;
  file?: { handle: FileSystemFileHandle; lastModified: number };
}

const DIR = "autosave";
const lockName = (id: string) => `session:${id}`;

export function autosaveSupported(): boolean {
  return typeof navigator !== "undefined" && !!navigator.storage?.getDirectory && !!navigator.locks;
}

async function dir(): Promise<FileSystemDirectoryHandle> {
  return (await navigator.storage.getDirectory()).getDirectoryHandle(DIR, { create: true });
}

/** Hold this session's lock until the window goes away. Resolves once it's held. */
export function holdSessionLock(id: string): Promise<boolean> {
  return new Promise((resolve) => {
    void navigator.locks
      .request(lockName(id), { ifAvailable: true }, (lock) => {
        resolve(!!lock);
        // Never settles: the lock is released when the window closes or crashes.
        return lock ? new Promise<void>(() => {}) : undefined;
      })
      .catch(() => resolve(false));
  });
}

export async function writeAutosave(record: AutosaveRecord, file: MnwdFile): Promise<void> {
  const bytes = await encodeFile(file, false);
  const handle = await (await dir()).getFileHandle(`${record.id}.json`, { create: true });
  const w = await handle.createWritable();
  await w.write(bytes as unknown as FileSystemWriteChunkType);
  await w.close();
  await idbPut("autosave", record.id, record);
}

export async function deleteAutosave(id: string): Promise<void> {
  await (await dir()).removeEntry(`${id}.json`).catch(() => undefined);
  await idbDelete("autosave", id).catch(() => undefined);
}

export async function readAutosave(id: string) {
  try {
    const f = await (await (await dir()).getFileHandle(`${id}.json`)).getFile();
    return await decodeFile(new Uint8Array(await f.arrayBuffer()));
  } catch (e) {
    return { ok: false as const, message: "The autosave couldn't be read.", details: [String(e)] };
  }
}

export const autosaveRecord = (id: string) => idbGet<AutosaveRecord>("autosave", id);

/** Autosaves whose window is gone (no one holds their lock), newest first. */
export async function orphanedAutosaves(): Promise<AutosaveRecord[]> {
  const held = new Set(
    ((await navigator.locks.query()).held ?? []).map((l) => l.name).filter(Boolean),
  );
  const records = await idbEntries<AutosaveRecord>("autosave");
  const names = new Set<string>();
  for await (const name of (await dir()).keys()) names.add(name);
  const out: AutosaveRecord[] = [];
  for (const [id, r] of records) {
    if (held.has(lockName(id))) continue;
    if (!names.has(`${id}.json`)) {
      await idbDelete("autosave", id); // a record without its model is useless
      continue;
    }
    out.push(r);
  }
  return out.sort((a, b) => b.savedAt - a.savedAt);
}
