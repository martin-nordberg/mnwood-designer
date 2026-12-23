import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

const materials = async (page: Page) => {
  await page.waitForFunction(() => !!(window as unknown as { __mnwd?: unknown }).__mnwd);
  return page.evaluate(() => {
    type Obj = {
      material: { opacity: number; transparent: boolean; depthWrite: boolean };
      hidden?: { visible: boolean };
    };
    const w = window as unknown as {
      __mnwd: {
        scene: { objects: Map<string, Obj> };
        session: { store: { current(): { instances: Record<string, { name: string }> } } };
      };
    };
    const out: Record<
      string,
      { opacity: number; transparent: boolean; depthWrite: boolean; hidden: boolean }
    > = {};
    for (const [id, o] of w.__mnwd.scene.objects) {
      const name = w.__mnwd.session.store.current().instances[id]?.name ?? id;
      out[name] = {
        opacity: o.material.opacity,
        transparent: o.material.transparent,
        depthWrite: o.material.depthWrite,
        hidden: !!o.hidden?.visible,
      };
    }
    return out;
  });
};

test("model opacity from the toolbar, and a part's override [VIEW-05]", async ({ page }) => {
  await page.goto("/?demo=table&select=Top&e2e");
  await expect.poll(async () => Object.keys(await materials(page)).length).toBe(8);
  const slider = page.locator(".toolbar").getByRole("slider", { name: "Model opacity" });
  await slider.fill("0.5");
  await expect.poll(async () => (await materials(page)).Shelf?.opacity).toBeCloseTo(0.5, 6);
  const m = await materials(page);
  expect(m.Shelf?.transparent).toBe(true);
  expect(m.Shelf?.depthWrite).toBe(false);
  // The Top's own opacity overrides the model's.
  await page.locator(".shell-right").getByRole("slider", { name: "Part opacity" }).fill("0.9");
  await expect.poll(async () => (await materials(page)).Top?.opacity).toBeCloseTo(0.9, 6);
  expect((await materials(page)).Shelf?.opacity).toBeCloseTo(0.5, 6);
  // Two undo steps restore everything.
  await page.locator("body").press("Control+z");
  await page.locator("body").press("Control+z");
  await expect.poll(async () => (await materials(page)).Shelf?.opacity).toBe(1);
  expect((await materials(page)).Shelf?.transparent).toBe(false);
});

test("X-ray draws faces at 15% with hidden edges [VIEW-07]", async ({ page }) => {
  await page.goto("/?demo=table&e2e");
  await expect.poll(async () => Object.keys(await materials(page)).length).toBe(8);
  await page.getByRole("button", { name: "X-ray" }).click();
  await expect.poll(async () => (await materials(page)).Shelf?.opacity).toBeCloseTo(0.15, 6);
  const m = await materials(page);
  expect(m.Shelf?.hidden).toBe(true);
  expect(m.Shelf?.depthWrite).toBe(true);
  await page.locator("body").press("x");
  await expect.poll(async () => (await materials(page)).Shelf?.hidden).toBe(false);
});

test("hidden lines: opaque paper-white faces, hidden edges dashed; exclusive with X-ray [VIEW-07]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await expect.poll(async () => Object.keys(await materials(page)).length).toBe(8);
  const look = () =>
    page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      const w = window as any;
      const [, o] = [...w.__mnwd.scene.objects].find(
        ([id]: [string]) => w.__mnwd.session.store.current().instances[id]?.name === "Top",
      );
      return {
        color: `#${o.material.color.getHexString()}`,
        vertexColors: o.material.vertexColors,
        dashed: !!o.hidden?.visible && o.hidden.material.type === "LineDashedMaterial",
      };
    });
  await page.getByRole("button", { name: "Hidden lines" }).click();
  await expect.poll(async () => (await look()).dashed).toBe(true);
  expect(await look()).toMatchObject({ color: "#f3f1ea", vertexColors: false });
  expect((await materials(page)).Shelf).toMatchObject({
    opacity: 1,
    transparent: false,
    hidden: true,
  });
  // X-ray takes over; hidden lines go off.
  await page.locator("body").press("x");
  await expect.poll(async () => (await materials(page)).Shelf?.opacity).toBeCloseTo(0.15, 6);
  await expect(page.getByRole("button", { name: "Hidden lines" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.locator("body").press("h");
  await expect.poll(async () => (await materials(page)).Shelf?.opacity).toBe(1);
  await page.locator("body").press("h");
  await expect.poll(async () => (await look()).dashed).toBe(false);
  expect((await look()).vertexColors).toBe(true);
});
