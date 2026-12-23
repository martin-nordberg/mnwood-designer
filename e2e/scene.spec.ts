import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

interface SceneInfo {
  count: number;
  evaluated: number;
  blanks: number;
  visible: number;
  legsShareGeometry: boolean;
  legDeterminants: number[];
  triangles: number;
  color: string;
}

const info = async (page: Page) => {
  await page.waitForFunction(() => !!(window as unknown as { __mnwd?: unknown }).__mnwd);
  return page.evaluate(() => {
    type Obj = {
      geometryKey: string;
      mesh: { visible: boolean; geometry: unknown; matrix: { determinant(): number } };
      material: { color: { getHexString(): string } };
    };
    const w = window as unknown as {
      __mnwd: {
        scene: { objects: Map<string, Obj> };
        session: { store: { current(): { instances: Record<string, { name: string }> } } };
        renderer: { renderer: { info: { render: { triangles: number } } } };
      };
    };
    const { scene, session, renderer } = w.__mnwd;
    const objs = [...scene.objects.entries()];
    const named = (n: string) =>
      objs
        .filter(([id]) => session.store.current().instances[id]?.name.startsWith(n))
        .map(([, o]) => o);
    const legs = named("Leg");
    return {
      count: objs.length,
      evaluated: objs.filter(([, o]) => !o.geometryKey.startsWith("blank:")).length,
      blanks: objs.filter(([, o]) => o.geometryKey.startsWith("blank:")).length,
      visible: objs.filter(([, o]) => o.mesh.visible).length,
      legsShareGeometry: legs.every((l) => l.mesh.geometry === legs[0]?.mesh.geometry),
      legDeterminants: legs.map((l) => Math.sign(l.mesh.matrix.determinant())),
      triangles: renderer.renderer.info.render.triangles,
      color: named("Top")[0]?.material.color.getHexString() ?? "",
    } satisfies SceneInfo;
  });
};

test("every part is drawn from evaluated geometry; mirrored linked legs share one geometry [§10.2]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await expect.poll(async () => (await info(page)).evaluated, { timeout: 15000 }).toBe(8);
  const s = await info(page);
  expect(s.count).toBe(8);
  expect(s.legsShareGeometry).toBe(true);
  // Two of the four legs are mirrored once: negative determinants flip the winding.
  expect(s.legDeterminants.sort()).toEqual([-1, -1, 1, 1]);
  expect(s.triangles).toBeGreaterThan(0);
  // Cherry by default [MAT-01].
  expect(s.color).toBe("b5653a");
});

test("hide, isolate and material changes update the scene; a resize shows the blank until evaluated", async ({
  page,
}) => {
  await page.goto("/?demo=table&select=Top&e2e");
  await expect.poll(async () => (await info(page)).evaluated, { timeout: 15000 }).toBe(8);
  const tree = page.getByRole("list", { name: "Parts" });
  await tree.getByRole("button", { name: "Hide Shelf" }).click();
  await expect.poll(async () => (await info(page)).visible).toBe(7);
  await tree.getByRole("button", { name: "Isolate Top" }).click();
  await expect.poll(async () => (await info(page)).visible).toBe(1);
  await page.getByRole("button", { name: "Show all" }).click();
  await page
    .locator(".shell-right")
    .getByRole("combobox", { name: "Material" })
    .selectOption({ label: "Walnut" });
  await expect.poll(async () => (await info(page)).color).not.toBe("b5653a");
  const length = page.locator(".shell-right").getByRole("textbox", { name: "Length", exact: true });
  await length.fill("30");
  await length.press("Enter");
  await expect.poll(async () => (await info(page)).blanks, { timeout: 15000 }).toBe(0);
});
