import { describe, expect, test } from "bun:test";
import { createRoot, createSignal, flush } from "solid-js";
import { createDialogs } from "../../src/app/dialogs.ts";
import { createProblems, type Problem } from "../../src/app/problems.ts";

const problem = (id: string, severity: Problem["severity"]): Problem => ({
  id,
  kind: "overlap",
  severity,
  message: id,
  items: [],
});

describe("problems and dialogs", () => {
  test("problems from several sources are merged, errors first, and sources can leave", () =>
    createRoot((dispose) => {
      const problems = createProblems();
      const [a, setA] = createSignal<Problem[]>([problem("w1", "warning")]);
      problems.register("a", a);
      const remove = problems.register("b", () => [problem("e1", "error")]);
      flush();
      expect(problems.all().map((p) => p.id)).toEqual(["e1", "w1"]);
      setA([]);
      remove();
      flush();
      expect(problems.all()).toEqual([]);
      dispose();
    }));

  test("dialogs are shown one at a time and resolve with the button pressed", async () => {
    const dialogs = createRoot(() => createDialogs());
    const first = dialogs.ask({
      title: "Delete",
      buttons: [{ label: "This one", value: "one" }],
      dismissValue: "cancel",
    });
    const second = dialogs.ask({
      title: "Again",
      buttons: [{ label: "OK", value: "ok" }],
      dismissValue: "cancel",
    });
    flush();
    expect(dialogs.current()?.title).toBe("Delete");
    dialogs.answer("one");
    flush();
    expect(dialogs.current()?.title).toBe("Again");
    dialogs.answer("cancel");
    flush();
    expect(dialogs.current()).toBeUndefined();
    expect(await first).toBe("one");
    expect(await second).toBe("cancel");
  });
});
