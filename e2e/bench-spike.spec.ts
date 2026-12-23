import { expect, test } from "@playwright/test";

// E2E_GPU=1 uses the machine's GPU instead of SwiftShader (headless Chrome's software renderer).
if (process.env.E2E_GPU)
  test.use({
    launchOptions: { args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=gl-egl"] },
  });

test("bench-500 loads, edits and orbits in the browser", async ({ page }) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?spike=bench");
  await expect(page.locator(".viewport-area[data-ready=true]")).toBeVisible({ timeout: 30_000 });
  const log = page.getByTestId("bench-log");
  await expect(log).toContainText("Load (key cache)");

  await page.getByRole("button", { name: "Edit test" }).click();
  await expect(log).toContainText("Edit one apron", { timeout: 30_000 });
  await page.getByRole("button", { name: "Orbit test" }).click();
  await expect(log).toContainText("Orbit 5 s", { timeout: 30_000 });
  await page.getByRole("button", { name: "Re-evaluate all" }).click();
  await expect(log).toContainText("no cache", { timeout: 30_000 });

  // Numbers from this machine (headless Chrome); the budgets are judged on the baseline machine.
  const renderer = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    return ext && gl ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "unknown";
  });
  console.log(`${renderer}\n${await log.innerText()}`);
  await page.screenshot({ path: "test-results/bench-500.png" });
  expect(errors).toEqual([]);
});
