import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

const tree = (page: Page) => page.locator(".parts-tree");
const nameButton = (page: Page, name: string) =>
  tree(page).locator(".tree-name", { hasText: new RegExp(`^[A-Z0-9]*${name}$`) });

test("group into an assembly, rename it, drag a part in, select and hide it as a unit [ORG-01, PROP-06]", async ({
  page,
}) => {
  await page.goto("/?demo=table");
  await nameButton(page, "Front apron").click();
  await nameButton(page, "Back apron").click({ modifiers: ["Shift"] });
  await page.keyboard.press("Control+g");
  const asm = tree(page).locator(".tree-asm");
  await expect(asm).toHaveCount(1);
  await expect(asm.locator(".tree-name")).toHaveText(/Assembly 1/);
  await expect(asm.locator(".tree-badge")).toHaveText("2");
  // The assembly is selected: its properties show.
  const pane = page.locator(".shell-right");
  await expect(pane.locator("[data-context=assembly]")).toBeVisible();
  await expect(pane.getByText("2 parts")).toBeVisible();
  const name = pane.getByRole("textbox", { name: "Assembly name" });
  await name.fill("Aprons");
  await name.press("Enter");
  await expect(asm.locator(".tree-name")).toHaveText(/Aprons/);

  // Drag the shelf onto the assembly's middle: it goes in.
  await nameButton(page, "Shelf").dragTo(asm.locator(".tree-name"));
  await expect(asm.locator(".tree-badge")).toHaveText("3");
  await expect(
    tree(page).getByRole("list", { name: "Aprons parts" }).locator(".tree-name"),
  ).toHaveText([/Front apron/, /Back apron/, /Shelf/]);
  // Hide the whole assembly from its row.
  await tree(page).getByRole("button", { name: "Hide Aprons" }).click();
  await expect(tree(page).getByRole("button", { name: "Show Aprons" })).toBeVisible();
  await expect(tree(page).locator(".tree-row.hidden")).toHaveCount(4);
  await page.keyboard.press("Control+z");
  await expect(tree(page).getByRole("button", { name: "Hide Aprons" })).toBeVisible();

  // Select a member, then its assembly from the Edit menu; ungroup with Ctrl+Shift+G.
  await nameButton(page, "Shelf").click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByRole("menuitem", { name: /Select assembly/ }).click();
  await expect(pane.locator("[data-context=assembly]")).toBeVisible();
  await page.keyboard.press("Control+Shift+g");
  await expect(tree(page).locator(".tree-asm")).toHaveCount(0);
  await expect(tree(page).getByRole("list", { name: "Parts" }).locator(".tree-name")).toHaveCount(
    8,
  );
});

test("copy and paste an assembly brings a new assembly; labels match the cut list [ORG-04]", async ({
  page,
}) => {
  await page.goto("/?demo=table");
  await nameButton(page, "Top").click();
  await nameButton(page, "Shelf").click({ modifiers: ["Shift"] });
  await page.keyboard.press("Control+g");
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await expect(tree(page).locator(".tree-asm .tree-name")).toHaveText([/Assembly 1/, /Assembly 2/]);
  await expect(tree(page).locator(".tree-asm .tree-badge")).toHaveText(["2", "2"]);
  // Labels: every part shows its cut-list letter; the four linked legs share one.
  await expect(nameButton(page, "Leg 1").locator(".tree-label")).toHaveText(/^[A-Z]$/);
  const legLabel = await nameButton(page, "Leg 1").locator(".tree-label").textContent();
  await expect(nameButton(page, "Leg 4").locator(".tree-label")).toHaveText(legLabel ?? "");
  await nameButton(page, "Leg 1").click();
  await expect(
    page.locator(".shell-right").getByRole("textbox", { name: "Part label" }),
  ).toHaveAttribute("placeholder", legLabel ?? "");
});
