import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

type W = {
  __mnwd: {
    renderer: {
      getViewports(): { kind: string; rect: { x: number; y: number } }[];
      toScreen(vp: unknown, p: unknown): { x: number; y: number };
    };
    picker: {
      pick(x: number, y: number): { instId: string; face?: string } | undefined;
      edgeAt(x: number, y: number): { instId: string; edge?: string } | undefined;
    };
    scene: { objects: Map<string, { material: { emissive: { getHexString(): string } } }> };
    session: { store: { current(): { instances: Record<string, { name: string }> } } };
  };
};

async function ready(page: Page) {
  await page.waitForFunction(() => {
    const w = window as unknown as {
      __mnwd?: { scene?: { objects: Map<string, { geometryKey: string }> } };
    };
    const objs = w.__mnwd?.scene ? [...w.__mnwd.scene.objects.values()] : [];
    return objs.length === 8 && objs.every((o) => !o.geometryKey.startsWith("blank:"));
  });
}

/** Page coordinates of a world point in the Front view (viewport 2 of the quad). */
async function frontPoint(page: Page, p: [number, number, number]) {
  const canvas = await page.locator(".viewport-canvas").boundingBox();
  const s = await page.evaluate((p) => {
    const w = window as unknown as W;
    const vp = w.__mnwd.renderer.getViewports().find((v) => v.kind === "front");
    // biome-ignore lint/suspicious/noExplicitAny: a plain object stands in for a Vector3 here
    const V = (w.__mnwd.renderer as any).world.position.constructor;
    return w.__mnwd.renderer.toScreen(vp, new V(...p));
  }, p);
  return { x: (canvas?.x ?? 0) + s.x, y: (canvas?.y ?? 0) + s.y, cx: s.x, cy: s.y };
}

const selectedName = (page: Page) =>
  page.locator(".shell-right").getByRole("combobox", { name: "Part name" });

test.beforeEach(async ({ page }) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
});

test("a click selects the part under it; again on the same spot selects the part behind [SEL-10, SEL-20]", async ({
  page,
}) => {
  // The front apron hides the back apron in the Front view.
  // The Select tool's prompt is in the status bar [UI-05].
  await expect(page.locator(".status-prompt")).toContainText("Click a part");
  const p = await frontPoint(page, [10, 0, 25]);
  await page.mouse.click(p.x, p.y);
  await expect(selectedName(page)).toHaveValue("Front apron");
  await page.mouse.click(p.x, p.y);
  await expect(selectedName(page)).toHaveValue("Back apron");
  // Shift-click adds; a click on empty space clears.
  const shelf = await frontPoint(page, [10, 0, 6.3]);
  await page.keyboard.down("Shift");
  await page.mouse.click(shelf.x, shelf.y);
  await page.keyboard.up("Shift");
  await expect(page.getByText("2 parts selected")).toBeVisible();
  const empty = await frontPoint(page, [10, 0, 15]);
  await page.mouse.click(empty.x, empty.y);
  await expect(page.locator("[data-context=model]")).toBeVisible();
});

test("selecting a linked leg outlines its siblings; hover tints the part [DUP-10]", async ({
  page,
}) => {
  const leg = await frontPoint(page, [0.8, 0, 10]);
  await page.mouse.move(leg.x, leg.y);
  await page.mouse.move(leg.x + 1, leg.y);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const w = window as unknown as W;
        return [...w.__mnwd.scene.objects.entries()]
          .filter(([, o]) => o.material.emissive.getHexString() !== "000000")
          .map(([id]) => w.__mnwd.session.store.current().instances[id]?.name);
      }),
    )
    .toEqual(["Leg 1"]);
  await page.mouse.click(leg.x, leg.y);
  await expect(selectedName(page)).toHaveValue("Leg 1");
  await expect(page.locator(".tree-row.sibling")).toHaveCount(3);
});

test("faces come from the triangle tags and edges from the screen distance [SEL-12]", async ({
  page,
}) => {
  const p = await frontPoint(page, [10, -1, 27.6]);
  const hit = await page.evaluate(({ x, y }) => (window as unknown as W).__mnwd.picker.pick(x, y), {
    x: p.cx,
    y: p.cy,
  });
  expect(hit?.face).toBe("W-");
  const e = await frontPoint(page, [10, -1, 28]);
  const edge = await page.evaluate(
    ({ x, y }) => (window as unknown as W).__mnwd.picker.edgeAt(x, y + 3),
    { x: e.cx, y: e.cy },
  );
  expect(edge?.edge).toMatch(/^W[-+]T\+$/);
});

test("box selection: window to the right, crossing to the left; Shift adds [SEL-11]", async ({
  page,
}) => {
  // Around the legs' and aprons' left ends in the Front view.
  const a = await frontPoint(page, [-0.5, 0, 29]);
  const b = await frontPoint(page, [2.5, 0, 22]);
  // Right to left: crossing.
  await page.mouse.move(b.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 5, b.y, { steps: 3 });
  await page.mouse.move(a.x, b.y, { steps: 2 });
  await expect(
    page.locator('.viewport-frame[data-view="front"] .select-box.crossing'),
  ).toBeVisible();
  await expect(page.locator(".status-prompt")).toContainText("Crossing");
  await page.mouse.up();
  await expect(page.locator(".select-box")).toHaveCount(0);
  await expect(page.locator(".tree-name[aria-pressed=true]")).toHaveCount(5);
  // Left to right over the same area (from the lower corner, clear of the view picker):
  // nothing is entirely inside.
  await page.mouse.move(a.x, b.y);
  await page.mouse.down();
  await page.mouse.move(b.x, a.y, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator(".tree-name[aria-pressed=true]")).toHaveCount(0);
  // A window around the shelf, then Shift adds a leg by a window around it.
  const s0 = await frontPoint(page, [1, 0, 8]);
  const s1 = await frontPoint(page, [19, 0, 5]);
  await page.mouse.move(s0.x, s0.y);
  await page.mouse.down();
  await page.mouse.move(s1.x, s1.y, { steps: 4 });
  await page.mouse.up();
  await expect(selectedName(page)).toHaveValue("Shelf");
  const l0 = await frontPoint(page, [18, 0, 28.5]);
  const l1 = await frontPoint(page, [22.5, 0, -0.5]);
  await page.keyboard.down("Shift");
  await page.mouse.move(l0.x, l0.y);
  await page.mouse.down();
  await page.mouse.move(l1.x, l1.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await expect(page.getByText("3 parts selected")).toBeVisible();
});
