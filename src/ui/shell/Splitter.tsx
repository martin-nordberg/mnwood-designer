/** A draggable pane divider; double-click collapses or restores the pane [UI-07]. */

export interface SplitterProps {
  /** "col" divides columns (drag left/right), "row" divides rows (drag up/down). */
  direction: "col" | "row";
  label: string;
  /** Grid area to sit in, if any. */
  area?: string;
  onDrag: (deltaPx: number) => void;
  onDragEnd?: () => void;
  onToggle: () => void;
}

export function Splitter(props: SplitterProps) {
  let last = 0;
  let dragging = false;
  const pos = (e: PointerEvent) => (props.direction === "col" ? e.clientX : e.clientY);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a draggable separator, not a static <hr>
    <div
      class={["splitter", `splitter-${props.direction}`]}
      style={props.area ? { "grid-area": props.area } : undefined}
      role="separator"
      aria-orientation={props.direction === "col" ? "vertical" : "horizontal"}
      aria-label={props.label}
      tabindex="0"
      title={`${props.label}: drag to resize, double-click to hide or show`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        dragging = true;
        last = pos(e);
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
      }}
      onPointerMove={(e) => {
        if (!dragging) return;
        const p = pos(e);
        props.onDrag(p - last);
        last = p;
      }}
      onPointerUp={(e) => {
        if (!dragging) return;
        dragging = false;
        e.currentTarget.releasePointerCapture(e.pointerId);
        props.onDragEnd?.();
      }}
      onDblClick={() => props.onToggle()}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 50 : 10;
        const keys: Record<string, number> =
          props.direction === "col"
            ? { ArrowLeft: -step, ArrowRight: step }
            : { ArrowUp: -step, ArrowDown: step };
        const d = keys[e.key];
        if (d !== undefined) {
          props.onDrag(d);
          props.onDragEnd?.();
          e.preventDefault();
        } else if (e.key === "Enter") props.onToggle();
      }}
    />
  );
}
