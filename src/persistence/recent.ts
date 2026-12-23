/**
 * Recent files (design §15.4) [FILE-06]: file handles in IndexedDB, newest first, at most 20.
 * The same file opened again moves to the top rather than appearing twice.
 */

import { idbDelete, idbEntries, idbPut } from "./idb.ts";

export interface RecentFile {
  id: string;
  name: string;
  handle: FileSystemFileHandle;
  openedAt: number;
  title?: string;
}

export const MAX_RECENT = 20;

async function sameFile(a: FileSystemFileHandle, b: FileSystemFileHandle): Promise<boolean> {
  try {
    return await a.isSameEntry(b);
  } catch {
    return false;
  }
}

export async function listRecent(): Promise<RecentFile[]> {
  try {
    return (await idbEntries<RecentFile>("recent"))
      .map(([, r]) => r)
      .sort((a, b) => b.openedAt - a.openedAt);
  } catch {
    return [];
  }
}

export async function addRecent(handle: FileSystemFileHandle, title?: string): Promise<void> {
  const list = await listRecent();
  let id: string = crypto.randomUUID();
  for (const r of list)
    if (await sameFile(r.handle, handle)) {
      id = r.id;
      break;
    }
  await idbPut("recent", id, {
    id,
    name: handle.name,
    handle,
    openedAt: Date.now(),
    ...(title ? { title } : {}),
  } satisfies RecentFile);
  const after = await listRecent();
  for (const old of after.slice(MAX_RECENT)) await idbDelete("recent", old.id);
}

export const removeRecent = (id: string) => idbDelete("recent", id);

export async function clearRecent(): Promise<void> {
  for (const r of await listRecent()) await idbDelete("recent", r.id);
}
