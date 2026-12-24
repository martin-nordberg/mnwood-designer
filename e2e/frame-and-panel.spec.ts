import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

const menu = async (page: Page, top: string, item: RegExp) => {
  await page.getByRole("menuitem", { name: top, exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
};
const model = (page: Page) =>
  page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const m = (window as any).__mnwd.session.store.current();
    return {
      parts: Object.keys(m.instances).length,
      joints: Object.values(m.joints)
        .map((j) => (j as { type: string }).type)
        .sort(),
      assemblies: Object.values(m.assemblies).map((a) => (a as { name: string }).name),
    };
  });

test("the frame-and-panel generator previews, then makes a door as an assembly [JOIN-T22]", async ({
  page,
}) => {
  await page.goto("/?e2e");
  await menu(page, "Insert", /Frame and panel/);
  const d = page.getByRole("dialog", { name: "Frame and panel" });
  await expect.poll(async () => (await model(page)).parts).toBe(5);
  await d.getByRole("combobox", { name: "Corners" }).selectOption("copeStick");
  await d.getByRole("textbox", { name: "Width", exact: true }).fill("4");
  await expect(d.getByRole("alert")).toContainText("no opening");
  await d.getByRole("textbox", { name: "Width", exact: true }).fill("16");
  await expect(d.getByRole("alert")).toHaveCount(0);
  await d.getByRole("button", { name: "OK" }).click();
  await expect(d).toBeHidden();
  const m = await model(page);
  expect(m.assemblies).toEqual(["Door"]);
  expect(m.joints).toEqual([...Array(4).fill("copeStick"), ...Array(4).fill("groove")]);
  await expect(
    page.locator(".tree-row.tree-asm.selected, .tree-row.tree-asm[aria-selected='true']"),
  ).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await model(page)).parts).toBe(0);
});

test("a mitered hexagon, flat, for a trivet [JOIN-T22]", async ({ page }) => {
  await page.goto("/?e2e");
  await menu(page, "Insert", /Frame and panel/);
  const d = page.getByRole("dialog", { name: "Frame and panel" });
  await d.getByRole("combobox", { name: "Shape" }).selectOption("polygon");
  await d.getByRole("combobox", { name: "Lies" }).selectOption("XY");
  await d.getByRole("textbox", { name: "Width (across the flats)" }).fill("8");
  await d.getByRole("textbox", { name: "Stile width" }).fill("1 1/4");
  await d.getByRole("textbox", { name: "Panel thickness" }).fill("1/4");
  await d.getByRole("textbox", { name: "Groove depth" }).fill("1/4");
  await d.getByRole("textbox", { name: "Panel gap (each side)" }).fill("1/16");
  await d.getByRole("button", { name: "OK" }).click();
  await expect(d).toBeHidden();
  const m = await model(page);
  expect(m.parts).toBe(7);
  expect(m.joints).toEqual([...Array(6).fill("groove"), ...Array(6).fill("miter")]);
});
