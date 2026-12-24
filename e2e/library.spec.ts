import { expect, type Page, test } from "@playwright/test";

/** Page coordinates of a world point in the Front view. */
async function frontPoint(page: Page, p: [number, number, number]) {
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

test.use({ viewport: { width: 1400, height: 1000 } });

const tree = (page: Page) => page.locator(".parts-tree");
const nameButton = (page: Page, name: string) =>
  tree(page).locator(".tree-name", { hasText: new RegExp(`^[A-Z0-9]*${name}$`) });
const menu = async (page: Page, top: string, item: RegExp) => {
  await page.getByRole("menuitem", { name: top, exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
};

test("save an assembly to the library, and insert it into another model [ORG-03, LIB-02]", async ({
  page,
}) => {
  await page.goto("/?demo=table");
  await nameButton(page, "Top").click();
  await nameButton(page, "Shelf").click({ modifiers: ["Shift"] });
  await page.keyboard.press("Control+g");
  await menu(page, "Edit", /Save to library/);
  const dialog = page.getByRole("dialog");
  const name = dialog.getByRole("textbox", { name: "Name" });
  await expect(name).toHaveValue("Assembly 1");
  await name.fill("Tabletop");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved Tabletop to the library")).toBeVisible();

  // A fresh model in the same browser: the library is still there.
  await page.goto("/?demo=table");
  await expect(nameButton(page, "Top")).toBeVisible();
  await menu(page, "Tools", /Library/);
  const lib = page.getByRole("dialog");
  const saved = lib.getByRole("table", { name: "Saved assemblies" });
  await expect(saved.getByRole("textbox", { name: "Name of Tabletop" })).toHaveValue("Tabletop");
  await expect(saved).toContainText("2 parts, inches");
  await saved.getByRole("button", { name: "Insert" }).click();
  await expect(lib).toBeHidden();
  const asm = tree(page).locator(".tree-asm");
  await expect(asm.locator(".tree-name")).toHaveText(/Tabletop/);
  await expect(asm.locator(".tree-badge")).toHaveText("2");
  await expect(page.locator(".shell-right [data-context=assembly]")).toBeVisible();
  // One undo step takes it out again.
  await page.keyboard.press("Control+z");
  await expect(tree(page).locator(".tree-asm")).toHaveCount(0);
  await expect(tree(page).getByRole("list", { name: "Parts" }).locator(".tree-name")).toHaveCount(
    8,
  );
});

test("save a joint preset and apply it to a joint [JOIN-11]", async ({ page }) => {
  await page.goto("/?demo=table&e2e");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const objs = [...((window as any).__mnwd?.scene?.objects.values() ?? [])] as {
      geometryKey: string;
    }[];
    return objs.length === 8 && objs.every((o) => !o.geometryKey.startsWith("blank:"));
  });
  await page.getByRole("combobox", { name: "Joint type" }).selectOption("mortiseTenon");
  const leg = await frontPoint(page, [19, 0, 15]);
  await page.mouse.click(leg.x, leg.y);
  const apron = await frontPoint(page, [10, 0, 25]);
  await page.mouse.click(apron.x, apron.y);
  const props = page.locator(".shell-right");
  const length = props.locator('[data-param="length"]');
  await length.getByRole("checkbox", { name: "Auto" }).uncheck();
  const field = length.getByRole("textbox", { name: "Tenon length", exact: true });
  await field.fill("1 1/4");
  await field.press("Enter");
  await props.getByRole("button", { name: "Save as preset…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Name" }).fill("Long tenon");
  await dialog.getByRole("button", { name: "Save" }).click();
  const preset = props.getByRole("combobox", { name: "Joint preset" });
  await expect(preset.locator("option:checked")).toHaveText("Long tenon");
  await props.getByRole("button", { name: "Reset to defaults" }).click();
  await expect(preset.locator("option:checked")).toHaveText("None");
  await expect(length.getByRole("checkbox", { name: "Auto" })).toBeChecked();
  await preset.selectOption({ label: "Long tenon" });
  await expect(length.getByRole("checkbox", { name: "Auto" })).not.toBeChecked();
  await expect(field).toHaveValue("1 1/4");
  // It's in the library too.
  await menu(page, "Tools", /Library/);
  await expect(page.getByRole("table", { name: "Joint presets" })).toContainText(
    "Mortise and tenon, 1 set",
  );
});
