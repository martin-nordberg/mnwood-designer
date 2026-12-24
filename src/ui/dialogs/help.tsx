/** Help content [LIB-03, INPUT-17]: the shortcut and pen reference, and About. */

import { For } from "solid-js";
import { APP_NAME, APP_VERSION } from "../../app/version.ts";

const SECTIONS: { title: string; rows: [string, string][] }[] = [
  {
    title: "Views",
    rows: [
      ["F B L R T U", "Front, Back, Left, Right, Top, Bottom (U = underside)"],
      ["I", "Iso"],
      ["Z / Shift+Z", "Zoom to fit / zoom to selection"],
      ["D / X", "Dimensions on or off / X-ray"],
    ],
  },
  {
    title: "Editing",
    rows: [
      ["Esc", "Leave the tool, or clear the selection"],
      ["Delete", "Delete the selection"],
      ["Ctrl+Z / Ctrl+Y", "Undo / redo (also Ctrl+Shift+Z)"],
      ["Ctrl+C / X / V", "Copy / cut / paste, also between windows"],
      ["Ctrl+D", "Duplicate"],
      ["Ctrl+A", "Select all"],
      ["Digits while dragging", "Type an exact value"],
    ],
  },
  {
    title: "Files",
    rows: [
      ["Ctrl+N", "New window"],
      ["Ctrl+O / Ctrl+S / Ctrl+Shift+S", "Open / save / save as"],
    ],
  },
  {
    title: "Pen and mouse",
    rows: [
      ["Tip or left button", "Select, draw, drag"],
      ["Upper switch or middle button: drag", "Pan"],
      ["Ctrl + upper switch: drag", "Zoom (up = out, down = in)"],
      ["Alt + upper switch: drag", "Orbit"],
      ["Wheel", "Zoom toward the cursor"],
      ["Lower switch, right button, or press and hold", "Context menu"],
      ["Lower switch: drag, flick toward a tool, release", "Pie menu of tools"],
      ["Light pen pressure while dragging a handle", "Fine steps (turn on in Preferences)"],
    ],
  },
];

/**
 * The recommended ExpressKey maps [INPUT-17], one for each hand position. Set them in Wacom
 * Center for the browser (or the installed app) as "Keystroke…" entries; a modifier key set to
 * "Modifier…" is held while the ExpressKey is held.
 */
export const EXPRESS_KEY_MAPS: { title: string; note: string; keys: [string, string][] }[] = [
  {
    title: "Keyboard beside the tablet",
    note: "Ctrl and Alt come from the keyboard; the keys give the commonest commands.",
    keys: [
      ["Ctrl+Z", "Undo"],
      ["Esc", "Leave the tool, clear the selection"],
      ["I", "Iso view (F, T, R on the keyboard)"],
      ["X", "X-ray on or off"],
    ],
  },
  {
    title: "Pen only",
    note: "Hold a modifier key with the upper switch to zoom or orbit; views come from the view cube.",
    keys: [
      ["Ctrl (modifier)", "Hold: upper switch zooms"],
      ["Alt (modifier)", "Hold: upper switch orbits"],
      ["Shift (modifier)", "Hold: no snapping; click adds to the selection"],
      ["Ctrl+Z", "Undo"],
    ],
  },
];

/** A card for the four ExpressKeys of an Intuos Medium, printable [INPUT-17]. */
export function ExpressKeyCard() {
  return (
    <div class="express-card">
      <For each={EXPRESS_KEY_MAPS}>
        {(m) => (
          <section>
            <h3>{m.title}</h3>
            <ol class="express-keys">
              <For each={m.keys}>
                {([key, what]) => (
                  <li>
                    <kbd>{key}</kbd>
                    <span>{what}</span>
                  </li>
                )}
              </For>
            </ol>
            <p class="express-note">{m.note}</p>
          </section>
        )}
      </For>
      <p class="express-note">
        In Wacom Center, add the browser (or the installed app) under Application settings, then set
        each ExpressKey to Keystroke… with the key above. The upper side switch is Middle Click and
        the lower one Right Click.
      </p>
    </div>
  );
}

export function ShortcutReference() {
  return (
    <div class="help-grid">
      <For each={SECTIONS}>
        {(s) => (
          <section>
            <h3>{s.title}</h3>
            <table>
              <tbody>
                <For each={s.rows}>
                  {([keys, what]) => (
                    <tr>
                      <th scope="row">
                        <kbd>{keys}</kbd>
                      </th>
                      <td>{what}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </section>
        )}
      </For>
    </div>
  );
}

export function About() {
  return (
    <div class="about">
      <p>
        {APP_NAME} {APP_VERSION}
      </p>
      <p>
        Parametric design for traditional woodworking. Your models stay on this device: nothing is
        sent anywhere.
      </p>
    </div>
  );
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

/** The card as a page of its own, printed from a new window: black on white, card-sized. */
export function printExpressKeyCard(): void {
  const maps = EXPRESS_KEY_MAPS.map(
    (m) =>
      `<section><h2>${esc(m.title)}</h2><ol>${m.keys
        .map(([k, w]) => `<li><b>${esc(k)}</b> ${esc(w)}</li>`)
        .join("")}</ol><p>${esc(m.note)}</p></section>`,
  ).join("");
  const w = window.open("", "_blank", "width=600,height=500");
  if (!w) return;
  w.document.write(
    `<!DOCTYPE html><title>ExpressKey card</title><style>
      body{font:11pt system-ui,sans-serif;color:#000;margin:1cm}
      section{border:1px solid #000;border-radius:6px;padding:.4cm .6cm;margin-bottom:.5cm;max-width:12cm}
      h1{font-size:13pt}h2{font-size:11pt;margin:0 0 .2cm}ol{margin:0;padding-left:1.2em}
      li{margin:.1cm 0}b{display:inline-block;min-width:4cm}p{font-size:9pt;margin:.2cm 0 0}
    </style><h1>${esc(APP_NAME)}: ExpressKeys, top to bottom</h1>${maps}`,
  );
  w.document.close();
  w.focus();
  w.print();
}
