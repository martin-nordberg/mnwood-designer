import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

test("insert a shaped part; edit its outline [PART-05]", async ({ page }) => {
  await page.goto("/?template=blank-in&e2e");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => !!(window as any).__mnwd?.scene);
  await page.getByRole("menuitem", { name: "Insert", exact: true }).click();
  await page.getByRole("menuitem", { name: "Shaped part" }).click();
  const props = page.locator(".shell-right");
  await expect(props.getByRole("combobox", { name: "Part name" })).toHaveValue("Shaped part 1");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const objs = [...((window as any).__mnwd?.scene?.objects.values() ?? [])];
    return (
      objs.length === 1 &&
      objs.every((o: { geometryKey: string }) => !o.geometryKey.startsWith("blank:"))
    );
  });
  await props.getByRole("button", { name: "Edit outline…" }).click();
  const d = page.getByRole("dialog", { name: "Edit outline" });
  // Closed: the last point isn't shown (it's the first).
  await expect(d.getByRole("button", { name: /^Point \d+$/ })).toHaveCount(7);
  await d.getByRole("button", { name: "Point 2" }).click();
  const along = d.getByRole("textbox", { name: "Along the length (from L-)" });
  await along.fill("2");
  await along.press("Enter");
  await d.getByRole("button", { name: "OK" }).click();
  const outline = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const m = (window as any).__mnwd.session.store.current();
    return (Object.values(m.definitions)[0] as { shape: { outline: { segs: { to: number[] }[] } } })
      .shape.outline;
  });
  expect(outline.segs[0]?.to[0]).toBeCloseTo(2 / 6, 6);
  // One undo step.
  await page.keyboard.press("Control+z");
  const back = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const m = (window as any).__mnwd.session.store.current();
    return (Object.values(m.definitions)[0] as { shape: { outline: { segs: { to: number[] }[] } } })
      .shape.outline.segs[0]?.to[0];
  });
  expect(back).toBeCloseTo(0.3, 6);
});
