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
