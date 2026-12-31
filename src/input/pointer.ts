/**
 * Pointer normalization (design §11.1) [INPUT-12, INPUT-13, INPUT-14]: a press that moves less
 * than the jitter threshold is a click; a pen tip held still for 600 ms opens the context menu.
 */

export const HOLD_MS = 600;

export interface PressOptions {
  /** Click-vs-drag threshold in CSS px for a pointer type ("pen", "mouse", "touch"). */
  jitter: (pointerType: string) => number;
  /** Press-and-hold time; pen tips only. */
  holdMs?: number;
  onHold?: (x: number, y: number, e: PointerEvent) => void;
}

export interface Press {
  x: number;
  y: number;
  type: string;
  /** Moved past the jitter threshold: a drag, not a click. */
  moved: boolean;
  /** The hold fired: the release is not a click. */
  held: boolean;
}

export interface PressTracker {
  down(e: PointerEvent): Press;
  move(e: PointerEvent): Press | undefined;
  /** Make the press a drag wherever the pointer is (the view moved under it); no hold. */
  drag(): void;
  /** The finished press, or undefined when none was in progress. */
  up(e: PointerEvent): Press | undefined;
  cancel(): void;
  current(): Press | undefined;
}

export function createPressTracker(options: PressOptions): PressTracker {
  let press: Press | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stopHold = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  return {
    down(e) {
      stopHold();
      press = { x: e.clientX, y: e.clientY, type: e.pointerType, moved: false, held: false };
      const p = press;
      if (e.pointerType === "pen" && options.onHold)
        timer = setTimeout(() => {
          if (press !== p || p.moved) return;
          p.held = true;
          options.onHold?.(p.x, p.y, e);
        }, options.holdMs ?? HOLD_MS);
      return press;
    },
    move(e) {
      if (!press) return undefined;
      if (
        !press.moved &&
        Math.hypot(e.clientX - press.x, e.clientY - press.y) > options.jitter(press.type)
      ) {
        press.moved = true;
        stopHold();
      }
      return press;
    },
    drag() {
      stopHold();
      if (press) press.moved = true;
    },
    up() {
      stopHold();
      const p = press;
      press = undefined;
      return p;
    },
    cancel() {
      stopHold();
      press = undefined;
    },
    current: () => press,
  };
}
