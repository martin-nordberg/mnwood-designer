import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

const autosaves = (page: Page) =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("autosave", { create: true });
    const names: string[] = [];
    // biome-ignore lint/suspicious/noExplicitAny: async iterator typing
    for await (const n of (dir as any).keys()) names.push(n);
    return names;
  });

async function dirtyDemo(page: Page) {
  await page.goto("/?demo=table&e2e");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
  await page.locator(".tree-name", { hasText: "Shelf" }).click();
  await page.keyboard.press("Delete");
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return (window as any).__autosave.now();
  });
}

const parts = (page: Page) =>
  page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return Object.keys((window as any).__mnwd?.session.store.current().instances ?? {}).length;
  });

test("a window that closes without saving is offered for recovery [FILE-08, NFR-20]", async ({
  context,
}) => {
  const page = await context.newPage();
  await dirtyDemo(page);
  expect(await autosaves(page)).toHaveLength(1);
  // A second window while the first is alive: its autosave isn't an orphan.
  const second = await context.newPage();
  await second.goto("/?e2e");
  await second.waitForFunction(() => !!(window as unknown as { __autosave?: unknown }).__autosave);
  await second.waitForTimeout(300);
  await expect(second.getByRole("dialog", { name: "Recover unsaved work?" })).toHaveCount(0);
  await second.close();
  // The first window "crashes" (closes with no unload prompt).
  await page.close();

  const fresh = await context.newPage();
  await fresh.goto("/?e2e");
  const dialog = fresh.getByRole("dialog", { name: "Recover unsaved work?" });
  await expect(dialog).toContainText("Side table · 7 parts");
  await dialog.getByRole("button", { name: "Recover" }).click();
  await expect.poll(() => parts(fresh)).toBe(7);
  await expect(fresh.locator(".doc-title")).toHaveAttribute("data-dirty", "true");
  // Recovered under this window's session; the old autosave is gone.
  await expect.poll(async () => (await autosaves(fresh)).length).toBe(1);
  const mine = await fresh.evaluate(
    () => (window as unknown as { __autosave: { id: string } }).__autosave.id,
  );
  expect(await autosaves(fresh)).toEqual([`${mine}.json`]);

  // Saving the file deletes the autosave.
  await fresh.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    w.showSaveFilePicker = async () =>
      (await navigator.storage.getDirectory()).getFileHandle("recovered.mnwd", { create: true });
  });
  await fresh.keyboard.press("Control+Shift+S");
  await expect(fresh.locator(".doc-title")).toHaveAttribute("data-dirty", "false");
  await expect.poll(() => autosaves(fresh)).toEqual([]);
});

test("Discard drops the orphaned autosaves; Not now keeps them [FILE-08]", async ({ context }) => {
  const page = await context.newPage();
  await dirtyDemo(page);
  await page.close();
  const a = await context.newPage();
  await a.goto("/?e2e");
  const dialog = a.getByRole("dialog", { name: "Recover unsaved work?" });
  await dialog.getByRole("button", { name: "Not now" }).click();
  expect(await autosaves(a)).toHaveLength(1);
  await a.close();
  const b = await context.newPage();
  await b.goto("/?e2e");
  await b
    .getByRole("dialog", { name: "Recover unsaved work?" })
    .getByRole("button", { name: "Discard" })
    .click();
  await expect.poll(() => autosaves(b)).toEqual([]);
  expect(await parts(b)).toBe(0);
});
