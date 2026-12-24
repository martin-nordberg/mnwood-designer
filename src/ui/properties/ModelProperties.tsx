/** Model properties, shown when nothing is selected [PROP-04, MODEL-10, MEAS-04]. */

import { For, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import { setMeta, setSettings } from "../../commands/modelCommands.ts";
import { EASE_SIZES } from "../../data/index.ts";
import { formatForSettings } from "../../model/format.ts";
import type { ModelSettings } from "../../model/types.ts";
import { MeasureInput } from "../measure/MeasureInput.tsx";
import { weightText } from "../weight.ts";
import { Check, Choice, MaterialChoice, Row, Section, TextField, useEdit } from "./fields.tsx";
import { materialKey, parseMaterialKey } from "./materials.ts";
import { ParametersSection } from "./ParametersSection.tsx";

const FRACTIONS = [8, 16, 32, 64, 128].map((d) => ({ value: String(d), label: `1/${d}″` }));
const DECIMALS = [0, 1, 2, 3].map((d) => ({
  value: String(d),
  label: d === 0 ? "Whole" : `${d} place${d > 1 ? "s" : ""}`,
}));

export function ModelProperties() {
  const session = useContext(SessionContext);
  const { store } = session;
  const edit = useEdit();
  const m = () => store.model();
  const s = () => m().settings;
  const set = (changes: Partial<Omit<ModelSettings, "units">>) => edit.run(setSettings, changes);
  const precisionOptions = () =>
    s().units === "mm" || s().display === "decimal" ? DECIMALS : FRACTIONS;
  return (
    <div class="props" data-context="model">
      <Section title="Model">
        <Row label="Title">
          <TextField
            label="Title"
            value={m().meta.title}
            onCommit={(title) => edit.run(setMeta, { title })}
          />
        </Row>
        <Row label="Description">
          <TextField
            label="Description"
            value={m().meta.description}
            onCommit={(description) => edit.run(setMeta, { description })}
          />
        </Row>
        <Row label="Units" hint="Units are chosen when a model is created [MODEL-04]">
          <span class="prop-readonly">{s().units === "in" ? "Inches" : "Millimeters"}</span>
        </Row>
        <Row
          label="Weight"
          hint="Estimated: each part's volume × its material's density, wood at 12% moisture [MAT-11]"
        >
          <span class="prop-readonly">{weightText(session)}</span>
        </Row>
        <Row label="Origin" hint="Coordinates are shown from this point; use Set origin to move it">
          <span class="prop-readonly">
            {m()
              .ucsOrigin.map((v) => formatForSettings(v, s()))
              .join(", ")}
          </span>
        </Row>
      </Section>
      <ParametersSection />
      <Section title="Display">
        <Row label="Format">
          <Choice
            label="Number format"
            value={s().units === "mm" ? "decimal" : s().display}
            options={
              s().units === "mm"
                ? [{ value: "decimal", label: "Decimal" }]
                : [
                    { value: "fraction", label: "Fractions" },
                    { value: "decimal", label: "Decimal" },
                  ]
            }
            onChange={(display) =>
              set({
                display,
                precisionGeneral: display === "decimal" ? 3 : 16,
                precisionJoinery: display === "decimal" ? 3 : 64,
              })
            }
          />
        </Row>
        <Row label="Precision">
          <Choice
            label="General precision"
            value={String(s().precisionGeneral)}
            options={precisionOptions()}
            onChange={(v) => set({ precisionGeneral: Number(v) })}
          />
        </Row>
        <Row label="Joinery precision">
          <Choice
            label="Joinery precision"
            value={String(s().precisionJoinery)}
            options={precisionOptions()}
            onChange={(v) => set({ precisionJoinery: Number(v) })}
          />
        </Row>
        <Row label="Dimension text">
          <Choice
            label="Dimension text size"
            value={String(s().dimTextSize)}
            options={[10, 11, 12, 14, 16, 18].map((n) => ({ value: String(n), label: `${n} px` }))}
            onChange={(v) => set({ dimTextSize: Number(v) })}
          />
        </Row>
        <Row label="Opacity">
          <input
            type="range"
            class="prop-range"
            aria-label="Model opacity"
            min="0.1"
            max="1"
            step="0.05"
            value={String(s().opacity)}
            onInput={(e) => edit.preview(setSettings, { opacity: Number(e.currentTarget.value) })}
            onChange={(e) => edit.run(setSettings, { opacity: Number(e.currentTarget.value) })}
          />
        </Row>
      </Section>
      <Section title="Editing">
        <Row label="Slider step">
          <MeasureInput
            label="Slider step"
            field="thickness"
            slider={false}
            value={s().sliderStep}
            settings={s()}
            onCommit={(v) => set({ sliderStep: v })}
          />
        </Row>
        <Row label="Arrow step">
          <MeasureInput
            label="Arrow step"
            field="thickness"
            slider={false}
            value={s().arrowStep}
            settings={s()}
            onCommit={(v) => set({ arrowStep: v })}
          />
        </Row>
        <Row label="New parts">
          <MaterialChoice
            value={materialKey(s().defaultMaterial)}
            kinds={["species"]}
            onChange={(k) => {
              const ref = parseMaterialKey(k);
              if (ref) set({ defaultMaterial: ref });
            }}
          />
        </Row>
        <Row
          label="Ease edges"
          hint="A small chamfer on every part's edges; parts can differ [SHAPE-11]"
        >
          <Choice
            label="Ease edges"
            value={String(s().easeEdges ?? 0)}
            options={[
              { value: "0", label: "Off" },
              ...EASE_SIZES[s().units].map((v) => ({
                value: String(v),
                label: formatForSettings(v, s(), { joinery: true, withUnit: true }),
              })),
            ]}
            onChange={(v) => set({ easeEdges: Number(v) })}
          />
        </Row>
        <Row label="Sketch mode" hint="Turn collision prevention off while sketching [COLL-07]">
          <Check
            label="Allow overlaps"
            checked={s().sketchMode}
            onChange={(sketchMode) => set({ sketchMode })}
          />
        </Row>
      </Section>
      <Section title="Shop">
        <Row
          label="Moisture"
          hint="The moisture content range the piece will see, % MC: sizes wood movement estimates [GRAIN-03]"
        >
          <div class="humidity">
            <For each={[0, 1] as const}>
              {(i) => (
                <input
                  class="prop-number"
                  type="number"
                  min="0"
                  max="30"
                  step="0.5"
                  aria-label={i === 0 ? "Driest moisture content" : "Wettest moisture content"}
                  value={s().humidityRange[i]}
                  onChange={(e) => {
                    const v = Number(e.currentTarget.value);
                    if (!(v >= 0 && v <= 30)) return;
                    const r: [number, number] = [...s().humidityRange];
                    r[i] = v;
                    set({ humidityRange: [Math.min(...r), Math.max(...r)] });
                  }}
                />
              )}
            </For>
            <span>% MC</span>
          </div>
        </Row>
        <Row label="Fit clearance" hint="Room left in each joint for glue [JOIN-07]">
          <MeasureInput
            label="Fit clearance"
            field="thickness"
            slider={false}
            value={s().fitClearance}
            // Thousandths: too fine for fractions.
            settings={{
              ...s(),
              display: "decimal",
              precisionGeneral: s().units === "in" ? 3 : 2,
              arrowStep: s().units === "in" ? 0.001 : 0.02,
              sliderStep: s().units === "in" ? 0.001 : 0.02,
            }}
            onCommit={(fitClearance) => set({ fitClearance })}
          />
        </Row>
        <Row label="Waste factor" hint="Added to board feet in the rough lumber list [OUT-13]">
          <div class="humidity">
            <input
              class="prop-number"
              type="number"
              min="0"
              max="200"
              step="5"
              aria-label="Waste factor"
              value={Math.round(s().wasteFactor * 100)}
              onChange={(e) => {
                const v = Number(e.currentTarget.value);
                if (v >= 0 && v <= 200) set({ wasteFactor: v / 100 });
              }}
            />
            <span>%</span>
          </div>
        </Row>
        <Row label="Files">
          <Check
            label="Compress when saving"
            checked={s().compressOnSave}
            onChange={(compressOnSave) => set({ compressOnSave })}
          />
        </Row>
      </Section>
      <Section title="Notes">
        <TextField
          label="Model notes"
          multiline
          value={m().meta.notes}
          onCommit={(notes) => edit.run(setMeta, { notes })}
        />
      </Section>
    </div>
  );
}
