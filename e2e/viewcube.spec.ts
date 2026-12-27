import { expect, type Page, test } from "@playwright/test";

/** Right-click viewport `n`'s view cube and pick `item` from its menu. */
async function viewMenu(page: Page, n: number, item: string) {
  await page
    .locator(".viewport-frame")
    .nth(n)
    .locator(".view-cube .view-cube-face")
    .last()
    .click({ button: "right" });
  await page
    .getByRole("menu", { name: "Context menu" })
    .getByRole("menuitem", { name: new RegExp(`^${item}( |$)`) })
    .click();
}

test.use({ viewport: { width: 1400, height: 900 } });

test("the view cube shows the orientation; clicking a face picks that view [VIEW-03]", async ({
  page,
}) => {
  await page.goto("/?e2e&demo=table");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => ((window as any).__mnwd?.scene?.objects.size ?? 0) > 0);
  await page.getByRole("button", { name: "One view" }).click();
  await viewMenu(page, 0, "Iso");
  const frame = page.locator(".viewport-frame").first();
  const cube = frame.locator(".view-cube");
  await expect(cube.locator(".view-cube-face")).toHaveCount(3);
  await cube.getByRole("button", { name: "Top view" }).click();
  await expect(frame).toHaveAttribute("data-view", "top");
  await expect(cube.locator(".view-cube-face")).toHaveCount(1, { timeout: 3000 });
  await expect(cube.locator(".view-cube-face.current")).toHaveAttribute("data-face", "top");
  // Keyboard too.
  await viewMenu(page, 0, "Iso");
  await expect(cube.locator(".view-cube-face")).toHaveCount(3);
  await cube.getByRole("button", { name: "Right view" }).focus();
  await page.keyboard.press("Enter");
  await expect(frame).toHaveAttribute("data-view", "right");
});

test("right-click the view cube: every view, in the context menu's look; keyboard and pen too [VIEW-02]", async ({
  page,
}) => {
  await page.goto("/?e2e&demo=table");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => ((window as any).__mnwd?.scene?.objects.size ?? 0) > 0);
  // No drop-down any more: the cube is each viewport's picker.
  await expect(page.locator(".viewport-frame select")).toHaveCount(0);
  const right = page.locator('.viewport-frame[data-view="right"]');
  await right.locator(".view-cube .view-cube-face").last().click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Context menu" });
  await expect(menu).toHaveClass(/menu-list/);
  await expect(menu.getByRole("menuitem")).toHaveText([
    "FrontF",
    "BackB",
    "LeftL",
    "RightR",
    "TopT",
    "BottomU",
    "IsoI",
    // The section commands [VIEW-09].
    "Cut along X",
    "Cut along Y",
    "Cut along Z",
  ]);
  // No saved views yet: the only heading is the section's.
  await expect(menu.locator(".menu-heading")).toHaveText(["Section"]);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  // It changes its own viewport, which becomes the active one.
  await right.locator(".view-cube .view-cube-face").last().click({ button: "right" });
  await menu.getByRole("menuitem", { name: /^Bottom / }).click();
  const frames = page.locator(".viewport-frame");
  await expect(frames.nth(3)).toHaveAttribute("data-view", "bottom");
  await expect(frames.nth(3)).toHaveClass(/active/);
  await expect(menu).toHaveCount(0);
  // Keyboard: Shift+F10 on a focused face.
  const top = frames.nth(0).locator(".view-cube-face").first();
  await top.focus();
  await page.keyboard.press("Shift+F10");
  await expect(menu).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(frames.nth(0)).toHaveAttribute("data-view", "back");
  // A pen held still on the cube opens the menu, and its release picks nothing.
  const face = frames.nth(1).locator(".view-cube-face").first();
  const kind = await frames.nth(1).getAttribute("data-view");
  await face.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const opts = {
      bubbles: true,
      pointerType: "pen",
      button: 0,
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2,
    };
    el.dispatchEvent(new PointerEvent("pointerdown", opts));
    (window as unknown as { __release: () => void }).__release = () => {
      el.dispatchEvent(new PointerEvent("pointerup", opts));
      el.dispatchEvent(new MouseEvent("click", opts));
    };
  });
  await expect(menu).toBeVisible({ timeout: 2000 });
  await page.evaluate(() => (window as unknown as { __release: () => void }).__release());
  await expect(menu).toBeVisible();
  await expect(frames.nth(1)).toHaveAttribute("data-view", kind ?? "");
});

test("save the view as a PNG at twice the view's size [OUT-21]", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.showSaveFilePicker = async (o: { suggestedName: string }) => {
      w.__saved = o.suggestedName;
      return (await navigator.storage.getDirectory()).getFileHandle("view.png", { create: true });
    };
  });
  await page.goto("/?e2e&demo=table");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => ((window as any).__mnwd?.scene?.objects.size ?? 0) > 0);
  await page.getByRole("button", { name: "One view" }).click();
  await page.getByRole("menuitem", { name: "File" }).click();
  await page.getByRole("menuitem", { name: "Save view as PNG…" }).click();
  await expect(page.getByText("View saved as PNG")).toBeVisible();
  const info = await page.evaluate(async () => {
    const f = await (
      await (await navigator.storage.getDirectory()).getFileHandle("view.png")
    ).getFile();
    const bytes = new Uint8Array(await f.arrayBuffer());
    const bmp = await createImageBitmap(f);
    // Sample the middle: the model, not the background.
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext("2d");
    ctx?.drawImage(bmp, 0, 0);
    const data = ctx?.getImageData(0, 0, bmp.width, bmp.height).data ?? new Uint8ClampedArray();
    const colors = new Set<number>();
    for (let i = 0; i < data.length; i += 4 * 997)
      colors.add(((data[i] ?? 0) << 16) | ((data[i + 1] ?? 0) << 8) | (data[i + 2] ?? 0));
    const frame = document.querySelector(".viewport-frame")?.getBoundingClientRect();
    return {
      sig: Array.from(bytes.slice(1, 4))
        .map((b) => String.fromCharCode(b))
        .join(""),
      width: bmp.width,
      height: bmp.height,
      frameW: frame?.width ?? 0,
      frameH: frame?.height ?? 0,
      colors: colors.size,
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      name: (window as any).__saved,
    };
  });
  expect(info.sig).toBe("PNG");
  expect(info.name).toBe("Side table.png");
  expect(Math.abs(info.width - 2 * info.frameW)).toBeLessThanOrEqual(4);
  expect(Math.abs(info.height - 2 * info.frameH)).toBeLessThanOrEqual(4);
  expect(info.colors).toBeGreaterThan(5); // the model is drawn, not just the background
});

test("ease edges, model-wide and per part [SHAPE-11]", async ({ page }) => {
  await page.goto("/?e2e&demo=table&select=Top");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => ((window as any).__mnwd?.scene?.objects.size ?? 0) > 0);
  const tris = (name: string) =>
    page.evaluate((n) => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      const w = (window as any).__mnwd;
      const m = w.session.store.model();
      const id = Object.values(m.instances).find((i: any) => i.name === n) as
        | { id: string }
        | undefined;
      const obj = id && w.scene.objects.get(id.id);
      const g = obj?.mesh?.geometry;
      return g ? (g.index ? g.index.count : g.attributes.position.count) / 3 : 0;
    }, name);
  const before = await tris("Top");
  expect(before).toBeGreaterThan(0);
  const props = page.getByRole("complementary", { name: "Properties" });
  await props.getByRole("combobox", { name: "Part ease edges" }).selectOption({ label: "1/32" });
  await expect.poll(() => tris("Top")).toBeGreaterThan(before);
  const legBefore = await tris("Leg 1");
  // Model-wide: the legs ease too; the top keeps its own setting.
  await page.keyboard.press("Escape");
  await page
    .getByRole("combobox", { name: "Ease edges", exact: true })
    .selectOption(String(1 / 16));
  await expect.poll(() => tris("Leg 1")).toBeGreaterThan(legBefore);
  const m = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const s = (window as any).__mnwd.session.store.model();
    return {
      model: s.settings.easeEdges,
      top: Object.values(s.definitions)
        .map((d: any) => d.ease)
        .filter((e) => e !== undefined),
    };
  });
  expect(m).toEqual({ model: 1 / 16, top: [1 / 32] });
});
