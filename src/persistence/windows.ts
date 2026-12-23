/**
 * One model per window [FILE-11, FILE-07]: handing a file to a new window through IndexedDB,
 * and receiving files the OS launched us with (manifest file_handlers + launchQueue).
 */

import { idbPut, idbTake } from "./idb.ts";

interface Handoff {
  handle: FileSystemFileHandle;
  created: number;
}

const HANDOFF_PARAM = "handoff";
const HANDOFF_MAX_AGE_MS = 60_000;

/** Store a handle under a one-time token and return the token. */
export async function putHandoff(handle: FileSystemFileHandle): Promise<string> {
  const token = crypto.randomUUID();
  await idbPut("handoff", token, { handle, created: Date.now() } satisfies Handoff);
  return token;
}

/** Open a new window that will load `handle`. */
export async function openInNewWindow(
  handle: FileSystemFileHandle,
  path = "/",
): Promise<Window | null> {
  const token = await putHandoff(handle);
  const url = new URL(path, location.origin);
  for (const [k, v] of new URLSearchParams(location.search))
    if (k === "spike" || k === "e2e") url.searchParams.set(k, v);
  url.searchParams.set(HANDOFF_PARAM, token);
  return window.open(url, "_blank");
}

/** The handle passed to this window, if any. The token is consumed and removed from the URL. */
export async function takeHandoff(): Promise<FileSystemFileHandle | undefined> {
  const url = new URL(location.href);
  const token = url.searchParams.get(HANDOFF_PARAM);
  if (!token) return undefined;
  url.searchParams.delete(HANDOFF_PARAM);
  history.replaceState(history.state, "", url);
  const h = await idbTake<Handoff>("handoff", token);
  if (!h || Date.now() - h.created > HANDOFF_MAX_AGE_MS) return undefined;
  return h.handle;
}

interface LaunchParams {
  files: readonly FileSystemHandle[];
}
interface LaunchQueue {
  setConsumer(consumer: (params: LaunchParams) => void): void;
}

/**
 * Files opened from the OS (double-click, "Open with"). With launch_handler navigate-new each
 * launch gets its own window, so one file per window; extra files go to new windows.
 */
export function onLaunchFiles(open: (handle: FileSystemFileHandle) => void): boolean {
  const queue = (window as unknown as { launchQueue?: LaunchQueue }).launchQueue;
  if (!queue) return false;
  queue.setConsumer((params) => {
    const files = params.files.filter((f): f is FileSystemFileHandle => f.kind === "file");
    const [first, ...rest] = files;
    if (first) open(first);
    for (const extra of rest) void openInNewWindow(extra);
  });
  return true;
}

export function launchQueueAvailable(): boolean {
  return "launchQueue" in window;
}
