import { registerSW } from "virtual:pwa-register";
import { createSignal } from "solid-js";

/** True when a new version has been downloaded and is waiting to activate. */
const [updateReady, setUpdateReady] = createSignal(false);
/** True once the app shell is cached for offline use. */
const [offlineReady, setOfflineReady] = createSignal(false);

let updateServiceWorker: ((reload?: boolean) => Promise<void>) | undefined;

/** Register the service worker. Call once at startup. */
export function startPwa(): void {
  if (!("serviceWorker" in navigator)) return;
  updateServiceWorker = registerSW({
    onNeedRefresh: () => setUpdateReady(true),
    onOfflineReady: () => setOfflineReady(true),
  });
}

/** Activate the waiting version and reload the window. */
export function applyUpdate(): void {
  void updateServiceWorker?.(true);
}

export function dismissUpdate(): void {
  setUpdateReady(false);
}

export function dismissOfflineReady(): void {
  setOfflineReady(false);
}

export { offlineReady, updateReady };
