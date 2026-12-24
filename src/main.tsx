import { render } from "@solidjs/web";
import { App } from "./app/App.tsx";
import { createPrefsStore, loadPrefs } from "./app/prefs.ts";
import { startPwa } from "./app/pwa.ts";
import { createSession } from "./app/session.ts";
import { geometryWorker } from "./worker/client.ts";
import "./app/theme.css";
import "./ui/shell/shell.css";
import "./ui/chrome.css";
import "./ui/properties/properties.css";
import "./ui/sheets/sheets.css";
import "./ui/tree/tree.css";
import "./ui/status/status.css";
import "./ui/viewport/viewport.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");
const prefs = createPrefsStore(await loadPrefs());
const params = new URLSearchParams(location.search);
const template = params.get("template");
const demo =
  params.get("demo") === "table"
    ? (await import("./app/demo.ts")).demoTable()
    : template
      ? // New from template [LIB-01]: a blank or an example, as a new, unsaved model.
        await (await import("./app/templates.ts"))
          .loadTemplate(template, (units) => {
            const steps = prefs.current().steps[units];
            return steps ? { sliderStep: steps.slider, arrowStep: steps.arrow } : undefined;
          })
          .catch(() => undefined)
      : undefined;
const session = createSession(prefs, demo, geometryWorker());
const select = params.get("select");
if (select) {
  const inst = Object.values(session.store.current().instances).find((i) => i.name === select);
  if (inst) session.selection.set([{ kind: "inst", id: inst.id }]);
}
render(() => <App session={session} />, root);
startPwa();
