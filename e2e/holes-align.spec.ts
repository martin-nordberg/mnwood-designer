import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

async function ready(page: Page) {
  await page.waitForFunction(() => {
    const w = window as unknown as {
      __mnwd?: { scene?: { objects: Map<string, { geometryKey: string }> } };
    };
    const objs = w.__mnwd?.scene ? [...w.__mnwd.scene.objects.values()] : [];
    return objs.length === 8 && objs.every((o) => !o.geometryKey.startsWith("blank:"));
  });
}
async function frontPoint(page: Page, p: [number, number, number]) {
  const canvas = await page.locator(".viewport-canvas").boundingBox();
  const s = await page.evaluate((p) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const r = (window as any).__mnwd.renderer;
    const vp = r.getViewports().find((v: { kind: string }) => v.kind === "front");
    return r.toScreen(vp, new r.world.position.constructor(...p));
  }, p);
  return { x: (canvas?.x ?? 0) + s.x, y: (canvas?.y ?? 0) + s.y };
}
const shapingOf = (page: Page, name: string) =>
  page.evaluate((name) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const m = (window as any).__mnwd.session.store.current();
    const i = (Object.values(m.instances) as { name: string; defId: string }[]).find(
      (x) => x.name === name,
    );
    return m.definitions[i?.defId ?? ""]?.shaping ?? [];
  }, name);

test("the Shape tool bores a hole where clicked; a row of them from the properties [PART-15]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
  await page.getByRole("combobox", { name: "Shaping type" }).selectOption("hole");
  await expect(page.locator(".status-prompt")).toContainText("Hole: click where on a face");
  // The shelf's front edge, in the Front view.
  const at = await frontPoint(page, [6, 0, 6.6]);
  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => (await shapingOf(page, "Shelf")).length).toBe(1);
  const op = (await shapingOf(page, "Shelf"))[0];
  expect(op).toMatchObject({ type: "hole", shape: "round", size: [0.25, 0.25], depth: 0.375 });
  const props = page.locator(".shell-right");
  await expect(props).toContainText("Hole");
  await props.getByRole("spinbutton", { name: "Holes in a row" }).fill("3");
  await props.getByRole("spinbutton", { name: "Holes in a row" }).press("Enter");
  await expect.poll(async () => (await shapingOf(page, "Shelf"))[0].repeat?.count).toBe(3);
  await props.getByRole("checkbox", { name: "Through" }).check();
  await expect.poll(async () => (await shapingOf(page, "Shelf"))[0].depth).toBe(null);
  // The part rebuilds without errors.
  await ready(page);
  const errors = await page.evaluate(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    () => (window as any).__mnwd.session.problems.all().map((p: { message: string }) => p.message),
  );
  expect(errors.filter((e: string) => /geometry|build/i.test(e))).toEqual([]);
});

test("align: the shelf's bottom flush with a leg's (the last picked stays) [SEL-19]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
  const box = (name: string) =>
    page.evaluate((name) => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      const w = (window as any).__mnwd;
      const m = w.session.store.current();
      const i = (Object.values(m.instances) as { id: string; name: string }[]).find(
        (x) => x.name === name,
      );
      return w.boxOf(i?.id);
    }, name);
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const s = (window as any).__mnwd.session;
    const m = s.store.current();
    const id = (n: string) =>
      (Object.values(m.instances) as { id: string; name: string }[]).find((x) => x.name === n)?.id;
    s.selection.set([
      { kind: "inst", id: id("Shelf") },
      { kind: "inst", id: id("Leg 1") },
    ]);
  });
  const leg = await box("Leg 1");
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /Align and distribute/ }).click();
  const d = page.getByRole("dialog", { name: "Align and distribute" });
  await expect(d).toContainText("Leg 1 (the last picked)");
  await d.getByRole("combobox", { name: "Axis" }).selectOption("2");
  await expect(d.getByRole("radio", { name: "Even gaps between" })).toBeDisabled();
  await d.getByRole("radio", { name: "Bottom faces flush" }).check();
  await d.getByRole("button", { name: "Apply" }).click();
  await expect.poll(async () => (await box("Shelf")).min[2]).toBeCloseTo(leg.min[2], 6);
  expect(await box("Leg 1")).toEqual(leg);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await box("Shelf")).min[2]).toBeGreaterThan(1);
});
