import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

test("new from template opens the cabinet in a new window, unsaved [LIB-01]", async ({ page }) => {
  await page.goto("/?e2e");
  await page.getByRole("menuitem", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: /New from template/ }).click();
  const d = page.getByRole("dialog", { name: "New from template" });
  await expect(d.getByRole("radio")).toHaveCount(6);
  await d.getByRole("radio", { name: /Cabinet/ }).check();
  const popup = page.waitForEvent("popup");
  await d.getByRole("button", { name: "Create" }).click();
  const win = await popup;
  await win.waitForFunction(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    () => Object.keys((window as any).__mnwd?.session.store.current().instances ?? {}).length > 20,
  );
  const title = await win.evaluate(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    () => (window as any).__mnwd.session.store.current().meta.title,
  );
  expect(title).toBe("Cabinet with raised-panel doors");
});

for (const [id, units] of [
  ["blank-in", "in"],
  ["blank-mm", "mm"],
] as const)
  test(`the ${id} template is an empty model in ${units} [LIB-01]`, async ({ page }) => {
    await page.goto(`/?template=${id}&e2e`);
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    await page.waitForFunction(() => !!(window as any).__mnwd?.session);
    const m = await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      const cur = (window as any).__mnwd.session.store.current();
      return { parts: Object.keys(cur.instances).length, units: cur.settings.units };
    });
    expect(m).toEqual({ parts: 0, units });
  });

for (const id of ["end-table", "bookcase", "box"])
  test(`the ${id} template opens [LIB-01]`, async ({ page }) => {
    await page.goto(`/?template=${id}&e2e`);
    await page.waitForFunction(
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      () => Object.keys((window as any).__mnwd?.session.store.current().instances ?? {}).length > 4,
    );
  });
