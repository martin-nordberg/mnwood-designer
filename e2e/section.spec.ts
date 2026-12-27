import { expect, type Page, test } from "@playwright/test";

// Section planes [VIEW-09] (design §10.8): the view cube's Section commands, Shift+S, the badge.

test.use({ viewport: { width: 1400, height: 900 } });

interface Section {
  normal: number[];
  point: number[];
  on: boolean;
  ghost: boolean;
  scope?: string[];
  ref?: { instId: string; face: string; offset: number };
}
interface ViewState {
  views: { kind: string; section?: Section }[];
}

const state = (page: Page): Promise<ViewState> =>
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  page.evaluate(() => (window as any).__mnwd.renderer.viewState());

const isoIndex = async (page: Page) =>
  (await state(page)).views.findIndex((v) => v.kind === "iso" || v.kind === "free");

/** The iso view of the quad layout. */
const iso = (page: Page) =>
  page.locator('.viewport-frame[data-view="iso"], .viewport-frame[data-view="free"]');

async function cubeMenu(page: Page) {
  await iso(page).locator(".view-cube .view-cube-face").last().click({ button: "right" });
  return page.getByRole("menu", { name: "Context menu" });
}

/** Two frames, so what changed is drawn. */
const frames = (page: Page) =>
  page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))),
  );

/** The canvas pixel (CSS px) where the top of the model's middle shows in the iso view. */
const topPoint = (page: Page) =>
  page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const r = (window as any).__mnwd.renderer;
    const vp = r.getViewports().find((v: { kind: string }) => v.kind === "iso");
    const b = r.bounds();
    const c = b.getCenter(b.min.clone());
    c.z = b.max.z - 0.05;
    return r.toScreen(vp, c);
  });

const pixel = (page: Page, p: { x: number; y: number }) =>
  page.evaluate(({ x, y }) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const r = (window as any).__mnwd.renderer.renderer;
    const gl = r.getContext() as WebGL2RenderingContext;
    const k = r.getPixelRatio();
    const out = new Uint8Array(4);
    gl.readPixels(
      Math.round(x * k),
      Math.round(gl.drawingBufferHeight - y * k),
      1,
      1,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      out,
    );
    return [...out.slice(0, 3)];
  }, p);

test.beforeEach(async ({ page }) => {
  await page.goto("/?e2e&demo=table");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => ((window as any).__mnwd?.scene?.objects.size ?? 0) > 0);
  await page.waitForFunction(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    () => !(window as any).__mnwd.session.geometry?.evaluating(),
  );
});

test("Cut along Z cuts the iso view only; Shift+S turns it off and on; × removes it", async ({
  page,
}) => {
  const id = await isoIndex(page);
  const at = await topPoint(page);
  await frames(page);
  const whole = await pixel(page, at);

  let menu = await cubeMenu(page);
  await expect(menu.getByText("Section", { exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Flip" })).toHaveCount(0);
  await menu.getByRole("menuitem", { name: "Cut along Z" }).click();

  let s = await state(page);
  const section = s.views[id]?.section;
  // The iso view looks down, so the top half is cut away.
  expect(section?.normal).toEqual([0, 0, 1]);
  expect(section?.on).toBe(true);
  expect(s.views.filter((v) => v.section).length).toBe(1);
  const badge = iso(page).locator(".section-badge");
  await expect(badge).toContainText("Section · Z = ");
  await frames(page);
  expect(await pixel(page, at)).not.toEqual(whole);

  // The menu now offers the plane's options.
  menu = await cubeMenu(page);
  await expect(menu.getByRole("menuitemcheckbox", { name: /On/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  // Nothing is selected, so "Selected parts only" can't be chosen.
  await expect(menu.getByRole("menuitemcheckbox", { name: /Selected parts only/ })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await page.keyboard.press("Escape");

  // Shift+S: off (the plane is kept), then on again.
  await page.keyboard.press("Shift+S");
  await expect(badge).toHaveAttribute("data-section", "off");
  await expect(badge).toContainText("(off)");
  await frames(page);
  expect(await pixel(page, at)).toEqual(whole);
  await page.keyboard.press("Shift+S");
  await expect(badge).toHaveAttribute("data-section", "on");
  s = await state(page);
  expect(s.views[id]?.section?.point).toEqual(section?.point);

  await badge.getByRole("button", { name: "Remove the section" }).click();
  await expect(badge).toHaveCount(0);
  expect((await state(page)).views[id]?.section).toBeUndefined();
  await frames(page);
  expect(await pixel(page, at)).toEqual(whole);
});

test("Flip, Show removed side and Selected parts only change the plane", async ({ page }) => {
  const id = await isoIndex(page);
  let menu = await cubeMenu(page);
  await menu.getByRole("menuitem", { name: "Cut along X" }).click();
  const first = (await state(page)).views[id]?.section;

  menu = await cubeMenu(page);
  await menu.getByRole("menuitem", { name: "Flip" }).click();
  let s = (await state(page)).views[id]?.section;
  expect(s?.normal).toEqual(first?.normal.map((c) => -c + 0));
  expect(s?.point).toEqual(first?.point);

  menu = await cubeMenu(page);
  await menu.getByRole("menuitemcheckbox", { name: /Show removed side/ }).click();
  expect((await state(page)).views[id]?.section?.ghost).toBe(true);

  // With a part selected, "Selected parts only" cuts just that part.
  const leg = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const { session } = (window as any).__mnwd;
    const ids = Object.keys(session.store.current().instances);
    session.selection.set([{ kind: "inst", id: ids[0] }]);
    return ids[0] as string;
  });
  menu = await cubeMenu(page);
  await menu.getByRole("menuitemcheckbox", { name: /Selected parts only/ }).click();
  s = (await state(page)).views[id]?.section;
  expect(s?.scope).toEqual([leg]);
  // Parts outside the scope are drawn whole in that view.
  await frames(page);
  const clipped = await page.evaluate((inst) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const { scene } = (window as any).__mnwd;
    const counts = { in: 0, out: 0 };
    for (const [k, o] of scene.objects)
      if (k === inst) counts.in += o.material.clippingPlanes ? 1 : 0;
      else counts.out += o.material.clippingPlanes ? 1 : 0;
    return counts;
  }, leg);
  // The last view drawn decides; with the iso drawn last both hold, else every part is clipped.
  expect(clipped.in).toBe(1);

  menu = await cubeMenu(page);
  await menu.getByRole("menuitemcheckbox", { name: /Selected parts only/ }).click();
  expect((await state(page)).views[id]?.section?.scope).toBeUndefined();
});

test("the View menu's Section on/off is enabled only with a section", async ({ page }) => {
  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  const item = page.getByRole("menuitemcheckbox", { name: /Section on\/off/ });
  await expect(item).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");
  const menu = await cubeMenu(page);
  await menu.getByRole("menuitem", { name: "Cut along Y" }).click();
  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  await expect(item).not.toHaveAttribute("aria-disabled", "true");
  await item.click();
  await expect(iso(page).locator(".section-badge")).toHaveAttribute("data-section", "off");
});

test("cut faces fill the cut and pick their part; what's cut away can't be picked", async ({
  page,
}) => {
  const id = await isoIndex(page);
  const at = await topPoint(page);
  const pickAt = (p: { x: number; y: number }) =>
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    page.evaluate(({ x, y }) => (window as any).__mnwd.picker.pick(x, y)?.instId ?? null, p);
  const top = await pickAt(at);
  expect(top).not.toBeNull();

  const menu = await cubeMenu(page);
  await menu.getByRole("menuitem", { name: "Cut along Z" }).click();
  await page.waitForFunction(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    (i) => (window as any).__mnwd.caps.meshes(i).length > 0,
    id,
  );
  // The plane is at the table's mid-height: only the legs reach it.
  interface CapInfo {
    inst: string;
    name: string;
    z: number;
    screen: { x: number; y: number };
  }
  const caps: CapInfo[] = await page.evaluate((i) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const { caps, renderer, session } = (window as any).__mnwd;
    const vp = renderer.getViewports()[i];
    const model = session.store.current();
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return caps.meshes(i).map((m: any) => {
      m.geometry.computeBoundingSphere();
      const c = m.geometry.boundingSphere.center;
      return {
        inst: m.userData.instId as string,
        name: model.instances[m.userData.instId].name as string,
        z: c.z as number,
        screen: renderer.toScreen(vp, c) as { x: number; y: number },
      };
    });
  }, id);
  expect(caps.length).toBe(4);
  expect(caps.every((c) => /Leg/.test(c.name))).toBe(true);
  const section = (await state(page)).views[id]?.section;
  for (const c of caps) expect(c.z).toBeCloseTo(section?.point[2] ?? 0, 3);

  // A cut face picks its leg; the top, cut away, can't be picked.
  await frames(page);
  const leg = caps[0];
  if (!leg) throw new Error("no cap");
  expect(await pickAt(leg.screen)).toBe(leg.inst);
  expect(await pickAt(at)).not.toBe(top);

  // Turned off, the caps go and the top can be picked again.
  await page.keyboard.press("Shift+S");
  await expect
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    .poll(() => page.evaluate((i) => (window as any).__mnwd.caps.meshes(i).length, id))
    .toBe(0);
  expect(await pickAt(at)).toBe(top);
});
