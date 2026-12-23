import { Match, Switch } from "solid-js";
import { BenchSpike } from "../spike/BenchSpike.tsx";
import { GeometrySpike } from "../spike/GeometrySpike.tsx";
import { ViewportSpike } from "../spike/ViewportSpike.tsx";
import { UpdateToast } from "./UpdateToast.tsx";
import { APP_NAME, APP_VERSION } from "./version.ts";

/** Phase 0 spikes are reachable with ?spike=<name>. */
const spike = new URLSearchParams(location.search).get("spike");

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
        <Match when={spike === "viewport"}>
          <ViewportSpike />
        </Match>
      </Switch>
      <UpdateToast />
    </>
  );
}
