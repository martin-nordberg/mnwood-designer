import { render } from "@solidjs/web";
import { App } from "./app/App.tsx";
import { createPrefsStore, loadPrefs } from "./app/prefs.ts";
import { startPwa } from "./app/pwa.ts";
import { createSession } from "./app/session.ts";
import "./app/theme.css";
import "./ui/shell/shell.css";
import "./ui/chrome.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");
const prefs = createPrefsStore(await loadPrefs());
const session = createSession(prefs);
render(() => <App session={session} />, root);
startPwa();
