import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

const pane = (page: Page) => page.locator(".shell-right");

/** The drawn color of a part, as #rrggbb. */
const drawnColor = (page: Page, name: string) =>
  page.evaluate((n) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const w = window as any;
    const model = w.__mnwd.session.store.model();
    const inst = Object.values(model.instances).find((i: any) => i.name === n) as { id: string };
    return `#${w.__mnwd.scene.objects.get(inst.id).material.color.getHexString()}`;
  }, name);

test("paint a part from a palette, a recent color and the free picker [MAT-07, MAT-08]", async ({
  page,
}) => {
  await page.goto("/?e2e&demo=table&select=Front apron");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => ((window as any).__mnwd?.scene?.objects.size ?? 0) > 0);
  const p = pane(page);
  const before = await drawnColor(page, "Front apron");
  await p.getByRole("combobox", { name: "Finish" }).selectOption("paint");
  const picker = p.getByRole("group", { name: "Paint colors" });
  await expect(picker).toBeVisible();
  await picker.getByRole("searchbox", { name: "Find a color" }).fill("barn");
  await picker.getByRole("button", { name: "Barn red" }).click();
  await expect(p.getByRole("button", { name: "Paint color: Barn red" })).toBeVisible();
  await expect.poll(() => drawnColor(page, "Front apron")).not.toBe(before);
  const red = await drawnColor(page, "Front apron");
  // The model keeps its copy of the color [MAT-13].
  const colors = await page.evaluate(() =>
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    Object.values((window as any).__mnwd.session.store.model().colors).map((c: any) => c.name),
  );
  expect(colors).toEqual(["Barn red"]);
  // Recent colors, then a free color.
  await expect(picker.getByText("Recent")).toBeVisible();
  await picker.getByLabel("Custom color").fill("#00ff00");
  await picker.getByRole("button", { name: "Use this color" }).click();
  await expect.poll(() => drawnColor(page, "Front apron")).not.toBe(red);
  // Natural again: the material's color, and the model's colors are emptied.
  await p.getByRole("combobox", { name: "Finish" }).selectOption("natural");
  await expect.poll(() => drawnColor(page, "Front apron")).toBe(before);
});

test("palette manager: create, add a color, export and import [MAT-08, MAT-13]", async ({
  page,
}) => {
  await page.goto("/?e2e&demo=table");
  await page.getByRole("menuitem", { name: "Tools" }).click();
  await page.getByRole("menuitem", { name: "Paint palettes…" }).click();
  const dlg = page.getByRole("dialog", { name: "Paint palettes" });
  await expect(dlg).toBeVisible();
  await dlg.getByRole("button", { name: "New", exact: true }).click();
  await dlg.getByRole("textbox", { name: "Palette name" }).fill("Kitchen");
  await dlg.getByRole("textbox", { name: "Palette name" }).press("Enter");
  await dlg.getByRole("button", { name: "Add color" }).click();
  await dlg.getByRole("textbox", { name: "Name 1" }).fill("Butter");
  await dlg.getByRole("textbox", { name: "Name 1" }).press("Tab");
  await expect(dlg.getByRole("listbox", { name: "Palettes" })).toContainText("Kitchen");
  const download = page.waitForEvent("download");
  await dlg.getByRole("button", { name: "Export…" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("Kitchen.palette.json");
  const text = await (await file.createReadStream()).toArray();
  const json = JSON.parse(Buffer.concat(text).toString("utf8"));
  expect(json.palettes[0]).toMatchObject({ name: "Kitchen", colors: [{ name: "Butter" }] });
  // Import it back: a second "Kitchen (2)".
  await dlg.locator("input[type=file]").setInputFiles({
    name: "k.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(json)),
  });
  await expect(dlg.getByRole("listbox", { name: "Palettes" })).toContainText("Kitchen (2)");
  // A bad file is reported, not imported.
  await dlg.locator("input[type=file]").setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from("not json"),
  });
  await expect(page.getByText(/isn't a palette file/)).toBeVisible();
  // Palettes are kept in this browser: still there after a reload.
  await page.waitForTimeout(500);
  await page.reload();
  await page.getByRole("menuitem", { name: "Tools" }).click();
  await page.getByRole("menuitem", { name: "Paint palettes…" }).click();
  await expect(
    page.getByRole("dialog", { name: "Paint palettes" }).getByRole("listbox", { name: "Palettes" }),
  ).toContainText("Kitchen (2)");
});

test("the Sherwin-Williams palette loads on demand and can be hidden [MAT-14]", async ({
  page,
}) => {
  await page.goto("/?e2e&demo=table&select=Top");
  const p = pane(page);
  await p.getByRole("combobox", { name: "Finish" }).selectOption("paint");
  const picker = p.getByRole("group", { name: "Paint colors" });
  const palette = picker.getByRole("combobox", { name: "Palette" });
  await expect(palette.locator("option", { hasText: "Sherwin-Williams" })).toHaveCount(1);
  await palette.selectOption({ label: "Sherwin-Williams" });
  await expect(picker.getByText("Colors are approximate.")).toBeVisible();
  await picker.getByRole("searchbox", { name: "Find a color" }).fill("7008");
  await picker.getByRole("button", { name: "SW 7008 Alabaster" }).click();
  await expect(p.getByRole("button", { name: "Paint color: SW 7008 Alabaster" })).toBeVisible();
  // Hide it in the palette manager: gone from the picker.
  await picker.getByRole("button", { name: "Manage palettes…" }).click();
  const dlg = page.getByRole("dialog", { name: "Paint palettes" });
  await dlg
    .getByRole("listbox", { name: "Palettes" })
    .selectOption({ label: "Sherwin-Williams (built in)" });
  await dlg.getByRole("checkbox", { name: "Show in the paint picker" }).uncheck();
  await dlg.getByRole("button", { name: "Done" }).click();
  await expect(palette.locator("option", { hasText: "Sherwin-Williams" })).toHaveCount(0);
  // The painted part keeps its color: the model has its own copy [MAT-13].
  await expect(p.getByRole("button", { name: "Paint color: SW 7008 Alabaster" })).toBeVisible();
});

test("wood grain textures toggle; stain tints the wood; paint covers the grain [MAT-05, MAT-09]", async ({
  page,
}) => {
  await page.goto("/?e2e&demo=table&select=Top");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => ((window as any).__mnwd?.scene?.objects.size ?? 0) > 0);
  const hasMap = (name: string) =>
    page.evaluate((n) => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      const w = window as any;
      const model = w.__mnwd.session.store.model();
      const inst = Object.values(model.instances).find((i: any) => i.name === n) as { id: string };
      return !!w.__mnwd.scene.objects.get(inst.id).material.map;
    }, name);
  expect(await hasMap("Top")).toBe(false);
  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  await page.getByText("Wood grain textures").click();
  await expect.poll(() => hasMap("Top")).toBe(true);
  await expect.poll(() => hasMap("Shelf")).toBe(true); // plywood

  const p = pane(page);
  const natural = await drawnColor(page, "Top");
  await p.getByRole("combobox", { name: "Finish" }).selectOption("stain");
  await expect(p.getByRole("combobox", { name: "Stain" })).toHaveValue("Clear finish (amber)");
  await p.getByRole("combobox", { name: "Stain" }).selectOption("Dark walnut");
  await expect.poll(() => drawnColor(page, "Top")).not.toBe(natural);
  const finish = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const m = (window as any).__mnwd.session.store.model();
    const inst = Object.values(m.instances).find((i: any) => i.name === "Top") as { defId: string };
    return m.definitions[inst.defId].finish;
  });
  expect(finish).toMatchObject({ kind: "stain", tint: "#5b3a24", strength: 0.75 });
  expect(await hasMap("Top")).toBe(true); // the grain shows through stain

  await p.getByRole("combobox", { name: "Finish" }).selectOption("paint");
  await p
    .getByRole("group", { name: "Paint colors" })
    .getByRole("button", { name: "Navy" })
    .click();
  await expect.poll(() => hasMap("Top")).toBe(false);

  // The choice is a preference: still on after a reload.
  await page.waitForTimeout(500);
  await page.reload();
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => ((window as any).__mnwd?.scene?.objects.size ?? 0) > 0);
  await expect.poll(() => hasMap("Leg 1")).toBe(true);
});
