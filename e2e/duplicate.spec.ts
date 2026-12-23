import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

async function ready(page: Page) {
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
}
const boxOf = (page: Page, name: string) =>
  page.evaluate((name) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const w = (window as any).__mnwd;
    const insts = Object.values(w.session.store.current().instances) as {
      id: string;
      name: string;
    }[];
    const i = insts.find((x) => x.name === name);
    return i ? w.boxOf(i.id) : undefined;
  }, name);

test("Ctrl+D duplicates the selection by a typed distance, linked [DUP-01, DUP-07]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e&select=Shelf");
  await ready(page);
  await page.keyboard.press("Control+d");
  await expect(page.locator(".status-prompt")).toContainText("type X, Y, Z");
  await page.keyboard.type("0, 0, 10");
  await page.keyboard.press("Enter");
  await expect.poll(() => boxOf(page, "Shelf 2")).toBeTruthy();
  const a = await boxOf(page, "Shelf");
  const b = await boxOf(page, "Shelf 2");
  expect(b.min[2]).toBeCloseTo(a.min[2] + 10, 6);
  // The copy is selected and shows its link.
  await expect(
    page.locator(".shell-right").getByRole("combobox", { name: "Part name" }),
  ).toHaveValue("Shelf 2");
  await expect(page.locator(".shell-right")).toContainText("2 of 2");
  // Linked: a size change reaches both.
  const t = page.locator(".shell-right").getByRole("textbox", { name: "Width", exact: true });
  await t.fill("10");
  await t.press("Enter");
  await expect
    .poll(async () => (await boxOf(page, "Shelf"))?.max[1] - (await boxOf(page, "Shelf"))?.min[1])
    .toBe(10);
  // One undo step for the size, one for the copy.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect.poll(() => boxOf(page, "Shelf 2")).toBeUndefined();
});

/** Page coordinates of a world point in a quad-layout view. */
async function viewPoint(page: Page, kind: string, p: [number, number, number]) {
  const canvas = await page.locator(".viewport-canvas").boundingBox();
  const s = await page.evaluate(
    ([kind, p]) => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      const r = (window as any).__mnwd.renderer;
      const vp = r.getViewports().find((v: { kind: string }) => v.kind === kind);
      const V = r.world.position.constructor;
      return r.toScreen(vp, new V(...(p as number[])));
    },
    [kind, p] as const,
  );
  return { x: (canvas?.x ?? 0) + s.x, y: (canvas?.y ?? 0) + s.y };
}

test("the Mirror tool: across a face, linked and mirrored [DUP-02, DUP-03]", async ({ page }) => {
  await page.goto("/?demo=table&e2e&select=Front%20apron");
  await ready(page);
  await page.getByRole("button", { name: "Mirror" }).click();
  await expect(page.locator(".status-prompt")).toContainText("Click a face to mirror across it");
  // Leg 2's outside face (x = 20), seen in the Right view.
  const at = await viewPoint(page, "right", [20, 0.9, 12]);
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => boxOf(page, "Front apron 2")).toBeTruthy();
  const b = await boxOf(page, "Front apron 2");
  expect(b.min[0]).toBeCloseTo(21.75, 6);
  expect(b.max[0]).toBeCloseTo(38.25, 6);
  const linked = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const m = (window as any).__mnwd.session.store.current();
    const insts = Object.values(m.instances) as {
      name: string;
      defId: string;
      link?: { groupId: string };
      placement: { mirrored: boolean };
    }[];
    const a = insts.find((i) => i.name === "Front apron");
    const c = insts.find((i) => i.name === "Front apron 2");
    return {
      sameDef: a?.defId === c?.defId,
      sameGroup: a?.link?.groupId === c?.link?.groupId,
      mirrored: c?.placement.mirrored,
    };
  });
  expect(linked).toEqual({ sameDef: true, sameGroup: true, mirrored: true });
  await expect(
    page.locator(".shell-right").getByRole("combobox", { name: "Part name" }),
  ).toHaveValue("Front apron 2");
});

test("mirror across an axis plane through a picked point [DUP-02]", async ({ page }) => {
  await page.goto("/?demo=table&e2e&select=Shelf");
  await ready(page);
  await page.getByRole("button", { name: "Mirror" }).click();
  await page.keyboard.press("z");
  await expect(page.locator(".status-prompt")).toContainText("Z = that point's z");
  // The top's front edge midpoint in the Front view: z 28 (the top's upper face).
  const at = await viewPoint(page, "front", [10, 0, 28]);
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => boxOf(page, "Shelf 2")).toBeTruthy();
  const s = await boxOf(page, "Shelf");
  const c = await boxOf(page, "Shelf 2");
  expect(c.min[2]).toBeCloseTo(56 - s.max[2], 3);
});

test("copying a jointed part offers to copy the joint, sharing its parameters [DUP-08]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
  await page.getByRole("combobox", { name: "Joint type" }).selectOption("mortiseTenon");
  const leg = await viewPoint(page, "front", [19, 0, 15]);
  await page.mouse.click(leg.x, leg.y);
  const apron = await viewPoint(page, "front", [10, 0, 25]);
  await page.mouse.click(apron.x, apron.y);
  await page.locator(".tree-name", { hasText: "Front apron" }).click();
  await page.keyboard.press("Control+d");
  await page.keyboard.type("0, 0, -10");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Copy the joint too?" });
  await expect(dialog).toContainText("Mortise and tenon: Front apron 2 to Leg 2");
  await dialog.getByRole("button", { name: "Copy joint" }).click();
  const joints = () =>
    page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      const m = (window as any).__mnwd.session.store.current();
      return Object.values(m.joints).map((j) => (j as { familyId: string }).familyId);
    });
  await expect.poll(async () => (await joints()).length).toBe(2);
  expect(new Set(await joints()).size).toBe(1);
});
