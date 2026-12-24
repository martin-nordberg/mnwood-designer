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

test("the Shape tool: a chamfer on an edge, a taper on a face [SHAPE-02, SHAPE-03]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
  await page.getByRole("combobox", { name: "Shaping type" }).selectOption("chamfer");
  await expect(page.locator(".status-prompt")).toContainText("Chamfer: click an edge");
  // The top's upper front edge, seen end-on in the Front view as its top line.
  const edge = await frontPoint(page, [10, -1, 28]);
  await page.mouse.click(edge.x, edge.y);
  await expect.poll(async () => (await shapingOf(page, "Top")).length).toBe(1);
  const op = (await shapingOf(page, "Top"))[0];
  expect(op.type).toBe("chamfer");
  expect(op.edges).toHaveLength(1);
  await expect(page.locator(".shell-right")).toContainText("Chamfer");
  // A taper on Leg 1's front face, shared by all four legs.
  await page.getByRole("combobox", { name: "Shaping type" }).selectOption("taper");
  const leg = await frontPoint(page, [0.9, 0, 10]);
  await page.mouse.click(leg.x, leg.y);
  await expect.poll(async () => (await shapingOf(page, "Leg 3")).length).toBe(1);
  expect((await shapingOf(page, "Leg 3"))[0].type).toBe("taper");
  await expect(page.locator(".shell-right")).toContainText("Taper");
});

test("router-bit profiles: an ogee on an edge, with the ogee bit sizes [SHAPE-04]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
  await page.getByRole("combobox", { name: "Shaping type" }).selectOption("ogee");
  await expect(page.locator(".status-prompt")).toContainText("Ogee: click an edge");
  const edge = await frontPoint(page, [10, -1, 28]);
  await page.mouse.click(edge.x, edge.y);
  await expect.poll(async () => (await shapingOf(page, "Top")).length).toBe(1);
  expect((await shapingOf(page, "Top"))[0].type).toBe("ogee");
  const bits = page.getByRole("combobox", { name: "Router bit size" });
  await expect(bits.locator("option")).toHaveText(["Pick a bit…", "3/16", "1/4", "3/8", "1/2"]);
  await bits.selectOption({ label: "3/8" });
  await expect
    .poll(async () => (await shapingOf(page, "Top"))[0].params.size)
    .toEqual({ value: 0.375 });
});
