import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

/** Replace the native pickers: Open returns OPFS file `__pick`, Save As creates `__saveAs`. */
async function stubPickers(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const dir = () => navigator.storage.getDirectory();
    w.showOpenFilePicker = async () => [await (await dir()).getFileHandle(w.__pick as string)];
    w.showSaveFilePicker = async (o: { suggestedName: string }) =>
      (await dir()).getFileHandle((w.__saveAs as string) ?? o.suggestedName, { create: true });
  });
}

const opfsText = (page: Page, name: string) =>
  page.evaluate(async (name) => {
    const dir = await navigator.storage.getDirectory();
    return (await (await dir.getFileHandle(name)).getFile()).text();
  }, name);

const writeOpfs = (page: Page, name: string, text: string) =>
  page.evaluate(
    async ({ name, text }) => {
      const dir = await navigator.storage.getDirectory();
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(text);
      await w.close();
    },
    { name, text },
  );

const partCount = (page: Page) =>
  page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return Object.keys((window as any).__mnwd.session.store.current().instances).length;
  });

async function demo(page: Page) {
  await stubPickers(page);
  await page.goto("/?demo=table&e2e");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
}

test("Save As, the dirty marker, Save, and Open in a fresh window [FILE-01..05]", async ({
  page,
}) => {
  await demo(page);
  await expect(page).toHaveTitle("Side table — Emmenwood Designer");
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__saveAs = "table.mnwd";
  });
  await page.keyboard.press("Control+Shift+S");
  await expect(page.locator(".doc-file")).toHaveText(" — table.mnwd");
  await expect(page).toHaveTitle("table — Emmenwood Designer");
  expect(JSON.parse(await opfsText(page, "table.mnwd")).model.meta.title).toBe("Side table");

  // An edit marks the window dirty; Save clears it and writes the change.
  await page.locator(".tree-name", { hasText: "Shelf" }).click();
  await page.keyboard.press("Delete");
  await expect(page).toHaveTitle("• table — Emmenwood Designer");
  await expect(page.locator(".doc-title")).toHaveAttribute("data-dirty", "true");
  await page.keyboard.press("Control+s");
  await expect(page).toHaveTitle("table — Emmenwood Designer");
  const saved = JSON.parse(await opfsText(page, "table.mnwd"));
  expect(Object.keys(saved.model.instances)).toHaveLength(7);

  // A new window opens it in place: it holds an empty, untouched model.
  await page.goto("/?e2e");
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__pick = "table.mnwd";
  });
  await page.keyboard.press("Control+o");
  await expect.poll(() => partCount(page)).toBe(7);
  await expect(page).toHaveTitle("table — Emmenwood Designer");
});

test("a bad file leaves the model alone and says why [NFR-22, FILE-09]", async ({ page }) => {
  // An empty window, so files open here.
  await stubPickers(page);
  await page.goto("/?e2e");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return !!(window as any).__mnwd?.session;
  });
  await writeOpfs(page, "junk.mnwd", "{ this is not json");
  await writeOpfs(
    page,
    "future.mnwd",
    JSON.stringify({ format: "mnwd", formatVersion: 999, appVersion: "9.9.9", model: {} }),
  );
  await writeOpfs(
    page,
    "broken.mnwd",
    JSON.stringify({ format: "mnwd", formatVersion: 1, appVersion: "0.1.0", model: { meta: 3 } }),
  );
  for (const [name, text] of [
    ["junk.mnwd", "not valid JSON"],
    ["future.mnwd", "newer version"],
    ["broken.mnwd", "damaged or incomplete"],
  ]) {
    await page.evaluate((n) => {
      (window as unknown as Record<string, unknown>).__pick = n;
    }, name);
    await page.keyboard.press("Control+o");
    const dialog = page.getByRole("dialog", { name: `Couldn't open ${name}` });
    await expect(dialog).toContainText(text as string);
    await dialog.getByRole("button", { name: "OK" }).click();
    expect(await partCount(page)).toBe(0);
    await expect(page).toHaveTitle("Untitled — Emmenwood Designer");
  }
});

test("saving over a file changed elsewhere asks first [FILE-12]", async ({ page }) => {
  await demo(page);
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__saveAs = "shared.mnwd";
  });
  await page.keyboard.press("Control+Shift+S");
  await expect(page.locator(".doc-file")).toHaveText(" — shared.mnwd");
  await page.waitForTimeout(30);
  const elsewhere = (await opfsText(page, "shared.mnwd")).replace("Side table", "Edited elsewhere");
  await writeOpfs(page, "shared.mnwd", elsewhere);
  await page.keyboard.press("Control+s");
  const dialog = page.getByRole("dialog", { name: "The file changed on disk" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(await opfsText(page, "shared.mnwd")).toContain("Edited elsewhere");
  await page.keyboard.press("Control+s");
  await dialog.getByRole("button", { name: "Replace it" }).click();
  await expect.poll(() => opfsText(page, "shared.mnwd")).not.toContain("Edited elsewhere");
});

test("leaving with unsaved changes asks [FILE-05]", async ({ page }) => {
  await demo(page);
  await page.locator(".tree-name", { hasText: "Shelf" }).click();
  await page.keyboard.press("Delete");
  await expect(page.locator(".doc-title")).toHaveAttribute("data-dirty", "true");
  let asked = "";
  page.on("dialog", async (d) => {
    asked = d.type();
    await d.dismiss();
  });
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => asked).toBe("beforeunload");
});

test("one model per window: Open from a busy window opens a new one [FILE-11]", async ({
  page,
  context,
}) => {
  await demo(page);
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__saveAs = "other.mnwd";
  });
  await page.keyboard.press("Control+Shift+S");
  await expect(page.locator(".doc-file")).toHaveText(" — other.mnwd");
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__pick = "other.mnwd";
  });
  const [popup] = await Promise.all([
    context.waitForEvent("page"),
    page.keyboard.press("Control+o"),
  ]);
  await popup.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return (
      Object.keys((window as any).__mnwd?.session.store.current().instances ?? {}).length === 8
    );
  });
  await expect(popup).toHaveTitle("other — Emmenwood Designer");
  // The one-time token is gone from the URL, and this window still has its own model.
  expect(new URL(popup.url()).searchParams.has("handoff")).toBe(false);
  expect(await partCount(page)).toBe(8);
});

test("copy in one window, paste in another [FILE-11]", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await demo(page);
  await page.locator(".tree-name", { hasText: "Shelf" }).click();
  await page.keyboard.press("Control+c");
  const other = await context.newPage();
  await other.goto("/?e2e");
  await other.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return !!(window as any).__mnwd?.session;
  });
  await other.locator(".viewport-canvas").click({ position: { x: 5, y: 5 } });
  await other.keyboard.press("Control+v");
  await expect.poll(() => partCount(other)).toBe(1);
  expect(
    await other.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      return Object.values((window as any).__mnwd.session.store.current().instances).map(
        (i: any) => i.name,
      );
    }),
  ).toEqual(["Shelf"]);
});

test("recent files: newest first, no repeats, open one, clear [FILE-06]", async ({ page }) => {
  await demo(page);
  for (const name of ["a.mnwd", "b.mnwd", "a.mnwd"]) {
    await page.evaluate((n) => {
      (window as unknown as Record<string, unknown>).__saveAs = n;
    }, name);
    await page.keyboard.press("Control+Shift+S");
    await expect(page.locator(".doc-file")).toHaveText(` — ${name}`);
  }
  // A fresh, empty window lists them and opens one in place.
  await page.goto("/?e2e");
  await page.getByRole("menuitem", { name: "File" }).click();
  const items = page.locator(".recent-item .menu-label");
  await expect(items).toHaveText(["a.mnwd", "b.mnwd"]);
  await page.locator(".recent-item", { hasText: "b.mnwd" }).click();
  await expect.poll(() => partCount(page)).toBe(8);
  await expect(page).toHaveTitle("b — Emmenwood Designer");
  await page.getByRole("menuitem", { name: "File" }).click();
  await expect(items).toHaveText(["b.mnwd", "a.mnwd"]);
  await page.getByRole("menuitem", { name: "Clear recent files" }).click();
  await page.getByRole("menuitem", { name: "File" }).click();
  await expect(items).toHaveCount(0);
});

test("preferences are per browser: units and steps for new models [HIST-05]", async ({ page }) => {
  await page.goto("/?e2e");
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByRole("menuitem", { name: "Preferences…" }).click();
  const dialog = page.getByRole("dialog", { name: "Preferences" });
  await dialog.getByLabel("Units for new models").selectOption("mm");
  const slider = dialog.getByRole("textbox", { name: "Slider step" });
  await expect(slider).toHaveValue("5");
  await slider.fill("2.5");
  await slider.press("Enter");
  await dialog.getByRole("button", { name: "Done" }).click();
  // Saved shortly after; a new window starts in millimeters with that step.
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return !!(window as any).__mnwd?.session;
  });
  const settings = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const s = (window as any).__mnwd.session.store.current().settings;
    return { units: s.units, slider: s.sliderStep };
  });
  expect(settings).toEqual({ units: "mm", slider: 2.5 });
});
