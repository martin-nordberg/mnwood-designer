/**
 * Dialog requests (design §12.2): delete one or all, confirm joint duplication, crash recovery,
 * unsaved changes, file errors. Features ask with `ask()` and await the button pressed; the
 * DialogHost shows one request at a time, in order.
 */

import type { JSX } from "@solidjs/web";
import { type Accessor, createSignal } from "solid-js";

export interface DialogButton<V extends string> {
  label: string;
  value: V;
  primary?: boolean;
  danger?: boolean;
}

export interface DialogRequest<V extends string = string> {
  title: string;
  message?: string;
  /** Rich content instead of, or after, the message. */
  body?: () => JSX.Element;
  buttons: DialogButton<V>[];
  /** Returned for Escape or closing the dialog; usually "cancel". */
  dismissValue: V;
  /** Wider dialogs for reference content. */
  wide?: boolean;
}

interface Pending {
  request: DialogRequest;
  resolve: (value: string) => void;
}

export interface Dialogs {
  current: Accessor<DialogRequest | undefined>;
  ask<V extends string>(request: DialogRequest<V>): Promise<V>;
  /** Called by the host. */
  answer(value: string): void;
}

export function createDialogs(): Dialogs {
  const queue: Pending[] = [];
  const [current, setCurrent] = createSignal<DialogRequest | undefined>(undefined);
  const show = () => setCurrent(() => queue[0]?.request);
  return {
    current,
    ask<V extends string>(request: DialogRequest<V>) {
      return new Promise<V>((resolve) => {
        queue.push({ request: request as DialogRequest, resolve: resolve as (v: string) => void });
        if (queue.length === 1) show();
      });
    },
    answer(value) {
      const p = queue.shift();
      p?.resolve(value);
      show();
    },
  };
}

/** A simple OK dialog. */
export const tell = (dialogs: Dialogs, title: string, message: string) =>
  dialogs.ask({
    title,
    message,
    buttons: [{ label: "OK", value: "ok", primary: true }],
    dismissValue: "ok",
  });
