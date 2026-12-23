import { Show } from "solid-js";
import {
  applyUpdate,
  dismissOfflineReady,
  dismissUpdate,
  offlineReady,
  updateReady,
} from "./pwa.ts";

/** Toast offering to reload when a new version is ready [ARCH-07]. */
export function UpdateToast() {
  return (
    <>
      <Show when={updateReady()}>
        <div class="toast" role="status">
          <span>A new version of Emmenwood Designer is ready.</span>
          <button type="button" class="primary" onClick={() => applyUpdate()}>
            Reload to update
          </button>
          <button type="button" onClick={() => dismissUpdate()}>
            Later
          </button>
        </div>
      </Show>
      <Show when={offlineReady() && !updateReady()}>
        <div class="toast" role="status">
          <span>Ready to work offline.</span>
          <button type="button" onClick={() => dismissOfflineReady()}>
            OK
          </button>
        </div>
      </Show>
    </>
  );
}
