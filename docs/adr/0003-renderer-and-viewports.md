# 0003. Renderer: one Three.js canvas with scissored orthographic viewports

- **Status:** Accepted
- **Date:** 2026-12-23
- **Requirements:** ARCH-04, VIEW-01..02, UI-06, UI-12, INPUT-01..13, NFR-01, NFR-11
- **Design:** [design.md §10, §11](../design.md)

## Context

Cabinetmakers draw in orthographic standard views. They want one, two or four views at once, with standard views **linked**: Front and Top share X, and Front and Right share Z (UI-12). The model can reach 500 parts and must orbit at 60 fps on an integrated GPU (NFR-01). Navigation is built for a Wacom Intuos pen: the side switches act as middle and right buttons, and the bindings are middle = pan, Ctrl+middle = zoom, Alt+middle = orbit, wheel = zoom. None of these may trigger browser behavior (Alt menu focus, middle-click autoscroll, the context menu).

## Decision

1. **Three.js** with one `WebGLRenderer` and **one canvas**. Layouts are drawn as viewports with `setViewport`/`setScissor`. That means one GL context, shared geometry and no per-view canvas cost.
2. Each viewport has its own **orthographic camera** and a `viewKind`. **Standard views share one drafting frame**, `{ center, unitsPerPx }`:
   - Panning a view moves the center only along that view's right and up axes, so the views stay aligned.
   - Zooming holds the world point under the pointer still.
   - Iso and orbited (`free`) views keep their own frame.
3. **Orbiting** rotates about world Z (yaw) and the view's right axis (pitch), around the selection's center or else the model's. Pitch stops short of vertical, so the view never flips. Orbiting a standard view turns it into `free`. A view key (F, B, L, R, T, U, I) snaps it back over 200 ms.
4. **Render on demand.** A frame is drawn only when something changed. A short continuous window runs during gestures.
5. **Picking** uses `three-mesh-bvh` (`computeBoundsTree`, `acceleratedRaycast`, `firstHitOnly`). Hover picks run at most once per animation frame and work for a hovering pen that has no buttons down. The triangle index maps to its provenance tag (ADR 0001).
6. **Input hygiene** on the canvas:
   - `preventDefault` on middle `pointerdown`, `mousedown` and `auxclick` (no autoscroll, no Linux paste)
   - `contextmenu` replaced by the app's own menu
   - Alt `keydown`/`keyup` suppressed while the pointer is over the canvas or a gesture is active (no Windows menu focus)
   - `touch-action: none`, wheel listener `passive: false`
7. **Mirrored instances** use a matrix with a negative determinant. Three.js flips the winding itself, so mirrored copies share geometry (ADR 0001).
8. Each part is one `Mesh` plus `LineSegments` for its feature edges. Geometry objects are shared by evaluation key. `InstancedMesh` is held in reserve.

## Evidence

From `src/render/`, `src/input/navigation.ts`, `?spike=viewport` and `?spike=bench`:

- **View math** (`views.ts`) has unit tests:
  - the bases are orthonormal and survive a quaternion round trip
  - panning Front leaves the depth (Y) unchanged
  - zoom keeps the anchor point fixed
  - orbit keeps the pivot distance and never flips
  - zoom-to-fit is correct
- **Interactions** are tested in Chrome (`e2e/viewport-spike.spec.ts`):
  - a middle drag pans the shared frame on X only
  - Ctrl+middle drag up zooms out, and the wheel zooms in
  - Alt+middle orbits and turns Front into `free`, and F restores it
  - `contextmenu`, middle `mousedown` and `auxclick` are all default-prevented
  - a hovering pen (`pointerType: "pen"`, no buttons) picks a part through the BVH and reports its tag, and a tap selects it
- **bench-500**: 500 meshes plus 500 edge sets, four viewports. Intel HD 630, Chrome with ANGLE GL:

| Measure | Result |
|---|---|
| Orbit, four views | **59.8 fps** (vsync-limited), median frame 16.7 ms, 95th percentile 16.7 ms |
| Edit one apron: worker → geometry swap → next frame | **17.6 ms** median, 33 ms worst |
| Open (whole model) to first frame | 363 ms with the key cache, 454 ms without |

- On SwiftShader (software GL, headless default) the same scene runs at about 7 fps. CI frame rates mean nothing, so real-GPU runs use `E2E_GPU=1`.

## Consequences

- Dimensions and labels belong in an SVG overlay above the canvas (design §10.6), not in WebGL. That keeps them crisp at any DPI.
- About 1,000 draw calls per viewport fit within budget on the HD 630, so `InstancedMesh` isn't needed for now.
- Per-part materials (needed for hover and selection) are fine at 500 parts. If larger models arrive, hover and selection can move to a shared highlight pass.

## Alternatives considered

- **One canvas per viewport**: simpler code, but multiple GL contexts with duplicated geometry, and browsers cap the number of contexts.
- **Babylon.js**: capable, but larger, and the design already relies on Three.js tooling (three-mesh-bvh).
- **Perspective by default**: wrong for drafting. Perspective stays available as an option for viewing (VIEW-01).

## To verify

On the user's Windows machine, in the **installed PWA window**, with the Intuos Medium:

- Upper side switch (middle): drag to pan. With Ctrl held, drag up to zoom out and down to zoom in. With Alt held, drag to orbit.
- Releasing Alt after an orbit doesn't focus a window menu, and the middle switch never shows the autoscroll icon.
- Lower side switch (right click) never opens the browser's context menu.
- Hovering the pen (not touching) highlights parts. The status bar shows `pen` and the pressure.
- `?spike=bench` → **Orbit test** in four views reports about 60 fps, and **Edit test** stays under 100 ms.

**Verified 2026-12-23** on the Windows laptop with the Intuos, in the installed PWA: every item above passed.
