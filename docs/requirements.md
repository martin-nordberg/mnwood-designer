# Emmenwood Designer: Requirements

| | |
|---|---|
| **Status** | Draft v0.1, for review |
| **Source** | `docs/concept.md`, plus common practice in woodworking-design software (e.g. SketchUp with cut-list plugins, Fusion 360 for furniture, SketchList 3D, Cabinet Vision-style cabinet tools) |
| **Last updated** | 2026-12-23 |

## How to use this document

- Each requirement has an ID (e.g. `PART-03`), a **priority** and a **source**:
  - Priority: **M** = Must (MVP), **S** = Should, **C** = Could (nice to have), **W** = Won't (for now; recorded so it isn't forgotten)
  - Source: **[C]** = stated in the concept doc, **[D]** = drawn from domain practice and suggested here. Every [D] item is a proposal, so strike or re-prioritize as you like.
- Open questions are numbered by section (e.g. `Q-PART-2`). Each one has an **Answer:** block under it. Type your answer there. Where I have a recommendation, it's in the question.
- Priorities on [D] items are my guesses. Moving them is the cheapest way to change scope.

---

## 1. Product overview

### 1.1 Purpose

Emmenwood Designer is a browser-based, parametric, part-centric 3-D design tool for **traditional woodworking and cabinetmaking**. It helps a woodworker design furniture, see it in 3-D, work out joinery, and come away with the information needed in the shop: dimensions, cut lists and shop drawings.

### 1.2 Target user

- A hobbyist or small-shop woodworker who builds with hand tools and standard machines (table saw, jointer, planer, router, bandsaw, chisels).
- Thinks in **boards and joints**, not in sketches, constraints and features the way general-purpose mechanical CAD does.
- Uses a **Wacom pen tablet** as the main pointing device.

### 1.3 In scope

- 3-D modeling of furniture and casework as an assembly of solid wooden parts.
- Joinery, edge and face shaping, wood species and paint appearance.
- Automatic dimensioning and shop-oriented outputs.
- Local file storage. Works offline as a PWA.

### 1.4 Out of scope

- **OS-01** [W][C] CNC/CAM: toolpaths, G-code, nesting for routers.
- **OS-02** [W][D] Photorealistic rendering (ray tracing). Good real-time shading is in scope.
- **OS-03** [W][D] Structural or engineering analysis (load or deflection), beyond simple rule-of-thumb warnings (see GRAIN).
- **OS-04** [W][D] Real-time multi-user collaboration and cloud storage.
- **OS-05** [W][C] Unit conversion between metric and imperial models.

### 1.5 Glossary

| Term | Meaning |
|---|---|
| Part | A single solid piece of wood (or sheet good or hardware) that appears in the cut list |
| Model | The whole design stored in one `.mnwd` file |
| Assembly | A named group of parts (e.g. "Drawer 1", "Carcase") |
| Linked duplicate | A copy of a part that shares its definition with the original (like a SketchUp *component* or a CAD *instance*) |
| Joint | A relationship between two (or more) parts that changes their geometry (e.g. mortise in one part, tenon on the other) |
| Shaping op | An edge or face operation on one part (roundover, chamfer, taper…) |
| L / W / T | Length (along the grain), width (across the grain) and thickness of a board |
| Rough / finished | Dimensions before and after milling |

### Open questions: overview

**Q-OVR-1.** Who is the user base: just you, a small group, or the public? This drives how much we invest in onboarding, error handling, browser support and legal review (e.g. paint brand names).

> **Answer:**
>
> Just me

**Q-OVR-2.** Is there a commercial model (free, paid, freemium, donation)? Does Emmenwood Designer need accounts, licensing or payment at any stage?

> **Answer:**
>
> No plans to sell or license to others currently

**Q-OVR-3.** What are 2–3 concrete "reference projects" the MVP must be able to model end to end? (Suggestions: a Shaker end table with tapered legs and an apron with mortise-and-tenon joints, a dovetailed box, and a plywood bookcase with dadoes.) These become acceptance tests.

> **Answer:**
>
> Your examples work fine, also a simple cabinet with two raised panel doors, a bread box, a hexagonal trivet with space for an inlaid tile

**Q-OVR-4.** Is casework from **sheet goods** (plywood, MDF, edge banding, face frames) as important as solid-wood furniture, or secondary?

> **Answer:**
>
> Equal importance

**Q-OVR-5.** Are **chairs** (splayed or raked legs, compound angles, curved parts) in scope? They are much harder to support than rectilinear furniture.

> **Answer:**
>
> Leave out for now

**Q-OVR-6.** What is the relationship to "Emmenwood" and ProvisionLens? Is there shared branding, a shared code library or shared infrastructure to reuse?

> **Answer:**
>
> Nothing shared except the host domain name

---

## 2. Architecture and platform (ARCH)

- **ARCH-01** [M][C] Delivered as a Progressive Web App served from Cloudflare Workers (static assets), following the ProvisionLens pattern.
- **ARCH-02** [M][C] Production URL: `designer.emmenwood.com`.
- **ARCH-03** [M][C] Implementation language: TypeScript (strict mode).
- **ARCH-04** [M][C] UI framework: SolidJS, using fine-grained reactivity so that pan/zoom/rotate and property edits don't re-render the UI tree.
- **ARCH-05** [M][C] Bun for package management, scripts, builds and tests.
- **ARCH-06** [M][C] Tool versions (Bun, Node if needed, Wrangler, etc.) pinned with Mise (`mise.toml`), with Mise tasks for common commands where practical.
- **ARCH-07** [M][D] Installable PWA: web app manifest, service worker, works **fully offline** after first load, with an update prompt when a new version is deployed.
- **ARCH-08** [M][D] All modeling runs client-side. The Worker serves static assets only, unless later questions decide otherwise.
- **ARCH-09** [M][D] A 3-D rendering layer based on WebGL2 (and WebGPU where available), most likely Three.js. See Q-ARCH-1.
- **ARCH-10** [M][D] A geometry layer able to do robust solid booleans (for joinery cuts) and generate shaped edges. See Q-ARCH-2.
- **ARCH-11** [S][D] Heavy geometry work (booleans, collision checks) runs in a Web Worker so the UI stays responsive.
- **ARCH-12** [M][D] Clean separation between the **document model** (pure data, serializable, undoable), the **geometry evaluation** (data → solids) and the **view** (rendering and UI).

### Open questions: architecture

**Q-ARCH-1.** Rendering library: **Three.js** (largest ecosystem; recommended), Babylon.js, or a custom WebGPU renderer? Should we use a Solid binding for Three (e.g. `solid-three`) or drive Three imperatively from Solid effects (recommended for control and performance)?

> **Answer:**
>
> Three.js with custom effects

**Q-ARCH-2.** Geometry kernel. Options:
(a) **Mesh-based**: generate part meshes ourselves and use `manifold-3d` (WASM) for booleans. Fast, robust and small. Roundovers and coves are built as swept profiles. *(Recommended.)*
(b) **B-rep**: OpenCascade.js. True CAD kernel with native fillets and chamfers, STEP export, but a WASM payload of 10 MB or more, slower, and harder to work with.
(c) Lightweight `three-bvh-csg`. Simple but less robust.
Which do you prefer, or should we prototype (a) and (b)?

> **Answer:**
>
> Option a

**Q-ARCH-3.** Does anything need a server side (Worker logic, D1, R2, KV)? For example: sharing links, a template gallery, error reporting, a paint-color data proxy, or licensing. Or should it be purely static?

> **Answer:**
>
> Purely static

**Q-ARCH-4.** Bundler: SolidJS needs its JSX transform (a Babel plugin). The usual setup is **Vite + vite-plugin-solid, run with Bun**, and `bun build` alone needs a plugin. Is Vite acceptable, or must the build be Bun-native? What does ProvisionLens use?

> **Answer:**
>
> Vite is good

**Q-ARCH-5.** Should there be staging or preview environments (e.g. `designer-staging.emmenwood.com`, or per-branch preview deployments)?

> **Answer:**
>
> No, just one deployment environment

---

## 3. Files and storage (FILE)

- **FILE-01** [M][C] Models are stored on the user's local file system using the browser's **File System Access API** (`showOpenFilePicker` / `showSaveFilePicker`).
- **FILE-02** [M][C] File extension `.mnwd`.
- **FILE-03** [M][D] New / Open / Save / Save As / Close, with standard shortcuts (Ctrl+N/O/S, Ctrl+Shift+S).
- **FILE-04** [M][D] An unsaved-changes indicator (title bar or tab), and a warning before closing or navigating away with unsaved changes.
- **FILE-05** [S][D] A **Recent files** list, using `FileSystemFileHandle`s kept in IndexedDB (re-permission is requested on open).
- **FILE-06** [S][D] PWA **file handling**: register `.mnwd` in the manifest (`file_handlers`) so double-clicking a file opens it in the installed app.
- **FILE-07** [M][D] **Autosave / crash recovery** to the Origin Private File System (OPFS) every N seconds or after N edits, with recovery offered on next launch.
- **FILE-08** [M][D] The file format is **versioned**. Older files are migrated on open. Opening a file from a newer version shows a clear message.
- **FILE-09** [S][D] The file embeds a **thumbnail** (PNG) for the recent-files list and an open dialog.
- **FILE-10** [S][D] A fallback for browsers without File System Access (Firefox, Safari): download to save, `<input type=file>` to open.
- **FILE-11** [C][D] Detect when the file was changed on disk by another tab or app before saving over it.

### Open questions: files

**Q-FILE-1.** **File format** (from the concept's TBD). Options:
(a) **JSON** (optionally gzip-compressed). Readable, diffable, easy to version and migrate, trivial to load. The whole document is rewritten on each save anyway.
(b) **ZIP container** (e.g. `model.json` + `thumbnail.png` + custom textures). Like `.docx`/`.3mf`. *(Recommended if we embed thumbnails or images. Otherwise (a).)*
(c) **SQLite** (wa-sqlite/sql.js). Good for very large data or incremental writes, but FSA writes the whole file anyway, it adds a WASM dependency and it's harder to inspect.
Which do you prefer? Is there a reason SQLite was on your mind (e.g. querying, undo history, partial loading)?

> **Answer:**
>
> option a

**Q-FILE-2.** Should **undo history** be saved in the file so it survives closing and reopening, or reset on open?

> **Answer:**
>
> not saved in file

**Q-FILE-3.** Do you want **named versions/snapshots** inside a file (e.g. "before widening the case"), or is Save As enough?

> **Answer:**
>
> just save as

**Q-FILE-4.** Which browsers must be supported? File System Access works in Chromium browsers (Chrome, Edge, Brave, Opera) but **not Firefox or Safari**. Is "Chromium desktop only" acceptable for v1?

> **Answer:**
>
> Chromium only is fine

**Q-FILE-5.** Is **import** of anything needed: SketchUp (.skp), STL/OBJ, DXF, images as reference (e.g. a photo of a piece to trace or scale against)?

> **Answer:**
>
> No import initially

**Q-FILE-6.** Should several models be open at once (tabs or windows), with copy and paste of parts between them?

> **Answer:**
>
> Yes

---

## 4. Model, units and coordinate system (MODEL)

- **MODEL-01** [M][C] Right-handed, **Z-up** coordinate system.
- **MODEL-02** [M][C] The **origin can be moved** at any time (e.g. snapped to a part's corner or face).
- **MODEL-03** [M][C] Each model is **inches or metric**, chosen at creation. There is no conversion. The default is inches.
- **MODEL-04** [M][C] For inch models, a model-level setting chooses **decimal or fractional** display.
- **MODEL-05** [M][D] Fractional display has a configurable precision (1/8, 1/16, 1/32, 1/64), with a defined rounding rule and an indication when a value isn't exact at that precision (e.g. `3 5/16+`).
- **MODEL-06** [M][D] Lenient dimension parsing: `3.5`, `3 1/2`, `3-1/2`, `3 1/2"`, `1' 2"`, `7/8`. Metric: `450`, `450mm`, `45cm`.
- **MODEL-07** [S][D] Arithmetic in numeric fields: `24 - 2*3/4`.
- **MODEL-08** [M][D] Internal storage in a single canonical unit per model (inches or mm) at double precision. Comparisons use a defined tolerance (e.g. 0.001″ / 0.01 mm).
- **MODEL-09** [S][D] Model metadata: title, designer, description, notes, created and modified dates.

### Open questions: model and units

**Q-MODEL-1.** "Origin can be moved": should moving the origin **(a)** change only the reference frame used for displaying and entering coordinates (a "user coordinate system"; stored geometry unchanged; recommended), or **(b)** physically re-base all stored coordinates? Should the origin also be **rotatable** (e.g. aligned to an angled part)?

> **Answer:**
>
> user coordinate system makes sense, rotation not needed

**Q-MODEL-2.** Should there be a default origin convention for new models (e.g. front-left-bottom corner of the piece, on the floor)?

> **Answer:**
>
> yes, as suggested

**Q-MODEL-3.** For metric models, is the display unit **mm** only, or selectable (mm/cm)? (Woodworkers usually use mm.)

> **Answer:**
>
> mm only is fine

**Q-MODEL-4.** Do you want a "Convert units" feature eventually (OS-05), or is it never needed?

> **Answer:**
>
> never needed

**Q-MODEL-5.** For fractional display, what default precision? 1/16 is typical for furniture, and 1/32 or 1/64 for joinery details. Should joinery dimensions use a finer precision than overall dimensions?

> **Answer:**
>
> 1/16 primary, 1/64 joinery

---

## 5. User interface layout (UI)

- **UI-01** [M][C] Single-page layout with:
  1. Top-level **pull-down menu bar**
  2. **Tool ribbon**
  3. Main **drawing panel** (3-D viewport)
  4. Right **properties pane** (context-sensitive)
- **UI-02** [M][D] Menu bar (proposed): **File** (New, Open, Recent, Save, Save As, Export, Print, Model settings), **Edit** (Undo, Redo, Cut, Copy, Paste, Duplicate, Delete, Select All, Preferences), **View** (standard views, projection, opacity, dimensions on/off, section, show/hide panels), **Insert** (parts, joints, shaping, hardware, dimension), **Tools** (measure, cut list, check intersections), **Help**.
- **UI-03** [M][D] Ribbon groups (proposed): Select/Move/Rotate · Create part (board, cylinder, …) · Duplicate/Array/Mirror · Joinery · Shaping · Dimensions/Measure · View (opacity, section, X-ray, standard views).
- **UI-04** [S][D] A **model browser / parts tree** (assemblies → parts → joints and shaping ops), for selecting things that are hard to click in 3-D. See Q-UI-1.
- **UI-05** [S][D] A **status bar** with the current tool, a prompt ("Click a face to place the board"), cursor coordinates, the selection count and the error/warning count.
- **UI-06** [S][D] A **Problems list** (intersections, invalid joints, warnings), with click-to-select.
- **UI-07** [S][D] Resizable and collapsible right pane. Panel layout is remembered.
- **UI-08** [M][D] Large, pen-friendly hit targets (≥ 32 px for ribbon buttons) and tooltips that appear on pen **hover**.
- **UI-09** [S][D] Light and dark themes.
- **UI-10** [M][D] Minimum supported window size (proposed 1280×800).

### Open questions: UI

**Q-UI-1.** Should there be a **left-side model browser/parts tree**? Nearly every CAD tool has one, and it's very useful for selecting hidden parts, joints and assemblies. The concept lists only four components.

> **Answer:**
>
> yes, good suggestion

**Q-UI-2.** Ribbon style: Office-style tabs with grouped large icons, or a single compact toolbar? Should it be customizable?

> **Answer:**
>
> Single compact toolbar to start

**Q-UI-3.** Do you want a **multi-viewport** option (e.g. a quad view of top/front/side/perspective) or always one view with quick switching?

> **Answer:**
>
> Include multi-viewport

**Q-UI-4.** Any visual style or branding to follow (Emmenwood colors, logo, fonts)?

> **Answer:**
>
> Nothing specific, but I prefer a dark blue / gray/ white theme

**Q-UI-5.** Where should errors and warnings appear: in the right pane, in a bottom drawer, as toasts, or as badges on the parts themselves?

> **Answer:**
>
> bottom drawer

---

## 6. Pointer input: mouse and Wacom pen (INPUT)

### 6.1 Mouse (from concept)

- **INPUT-01** [M][C] **Left click/drag**: select, draw and edit parts. Normal focus behavior in non-drawing UI.
- **INPUT-02** [M][C] **Middle-drag up/down**: zoom in/out.
- **INPUT-03** [M][C] **Ctrl + middle-drag**: rotate (orbit) the view, left/right and up/down.
- **INPUT-04** [M][C] **Right click**: context-sensitive menu.
- **INPUT-05** [M][D] **Pan** binding (not in the concept). Proposed: Shift + middle-drag. See Q-INPUT-1.
- **INPUT-06** [S][D] Scroll wheel zooms **toward the cursor**.
- **INPUT-07** [M][D] Suppress the browser's default middle-click behavior (autoscroll on Windows, paste on Linux) and the default context menu inside the viewport.
- **INPUT-08** [M][C] Keyboard-only accessibility isn't a priority, but common shortcuts are provided (Undo/Redo, Delete, Escape to cancel a tool, number entry while drawing).

### 6.2 Wacom pen (suggested capabilities)

The browser exposes the pen through **Pointer Events** (`pointerType === "pen"`), with `pressure`, `tiltX/tiltY`, `twist`, hover (`pointermove` with no buttons), barrel button(s) and the eraser end.

- **INPUT-10** [M][D] All interactions work with **pen-only** input. No action requires a physical middle button. Orbit, pan and zoom must be reachable from pen side switches, modifier keys or on-screen controls.
- **INPUT-11** [M][D] **Hover feedback**: pre-highlight the face, edge or part under the pen tip before it touches. This is a major usability gain with a pen.
- **INPUT-12** [M][D] Documented **recommended Wacom driver mapping** (e.g. side switch 1 = middle click → navigate; side switch 2 = right click → context menu) and in-app tolerance for alternative mappings.
- **INPUT-13** [S][D] **Click/drag jitter tolerance**: a pen tap with a few pixels of movement must register as a click, not a tiny drag. The threshold is configurable.
- **INPUT-14** [S][D] **Press-and-hold** on the pen tip opens the context menu (in case no side switch is mapped to right click).
- **INPUT-15** [S][D] On-screen **navigation widget** (view cube plus orbit/pan/zoom handles) usable with the pen tip alone.
- **INPUT-16** [S][D] **Space-bar (or a held key) temporary navigation**: hold a key and drag with the pen tip to orbit, pan or zoom. This suits a pen in one hand and a keyboard under the other.
- **INPUT-17** [C][D] **Express Keys / Radial Menu**: ship a recommended shortcut map so tablet buttons can trigger common tools (Undo, Select, Orbit, Toggle dimensions, Toggle opacity).
- **INPUT-18** [C][D] **Touch gestures** on touch-enabled tablets (Intuos Pro, Cintiq Pro): two-finger pinch zoom, two-finger pan, and possibly three-finger orbit.
- **INPUT-19** [C][D] **Eraser end** deletes the part or annotation under it (with undo).
- **INPUT-20** [C][D] **Pressure** controls fine vs coarse dragging (light pressure = fine increments when stretching a part), or pressure-sensitive slider scrubbing.
- **INPUT-21** [C][D] **Pie / marking menus** (radial context menus) for fast tool selection by flicking the pen.
- **INPUT-22** [S][D] Settings for "Pen display (Cintiq)" vs "Pen tablet (Intuos)": on a pen display, hover may be occluded by the hand, so menus and tooltips are placed away from the pen tip.

### Open questions: input

**Q-INPUT-1.** How should **pan** work? Proposed: Shift + middle-drag, plus space + drag. Your concept has zoom and rotate but no pan.

> **Answer:**
>
> Actually lets make a larger change:
  - Middle-drag to pan
  - Ctrl + middle-drag to zoom
  - Alt + middle-drag to rotate

**Q-INPUT-2.** Zoom direction: does dragging **up** zoom in or out? Should it be configurable? Should the scroll wheel also zoom?

> **Answer:**
>
> Up to zoom out
> Down to zoom in
> Support scroll wheel too

**Q-INPUT-3.** Orbit center: around the **point under the cursor** when the drag starts, around the selection, or around the model center?

> **Answer:**
>
> Around the selection if present, otherwise the whole model

**Q-INPUT-4.** Which Wacom device(s) do you use: a pen tablet (Intuos) or a pen display (Cintiq)? Does it have touch? How are your side switches and Express Keys mapped today?

> **Answer:**
>
> Intuos

**Q-INPUT-5.** Do you want navigation bindings that match another program you're used to (SketchUp, Fusion 360, Blender, SolidWorks)? Should there be binding presets?

> **Answer:**
>
> I am accustomed to Solid Edge

**Q-INPUT-6.** Which of INPUT-17 through INPUT-21 (Express Keys, touch, eraser, pressure, pie menus) interest you for an early version?

> **Answer:**
>
> 17, 20, 21 only

---

## 7. Viewport and visualization (VIEW)

- **VIEW-01** [M][D] Perspective and **orthographic** projection toggle.
- **VIEW-02** [M][D] Standard views: Top, Bottom, Front, Back, Left, Right, Isometric, plus **Zoom to fit** and **Zoom to selection**.
- **VIEW-03** [S][D] View cube or axis gizmo showing orientation. Clicking a face switches to that standard view.
- **VIEW-04** [M][D] A **ground grid** in model units, plus axis indicators at the (movable) origin.
- **VIEW-05** [M][C] Model-wide **opacity** setting to see joints and hidden details.
- **VIEW-06** [S][D] **X-ray / hidden-line** display: hidden edges shown dashed.
- **VIEW-07** [S][D] **Section plane(s)**: cut the model along a plane to reveal joinery inside (e.g. a section through a mortise and tenon). This is often clearer than transparency.
- **VIEW-08** [S][D] **Isolate** a part or assembly (hide everything else) and **hide/show** individual parts.
- **VIEW-09** [S][D] **Exploded view**: move parts apart along their joint axes to show how they go together, with an adjustable amount.
- **VIEW-10** [C][D] **Saved views (scenes)**: named camera positions with visibility and section settings, reusable for printing.
- **VIEW-11** [M][D] Visible part edges (outline rendering) so that boards of the same species are distinguishable.
- **VIEW-12** [C][D] Simple environment lighting, soft shadows and ambient occlusion for presentation.
- **VIEW-13** [C][D] Screenshot / export image of the current view (PNG, transparent background optional).

### Open questions: viewport

**Q-VIEW-1.** Should opacity be **whole-model only** (concept), or also per part or per assembly (e.g. make only the carcase transparent so the drawers show)?

> **Answer:**
>
> also per part

**Q-VIEW-2.** Which of section planes, X-ray, exploded view and saved views matter most to you?

> **Answer:**
>
> exploded view then x-ray with saved views also

**Q-VIEW-3.** Default projection: perspective or orthographic?

> **Answer:**
>
> orthographic

---

## 8. Selection and direct manipulation (SEL)

- **SEL-01** [M][D] Click selects a part. Shift/Ctrl-click adds to or toggles the selection. Escape clears it.
- **SEL-02** [M][D] Box (marquee) selection, with window (fully inside) vs crossing (touching) modes based on drag direction.
- **SEL-03** [M][D] Sub-selection of a **face** or **edge** of a part (needed for joints, shaping and stretching).
- **SEL-04** [M][D] Selection highlight and pre-selection (hover) highlight that look different.
- **SEL-05** [M][D] **Stretch handles** on the selected part's faces: drag a face to change L/W/T, with live dimension readout.
- **SEL-06** [M][D] **Move** tool / handles (axis-constrained arrows and plane handles), and type an exact distance while dragging.
- **SEL-07** [M][D] **Snapping and inference**: snap to vertices, edge midpoints, face centers, faces, edges and other parts' faces (flush alignment), with visual hints ("On face", "Midpoint", "Parallel").
- **SEL-08** [M][D] Grid and increment snapping that follows the slider stops (1/8″ / see Q-MEAS-1). Holding a modifier key turns snapping off temporarily.
- **SEL-09** [S][D] **Align/Distribute** commands (align faces flush, center a part on another, space parts evenly).
- **SEL-10** [S][D] Clicking through stacked parts (repeated click cycles through what's under the cursor).
- **SEL-11** [M][D] Copy/paste of parts (paste in place or at the cursor).
- **SEL-12** [M][D] **Lock** a part to prevent accidental moves.

### Open questions: selection

**Q-SEL-1.** How should a new part be **created**?
(a) Click a ribbon button. A board with default size appears at the origin or cursor, and you then edit it.
(b) Draw it: click-drag a rectangle on a plane or face, then pull up the thickness (SketchUp push/pull style). *(Recommended to support both.)*
(c) Fill in a dialog (L × W × T, position).

> **Answer:**
>
> I would think tool ribbon chooses part shape (and see additional notes below) then click-drag 

**Q-SEL-2.** When stretching a face, should the **opposite face stay fixed** (recommended), or should the part grow symmetrically about its center? Should there be a modifier key for symmetric stretching?

> **Answer:**
>
> opposite face fixed

**Q-SEL-3.** Default new-board size (e.g. 24″ × 4″ × 3/4″)? Should this be a user preference?

> **Answer:**
>
> see additional notes below


** ADDITIONAL NOTES

- Make it easy to create parts in 3-D using a more 2-D like interface
  - Common board thicknesses: 3/4", 1/2", 3/8", 1/4", 1", 1 1/4", 1 1/2", 2" selected by tool ribbon choice e.g. drop-dwon, no need
    to "pull up" this thickness; similar for cylinder diameters
  - Just click-drag in the plane of the screen to get the length and width of the board
- Make it easy to rotate to front, left, right, back, top, bottom with tool click instead of click-drag


---

## 9. Parts (PART)

- **PART-01** [M][C] Parts are standard 3-D solids. **Rectangular prism (board)** is the primary and default type.
- **PART-02** [M][C] **Cylinder** (dowels, round stock, pegs).
- **PART-03** [S][D] **Turned part (lathe profile)**: a 2-D profile revolved around an axis (turned legs, knobs, finials), with square sections left for joinery ("pommels").
- **PART-04** [S][D] **Extruded profile**: a 2-D outline extruded to a thickness (curved aprons, bracket feet, shaped sides, corbels, arched rails).
- **PART-05** [S][D] **Sheet-good panel**: a board with sheet material (plywood, MDF), optional edge banding per edge, and no grain-movement concerns.
- **PART-06** [C][D] **Molding / profile stick**: a profile swept along a length (crown, base, cock beading).
- **PART-07** [C][D] Bent or curved laminations (curved parts with constant thickness).
- **PART-08** [M][D] Each part has properties: **name**, type, **L/W/T** (or diameter/length), position, orientation, **species/material**, **grain direction**, finish/color, notes, include-in-cut-list flag, locked, visible, assembly membership.
- **PART-09** [M][D] **Auto-naming** with editable names (e.g. "Board 3"), plus a suggested-names list (Leg, Apron, Rail, Stile, Top, Side, Shelf, Back, Drawer front…).
- **PART-10** [M][C] A part can be **rotated** about an axis.
- **PART-11** [M][D] Rotation snaps to angle increments (e.g. 15°/45°/90°), with exact entry in the properties pane.
- **PART-12** [M][D] A board's local axes are **L (grain) × W × T**. Stretch handles and properties use these names, not X/Y/Z.
- **PART-13** [S][D] **Holes and cutouts** that aren't joinery: through or blind holes (shelf-pin holes, cord holes), rectangular or circular cutouts, notches.

### Open questions: parts

**Q-PART-1.** Beyond prism and cylinder, which part types do you want and in what priority: turned profile, extruded 2-D profile (curves), sheet panels, molding sweep, bent laminations, cone/frustum, others?

> **Answer:**
>
> sheet panels, turned profile, bent laminations, any others later

**Q-PART-2.** If curved parts (arched aprons, shaped sides) are wanted, how should curves be drawn: arcs by 3 points, splines/Béziers, fair curves (like a drafting batten), or picked from a library?

> **Answer:**
>
> Yes, wanted - arcs by 3 points or fair curves as first options

**Q-PART-3.** Rotation: only about the part's own L/W/T axes and world X/Y/Z, or about an **arbitrary axis** (e.g. an edge)? Are **compound angles** (splayed legs) needed?

> **Answer:**
>
> Only rectilinear axes - part or world

**Q-PART-4.** Does a board's **length** mean the overall length including tenons, or shoulder-to-shoulder? (This affects the cut list, dimensions and how joints edit parts. See JOIN.) *Recommendation: the part stores its overall (cut-list) length, and joints show shoulder-to-shoulder as a derived dimension.*

> **Answer:**
>
> as recommended

**Q-PART-5.** Should parts carry **rough stock** info (e.g. "from 8/4 stock", oversize allowances) for the cut list?

> **Answer:**
>
> sure

---

## 10. Parametrics and relationships (PARAM)

The concept says the system is "heavily parametric and part-centric". These items pin down what that means.

- **PARAM-01** [M][C] Every part dimension, position, joint property and shaping property is an editable parameter, and editing it updates the model and dependent geometry immediately.
- **PARAM-02** [M][C] Joints and shaping ops are stored as **features with parameters**, not baked geometry, so they update when parts resize.
- **PARAM-03** [S][D] **Named model parameters** (e.g. `case_width = 36`, `stock = 3/4`) that part fields can reference with **expressions** (`case_width - 2*stock`).
- **PARAM-04** [S][D] **Attachment relationships**: a part placed flush against another part's face stays attached when that part moves or resizes (e.g. the apron stays flush with the leg's outside face minus a reveal).
- **PARAM-05** [C][D] **Driving dimensions**: editing a dimension's value on the drawing changes the model.
- **PARAM-06** [C][D] **Configurations**: one model with variants (e.g. 30″ and 36″ versions of the same table).

### Open questions: parametrics

**Q-PARAM-1.** How deep should parametrics go for v1?
(a) Direct editing only: change a part's numbers and its joints and shaping follow.
(b) Plus named parameters and expressions.
(c) Plus relationships between parts (attachments/constraints) so that resizing a top moves the legs, etc.
*Recommendation: (a) for MVP, (b) soon after, (c) later or limited to "flush/attached" relationships.*

> **Answer:**
>
> as recommended

**Q-PARAM-2.** When one part is stretched, should **adjacent joined parts** move with it (e.g. widening a side pushes the shelves' dado joints along)? Or do joints simply re-fit to wherever the parts are?

> **Answer:**
>
> adjacent parts move

**Q-PARAM-3.** Are "design wizards" or parametric templates wanted (e.g. "carcase: W, H, D, material → generates sides, top, bottom, back, shelves with dadoes")?

> **Answer:**
>
> no

---

## 11. Duplication, arrays and linked copies (DUP)

- **DUP-01** [M][C] Duplicate a part **by translation** by a given X/Y/Z distance.
- **DUP-02** [M][C] Duplicate **by replication around an axis of symmetry** (e.g. the four legs of a table).
- **DUP-03** [M][C] Duplication **with or without rotation** (copies keep orientation, or rotate to face outward).
- **DUP-04** [M][C] Duplicates are **linked**: stretching any one stretches all, and editing joints or shaping on one applies to all.
- **DUP-05** [M][C] Deleting one linked duplicate deletes all of them (see Q-DUP-3).
- **DUP-06** [M][C] When joined parts are duplicated so the duplicates are also adjacent, the **joinery is duplicated** too (e.g. duplicating a leg+apron corner around the table duplicates the mortise-and-tenon joints).
- **DUP-07** [M][D] **Linear array**: N copies at a given spacing, or N copies evenly spread between two points (e.g. slats, shelves, balusters).
- **DUP-08** [M][D] **Mirror** across a plane (left/right sides, a pair of legs that taper on the inside faces). This is often what "four legs" really needs. See Q-DUP-1.
- **DUP-09** [S][D] **Polar (circular) array**: N copies around an axis (round tables, pedestal feet).
- **DUP-10** [S][D] **Make unique / unlink**: detach one copy from its group so it can be edited alone.
- **DUP-11** [S][D] Visual indication of linked parts (e.g. selecting one outlines its siblings) and a count ("1 of 4").
- **DUP-12** [S][D] Linked **assemblies** (e.g. duplicate a whole drawer, linked).
- **DUP-13** [M][D] The cut list groups linked duplicates as one line with a quantity.

### Open questions: duplication

**Q-DUP-1.** For the "four legs" case on a **rectangular** table, a 90° rotation around the center doesn't work (the legs won't land at the corners unless the table is square). The usual approach is **mirroring** across two center planes. Did "replication around an axis of symmetry" mean mirror, rotation, or both?

> **Answer:**
>
> Mirroring makes more sense, thanks

**Q-DUP-2.** Mirrored copies of asymmetric parts (e.g. a leg tapered on two inside faces, a left-hand dovetailed side) are true mirror images. Should mirrored copies stay **linked** (edit one, the mirror updates), the way SketchUp handles flipped components?

> **Answer:**
>
> yes

**Q-DUP-3.** Linked behavior details. Please confirm each:
1. Stretching one stretches all: in the **part's local** direction (so rotated copies stretch correctly)?
2. **Moving** one copy: do the others move too (keeping the pattern), or does it move alone?
3. **Deleting** one: delete all (concept), or ask "this one / all"? (Deleting a single leg to make a 3-leg stool is a real case.)
4. Changing **species/color** of one: applies to all?

> **Answer:**
>
> Change #3 to ask one/all, keep linking in 1, 2, 4

**Q-DUP-4.** Should arrays stay **live** (change count or spacing later and copies are added or removed), or be a one-time copy?

> **Answer:**
>
> One-time is fine

**Q-DUP-5.** DUP-06 (joinery duplicated with adjacency): should this be automatic, or should the user confirm which joints to duplicate?

> **Answer:**
>
> User-confirmed

---

## 12. Joinery (JOIN)

### 12.1 Joint types

| ID | Joint | Priority | Source | Notes |
|---|---|---|---|---|
| JOIN-T01 | Butt joint | M | C | Optionally with screws, nails or glue noted |
| JOIN-T02 | Dowel joint | M | C | Count, diameter, length, spacing, edge offset |
| JOIN-T03 | Mortise and tenon (blind) | M | C | With or without **haunch** (square or sloped), shoulders on 1–4 sides |
| JOIN-T04 | Through mortise and tenon | M | C | Optional wedges, proud amount, chamfered end |
| JOIN-T05 | Loose tenon (floating tenon / Domino-style) | M | C | Separate tenon part, mortises in both parts. Optional Festool Domino size presets |
| JOIN-T06 | Through dovetail | M | C | Pins/tails count, angle, half-pin widths, baseline |
| JOIN-T07 | Blind dovetail | M | C | See Q-JOIN-1 (half-blind vs fully blind/secret) |
| JOIN-T08 | Splined miter | M | C | Spline thickness, depth, along the full length or as keys at corners |
| JOIN-T09 | Dado | M | C | Through or stopped. Housed |
| JOIN-T10 | Groove | M | C | Along the grain (e.g. for panels and drawer bottoms) |
| JOIN-T11 | Rabbet | M | C | Width and depth |
| JOIN-T12 | Miter (plain) | S | D | Any angle, for frames and boxes |
| JOIN-T13 | Half-lap / cross-lap / end-lap | S | D | Common, simple |
| JOIN-T14 | Bridle joint (open mortise) | S | D | |
| JOIN-T15 | Box / finger joint | S | D | Finger width, count |
| JOIN-T16 | Tongue and groove | S | D | Panel edges, backs |
| JOIN-T17 | Sliding dovetail | S | D | Straight or tapered |
| JOIN-T18 | Biscuit | S | D | #0, #10, #20 sizes |
| JOIN-T19 | Pocket screw | S | D | Common in casework and face frames |
| JOIN-T20 | Rabbet-and-dado (locking rabbet) | C | D | Drawer joints |
| JOIN-T21 | Drawbored mortise and tenon | C | D | Peg position and offset |
| JOIN-T22 | Frame and panel (rail-and-stile with floating panel) | C | D | A compound "joint/assembly" generator: stiles, rails, grooves, panel with expansion gap |
| JOIN-T23 | Tusk tenon, wedged through tenon, keyed joints | C | D | |
| JOIN-T24 | Mitered half-lap, mitered dovetails | W | D | Later |

### 12.2 Joint behavior

- **JOIN-01** [M][D] A joint is created by selecting **two parts** (or the two mating faces) and choosing a joint type. Only joint types that make sense for the geometry are offered (e.g. dovetails need end-grain-to-face contact at a corner).
- **JOIN-02** [M][C] Joints have **sensible defaults** taken from common rules of thumb (table below), applied when the joint is created.
- **JOIN-03** [M][C] Joints have **editable properties** in the right pane (e.g. dovetail spacing, tenon length).
- **JOIN-04** [M][D] A joint **modifies both parts' geometry** (removes material from one, adds or reshapes the other) and is updated automatically when either part changes.
- **JOIN-05** [M][D] Joint geometry is **excluded from intersection errors** (the tenon is meant to sit inside the mortise). See COLL.
- **JOIN-06** [M][D] A joint that becomes invalid (parts moved apart, tenon longer than the mortised part is deep, etc.) is flagged as an error, not silently deleted.
- **JOIN-07** [S][D] **Fit clearance** per joint or model-wide (e.g. glue clearance, mortise slightly deeper than the tenon is long). It can be zero.
- **JOIN-08** [S][D] Joints can be selected in 3-D (click the joint area), in the parts tree, or from either part's properties.
- **JOIN-09** [S][D] Joint **presets**: save a configured joint as a named preset ("My standard apron tenon").
- **JOIN-10** [M][D] Deleting a joint restores both parts' unjoined geometry.
- **JOIN-11** [S][D] Joints carry the parts' **cut-list impact** (e.g. tenons add to length, loose tenons appear as their own cut-list item, dowels appear in the hardware list).

### 12.3 Proposed defaults (rules of thumb)

| Joint | Default |
|---|---|
| Tenon thickness | **1/3 of tenoned part thickness** (concept), rounded to the nearest common chisel or bit size |
| Tenon length (blind) | ~2/3 to 3/4 of the mortised part's depth, or 5× tenon thickness, whichever is smaller (with a guard so mortises from two sides don't collide) |
| Tenon shoulders | Top shoulder 1/4–1/2″ (avoids mortise blowout at the end of a leg); haunch fills the groove when there is one |
| Mortise set-back | Set back from the outside face (e.g. 1/4″) so the apron sits with a reveal; default 0 or a 1/8″ reveal |
| Dovetail angle | 1:8 (hardwood) or 1:6 (softwood), chosen from the species |
| Dovetail layout | Half pins at each end. Pins evenly spaced. Tail width ~2–3× pin width at the baseline |
| Dado / groove depth | 1/3 of the receiving part's thickness (often 1/4″ in 3/4″ stock) |
| Rabbet | Width = mating part thickness, depth = 1/2 of the part's thickness |
| Dowel | Diameter ≈ 1/3–1/2 of thickness (3/8″ for 3/4″ stock), length 2″, spacing ~3–4″, ≥ 2 per joint |
| Spline | 1/8″ or 1/4″ thick, depth ~1/2 of the miter face |

### Open questions: joinery

**Q-JOIN-1.** "Blind dovetail": do you mean **half-blind** (drawer-front style, visible from one face), **fully blind / secret mitered** dovetails, or both?

> **Answer:**
>
> Let's do both with the more precise names

**Q-JOIN-2.** Which suggested joints (T12–T24) do you want in v1? Is a **frame-and-panel generator** valuable to you?

> **Answer:**
>
> All of them, and yes, I do lots of frame/panel

**Q-JOIN-3.** Joint creation UX: select two parts and then pick a joint, or pick a joint tool and then click the two parts? Should the system **auto-suggest** joints where parts meet (e.g. a highlighted contact area with a "Add joint…" prompt)?

> **Answer:**
>
> Pick a joint tool first, auto-suggest not needed

**Q-JOIN-4.** When a tenon is added, does the tenoned part **grow** (its length extends into the mortised part; the part's visible shoulder-to-shoulder length stays the same), or is the tenon carved out of its **existing** length? (Related to Q-PART-4. Most woodworkers think "shoulder-to-shoulder + tenons = cut length".)

> **Answer:**
>
> shoulder-to-shoulder length stays the same

**Q-JOIN-5.** Should joint dimensions **snap to real tool sizes** (chisel widths, router bit diameters, dado stack widths, Domino sizes)? Should there be a user-defined **tool inventory** ("my chisels: 1/4, 3/8, 1/2…") that defaults draw from?

> **Answer:**
>
> Yes, real tool sizes, inventory can be generic, all-inclusive

**Q-JOIN-6.** How do you want to see joints: always visible in the solid model (only seen through transparency or a section), with a special "joint highlight" color, or both?

> **Answer:**
>
> both

**Q-JOIN-7.** Corner case: two aprons meeting in one leg both have tenons that would collide inside the leg. Should the system **automatically miter the tenon ends** or shorten them, or flag a warning?

> **Answer:**
>
> automatic miter

**Q-JOIN-8.** Should hardware-based joints (pocket screws, knock-down fasteners, bed bolts, cam locks) be part of joinery, part of a separate hardware feature (HW), or out of scope?

> **Answer:**
>
> hardware feature

**Q-JOIN-9.** Are there joinery defaults or proportions you personally prefer that should override the table above?

> **Answer:**
>
> table is good

---

## 13. Edge and face shaping (SHAPE)

- **SHAPE-01** [M][C] **Roundover** on selected edges: radius (common router-bit sizes 1/8, 1/4, 3/8, 1/2″), optional fillet/step.
- **SHAPE-02** [M][C] **Chamfer** on selected edges: equal or unequal legs, or size + angle.
- **SHAPE-03** [M][C] **Taper**: a face tapers from full size at a start point to a reduced size at the end (e.g. tapered legs). Taper on 1, 2 (adjacent; typical inside-face taper) or 4 faces. Start measured from the top (e.g. below the apron).
- **SHAPE-04** [S][D] **Cove**, **ogee**, **bead** and **cove-and-bead** profiles (common router bits).
- **SHAPE-05** [S][D] **Bevel** (angled edge across the full thickness), e.g. raised-panel field, table-top undercut.
- **SHAPE-06** [S][D] **Raised panel** profile (bevel + shoulder) for door panels.
- **SHAPE-07** [S][D] **Stopped** shaping: start/end offsets along an edge (e.g. stopped chamfer).
- **SHAPE-08** [S][D] Shaping and joinery interact correctly: a roundover stops at a joint or is applied after joints. Order of operations is defined. See Q-SHAPE-2.
- **SHAPE-09** [S][D] **Ease edges** (small 1/32–1/16″ chamfer or roundover) applied model-wide or per part as a cosmetic option.
- **SHAPE-10** [C][D] **Custom profile**: draw a 2-D profile to sweep along an edge.
- **SHAPE-11** [C][D] **Corner radius** on the corners of a board viewed from above (rounded table-top corners) and **arcs** cut from an edge (arched aprons, cut-out feet).
- **SHAPE-12** [M][D] Shaping ops apply to linked duplicates, which need correct handling under mirroring.

### Open questions: shaping

**Q-SHAPE-1.** Beyond roundover, chamfer and taper, which shaping ops are most important to you (cove, ogee, bead, bevel, raised panel, corner radius, arcs, custom profiles)?

> **Answer:**
>
> cove, ogee, bead, bevel, raised panel, arcs

**Q-SHAPE-2.** If a roundover runs along an edge where a joint is, what should happen: stop short of the joint automatically, run through (and the user deals with it), or warn?

> **Answer:**
>
> stop short automatically

**Q-SHAPE-3.** Should shaping profiles be modeled **exactly** (true curves), or is a faceted approximation fine visually as long as dimensions and cut lists are correct?

> **Answer:**
>
> faceted is ok

---

## 14. Intersection and collision rules (COLL)

- **COLL-01** [M][C] Parts that **intersect in space** (overlapping volumes) are an **error** and are flagged visibly (e.g. red overlap region and a Problems-list entry).
- **COLL-02** [M][C] When dimensions are changed **by mouse drag, slider or up/down arrows**, the user is **prevented** from stretching a part into another part: the value stops at contact.
- **COLL-03** [M][D] Parts that **touch** (coincident faces, within tolerance) aren't an error.
- **COLL-04** [M][D] Geometry inside a **joint** (tenon in mortise, dowel in hole, tongue in groove, spline in slot) isn't an intersection. The check runs on the **post-joinery** solids.
- **COLL-05** [M][D] Typed values in the text box: see Q-COLL-1.
- **COLL-06** [S][D] An "**Allow overlap**" override per part pair, for intentional cases (inlays, hardware, placeholders), with a visual marker.
- **COLL-07** [S][D] The collision check is fast enough to run continuously during drag (bounding-volume hierarchy, broad phase + narrow phase).
- **COLL-08** [S][D] A **Check model** command that reports all problems at once.

### Open questions: collisions

**Q-COLL-1.** If a value **typed** in the text box would cause an intersection: (a) reject it and clamp to contact, (b) accept it and flag the error (concept wording suggests prevention applies only to mouse/slider/arrows), or (c) ask?

> **Answer:**
>
> option b

**Q-COLL-2.** Does prevention also apply to **moving** and **rotating** parts (not just stretching)? If a move is blocked, should the part stop at contact ("snap to face")? That is actually a handy way to place parts flush.

> **Answer:**
>
> yes, and support snap to face

**Q-COLL-3.** If a part is already in collision (e.g. loaded from a file, or after a typed value), can it still be dragged freely to resolve the problem?

> **Answer:**
>
> yes

**Q-COLL-4.** Should **linked duplicates** be checked as a group (stretching one is blocked if *any* duplicate would collide)?

> **Answer:**
>
> yes

**Q-COLL-5.** Should overlaps be allowed temporarily while working (e.g. a "sketch mode" that suspends prevention), with errors flagged only?

> **Answer:**
>
> yes

---

## 15. Dimensions and annotation (DIM)

- **DIM-01** [M][C] **Key dimensions are placed automatically** on the drawing.
- **DIM-02** [M][C] The user controls the exact placement: dimensions can be **dragged** and **remember their placement relative to their part** (they move with the part).
- **DIM-03** [M][C] Text is **sized for readability**: constant on-screen size regardless of zoom, with a min/max.
- **DIM-04** [M][C] Inch models display **decimal or fractional** per the model setting.
- **DIM-05** [M][C] Show/hide **all dimensions** at once.
- **DIM-06** [M][C] An automatic dimension can be **deleted** as not useful, and stays deleted (it isn't regenerated).
- **DIM-07** [M][D] Dimensions update live as the model changes.
- **DIM-08** [M][D] Standard drafting look: extension lines, dimension lines, arrowheads or ticks, text centered and readable (never upside down or mirrored, facing the camera or the view plane).
- **DIM-09** [S][D] **Manual dimensions**: point-to-point, between faces, angle, radius/diameter.
- **DIM-10** [S][D] Dimensions are **view-aware**: in orthographic standard views, show dimensions parallel to the view plane. In 3-D perspective, use an uncluttered subset.
- **DIM-11** [S][D] **Text annotations / notes** and leader labels (e.g. part names, "glue only", finish notes).
- **DIM-12** [S][D] Per-part or per-assembly dimension visibility, not only global.
- **DIM-13** [S][D] Automatic **clutter avoidance**: stack or offset dimensions so they don't overlap.
- **DIM-14** [M][D] A **Tape measure / Measure** tool that shows a distance without adding a permanent dimension.

### Open questions: dimensions

**Q-DIM-1.** Which dimensions count as **"key"** for auto-placement?
- Overall model W × D × H
- Each part's L × W × T
- Gaps/offsets between parts (e.g. leg set-back, shelf spacing)
- Joint dimensions (tenon size, dovetail spacing) in detail views only
- Others?

> **Answer:**
>
> the four as suggested

**Q-DIM-2.** Are dimensions shown in the **3-D view** at all times, only in orthographic views, only on printed drawings, or configurable?

> **Answer:**
>
> Only in orthographic views and printed drawings

**Q-DIM-3.** Should a dimension be **editable** to drive the model (double-click a dimension, type a new value, the part changes)? (PARAM-05)

> **Answer:**
>
> yes

**Q-DIM-4.** Default text size? Is a single global size setting OK, or do you want a setting per output (screen vs print)?

> **Answer:**
>
> single global setting is fine

**Q-DIM-5.** Should there be a way to bring back deleted auto-dimensions (e.g. "Restore auto dimensions" per part)?

> **Answer:**
>
> yes

---

## 16. Linear measurement entry control (MEAS)

Wherever a linear measurement is entered, there is a three-part control, left to right:

- **MEAS-01** [M][C] A **slider** with stops every **1/8″** (inch models) or **5 cm** (metric; see Q-MEAS-1).
- **MEAS-02** [M][C] A **text box** with the numeric dimension, accepting the formats in MODEL-06/07.
- **MEAS-03** [M][C] **Up/down arrows** that step by **1/16″** or **1 mm**.
- **MEAS-04** [M][D] Shift-click on the arrows steps ×10 (or by the slider step), and holding auto-repeats with acceleration.
- **MEAS-05** [M][D] The slider range is context-appropriate (see Q-MEAS-2), and values typed outside the range are accepted (the range expands).
- **MEAS-06** [M][D] Invalid input is highlighted and not applied. Escape reverts. Enter or blur commits.
- **MEAS-07** [M][D] Live preview in the 3-D view while dragging the slider, committed as **one undo step** when released.
- **MEAS-08** [S][D] Mouse wheel or pen scroll over the text box steps the value.
- **MEAS-09** [S][D] **Common-size quick picks** (e.g. thickness: 1/4, 1/2, 5/8, 3/4, 13/16, 7/8, 1, 1-1/4, 1-3/4″; metric: 6, 12, 18, 19, 25 mm) in a dropdown next to thickness fields.
- **MEAS-10** [M][C] Slider and arrow steps are subject to collision prevention (COLL-02).

### Open questions: measurement control

**Q-MEAS-1.** Metric slider stops: the concept says **5 cm**, which is much coarser than 1/8″ (≈ 3 mm). Did you mean **5 mm** (or 1 mm)?

> **Answer:**
>
> 5 mm

**Q-MEAS-2.** Slider **range**: what should the min/max be? Options: a fixed range per field type (thickness 0–4″, length 0–96″), a range relative to the current value (e.g. ±50%), or ending at the nearest collision.

> **Answer:**
>
> Slider starts out as fixed range as suggested. If part is longer than 60", then max grows to 50% longer. Range is capped at any collision.

**Q-MEAS-3.** Should step sizes (slider stops, arrow increments) be configurable per model or as a user preference (e.g. 1/32″ arrows for fine joinery)?

> **Answer:**
>
> User preference per model is helpful

**Q-MEAS-4.** Is the three-part control too wide for a narrow properties pane? Acceptable compromise: slider below the text box, or the slider shown only on focus?

> **Answer:**
>
> Slider below makes sense

---

## 17. Properties pane (PROP)

The right pane shows one of the following depending on what's selected:

- **PROP-01** [M][C] **Part**: name, type, L/W/T (or Ø/length), position, rotation, species/paint, grain direction, linked-duplicate info, joints list, shaping list, notes, cut-list flags.
- **PROP-02** [M][C] **Joint**: type, the two parts, all joint parameters, fit clearance, reset-to-defaults button.
- **PROP-03** [M][C] **Whole-model configuration** (when nothing is selected): units (read-only after creation), decimal/fractional, precision, default species, opacity, dimension settings, origin, metadata.
- **PROP-04** [M][D] **Shaping op**: type, edges, parameters.
- **PROP-05** [S][D] **Multiple selection**: shared properties editable together (mixed values shown as "—"), e.g. set species for 12 parts at once.
- **PROP-06** [S][D] **Assembly**: name, member parts, visibility, explode settings.
- **PROP-07** [S][D] **Dimension/annotation**: value, precision override, text, visibility.
- **PROP-08** [S][D] **Face/edge sub-selection**: offers the actions that apply (add joint, shape edge, apply paint to this face).
- **PROP-09** [M][D] Edits in the pane are undoable, and each committed field change is one undo step.
- **PROP-10** [S][D] Collapsible sections, remembered per context.

### Open questions: properties

**Q-PROP-1.** Should position be shown as absolute coordinates (relative to the current origin), as offsets from a neighboring part, or both?

> **Answer:**
>
> Absolute is fine

**Q-PROP-2.** Should the joints and shaping ops of a part be listed **inside the part's properties** (with click-through to edit), or only reachable by selecting them in the viewport or tree?

> **Answer:**
>
> Inside the part's properties, perhaps with an accordion UI

---

## 18. Materials, species, paint and appearance (MAT)

- **MAT-01** [M][C] Part faces can be colored as typical **North American wood species**. Minimum: **Cherry, Walnut, Maple, Poplar, Pine**.
- **MAT-02** [S][D] Suggested additional species: **Red oak, White oak (plain and quartersawn), Ash, Hickory, Hard vs soft maple, Birch, Beech, Alder, Basswood, Eastern red cedar, Western red cedar, Douglas fir, Southern yellow pine, Sassafras, Butternut**, and common imports **Mahogany, Sapele, Teak**.
- **MAT-03** [S][D] **Sheet goods**: Baltic birch plywood, maple/oak/walnut veneer plywood, MDF, melamine, hardboard, with visible plies on the edges.
- **MAT-04** [S][D] Appearance via **grain textures** (oriented along the part's grain direction, with distinct end-grain), with a flat-color fallback for performance.
- **MAT-05** [C][D] Variants of a species: **sapwood/heartwood**, **finished vs raw** tone (e.g. cherry darkened with age, walnut with oil).
- **MAT-06** [M][C] Parts can be **painted** a color.
- **MAT-07** [S][C] Paint color selection from a **Sherwin-Williams** palette, if feasible (see Q-MAT-2).
- **MAT-08** [M][D] Paint color can always be entered as hex/RGB or picked from a color picker, with a user "recent colors" list.
- **MAT-09** [S][D] **Per-face** coloring (e.g. a painted case with a natural top, or a painted outside and natural inside), as the concept says "part faces".
- **MAT-10** [M][C] Whole-model **opacity** setting (see VIEW-05).
- **MAT-11** [S][D] **Stain** and clear-finish options (tint over a species), as well as paint.
- **MAT-12** [S][D] Species data used elsewhere: typical density/weight (estimated piece weight), hardness, and movement coefficients (see GRAIN).

### Open questions: materials

**Q-MAT-1.** Grain **textures** (realistic, heavier) or **flat representative colors** (simpler, faster, clearer for seeing joints)? Or a toggle between them?

> **Answer:**
>
> Toggle

**Q-MAT-2.** **Sherwin-Williams colors**: SW publishes its color names, numbers and approximate RGB values on its website, but there is **no documented public API** that I know of, and the names and numbers are trademarks. Options:
(a) Ship a bundled list of SW colors (number, name, approximate hex) with a "colors are approximate; not affiliated" disclaimer (needs a legal comfort check if the app is public).
(b) Let users enter an SW number or name and a hex value themselves, and save them to a personal palette.
(c) Skip brand palettes and use generic colors only.
(d) Include several brands (Benjamin Moore, General Finishes milk paint, Old Fashioned Milk Paint) via user palettes.
Which do you prefer?

> **Answer:**
>
> option d

**Q-MAT-3.** Should the species list be **user-extensible** (add your own species with a color or texture)?

> **Answer:**
>
> no, I will update the system instead

**Q-MAT-4.** Is per-**face** coloring needed in v1, or is per-part enough?

> **Answer:**
>
> per-part

**Q-MAT-5.** Do you want an estimated **finished weight** of the piece?

> **Answer:**
>
> yes

---

## 19. Grain and wood movement (GRAIN)

These are suggestions drawn from domain practice. Traditional woodworking depends heavily on grain orientation.

- **GRAIN-01** [M][D] Each part has a **grain direction**, defaulting to the part's longest dimension. It is editable, and shown as a texture or arrow.
- **GRAIN-02** [S][D] **Cross-grain warnings**: flag joints that glue long-grain across a wide cross-grain span (e.g. a solid top glued to a frame along its width, a wide panel captured in a groove without clearance, cross-grain breadboard glued full length).
- **GRAIN-03** [S][D] **Seasonal movement estimate** for wide solid panels (using species tangential/radial coefficients and a chosen humidity range), shown in panel properties. Useful for panel-groove clearance and tabletop fastener spacing.
- **GRAIN-04** [C][D] **Short-grain warnings** (e.g. a part whose grain runs across a narrow section, likely to break).
- **GRAIN-05** [C][D] **Glue-up / panel composition**: mark a wide part as a glued-up panel of N boards, so the cut list shows the individual boards.

### Open questions: grain

**Q-GRAIN-1.** Are wood-movement checks and warnings (GRAIN-02/03) valuable to you, or noise? If valuable, should they be warnings only (never blocking)?

> **Answer:**
>
> valuable, only warnings

**Q-GRAIN-2.** Should wide parts be automatically treated as **glued-up panels** in the cut list (e.g. split anything wider than a chosen maximum board width), or only on request?

> **Answer:**
>
> on request

---

## 20. Hardware and non-wood items (HW)

- **HW-01** [S][D] Insert common hardware as simple placeholder solids with properties: **hinges** (butt, Euro/concealed, knife), **pulls and knobs**, **drawer slides** (side-mount, undermount) with required clearances, **screws**, **tabletop fasteners** (figure-8s, Z-clips, buttons), **shelf pins**, **casters**, **glass** panels.
- **HW-02** [S][D] Hardware appears in a **hardware/BOM list** separate from the lumber cut list.
- **HW-03** [C][D] Drawer slides enforce the required side clearance (e.g. 1/2″ per side) by checking the drawer box against the opening.
- **HW-04** [C][D] **Tabletop buttons** linked to a groove or slot joint.

### Open questions: hardware

**Q-HW-1.** Is hardware in scope at all for v1? If yes, which items first?

> **Answer:**
>
> Yes, the given order is good, will want all of those

**Q-HW-2.** Should hardware be generic only, or should specific product catalogs be modeled (e.g. Blum hinge/slide dimensions)?

> **Answer:**
>
> generic

---

## 21. Organization: assemblies, visibility and naming (ORG)

- **ORG-01** [S][D] **Assemblies** (named groups, nestable): e.g. Base → Legs, Aprons. Selecting an assembly selects its parts. It can be moved, hidden and duplicated as a unit.
- **ORG-02** [S][D] **Layers/tags** for visibility (e.g. "Hardware", "Back panels", "Reference geometry").
- **ORG-03** [C][D] **Reference geometry**: construction lines/planes and a **"room" or context** (wall, floor, a person-size figure for scale) that isn't part of the cut list.
- **ORG-04** [S][D] **Part numbering / labels** (A, B, C… or 1, 2, 3) consistent across the 3-D view, drawings and the cut list.

### Open questions: organization

**Q-ORG-1.** Assemblies, layers, or both? Which do you naturally think in?

> **Answer:**
>
> assemblies

**Q-ORG-2.** Should assemblies be **saveable to a personal library** and insertable into other models (e.g. "my standard drawer")?

> **Answer:**
>
> yes

---

## 22. Shop outputs: cut lists, drawings and exports (OUT)

### 22.1 Cut list and materials

- **OUT-01** [M][D] **Cut list** table: part label, name, quantity (linked duplicates grouped), finished L × W × T, species, grain notes, notes. It includes extra length for tenons, tongues etc. and lists loose tenons, splines and dowels as items.
- **OUT-02** [S][D] **Rough stock list**: finished dimensions + configurable allowances (e.g. +1″ length, +1/4″ width) and nominal thickness (4/4, 5/4, 6/4, 8/4…).
- **OUT-03** [S][D] **Board feet** per part, per species and total (with a waste-factor percentage).
- **OUT-04** [S][D] **Sheet-goods area** and a count of sheets (4×8 / 5×5) per material.
- **OUT-05** [C][D] **Cost estimate** from user-entered prices per board foot or per sheet.
- **OUT-06** [C][D] **Cutting diagrams / stock optimization**: lay parts out on boards (1-D) and sheets (2-D) with kerf allowance. This is a common, highly valued feature in woodworking tools.
- **OUT-07** [M][D] Cut list export to **CSV**, and **print**.

### 22.2 Drawings

- **OUT-10** [S][D] **Shop drawing sheets**: orthographic front/top/side views + an isometric, with auto dimensions, title block (project name, scale, date, units) and a parts table.
- **OUT-11** [S][D] **Per-part detail drawings** showing that part's joinery dimensioned (mortise location and size, tenon size, dovetail layout). These are what you take to the bench.
- **OUT-12** [C][D] **Exploded assembly** illustration.
- **OUT-13** [S][D] Print to **PDF** (via browser print or generated PDF) at paper sizes Letter, Legal, Tabloid/11×17, A4, A3, with **true-scale** options (e.g. 1:1 full-size templates for curved parts or dovetail layout, printed across multiple pages).
- **OUT-14** [C][D] **Build/assembly order** notes and a glue-up sequence.

### 22.3 3-D and image export

- **OUT-20** [S][D] PNG image of the current view.
- **OUT-21** [C][D] glTF/GLB (to share or view elsewhere), STL/3MF (3-D printing scale models), OBJ.
- **OUT-22** [C][D] SVG/DXF of flat part outlines (for printing templates; *not* for CNC toolpaths).

### Open questions: outputs

**Q-OUT-1.** What do you most want to carry into the shop? Rank: cut list, rough lumber list, board feet/cost, cutting diagram, overall drawings, per-part detail drawings, full-size templates.

> **Answer:**
>
> overall drawings, cutting diagram, per-part drawings, rough lumber list

**Q-OUT-2.** Default **milling allowances** for the rough list (length, width, thickness)? Typical: +1″ L, +1/4″ W, and thickness from the next nominal size up.

> **Answer:**
>
> +4" length, +1/2" width

**Q-OUT-3.** Is **stock optimization** (cutting diagrams) worth building, or would you use a separate tool (e.g. CutList Optimizer) fed by CSV export? If the latter, which tool and format?

> **Answer:**
>
> yes, worth building

**Q-OUT-4.** Are DXF/SVG/STL exports desired, given that CNC is out of scope? (Templates and 3-D printed scale models are the non-CNC uses.)

> **Answer:**
>
> DXF and SVG to start

**Q-OUT-5.** Should drawings be generated **on demand** (print/export from the current model) or kept as **persistent drawing sheets** in the file with user-arranged views (like a CAD "layout" or "paper space")?

> **Answer:**
>
> Persistent drawing sheets with some reasonable default for nothing user-defined yet

---

## 23. Undo, history and preferences (HIST)

- **HIST-01** [M][D] **Undo/Redo** of every model change (Ctrl+Z / Ctrl+Y or Ctrl+Shift+Z), with ≥ 200 steps.
- **HIST-02** [M][D] Drag operations commit as a single undo step.
- **HIST-03** [S][D] An undo history list in the Edit menu, showing the names of actions ("Stretch Leg", "Add dovetail").
- **HIST-04** [M][D] **User preferences** (stored per browser in IndexedDB/localStorage) separate from **model settings** (stored in the file): navigation bindings, theme, default units for new models, pen settings, default new-board size.
- **HIST-05** [C][D] Preference export/import (to move settings to another computer).

### Open questions: history

**Q-HIST-1.** Should view changes (orbit/zoom) and selection changes be part of undo? (Usually **not**. Recommended: exclude them.)

> **Answer:**
>
> not included

---

## 24. Templates, libraries and help (LIB)

- **LIB-01** [S][D] **New from template**: blank (inches), blank (metric), plus example projects (end table, bookcase, box, cabinet).
- **LIB-02** [C][D] Personal **library** of parts, assemblies and joint presets reusable across models.
- **LIB-03** [S][D] **Help**: keyboard and pen reference card, a short getting-started tour, and tooltips on all tools.
- **LIB-04** [C][D] A sample model that demonstrates every joint type.

### Open questions: templates and help

**Q-LIB-1.** Which template projects would you like included first?

> **Answer:**
>
> the four listed in LIB-01 are fine

**Q-LIB-2.** How much in-app help do you want: tooltips only, a one-time tour, or a full help page?

> **Answer:**
>
> Tool tips

---

## 25. Non-functional requirements (NFR)

### 25.1 Performance

- **NFR-01** [M][D] Orbit/pan/zoom at **60 fps** for a model of **≥ 300 parts** with joinery on a mid-range laptop with integrated graphics.
- **NFR-02** [M][D] Editing one part's dimension (with its joints) re-evaluates and redraws in **< 100 ms**.
- **NFR-03** [M][D] Collision checking during drag doesn't drop the frame rate below 30 fps.
- **NFR-04** [M][D] Cold start (first load) < 3 s on broadband. Warm start (cached PWA) < 1 s. Opening a 300-part file < 2 s.
- **NFR-05** [S][D] Initial download < 3 MB gzipped, not counting optional textures and WASM loaded lazily.

### 25.2 Compatibility

- **NFR-10** [M][D] Desktop **Chromium** browsers (Chrome, Edge), latest two versions, on Windows, macOS and Linux.
- **NFR-11** [S][D] Graceful, informative degradation on Firefox/Safari (see FILE-10, Q-FILE-4).
- **NFR-12** [C][D] Tablets and iPad: not targeted.
- **NFR-13** [M][D] High-DPI display support (crisp lines and text at 150–200% scaling, common with pen displays).

### 25.3 Reliability and data safety

- **NFR-20** [M][D] No data loss on crash or tab close (autosave/recovery, FILE-07).
- **NFR-21** [M][D] File saves are **atomic** from the user's perspective (FSA writable streams write to a swap file and commit on close).
- **NFR-22** [M][D] A corrupted or invalid file produces a clear error, never a blank or half-loaded model that could then be saved over the original.
- **NFR-23** [M][D] Geometry failures (a boolean that fails) are contained to the affected part or joint and reported, never crashing the app.

### 25.4 Security and privacy

- **NFR-30** [M][D] User models never leave the device unless the user explicitly exports or shares them.
- **NFR-31** [M][D] Strict Content Security Policy. No third-party scripts at runtime.
- **NFR-32** [S][D] No tracking. Any telemetry or error reporting is opt-in (see Q-NFR-2).

### 25.5 Accessibility and localization

- **NFR-40** [C][C] Keyboard-only operation isn't a priority. Standard keyboard focus in menus, dialogs and the properties pane comes "for free" with semantic HTML and should be kept.
- **NFR-41** [S][D] Sufficient color contrast. Error highlighting isn't color-only (e.g. hatching or an icon as well as red).
- **NFR-42** [W][D] Localization: English only, but strings are kept in one place to allow it later.

### 25.6 Maintainability and quality

- **NFR-50** [M][D] Unit tests for the document model, unit parsing/formatting, joint default rules and geometry generation (`bun test`).
- **NFR-51** [S][D] Geometry **golden tests**: known inputs produce known volumes, bounding boxes and cut-list rows.
- **NFR-52** [S][D] End-to-end tests (Playwright) for core flows: create part, add joint, save/open.
- **NFR-53** [M][D] Lint and format (Biome or ESLint + Prettier) and type-check in CI.
- **NFR-54** [S][D] File-format migration tests: every historical format version has a sample file that must still open.

### Open questions: non-functional

**Q-NFR-1.** What's the realistic **largest model** you expect (number of parts)? A large kitchen cabinet run could be 500+ parts with hardware.

> **Answer:**
>
> 500 is plenty big

**Q-NFR-2.** Error reporting/telemetry: none at all, opt-in anonymous crash reports (e.g. to a Worker endpoint or Sentry), or something else?

> **Answer:**
>
> None

**Q-NFR-3.** What hardware do you design on (GPU, screen resolution, OS)? This sets the performance baseline.

> **Answer:**
>
> Windows/Chrome - Intel Ultra 7 155H - 64GB - 4GB graphics card

---

## 26. Development, build and deployment (DEV)

- **DEV-01** [M][C] **Bun** for install, dev server, build and tests.
- **DEV-02** [M][C] **Mise** pins tool versions (`mise.toml`) and defines tasks (`mise run dev`, `build`, `test`, `deploy`).
- **DEV-03** [M][C] Deploy to **Cloudflare Workers** (static assets) via Wrangler, at `designer.emmenwood.com`.
- **DEV-04** [M][D] Source control in Git (the project directory isn't a Git repository yet).
- **DEV-05** [S][D] CI: type-check, lint, test and build on every push. Deploy from `main` (and optionally preview deployments for branches).
- **DEV-06** [S][D] Versioned releases with an in-app "What's new" note when the service worker updates.
- **DEV-07** [S][D] Architecture decision records (ADRs) in `docs/adr/` for major choices (geometry kernel, file format, renderer).

### Open questions: development

**Q-DEV-1.** Where will the repository live (GitHub, GitLab, other)? Should CI be GitHub Actions, or Cloudflare Workers Builds?

> **Answer:**
>
> GitHub; add GitHub Actions after system is closer to release

**Q-DEV-2.** Is there ProvisionLens configuration (mise.toml, wrangler config, lint config, CI) that should be copied as the starting template?

> **Answer:**
>
> Start from scratch and use latest tool versions needed

**Q-DEV-3.** License for the code (proprietary, MIT, other)? This matters for which libraries can be used (OpenCascade.js is LGPL, manifold-3d is Apache-2.0, Three.js is MIT).

> **Answer:**
>
> Apache 2.0

---

## 27. Release phasing (proposed)

A starting point for discussion. Items are referenced by ID.

| Phase | Theme | Contents |
|---|---|---|
| **0: Spike** | De-risk | Renderer + geometry kernel prototype. Pen navigation. One mortise-and-tenon with booleans. File save/open via FSA |
| **1: MVP** | Model a simple table | Boards & cylinders, select/move/stretch/rotate, snapping, MEAS control, properties pane (part/joint/model), linked duplicates (translate, mirror), butt/dowel/M&T/dado/groove/rabbet, roundover/chamfer/taper, collision rules, auto-dimensions, species colors, opacity, undo, autosave, cut list (CSV) |
| **2: Joinery & output** | Full concept joinery + shop outputs | Dovetails (through, blind), loose tenon, splined miter, through M&T, paint, section view, board feet, rough list, printable drawings |
| **3: Productivity** | Speed & polish | Named parameters/expressions, assemblies, polar array, per-part detail drawings, templates, more joints and profiles, hardware |
| **4: Extras** | Nice to haves | Stock optimization, curved/turned parts, wood movement checks, exports, libraries |

**Q-PHASE-1.** Does this phasing match your priorities? What would you move earlier or later?

> **Answer:**
>
> looks good as is

**Q-PHASE-2.** Is there a target date or milestone (e.g. "design my next project in it by spring")?

> **Answer:**
>
> no deadline

---

## 28. Anything else

**Q-MISC-1.** What frustrates you about tools you've used for woodworking design (SketchUp, Fusion 360, paper, others) that this tool should avoid or fix?

> **Answer:**
>
> I would like a 2-D feel to the extent possible rather than dizzily spinning things around to accomplish simple edits where
> woodworking uses straightforward rectilinear shapes for the most part. The traditional orthographic views should be
> always at hand for both editing and output.

**Q-MISC-2.** Is there anything in the concept you'd now change, or anything important not yet captured here?

> **Answer:**
>
> See "additional notes" inserted earlier
