import { describe, expect, test } from "bun:test";
import { flush } from "solid-js";
import { parseEntry, ToolHost } from "../../src/tools/host.ts";
import type { Tool, ToolPointer } from "../../src/tools/tool.ts";

const p = (x: number, y: number) =>
  ({
    x,
    y,
    vp: {},
    hit: () => undefined,
    shift: false,
    ctrl: false,
    alt: false,
    pressure: 0.5,
    pointerType: "pen",
  }) as unknown as ToolPointer;
const key = (k: string) =>
  ({ key: k, ctrlKey: false, metaKey: false, altKey: false }) as KeyboardEvent;

function recorder(id: "select" | "create") {
  const log: string[] = [];
  let dragging = false;
  const tool: Tool = {
    id,
    prompt: () => `${id} prompt`,
    onHover: (q) => log.push(`hover ${q.x}`),
    onDown: (q) => {
      dragging = true;
      log.push(`down ${q.x}`);
    },
    onDrag: (q) => log.push(`drag ${q.x}`),
    onUp: (q, click) => {
      dragging = false;
      log.push(`up ${q.x} ${click}`);
    },
    onKey: (e) => {
      if (e.key !== "Escape" || !dragging) return false;
      log.push("esc");
      dragging = false;
      return true;
    },
    onCancel: () => log.push("cancel"),
    entry: () => (dragging ? { labels: ["L", "W"] } : undefined),
    onEntry: (v) => {
      dragging = false;
      log.push(`entry ${v.join(",")}`);
    },
    dispose: () => log.push("dispose"),
  };
  return { tool, log };
}

describe("tool host", () => {
  test("pointer events reach the tool; hover pauses while pressed", () => {
    const sel = recorder("select");
    const host = new ToolHost({ units: () => "in", factories: {}, fallback: () => sel.tool });
    host.hover(p(1, 0), { x: 0, y: 0 });
    host.down(p(2, 0), { x: 0, y: 0 });
    host.hover(p(3, 0), { x: 0, y: 0 });
    host.drag(p(4, 0), { x: 0, y: 0 });
    host.up(p(5, 0), false);
    host.drag(p(6, 0), { x: 0, y: 0 });
    expect(sel.log).toEqual(["hover 1", "down 2", "drag 4", "up 5 false"]);
  });

  test("switching tools cancels and disposes the old one", () => {
    const sel = recorder("select");
    const cre = recorder("create");
    const host = new ToolHost({
      units: () => "in",
      factories: { create: () => cre.tool },
      fallback: () => sel.tool,
    });
    host.setTool("create");
    expect(host.active.id).toBe("create");
    flush();
    expect(host.tool().prompt()).toBe("create prompt");
    expect(sel.log).toEqual(["cancel", "dispose"]);
  });

  test("Escape goes to the tool first; unused keys fall through", () => {
    const sel = recorder("select");
    const host = new ToolHost({ units: () => "in", factories: {}, fallback: () => sel.tool });
    expect(host.key(key("Escape"))).toBe(false);
    host.down(p(0, 0), { x: 0, y: 0 });
    expect(host.key(key("Escape"))).toBe(true);
    expect(sel.log.at(-1)).toBe("esc");
  });

  test("a digit during a drag opens exact entry; Enter applies parsed values [SEL-15]", () => {
    const sel = recorder("select");
    const host = new ToolHost({ units: () => "in", factories: {}, fallback: () => sel.tool });
    host.down(p(0, 0), { x: 40, y: 50 });
    expect(host.key(key("2"))).toBe(true);
    flush();
    expect(host.entry()).toMatchObject({ labels: ["L", "W"], initial: "2", x: 40, y: 50 });
    // The release while the box is open doesn't end the operation.
    host.up(p(9, 9), false);
    expect(sel.log).not.toContain("up 9 false");
    expect(host.submitEntry("24, x")).toBe(false);
    flush();
    expect(host.entry()?.error).toBeTruthy();
    expect(host.submitEntry("24, 11 1/4")).toBe(true);
    flush();
    expect(host.entry()).toBeUndefined();
    expect(sel.log.at(-1)).toBe("entry 24,11.25");
  });

  test("entry parsing", () => {
    expect(parseEntry("2' 6\", 12", 2, "in")).toEqual({ values: [30, 12] });
    expect(parseEntry("24 x 12", 2, "in")).toEqual({ values: [24, 12] });
    expect(parseEntry("1, 2, 3", 2, "in")).toHaveProperty("error");
    expect(parseEntry("1,", 2, "in")).toHaveProperty("error");
  });
});
