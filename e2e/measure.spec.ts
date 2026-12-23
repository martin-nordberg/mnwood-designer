import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/?spike=measure");
});

const out = (page: import("@playwright/test").Page, id: string) => page.locator(`#${id}`);

test("typed values commit on Enter; invalid text is marked and not applied; Escape reverts [MEAS-06]", async ({
  page,
}) => {
  const box = page.getByRole("textbox", { name: "Length" });
  await expect(box).toHaveValue("30");
  await box.fill("2' 1/2\" + 3");
  await box.press("Enter");
  await expect(out(page, "value")).toHaveText("27.5");
  await expect(box).toHaveValue("27 1/2");
  await box.fill("12 apples");
  await box.press("Enter");
  await expect(box).toHaveAttribute("aria-invalid", "true");
  await expect(out(page, "value")).toHaveText("27.5");
  await box.press("Escape");
  await expect(box).toHaveValue("27 1/2");
  await expect(box).not.toHaveAttribute("aria-invalid", "true");
  await box.fill("0");
  await box.press("Enter");
  await expect(box).toHaveAttribute("aria-invalid", "true");
  await expect(out(page, "commits")).toHaveText("1");
});

test("arrows step by 1/16, Shift ×10, each click one commit [MEAS-03, MEAS-07]", async ({
  page,
}) => {
  const up = page.getByRole("button", { name: "Increase Length" });
  await up.click();
  await expect(out(page, "value")).toHaveText("30.0625");
  await page.getByRole("button", { name: "Decrease Length" }).click({ modifiers: ["Shift"] });
  await expect(out(page, "value")).toHaveText("29.4375");
  await expect(out(page, "commits")).toHaveText("2");
  // Holding repeats, then commits once.
  const b = await up.boundingBox();
  if (!b) throw new Error("no arrow");
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  await expect(out(page, "commits")).toHaveText("3");
  expect(Number(await out(page, "value").textContent())).toBeGreaterThan(29.4375 + 3 / 16);
});

test("the slider previews while dragging, stops at 1/8, respects the limit and commits once [MEAS-02, MEAS-05, MEAS-08]", async ({
  page,
}) => {
  const slider = page.getByRole("slider", { name: "Length slider" });
  await expect(slider).toHaveAttribute("max", "42");
  const b = await slider.boundingBox();
  if (!b) throw new Error("no slider");
  const y = b.y + b.height / 2;
  await page.mouse.move(b.x + b.width * (30 / 42), y);
  await page.mouse.down();
  for (let i = 1; i <= 5; i++) await page.mouse.move(b.x + b.width * ((30 - i) / 42), y);
  await page.mouse.move(b.x + b.width + 40, y);
  await page.mouse.up();
  await expect(out(page, "commits")).toHaveText("1");
  expect(Number(await out(page, "previews").textContent())).toBeGreaterThan(2);
  const v = Number(await out(page, "value").textContent());
  expect(v).toBe(42);
  await page.mouse.move(b.x + b.width * 0.33, y);
  await page.mouse.down();
  await page.mouse.up();
  const w = Number(await out(page, "value").textContent());
  expect((w * 8) % 1).toBe(0);
});

test("the wheel steps the value, and thickness offers stock quick picks [MEAS-09, MEAS-10]", async ({
  page,
}) => {
  const box = page.getByRole("textbox", { name: "Length" });
  await box.focus();
  await box.hover();
  await page.mouse.wheel(0, -100);
  await page.mouse.wheel(0, -100);
  await expect(out(page, "value")).toHaveText("30.125");
  await expect(out(page, "commits")).toHaveText("1");
  await page
    .getByRole("combobox", { name: "Thickness stock sizes" })
    .selectOption({ label: "1 1/4" });
  await expect(out(page, "thickness")).toHaveText("1.25");
});
