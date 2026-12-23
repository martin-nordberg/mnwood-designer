import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

const bench = readFileSync(new URL("../tests/fixtures/bench-500.mnwd", import.meta.url), "utf8");

/** Write `text` to an OPFS file; returns nothing, the handle stays in the page. */
async function writeOpfs(page: Page, name: string, text: string) {
  await page.evaluate(
    async ({ name, text }) => {
      const dir = await navigator.storage.getDirectory();
      const h = await dir.getFileHandle(name, { create: true });
      const w = await h.createWritable();
      await w.write(text);
      await w.close();
    },
    { name, text },
  );
}

async function loadOpfs(page: Page, name: string) {
  await page.evaluate(async (name) => {
    const dir = await navigator.storage.getDirectory();
    const h = await dir.getFileHandle(name);
    type Hooks = { load(h: FileSystemFileHandle, source: string): Promise<void> };
    await (window as unknown as { __fileSpike: Hooks }).__fileSpike.load(h, "Test");
  }, name);
}

async function openSpike(page: Page) {
  await page.goto("/?spike=file");
  await expect(page.locator("body[data-file-spike-ready=true]")).toBeAttached();
}

test("opens and validates bench-500, saves gzip, and reopens it", async ({ page }) => {
  await openSpike(page);
  await writeOpfs(page, "bench.mnwd", bench);
  await loadOpfs(page, "bench.mnwd");
  await expect(page.getByTestId("loaded")).toContainText("500 parts · 288 joints");

  await page.getByLabel("Compress").check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("file-log")).toContainText("gzip");
  const magic = await page.evaluate(async () => {
    const dir = await navigator.storage.getDirectory();
    const f = await (await dir.getFileHandle("bench.mnwd")).getFile();
    return [...new Uint8Array(await f.slice(0, 2).arrayBuffer())];
  });
  expect(magic).toEqual([0x1f, 0x8b]);

  await loadOpfs(page, "bench.mnwd");
  await expect(page.getByTestId("file-log")).toContainText(/Test: bench\.mnwd · \d+ KB gzip/);
});

test("asks before overwriting a file changed by another program", async ({ page }) => {
  await openSpike(page);
  await writeOpfs(page, "changed.mnwd", bench);
  await loadOpfs(page, "changed.mnwd");
  await page.waitForTimeout(20); // let the clock move so lastModified differs
  await writeOpfs(page, "changed.mnwd", bench.replace("Benchmark: 500 boards", "Edited elsewhere"));
  let asked = "";
  page.once("dialog", (d) => {
    asked = d.message();
    void d.accept();
  });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("file-log")).toContainText("Saved changed.mnwd");
  expect(asked).toContain("changed by another program");
});

test("a bad file is refused and the open model is kept", async ({ page }) => {
  await openSpike(page);
  await writeOpfs(page, "good.mnwd", bench);
  await loadOpfs(page, "good.mnwd");
  await writeOpfs(page, "bad.mnwd", bench.replace(/("shape": \{\s*"length": )/, '$1"x", "was": '));
  await loadOpfs(page, "bad.mnwd");
  await expect(page.getByTestId("file-error")).toContainText("damaged or incomplete");
  await expect(page.getByTestId("file-error")).toContainText(".shape.length");
  await expect(page.getByTestId("loaded")).toContainText("500 parts");
});

test("hands a file to a new window through IndexedDB", async ({ page, context }) => {
  await openSpike(page);
  await writeOpfs(page, "handoff.mnwd", bench);
  const popupPromise = context.waitForEvent("page");
  await page.evaluate(async () => {
    const dir = await navigator.storage.getDirectory();
    const h = await dir.getFileHandle("handoff.mnwd");
    type Hooks = { openInNewWindow(h: FileSystemFileHandle): Promise<Window | null> };
    await (window as unknown as { __fileSpike: Hooks }).__fileSpike.openInNewWindow(h);
  });
  const popup = await popupPromise;
  await expect(popup.getByTestId("loaded")).toContainText("from Handoff");
  expect(popup.url()).not.toContain("handoff=");
  await expect(popup).toHaveTitle(/Benchmark: 500 boards/);
});
