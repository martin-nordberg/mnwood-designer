# Emmenwood Designer: Requirements

| | |
|---|---|
| **Status** | Draft v0.2: first round of answers folded in |
| **Source** | `docs/concept.md`, answers to the v0.1 open questions, plus common practice in woodworking-design software |
| **Last updated** | 2026-12-23 |

## How to use this document

- Each requirement has an ID (e.g. `PART-03`), a **priority** and a **source**:
  - Priority: **M** = Must (v1), **S** = Should, **C** = Could (nice to have), **W** = Won't (for now; recorded so it isn't forgotten)
  - Source: **[C]** = concept doc, **[A]** = decided in your answers to v0.1, **[D]** = drawn from domain practice and suggested here
- Each section ends with a **Decisions** table recording the v0.1 questions and your answers, followed by any **new open questions** (with `> **Answer:**` blocks to fill in).
- Where an answer overrides the concept doc, the requirement says so ("supersedes concept").

### Changes from v0.1

- New §2 **Design principles**: an orthographic-first, "2-D feel" workflow (from your additional notes and Q-MISC-1).
- **Navigation bindings changed**: middle-drag pans, Ctrl+middle zooms, Alt+middle orbits (supersedes concept).
- **Part creation**: pick the shape and stock thickness on the toolbar, then click-drag in the screen plane.
- Scope: single user, personal use, Chromium only, purely static, no telemetry. Chairs and compound angles are out. Sheet goods are equal to solid wood.
- Many [D] items re-prioritized; several dropped to **W**.
- 15 new follow-up questions.

---

## 1. Product overview

### 1.1 Purpose

Emmenwood Designer is a browser-based, parametric, part-centric 3-D design tool for **traditional woodworking and cabinetmaking**. It helps a woodworker design furniture and casework, see it in 3-D, work out joinery, and come away with what's needed in the shop: drawings, cutting diagrams, cut lists and lumber lists.

### 1.2 Target user

- **A single user** (the author): an experienced woodworker who builds solid-wood furniture and sheet-goods casework with hand tools and standard machines, and who does a lot of frame-and-panel work.
- Familiar with **Solid Edge**. Prefers working in traditional orthographic views over free 3-D orbiting.
- Uses a **Wacom Intuos** pen tablet as the main pointing device, on **Windows + Chrome**.
- Personal use only. No plans to sell or license. No accounts, payment or licensing features.

### 1.3 In scope

- 3-D modeling of furniture and casework (solid wood **and sheet goods, with equal importance**) as an assembly of parts.
- Joinery (including frame-and-panel), edge and face shaping, species and paint appearance, generic hardware.
- Automatic dimensioning, persistent drawing sheets, cutting diagrams and shop lists.
- Local file storage. Works offline as a PWA.

### 1.4 Reference projects (acceptance tests)

The MVP must be able to model each of these end to end, including joinery, dimensions and shop outputs:

1. **Shaker end table**: tapered legs, aprons joined to the legs with mortise and tenon, a drawer, a top.
2. **Dovetailed box**: through dovetails or half-blind dovetails, a lid.
3. **Plywood bookcase**: sheet-good sides, shelves in dadoes, a back in rabbets.
4. **Simple cabinet with two raised-panel doors**: carcase, face frame or frameless, frame-and-panel doors, hinges, pulls.
5. **Bread box**: see Q-OVR-7.
6. **Hexagonal trivet with an inlaid tile**: six frame pieces with 60° miters (needs a **polar array**) around a recess holding a non-wood tile.

### 1.5 Out of scope

- **OS-01** [W][C] CNC/CAM: toolpaths, G-code, nesting for routers.
- **OS-02** [W][D] Photorealistic rendering (ray tracing).
- **OS-03** [W][D] Structural or engineering analysis beyond rule-of-thumb warnings (see GRAIN).
- **OS-04** [W][D] Collaboration, cloud storage, accounts, sharing.
- **OS-05** [W][C][A] Unit conversion between metric and imperial models: **never needed**.
- **OS-06** [W][A] **Chairs**: splayed or raked legs, **compound angles**, rotation about arbitrary axes.
- **OS-07** [W][A] **Import** of other formats (SketchUp, STL/OBJ, DXF, reference images), at least initially.
- **OS-08** [W][A] Commercial features: licensing, payment, accounts.
- **OS-09** [W][A] Telemetry and error reporting.
- **OS-10** [W][A] Non-Chromium browsers.

### 1.6 Glossary

| Term | Meaning |
|---|---|
| Part | A single solid piece of wood, sheet good, hardware item or other material (e.g. a tile) |
| Model | The whole design stored in one `.mnwd` file |
| Assembly | A named group of parts (e.g. "Drawer 1", "Carcase") |
| Linked duplicate | A copy of a part that shares its definition with the original (like a CAD *instance*) |
| Joint | A relationship between two (or more) parts that changes their geometry |
| Shaping op | An edge or face operation on one part (roundover, chamfer, taper…) |
| L / W / T | Length (along the grain), width (across the grain) and thickness of a board |
| Rough / finished | Dimensions before and after milling |
| Standard view | One of the six orthographic views: Front, Back, Left, Right, Top, Bottom |
| UCS | User coordinate system: the movable origin used to display and enter coordinates |

### Decisions: overview

| Question | Decision |
|---|---|
| Q-OVR-1 User base | Just the author |
| Q-OVR-2 Commercial model | None planned |
| Q-OVR-3 Reference projects | The three suggested ones, plus a cabinet with two raised-panel doors, a bread box and a hexagonal trivet with an inlaid tile (§1.4) |
| Q-OVR-4 Sheet goods | Equal importance to solid wood |
| Q-OVR-5 Chairs | Out for now (OS-06) |
| Q-OVR-6 Shared with ProvisionLens | Only the host domain name |

### New open questions: overview

**Q-OVR-7.** What kind of **bread box** do you have in mind: a **tambour** (roll-top) door, a hinged or curved lift-up lid, or a drop-front? A tambour needs slat parts, a curved track groove and a canvas backing. It's a good stress test, but it adds a "curved groove" joint and a slat array that follows a path.

> **Answer:**
>
> Drop-front is fine

**Q-OVR-8.** For the **hexagonal trivet**: is the tile set in a rabbet around the inside of the hexagonal frame, or in a pocket in a solid base? Is the tile a standard size (e.g. 4″ or 6″ square), or a hexagonal tile?

> **Answer:**
>
> Hexagonal frame encloses a plywood panel (like a paneled door with mitered corners) that the tile is glued to.

---

## 2. Design principles

These come from your additional notes and from Q-MISC-1. They take precedence when a requirement is ambiguous.

- **DP-01** [M][A] **2-D feel first.** Most woodworking geometry is rectilinear. Creating and editing parts should feel like drafting in orthographic views, not like spinning a 3-D model around. 3-D orbiting is for checking and presentation, not required for ordinary edits.
- **DP-02** [M][A] **Traditional orthographic views are always at hand**, for editing as well as output: one-click Front/Back/Left/Right/Top/Bottom buttons on the toolbar, an optional multi-viewport layout, and orthographic projection by default.
- **DP-03** [M][A] **Stock-first part creation.** The user picks a part shape and a standard stock thickness (or diameter) *before* drawing, then just click-drags the length and width in the plane of the screen. There's no "pull up the thickness" step.
- **DP-04** [M][D] **Every edit is possible in an orthographic view.** Any operation (create, move, stretch, join, shape, dimension) must be possible without leaving a standard view.
- **DP-05** [M][D] **Woodworker vocabulary.** Use L/W/T, stock thicknesses, real tool sizes and joint names rather than generic CAD terms.

---

## 3. Architecture and platform (ARCH)

- **ARCH-01** [M][C] Delivered as a Progressive Web App served from Cloudflare Workers **static assets only**. There is no server-side logic, database or storage [A].
- **ARCH-02** [M][C] Production URL: `designer.emmenwood.com`. This is the **only deployment environment**, with no staging or preview deployments [A].
- **ARCH-03** [M][C] TypeScript (strict mode).
- **ARCH-04** [M][C] SolidJS for the UI, using fine-grained reactivity.
- **ARCH-05** [M][C] Bun for package management, scripts and tests. **Vite + vite-plugin-solid** (run with Bun) for the dev server and production build [A].
- **ARCH-06** [M][C] Tool versions pinned with Mise (`mise.toml`), with Mise tasks for common commands. Use the **latest versions** of all tools, starting from scratch [A].
- **ARCH-07** [M][D] Installable PWA: manifest, service worker, **fully offline** after first load, and an update prompt when a new version is deployed.
- **ARCH-08** [M][D] All modeling runs client-side.
- **ARCH-09** [M][A] Rendering with **Three.js**, driven imperatively from Solid effects (no Solid–Three binding library).
- **ARCH-10** [M][A] Geometry: **mesh-based modeling with `manifold-3d`** (WASM) for solid booleans (Q-ARCH-2 option a). Joints and shaping ops are expressed as **cutter solids** subtracted from blanks, behind a narrow internal geometry interface so the engine could be swapped later.
- **ARCH-11** [S][D] Heavy geometry work (booleans, collision checks) runs in a Web Worker.
- **ARCH-12** [M][D] Clean separation between the **document model** (pure data, serializable, undoable), **geometry evaluation** (data → solids) and the **view** (rendering and UI).

### Decisions: architecture

| Question | Decision |
|---|---|
| Q-ARCH-1 Renderer | Three.js with custom (imperative) Solid effects |
| Q-ARCH-2 Geometry engine | Option (a): meshes + manifold-3d |
| Q-ARCH-3 Server side | Purely static |
| Q-ARCH-4 Bundler | Vite is fine |
| Q-ARCH-5 Environments | One deployment environment only |

---

## 4. Files and storage (FILE)

- **FILE-01** [M][C] Models are stored locally via the **File System Access API**.
- **FILE-02** [M][C] File extension `.mnwd`.
- **FILE-03** [M][A] File format: **JSON**, optionally gzip-compressed, with a top-level `formatVersion` field (Q-FILE-1 option a).
- **FILE-04** [M][D] New / Open / Save / Save As / Close, with standard shortcuts (Ctrl+N/O/S, Ctrl+Shift+S).
- **FILE-05** [M][D] An unsaved-changes indicator, and a warning before closing with unsaved changes.
- **FILE-06** [S][D] **Recent files** list (file handles kept in IndexedDB).
- **FILE-07** [S][D] PWA **file handling**: `.mnwd` registered in the manifest so double-clicking a file opens the installed app.
- **FILE-08** [M][D] **Autosave / crash recovery** to the Origin Private File System, with recovery offered on next launch.
- **FILE-09** [M][D] The format is **versioned**. Older files are migrated on open. Newer files are refused with a clear message.
- **FILE-10** [C][D] An embedded **thumbnail** (base64 PNG inside the JSON) for the recent-files list.
- **FILE-11** [M][A] **Several models open at once**, with **copy/paste of parts and assemblies between models**. See Q-FILE-7.
- **FILE-12** [C][D] Detect when the file changed on disk before saving over it.
- **FILE-13** [W][A] Undo history is **not** saved in the file.
- **FILE-14** [W][A] No named snapshots inside a file. Save As is enough.
- **FILE-15** [W][A] No fallback for browsers without File System Access (Chromium only).

### Decisions: files

| Question | Decision |
|---|---|
| Q-FILE-1 Format | JSON (option a) |
| Q-FILE-2 Undo in file | Not saved |
| Q-FILE-3 Snapshots | Save As only |
| Q-FILE-4 Browsers | Chromium only |
| Q-FILE-5 Import | None initially (OS-07) |
| Q-FILE-6 Several models open | Yes, with copy/paste between them |

### New open questions: files

**Q-FILE-7.** How should several open models be presented? (a) **Separate app windows**, one model per window, which is the simplest fit for an installed PWA. Copy/paste between windows uses the system clipboard. (b) **Tabs inside one app window**. *Recommendation: (a) first, (b) later if wanted.*

> **Answer:**
>
> option a

---

## 5. Model, units and coordinate system (MODEL)

- **MODEL-01** [M][C] Right-handed, **Z-up** coordinate system.
- **MODEL-02** [M][C][A] The **origin can be moved** at any time as a **user coordinate system (UCS)**. Stored geometry is unaffected, and only displayed and entered coordinates change. The UCS **translates only, with no rotation**.
- **MODEL-03** [M][A] Default origin for new models: **front-left-bottom corner** of the piece, on the floor plane (Z = 0).
- **MODEL-04** [M][C] Each model is **inches or metric**, chosen at creation. There is no conversion, ever. Default is inches. Metric models use **millimeters only** [A].
- **MODEL-05** [M][C] Inch models have a model-level **decimal or fractional** display setting.
- **MODEL-06** [M][A] Fractional precision: **1/16″ for general dimensions** and **1/64″ for joinery dimensions** by default, both adjustable per model. When a value isn't exact at the display precision, it's marked (e.g. `3 5/16+`).
- **MODEL-07** [M][D] Lenient parsing: `3.5`, `3 1/2`, `3-1/2`, `3 1/2"`, `1' 2"`, `7/8`. Metric: `450`, `450mm`.
- **MODEL-08** [S][D] Arithmetic in numeric fields: `24 - 2*3/4`.
- **MODEL-09** [M][D] One canonical internal unit per model (inches or mm), double precision, with a defined comparison tolerance (0.001″ / 0.01 mm).
- **MODEL-10** [S][D] Model metadata: title, description, notes, created and modified dates.

### Decisions: model and units

| Question | Decision |
|---|---|
| Q-MODEL-1 Movable origin | UCS (display/entry only); no rotation |
| Q-MODEL-2 Default origin | Front-left-bottom, on the floor |
| Q-MODEL-3 Metric unit | mm only |
| Q-MODEL-4 Unit conversion | Never needed |
| Q-MODEL-5 Fraction precision | 1/16″ general, 1/64″ joinery |

---

## 6. User interface layout (UI)

- **UI-01** [M][C][A] Single-page layout with:
  1. Top-level **pull-down menu bar**
  2. **Tool ribbon**: a **single compact toolbar** to start (no Office-style tabs) [A]
  3. Left **model browser / parts tree** (assemblies → parts → joints and shaping ops) [A]
  4. Main **drawing panel**, with single or multi-viewport layouts (UI-06)
  5. Right **properties pane** (context-sensitive)
  6. Bottom **problems drawer** for errors and warnings [A]
- **UI-02** [M][D] Menus (proposed): **File** (New, Open, Recent, Save, Save As, Export, Print, Model settings), **Edit** (Undo, Redo, Cut, Copy, Paste, Duplicate, Delete, Select All, Preferences), **View** (standard views, viewport layout, projection, opacity, dimensions on/off, exploded view, X-ray, saved views, panels), **Insert** (parts, joints, shaping, hardware, dimension), **Tools** (measure, cut list, cutting diagram, check model), **Help**.
- **UI-03** [M][A] Toolbar groups (proposed): **Standard views** (Front, Back, Left, Right, Top, Bottom, Iso; one click each) · **Create** (part shape + stock thickness/diameter drop-down) · Select/Move/Rotate · Duplicate/Mirror/Array · Joinery · Shaping · Dimension/Measure · Display (opacity, X-ray, exploded).
- **UI-04** [M][A] The **problems drawer** at the bottom lists intersections, invalid joints and warnings (grain, movement) with click-to-select. It shows a count badge and can be collapsed.
- **UI-05** [S][D] **Status bar**: current tool, prompt, cursor coordinates (in UCS), selection count.
- **UI-06** [M][A] **Multi-viewport** layouts: single, two side-by-side and quad (e.g. Top / Front / Right / Iso). Each viewport can be set to any standard view, and all are editable. See Q-UI-6.
- **UI-07** [S][D] Resizable, collapsible left, right and bottom panes. The layout is remembered.
- **UI-08** [M][D] Pen-friendly hit targets (≥ 32 px toolbar buttons) and tooltips on hover.
- **UI-09** [M][A] Theme: **dark blue / gray / white** palette. No other branding requirements.
- **UI-10** [M][D] Minimum window size 1280×800.
- **UI-11** [W][A] Customizable or tabbed ribbon (maybe later).

### Decisions: UI

| Question | Decision |
|---|---|
| Q-UI-1 Parts tree | Yes, on the left |
| Q-UI-2 Ribbon style | Single compact toolbar to start |
| Q-UI-3 Multi-viewport | Include it |
| Q-UI-4 Style | Dark blue / gray / white theme |
| Q-UI-5 Errors and warnings | Bottom drawer |

### New open questions: UI

**Q-UI-6.** Multi-viewport details: should the quad layout default to **Top / Front / Right / Iso** (the usual CAD third-angle layout, as used in the US)? Should the views be **linked** (zoom and pan in one keeps the others aligned along shared axes, like a drafting board), or independent?

> **Answer:**
>
> default as suggested; views linked 

---

## 7. Pointer input: mouse and Wacom pen (INPUT)

### 7.1 Navigation bindings (supersedes concept)

- **INPUT-01** [M][C] **Left click/drag**: select, create and edit parts. Normal focus behavior in non-drawing UI.
- **INPUT-02** [M][A] **Middle-drag: pan.**
- **INPUT-03** [M][A] **Ctrl + middle-drag: zoom.** Drag **up to zoom out, down to zoom in**.
- **INPUT-04** [M][A] **Alt + middle-drag: rotate (orbit).** The orbit center is the **selection's center** if something is selected, otherwise the **whole model's center**.
- **INPUT-05** [M][A] **Scroll wheel** zooms as well (toward the cursor).
- **INPUT-06** [M][C] **Right click**: context-sensitive menu.
- **INPUT-07** [M][D] Suppress browser defaults in the viewport: middle-click autoscroll or paste, the context menu, and on Windows **the Alt key activating the browser menu** after an Alt + middle-drag.
- **INPUT-08** [M][C] Keyboard-only accessibility isn't a priority. Common shortcuts are provided (Undo/Redo, Delete, Escape to cancel, number entry while drawing, standard-view shortcuts; see Q-INPUT-7).
- **INPUT-09** [S][A] Optional binding presets are **not required**. The user is used to Solid Edge, so defaults and shortcuts should feel familiar to a Solid Edge user where practical.

### 7.2 Wacom Intuos pen

- **INPUT-10** [M][D] Everything works **pen-only**. Middle-button actions are reached through a pen side switch mapped to middle click, combined with the Ctrl/Alt keys under the other hand.
- **INPUT-11** [M][D] **Hover feedback**: pre-highlight the face, edge or part under the pen before it touches.
- **INPUT-12** [M][D] Documented **recommended Intuos driver mapping**: lower side switch = middle click, upper side switch = right click. See Q-INPUT-8.
- **INPUT-13** [M][D] **Jitter tolerance**: a pen tap with a few pixels of movement registers as a click, not a drag. The threshold is configurable.
- **INPUT-14** [S][D] **Press-and-hold** with the pen tip opens the context menu.
- **INPUT-15** [S][D] On-screen **view cube** with standard-view faces, usable with the pen tip alone.
- **INPUT-16** [C][D] Hold-key temporary navigation (e.g. space + drag pans).
- **INPUT-17** [S][A] **Express Keys**: ship a recommended shortcut map (e.g. Undo, Select, standard views, toggle dimensions, toggle opacity).
- **INPUT-18** [W][A] Touch gestures.
- **INPUT-19** [W][A] Eraser end deletes.
- **INPUT-20** [S][A] **Pressure for fine control**: light pressure gives fine increments when dragging to stretch or move a part, and firm pressure gives normal increments.
- **INPUT-21** [S][A] **Pie / marking menus**: radial menus for fast tool selection by flicking the pen.
- **INPUT-22** [W][A] Pen-display (Cintiq) specific layout. The user has an Intuos (pen tablet).

### Decisions: input

| Question | Decision |
|---|---|
| Q-INPUT-1 Pan | Larger change: middle-drag pan, Ctrl+middle zoom, Alt+middle rotate |
| Q-INPUT-2 Zoom direction | Drag up = zoom out, down = zoom in; scroll wheel also zooms |
| Q-INPUT-3 Orbit center | Selection if present, otherwise the whole model |
| Q-INPUT-4 Device | Wacom Intuos |
| Q-INPUT-5 Familiar program | Solid Edge |
| Q-INPUT-6 Optional pen features | Express Keys (17), pressure (20), pie menus (21) only |

### New open questions: input

**Q-INPUT-7.** Should **standard-view keyboard shortcuts** follow Solid Edge? As I recall, Solid Edge uses Ctrl+F (front), Ctrl+T (top), Ctrl+R (right), Ctrl+L (left), Ctrl+I (isometric). Note that Ctrl+F, Ctrl+T, Ctrl+R and Ctrl+L are also Chrome shortcuts. Inside the installed PWA window most of them can be taken over, but Ctrl+T (new tab) can't. Do you want Solid Edge shortcuts, or plain single keys (F, T, R, L, I…) while the viewport has focus?

> **Answer:**
>
> No need to follow Solid Edge keyboard shortcuts

**Q-INPUT-8.** Which **Intuos model** do you have (e.g. Intuos S/M, Intuos Pro), and how are its two side switches mapped today? Is "lower switch = middle click, upper switch = right click" workable with holding Ctrl/Alt on the keyboard to zoom and orbit?

> **Answer:**
>
> Intuos Medium. I have lower switch = right click and upper switch = middle click, if that matters. 

---

## 8. Viewport and visualization (VIEW)

- **VIEW-01** [M][A] **Orthographic projection is the default**, with a toggle to perspective.
- **VIEW-02** [M][A] **One-click standard views** on the toolbar: Front, Back, Left, Right, Top, Bottom, Isometric. Also **Zoom to fit** and **Zoom to selection**. Changing views animates briefly so you stay oriented.
- **VIEW-03** [S][D] View cube showing orientation, where clicking a face selects that view.
- **VIEW-04** [M][D] A **ground grid** in model units, plus axis indicators at the UCS origin.
- **VIEW-05** [M][C][A] **Opacity**, both model-wide (concept) and **per part** (overriding the model value).
- **VIEW-06** [M][A] **Exploded view**: parts move apart along their joint axes, with an adjustable amount. *(Your top viewing priority.)*
- **VIEW-07** [S][A] **X-ray / hidden-line** display (hidden edges dashed). *(Second priority.)*
- **VIEW-08** [S][A] **Saved views**: named camera, visibility, explode and X-ray settings, reusable on drawing sheets.
- **VIEW-09** [C][A] Section planes (lower priority).
- **VIEW-10** [S][D] **Isolate** and **hide/show** parts and assemblies.
- **VIEW-11** [M][D] Visible part edges (outline rendering) so adjoining parts stay distinguishable.
- **VIEW-12** [C][D] Soft lighting and shadows for presentation.
- **VIEW-13** [C][D] Export the current view as a PNG.

### Decisions: viewport

| Question | Decision |
|---|---|
| Q-VIEW-1 Opacity | Model-wide and per part |
| Q-VIEW-2 Priorities | Exploded view, then X-ray, plus saved views |
| Q-VIEW-3 Default projection | Orthographic |

---

## 9. Creating, selecting and manipulating parts (SEL)

### 9.1 Creating parts (stock-first)

- **SEL-01** [M][A] Creating a part: (1) choose the **part shape** on the toolbar (board, cylinder, sheet panel, …), (2) choose the **stock thickness** (boards/panels) or **diameter** (cylinders) from a toolbar drop-down, (3) **click-drag in the plane of the screen** to set the length and width. Thickness lies along the view direction. There is no separate "pull up thickness" step.
- **SEL-02** [M][A] Standard board thicknesses in the drop-down (inches): **1/4, 3/8, 1/2, 3/4, 1, 1-1/4, 1-1/2, 2**. A custom value can also be typed. Metric list: see Q-SEL-5.
- **SEL-03** [M][A] Cylinders work the same way: diameter from the drop-down, length dragged. See Q-SEL-5.
- **SEL-04** [M][D] While dragging, live dimensions show L × W, which snap to the slider increment (1/8″ / 5 mm), and exact values can be typed during the drag.
- **SEL-05** [M][D] Grain direction defaults to the **longer** dragged dimension (see Q-SEL-5).
- **SEL-06** [M][D] Where the new part sits along the view direction: see Q-SEL-4.

### 9.2 Selecting and editing

- **SEL-10** [M][D] Click selects. Shift/Ctrl-click adds or toggles. Escape clears.
- **SEL-11** [M][D] Box selection (window vs crossing, by drag direction).
- **SEL-12** [M][D] Sub-selection of a **face** or **edge** (for joints, shaping, stretching).
- **SEL-13** [M][D] Distinct selection and hover highlights.
- **SEL-14** [M][A] **Stretch handles** on faces: dragging a face changes L/W/T with the **opposite face fixed**.
- **SEL-15** [M][D] **Move** tool with axis-constrained handles, and exact distance entry while dragging.
- **SEL-16** [M][D] **Snapping and inference**: vertices, midpoints, face centers, faces, edges, flush alignment with other parts, with visual hints.
- **SEL-17** [M][A] **Snap to face**: a move blocked by another part stops flush against it (see COLL-02). This is the main way to place parts tightly together.
- **SEL-18** [M][D] Grid/increment snapping that follows the slider stops. A held modifier turns snapping off.
- **SEL-19** [S][D] **Align/Distribute** (flush faces, center on a part, even spacing).
- **SEL-20** [S][D] Repeated clicks cycle through stacked parts.
- **SEL-21** [M][D] Copy/paste of parts (paste in place or at the cursor), including between models (FILE-11).
- **SEL-22** [M][D] **Lock** a part against accidental edits.

### Decisions: creation and selection

| Question | Decision |
|---|---|
| Q-SEL-1 Creating parts | Toolbar picks the shape (and thickness), then click-drag |
| Q-SEL-2 Stretch behavior | Opposite face stays fixed |
| Q-SEL-3 Default board size | Not needed: thickness comes from the toolbar, length and width from the drag |

### New open questions: creation

**Q-SEL-4.** When you click-drag a new board in a standard view (e.g. Front), **where does it go in depth** (along the line of sight)?
(a) Against the face of the part under the start of the drag (in front of it, flush). If there's no part, on the UCS origin plane. *(Recommended.)*
(b) Always on the UCS origin plane. You move it in depth afterwards, e.g. from a side view.
(c) Flush in front of the whole model.

> **Answer:**
>
> option a

**Q-SEL-5.** Stock lists and defaults:
1. **Metric thicknesses** for the drop-down? Suggestion: 6, 9, 12, 15, 18, 19, 25, 32, 38, 50 mm.
2. **Cylinder diameters**? Suggestion: dowel sizes 1/4, 5/16, 3/8, 1/2, 5/8, 3/4, 1″ plus turning stock 1-1/2, 1-3/4, 2, 2-1/2, 3″ (metric: 6, 8, 10, 12, 16, 20, 25, 38, 45, 50, 75 mm).
3. **Sheet-good thicknesses**: should panels have their own list (actual plywood thicknesses such as 1/4″ ≈ 0.22″, 1/2″ ≈ 15/32″, 3/4″ ≈ 23/32″, Baltic birch 6/12/18 mm)?
4. Grain along the **longer** dragged dimension by default: OK?

> **Answer:**
>
> as recommended is fine

**Q-SEL-6.** Can parts be created in the **isometric or an orbited view**, and if so, on which plane? (a) Only in standard views (simplest; fits the 2-D principle). (b) Also on the face of an existing part under the cursor, in any view. *Recommendation: (b), falling back to the standard view plane closest to the screen.*

> **Answer:**
>
> option b

---

## 10. Parts (PART)

- **PART-01** [M][C] **Rectangular prism (board)**: the primary and default type.
- **PART-02** [M][C] **Cylinder** (dowels, round stock, pegs).
- **PART-03** [M][A] **Sheet-good panel**: sheet material (plywood, MDF…), optional edge banding per edge, no wood-movement concerns.
- **PART-04** [S][A] **Turned part**: a 2-D profile revolved around an axis, with square sections left for joinery.
- **PART-05** [S][A] **Curved / extruded profile**: a 2-D outline extruded to a thickness (arched aprons, shaped sides, bracket feet). Curves are drawn as **3-point arcs** or **fair curves** (a spline that behaves like a flexible drafting batten through chosen points).
- **PART-06** [S][A] **Bent laminations**: curved parts of constant thickness along a path.
- **PART-07** [C][A] Molding sweeps and other shapes: later.
- **PART-08** [M][A] **Non-wood parts** (e.g. a ceramic tile, glass) with a material but no species or grain, for the trivet and glass doors.
- **PART-09** [M][D] Part properties: **name**, type, **L/W/T** (or Ø/length), position, rotation, material/species, **grain direction**, finish/color, opacity, notes, **rough-stock info**, include-in-cut-list, locked, visible, assembly.
- **PART-10** [M][D] **Auto-naming** with editable names, plus a suggested-names list (Leg, Apron, Rail, Stile, Panel, Top, Side, Shelf, Back, Drawer front…).
- **PART-11** [M][C][A] Parts rotate **only about rectilinear axes**: the part's own L/W/T axes or the world X/Y/Z axes. Any angle is allowed (e.g. 60° for the hexagonal trivet), with snaps at 15°/30°/45°/60°/90°. Compound angles and arbitrary axes are out (OS-06).
- **PART-12** [M][D] A board's local axes are **L (grain) × W × T**, used for handles and properties.
- **PART-13** [M][A] A board's stored **length is its overall cut length**, including tenons and tongues. **Shoulder-to-shoulder length** is shown as a derived value, and adding a tenon keeps the shoulder-to-shoulder length fixed and grows the overall length (see JOIN-04).
- **PART-14** [M][A] Each part can carry **rough-stock info**: nominal thickness (4/4, 5/4, 6/4, 8/4…), and an allowance override (defaults in OUT-12).
- **PART-15** [S][D] **Holes and cutouts** that aren't joinery: shelf-pin holes, cord holes, rectangular or circular cutouts, notches.

### Decisions: parts

| Question | Decision |
|---|---|
| Q-PART-1 Part types | Sheet panels, then turned profiles, then bent laminations; others later |
| Q-PART-2 Curves | Wanted; 3-point arcs or fair curves first |
| Q-PART-3 Rotation | Only rectilinear axes, part or world; no compound angles |
| Q-PART-4 Length meaning | As recommended: stored overall length; shoulder-to-shoulder derived |
| Q-PART-5 Rough stock info | Yes |

---

## 11. Parametrics and relationships (PARAM)

- **PARAM-01** [M][C] Every dimension, position, joint and shaping property is an editable parameter. Edits update the model and dependent geometry immediately.
- **PARAM-02** [M][C] Joints and shaping ops are stored as **features with parameters** that update when parts resize.
- **PARAM-03** [M][A] **Adjacent joined parts move with a stretched part.** If a face that other parts are joined to moves, those parts move with it, keeping their joints intact (e.g. widening a case side moves the shelves seated in its dadoes). See Q-PARAM-4.
- **PARAM-04** [M][A] **Driving dimensions**: editing a dimension's value on a drawing or in a view changes the model (see DIM-09).
- **PARAM-05** [S][A] **Named model parameters and expressions** (e.g. `case_width - 2*stock`): soon after MVP.
- **PARAM-06** [C][A] General attachment/constraint relationships beyond PARAM-03: later, and limited to "flush/attached".
- **PARAM-07** [W][A] Design wizards and parametric templates (e.g. a carcase generator). The **frame-and-panel generator** (JOIN-T22) is the exception: it's wanted.
- **PARAM-08** [C][D] Configurations (size variants of one model).

### Decisions: parametrics

| Question | Decision |
|---|---|
| Q-PARAM-1 Depth for v1 | As recommended: direct editing for MVP, named parameters/expressions soon after, relationships later or limited |
| Q-PARAM-2 Adjacent parts on stretch | Adjacent (joined) parts move |
| Q-PARAM-3 Design wizards | No |

### New open questions: parametrics

**Q-PARAM-4.** Rules for PARAM-03, to confirm or correct:
1. Only parts **joined** to the moving face move. Parts merely touching it don't (or do they?).
2. Movement **chains**: if a moved shelf is itself joined to another part on its far side, should that part move too, or should the chain stop and the far joint stretch?
3. Parts on the **fixed** side are never affected.
4. If a moved part would collide with something, the stretch is blocked at that point (COLL-02).

> **Answer:**
>
> confirmed

---

## 12. Duplication, arrays and linked copies (DUP)

- **DUP-01** [M][C] Duplicate **by translation** a given X/Y/Z distance.
- **DUP-02** [M][A] **Mirror** across a plane, which replaces the concept's "replication around an axis of symmetry" for cases such as four legs on a rectangular table (mirror twice across the two center planes).
- **DUP-03** [M][A] **Mirrored copies stay linked**: editing one updates its mirror image (asymmetric tapers, left/right dovetailed sides).
- **DUP-04** [M][C] Duplication with or without rotation.
- **DUP-05** [M][D] **Linear array**: N copies at a spacing, or N copies spread evenly between two points. It's a **one-time** operation, so changing the count later means deleting and re-arraying [A].
- **DUP-06** [M][A] **Polar array**: N copies around an axis, a **one-time** operation. Now Must, because the hexagonal trivet needs six rotated copies.
- **DUP-07** [M][C][A] Linked duplicates share their definition:
  1. **Stretching** any one stretches all, in each copy's **local** directions.
  2. **Moving** one moves the others to keep the pattern.
  3. **Deleting** one asks "**this one** (unlink and delete) / **all**" (supersedes concept, which said delete all).
  4. **Species/color** changes apply to all.
- **DUP-08** [M][C][A] When joined parts are duplicated and the duplicates are also adjacent, their **joinery is duplicated after the user confirms it**: a dialog lists the joints that will be copied.
- **DUP-09** [S][D] **Make unique / unlink** a single copy.
- **DUP-10** [S][D] Selecting a linked part outlines its siblings and shows "1 of 4".
- **DUP-11** [S][D] Linked **assemblies** (e.g. duplicate a whole door, linked).
- **DUP-12** [M][D] The cut list groups linked duplicates into one line with a quantity.

### Decisions: duplication

| Question | Decision |
|---|---|
| Q-DUP-1 Four legs | Mirroring |
| Q-DUP-2 Linked mirrors | Yes |
| Q-DUP-3 Linked behavior | Stretch, move and color stay linked; delete asks "one / all" |
| Q-DUP-4 Live arrays | No, one-time is fine |
| Q-DUP-5 Duplicating joinery | User confirms |

---

## 13. Joinery (JOIN)

### 13.1 Joint types

All of these are in v1 scope [A]. Pocket screws moved to Hardware [A].

| ID | Joint | Notes |
|---|---|---|
| JOIN-T01 | Butt joint | Glue/fastener notes |
| JOIN-T02 | Dowel joint | Count, diameter, length, spacing, edge offset |
| JOIN-T03 | Mortise and tenon (blind) | With or without **haunch** (square or sloped), shoulders on 1–4 sides |
| JOIN-T04 | Through mortise and tenon | Optional wedges, proud amount, chamfered end |
| JOIN-T05 | Loose tenon (floating / Domino-style) | Separate tenon part. Domino size presets |
| JOIN-T06 | Through dovetail | Count, angle, half-pin widths, baseline |
| JOIN-T07a | **Half-blind dovetail** | Drawer-front style. Lap thickness |
| JOIN-T07b | **Secret mitered (fully blind) dovetail** | Mitered outer corner hides the dovetails |
| JOIN-T08 | Splined miter | Full-length spline or corner keys |
| JOIN-T09 | Dado | Through or stopped. Housed |
| JOIN-T10 | Groove | Along the grain (panels, drawer bottoms) |
| JOIN-T11 | Rabbet | Width and depth |
| JOIN-T12 | Miter (plain) | Any angle (e.g. 60° for the hexagonal trivet) |
| JOIN-T13 | Half-lap / cross-lap / end-lap | |
| JOIN-T14 | Bridle joint | |
| JOIN-T15 | Box / finger joint | Finger width, count |
| JOIN-T16 | Tongue and groove | |
| JOIN-T17 | Sliding dovetail | Straight or tapered |
| JOIN-T18 | Biscuit | #0, #10, #20 |
| JOIN-T20 | Rabbet-and-dado (locking rabbet) | Drawer joints |
| JOIN-T21 | Drawbored mortise and tenon | Peg position and offset |
| JOIN-T22 | **Frame-and-panel generator** | Stiles, rails, grooves (or cope-and-stick), floating panel with expansion gap; flat or **raised** panel. Heavily used, so high priority within joinery |
| JOIN-T23 | Tusk tenon, wedged through tenon, keyed joints | |
| JOIN-T24 | Mitered half-lap, mitered dovetails | |

### 13.2 Joint behavior

- **JOIN-01** [M][A] Creating a joint: **pick the joint tool first**, then click the two parts (or their mating faces). Only geometrically valid placements are accepted. There's **no automatic joint suggestion**.
- **JOIN-02** [M][C] Joints get **sensible defaults** from the rules of thumb in §13.3 (confirmed as-is [A]).
- **JOIN-03** [M][C] Joints have **editable properties**.
- **JOIN-04** [M][A] A joint **modifies both parts**. For tenons (and tongues), the tenoned part's **shoulder-to-shoulder length stays the same**, and its overall length grows by the tenon length (PART-13).
- **JOIN-05** [M][D] Joint geometry is **excluded from intersection errors** (COLL-04).
- **JOIN-06** [M][D] A joint that becomes invalid is flagged in the problems drawer, never silently deleted.
- **JOIN-07** [S][D] **Fit clearance** per joint or model-wide (default zero).
- **JOIN-08** [M][A] **Real tool sizes**: joint dimensions snap to standard tool sizes from a **built-in, generic, all-inclusive tool inventory** (chisel widths, router bit diameters and profiles, dado stack widths, Domino and biscuit sizes, dowel sizes). Typed values that don't match a tool size are allowed but marked. There's no per-user inventory.
- **JOIN-09** [M][A] Joint display: joints are visible in the solid model (through opacity, X-ray, exploded views), **and** there's a toggle for a **joint highlight color**.
- **JOIN-10** [M][A] **Colliding tenons are mitered automatically**: when two tenons entering one part from adjacent faces would collide (e.g. two aprons in one leg), their ends are mitered (with a small gap) automatically.
- **JOIN-11** [S][D] Joint **presets**: save a configured joint as a named preset.
- **JOIN-12** [M][D] Deleting a joint restores both parts.
- **JOIN-13** [M][D] Joints affect the **cut list**: tenons add length, loose tenons, splines, dowels and biscuits are listed as items.
- **JOIN-14** [M][A] Hardware-based joints (pocket screws, knock-down fasteners, bed bolts, cam locks) belong to **Hardware** (HW), not joinery.

### 13.3 Defaults (rules of thumb), confirmed

| Joint | Default |
|---|---|
| Tenon thickness | **1/3 of tenoned part thickness**, rounded to the nearest tool size |
| Tenon length (blind) | ~2/3–3/4 of the mortised part's depth, or 5× tenon thickness, whichever is smaller (then mitered if tenons collide) |
| Tenon shoulders | Top shoulder 1/4–1/2″. A haunch fills the groove when there is one |
| Mortise set-back | 0 by default, or matched to a reveal (e.g. 1/8″) |
| Dovetail angle | 1:8 (hardwood) or 1:6 (softwood), from the species |
| Dovetail layout | Half pins at each end. Even spacing. Tails ~2–3× the pin width |
| Dado / groove depth | 1/3 of the receiving part's thickness |
| Rabbet | Width = mating part thickness, depth = 1/2 of the part's thickness |
| Dowel | Ø ≈ 1/3–1/2 of thickness, length 2″, spacing ~3–4″, ≥ 2 per joint |
| Spline | 1/8″ or 1/4″ thick, depth ~1/2 of the miter face |

### Decisions: joinery

| Question | Decision |
|---|---|
| Q-JOIN-1 Blind dovetail | Both: half-blind and secret mitered, with those names |
| Q-JOIN-2 Extra joints | All of T12–T24 in v1. The frame-and-panel generator is valuable (lots of frame-and-panel work) |
| Q-JOIN-3 Creation UX | Joint tool first; no auto-suggest |
| Q-JOIN-4 Tenon and part length | Shoulder-to-shoulder stays the same |
| Q-JOIN-5 Tool sizes | Yes, a generic, all-inclusive inventory |
| Q-JOIN-6 Joint display | Both: in the solid model and with a highlight |
| Q-JOIN-7 Colliding tenons | Automatic miter |
| Q-JOIN-8 Hardware joints | Hardware feature |
| Q-JOIN-9 Defaults | Table is good |

---

## 14. Edge and face shaping (SHAPE)

- **SHAPE-01** [M][C] **Roundover**: radius from router-bit sizes, optional step.
- **SHAPE-02** [M][C] **Chamfer**: equal or unequal legs, or size + angle.
- **SHAPE-03** [M][C] **Taper** on 1, 2 (adjacent) or 4 faces, starting a set distance from one end (e.g. below the apron).
- **SHAPE-04** [M][A] **Cove**, **ogee** and **bead** profiles (router-bit sizes).
- **SHAPE-05** [M][A] **Bevel** across the full thickness.
- **SHAPE-06** [M][A] **Raised panel** profile (bevel + shoulder, or cove-raised), used by the frame-and-panel generator.
- **SHAPE-07** [M][A] **Arcs cut from an edge** (arched aprons and rails, cut-out feet), drawn with 3-point arcs or fair curves (shares tooling with PART-05).
- **SHAPE-08** [M][A] Shaping **stops short of joints automatically** where an edge runs into a joint. The stop distance is editable.
- **SHAPE-09** [S][D] **Stopped** shaping with start/end offsets set by the user.
- **SHAPE-10** [M][A] Curved profiles are modeled as **faceted approximations**, fine enough to look smooth. Dimensions and cut lists come from the parameters, not the mesh.
- **SHAPE-11** [S][D] **Ease edges** model-wide or per part.
- **SHAPE-12** [C][D] Corner radius on board corners (rounded tabletop corners).
- **SHAPE-13** [C][D] Custom profile swept along an edge.
- **SHAPE-14** [M][D] Shaping applies correctly to linked and mirrored duplicates.

### Decisions: shaping

| Question | Decision |
|---|---|
| Q-SHAPE-1 Priority ops | Cove, ogee, bead, bevel, raised panel, arcs |
| Q-SHAPE-2 Shaping at joints | Stop short automatically |
| Q-SHAPE-3 Exact vs faceted | Faceted is OK |

---

## 15. Intersection and collision rules (COLL)

- **COLL-01** [M][C] Parts that **intersect** are an **error**, shown in the view (red overlap region) and in the problems drawer.
- **COLL-02** [M][C][A] Prevention while **stretching, moving and rotating** by mouse/pen, slider or arrows: the change stops at contact, and a blocked move **snaps flush to the face** it hit.
- **COLL-03** [M][A] A value **typed** in a text box is **accepted even if it causes an intersection**, and the intersection is flagged as an error.
- **COLL-04** [M][D] Touching parts (coincident faces within tolerance) aren't an error. Joint geometry (tenon in mortise, etc.) isn't an intersection.
- **COLL-05** [M][A] A part already in collision can be **dragged freely** to resolve it, and prevention resumes once it's clear.
- **COLL-06** [M][A] **Linked duplicates are checked as a group**: a stretch or move is blocked if *any* copy would collide.
- **COLL-07** [M][A] **Sketch mode**: a toggle that suspends prevention while working. Overlaps are only flagged. The toolbar shows clearly when sketch mode is on.
- **COLL-08** [S][D] An "allow overlap" override per part pair (inlays, placeholders).
- **COLL-09** [M][D] Collision checks are fast enough to run during drags (NFR-03).
- **COLL-10** [S][D] A **Check model** command.

### Decisions: collisions

| Question | Decision |
|---|---|
| Q-COLL-1 Typed values | Accept and flag (option b) |
| Q-COLL-2 Moves and rotations | Prevention applies too, plus snap-to-face |
| Q-COLL-3 Already-collided parts | Can be dragged freely |
| Q-COLL-4 Linked group check | Yes |
| Q-COLL-5 Sketch mode | Yes |

---

## 16. Dimensions and annotation (DIM)

- **DIM-01** [M][C] **Key dimensions are placed automatically**: overall model W × D × H, each part's L × W × T, gaps and offsets between parts (e.g. leg set-back, shelf spacing), and joint dimensions in detail views [A].
- **DIM-02** [M][A] Dimensions appear **only in orthographic views and on printed drawings**, not in perspective views. See Q-DIM-6.
- **DIM-03** [M][C] Dragging a dimension sets its placement, which is **remembered relative to its part**.
- **DIM-04** [M][C][A] Text is sized for readability (constant on-screen size), with a **single global size setting**.
- **DIM-05** [M][C] Decimal or fractional per model setting, with joinery dimensions at their own precision (MODEL-06).
- **DIM-06** [M][C] Show/hide **all dimensions** at once.
- **DIM-07** [M][C] An automatic dimension can be **deleted** and stays deleted.
- **DIM-08** [M][A] **Restore auto dimensions** per part (or per view), bringing back deleted ones.
- **DIM-09** [M][A] **Driving dimensions**: double-click a dimension, type a value, and the model changes (respecting PARAM-03 and COLL-03).
- **DIM-10** [M][D] Live updates. Standard drafting look (extension lines, arrows, readable orientation).
- **DIM-11** [S][D] **Manual dimensions**: point-to-point, face-to-face, angle, radius/diameter.
- **DIM-12** [S][D] Text notes and leader labels.
- **DIM-13** [S][D] Automatic clutter avoidance.
- **DIM-14** [M][D] **Measure** tool for temporary distances.

### Decisions: dimensions

| Question | Decision |
|---|---|
| Q-DIM-1 Key dimensions | All four suggested kinds |
| Q-DIM-2 Where shown | Only orthographic views and printed drawings |
| Q-DIM-3 Driving dimensions | Yes |
| Q-DIM-4 Text size | Single global setting |
| Q-DIM-5 Restore deleted | Yes |

### New open questions: dimensions

**Q-DIM-6.** Does "orthographic views" mean **only the six standard views** (Front, Top…), or **any view drawn in orthographic projection**, including isometric and freely orbited ones? Iso dimensions are common on shop drawings but harder to keep readable. *Recommendation: show dimensions in the six standard views, and in iso views only on drawing sheets where you place them yourself.*

> **Answer:**
>
> as recommended

---

## 17. Linear measurement entry control (MEAS)

- **MEAS-01** [M][C][A] Three controls: **text box** and **up/down arrows** side by side, with the **slider directly below** them (to fit the properties pane) [A].
- **MEAS-02** [M][C][A] Slider stops every **1/8″** (inch models) or **5 mm** (metric; supersedes the concept's 5 cm).
- **MEAS-03** [M][C] Up/down arrows step by **1/16″** or **1 mm**.
- **MEAS-04** [M][A] Step sizes (slider stop, arrow step) are **model settings** stored in the file. The defaults for new models come from user preferences.
- **MEAS-05** [M][A] Slider **range**: a fixed range by field type to start (e.g. thickness 0–4″, length 0–96″). Once a part is **longer than 60″**, the maximum becomes **1.5× its current value**. The range always **ends at the nearest collision**. See Q-MEAS-5.
- **MEAS-06** [M][D] Text accepts MODEL-07/08 formats. Invalid input is highlighted and not applied. Escape reverts. Enter or blur commits.
- **MEAS-07** [M][D] Shift-click on arrows steps ×10. Holding repeats with acceleration.
- **MEAS-08** [M][D] Live preview while dragging the slider, committed as **one undo step**.
- **MEAS-09** [S][D] Mouse wheel over the text box steps the value.
- **MEAS-10** [M][A] Thickness fields offer the **standard stock list** (SEL-02) as quick picks.

### Decisions: measurement control

| Question | Decision |
|---|---|
| Q-MEAS-1 Metric slider stops | 5 mm |
| Q-MEAS-2 Slider range | Fixed range to start; parts over 60″ get a max of +50%; capped at any collision |
| Q-MEAS-3 Step sizes | Configurable per model |
| Q-MEAS-4 Layout | Slider below |

### New open questions: measurement control

**Q-MEAS-5.** Please confirm the slider ranges. My reading of your answer: thickness 0–4″, length and width 0–96″ … but then the "longer than 60″" rule would *shrink* the range for a 61″ part (1.5 × 61 = 91.5 < 96). Did you mean:
(a) Length/width start at **0–60″**, and above 60″ the max is 1.5× the current value? Or
(b) Start at 0–96″, and the max is the larger of 96″ and 1.5× the current value?
And what are the metric equivalents (e.g. 0–100 mm thickness, 0–1500 mm length)?

> **Answer:**
>
> option b, as recommended for metric

---

## 18. Properties pane (PROP)

- **PROP-01** [M][C] **Part**: name, type, L/W/T (with shoulder-to-shoulder where it applies), position, rotation, material, grain, opacity, linked-copy info, rough stock, notes, cut-list flags. The part's **joints and shaping ops are listed in accordion sections inside its properties**, editable in place [A].
- **PROP-02** [M][A] Position is shown as **absolute coordinates** relative to the UCS origin.
- **PROP-03** [M][C] **Joint**: type, the two parts, parameters, tool-size indicator, fit clearance, reset to defaults.
- **PROP-04** [M][C] **Model** (nothing selected): units (read-only), decimal/fractional, precisions, step sizes, default species, opacity, dimension text size, sketch mode, UCS, metadata.
- **PROP-05** [M][D] **Shaping op**: type, edges, parameters.
- **PROP-06** [M][D] **Assembly**: name, members, visibility, explode settings.
- **PROP-07** [S][D] **Multiple selection**: edit shared properties together.
- **PROP-08** [S][D] **Dimension/annotation**, **face/edge** sub-selection actions.
- **PROP-09** [M][D] Every committed field change is one undo step.

### Decisions: properties

| Question | Decision |
|---|---|
| Q-PROP-1 Position | Absolute |
| Q-PROP-2 Joints and shaping in part props | Yes, inside the part's properties, e.g. an accordion |

---

## 19. Materials, species, paint and appearance (MAT)

- **MAT-01** [M][C] North American **species**: Cherry, Walnut, Maple, Poplar, Pine.
- **MAT-02** [S][D] Additional species: Red oak, White oak (plain and quartersawn), Ash, Hickory, Hard/soft maple, Birch, Beech, Alder, Basswood, Cedars, Douglas fir, Southern yellow pine, plus Mahogany and Sapele.
- **MAT-03** [M][A] **Sheet goods** (equal priority): Baltic birch, hardwood-veneer plywood, MDF, melamine, hardboard, with visible plies on edges.
- **MAT-04** [M][A] **Non-wood materials** for parts: ceramic tile, glass, metal (PART-08).
- **MAT-05** [M][A] Appearance **toggle**: **flat representative colors** or **grain textures** (oriented along the grain, distinct end grain).
- **MAT-06** [M][A] Species and materials are a **built-in list** maintained in the code, not user-extensible.
- **MAT-07** [M][C] Parts can be **painted**, with coloring **per part** (not per face) [A].
- **MAT-08** [M][A] Paint colors from **user-defined palettes**: the user creates named palettes (e.g. "Sherwin-Williams", "General Finishes milk paint") and enters colors (brand number, name, hex). There's also a free color picker and a recent-colors list. See Q-MAT-6.
- **MAT-09** [S][D] **Stain** and clear-finish tints over a species.
- **MAT-10** [M][C][A] Opacity: model-wide and per part (VIEW-05).
- **MAT-11** [M][A] **Estimated finished weight** of the piece (and per part), from species density and part volume.
- **MAT-12** [S][D] Species data also drives dovetail angle defaults (JOIN) and movement estimates (GRAIN).

### Decisions: materials

| Question | Decision |
|---|---|
| Q-MAT-1 Textures vs flat | Toggle |
| Q-MAT-2 Sherwin-Williams | Option (d): several brands via user palettes |
| Q-MAT-3 Custom species | No; the built-in list is updated in code |
| Q-MAT-4 Per-face color | Per part only |
| Q-MAT-5 Finished weight | Yes |

### New open questions: materials

**Q-MAT-6.** Palettes:
1. Store them as a **user preference** (shared by all models on this browser) with JSON import/export, or inside each **model file**? *Recommendation: user preference, with the colors actually used also copied into the model file so it renders the same anywhere.*
2. Since this is personal use only, the trademark concern is small. Should I **pre-load** palettes with brand colors (number, name, approximate hex) from public color listings, or will you enter colors yourself as needed?

> **Answer:**
>
> As recommended. Preload Sherwin-Williams colors to the extent possible leaving it easy to omit them later

---

## 20. Grain and wood movement (GRAIN)

- **GRAIN-01** [M][D] Every wood part has a **grain direction** (default: along L), editable, shown by texture or arrow.
- **GRAIN-02** [S][A] **Cross-grain warnings** (e.g. a wide panel glued across a frame, a panel captured without expansion gap). **Warnings only**, never blocking, listed in the problems drawer.
- **GRAIN-03** [S][A] **Seasonal movement estimate** for wide solid parts (species coefficients, chosen humidity range), used for panel gaps in the frame-and-panel generator and for tabletop fastener spacing.
- **GRAIN-04** [C][D] Short-grain warnings.
- **GRAIN-05** [S][A] **Glued-up panel**, on request: mark a wide part as N boards so the cut list shows the individual boards. Never automatic.

### Decisions: grain

| Question | Decision |
|---|---|
| Q-GRAIN-1 Movement checks | Valuable; warnings only |
| Q-GRAIN-2 Glue-ups | On request |

---

## 21. Hardware (HW)

- **HW-01** [M][A] **Generic** hardware as simple solids with properties, in this order: **hinges** (butt, Euro/concealed, knife), **pulls and knobs**, **drawer slides** (side-mount, undermount) with required clearances, **screws**, **tabletop fasteners** (figure-8s, Z-clips, buttons), **shelf pins**, **casters**, **glass** panels.
- **HW-02** [M][A] **Hardware-based joints**: pocket screws, knock-down fasteners, bed bolts, cam locks (moved from joinery).
- **HW-03** [M][D] Hardware appears in a **hardware list** separate from the lumber cut list.
- **HW-04** [S][D] Drawer slides check the required side clearance against the opening.
- **HW-05** [S][D] Tabletop buttons tie into a groove or slot joint.
- **HW-06** [W][A] Specific manufacturer catalogs (e.g. Blum).

### Decisions: hardware

| Question | Decision |
|---|---|
| Q-HW-1 In v1? | Yes, all listed items, in the given order |
| Q-HW-2 Catalogs | Generic only |

---

## 22. Organization (ORG)

- **ORG-01** [M][A] **Assemblies** (named, nestable groups) are the organizing concept. They are shown in the parts tree and can be selected, moved, hidden, duplicated and exploded as a unit.
- **ORG-02** [W][A] Layers/tags: not needed.
- **ORG-03** [M][A] Assemblies can be **saved to a personal library** and inserted into other models (LIB-02).
- **ORG-04** [S][D] **Part labels** (A, B, C… or 1, 2, 3) consistent across views, drawings and lists.
- **ORG-05** [C][D] Reference geometry and context objects (wall, floor, a human-size figure) excluded from lists.

### Decisions: organization

| Question | Decision |
|---|---|
| Q-ORG-1 Assemblies or layers | Assemblies |
| Q-ORG-2 Assembly library | Yes |

---

## 23. Shop outputs (OUT)

Your priority order for the shop: **1. overall drawings, 2. cutting diagrams, 3. per-part drawings, 4. rough lumber list**.

### 23.1 Drawings

- **OUT-01** [M][A] **Persistent drawing sheets** stored in the model file: each sheet has a paper size, title block and placed views (standard views, iso, exploded, saved views) with their dimensions. New models get a **sensible default sheet set** (e.g. overall three-view + iso, then one detail sheet per part or assembly) until the user changes it.
- **OUT-02** [M][A] **Overall drawings** (priority 1): orthographic front/top/side + iso, auto dimensions, title block (project, scale, date, units), parts table.
- **OUT-03** [M][A] **Per-part detail drawings** (priority 3): each part with its joinery dimensioned (mortise positions and sizes, tenon sizes, dovetail layout).
- **OUT-04** [M][D] Print / PDF at Letter, Legal, Tabloid, A4, A3, with **true-scale** options (1:1 templates over several pages).
- **OUT-05** [S][A] **Exploded view** drawings.
- **OUT-06** [C][D] Build order and glue-up notes.

### 23.2 Cutting diagrams and lists

- **OUT-10** [M][A] **Cutting diagrams / stock optimization** (priority 2): lay parts out on **boards** (1-D and 2-D, by species and thickness, respecting grain direction) and **sheets** (2-D, with kerf allowance), from stock sizes the user enters.
- **OUT-11** [M][D] **Cut list**: label, name, quantity, finished L × W × T, material, notes, joinery items. Export to CSV and print.
- **OUT-12** [M][A] **Rough lumber list** (priority 4): finished size + allowances, **default +4″ length, +1/2″ width**, thickness rounded up to the next nominal (4/4, 5/4, 6/4, 8/4…). Allowances are model settings, and per-part overrides are possible (PART-14).
- **OUT-13** [S][D] **Board feet** per part, species and total (with waste factor). **Sheet count** per sheet material.
- **OUT-14** [C][D] Cost estimate from user prices.

### 23.3 Exports

- **OUT-20** [M][A] **DXF and SVG** export of flat part outlines and drawing sheets (templates; not CNC toolpaths).
- **OUT-21** [S][D] PNG image of the current view.
- **OUT-22** [W][A] STL, 3MF, glTF, OBJ (maybe later).

### Decisions: outputs

| Question | Decision |
|---|---|
| Q-OUT-1 Shop priorities | Overall drawings, cutting diagram, per-part drawings, rough lumber list |
| Q-OUT-2 Milling allowances | +4″ length, +1/2″ width |
| Q-OUT-3 Stock optimization | Worth building |
| Q-OUT-4 Exports | DXF and SVG to start |
| Q-OUT-5 Drawings | Persistent drawing sheets, with reasonable defaults |

---

## 24. Undo and preferences (HIST)

- **HIST-01** [M][D] **Undo/Redo** of every model change, with ≥ 200 steps.
- **HIST-02** [M][D] Each drag is one undo step.
- **HIST-03** [M][A] View changes (orbit/pan/zoom) and selection are **not** part of undo.
- **HIST-04** [S][D] An undo history list with action names.
- **HIST-05** [M][D] **User preferences** (per browser) are kept separate from **model settings** (in the file). Preferences include: theme, default units for new models, default step sizes, pen jitter threshold, palettes, recent files.
- **HIST-06** [C][D] Preference export/import.

### Decisions: history

| Question | Decision |
|---|---|
| Q-HIST-1 View changes in undo | Not included |

---

## 25. Templates, libraries and help (LIB)

- **LIB-01** [S][A] **New from template**: blank (inches), blank (metric), and the four examples: end table, bookcase, box, cabinet.
- **LIB-02** [M][A] Personal **library** of assemblies (ORG-03) and joint presets, reusable across models.
- **LIB-03** [M][A] Help is **tooltips** on every tool and control, plus a shortcut and pen reference.
- **LIB-04** [W][A] Guided tour and a full help site.

### Decisions: templates and help

| Question | Decision |
|---|---|
| Q-LIB-1 Templates | The four listed |
| Q-LIB-2 Help | Tooltips |

---

## 26. Non-functional requirements (NFR)

### 26.1 Performance

Baseline machine [A]: **Windows, Chrome, Intel Core Ultra 7 155H, 64 GB RAM, 4 GB graphics card**.

- **NFR-01** [M][A] Pan/zoom/orbit at **60 fps** for a model of **500 parts** with joinery (500 is the largest expected model).
- **NFR-02** [M][D] Editing one part's dimension (with its joints and moving adjacent parts) re-evaluates and redraws in **< 100 ms**.
- **NFR-03** [M][D] Collision checking during drags keeps ≥ 30 fps.
- **NFR-04** [M][D] Cold start < 3 s. Warm (cached PWA) start < 1 s. Opening a 500-part file < 2 s.
- **NFR-05** [S][D] Initial download < 3 MB gzipped, not counting lazily loaded textures and WASM.

### 26.2 Compatibility

- **NFR-10** [M][A] Desktop **Chrome** (and other Chromium browsers), latest version, on **Windows** as the primary platform. Linux is used for development.
- **NFR-11** [M][D] High-DPI support (crisp lines and text at 150–200% scaling).

### 26.3 Reliability and data safety

- **NFR-20** [M][D] No data loss on crash or tab close (FILE-08).
- **NFR-21** [M][D] Atomic saves.
- **NFR-22** [M][D] A corrupt file gives a clear error, never a half-loaded model.
- **NFR-23** [M][D] Geometry failures are contained to the affected part or joint and reported.

### 26.4 Security and privacy

- **NFR-30** [M][D] Models never leave the device unless exported.
- **NFR-31** [M][D] Strict Content Security Policy. No third-party runtime scripts.
- **NFR-32** [M][A] **No telemetry or error reporting** of any kind.

### 26.5 Accessibility and localization

- **NFR-40** [C][C] Keyboard-only operation isn't a priority. Keep normal focus behavior in menus, dialogs and panes.
- **NFR-41** [S][D] Error highlighting isn't color-only.
- **NFR-42** [W][D] English only.

### 26.6 Maintainability and quality

- **NFR-50** [M][D] Unit tests (`bun test`) for the document model, unit parsing/formatting, joint defaults and geometry generation.
- **NFR-51** [S][D] Geometry golden tests (volumes, bounding boxes, cut-list rows) for the reference projects.
- **NFR-52** [S][D] Playwright end-to-end tests for core flows.
- **NFR-53** [M][D] Lint, format and type-check.
- **NFR-54** [S][D] File-format migration tests.

### Decisions: non-functional

| Question | Decision |
|---|---|
| Q-NFR-1 Largest model | 500 parts |
| Q-NFR-2 Telemetry | None |
| Q-NFR-3 Hardware | Windows/Chrome, Intel Core Ultra 7 155H, 64 GB, 4 GB graphics |

---

## 27. Development, build and deployment (DEV)

- **DEV-01** [M][C] **Bun** for install, scripts and tests. **Vite** for the dev server and build.
- **DEV-02** [M][C] **Mise** pins the latest tool versions and defines tasks (`dev`, `build`, `test`, `deploy`).
- **DEV-03** [M][C] Deploy to **Cloudflare Workers** static assets via Wrangler, at `designer.emmenwood.com`, as the single environment.
- **DEV-04** [M][A] Source on **GitHub**: `github.com/martin-nordberg/mnwood-designer`.
- **DEV-05** [C][A] **GitHub Actions** CI (type-check, lint, test, build, deploy), added **when the system is closer to release**. Until then, checks run locally via Mise tasks.
- **DEV-06** [M][A] Code license: **Apache-2.0** (the LICENSE file is in the repo). All dependencies must have Apache-2.0-compatible licenses (manifold-3d Apache-2.0 and Three.js MIT are fine).
- **DEV-07** [M][A] Start from scratch: no configuration copied from ProvisionLens.
- **DEV-08** [S][D] Architecture decision records in `docs/adr/` for major choices (geometry engine, file format, renderer).

### Decisions: development

| Question | Decision |
|---|---|
| Q-DEV-1 Repo and CI | GitHub; GitHub Actions closer to release |
| Q-DEV-2 Starting config | From scratch, latest tool versions |
| Q-DEV-3 License | Apache 2.0 |

---

## 28. Release phasing

You accepted this phasing as is. Items added or re-prioritized by your answers are slotted in as noted.

| Phase | Theme | Contents |
|---|---|---|
| **0: Spike** | De-risk | Three.js + manifold-3d prototype. Orthographic standard views. New navigation bindings with the Intuos. One mortise and tenon with booleans. JSON save/open via FSA |
| **1: MVP** | Model a simple table | Boards, cylinders and sheet panels. Stock-first creation. Select/move/stretch/rotate with snapping and snap-to-face. MEAS control. Parts tree, properties pane, problems drawer. Multi-viewport. Linked duplicates (translate, mirror). Butt/dowel/M&T/dado/groove/rabbet. Roundover/chamfer/taper. Collision rules and sketch mode. Auto and driving dimensions. Species colors, opacity. Undo, autosave. Cut list (CSV) |
| **2: Joinery & output** | Concept joinery + shop outputs | Dovetails (through, half-blind, secret mitered), loose tenon, splined miter, through M&T, colliding-tenon miters. Paint palettes. Exploded view, X-ray. Persistent drawing sheets (overall drawings), rough lumber list, board feet. DXF/SVG |
| **3: Productivity** | Speed & polish | Named parameters/expressions. Assemblies and assembly library. Polar and linear arrays. Per-part detail drawings. Templates. Joints T12–T24 and the frame-and-panel generator. Cove/ogee/bead/bevel/raised panel/arcs. Hardware |
| **4: Extras** | Nice to haves | Stock optimization (cutting diagrams), turned parts, curved parts and bent laminations, wood movement checks, weight estimate, saved views |

### Decisions: phasing

| Question | Decision |
|---|---|
| Q-PHASE-1 Phasing | Looks good as is |
| Q-PHASE-2 Deadline | None |

### New open questions: phasing

**Q-PHASE-3.** Your answers create a few tensions with the phase table. Should any of these move earlier?
1. **Cutting diagrams** are your #2 shop priority but sit in Phase 4.
2. **Polar array** is needed for the hexagonal trivet (a reference project) but sits in Phase 3.
3. The **frame-and-panel generator** (heavily used) and **raised panels** are needed for the two-door cabinet (a reference project) but sit in Phase 3.
4. You said all joints T12–T24 are wanted "in v1". Is **v1 = the end of Phase 3**?

> **Answer:**
>
> Omit reference projects until the features are in place to support them. v1 = Phase 4. Cutting diagrams in phase 4 is fine.

---

## 29. Anything else

| Question | Decision |
|---|---|
| Q-MISC-1 Frustrations with other tools | Wants a 2-D feel rather than spinning the model around for simple edits; orthographic views always at hand for editing and output (§2) |
| Q-MISC-2 Concept changes | See the additional notes (now §2, §9.1) and the navigation change (§7.1) |

**Q-MISC-3.** The concept doc now differs from this document in a few places: navigation bindings, metric slider stops (5 cm → 5 mm), delete behavior for linked copies, "replication around an axis" → mirror. Should `docs/concept.md` be updated to match, or left as the original record?

> **Answer:**
>
> Just keep the original record
