import "./hook.ts";
import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

const state = (page: Page) =>
  page.evaluate(() => {
    const h = window.__mnwd;
    const m = h?.session.store.model();
    const top = Object.values(m?.instances ?? {}).find((i) => i.name === "Top");
    return {
      explode: h?.session.ui.explode() ?? -1,
      xray: h?.session.ui.xray() ?? false,
      topVisible: top?.visible,
      kind: h?.renderer.viewState().views[0]?.kind,
      q: h?.renderer.viewState().views[0]?.q ?? [],
      saved: Object.values(m?.savedViews ?? {}).map((v) => v.name),
    };
  });

/** Right-click the first view cube and pick `item` from its menu. */
async function viewMenu(page: Page, item: string) {
  await page
    .locator(".view-cube")
    .first()
    .locator(".view-cube-face")
    .last()
    .click({ button: "right" });
  await page
    .getByRole("menu", { name: "Context menu" })
    .getByRole("menuitem", { name: new RegExp(`^${item}( |$)`) })
    .click();
}

test("save a view, change everything, bring it back; draw it on a sheet [VIEW-08]", async ({
  page,
}) => {
  await page.goto("/?template=end-table&e2e");
  await page.waitForFunction(() => (window.__mnwd?.scene?.objects.size ?? 0) > 0);
  // One iso view, the top hidden, exploded, X-ray.
  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: /One view/ }).click();
  await viewMenu(page, "Iso");
  await page.locator(".parts-tree").getByRole("button", { name: "Hide Top" }).click();
  await page.keyboard.press("e");
  await page.keyboard.press("x");
  await expect.poll(async () => (await state(page)).explode).toBeGreaterThan(0);

  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Saved views…" }).click();
  const d = page.getByRole("dialog", { name: "Saved views" });
  await d.getByRole("textbox", { name: "New view name" }).fill("Exploded iso");
  await d.getByRole("button", { name: "Save current view" }).click();
  await expect(d.getByRole("textbox", { name: "Name of Exploded iso" })).toBeVisible();
  await d.getByRole("button", { name: "Done" }).click();
  // As saved (the view's animation long done by now).
  const saved = await state(page);
  expect(saved).toMatchObject({ xray: true, topVisible: false, kind: "iso" });
  expect(saved.saved).toEqual(["Exploded iso"]);

  // Change it all.
  await page.keyboard.press("e");
  await page.keyboard.press("x");
  await page.locator(".parts-tree").getByRole("button", { name: "Show Top" }).click();
  await viewMenu(page, "Front");
  await expect.poll(async () => (await state(page)).kind).toBe("front");
  expect(await state(page)).toMatchObject({ explode: 0, xray: false, topVisible: true });

  // Back again, from the view cube's menu, which lists it under its heading.
  await page
    .locator(".view-cube")
    .first()
    .locator(".view-cube-face")
    .last()
    .click({ button: "right" });
  await expect(page.locator(".context-menu .menu-heading")).toHaveText(["Section", "Saved views"]);
  await page.getByRole("menuitem", { name: "Exploded iso" }).click();
  await expect.poll(async () => (await state(page)).kind).toBe("iso");
  const back = await state(page);
  expect(back).toMatchObject({ explode: saved.explode, xray: true, topVisible: false });
  for (const [i, x] of back.q.entries()) expect(x).toBeCloseTo(saved.q[i] ?? 0, 6);

  // On a sheet: Tools ▸ Drawings…, add a view, draw it from the saved view.
  await page.getByRole("menuitem", { name: "Tools", exact: true }).click();
  await page.getByRole("menuitem", { name: "Drawings…" }).click();
  const dlg = page.getByRole("dialog", { name: "Drawings" });
  await dlg.getByRole("button", { name: "Add sheet" }).click();
  await dlg.getByRole("button", { name: "Add view" }).click();
  await dlg
    .getByRole("combobox", { name: "View direction" })
    .selectOption({ label: "Exploded iso" });
  await expect
    .poll(() =>
      page.evaluate(() => window.__mnwd?.session.store.model().sheets?.at(-1)?.views[0]?.source),
    )
    .toBe(
      await page.evaluate(
        () => Object.keys(window.__mnwd?.session.store.model().savedViews ?? {})[0],
      ),
    );
  const svg = dlg.locator("svg.sheet-svg");
  await expect
    .poll(
      async () => (await svg.locator("path.visible-lines").first().getAttribute("d"))?.length ?? 0,
    )
    .toBeGreaterThan(50);
});
