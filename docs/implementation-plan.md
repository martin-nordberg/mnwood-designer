# Emmenwood Designer: Implementation Plan

| | |
|---|---|
| **Status** | Draft v0.1, for review |
| **Implements** | `docs/requirements.md` v0.3, following `docs/design.md` |
| **Last updated** | 2026-12-23 |

## 1. Approach

- **Phases** follow §28 of the requirements. **v1 = the end of Phase 4**, when every Must (M) requirement is delivered. There's no deadline, so tasks are **sized**, not scheduled:
  - **S**: up to about 1 day of focused work
  - **M**: 2–5 days
  - **L**: 1–2 weeks. L tasks are split further when they start.
- **Vertical slices.** Each milestone ends with something usable in the running app, not a finished layer that nothing uses yet.
- **Acceptance by reference project.** Each phase finishes by modeling its reference projects from start to finish and checking them in as golden test fixtures (requirements §1.4):

| Phase | Reference projects that become acceptance tests |
|---|---|
| 1 | Plywood bookcase |
| 2 | Shaker end table, dovetailed box |
| 3 | Cabinet with two raised-panel doors, drop-front bread box, hexagonal trivet |
| 4 | All six, re-run with the Phase 4 outputs (cutting diagrams, weight, movement warnings) |

- **Design first, for big choices.** The spike (Phase 0) settles the geometry engine, viewport and file approach before anything is built on them. Each of those decisions is recorded as an ADR in `docs/adr/` [DEV-08].

### 1.1 Definition of done (every task)

- [ ] The code follows the layering rules (design §1). `model/` stays free of DOM and Three.js.
- [ ] Unit and geometry tests are added or updated, and `mise run check` passes (Biome lint, `tsc --noEmit`, `bun test`).
- [ ] New model fields come with a schema update and a migration if `formatVersion` changes [FILE-09], plus a fixture.
- [ ] The UI has tooltips on new controls [LIB-03]. It works with the pen alone (checked on the Intuos).
- [ ] No performance-budget regression on `bench-500.mnwd` (design §18) for tasks that touch rendering, evaluation or collisions.
- [ ] The design doc is updated if the implementation departs from it.

### 1.2 Working conventions

- Small commits straight to `main` (single developer). Tag the end of each phase: `phase-0`, `phase-1`, …, and `v1.0.0` at the end of Phase 4. Releases after that are numbered by the time they are cut, `YY.MM.DD.HH.mm` (tag `v26.12.26.13.18`), by `mise run release`.
- `mise run dev | build | test | e2e | lint | check | deploy` are the only entry points, the same everywhere.
- Deploy to `designer.emmenwood.com` whenever a milestone is usable (one environment [ARCH-02]). The service worker's update prompt delivers new versions [ARCH-07].

---

## 2. Phase 0: Spike (de-risk)

**Goal:** prove the risky foundations on the real machine (Windows, Chrome, Intel Core Ultra 7 155H, Intuos Medium) before building on them.

| # | Task | Reqs | Size |
|---|---|---|---|
| 0.1 | **Scaffold the project**: extend the existing `mise.toml` (keep `gh`; add bun, node LTS); Vite + Solid + TS strict; Biome; `bun test`; Mise tasks; `.gitignore` additions (`dist/`, `node_modules/`, `.wrangler/`) | ARCH-03..06, DEV-01, DEV-02, DEV-07 | S |
| 0.2 | **Deploy path**: `wrangler.jsonc` (assets only, SPA fallback, custom domain), `public/_headers` with CSP; deploy a placeholder page to `designer.emmenwood.com`. *Needs your Cloudflare login (`wrangler login`) and the DNS zone.* | ARCH-01, ARCH-02, DEV-03, NFR-31 | S |
| 0.3 | **PWA skeleton**: manifest (with `file_handlers` and `launch_handler`), `vite-plugin-pwa` in prompt mode; check that it installs and starts offline | ARCH-07, FILE-07 | S |
| 0.4 | **Units module**: length parser (mixed numbers, feet and inches, arithmetic), fraction/decimal formatter with precision and `+`/`−` marks; table-driven tests | MODEL-05..09 | M |
| 0.5 | **Geometry spike**: manifold-3d in a Comlink worker. Board blank plus a **haunched mortise and tenon with the apron flush to the leg's outside face**, and two aprons meeting in one leg (coplanar faces). Confirm closed, valid results, triangle tags surviving the booleans, and timings. Also a roundover cutter sweep and a two-face taper | ARCH-10, ARCH-11 | M |
| 0.6 | **Viewport spike**: one canvas with scissored viewports (quad layout), shared drafting frame for linked views, orthographic cameras; navigation (middle = pan, Ctrl+middle = zoom with up = out, Alt+middle = orbit around the selection, wheel = zoom to cursor); **suppress Alt menu focus, middle-click autoscroll and the context menu in the installed PWA window**; pen hover picking with three-mesh-bvh | UI-06, UI-12, VIEW-01, INPUT-01..07, INPUT-11..13 | M |
| 0.7 | **Performance spike**: generate `bench-500.mnwd` (500 boards, ~300 joints); measure orbit fps, single-edit latency, worker evaluation time for the whole model | NFR-01..04 | S |
| 0.8 | **File spike**: FSA open/save of JSON with Valibot validation; gzip detection; open a file in a second window through the IndexedDB handoff; `launchQueue` with a double-clicked `.mnwd` | FILE-01..04, FILE-11 | S |
| 0.9 | **ADRs**: 0001 geometry engine (manifold-3d, cutter model), 0002 file format (JSON, versioning, migrations), 0003 renderer and viewports, 0004 state (immutable model + Immer + Solid memos) | DEV-08 | S |

**Exit criteria**

- The mortise-and-tenon spike gives valid closed solids in every coplanar case, with tags intact.
- Orbiting `bench-500` runs at 60 fps or better, and one edit takes under 100 ms on the baseline machine.
- All four navigation gestures work with the Intuos side switches in the installed PWA, with no browser interference.
- A placeholder is live at `designer.emmenwood.com` and installs as a PWA.
- If any of these fail, revisit the matching ADR before Phase 1 (e.g. fall back to `InstancedMesh`, or change the Alt binding).

**Status (2026-12-23): Phase 0 is complete, and every exit criterion is met.** Tasks 0.1 to 0.9 are done. Results are recorded in [ADRs 0001 to 0004](adr/README.md).

- **Development machine** (i7-7700, HD Graphics 630):
  - Every leg-corner check passes, including the coplanar faces and the tags.
  - Orbiting bench-500 in four views runs at 59.8 fps (vsync).
  - One edit takes 17.6 ms to the next frame.
  - The site is live and installs.
- **Confirmed by hand** on the Windows laptop with the Intuos, in the installed PWA:
  - the navigation gestures and suppression of browser behavior ([ADR 0003](adr/0003-renderer-and-viewports.md#to-verify))
  - double-click launch of `.mnwd` files ([ADR 0002](adr/0002-file-format.md#to-verify))
  - the bench orbit and edit tests

  The spike pages are `/?spike=geometry`, `/?spike=viewport`, `/?spike=bench` and `/?spike=file`.

---

## 3. Phase 1: MVP (plywood bookcase)

**Goal:** model rectilinear casework and furniture parts with basic joinery, collision rules, dimensions and a cut list.

### 1A. Model core

| # | Task | Reqs | Size |
|---|---|---|---|
| 1A.1 | Model types, IDs, Valibot schema v1, migration framework, empty-model factory (default origin at front-left-bottom, inch/mm settings) | FILE-03, FILE-09, MODEL-01..04, MODEL-10 | M |
| 1A.2 | Store: immutable model signal, Immer commands with patches, undo/redo stack (200+), preview transactions | HIST-01..04, MEAS-08 | M |
| 1A.3 | Selectors and transforms: resolved placement, link-group math (`op ∘ base`, moving through `op⁻¹·D·op`), local frame and face/edge naming | PART-11, PART-12, DUP-07 | M |
| 1A.4 | Worker mirror of the model through patches; dirty tracking; evaluation keys (FNV-1a over a canonical encoding); geometry cache on both sides | ARCH-11, NFR-02 | M |
| 1A.5 | Data files v1: `species.json` (Phase 1 species + density and coefficients), `sheet-materials.json`, `nonwood.json`, `stock.json`, `tools.json` | MAT-01..04, MAT-06, SEL-02, SEL-03, JOIN-08 | M |

### 1B. App shell and UI framework

| # | Task | Reqs | Size |
|---|---|---|---|
| 1B.1 | Shell grid, splitters, saved layout, dark blue/gray/white theme, minimum size | UI-01, UI-07, UI-09, UI-10 | M |
| 1B.2 | Menu bar and compact toolbar (standard-view buttons, Create group with stock drop-down) | UI-02, UI-03, UI-08, DP-02 | M |
| 1B.3 | `MeasureInput` (text + arrows, slider below, steps, Shift×10, repeat, quick picks, range rule, preview/commit) | MEAS-01..10 | M |
| 1B.4 | Properties pane framework: contexts for part, joint, shaping op and model; accordion sections; multi-selection (S) | PROP-01..05, PROP-07..09 | M |
| 1B.5 | Parts tree (flat in Phase 1; assemblies in 3B), visibility, lock, isolate | UI-01, SEL-22, VIEW-10 | M |
| 1B.6 | Problems drawer, status bar, tooltips, dialog primitives | UI-04, UI-05, LIB-03 | S |

### 1C. Viewports and rendering

| # | Task | Reqs | Size |
|---|---|---|---|
| 1C.1 | Turn the spike into `render/`: on-demand renderer, viewport layouts (single, side-by-side, quad), linked drafting frame, animated standard views, zoom to fit or selection | UI-06, UI-12, VIEW-01, VIEW-02, VIEW-04 | M |
| 1C.2 | Scene sync per instance, shared geometries, mirrored winding, flat materials (species, sheet, non-wood), feature edges | VIEW-11, MAT-01, MAT-03, MAT-04 | M |
| 1C.3 | Model and per-part opacity (second transparent pass) | VIEW-05, MAT-10 | S |
| 1C.4 | Hover and selection highlights, face and edge picking from tags, cycling through stacked parts | SEL-12, SEL-13, SEL-20, INPUT-11 | M |
| 1C.5 | Navigation controller and keyboard map (single-key views); jitter threshold; press-and-hold context menu | INPUT-01..09, INPUT-13, INPUT-14 | M |
| 1C.6 | SVG overlay framework (per-viewport projection signals, constant-size text) | DIM-04, NFR-11 | S |

### 1D. Creating and manipulating parts

| # | Task | Reqs | Size |
|---|---|---|---|
| 1D.1 | Tool framework (state machine, prompts, overlays, inline exact entry) | UI-05, SEL-04, SEL-15 | M |
| 1D.2 | Create tools: board, panel (with actual-thickness list), cylinder, solid (tile/glass); choosing the creation plane (face under the cursor → UCS plane → nearest standard plane); grain along the longer side; auto-naming | SEL-01..07, PART-01..03, PART-08..10, DP-03 | M |
| 1D.3 | Select, box select (window vs crossing), Shift/Ctrl toggling, Esc | SEL-10, SEL-11 | S |
| 1D.4 | Handles: stretch (opposite face fixed), move (axes and planes), rotate (part or world axes, angle snaps) | SEL-14, SEL-15, PART-11 | M |
| 1D.5 | Snapping engine and inference guides; increment snapping; Shift to turn snapping off | SEL-16, SEL-18 | M |
| 1D.6 | Set origin (UCS, translation only); coordinates shown in the status bar and properties | MODEL-02, PROP-02 | S |
| 1D.7 | Copy/cut/paste (clipboard JSON, new IDs), delete, lock | SEL-21, SEL-22 | S |

### 1E. Collisions

| # | Task | Reqs | Size |
|---|---|---|---|
| 1E.1 | Worker broad phase (AABB tree) and narrow phase (intersection volume over the evaluated solids) | COLL-01, COLL-04, COLL-09 | M |
| 1E.2 | `maxStretch` / `maxMove` / `maxRotate`: analytic for box-like parts, bisection otherwise; moving set with linked copies; obstacles already overlapping at drag start left out | COLL-02, COLL-05, COLL-06 | M |
| 1E.3 | Snap to face on blocked moves; slider range capped at the collision limit | SEL-17, MEAS-05 | S |
| 1E.4 | Typed values skip prevention; sketch-mode toggle and indicator; `checkModel` after each commit; red overlap meshes; problem entries | COLL-03, COLL-07, COLL-10, UI-04 | M |

### 1F. Joints (framework + Phase 1 types)

| # | Task | Reqs | Size |
|---|---|---|---|
| 1F.1 | Contact detection and joint frame; joint tool flow (type → host → guest); valid-placement checks | JOIN-01 | M |
| 1F.2 | Joint families, auto parameters, reset to defaults, tool-size snapping and "no matching tool" mark; joint properties UI | JOIN-02, JOIN-03, JOIN-08, PROP-03 | M |
| 1F.3 | Evaluation pipeline steps 2 and 5 (extensions, batched cuts); body vs overall length shown in the properties | JOIN-04, PART-13, JOIN-12 | M |
| 1F.4 | Types: **butt, dowel, mortise and tenon (± haunch), dado (through/stopped), groove, rabbet**, each with geometry tests | JOIN-T01..T03, JOIN-T09..T11 | L |
| 1F.5 | Invalid-joint detection and problems; joint highlight toggle; derived items (dowels) | JOIN-06, JOIN-09, JOIN-13 | S |
| 1F.6 | Stretch propagation (design §6.3) with tests over case/shelf graphs | PARAM-01..03 | M |

### 1G. Linked duplicates and mirroring

| # | Task | Reqs | Size |
|---|---|---|---|
| 1G.1 | Duplicate by translation (linked), with or without rotation | DUP-01, DUP-04 | S |
| 1G.2 | Mirror tool (plane picking); linked mirrored copies; four legs by mirroring twice | DUP-02, DUP-03 | M |
| 1G.3 | Linked behavior: stretch, move (keeping the pattern), species/color, delete "this one / all", make unique, sibling outline with "1 of N" | DUP-07, DUP-09, DUP-10 | M |
| 1G.4 | Joint duplication with a confirm dialog | DUP-08 | M |

### 1H. Shaping (Phase 1 ops)

| # | Task | Reqs | Size |
|---|---|---|---|
| 1H.1 | Cutter sweep framework, faceting rule, stops (auto at joints, or manual) | SHAPE-08, SHAPE-09, SHAPE-10 | M |
| 1H.2 | **Roundover, chamfer, taper (1, 2 or 4 faces)**; correct on mirrored copies | SHAPE-01..03, SHAPE-14 | M |

### 1I. Dimensions

| # | Task | Reqs | Size |
|---|---|---|---|
| 1I.1 | Auto-dimension generator (overall, part sizes, gaps) for the six standard views; stable keys | DIM-01, DIM-02, DIM-10 | L |
| 1I.2 | Dragging dimensions (saved offsets), delete and restore, show/hide all, clutter stacking | DIM-03, DIM-06..08, DIM-13 | M |
| 1I.3 | Driving dimensions through `part.stretch` or gap moves | DIM-09, PARAM-04 | M |
| 1I.4 | Measure tool | DIM-14 | S |

### 1J. Persistence

| # | Task | Reqs | Size |
|---|---|---|---|
| 1J.1 | Open/save/save-as, dirty title and `beforeunload`, changed-on-disk check, error handling that never loads half a model | FILE-01..05, FILE-12, NFR-21, NFR-22 | M |
| 1J.2 | One model per window, IndexedDB handoff, `launchQueue`; paste between windows | FILE-07, FILE-11 | M |
| 1J.3 | OPFS autosave with Web Locks, recovery dialog | FILE-08, NFR-20 | M |
| 1J.4 | Recent files, preferences store | FILE-06, HIST-05 | S |

### 1K. Cut list

| # | Task | Reqs | Size |
|---|---|---|---|
| 1K.1 | Cut list grouped by evaluation key, derived items, CSV export, print view; grain-direction arrows in the view | OUT-11, DUP-12, GRAIN-01 | M |

**Phase 1 exit criteria**

- The **plywood bookcase** (sheet sides, shelves in dadoes, back in rabbets) can be modeled from start to finish:
  - entirely in standard views, with no orbiting needed (DP-04)
  - auto dimensions correct
  - cut list correct
  - no problems reported.
- It's saved as `tests/fixtures/bookcase.mnwd` with golden cut-list rows.
- Widening the case moves or stretches the shelves according to PARAM-03 and R-1.
- `bench-500` meets every budget in design §18.
- Tag `phase-1`, and deploy.

---

## 4. Phase 2: Joinery and output (Shaker end table, dovetailed box)

| # | Task | Reqs | Size |
|---|---|---|---|
| 2A.1 | Through mortise and tenon (wedges, proud amount, chamfered end) | JOIN-T04 | M |
| 2A.2 | Loose tenon (Domino presets), producing loose-tenon cut-list items | JOIN-T05, JOIN-13 | M |
| 2A.3 | Dovetail layout engine (ratio from the species, half pins, spacing); **through**, **half-blind**, **secret mitered** | JOIN-T06, JOIN-T07a, JOIN-T07b | L |
| 2A.4 | Splined miter (full-length spline or keys) | JOIN-T08 | M |
| 2A.5 | Automatic mitering of colliding tenons | JOIN-10 | M |
| 2B.1 | Paint finishes, palettes (user preference + colors copied into the model), palette manager, import/export | MAT-07, MAT-08, MAT-13 | M |
| 2B.2 | Sherwin-Williams palette data file (compiled once; lazily loaded chunk; build flag to omit; can be hidden in preferences) | MAT-14 | M |
| 2B.3 | Texture mode (CC0 textures, grain-aligned UVs, end grain), flat/texture toggle; stain tint (S) | MAT-05, MAT-09 | M |
| 2C.1 | Exploded view (outward from assembly centers, factor slider) | VIEW-06 | M |
| 2C.2 | X-ray / hidden-line display | VIEW-07 | S |
| 2D.1 | Hidden-line removal in the worker (feature and silhouette edges, splitting, BVH visibility) | OUT-02 | L |
| 2D.2 | Sheet model, default sheet set (overall + per assembly), sheet editor (place, scale and move views), title block, parts table | OUT-01, OUT-02 | L |
| 2D.3 | Dimensions in paper space; manual dimensions and notes (S) | DIM-11, DIM-12 | M |
| 2D.4 | Print/PDF route, paper sizes, 1:1 tiling with overlap marks; exploded-view drawings | OUT-04, OUT-05 | M |
| 2E.1 | Rough-stock info on parts; rough list (+4″ / +1/2″, nominal thickness rule R-5); board feet, sheet area | PART-14, OUT-12, OUT-13 | M |
| 2F.1 | SVG and DXF R12 export (sheets and part outlines) | OUT-20 | M |
| 2G.1 | Remaining Should items that are cheap now: view cube, PNG of the current view, ease edges | VIEW-03, OUT-21, SHAPE-11 | S |

**Phase 2 exit criteria**

- The **Shaker end table** (tapered legs, mitered mortise-and-tenon aprons, a drawer with half-blind dovetails, a top) and the **dovetailed box** are modeled and checked in as golden fixtures.
- Their overall drawing sheets print at the correct scale.
- The rough list and board feet match hand calculations.
- Tag `phase-2`.

---

## 5. Phase 3: Productivity (cabinet, bread box, trivet)

| # | Task | Reqs | Size |
|---|---|---|---|
| 3A.1 | Named model parameters and expressions in any numeric field | PARAM-05, MODEL-08 | M |
| 3B.1 | Assemblies: model, tree drag/drop, selecting, moving, hiding and duplicating as a unit; assembly properties; part labels; linked assemblies (S) | ORG-01, ORG-04, PROP-06, DUP-11 | M |
| 3B.2 | Personal library: save and insert assemblies; joint presets | ORG-03, LIB-02, JOIN-11 | M |
| 3C.1 | Linear and polar arrays (one-time, linked copies) | DUP-05, DUP-06 | M |
| 3D.1 | Per-part detail sheets with joint dimensions at joinery precision | OUT-03 | M |
| 3E.1 | Joints T12–T18, T20–T24 (miter at any angle, laps, bridle, box joint, tongue and groove, sliding dovetail, biscuit, locking rabbet, drawbore, tusk/wedged/keyed, mitered half-lap and dovetails) | JOIN-T12..T24 | L×2 |
| 3F.1 | Curve tooling: 3-point arcs and fair curves (shared with Phase 4 parts) | PART-05, SHAPE-07 | M |
| 3F.2 | Shaping: cove, ogee, bead, bevel, raised panel, arcs cut from edges | SHAPE-04..07 | L |
| 3G.1 | Frame-and-panel generator (M&T or cope-and-stick, flat or raised panel, mitered corners for the trivet; fixed default panel gap until Phase 4's movement estimate) | JOIN-T22 | L |
| 3H.1 | Generic hardware items in the given order, with clearances; hardware joints (pocket screws, knock-down, bed bolts, cam locks); hardware list | HW-01..05, JOIN-14 | L |
| 3I.1 | Templates: blank inch/metric + end table, bookcase, box, cabinet (from the golden fixtures) | LIB-01 | S |
| 3J.1 | Pen extras: pie menus, pressure-based fine control, Express Key reference card | INPUT-17, INPUT-20, INPUT-21 | M |
| 3J.2 | Align/distribute, holes and cutouts | SEL-19, PART-15 | M |

**Phase 3 exit criteria**

- The **cabinet with two raised-panel doors** (hinges, pulls), the **drop-front bread box** and the **hexagonal trivet** (polar array, 60° miters, panel in a groove, tile glued on) are modeled and checked in as golden fixtures.
- All four templates are available.
- Tag `phase-3`.

---

## 6. Phase 4: Extras and v1 release

| # | Task | Reqs | Size |
|---|---|---|---|
| 4A.1 | Stock inventory UI; cutting diagrams (first-fit decreasing for boards, guillotine for wide boards and sheets, grain respected, kerf) with SVG output and an "extra stock needed" list | OUT-10 | L |
| 4B.1 | Turned parts (revolved profile with square sections) | PART-04 | M |
| 4B.2 | Curved extruded-profile parts | PART-05 | M |
| 4B.3 | Bent laminations | PART-06 | M |
| 4C.1 | Movement estimate; cross-grain warnings; frame-and-panel gap from the estimate; glued-up panels in the cut list | GRAIN-02, GRAIN-03, GRAIN-05 | M |
| 4D.1 | Estimated weight (piece and part) | MAT-11 | S |
| 4E.1 | Saved views (camera, visibility, explode, X-ray), usable on sheets | VIEW-08 | M |
| 4F.1 | GitHub Actions: check, build, e2e, deploy on tag | DEV-05 | S |
| 4G.1 | Release hardening: full Playwright suite, migration fixtures for every format version, performance pass on `bench-500`, help and shortcut reference, README | NFR-50..54, LIB-03 | M |

**v1 exit criteria**

- Every **M** requirement is implemented and traced in §8.
- All six reference projects pass as golden tests, including their cutting diagrams.
- Performance budgets are met.
- Tag `v1.0.0`.

### 6.1 After v1.0.0

Changes since v1.0.0, released by time (§1):

| Release | Change | Reqs |
|---|---|---|
| 26.12.27.08.14 | Drawn sheet panels get empty edge banding, so their blank builds | SEL-01, PART-03 |
| 26.12.27.08.14 | Releases numbered `YY.MM.DD.HH.mm` by `mise run release` | DEV-05 |
| 26.12.27.08.14 | Each viewport's overlay (dimensions above all) is clipped to its viewport when panned | UI-06, UI-12 |
| 26.12.27.08.14 | The toolbar's standard-view buttons removed as duplicates of the view cube, menu and keys | VIEW-02, UI-03, DP-02 |
| 26.12.27.08.14 | Orbiting an Iso view makes it an Orbit (free) view | INPUT-04 |
| 26.12.27.08.14 | The view cube's right-click menu replaces each viewport's view drop-down | VIEW-02, VIEW-03 |
| 26.12.27.08.14 | Auto dimensions: each part size once per view, below and to the right of the assembly, nested by length, overall extents outermost; zoom to fit leaves room for them | DIM-01, DIM-13 |
| next | Parts-list context menu (part, assembly, joint, shaping op, empty space; pen hold too); Delete removes joints and shaping ops picked in the list; no browser menu outside text fields | INPUT-06, INPUT-14, UI-01 |
| next | Section plane, part 1 (5A.1): one per viewport, clipping parts and edges; the view cube menu's Section commands (Cut along X / Y / Z, On, Flip, Show removed side, Selected parts only, Remove); View ▸ Section on/off (Shift+S); the badge, which shows the plane on hover | VIEW-09, VIEW-03 |
| next | Section plane, part 2 (5A.2): exact cut faces from the worker (`sectionCaps`, one request in flight), in each part's colour; picking skips the cut-away side and a cut face picks its part; snapping drops cut-away points and offers the cut outlines | VIEW-09 |
| next | Section plane, part 3 (5A.3): the Section tool (S): hover preview, tap a face, arrow handle with snapping to parallel faces and mid-planes, pen pressure, typed offset, tap to flip, Shift + tap to move; Section here in the viewport's menu; the badge reopens the tool; planes follow their face, *fixed* when it's gone | VIEW-09, INPUT-06, INPUT-20, MEAS |
| next | Section plane, part 4 (5A.4): saved views keep the section (optional in the file format, no version bump); restoring a view saved without one clears the viewport's | VIEW-08, VIEW-09 |
| next | Perspective for Iso and Orbit views: toggle (P, View menu, view cube), viewing distance (presets in the view cube's menu, `[` / `]`, Ctrl+Shift + middle-drag), pen pressure for fine zoom and distance drags, saved with saved views | VIEW-01, VIEW-03, VIEW-08, INPUT-03, INPUT-17, INPUT-20 |
| next | Pan and zoom with the middle button while drawing or dragging, Ctrl switching between them; no orbit then | INPUT-23 |
| next | Press-and-hold no longer opens a context menu, anywhere | INPUT-14 (withdrawn) |

The perspective toggle was part of VIEW-01 (an **M** requirement) but was missing at v1.0.0; the
audit in §8.1 counted orthographic-by-default only.

### 6.2 Planned: section plane (VIEW-09)

Designed in design §10.8 (R-8). Each task follows the definition of done (§1.1); the first four
are released together, the fifth is decided separately.

| # | Task | Reqs | Size |
|---|---|---|---|
| 5A.1 | `SectionPlane` per viewport; clipping of part and edge materials per viewport pass, unclipped twins for *Selected parts only*, X-ray and explode clipped too; View menu Section on/off (Shift+S), the view cube menu's *Section* heading (Cut along X / Y / Z, Flip, Show removed side, Selected parts only, Remove); `SectionBadge` | VIEW-09, VIEW-03 | M |
| 5A.2 | Worker `sectionCaps` (slice each solid, triangulate, outlines); caps drawn in the part's colour and opacity; one request in flight while dragging; cap picking; picking and snapping skip the removed side; cap outlines as snap points | VIEW-09, R-8 | M |
| 5A.3 | Section tool (S): hover preview, tap to place, arrow handle with snapping to parallel faces and mid-planes, Shift to free, pen drag scale, inline offset entry, tap to flip, Shift + tap to move; *Section here* in the viewport's context menu; reference faces followed after each commit, *fixed* when the face goes; help and shortcut reference | VIEW-09, INPUT-06, INPUT-20, MEAS | M |
| 5A.4 | `SavedView.section` (optional in the schema, no format bump), restored with the view; codec round-trip test | VIEW-08 | S |
| 5A.5 | *Later, if wanted:* section views on sheets: `sections(q)` with a plane, `trimByPlane`, cut regions as hatched fills (style decided then), in SVG and DXF | VIEW-09, OUT-05, OUT-20 | L |

Tests: unit tests for the plane math (reference following, flip, snapping offsets) and for
`sectionCaps` on the reference projects (a cap's area matches the part's cross-section); an e2e
spec that sections the end table through a leg's mortise and checks the caps, the badge, Shift+S,
picking through the cut and a saved view's round trip; with a section on, `bench-500` still pans
and orbits at 60 fps (NFR-01) and drags the handle at 30 fps or more (design §18).

---

## 7. Dependencies

```mermaid
flowchart TD
  P0["Phase 0 spike"] --> A["1A Model core"]
  A --> B["1B Shell & UI"]
  A --> C["1C Viewports"]
  B --> D["1D Create & manipulate"]
  C --> D
  D --> E["1E Collisions"]
  D --> F["1F Joints"]
  E --> F
  F --> G["1G Linked & mirror"]
  F --> H["1H Shaping"]
  C --> I["1I Dimensions"]
  F --> I
  A --> J["1J Persistence"]
  F --> K["1K Cut list"]
  G & H & I & J & K --> P1(("Phase 1 ✓"))
  P1 --> J2["2A Joinery"] & AP["2B Appearance"] & EX["2C Exploded/X-ray"] & DR["2D Drawings"] & RL["2E Rough list"]
  DR --> EXP["2F DXF/SVG"]
  J2 & AP & EX & DR & RL & EXP --> P2(("Phase 2 ✓"))
  P2 --> ASM["3B Assemblies"] --> FP["3G Frame & panel"]
  P2 --> CRV["3F Curves & shaping"] --> FP
  P2 --> ARR["3C Arrays"] & JT["3E Joints T12–T24"] & HW["3H Hardware"] & DET["3D Detail sheets"]
  FP & ARR & JT & HW & DET --> P3(("Phase 3 ✓"))
  P3 --> CUT["4A Cutting diagrams"] & PARTS["4B Turned/curved/bent"] & GR["4C Movement"]
  CRV --> PARTS
  CUT & PARTS & GR --> V1(("v1.0"))
```

---

## 8. Requirement coverage

Where each requirement area lands. **M** items marked *later phase* are still delivered before v1.

| Area | Phase 0 | Phase 1 | Phase 2 | Phase 3 | Phase 4 |
|---|---|---|---|---|---|
| ARCH | 01–12 (spike) | hardened | | | |
| FILE | 01–04 (spike) | 01–09, 11, 12 | | | |
| MODEL | 05–09 (units) | 01–04, 10 | | 08 (expressions in all fields) | |
| UI | | 01–10, 12 | | | |
| INPUT | 01–07, 11–13 | 08, 09, 14 | 15 (view cube) | 17, 20, 21 | |
| VIEW | 01 | 02, 04, 05, 10, 11 | 03, 06, 07, 13 | | 08 |
| SEL | | 01–07, 10–18, 20–22 | | 19 | |
| PART | | 01–03, 08–13 | 14 | 15 | 04–06 |
| PARAM | | 01–04 | | 05 | |
| DUP | | 01–04, 07–10, 12 | | 05, 06, 11 | |
| JOIN | | 01–09, 12, 13; T01–T03, T09–T11 | 10; T04–T08 | 11, 14; T12–T24 | |
| SHAPE | | 01–03, 08–10, 14 | 11 | 04–07 | |
| COLL | | 01–07, 09, 10 | | 08 | |
| DIM | | 01–10, 13, 14 | 11, 12 | | |
| MEAS | | 01–10 | | | |
| PROP | | 01–05, 07–09 | | 06 | |
| MAT | | 01–04, 06, 10 | 05, 07–09, 13, 14 | | 11 |
| GRAIN | | 01 | | | 02, 03, 05 |
| HW | | | | 01–05 | |
| ORG | | | | 01, 03, 04 | |
| OUT | | 11 | 01, 02, 04, 05, 12, 13, 20, 21 | 03 | 10 |
| HIST | | 01–05 | | | |
| LIB | | 03 | | 01, 02 | 03 (reference card) |
| NFR | budgets measured | 01–05, 10, 11, 20–23, 30–32, 50, 53 | 51, 52 | | 54, full pass |
| DEV | 01–04, 06–08 | | | | 05 |

### 8.1 v1 release audit

At v1.0.0, each of the 210 **M** requirements was checked against the code. 170 are cited as
`[REQ-ID]` where they're implemented or tested. The other 40 are met by the project's structure
or by code that doesn't cite them. Their evidence:

| Requirements | Evidence |
|---|---|
| DP-01, DP-02, DP-04 | The quad layout opens on Top, Iso, Front and Right, orthographic by default, with view buttons and single keys (after v1.0.0 the view cube replaced the buttons); every tool works in a standard view (`e2e/viewports.spec.ts`, the tool specs) |
| ARCH-02, DEV-03 | `wrangler.jsonc` deploys static assets to `designer.emmenwood.com`, the only environment |
| ARCH-03 | `tsconfig.json` strict, with `noUncheckedIndexedAccess` |
| ARCH-04, ARCH-05, DEV-01 | SolidJS 2, Bun, Vite with `@solidjs/vite-plugin` (`package.json`) |
| ARCH-06, DEV-02 | `mise.toml` pins the tools and defines the tasks |
| ARCH-08, NFR-30, NFR-32 | No server and no network code; the CSP allows `connect-src 'self'` only |
| ARCH-09 | `src/render/`: Three.js driven imperatively, no binding library |
| ARCH-12 | `src/model` and `src/commands` (data, undo), `src/geometry` and `src/worker` (solids), `src/render` and `src/ui` (view) |
| FILE-02, FILE-04 | `.mnwd`; the File menu's commands and shortcuts (`e2e/files.spec.ts`) |
| UI-09 | `src/app/theme.css` |
| INPUT-02, INPUT-03, INPUT-10 | `src/input/navigation.ts`; `e2e/viewport-spike.spec.ts` (pan, zoom, pen hover and tap); checked on the Intuos under Windows in Phase 0 |
| INPUT-08, INPUT-09 | The action registry's shortcuts, single-key views; Help lists them from the registry (`tests/app/actions.test.ts`) |
| VIEW-11, SEL-13 | Edge line segments on every mesh; hover and selection colours (`src/render/viewportHost.ts`) |
| PART-02, PART-09 | The cylinder kind; the part properties panel |
| PARAM-02, JOIN-05 | Joints and shaping are features re-evaluated when parts resize; the narrow phase leaves joinery out of overlaps (`src/collision/narrow.ts`, COLL-04) |
| MAT-04, MAT-10 | Ceramic tile, glass, steel, brass and aluminum (`src/data/nonwood.json`); opacity model-wide and per part |
| HIST-02 | A drag's previews commit as one undo step (`tests/commands/store.test.ts`) |
| NFR-10 | Playwright runs the Chrome channel; Windows checked in Phase 0 |
| NFR-31 | `public/_headers`: strict CSP, no third-party scripts |
| NFR-50, NFR-53 | `mise run check` (Biome, `tsc`, `bun test`), run in CI |
| DEV-04, DEV-06, DEV-07 | The GitHub origin; `LICENSE` (Apache-2.0); dependencies are MIT or Apache-2.0; no copied configuration |

The performance budgets (NFR-01..04) are measured in `e2e/performance.spec.ts`. Design §18
gives the numbers at v1.0.0.

---

## 9. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Boolean robustness on coplanar faces and joinery edge cases | Broken parts, collisions reported wrongly | Spike 0.5 tests the worst cases first; geometry tests for every joint; per-feature failure containment [NFR-23] |
| The Alt+middle gesture fights Chrome or Windows (menu focus, Wacom driver quirks) | Orbiting unreliable with the pen | Tested in spike 0.6 in the installed PWA; fallback is to remap orbit (e.g. Shift+middle) and update INPUT-04 |
| Stretch propagation (PARAM-03) surprises on real cases | Parts move or stretch unexpectedly | Explicit rules (design §6.3); graph tests from the reference projects; a preview that highlights parts that will move or stretch before release |
| Collision checks too slow during drags | Laggy pen dragging | Analytic fast path for box-like parts; only one query per frame; exact check on release |
| Hidden-line removal quality on drawings | Messy shop drawings | Mostly planar geometry; silhouettes only on curved parts; golden SVG snapshots of the reference projects |
| Linked mirrors combined with joint duplication | Missing or doubled joints | Joint families; a confirm dialog listing the joints; tests on the four-leg table |
| File-format churn across phases | Old files fail to open | Migrations from v1 onward; a fixture per version [NFR-54] |
| Collecting the Sherwin-Williams color data | Incomplete palette | Kept as a separate data file that can be extended or removed at any time [MAT-14] |
| A single developer and no deadline let scope drift | v1 never ships | Phases close on the reference projects; Should/Could items wait unless they're cheap within a task already open |

---

## 10. Immediate next steps

v1.0.0 is done. Changes since are listed in §6.1; each is released with `mise run release`,
pushed with its tag, and deployed with `mise run deploy`.

The next planned work is the section plane (§6.2), tasks 5A.1 to 5A.4.
