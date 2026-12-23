import { createSignal, Match, Switch } from "solid-js";
import { onLaunchFiles } from "../persistence/windows.ts";
import { BenchSpike } from "../spike/BenchSpike.tsx";
import { FileSpike } from "../spike/FileSpike.tsx";
import { GeometrySpike } from "../spike/GeometrySpike.tsx";
import { MeasureSpike } from "../spike/MeasureSpike.tsx";
import { ViewportSpike } from "../spike/ViewportSpike.tsx";
import { Workbench } from "../ui/Workbench.tsx";
import { type Session, SessionContext } from "./session.ts";
import { UpdateToast } from "./UpdateToast.tsx";

/** Phase 0 spikes are reachable with ?spike=<name>. */
const spike = new URLSearchParams(location.search).get("spike");

/** A .mnwd file the OS opened this window with [FILE-07]. Registered once, at startup. */
const [launched, setLaunched] = createSignal<FileSystemFileHandle>();
onLaunchFiles((handle) => setLaunched(() => handle));

export function App(props: { session: Session }) {
  return (
    <>
      <Switch
        fallback={
          <SessionContext value={props.session}>
            <Workbench />
          </SessionContext>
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
        <Match when={spike === "measure"}>
          <MeasureSpike />
        </Match>
        <Match when={spike === "viewport"}>
          <ViewportSpike />
        </Match>
      </Switch>
      <UpdateToast />
    </>
  );
}
