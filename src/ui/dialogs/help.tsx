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
    ],
  },
  {
    title: "Suggested Intuos ExpressKeys",
    rows: [
      ["Key 1", "Ctrl+Z (undo)"],
      ["Key 2", "Esc"],
      ["Key 3", "F (front) — or T (top)"],
      ["Key 4", "I (iso) — or D (dimensions)"],
    ],
  },
];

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
