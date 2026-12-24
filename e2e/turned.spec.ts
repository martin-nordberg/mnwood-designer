import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

test("insert a turned leg; edit its profile and square sections [PART-04]", async ({ page }) => {
  await page.goto("/?template=blank-in&e2e");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => !!(window as any).__mnwd?.scene);
  await page.getByRole("menuitem", { name: "Insert", exact: true }).click();
  await page.getByRole("menuitem", { name: "Turned part" }).click();
  const props = page.locator(".shell-right");
  await expect(props.getByRole("combobox", { name: "Part name" })).toHaveValue("Turning 1");
  await expect(props.getByRole("textbox", { name: "Blank size" })).toHaveValue("1 3/4");
  await expect(props.getByRole("textbox", { name: "Square 1 from" })).toHaveValue("22 1/2");
  // The part builds.
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const objs = [...((window as any).__mnwd?.scene?.objects.values() ?? [])];
    return (
      objs.length === 1 &&
      objs.every((o: { geometryKey: string }) => !o.geometryKey.startsWith("blank:"))
    );
  });
  // A second square section, then the profile editor: move a point, OK.
  await props.getByRole("button", { name: "Add square section" }).click();
  await expect(props.getByRole("textbox", { name: "Square 2 from" })).toBeVisible();
  await props.getByRole("button", { name: "Edit profile…" }).click();
  const d = page.getByRole("dialog", { name: "Edit turning profile" });
  await d.getByRole("button", { name: "Point 1" }).click();
  await d.getByRole("textbox", { name: "Diameter" }).fill("1");
  await d.getByRole("textbox", { name: "Diameter" }).press("Enter");
  await d.getByRole("button", { name: "OK" }).click();
  const start = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const m = (window as any).__mnwd.session.store.current();
    return (Object.values(m.definitions)[0] as { shape: { profile: { start: number[] } } }).shape
      .profile.start;
  });
  expect(start[1]).toBeCloseTo(1 / 1.75, 6);
});
