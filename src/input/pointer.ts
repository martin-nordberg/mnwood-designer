/**
 * Pointer normalization (design §11.1) [INPUT-12, INPUT-13]: a press that moves less than the
 * jitter threshold is a click, however long it lasts.
 */

export interface PressOptions {
  /** Click-vs-drag threshold in CSS px for a pointer type ("pen", "mouse", "touch"). */
  jitter: (pointerType: string) => number;
}

export interface Press {
  x: number;
  y: number;
  type: string;
  /** Moved past the jitter threshold: a drag, not a click. */
  moved: boolean;
}

export interface PressTracker {
  down(e: PointerEvent): Press;
  move(e: PointerEvent): Press | undefined;
  /** Make the press a drag wherever the pointer is (the view moved under it). */
  drag(): void;
  /** The finished press, or undefined when none was in progress. */
  up(e: PointerEvent): Press | undefined;
  cancel(): void;
  current(): Press | undefined;
}

export function createPressTracker(options: PressOptions): PressTracker {
  let press: Press | undefined;
  return {
    down(e) {
      press = { x: e.clientX, y: e.clientY, type: e.pointerType, moved: false };
      return press;
    },
    move(e) {
      if (
        press &&
        !press.moved &&
        Math.hypot(e.clientX - press.x, e.clientY - press.y) > options.jitter(press.type)
      )
        press.moved = true;
      return press;
    },
    drag() {
      if (press) press.moved = true;
    },
    up() {
      const p = press;
      press = undefined;
      return p;
    },
    cancel() {
      press = undefined;
    },
    current: () => press,
  };
}
