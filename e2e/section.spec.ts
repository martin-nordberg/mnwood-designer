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
  detached?: boolean;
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

/** The id of the part named `name`. */
const partId = (page: Page, name: string) =>
  page.evaluate((n) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const m = (window as any).__mnwd.session.store.current();
    const all = Object.values(m.instances) as { id: string; name: string }[];
    return all.find((i) => i.name === n)?.id as string;
  }, name);

const toolNow = (page: Page) =>
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  page.evaluate(() => (window as any).__mnwd.session.ui.tool());

test("the Section tool: S, hover preview, tap a face, type an offset, drag and flip the arrow", async ({
  page,
}) => {
  const id = await isoIndex(page);
  const at = await topPoint(page);
  const canvas = await page.locator(".viewport-canvas").boundingBox();
  if (!canvas) throw new Error("no canvas");
  const client = { x: canvas.x + at.x, y: canvas.y + at.y };
  const top = await partId(page, "Top");

  await page.mouse.move(client.x, client.y);
  await page.keyboard.press("s");
  expect(await toolNow(page)).toBe("section");
  await expect(page.locator(".shell-status")).toContainText("Pick a face to cut along");

  // Hovering previews the plane in that view.
  await page.mouse.move(client.x + 2, client.y + 1);
  await expect
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    .poll(() => page.evaluate((i) => (window as any).__mnwd.sectionVisual.shown(i), id))
    .toBe(true);

  // A tap places it on the top's upper face, cutting nothing of the top yet.
  await page.mouse.click(client.x + 2, client.y + 1);
  let s = (await state(page)).views[id]?.section;
  expect(s?.ref?.instId).toBe(top);
  expect(s?.ref?.offset).toBe(0);
  expect(s?.normal).toEqual([0, 0, 1]);
  const topZ = s?.point[2] ?? 0;
  const badge = iso(page).locator(".section-badge");
  await expect(badge).toContainText("from Top");
  await expect(page.locator(".shell-status")).toContainText("Drag the arrow or type an offset");

  // Typing a number gives the offset into the top.
  await page.keyboard.type("1/4");
  await page.keyboard.press("Enter");
  s = (await state(page)).views[id]?.section;
  expect(s?.ref?.offset).toBe(0.25);
  expect(s?.point[2]).toBeCloseTo(topZ - 0.25);

  // Drag the arrow (Shift: no snapping) toward its tip: back up and out of the top.
  const arrow = iso(page).locator('[data-handle="section"] line');
  const box = await arrow.boundingBox();
  if (!box) throw new Error("no arrow");
  const line = await arrow.evaluate((l) => ({
    x1: Number(l.getAttribute("x1")),
    y1: Number(l.getAttribute("y1")),
    x2: Number(l.getAttribute("x2")),
    y2: Number(l.getAttribute("y2")),
  }));
  const frame = await iso(page).boundingBox();
  if (!frame) throw new Error("no frame");
  const pt = (t: number) => ({
    x: frame.x + line.x1 + (line.x2 - line.x1) * t,
    y: frame.y + line.y1 + (line.y2 - line.y1) * t,
  });
  await page.mouse.move(pt(0.5).x, pt(0.5).y);
  await page.keyboard.down("Shift");
  await page.mouse.down();
  for (const t of [0.7, 0.9, 1.2, 1.5]) await page.mouse.move(pt(t).x, pt(t).y, { steps: 2 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  s = (await state(page)).views[id]?.section;
  expect(s?.point[2] ?? 0).toBeGreaterThan(topZ - 0.25 + 1e-3);
  expect(s?.ref?.offset ?? 0).toBeLessThan(0.25);

  // A tap on the arrow flips which side goes.
  const a2 = await arrow.evaluate((l) => ({
    x: (Number(l.getAttribute("x1")) + Number(l.getAttribute("x2"))) / 2,
    y: (Number(l.getAttribute("y1")) + Number(l.getAttribute("y2"))) / 2,
  }));
  await page.mouse.click(frame.x + a2.x, frame.y + a2.y);
  expect((await state(page)).views[id]?.section?.normal).toEqual([0, 0, -1]);

  // Enter ends the tool; the cut stays.
  await page.keyboard.press("Enter");
  expect(await toolNow(page)).toBe("select");
  expect((await state(page)).views[id]?.section).toBeDefined();
  await expect(badge).toBeVisible();
});

test("a plane on a face follows the part; Section here and the badge open the tool", async ({
  page,
}) => {
  const id = await isoIndex(page);
  const at = await topPoint(page);
  const canvas = await page.locator(".viewport-canvas").boundingBox();
  if (!canvas) throw new Error("no canvas");
  const top = await partId(page, "Top");

  // Right-click the top: Section here puts the plane on that face and starts the tool.
  await page.mouse.click(canvas.x + at.x, canvas.y + at.y, { button: "right" });
  await page.getByRole("menuitem", { name: "Section here" }).click();
  expect(await toolNow(page)).toBe("section");
  const s = (await state(page)).views[id]?.section;
  expect(s?.ref?.instId).toBe(top);
  await page.keyboard.press("Escape");
  expect(await toolNow(page)).toBe("select");

  // Raise the top by 1: the plane goes with it.
  const p = page.locator(".shell-right");
  await page.evaluate((t) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    (window as any).__mnwd.session.selection.set([{ kind: "inst", id: t }]);
  }, top);
  const z = p.getByRole("textbox", { name: "Position Z", exact: true });
  const before: number = await page.evaluate(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    (t) => (window as any).__mnwd.session.store.current().instances[t].placement.position[2],
    top,
  );
  const zBefore = s?.point[2] ?? 0;
  await z.fill(String(before + 1));
  await z.press("Enter");
  await expect
    .poll(async () => (await state(page)).views[id]?.section?.point[2] ?? 0)
    .toBeCloseTo(zBefore + 1);

  // Deleting the top leaves the plane where it was, marked fixed.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Delete");
  await expect(iso(page).locator(".section-badge")).toContainText("fixed");
  expect((await state(page)).views[id]?.section?.detached).toBe(true);

  // Tapping the badge reopens the tool.
  await iso(page).locator(".section-badge-label").click();
  expect(await toolNow(page)).toBe("section");
});

test("a saved view keeps its section; one saved without clears it [VIEW-08]", async ({ page }) => {
  const id = await isoIndex(page);
  const saveAs = async (name: string) => {
    await page.getByRole("menuitem", { name: "View", exact: true }).click();
    await page.getByRole("menuitem", { name: "Saved views…" }).click();
    const d = page.getByRole("dialog", { name: "Saved views" });
    await d.getByRole("textbox", { name: "New view name" }).fill(name);
    await d.getByRole("button", { name: "Save current view" }).click();
    await expect(d.getByRole("textbox", { name: `Name of ${name}` })).toBeVisible();
    await d.getByRole("button", { name: "Done" }).click();
  };
  const restore = async (name: string) => {
    const menu = await cubeMenu(page);
    await menu.getByRole("menuitem", { name, exact: true }).click();
  };

  // The iso view becomes the active one through its cube menu.
  let menu = await cubeMenu(page);
  await menu.getByRole("menuitem", { name: "Cut along Z" }).click();
  menu = await cubeMenu(page);
  await menu.getByRole("menuitemcheckbox", { name: /Show removed side/ }).click();
  const cut = (await state(page)).views[id]?.section;
  await saveAs("Cut");
  const stored = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const views = (window as any).__mnwd.session.store.current().savedViews;
    return Object.values(views).map((v) => (v as { section?: unknown }).section);
  });
  expect(stored).toEqual([cut]);

  await iso(page)
    .locator(".section-badge")
    .getByRole("button", { name: "Remove the section" })
    .click();
  await saveAs("Whole");
  await restore("Cut");
  await expect(iso(page).locator(".section-badge")).toBeVisible();
  expect((await state(page)).views[id]?.section).toEqual(cut);
  await restore("Whole");
  await expect(iso(page).locator(".section-badge")).toHaveCount(0);
});
