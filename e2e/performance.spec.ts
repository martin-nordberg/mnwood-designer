import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

/**
 * The release performance pass [NFR-01, NFR-02, NFR-04] on bench-500 (500 parts with joinery),
 * in the app itself: open it, edit one part's length, orbit. The numbers are logged; the
 * budgets (design §18) are judged on the baseline machine with its GPU (E2E_GPU=1). The
 * assertions here are loose ceilings that catch a regression on any machine, CI included.
 */

if (process.env.E2E_GPU)
  test.use({
    launchOptions: { args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=gl-egl"] },
  });
test.use({ viewport: { width: 1280, height: 720 } });

const bench = readFileSync(new URL("../tests/fixtures/bench-500.mnwd", import.meta.url), "utf8");

test("bench-500: open, edit one part, orbit [NFR-01, NFR-02, NFR-04]", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?template=blank-in&e2e");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => !!(window as any).__mnwd?.session?.geometry);

  // Open: the model in, every part evaluated and in the scene.
  const open = await page.evaluate(async (text) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const h = (window as any).__mnwd;
    const t0 = performance.now();
    const model = JSON.parse(text).model;
    h.session.store.reset(model);
    await h.session.geometry.idle();
    const n = Object.keys(model.instances).length;
    while (h.scene.objects.size < n) await new Promise((r) => requestAnimationFrame(r));
    return { ms: performance.now() - t0, parts: n, stats: h.session.geometry.lastStats() };
  }, bench);

  // Edit: one part's length through the store, re-evaluated and redrawn.
  const edit = await page.evaluate(async () => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const h = (window as any).__mnwd;
    const m = h.session.store.current();
    const insts = Object.values(m.instances) as { id: string; defId: string }[];
    const inst = insts.find((i) => m.definitions[i.defId]?.kind === "board") as { id: string };
    h.session.selection.set([{ kind: "inst", id: inst.id }]);
    await new Promise((r) => requestAnimationFrame(r));
    return inst.id;
  });
  const length = page.locator(".shell-right").getByRole("textbox", { name: "Length", exact: true });
  await expect(length).toBeVisible();
  const before = Number.parseFloat(await length.inputValue());
  await length.fill(String(before + 1));
  const editMs = await page.evaluate(async () => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const h = (window as any).__mnwd;
    const t0 = performance.now();
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    // The command itself; then the interface's own updates, which run once this task ends.
    const handled = performance.now() - t0;
    await new Promise((r) => setTimeout(r, 0));
    const updated = performance.now() - t0;
    await h.session.geometry.idle();
    const evaluated = performance.now() - t0;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return {
      total: performance.now() - t0,
      handled,
      updated,
      evaluated,
      stats: h.session.geometry.lastStats(),
    };
  });

  // Orbit for two seconds, one step a frame, and count the frames drawn: once the edit's
  // follow-up work (collision limits, the overlap check) is done, as navigation is [NFR-01].
  await page.waitForTimeout(1000);
  const orbit = await page.evaluate(async () => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const r = (window as any).__mnwd.renderer;
    const vp =
      r.getViewports().find((v: { kind: string }) => v.kind === "iso") ?? r.getViewports()[0];
    const box = r.bounds();
    const pivot = box.getCenter(box.min.clone());
    let frames = 0;
    const t0 = performance.now();
    while (performance.now() - t0 < 2000) {
      r.orbit(vp, 0.01, 0, pivot);
      await new Promise((res) => requestAnimationFrame(res));
      frames++;
    }
    return { fps: (frames * 1000) / (performance.now() - t0) };
  });

  const renderer = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    return ext && gl ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "unknown";
  });
  console.log(
    [
      `renderer: ${renderer}`,
      `open ${open.parts} parts: ${open.ms.toFixed(0)} ms (${JSON.stringify(open.stats)})`,
      `edit ${edit}: ${editMs.total.toFixed(0)} ms (command ${editMs.handled.toFixed(0)} ms, interface updated at ${editMs.updated.toFixed(0)} ms, evaluated at ${editMs.evaluated.toFixed(0)} ms, worker ${JSON.stringify(editMs.stats)})`,
      `orbit: ${orbit.fps.toFixed(1)} fps`,
    ].join("\n"),
  );
  expect(open.parts).toBe(500);
  expect(errors).toEqual([]);
  // Ceilings, far above the budgets, for a software renderer on a shared runner.
  expect(open.ms).toBeLessThan(20_000);
  expect(editMs.total).toBeLessThan(2_000);
  expect(orbit.fps).toBeGreaterThan(2);
});
