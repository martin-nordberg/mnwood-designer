import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

async function ready(page: Page) {
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
}
const model = (page: Page) =>
  page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const m = (window as any).__mnwd.session.store.current();
    return Object.values(m.instances).map((i) => {
      const x = i as { name: string; defId: string; link?: { groupId: string } };
      return { name: x.name, defId: x.defId, group: x.link?.groupId };
    });
  });

test("deleting a linked leg asks: this one or all four [DUP-07.3]", async ({ page }) => {
  await page.goto("/?demo=table&e2e&select=Leg%202");
  await ready(page);
  await page.locator(".viewport-canvas").first().hover();
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("dialog", { name: "Delete linked copies?" });
  await expect(dialog).toContainText("3 more linked copies");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect((await model(page)).length).toBe(8);
  await page.keyboard.press("Delete");
  await dialog.getByRole("button", { name: "This one" }).click();
  await expect
    .poll(async () => (await model(page)).filter((i) => i.name.startsWith("Leg")).length)
    .toBe(3);
  await page.keyboard.press("Control+z");
  await page.locator(".tree-name", { hasText: "Leg 3" }).click();
  await page.keyboard.press("Delete");
  await dialog.getByRole("button", { name: "All 4" }).click();
  await expect
    .poll(async () => (await model(page)).filter((i) => i.name.startsWith("Leg")).length)
    .toBe(0);
});

test("make unique: the copy leaves the group and edits stop reaching the others [DUP-09, DUP-10]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e&select=Leg%204");
  await ready(page);
  const props = page.locator(".shell-right");
  await expect(props).toContainText("4 of 4");
  await props.getByRole("button", { name: "Make unique" }).click();
  await expect(props).not.toContainText("of 4");
  const legs = (await model(page)).filter((i) => i.name.startsWith("Leg"));
  const four = legs.find((l) => l.name === "Leg 4");
  expect(four?.group).toBeUndefined();
  expect(legs.filter((l) => l.defId === four?.defId)).toHaveLength(1);
  expect(new Set(legs.filter((l) => l.name !== "Leg 4").map((l) => l.group)).size).toBe(1);
  // Its thickness changes alone.
  const t = props.getByRole("textbox", { name: "Thickness", exact: true });
  await t.fill("30");
  await t.press("Enter");
  const thickness = (name: string) =>
    page.evaluate((name) => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      const w = (window as any).__mnwd;
      const insts = Object.values(w.session.store.current().instances) as {
        id: string;
        name: string;
        defId: string;
      }[];
      const i = insts.find((x) => x.name === name);
      return w.session.store.current().definitions[i?.defId ?? ""]?.shape.thickness;
    }, name);
  await expect.poll(() => thickness("Leg 4")).toBe(30);
  expect(await thickness("Leg 1")).not.toBe(30);
});

test("linked copies: species reaches them all, moving one keeps the mirror pattern [DUP-07]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e&select=Leg%201");
  await ready(page);
  const props = page.locator(".shell-right");
  await props.getByRole("combobox", { name: "Material" }).selectOption({ label: "Cherry" });
  const species = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const m = (window as any).__mnwd.session.store.current();
    const legs = Object.values(m.instances).filter((i) =>
      (i as { name: string }).name.startsWith("Leg"),
    ) as { defId: string }[];
    return [...new Set(legs.map((l) => m.definitions[l.defId].material.id))];
  });
  expect(species).toEqual(["cherry"]);
  // Leg 1 moves 1″ toward the center (+X); its mirror, Leg 2, moves −X.
  const x = props.getByRole("textbox", { name: "Position X", exact: true });
  const before = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const w = (window as any).__mnwd;
    const insts = Object.values(w.session.store.current().instances) as {
      id: string;
      name: string;
    }[];
    return w.boxOf(insts.find((i) => i.name === "Leg 2")?.id).max[0];
  });
  // Its local origin is at x = 1 3/4 (the leg is turned); 1″ inward is 2 3/4.
  await expect(x).toHaveValue("1 3/4");
  await x.fill("2 3/4");
  await x.press("Enter");
  await expect
    .poll(() =>
      page.evaluate(() => {
        // biome-ignore lint/suspicious/noExplicitAny: test hook
        const w = (window as any).__mnwd;
        const insts = Object.values(w.session.store.current().instances) as {
          id: string;
          name: string;
        }[];
        return w.boxOf(insts.find((i) => i.name === "Leg 2")?.id).max[0];
      }),
    )
    .toBeCloseTo(before - 1, 3);
});
