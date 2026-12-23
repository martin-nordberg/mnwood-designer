import { render } from "@solidjs/web";
import { App } from "./app/App.tsx";
import { startPwa } from "./app/pwa.ts";
import "./app/theme.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");
render(() => <App />, root);
startPwa();
