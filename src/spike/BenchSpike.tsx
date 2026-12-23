import { createSignal, onCleanup, onSettled, Show } from "solid-js";
import { Matrix4 } from "three";
import { attachNavigation } from "../input/navigation.ts";
import { type Layout, ViewportHost } from "../render/viewportHost.ts";
import { generateBench } from "../spike/bench/model.ts";
import { geometryWorker } from "../worker/client.ts";
import type { BenchResult } from "../worker/geometry.worker.ts";

const colorFor = (name: string) =>
  name.startsWith("Leg")
    ? "#9c7650"
    : name.includes("apron")
      ? "#b8926a"
      : name.startsWith("Top")
        ? "#d2ad84"
        : "#c9b38f";

const nextFrame = () => new Promise<number>((r) => requestAnimationFrame(r));
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const pct = (xs: number[], p: number) =>
  [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))] ?? 0;

/** Phase 0 task 0.7: bench-500 load, orbit frame rate and edit latency (design §18). */
export function BenchSpike() {
  const [lines, setLines] = createSignal<string[]>([]);
  const [busy, setBusy] = createSignal(true);
  const log = (s: string) => setLines((l) => [...l, s]);
  let host: ViewportHost | undefined;
  let container: HTMLDivElement | undefined;
  let canvas: HTMLCanvasElement | undefined;
  const file = generateBench();
  const names = new Map(Object.values(file.model.instances).map((i) => [i.id, i.name]));
  const meshes = new Map<
    string,
    { positions: Float32Array; indices: Uint32Array; tags: Uint16Array }
  >();

  const absorb = (r: BenchResult) => {
    for (const [key, m] of Object.entries(r.meshes)) meshes.set(key, m);
  };

  const load = async (useCache: boolean) => {
    const h = host;
    if (!h) return;
    setBusy(true);
    const t0 = performance.now();
    const r = await geometryWorker().benchLoad(file.model, useCache);
    const t1 = performance.now();
    absorb(r);
    h.setParts(
      r.results.map((x) => {
        const m = meshes.get(x.key);
        if (!m) throw new Error(`missing mesh ${x.key}`);
        const name = names.get(x.instId) ?? x.instId;
        return {
          id: x.instId,
          name,
          positions: m.positions,
          indices: m.indices,
          tags: m.tags,
          color: colorFor(name),
          matrix: new Matrix4().fromArray(x.matrix),
        };
      }),
    );
    await nextFrame();
    await nextFrame();
    const t2 = performance.now();
    log(
      `Load ${useCache ? "(key cache)" : "(no cache, every instance)"}: worker ${r.stats.ms.toFixed(0)} ms for ` +
        `${r.stats.evaluated} evaluations, ${r.stats.uniqueKeys} distinct solids · round trip ${(t1 - t0).toFixed(0)} ms · ` +
        `to first frame ${(t2 - t0).toFixed(0)} ms`,
    );
    setBusy(false);
  };

  const orbitTest = async () => {
    const h = host;
    if (!h) return;
    setBusy(true);
    const vp =
      h.getViewports().find((v) => v.kind === "iso" || v.kind === "free") ?? h.getViewports()[0];
    if (!vp) return;
    const frames: number[] = [];
    let last = await nextFrame();
    const end = last + 5000;
    while (last < end) {
      h.orbit(vp, 0.02, 0);
      const now = await nextFrame();
      frames.push(now - last);
      last = now;
    }
    const fps = (frames.length * 1000) / frames.reduce((a, b) => a + b, 0);
    log(
      `Orbit 5 s (${h.getLayout()} layout): ${fps.toFixed(1)} fps · median frame ${median(frames).toFixed(1)} ms · ` +
        `95th ${pct(frames, 0.95).toFixed(1)} ms · worst ${Math.max(...frames).toFixed(1)} ms`,
    );
    setBusy(false);
  };

  const editTest = async () => {
    const h = host;
    if (!h) return;
    setBusy(true);
    const aprons = Object.values(file.model.instances).filter((i) => i.name === "Front apron");
    const times: number[] = [];
    const worker: number[] = [];
    for (let n = 0; n < 20; n++) {
      const apron = aprons[n % aprons.length];
      if (!apron) break;
      const t0 = performance.now();
      const r = await geometryWorker().benchEdit(apron.id, n % 2 ? -0.25 : 0.25);
      absorb(r);
      for (const x of r.results) {
        const m = meshes.get(x.key);
        if (m) h.replaceGeometry(x.instId, m.positions, m.indices, m.tags);
      }
      await nextFrame();
      times.push(performance.now() - t0);
      worker.push(r.stats.ms);
    }
    h.collectGeometry();
    log(
      `Edit one apron ×20 (apron + 2 legs): to next frame median ${median(times).toFixed(1)} ms, ` +
        `worst ${Math.max(...times).toFixed(1)} ms · worker median ${median(worker).toFixed(1)} ms`,
    );
    setBusy(false);
  };

  onSettled(() => {
    if (!container || !canvas) return;
    const h = new ViewportHost(canvas, container);
    host = h;
    h.onStats = () => {};
    const detach = attachNavigation(h);
    void load(true).then(() => container?.setAttribute("data-ready", "true"));
    onCleanup(() => {
      detach();
      h.dispose();
    });
  });

  const layout = (l: Layout) => host?.setLayout(l);

  return (
    <div class="viewport-spike">
      <div class="toolbar">
        <button type="button" disabled={busy()} onClick={() => void orbitTest()}>
          Orbit test
        </button>
        <button type="button" disabled={busy()} onClick={() => void editTest()}>
          Edit test
        </button>
        <button type="button" disabled={busy()} onClick={() => void load(false)}>
          Re-evaluate all
        </button>
        <button type="button" onClick={() => layout("single")}>
          Single
        </button>
        <button type="button" onClick={() => layout("quad")}>
          Four views
        </button>
        <span class="hint">bench-500: 500 boards, 288 mortise-and-tenon joints</span>
      </div>
      <div class="viewport-area" ref={(el) => (container = el)}>
        <canvas ref={(el) => (canvas = el)} />
      </div>
      <div class="bench-log" data-testid="bench-log">
        <Show when={lines().length} fallback={<span>Loading…</span>}>
          {lines().map((l) => (
            <div>{l}</div>
          ))}
        </Show>
      </div>
    </div>
  );
}
