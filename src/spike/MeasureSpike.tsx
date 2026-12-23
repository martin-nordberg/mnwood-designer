/** Test harness for MeasureInput (?spike=measure): shows the value and commit/preview counts. */

import { createSignal } from "solid-js";
import { boardThicknesses } from "../data/index.ts";
import { defaultSettings } from "../model/factory.ts";
import { MeasureInput } from "../ui/measure/MeasureInput.tsx";

export function MeasureSpike() {
  const settings = defaultSettings("in");
  const [value, setValue] = createSignal(30);
  const [thickness, setThickness] = createSignal(0.75);
  const [commits, setCommits] = createSignal(0);
  const [previews, setPreviews] = createSignal(0);
  return (
    <main class="spike" style={{ width: "320px", padding: "1rem" }}>
      <MeasureInput
        label="Length"
        field="length"
        value={value()}
        settings={settings}
        limit={{ max: 42 }}
        onPreview={(v) => {
          setValue(v);
          setPreviews((n) => n + 1);
        }}
        onCommit={(v) => {
          setValue(v);
          setCommits((n) => n + 1);
        }}
      />
      <p>
        value <output id="value">{value()}</output> commits{" "}
        <output id="commits">{commits()}</output> previews{" "}
        <output id="previews">{previews()}</output>
      </p>
      <MeasureInput
        label="Thickness"
        field="thickness"
        value={thickness()}
        settings={settings}
        quickPicks={boardThicknesses("in").map((v) => ({ value: v }))}
        onCommit={(v) => setThickness(v)}
      />
      <p>
        thickness <output id="thickness">{thickness()}</output>
      </p>
    </main>
  );
}
