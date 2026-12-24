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
const arcOf = (page: Page) =>
  page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const m = (window as any).__mnwd.session.store.current();
    const i = (Object.values(m.instances) as { name: string; defId: string }[]).find(
      (x) => x.name === "Front apron",
    );
    return m.definitions[i?.defId ?? ""]?.shaping.find((s: { type: string }) => s.type === "arc");
  });

test("an arc cut from an apron's edge, then shaped in the curve editor [SHAPE-07, PART-05]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
  // Lay the front apron flat out in front, its W− edge facing the Front view.
  const L = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const store = (window as any).__mnwd.session.store;
    const m = structuredClone(store.current());
    type Inst = { name: string; defId: string; placement: unknown };
    const i = (Object.values(m.instances) as Inst[]).find((x) => x.name === "Front apron");
    if (!i) throw new Error("no apron");
    i.placement = { position: [2, -10, 14], rotation: [0, 0, 0, 1], mirrored: false };
    store.reset(m);
    return m.definitions[i.defId].shape.length as number;
  });
  await page.getByRole("combobox", { name: "Shaping type" }).selectOption("arc");
  await expect(page.locator(".status-prompt")).toContainText("Arc: click the edge face");
  const face = await frontPoint(page, [2 + L / 2, -10, 14.375]);
  await page.mouse.click(face.x, face.y);
  await expect.poll(async () => (await arcOf(page))?.face).toBe("W-");
  const before = await arcOf(page);
  await expect(page.locator(".shell-right")).toContainText("3-point arc");

  // Drag the middle point deeper; Cancel puts it back.
  await page.getByRole("button", { name: "Edit curve…" }).click();
  const mid = page.getByRole("button", { name: "Point 2" });
  const box = await mid.boundingBox();
  if (!box) throw new Error("no handle");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 30, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(async () => (await arcOf(page)).curve.segs[0].via[1])
    .toBeGreaterThan(before.curve.segs[0].via[1]);
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect.poll(async () => (await arcOf(page)).curve).toEqual(before.curve);

  // Make it a fair curve with another point, type a depth, and keep it.
  await page.getByRole("button", { name: "Edit curve…" }).click();
  await page.getByRole("combobox", { name: "Segment 1 shape" }).selectOption("fair");
  await page.getByRole("button", { name: "Add a point" }).click();
  await page.getByRole("button", { name: "Point 2" }).click();
  const depth = page.getByRole("textbox", { name: "Depth into the part" });
  await depth.fill("1 1/2");
  await depth.press("Enter");
  await page.getByRole("dialog").getByRole("button", { name: "OK" }).click();
  const after = await arcOf(page);
  expect(after.curve.segs[0].kind).toBe("fair");
  expect(after.curve.segs[0].via).toHaveLength(2);
  expect(after.curve.segs[0].via[0][1]).toBe(1.5);
  // One undo step takes the whole edit back.
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await arcOf(page)).curve).toEqual(before.curve);
});
