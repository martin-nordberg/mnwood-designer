import { createSignal, Match, Switch } from "solid-js";
import { onLaunchFiles } from "../persistence/windows.ts";
import { BenchSpike } from "../spike/BenchSpike.tsx";
import { FileSpike } from "../spike/FileSpike.tsx";
import { GeometrySpike } from "../spike/GeometrySpike.tsx";
import { ViewportSpike } from "../spike/ViewportSpike.tsx";
import { UpdateToast } from "./UpdateToast.tsx";
import { APP_NAME, APP_VERSION } from "./version.ts";

/** Phase 0 spikes are reachable with ?spike=<name>. */
const spike = new URLSearchParams(location.search).get("spike");

/** A .mnwd file the OS opened this window with [FILE-07]. Registered once, at startup. */
const [launched, setLaunched] = createSignal<FileSystemFileHandle>();
onLaunchFiles((handle) => setLaunched(() => handle));

export function App() {
  return (
    <>
      <Switch
        fallback={
          <main class="placeholder">
            <h1>{APP_NAME}</h1>
            <p>Woodworking design for cabinetmakers. Under construction.</p>
            <p class="version">v{APP_VERSION}</p>
          </main>
        }
      >
        <Match when={spike === "geometry"}>
          <GeometrySpike />
        </Match>
        <Match when={spike === "bench"}>
          <BenchSpike />
        </Match>
        <Match when={spike === "file" || launched()}>
          <FileSpike launched={launched()} />
        </Match>
        <Match when={spike === "viewport"}>
          <ViewportSpike />
        </Match>
      </Switch>
      <UpdateToast />
    </>
  );
}
