import { expect, test } from "@playwright/test";

test("leg-corner spike runs in the geometry worker and every check passes", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?spike=geometry");
  await expect(page.getByTestId("summary")).toContainText("All checks passed", { timeout: 15_000 });
  console.log(await page.getByTestId("timings").textContent());
  expect(errors).toEqual([]);
});
