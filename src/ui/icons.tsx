/** Small stroke icons (20 × 20) for the toolbar. Decorative: buttons carry their own labels. */

import type { JSX } from "@solidjs/web";

const paths: Record<string, JSX.Element> = {
  eye: (
    <>
      <path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z" />
      <circle cx="10" cy="10" r="2.2" />
    </>
  ),
  eyeOff: <path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10zM4 16L16 4" />,
  lock: (
    <>
      <rect x="5" y="9" width="10" height="8" rx="1" />
      <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
    </>
  ),
  unlock: (
    <>
      <rect x="5" y="9" width="10" height="8" rx="1" />
      <path d="M7 9V6.5a3 3 0 0 1 5.8-1" />
    </>
  ),
  isolate: (
    <>
      <circle cx="10" cy="10" r="3" />
      <circle cx="10" cy="10" r="7" stroke-dasharray="2 2" />
    </>
  ),
  fit: (
    <>
      <path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" />
      <rect x="7" y="7" width="6" height="6" />
    </>
  ),
  single: <rect x="3" y="4" width="14" height="12" />,
  side: (
    <>
      <rect x="3" y="4" width="14" height="12" />
      <path d="M10 4v12" />
    </>
  ),
  quad: (
    <>
      <rect x="3" y="4" width="14" height="12" />
      <path d="M10 4v12M3 10h14" />
    </>
  ),
  board: <path d="M2 12l11-6 5 2.5-11 6zM2 12v2l5 2.5v-2M7 16.5l11-6v-2" />,
  panel: (
    <>
      <path d="M3 5l10-2 4 2v10l-10 2-4-2z" />
      <path d="M7 7v10M3 5l4 2 10-2" />
    </>
  ),
  cylinder: (
    <>
      <ellipse cx="6" cy="10" rx="2.5" ry="4" />
      <path d="M6 6h9M6 14h9" />
      <path d="M15 6a2.5 4 0 0 1 0 8" />
    </>
  ),
  solid: (
    <>
      <rect x="4" y="4" width="12" height="12" />
      <path d="M4 10h12M10 4v12" stroke-dasharray="2 2" />
    </>
  ),
  select: <path d="M5 3l10 6-4.5 1.2L13 16l-2 1-2.6-5.6L5 14z" />,
  move: (
    <path d="M10 2v16M2 10h16M10 2l-2.5 2.5M10 2l2.5 2.5M10 18l-2.5-2.5M10 18l2.5-2.5M2 10l2.5-2.5M2 10l2.5 2.5M18 10l-2.5-2.5M18 10l-2.5 2.5" />
  ),
  rotate: <path d="M15.5 6.5A6.5 6.5 0 1 0 16.5 12M16 3v4h-4" />,
  duplicate: (
    <>
      <rect x="3" y="3" width="10" height="10" />
      <rect x="7" y="7" width="10" height="10" />
    </>
  ),
  mirror: <path d="M10 2v16M8 5L3 15h5zM12 5l5 10h-5z" stroke-dasharray="0" />,
  joint: (
    <>
      <path d="M2 6h9v8H2" />
      <path d="M18 4h-5v12h5M13 8h-4v4h4" />
    </>
  ),
  shape: <path d="M3 17V9a6 6 0 0 1 6-6h8" />,
  dimension: <path d="M3 6v8M17 6v8M3 10h14M3 10l3-2M3 10l3 2M17 10l-3-2M17 10l-3 2" />,
  measure: <path d="M2 13l11-11 5 5-11 11zM6 9l2 2M8.5 6.5l1.5 1.5M11 4l2 2" />,
  origin: (
    <>
      <circle cx="10" cy="10" r="3" />
      <path d="M10 2v4M10 14v4M2 10h4M14 10h4" />
    </>
  ),
  dims: <path d="M3 15h14M3 12v6M17 12v6M6 15l-3 0M5 3h10l-3 3M15 3l-3-3" />,
  xray: (
    <>
      <rect x="3" y="5" width="10" height="10" />
      <rect x="7" y="3" width="10" height="10" stroke-dasharray="2 2" />
    </>
  ),
  hiddenLine: (
    <>
      <path d="M3 7l7-4 7 4v8l-7 4-7-4zM3 7l7 4 7-4M10 11v8" />
      <path d="M3 15l7-4" stroke-dasharray="1.5 1.5" />
    </>
  ),
  explode: (
    <>
      <rect x="7" y="7" width="6" height="6" />
      <path d="M2 2l3 3M18 2l-3 3M2 18l3-3M18 18l-3-3M2 2h3M2 2v3M18 2h-3M18 2v3M2 18h3M2 18v-3M18 18h-3M18 18v-3" />
    </>
  ),
  sketch: <path d="M3 17l2-6 9-9 4 4-9 9zM5 11l4 4M12 4l4 4" stroke-dasharray="2 1.5" />,
  highlight: (
    <>
      <path d="M2 6h9v8H2" />
      <path d="M13 8h-4v4h4" fill="currentColor" />
    </>
  ),
};

export function Icon(props: { name: string }) {
  return (
    <svg
      class="icon"
      viewBox="0 0 20 20"
      width="20"
      height="20"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      stroke-width="1.4"
      stroke-linejoin="round"
      stroke-linecap="round"
    >
      {paths[props.name] ?? <circle cx="10" cy="10" r="6" />}
    </svg>
  );
}
