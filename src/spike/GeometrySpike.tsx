import { createMemo, For, Loading, Show } from "solid-js";
import { geometryWorker } from "../worker/client.ts";

/** Phase 0 task 0.5: run the leg-corner spike in the geometry worker and list the checks. */
export function GeometrySpike() {
  const run = createMemo(() => geometryWorker().legCorner());

  return (
    <section class="spike">
      <h1>Geometry spike: leg corner</h1>
      <Loading fallback={<p>Loading manifold-3d…</p>}>
        <Show when={run()}>
          {(r) => (
            <>
              <p data-testid="summary">
                {r().checks.every((c) => c.pass) ? "All checks passed" : "Some checks failed"} ·{" "}
                {r().checks.filter((c) => c.pass).length}/{r().checks.length}
              </p>
              <table>
                <tbody>
                  <For each={r().checks}>
                    {(c) => (
                      <tr class={{ fail: !c.pass }}>
                        <td>{c.pass ? "✓" : "✗"}</td>
                        <td>{c.name}</td>
                        <td>{c.detail}</td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
              <p data-testid="timings">
                WASM init {r().initMs.toFixed(1)} ms · aprons {r().timingsMs.aprons?.toFixed(1)} ms
                · leg {r().timingsMs.leg?.toFixed(1)} ms · triangles{" "}
                {r().parts.reduce((n, p) => n + p.mesh.indices.length / 3, 0)}
              </p>
            </>
          )}
        </Show>
      </Loading>
    </section>
  );
}
