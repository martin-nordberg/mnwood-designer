import { expect, test } from "@playwright/test";

test("manifest declares .mnwd file handling and new-window launches", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.ok()).toBe(true);
  const manifest = await res.json();
  expect(manifest.display).toBe("standalone");
  expect(manifest.file_handlers[0].accept["application/vnd.emmenwood.mnwd+json"]).toEqual([
    ".mnwd",
  ]);
  expect(manifest.launch_handler.client_mode).toBe("navigate-new");
});

test("app is installable", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  // Playwright's throwaway profile counts as incognito; any other error is a real problem.
  const errors = installabilityErrors.map((e) => e.errorId).filter((id) => id !== "in-incognito");
  expect(errors).toEqual([]);
});

test("app starts offline after the first load", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  // Reload once so the page is controlled by the service worker.
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Emmenwood Designer" })).toBeVisible();
});
