import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

const pane = (page: Page) => page.locator(".shell-right");

async function select(page: Page, name: string) {
  await page.evaluate((n) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const s = (window as any).__mnwd.session;
    const inst = Object.values(s.store.model().instances).find(
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      (i: any) => i.name === n,
      // biome-ignore lint/suspicious/noExplicitAny: test hook
    ) as any;
    s.selection.set([{ kind: "inst", id: inst.id }]);
  }, name);
}

async function clearSelection(page: Page) {
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.evaluate(() => (window as any).__mnwd.session.selection.set([]));
}

test("a named parameter drives a bound size and position [PARAM-05, MODEL-08]", async ({
  page,
}) => {
  await page.goto("/?e2e&demo=table");
  const p = pane(page);
  await p.getByRole("button", { name: /Parameters/ }).click();
  await p.getByRole("button", { name: "Add parameter" }).click();
  const name = p.getByRole("textbox", { name: "Parameter name param1" });
  await name.fill("leg_len");
  await name.press("Enter");
  const expr = p.getByRole("textbox", { name: "Expression of leg_len" });
  await expr.fill("2' 4");
  await expr.press("Enter");
  await expect(p.getByLabel("Value of leg_len")).toHaveText("28");

  await select(page, "Leg 2");
  const length = p.getByRole("textbox", { name: "Length", exact: true });
  await length.fill("leg_len - 1/2");
  await length.press("Enter");
  await expect(length).toHaveValue("leg_len - 1/2");
  await expect(length).toHaveAttribute("title", "Length = 27 1/2");
  const z = p.getByRole("textbox", { name: "Position Z" });
  await z.fill("leg_len/28");
  await z.press("Enter");

  // An unknown name is an inline error; nothing changes.
  await length.fill("legs - 1");
  await length.press("Enter");
  await expect(length).toHaveAttribute("aria-invalid", "true");
  await length.press("Escape");

  await clearSelection(page);
  await expr.fill("30");
  await expr.press("Enter");
  await select(page, "Leg 2");
  await expect(length).toHaveValue("leg_len - 1/2");
  await expect(length).toHaveAttribute("title", "Length = 29 1/2");
  // The linked copies share the size.
  await select(page, "Leg 4");
  await expect(length).toHaveAttribute("title", "Length = 29 1/2");
  await select(page, "Leg 2");
  await expect(z).toHaveAttribute("title", /^Position Z = 1 1\/16/);

  // Typing a number ends the binding.
  await length.fill("27");
  await length.press("Enter");
  await expect(length).toHaveValue("27");
  await expect(length).not.toHaveClass(/bound/);
  // A used parameter can't be deleted.
  await clearSelection(page);
  await p.getByRole("button", { name: "Delete parameter leg_len" }).click();
  await expect(page.getByText("leg_len is used by Leg 2.")).toBeVisible();
});
