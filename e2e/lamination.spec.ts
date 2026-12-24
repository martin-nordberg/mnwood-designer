import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

test("insert a bent lamination; set plies; edit its path [PART-06]", async ({ page }) => {
  await page.goto("/?template=blank-in&e2e");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => !!(window as any).__mnwd?.scene);
  await page.getByRole("menuitem", { name: "Insert", exact: true }).click();
  await page.getByRole("menuitem", { name: "Bent lamination" }).click();
  const props = page.locator(".shell-right");
  await expect(props.getByRole("combobox", { name: "Part name" })).toHaveValue("Lamination 1");
  await expect(props.getByRole("textbox", { name: "Lamination thickness" })).toHaveValue("3/4");
  const plies = props.getByRole("spinbutton", { name: "Plies" });
  await plies.fill("4");
  await plies.press("Enter");
  await expect(props.getByText(`3/16"`)).toBeVisible();
  await props.getByRole("button", { name: "Edit path…" }).click();
  const d = page.getByRole("dialog", { name: "Edit lamination path" });
  await d.getByRole("button", { name: "Point 2" }).click();
  const across = d.getByRole("textbox", { name: "Across the width (from W-)" });
  await across.fill("2");
  await across.press("Enter");
  await d.getByRole("button", { name: "OK" }).click();
  const shape = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const m = (window as any).__mnwd.session.store.current();
    return (
      Object.values(m.definitions)[0] as {
        shape: { plies: number; path: { segs: { via: number[][] }[] } };
      }
    ).shape;
  });
  expect(shape.plies).toBe(4);
  // 2 across a 4″ plan with 3/8″ kept clear each side: (2 − 3/8) / (4 − 3/4).
  expect(shape.path.segs[0]?.via[0]?.[1]).toBeCloseTo((2 - 0.375) / 3.25, 6);
});
