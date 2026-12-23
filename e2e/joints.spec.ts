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

/** Page coordinates of a world point in the Front view. */
export async function frontPoint(page: Page, p: [number, number, number]) {
  const canvas = await page.locator(".viewport-canvas").boundingBox();
  const s = await page.evaluate((p) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const r = (window as any).__mnwd.renderer;
    const vp = r.getViewports().find((v: { kind: string }) => v.kind === "front");
    const V = r.world.position.constructor;
    return r.toScreen(vp, new V(...p));
  }, p);
  return { x: (canvas?.x ?? 0) + s.x, y: (canvas?.y ?? 0) + s.y };
}

const joints = (page: Page) =>
  page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const m = (window as any).__mnwd.session.store.current();
    return Object.values(m.joints) as {
      type: string;
      host: { inst: string };
      guest: { inst: string };
    }[];
  });

test("the Joint tool: type, host, guest; a bad spot says why [JOIN-01]", async ({ page }) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
  await page.getByRole("combobox", { name: "Joint type" }).selectOption("mortiseTenon");
  await expect(page.locator(".status-prompt")).toContainText(
    "Mortise and tenon: click the part with the mortise",
  );
  const leg = await frontPoint(page, [19, 0, 15]);
  await page.mouse.click(leg.x, leg.y);
  await expect(page.locator(".status-prompt")).toContainText("touching Leg 2");
  // The top doesn't take a tenon into the leg's top: wrong face (its end isn't on the leg).
  const top = await frontPoint(page, [10, 0, 27.6]);
  await page.mouse.click(top.x, top.y);
  await expect(page.locator(".status-prompt")).toContainText("end");
  expect(await joints(page)).toHaveLength(0);
  const apron = await frontPoint(page, [10, 0, 25]);
  await page.mouse.click(apron.x, apron.y);
  await expect.poll(async () => (await joints(page)).length).toBe(1);
  expect((await joints(page))[0]?.type).toBe("mortiseTenon");
  // The new joint is selected and shown in the properties.
  await expect(page.locator(".shell-right")).toContainText("Mortise and tenon");
  // The apron's length now includes the tenon; shoulder to shoulder is the body [PART-13].
  await page.locator(".tree-name", { hasText: "Front apron" }).click();
  const props = page.locator(".shell-right");
  await expect(props.getByRole("textbox", { name: "Length", exact: true })).toHaveValue("17 5/8");
  await expect(
    props.getByRole("textbox", { name: "Shoulder to shoulder", exact: true }),
  ).toHaveValue("16 1/2");
  // The leg's mesh now has the mortise: its geometry changed from the plain blank's.
  await expect
    .poll(() =>
      page.evaluate(() => {
        // biome-ignore lint/suspicious/noExplicitAny: test hook
        const w = (window as any).__mnwd;
        const insts = Object.values(w.session.store.current().instances) as {
          id: string;
          name: string;
        }[];
        const leg = insts.find((i) => i.name === "Leg 2");
        const leg1 = insts.find((i) => i.name === "Leg 1");
        return (
          w.scene.objects.get(leg?.id).geometryKey !== w.scene.objects.get(leg1?.id).geometryKey
        );
      }),
    )
    .toBe(true);
  // One undo step.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await joints(page)).length).toBe(0);
});

test("joint properties: auto values, pinning, no matching tool, reset [JOIN-02, JOIN-08, PROP-03]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
  await page.getByRole("combobox", { name: "Joint type" }).selectOption("mortiseTenon");
  const leg = await frontPoint(page, [19, 0, 15]);
  await page.mouse.click(leg.x, leg.y);
  const apron = await frontPoint(page, [10, 0, 25]);
  await page.mouse.click(apron.x, apron.y);
  const props = page.locator(".shell-right");
  const thickness = props.locator('[data-param="thickness"]');
  await expect(thickness).toContainText("1/4");
  await expect(props.locator('[data-param="haunchDepth"]')).toHaveCount(0);
  // Pin it, then type a size no chisel has.
  await thickness.getByRole("checkbox", { name: "Auto" }).uncheck();
  const field = thickness.getByRole("textbox", { name: "Tenon thickness", exact: true });
  await field.fill("0.3");
  await field.press("Enter");
  await expect(thickness).toContainText("No matching tool");
  // A haunch shows its depth.
  const haunch = props.locator('[data-param="haunch"]');
  await haunch.getByRole("checkbox", { name: "Auto" }).uncheck();
  await haunch.getByRole("checkbox", { name: "Haunch" }).check();
  await expect(props.locator('[data-param="haunchDepth"]')).toBeVisible();
  await props.getByRole("button", { name: "Reset to defaults" }).click();
  await expect(thickness).not.toContainText("No matching tool");
  await expect(thickness).toContainText("1/4");
  await expect(props.locator('[data-param="haunchDepth"]')).toHaveCount(0);
});

test("joint highlight, dowels listed, and an invalid joint in the problems [JOIN-06, JOIN-09, JOIN-13]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
  await page.getByRole("combobox", { name: "Joint type" }).selectOption("dowel");
  const leg = await frontPoint(page, [19, 0, 15]);
  await page.mouse.click(leg.x, leg.y);
  const apron = await frontPoint(page, [10, 0, 25]);
  await page.mouse.click(apron.x, apron.y);
  await expect(page.locator(".shell-right [data-derived]")).toHaveText("2 dowels, ⌀3/8 × 2");
  // The highlight colors the holes.
  const colors = () =>
    page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      const w = (window as any).__mnwd;
      const m = w.session.store.current();
      const id = (Object.values(m.instances) as { id: string; name: string }[]).find(
        (i) => i.name === "Leg 2",
      )?.id;
      const c = w.scene.objects.get(id).mesh.geometry.getAttribute("color");
      const seen = new Set<string>();
      for (let i = 0; i < c.count; i++)
        seen.add(`${c.getX(i).toFixed(3)},${c.getY(i).toFixed(3)},${c.getZ(i).toFixed(3)}`);
      return seen.size;
    });
  await expect.poll(colors).toBeGreaterThan(0);
  const plain = await colors();
  await page.getByRole("button", { name: "Highlight joints" }).click();
  await expect.poll(colors).toBeGreaterThan(plain);
  // Move the apron off the leg (typed, so nothing stops it): the joint stays, flagged.
  await page.locator(".tree-name", { hasText: "Front apron" }).click();
  const x = page.locator(".shell-right").getByRole("textbox", { name: "Position X", exact: true });
  await x.fill("1");
  await x.press("Enter");
  await expect(
    page.locator(".problem", { hasText: "Dowel joining Front apron to Leg 2" }),
  ).toContainText("no longer touch");
  expect(
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      return Object.keys((window as any).__mnwd.session.store.current().joints).length;
    }),
  ).toBe(1);
});

test("editing a length carries the parts joined at its end [PARAM-03]", async ({ page }) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
  await page.getByRole("combobox", { name: "Joint type" }).selectOption("butt");
  const leg = await frontPoint(page, [19, 0, 15]);
  await page.mouse.click(leg.x, leg.y);
  const apron = await frontPoint(page, [10, 0, 25]);
  await page.mouse.click(apron.x, apron.y);
  await page.locator(".tree-name", { hasText: "Front apron" }).click();
  const length = page.locator(".shell-right").getByRole("textbox", { name: "Length", exact: true });
  const legX = () =>
    page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      const w = (window as any).__mnwd;
      const insts = Object.values(w.session.store.current().instances) as {
        id: string;
        name: string;
      }[];
      return w.boxOf(insts.find((i) => i.name === "Leg 2")?.id).min[0];
    });
  expect(await legX()).toBe(18.25);
  // Shorter by 1: Leg 2 comes in with the apron's end (the top only touches it).
  await length.fill("15 1/2");
  await length.press("Enter");
  await expect.poll(legX).toBe(17.25);
});
