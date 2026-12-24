import { mkdirSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1600, height: 1000 } });

/** The save picker writes into the origin-private file system, under the suggested name. */
async function setup(page: Page, select = "") {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.showSaveFilePicker = async (o: { suggestedName: string }) => {
      w.__saved = o.suggestedName;
      return (await navigator.storage.getDirectory()).getFileHandle(o.suggestedName, {
        create: true,
      });
    };
  });
  await page.goto(`/?e2e&demo=table${select}`);
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => ((window as any).__mnwd?.scene?.objects.size ?? 0) > 0);
}

async function saved(page: Page, name: string): Promise<string> {
  let text = "";
  await expect
    .poll(async () => {
      text = await page.evaluate(async (n) => {
        try {
          const dir = await navigator.storage.getDirectory();
          return await (await (await dir.getFileHandle(n)).getFile()).text();
        } catch {
          return "";
        }
      }, name);
      return text.length;
    })
    .toBeGreaterThan(100);
  mkdirSync("test-results/exports", { recursive: true });
  writeFileSync(`test-results/exports/${name}`, text);
  return text;
}

test("export the overall sheet as SVG and DXF [OUT-20]", async ({ page }) => {
  await setup(page);
  await page.getByRole("menuitem", { name: "Tools" }).click();
  await page.getByRole("menuitem", { name: "Drawings…" }).click();
  const dlg = page.getByRole("dialog", { name: "Drawings" });
  await dlg.getByRole("button", { name: "Export sheet as SVG…" }).click();
  const svg = await saved(page, "Side table Overall.svg");
  expect(svg).toContain('width="11in" height="8.5in" viewBox="0 0 11 8.5"');
  expect(svg).toContain('<g id="VISIBLE"');
  expect(svg).toContain(">Overall (1 of 2)<");
  await dlg.getByRole("button", { name: "Export sheet as DXF…" }).click();
  const dxf = await saved(page, "Side table Overall.dxf");
  expect(dxf).toContain("AC1009");
  expect(dxf).toContain("\r\nPOLYLINE\r\n");
  expect(dxf).toContain("\r\nOverall (1 of 2)\r\n");
  expect(dxf.trimEnd().endsWith("EOF")).toBe(true);
});

test("export a part's outline at 1:1 [OUT-20]", async ({ page }) => {
  await setup(page, "&select=Top");
  await page.getByRole("menuitem", { name: "File" }).click();
  await page.getByRole("menuitem", { name: "Export part outline as SVG…" }).click();
  const svg = await saved(page, "Top outline.svg");
  // The top is 22 × 18, with a 3/8 margin all round.
  expect(svg).toContain('width="22.75in" height="18.75in"');
  expect(svg).not.toContain('id="DIM"');
  await page.getByRole("menuitem", { name: "File" }).click();
  await page.getByRole("menuitem", { name: "Export part outline as DXF…" }).click();
  const dxf = await saved(page, "Top outline.dxf");
  expect(dxf).toContain("$INSUNITS\r\n70\r\n1");
});
