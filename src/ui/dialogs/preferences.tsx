/**
 * Preferences [HIST-05]: per browser, kept apart from model settings (which travel in the file).
 * Changes apply at once and are saved to IndexedDB. Steps and units apply to new models.
 */

import { createSignal, For } from "solid-js";
import type { PrefsStore } from "../../app/prefs.ts";
import { defaultSettings } from "../../model/factory.ts";
import { formatLength } from "../../model/format.ts";
import { parseLength } from "../../model/parse.ts";
import type { Units } from "../../model/types.ts";

function StepField(props: {
  prefs: PrefsStore;
  units: Units;
  which: "slider" | "arrow";
  label: string;
}) {
  const value = () => {
    const s = props.prefs.prefs().steps[props.units];
    const d = defaultSettings(props.units);
    return s ? s[props.which] : props.which === "slider" ? d.sliderStep : d.arrowStep;
  };
  const show = () =>
    formatLength(value(), {
      units: props.units,
      display: "fraction",
      denominator: 64,
      decimals: 3,
    });
  const [error, setError] = createSignal<string | undefined>(undefined);
  const commit = (el: HTMLInputElement) => {
    const r = parseLength(el.value, props.units);
    if (!r.ok || r.value <= 0) {
      setError(r.ok ? "Must be more than zero" : r.message);
      return;
    }
    setError(undefined);
    props.prefs.update((p) => {
      const d = defaultSettings(props.units);
      const cur = p.steps[props.units] ?? { slider: d.sliderStep, arrow: d.arrowStep };
      p.steps[props.units] = { ...cur, [props.which]: r.value };
    });
    el.value = show();
  };
  return (
    <label class="pref-row">
      <span>{props.label}</span>
      <input
        type="text"
        value={show()}
        aria-invalid={error() ? "true" : "false"}
        title={error()}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit(e.currentTarget);
        }}
        onBlur={(e) => commit(e.currentTarget)}
      />
    </label>
  );
}

export function PreferencesForm(props: { prefs: PrefsStore }) {
  const p = () => props.prefs.prefs();
  const units = () => p().newModelUnits;
  return (
    <div class="prefs-form">
      <h3>New models</h3>
      <label class="pref-row">
        <span>Units</span>
        <select
          aria-label="Units for new models"
          value={units()}
          onChange={(e) =>
            props.prefs.update((d) => {
              d.newModelUnits = e.currentTarget.value as Units;
            })
          }
        >
          <option value="in">Inches</option>
          <option value="mm">Millimeters</option>
        </select>
      </label>
      <For each={[units()]}>
        {(u) => (
          <>
            <StepField prefs={props.prefs} units={u} which="slider" label="Slider step" />
            <StepField prefs={props.prefs} units={u} which="arrow" label="Arrow step" />
          </>
        )}
      </For>
      <h3>Pen and mouse</h3>
      <For
        each={
          [
            ["pen", "Pen click tolerance (px)"],
            ["mouse", "Mouse click tolerance (px)"],
          ] as const
        }
      >
        {([key, label]) => (
          <label class="pref-row">
            <span>{label}</span>
            <input
              type="number"
              min="0"
              max="20"
              step="1"
              value={String(p().jitter[key])}
              onChange={(e) => {
                const v = Math.max(0, Math.min(20, Math.round(Number(e.currentTarget.value))));
                if (Number.isFinite(v))
                  props.prefs.update((d) => {
                    d.jitter[key] = v;
                  });
              }}
            />
          </label>
        )}
      </For>
      <label class="pref-row">
        <span>Pen pressure for fine drags</span>
        <input
          type="checkbox"
          checked={p().pressureFine}
          onChange={(e) =>
            props.prefs.update((d) => {
              d.pressureFine = e.currentTarget.checked;
            })
          }
        />
      </label>
      <h3>Display</h3>
      <label class="pref-row">
        <span>Wood appearance</span>
        <select
          aria-label="Wood appearance"
          value={p().appearance}
          onChange={(e) =>
            props.prefs.update((d) => {
              d.appearance = e.currentTarget.value as "flat" | "texture";
            })
          }
        >
          <option value="flat">Flat color</option>
          <option value="texture">Grain texture</option>
        </select>
      </label>
      <p class="prefs-note">
        Preferences belong to this browser. Model settings (units, precision, steps) are saved in
        each file: File ▸ Model settings…
      </p>
    </div>
  );
}
