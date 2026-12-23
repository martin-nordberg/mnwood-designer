/**
 * The measurement control [MEAS-01..10] (design §12.3): text box and up/down arrows side by side,
 * slider below, optional stock quick picks. Dragging the slider or holding an arrow previews the
 * value; releasing commits it as one undo step. Typed values are committed on Enter or blur.
 */

import { createSignal, For, onSettled, Show } from "solid-js";
import { formatForSettings } from "../../model/format.ts";
import { parseLength } from "../../model/parse.ts";
import type { ModelSettings } from "../../model/types.ts";
import {
  clampValue,
  type MeasureField,
  repeatDelay,
  sliderRange,
  snapToStep,
  stepValue,
} from "./logic.ts";

export interface MeasureInputProps {
  label: string;
  value: number;
  field: MeasureField;
  settings: Pick<
    ModelSettings,
    "units" | "display" | "precisionGeneral" | "precisionJoinery" | "sliderStep" | "arrowStep"
  >;
  /** Use joinery precision for the text [MODEL-06]. */
  joinery?: boolean;
  /** Smallest value that may be entered (lengths: a little above zero). */
  min?: number;
  /** Collision limits for the slider and the arrows [MEAS-05, COLL-02]. */
  limit?: { min?: number; max?: number };
  /** Stock sizes offered as quick picks [MEAS-10]. */
  quickPicks?: { label?: string; value: number }[];
  disabled?: boolean;
  /** Show the slider (positions in a small pane may not want one). */
  slider?: boolean;
  onPreview?: (value: number) => void;
  onCommit: (value: number) => void;
  /** Preview ended without a commit. */
  onCancel?: () => void;
}

export function MeasureInput(props: MeasureInputProps) {
  // NaN shows an empty box: the selected parts' values differ [PROP-07].
  const format = (v: number) =>
    Number.isFinite(v) ? formatForSettings(v, props.settings, { joinery: props.joinery }) : "";
  const floor = () => props.min ?? (props.field === "position" ? Number.NEGATIVE_INFINITY : 0);
  const [draft, setDraft] = createSignal(() => format(props.value));
  const [error, setError] = createSignal<string | undefined>(undefined);
  const range = () => sliderRange(props.field, props.value, props.settings.units, props.limit);
  let previewing = false;
  let previewValue = 0;
  let input: HTMLInputElement | undefined;

  const preview = (v: number) => {
    previewing = true;
    previewValue = v;
    props.onPreview?.(v);
  };
  const endPreview = (commit: boolean) => {
    if (!previewing) return;
    previewing = false;
    if (commit) props.onCommit(previewValue);
    else props.onCancel?.();
  };

  const commitText = () => {
    const text = (input?.value ?? draft()).trim();
    const parsed = parseLength(text, props.settings.units);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    const positive = props.field !== "position" && props.min === undefined;
    if (positive ? parsed.value <= 0 : parsed.value < floor()) {
      setError(positive ? "Must be greater than zero" : "Out of range");
      return;
    }
    setError(undefined);
    if (Math.abs(parsed.value - props.value) > 1e-12) props.onCommit(parsed.value);
    else setDraft(format(props.value));
  };
  const revert = () => {
    setError(undefined);
    setDraft(format(props.value));
    if (input) input.value = format(props.value);
  };

  // ---- Arrows: click steps once, hold repeats with acceleration -----------------------------
  let timer: ReturnType<typeof setTimeout> | undefined;
  let repeats = 0;
  const arrowLimit = (v: number) =>
    clampValue(
      v,
      Math.max(floor(), props.limit?.min ?? Number.NEGATIVE_INFINITY),
      props.limit?.max ?? Number.POSITIVE_INFINITY,
    );
  const arrowStart = (direction: 1 | -1, big: boolean) => {
    const step = () => {
      const from = previewing ? previewValue : props.value;
      let next = arrowLimit(stepValue(from, props.settings.arrowStep, direction, big));
      if (props.field !== "position" && next <= 0) next = from;
      preview(next);
    };
    step();
    repeats = 0;
    const again = () => {
      timer = setTimeout(() => {
        step();
        repeats++;
        again();
      }, repeatDelay(repeats));
    };
    again();
  };
  const arrowEnd = () => {
    clearTimeout(timer);
    timer = undefined;
    endPreview(true);
  };

  // ---- Wheel [MEAS-09]: steps, committed once the wheel stops ----------------------------
  let wheelTimer: ReturnType<typeof setTimeout> | undefined;
  onSettled(() => {
    const el = input;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (props.disabled || document.activeElement !== el) return;
      e.preventDefault();
      const from = previewing ? previewValue : props.value;
      const next = arrowLimit(
        stepValue(from, props.settings.arrowStep, e.deltaY < 0 ? 1 : -1, e.shiftKey),
      );
      if (props.field !== "position" && next <= 0) return;
      preview(next);
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => endPreview(true), 400);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      clearTimeout(timer);
      clearTimeout(wheelTimer);
      endPreview(false);
    };
  });

  return (
    <div class={["measure", { disabled: props.disabled ?? false }]}>
      <div class="measure-row">
        <input
          ref={(el) => (input = el)}
          class={["measure-text", { invalid: !!error() }]}
          type="text"
          inputmode="decimal"
          spellcheck={false}
          placeholder={Number.isFinite(props.value) ? undefined : "mixed"}
          aria-label={props.label}
          aria-invalid={error() ? "true" : undefined}
          title={error() ?? props.label}
          disabled={props.disabled}
          value={draft()}
          onInput={(e) => {
            setDraft(e.currentTarget.value);
            if (error()) setError(undefined);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              commitText();
              e.preventDefault();
            } else if (e.key === "Escape") {
              revert();
              e.currentTarget.blur();
              e.preventDefault();
            } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              arrowStart(e.key === "ArrowUp" ? 1 : -1, e.shiftKey);
              arrowEnd();
              e.preventDefault();
            }
          }}
          onBlur={() => (error() ? revert() : commitText())}
        />
        <div class="measure-arrows">
          <button
            type="button"
            tabindex="-1"
            aria-label={`Increase ${props.label}`}
            title="Step up (Shift: ×10)"
            disabled={props.disabled}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              arrowStart(1, e.shiftKey);
            }}
            onPointerUp={arrowEnd}
            onPointerCancel={arrowEnd}
          >
            ▲
          </button>
          <button
            type="button"
            tabindex="-1"
            aria-label={`Decrease ${props.label}`}
            title="Step down (Shift: ×10)"
            disabled={props.disabled}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              arrowStart(-1, e.shiftKey);
            }}
            onPointerUp={arrowEnd}
            onPointerCancel={arrowEnd}
          >
            ▼
          </button>
        </div>
        <Show when={props.quickPicks?.length}>
          <select
            class="measure-picks"
            aria-label={`${props.label} stock sizes`}
            title="Stock sizes"
            disabled={props.disabled}
            onChange={(e) => {
              const v = Number(e.currentTarget.value);
              e.currentTarget.selectedIndex = 0;
              if (Number.isFinite(v) && Math.abs(v - props.value) > 1e-12) props.onCommit(v);
            }}
          >
            <option value="">Stock</option>
            <For each={props.quickPicks ?? []}>
              {(p) => <option value={String(p.value)}>{p.label ?? format(p.value)}</option>}
            </For>
          </select>
        </Show>
      </div>
      <Show when={props.slider ?? true}>
        <input
          class="measure-slider"
          type="range"
          aria-label={`${props.label} slider`}
          min={String(range().min)}
          max={String(range().max)}
          step="any"
          disabled={props.disabled}
          value={String(props.value)}
          onInput={(e) => {
            const r = range();
            const v = clampValue(
              snapToStep(Number(e.currentTarget.value), props.settings.sliderStep),
              r.min,
              r.max,
            );
            if (props.field !== "position" && v <= 0) return;
            preview(v);
          }}
          onChange={() => endPreview(true)}
          onKeyUp={() => endPreview(true)}
        />
      </Show>
    </div>
  );
}
