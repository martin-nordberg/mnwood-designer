import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

const pane = (page: import("@playwright/test").Page) => page.locator(".shell-right");

test("nothing selected shows the model's settings [PROP-04]", async ({ page }) => {
  await page.goto("/?demo=table");
  const p = pane(page);
  await expect(p.locator("[data-context=model]")).toBeVisible();
  await expect(p.getByText("Inches")).toBeVisible();
  await p.getByRole("textbox", { name: "Title" }).fill("Hall table");
  await p.getByRole("textbox", { name: "Title" }).press("Enter");
  await expect(page.locator(".doc-title")).toHaveText("• Hall table");
  await page.keyboard.press("Control+z");
  await expect(page.locator(".doc-title")).toHaveText("Side table");
});

test("a part shows size, position, material, linked copies and accordions [PROP-01, PROP-02]", async ({
  page,
}) => {
  await page.goto("/?demo=table&select=Leg 2");
  const p = pane(page);
  await expect(p.locator("[data-context=part]")).toBeVisible();
  await expect(p.getByRole("combobox", { name: "Part name" })).toHaveValue("Leg 2");
  await expect(p.getByRole("textbox", { name: "Length", exact: true })).toHaveValue("27 1/4");
  await expect(p.getByRole("textbox", { name: "Thickness", exact: true })).toHaveValue("1 3/4");
  await expect(p.getByText("2 of 4")).toBeVisible();
  // 1 3/4 + 1/4 allowance → 8/4 rough [R-5]
  await expect(
    p.getByRole("combobox", { name: "Rough thickness" }).locator("option:checked"),
  ).toHaveText("Auto (8/4)");
  await expect(p.getByRole("button", { name: /Joints/ })).toBeVisible();
  await expect(p.getByRole("button", { name: /Shaping/ })).toBeVisible();
  // The mirrored leg's local origin is at x = 20 (its max-x corner); position is from the UCS origin.
  await expect(p.getByRole("textbox", { name: "Position X" })).toHaveValue("18 1/4");
});

test("editing a size is one undo step and changes every linked copy [PROP-09, DUP-07]", async ({
  page,
}) => {
  await page.goto("/?demo=table&select=Leg 1");
  const p = pane(page);
  const length = p.getByRole("textbox", { name: "Length", exact: true });
  await length.fill("30");
  await length.press("Enter");
  await expect(length).toHaveValue("30");
  // Slider drag: one undo step.
  const slider = p.getByRole("slider", { name: "Width slider" });
  const b = await slider.boundingBox();
  if (!b) throw new Error("no slider");
  await page.mouse.move(b.x + 10, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + 20, b.y + b.height / 2, { steps: 5 });
  await page.mouse.up();
  const width = await p.getByRole("textbox", { name: "Width", exact: true }).inputValue();
  expect(width).not.toBe("1 3/4");
  await page.locator("body").press("Control+z");
  await expect(p.getByRole("textbox", { name: "Width", exact: true })).toHaveValue("1 3/4");
  await page.locator("body").press("Control+z");
  await expect(length).toHaveValue("27 1/4");
});

test("material, grain and flags edit the part", async ({ page }) => {
  await page.goto("/?demo=table&select=Top");
  const p = pane(page);
  await p.getByRole("combobox", { name: "Material" }).selectOption({ label: "White oak" });
  await expect(p.getByRole("checkbox", { name: "Quartersawn" })).toBeVisible();
  await p.getByRole("checkbox", { name: "Quartersawn" }).check();
  await p.getByRole("combobox", { name: "Grain direction" }).selectOption("W");
  await p.getByRole("checkbox", { name: "In cut list" }).uncheck();
  await expect(p.getByRole("checkbox", { name: "In cut list" })).not.toBeChecked();
  await expect(p.getByRole("combobox", { name: "Grain direction" })).toHaveValue("W");
});

test("size and position arrows stop at the nearest part; typing goes past [MEAS-05, COLL-03]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e&select=Top");
  const p = page.locator(".shell-right");
  const z = p.getByRole("textbox", { name: "Position Z", exact: true });
  await expect(z).toHaveValue("27 1/4");
  // The top rests on the legs: Decrease does nothing.
  await p.getByRole("button", { name: "Decrease Position Z" }).click();
  await expect(z).toHaveValue("27 1/4");
  await p.getByRole("button", { name: "Increase Position Z" }).click();
  await expect(z).not.toHaveValue("27 1/4");
  // Typed values are accepted even into another part.
  await z.fill("27");
  await z.press("Enter");
  await expect(z).toHaveValue("27");
});
