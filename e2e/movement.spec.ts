import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

/** The test hook's shape, as far as these tests use it. */
interface Hook {
  scene?: unknown;
  session: {
    store: { current(): Model };
    problems: { all(): { kind: string; message: string }[] };
  };
}
interface Model {
  instances: Record<string, { name: string; defId: string }>;
  definitions: Record<string, { gluedUp?: { boards: number } }>;
}
declare global {
  interface Window {
    __mnwd?: Hook;
  }
}

test("cross-grain warnings follow the moisture range; glue-up and movement [GRAIN-02, 03, 05]", async ({
  page,
}) => {
  await page.goto("/?template=cabinet&e2e");
  await page.waitForFunction(() => {
    const s = window.__mnwd?.session;
    return s && Object.keys(s.store.current().instances).length > 0;
  });
  const grain = () =>
    page.evaluate(
      () => window.__mnwd?.session.problems.all().filter((p) => p.kind === "movement").length,
    );
  expect(await grain()).toBe(0);
  // File ▸ Model settings…: a wetter shop.
  await page.getByRole("menuitem", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Model settings…" }).click();
  const d = page.getByRole("dialog", { name: "Model settings" });
  const wettest = d.getByRole("spinbutton", { name: "Wettest moisture content" });
  await expect(wettest).toHaveValue("12");
  await wettest.fill("18");
  await wettest.press("Tab");
  await d.getByRole("button", { name: "Done" }).click();
  await expect.poll(grain).toBeGreaterThan(0);
  const msg = await page.evaluate(
    () => window.__mnwd?.session.problems.all().find((p) => p.kind === "movement")?.message,
  );
  expect(msg).toMatch(/needs each side/);

  // The panel: its movement shown, and glued up from 3 boards.
  await page
    .locator(".parts-tree")
    .getByRole("button", { name: "Panel", exact: true })
    .first()
    .click();
  const props = page.locator(".shell-right");
  await expect(props.getByText(/^about .* across its width$/)).toBeVisible();
  const boards = props.getByRole("spinbutton", { name: "Boards glued up" });
  await boards.fill("3");
  await boards.press("Enter");
  const glued = await page.evaluate(() => {
    const m = window.__mnwd?.session.store.current();
    const inst = Object.values(m?.instances ?? {}).find((i) => i.name === "Panel");
    return m?.definitions[inst?.defId ?? ""]?.gluedUp;
  });
  expect(glued).toEqual({ boards: 3 });
});

test("the frame-and-panel gap follows the panel's width until it's typed [GRAIN-03]", async ({
  page,
}) => {
  await page.goto("/?template=blank-in&e2e");
  await page.waitForFunction(() => !!window.__mnwd?.scene);
  await page.getByRole("menuitem", { name: "Insert", exact: true }).click();
  await page.getByRole("menuitem", { name: "Frame and panel…" }).click();
  const d = page.getByRole("dialog", { name: "Frame and panel" });
  const gap = d.getByRole("textbox", { name: "Panel gap (each side)" });
  const first = await gap.inputValue();
  await expect(d.getByText(/The panel moves about/)).toBeVisible();
  await d.getByRole("textbox", { name: "Width", exact: true }).fill("40");
  await expect(gap).not.toHaveValue(first);
  await gap.fill("1/4");
  await d.getByRole("textbox", { name: "Width", exact: true }).fill("20");
  await expect(gap).toHaveValue("1/4");
  await d.getByRole("button", { name: "Cancel" }).click();
});
