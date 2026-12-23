import * as Comlink from "comlink";
import type { GeometryWorkerApi } from "./geometry.worker.ts";

let remote: Comlink.Remote<GeometryWorkerApi> | undefined;

/** The window's geometry worker, created on first use. */
export function geometryWorker(): Comlink.Remote<GeometryWorkerApi> {
  remote ??= Comlink.wrap<GeometryWorkerApi>(
    new Worker(new URL("./geometry.worker.ts", import.meta.url), {
      type: "module",
      name: "geometry",
    }),
  );
  return remote;
}
