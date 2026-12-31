# Emmenwood Designer: Detailed Design

| | |
|---|---|
| **Status** | Draft v0.3: all review decisions (R-1 to R-7) recorded |
| **Implements** | `docs/requirements.md` v0.3 (requirement IDs are cited in brackets, e.g. [SEL-06]) |
| **Plan** | `docs/implementation-plan.md` |
| **Last updated** | 2026-12-23 |

## 0. Design decisions

These are design choices the requirements didn't settle directly. Each is explained in the section it links to, and the sections refer back to them by ID.

| ID | Decision | Section | Answer |
|---|---|---|---|
| R-1 | A part that the stretch would move but that is **also joined to the fixed side** gets **stretched** instead of moved. For example, a shelf in dadoes in both case sides grows when one side moves out | §6.3 | Agreed |
| R-2 | A board stores its **body** (shoulder-to-shoulder) length. Tenon extensions are added when it's evaluated. The properties pane and cut list still show and edit the **overall** length, as PART-13 describes | §5.4 | Agreed |
| R-3 | Holding **Shift during a drag** turns snapping off. Shift-*click* still adds to the selection | §8.4 | Agreed |
| R-4 | Files are saved as **plain, indented JSON** by default. Gzipped files are accepted on open, and a model setting turns on compressed saving | §5.1, §15.1 | Agreed |
| R-5 | Nominal rough thickness is the smallest of 4/4, 5/4, 6/4, 8/4, 10/4, 12/4, 16/4 that is at least the finished thickness + 1/4″ (a model setting). Metric uses a 6 mm allowance and a configurable list of nominal sizes | §14.2 | Agreed |
| R-6 | The first exploded view (Phase 2) moves parts outward from their assembly's center, level by level. Exploding along each joint's axis comes later | §10.7 | Agreed |
| R-7 | Third-party libraries: Immer, Comlink, Valibot, three-mesh-bvh, vite-plugin-pwa, Biome | §2 | Agreed |
| R-8 | A section's cut faces (caps) are computed **exactly in the worker**, by slicing each part's solid, rather than faked with the stencil buffer. The same slices give the cut outlines, snap points on the cut, and later the section views on sheets | §10.8 | Agreed (after v1.0.0) |

---

## 1. Overview

Emmenwood Designer is a static, offline-capable PWA. All modeling, geometry, rendering and file input/output run in the browser. The Cloudflare Worker only serves static assets [ARCH-01, ARCH-08].

```mermaid
flowchart LR
  subgraph Main["Main thread (one app window = one model)"]
    UI["UI (SolidJS)<br/>menus, toolbar, tree,<br/>properties, problems, MEAS"]
    Tools["Tools & input<br/>pointer/pen, navigation,<br/>snapping, tool state machines"]
    Store["Document store<br/>immutable model + undo stack<br/>(Immer patches)"]
    Render["Renderer (Three.js)<br/>viewports, scene sync,<br/>picking, overlays"]
    Persist["Persistence<br/>File System Access, OPFS autosave,<br/>IndexedDB prefs/library"]
    Out["Outputs<br/>cut/rough lists, drawings,<br/>DXF/SVG, cutting diagrams"]
  end
  subgraph Worker["Geometry worker"]
    Eval["Evaluator<br/>features → solids<br/>(cache by eval key)"]
    Kernel["Kernel adapter<br/>manifold-3d (WASM)"]
    Coll["Collision &<br/>problem checks"]
  end
  UI --> Store
  Tools --> Store
  Store -- patches --> Eval
  Eval --> Kernel
  Coll --> Kernel
  Eval -- meshes, edges, tags --> Render
  Coll -- problems --> UI
  Store --> Render
  Store --> Persist
  Store --> Out
  Eval --> Out
```

**Layering rules** [ARCH-12]:

- `model/` is pure data and pure functions. It has no DOM, Three.js or WASM imports, and it's used both on the main thread and in the worker.
- `geometry/` depends on `model/` and on the **kernel interface** only, never on manifold-3d directly (that's isolated in `geometry/kernel/manifold.ts`) [ARCH-10].
- `render/` and `ui/` read the store. They change the model only by dispatching **commands**.
- `outputs/` are pure functions of the model plus evaluation results.

---

## 2. Technology stack

| Concern | Choice | Notes |
|---|---|---|
| Language | TypeScript (strict, `noUncheckedIndexedAccess`) | [ARCH-03] |
| UI | SolidJS 2 (`solid-js` + `@solidjs/web`) | [ARCH-04] |
| Build / dev server | Vite 8 + `@solidjs/vite-plugin` (the Solid 2 successor to `vite-plugin-solid`), run with Bun (`bunx --bun vite`) | [ARCH-05] |
| Runtime tooling | Bun (install, scripts, `bun test`) | [DEV-01] |
| Tool versions | Mise (`mise.toml`): bun, node LTS (for Wrangler/Playwright), gh | [ARCH-06, DEV-02] |
| 3-D rendering | Three.js (WebGL2), driven imperatively | [ARCH-09] |
| Picking acceleration | `three-mesh-bvh` | Fast hover/pick with the pen [INPUT-11] |
| Geometry kernel | `manifold-3d` (WASM) in a Web Worker | [ARCH-10, ARCH-11] |
| Worker RPC | Comlink | Typed calls, transferable buffers |
| Immutable updates | Immer (with patches) | Undo, and syncing the worker's copy of the model |
| File validation | Valibot | Small schema validation for `.mnwd` files |
| PWA | `vite-plugin-pwa` (Workbox), `registerType: 'prompt'` | [ARCH-07] |
| Lint/format | Biome | [NFR-53] |
| Unit tests | `bun test` | [NFR-50] |
| End-to-end tests | Playwright (Chromium) | [NFR-52] |
| Deploy | Wrangler, Workers static assets | [DEV-03] |

All tools use their latest versions at project start, pinned in `mise.toml` and `bun.lock` [DEV-07]. All licenses are MIT or Apache-2.0, which fits the project's Apache-2.0 license [DEV-06].

---

## 3. Repository layout

```
mnwood-designer/
├── mise.toml                 # tool versions + tasks (dev, build, test, e2e, lint, deploy)
├── package.json  bun.lock
├── vite.config.ts            # solid, pwa plugins; worker config
├── tsconfig.json  biome.json
├── wrangler.jsonc            # assets-only Worker, custom domain
├── public/
│   ├── _headers              # CSP and caching headers
│   ├── icons/ …
│   └── textures/ …           # CC0 wood textures (lazy-loaded)
├── src/
│   ├── main.tsx              # bootstrap: window session, stores, worker, UI
│   ├── app/                  # app shell, window/session mgmt, preferences, commands registry
│   ├── model/                # types, units, ids, schema, migrations, selectors
│   │   ├── types.ts  units.ts  parse.ts  format.ts  ids.ts
│   │   ├── schema.ts  migrations/  selectors.ts  transforms.ts
│   ├── commands/             # command definitions, undo stack, propagation (PARAM-03)
│   ├── geometry/
│   │   ├── kernel/           # interface.ts, manifold.ts
│   │   ├── parts/            # blank generators per part kind
│   │   ├── joints/           # one module per joint type + registry, contact detection
│   │   ├── shaping/          # roundover, chamfer, taper, cove, ogee, bead, bevel, raised panel, arcs
│   │   ├── curves/           # 3-point arcs, fair curves, faceting
│   │   └── evaluate.ts       # per-instance evaluation pipeline
│   ├── worker/               # geometry worker entry, caches, collision, problem checks
│   ├── render/               # renderer, viewports, cameras, scene sync, materials, picking, edges, xray
│   ├── overlay/              # SVG overlays: dimensions, handles, snap hints, prompts
│   ├── input/                # pointer/pen normalization, navigation controller, keymap
│   ├── tools/                # select, create, move, stretch, rotate, mirror, arrays, joint, shape, dimension, measure, origin
│   ├── snapping/             # snap candidates, inference, increments
│   ├── dims/                 # auto-dimension generation, placement, clutter avoidance, driving dims
│   ├── outputs/              # cutlist, roughlist, boardfeet, weight, drawings (HLR, sheets), dxf, svg, cutting diagrams
│   ├── persistence/          # fsa.ts, opfs-autosave.ts, idb.ts, recent.ts, clipboard.ts, launch.ts
│   ├── ui/                   # Solid components (shell, menubar, toolbar, tree, properties, problems, dialogs, MeasureInput)
│   └── data/                 # species.json, sheet-materials.json, tools.json, stock.json, palettes/
├── tests/                    # bun unit + geometry golden tests, fixtures/*.mnwd
├── e2e/                      # Playwright specs
└── docs/                     # concept, requirements, design, implementation plan, adr/
```

---

## 4. Units, numbers and parsing

**Storage** [MODEL-04, MODEL-09]: every length is a float64 in the model's canonical unit: inches for imperial models, millimeters for metric. Angles are stored in degrees. There's no conversion anywhere [OS-05].

**Tolerance**: `EPS = 0.001″` or `0.01 mm`, chosen from the units in `units.ts`. Every geometric comparison (contact, flushness, collision volume threshold) uses it.

**Formatting** (`format.ts`) [MODEL-05, MODEL-06, DIM-05]:

- `formatLength(value, ctx)`, where `ctx` = units, decimal/fractional, and precision. Callers pass the *general* precision (1/16″) or the *joinery* precision (1/64″).
- Fractions are reduced (`3 1/2`, `15/32`). A value that isn't exact at the precision is rounded to the nearest step and gets a `+` or `−` suffix (`3 5/16+`).
- Metric shows whole millimeters, plus one decimal place when needed.

**Parsing** (`parse.ts`) [MODEL-07, MODEL-08] is a small recursive-descent parser:

```
expr    := term (('+'|'-') term)*
term    := factor (('*'|'/') factor)*
factor  := '-' factor | '(' expr ')' | quantity
quantity:= feetInches | mixedNumber unit?
feetInches := number "'" ( '-'? mixedNumber '"'? )?
mixedNumber:= integer ( ('-'|' ') fraction )? | fraction | decimal
unit    := '"' | 'in' | 'mm'
```

- `3 1/2` vs `3 - 1/2`: a mixed number needs a single space or hyphen *without* spaces around it. `3 - 1/2` is subtraction.
- An `mm` suffix in an inch model (or `"` in a metric model) is a parse error. Units are never converted.
- The parser returns `{ok, value}` or `{ok: false, message, position}` for inline error highlighting [MEAS-06].

---

## 5. Document model

### 5.1 Top-level types

```ts
type Units = 'in' | 'mm';
type Vec3 = [number, number, number];
type Quat = [number, number, number, number];

interface MnwdFile {
  format: 'mnwd';
  formatVersion: number;          // integer, bumped on any schema change [FILE-09]
  appVersion: string;
  model: Model;
  thumbnail?: string;             // data:image/png;base64,… [FILE-10]
}

interface Model {
  id: string;
  meta: { title: string; description: string; notes: string; created: string; modified: string };
  settings: ModelSettings;
  ucsOrigin: Vec3;                                   // display/entry only [MODEL-02]
  definitions: Record<DefId, PartDefinition>;        // shared shape+features
  instances: Record<InstId, PartInstance>;           // placed parts
  linkGroups: Record<LinkGroupId, LinkGroup>;        // linked duplicates [DUP-07]
  jointFamilies: Record<JointFamilyId, JointFamily>; // shared joint params [DUP-08]
  joints: Record<JointId, Joint>;
  assemblies: Record<AsmId, Assembly>;               // [ORG-01]
  rootItems: ItemRef[];                              // tree order: assemblies and instances
  dimensions: { overrides: Record<DimKey, DimOverride>; manual: Record<DimId, ManualDim> };
  savedViews: Record<ViewId, SavedView>;             // [VIEW-08]
  sheets: Sheet[] | null;                            // null = default sheet set [OUT-01]
  colors: Record<ColorId, PaintColor>;               // colors in use, copied from palettes [MAT-13]
  stock: StockInventory;                             // for cutting diagrams [OUT-10]
}

interface ModelSettings {
  units: Units;                                      // fixed at creation [MODEL-04]
  display: 'fraction' | 'decimal';
  precisionGeneral: number;                          // denominator, e.g. 16
  precisionJoinery: number;                          // e.g. 64
  sliderStep: number; arrowStep: number;             // [MEAS-02..04]
  allowances: { length: number; width: number; thickness: number }; // [OUT-12], R-5
  nominalThicknesses: number[];
  opacity: number;                                   // 0..1 [VIEW-05]
  dimTextSize: number;                               // px [DIM-04]
  sketchMode: boolean;                               // [COLL-07]
  defaultMaterial: MaterialRef;
  fitClearance: number;                              // [JOIN-07]
  humidityRange: [number, number];                   // MC %, [GRAIN-03]
  wasteFactor: number;                               // [OUT-13]
  compressOnSave: boolean;                           // R-4
}
```

### 5.2 Definitions and instances (linked duplicates)

A **definition** holds everything that linked copies share. An **instance** places a definition in the world. Linked copies are simply instances that share a `defId` [DUP-07].

```ts
type PartKind = 'board' | 'panel' | 'cylinder' | 'turned' | 'profile' | 'bentLam' | 'solid' | 'hardware';

interface PartDefinition {
  id: DefId;
  kind: PartKind;
  shape: BoardShape | PanelShape | CylinderShape | TurnedShape | ProfileShape | BentLamShape | SolidShape | HardwareShape;
  material: MaterialRef;            // species | sheet material | non-wood [MAT-01..04]
  grain: 'L' | 'W' | 'none';        // [GRAIN-01, SEL-05]
  finish: { kind: 'natural' } | { kind: 'paint'; colorId: ColorId } | { kind: 'stain'; tint: string; strength: number };
  shaping: ShapingOp[];             // in local coordinates [SHAPE-*]
  roughStock?: { nominal?: number; allowance?: Partial<{ length: number; width: number }> }; // [PART-14]
  gluedUp?: { boards: number };     // [GRAIN-05]
  notes: string;
}

interface BoardShape { length: number; width: number; thickness: number }  // body length, see §5.4
interface PanelShape extends BoardShape { banding: Partial<Record<EdgeName, { thickness: number; material: MaterialRef }>> }
interface CylinderShape { diameter: number; length: number }
interface ProfileShape { outline: Curve2D; thickness: number }               // extruded 2-D outline [PART-05]
interface TurnedShape { profile: Curve2D; length: number; squares: Array<{ from: number; to: number; size: number }> } // [PART-04]
interface BentLamShape { path: Curve2D; width: number; thickness: number }    // [PART-06]
interface SolidShape { length: number; width: number; thickness: number }    // tile, glass… [PART-08]

interface PartInstance {
  id: InstId;
  defId: DefId;
  name: string;                     // [PART-10]
  label?: string;                   // A, B, C… [ORG-04]
  placement: Placement;             // used when not in a link group
  link?: { groupId: LinkGroupId; op: Affine };   // placement = op ∘ group.base
  opacity?: number;                 // per-part override [VIEW-05]
  visible: boolean; locked: boolean; inCutList: boolean;
  allowOverlapWith?: InstId[];      // [COLL-08]
}

interface Placement { position: Vec3; rotation: Quat; mirrored: boolean }
// World matrix = T(position) · R(rotation) · (mirrored ? S(-1,1,1) : I)

interface LinkGroup { id: LinkGroupId; defId: DefId; base: Placement; kind: 'translate' | 'mirror' | 'linear' | 'polar' | 'mixed' }
```

**Local frame**: a board's local axes are **x = L (grain), y = W, z = T**, with the origin at the minimum corner of its body. Faces are named `L-`, `L+`, `W-`, `W+`, `T-`, `T+`, and an edge is named by its two faces (e.g. `W+T+`). These names stay stable through any resize, and joints and shaping ops refer to them, so references survive parametric edits [PARAM-02]. Profile, turned and bent parts name their edges and faces by profile segment index.

**Link-group transforms** [DUP-02, DUP-03, DUP-07]: each member's placement is `op ∘ base`, where `op` is an affine transform that may include a reflection. For four table legs, the ops are `I`, `Mx`, `My` and `Mx·My` (Mx and My mirror across the table's two center planes).

- **Move one copy** by world delta `D`: set `base' = op⁻¹ · D · op · base`. Every member is then recomputed from the new base, so the pattern holds. Moving the front-left leg 1″ toward the center moves all four legs toward the center.
- **Stretch one copy**: edit the shared definition. Because the stretch is expressed in local coordinates, every copy stretches in its own local direction. The "opposite face fixed" shift is applied to `base` in local terms, so it's consistent for every copy [DUP-07.1, SEL-14].
- **Mirrored copies** come out of the same definition evaluated once. The renderer applies the reflection (§10.2), so a two-face taper on one leg becomes the mirror-image taper on its partner [DUP-03, SHAPE-14].
- **Delete one copy** asks "this one / all" [DUP-07.3]. "This one" removes the instance from the group, and the definition stays.
- **Make unique** [DUP-09] copies the definition and gives the instance a plain `placement` equal to its resolved placement.
- **Arrays are one-time** [DUP-05, DUP-06]: the command creates linked members with the computed ops, but the group stores no count or spacing.

Rotation is stored as a general quaternion. The **tools** limit it to rotation about the part's own axes or the world axes [PART-11, OS-06].

### 5.3 Joints

```ts
interface Joint {
  id: JointId;
  type: JointTypeId;                       // 'mortiseTenon', 'dado', 'halfBlindDovetail', …
  familyId: JointFamilyId;                 // shared params for duplicated joints [DUP-08]
  host:  { inst: InstId; face: FaceName }; // receiving part (mortise, dado, socket…)
  guest: { inst: InstId; face: FaceName }; // inserted part (tenon, shelf end, tails…)
}

interface JointFamily {
  id: JointFamilyId;
  type: JointTypeId;
  params: Record<string, ParamValue>;      // each value is { auto: true } or { value: number | string | boolean }
  presetId?: string;                       // [JOIN-11]
}
```

- **Auto parameters**: a parameter left on `auto` is recomputed from the rules of thumb every time the model is evaluated, so "tenon = 1/3 of thickness" keeps holding when the stock changes [JOIN-02, §13.3 of the requirements]. Editing a value pins it. "Reset to defaults" sets every parameter back to `auto` [PROP-03].
- **Placement is not stored.** The contact region is recomputed from the two instances' current placements whenever the model is evaluated. If the parts no longer touch, the joint is **invalid**, kept in the model, and reported in the problems drawer [JOIN-06].
- When joints are duplicated [DUP-08], the copies share one `familyId`, so editing one copy's parameters edits them all.

### 5.4 Body length vs overall length (PART-13, R-2)

`BoardShape.length` is the **body** length, from shoulder to shoulder. Each joint type can declare **extensions**, meaning material added beyond a body face (a tenon, a tongue, the overhang of a through tenon). Evaluation adds them to the part.

- **Overall length** = body + the extensions on `L-` + the extensions on `L+`. The properties pane shows it as **Length**, and editing it changes the body length by the same amount (extensions are unchanged). Shoulder-to-shoulder is shown as a derived value, also editable [PROP-01].
- **Adding a tenon** leaves the body, and so the shoulder-to-shoulder length, unchanged. The overall length grows [JOIN-04].
- The **cut list** uses the overall length [OUT-11].

### 5.5 Shaping ops

```ts
type ShapingOp =
  | { id; type: 'roundover' | 'chamfer' | 'cove' | 'ogee' | 'bead' | 'bevel'; edges: EdgeName[]; params: Record<string, ParamValue>; stops: StopSpec }
  | { id; type: 'taper'; faces: FaceName[]; startFrom: 'L-' | 'L+'; startOffset: number; endSize: { w?: number; t?: number } }
  | { id; type: 'raisedPanel'; params: … }
  | { id; type: 'arc'; edge: EdgeName; curve: Curve2D }
  | { id; type: 'easeEdges'; size: number };

type StopSpec = { autoAtJoints: true; clearance: number } | { autoAtJoints: false; start: number; end: number }; // [SHAPE-08, SHAPE-09]
```

### 5.6 Assemblies, dimensions, sheets, views

- `Assembly { id, name, children: ItemRef[], explode?: { factor } }`. Assemblies nest [ORG-01]. An instance belongs to at most one assembly.
- Auto dimensions are **not stored**. Only overrides are stored, keyed by a stable `DimKey`: `DimOverride { offset?: Vec2 (relative to the part), deleted?: true }` [DIM-03, DIM-07, DIM-08]. Manual dimensions store references (instance + named feature point) [DIM-11].
- `SavedView { id, name, camera, visibility, explode, xray, section? }` [VIEW-08]. `section` is the viewport's `SectionPlane` (§10.8), optional in the file format.
- `Sheet { id, name, paper, orientation, titleBlock, views: SheetView[] }` with `SheetView { id, source: 'front'|'top'|…|ViewId, scale, position, scope: 'model'|AsmId|DefId, dimOverrides }`. When `model.sheets === null`, the default set (§13.4) is generated on demand. The first edit to a sheet saves the whole generated set [OUT-01].

### 5.7 Identity and hashing

- IDs are 12-character random base-36 strings, unique within a file. Pasting into another model generates new IDs [SEL-21].
- The **evaluation key** of an instance is a 64-bit FNV-1a hash of a canonical JSON encoding of the inputs that shape it **in its local frame**: the definition, plus each joint's type, resolved parameters and contact region (expressed in the instance's local frame). Linked copies with identical joints get the same key and share one evaluated mesh (§7.4).

---

## 6. State, commands and undo

### 6.1 Store

- One **immutable** `Model` per window, held in a Solid signal. Updates go through Immer `produce`, which keeps everything that didn't change *by reference*.
- Solid memos select by ID (e.g. `instance(id)`, `resolvedPlacement(id)`). Their equality check is by reference, so editing one part re-runs only that part's memos. This gives Solid's fine-grained reactivity on top of an immutable model [ARCH-04].
- UI-only state (selection, hover, active tool, viewport cameras, panel layout) lives in separate Solid stores and is **never** part of undo [HIST-03].

### 6.2 Commands

```ts
interface Command<A> {
  id: string;                     // 'part.stretch'
  label: (args: A, m: Model) => string;   // 'Stretch Leg' [HIST-04]
  apply: (draft: Draft<Model>, args: A, ctx: CommandCtx) => void | CommandError;
}
```

- `dispatch(cmd, args)` runs `produceWithPatches`, then pushes `{label, patches, inversePatches}` onto the undo stack (at least 200 entries [HIST-01]) and sends the patches to the worker (§7.1).
- **Transactions for drags** [HIST-02, MEAS-08]: `beginPreview()` → any number of `preview(cmd, args)` calls → `commit()` or `cancel()`. Previews change the live model and the worker, but only the combined net change goes onto the undo stack. `cancel()` applies the inverse patches.
- Copy/paste between windows [FILE-11, SEL-21]: the selected instances, their definitions, the joints *between* them and any assemblies are serialized as `{"mnwd-clipboard": 1, …}` JSON text on the system clipboard. Pasting re-creates them with new IDs.

### 6.3 Propagation of stretches (PARAM-03)

This is implemented in `commands/propagate.ts` and called by the stretch and driving-dimension commands. Given instance `P`, its face `F` and a displacement `d` along the face normal `n`:

1. **Seed**: the parts joined to `P` **at face `F`** (joints whose host or guest face on `P` is `F`). Parts that merely touch `F` are ignored (rule 1).
2. **Fixed set** = `P` plus every part reachable from `P` through joints at `P`'s *other* faces, without passing through a seed part. These parts never move (rule 3).
3. **Flood** out from the seed through all joints, without passing into `P` or the fixed set (rule 2). Each reached part `Q` is classified:
   - **Moves** if none of `Q`'s joints connect to the fixed set.
   - **Stretches** (R-1) if `Q` is also joined to the fixed set and is a box-like part whose L, W or T axis lines up with `n`. The face of `Q` on the moving side moves by `d`, and the opposite face stays put.
   - **Blocks** the operation if `Q` is joined to the fixed set but can't stretch along `n` (rotated or curved). The reason is reported.
4. **Link groups**: if any moved or stretched part belongs to a link group, the change is applied through the group (§5.2), and its other copies join the moving set for collision checks [COLL-06].
5. **Collision limit**: the largest allowed `d` is the minimum, over the whole moving set, of the free distance to obstacles outside the moving set (§9.2) (rule 4).

---

## 7. Geometry evaluation

### 7.1 Worker and protocol

- One geometry **worker per window**. It holds the manifold-3d WASM module, a mirror of the model (kept current by applying Immer patches), the evaluation caches and the collision structures.
- Comlink API:

```ts
interface GeometryWorker {
  init(model: Model): Promise<void>;
  applyPatches(patches: Patch[]): void;
  evaluate(instIds?: InstId[]): Promise<EvalResult[]>;              // dirty instances when omitted
  maxStretch(q: StretchQuery): Promise<number>;                     // §9.2
  maxMove(q: MoveQuery): Promise<Vec3Limit>;
  maxRotate(q: RotateQuery): Promise<number>;
  checkModel(): Promise<Problem[]>;                                 // [COLL-10]
  sections(q: DrawingQuery): Promise<DrawingGeometry>;              // §13.2
}

interface EvalResult {
  instId: InstId; key: string;
  mesh?: { positions: Float32Array; normals: Float32Array; indices: Uint32Array; tags: Uint16Array; uvs: Float32Array }; // only when key not cached on main
  edges?: Float32Array;            // feature-edge segments (local)
  bbox: [Vec3, Vec3];              // local
  overall: { L: number; W: number; T: number };  // incl. extensions [§5.4]
  volume: number;
  derived: DerivedItem[];          // loose tenons, splines, dowels, biscuits, hardware [JOIN-13]
  errors: GeometryError[];         // contained failures [NFR-23]
}
```

- Typed arrays are **transferred**, not copied. The main thread keeps a geometry cache keyed by evaluation key, so a mesh is only sent when the key is new.

### 7.2 Kernel interface

```ts
interface Kernel {
  box(size: Vec3): Solid;  cylinder(r: number, h: number, segments: number): Solid;
  extrude(poly: Polygon2D, h: number): Solid;  revolve(profile: Polygon2D, segments: number): Solid;
  sweep(profile: Polygon2D, path: Polyline3D): Solid;
  union(a: Solid, b: Solid): Solid;  subtract(a: Solid, b: Solid): Solid;  intersect(a: Solid, b: Solid): Solid;
  batchSubtract(a: Solid, cutters: Solid[]): Solid;   // union the cutters, then one subtract
  transform(s: Solid, m: Affine): Solid;
  tag(s: Solid, tag: number): Solid;                  // triangle provenance
  volume(s: Solid): number;  bbox(s: Solid): [Vec3, Vec3];
  toMesh(s: Solid): MeshData;                          // includes per-triangle tags
  dispose(s: Solid): void;
}
```

The manifold-3d adapter tracks where every triangle came from (manifold records the original mesh of each triangle). Each blank and each cutter is tagged before the booleans run, so after booleans every triangle is known to belong to the blank's face `T+`, to the cutter of joint *j*, and so on. These **tags** drive face picking (§10.4), the joint highlight [JOIN-09] and UV generation (§10.3). WASM objects are freed through a scoped arena (`using`-style helper), so there are no leaks [NFR-23].

### 7.3 Per-instance pipeline

All of these steps run in the instance's **local frame**:

1. **Blank**: from the part kind (box, cylinder, extruded outline, revolved profile with square sections, swept lamination).
2. **Joint additions**: the extensions (tenons, tongues) from every joint where this instance is the guest, unioned in.
3. **Taper**: the blank is cut with half-space wedges [SHAPE-03].
4. **Shaping cutters**: each edge op makes a cutter by sweeping the **negative** of the router-bit profile along the edge (for a roundover, the square minus a quarter circle). The cutters are clipped to the op's stop range. Auto-stops (§7.6) shorten a cutter where the edge runs into a joint's footprint [SHAPE-01..09].
5. **Joint subtractions**: mortises, dadoes, grooves, rabbets, sockets, shoulder cuts, dowel and biscuit holes, all in one batched subtract.
6. **Tag, mesh, measure**: tags, `toMesh`, UVs, feature edges (dihedral angle > 20°), bounding box, volume.

Joint cuts come **after** shaping so a mortise cuts cleanly through a chamfered or tapered face. Tapers come before shaping so roundovers follow the tapered faces.

**Faceting** [SHAPE-10]: the segment count for a curve of radius *r* is chosen so the chord error stays under `0.002″` (`0.05 mm`), clamped to 8–96 segments per full circle. Faceting is the same everywhere in the model, so linked copies are identical.

**Failure containment** [NFR-23]: each pipeline step runs inside a try/catch. If a joint or shaping op fails, that feature is skipped, the part is evaluated without it, and an error naming the feature goes to the problems drawer. A failed blank is shown as an outlined bounding box.

### 7.4 Caching and incremental evaluation

- **Dirty tracking**: patches are mapped to the instances they affect. That covers the instance itself, every instance sharing its definition, and both sides of every joint touching it. Its evaluation key is recomputed, and a key that's already cached costs nothing.
- **Cache**: an LRU of evaluated solids and meshes keyed by evaluation key, sized at 2× the instance count. Identical linked copies share one entry, including mirrored copies, because the mirror is applied by the renderer.
- **Drags** [NFR-02]: during a preview, the moving parts are first redrawn from their blanks (no booleans, under 1 ms). The worker evaluates the exact geometry at most once per animation frame, newest request first; stale requests are dropped. The budget is under 100 ms for one part plus its joint partners on the baseline machine [NFR-02].

### 7.5 Joint type modules

```ts
interface JointType<P> {
  id: JointTypeId; label: string; category: 'wood' | 'hardware';
  validPlacement(ctx: ContactCtx): PlacementCheck;                 // [JOIN-01]
  defaults(ctx: JointCtx): P;                                      // rules of thumb [JOIN-02]
  paramsSchema: ParamSpec<P>[];                                    // drives the properties pane
  build(ctx: JointCtx, p: P): {
    host:  { add: SolidSpec[]; cut: SolidSpec[] };
    guest: { add: SolidSpec[]; cut: SolidSpec[]; extensions: Extension[] };
    derived: DerivedItem[];                                        // loose tenon, splines, dowels…
    footprint: { host: Region3D[]; guest: Region3D[] };            // for auto-stops (§7.6)
    dims: DimHint[];                                               // detail drawing dimensions [OUT-03]
  };
}
```

- **Contact context**: found by testing the two instances' oriented boxes for face pairs that are flush and facing each other (within `EPS`) with overlapping area. It holds the **joint frame** (origin at the corner of the contact region, `n` pointing into the host, `u`/`v` along the guest's W and T), the contact rectangle, both parts' sizes, their species and whether each is hard- or softwood (for the dovetail ratio), and the **tool inventory**.
- **Snapping to tool sizes** [JOIN-08]: `defaults` and parameter edits snap to the nearest entry in `data/tools.json` (chisels, straight bits, dado widths, Domino sizes, biscuits, dowels). A typed value that isn't a tool size is kept and marked "no matching tool".
- **Colliding tenons** [JOIN-10]: after every joint on a host is built, the worker checks each pair of tenon extensions for intersection inside the host. Each colliding pair is clipped by the plane that bisects the angle between their joint normals, offset by a 1/32″ (1 mm) gap.
- The **frame-and-panel generator** [JOIN-T22] is a *command*, not a joint type. From an opening or the outer size, it creates stiles, rails and a panel (as instances in a new assembly), joins them with mortise and tenon or cope-and-stick plus a panel groove, sizes the panel's expansion gap from the movement estimate [GRAIN-03] and optionally adds a raised-panel op [SHAPE-06]. It's then edited like any other set of parts. The trivet reuses it with six mitered frame members.
- **Hardware joints** [HW-02, JOIN-14] are joint types with `category: 'hardware'`. They add hardware instances (pocket screws, cam locks) and their bores, and those items appear in the hardware list.

### 7.6 Automatic stops at joints (SHAPE-08)

For each shaped edge, the worker collects the joint **footprints** on that part (the regions where a mating part sits against a face next to the edge). Wherever a footprint overlaps the edge, the edge is cut out of the cutter's range, plus the op's `clearance` (default 0). The resulting intervals become separate cutter sweeps. So a roundover on a leg's corner stops where the apron meets it.

---

## 8. Part creation and manipulation

### 8.1 Creating parts (SEL-01..07)

1. The toolbar's **Create** group sets the kind (board, panel, cylinder, solid) and the stock size from `data/stock.json`: board thicknesses, the panel's actual thicknesses, cylinder diameters, each with separate inch and metric lists [SEL-02, SEL-03].
2. **On pointer down**, the tool picks a creation plane:
   - If the pointer is over a part face, use that face's plane. The new part will sit **flush on the viewer's side** of the face [SEL-06, SEL-07].
   - Otherwise, in a standard view, use the plane through the UCS origin perpendicular to the line of sight [SEL-06].
   - Otherwise (iso or orbited view), use the standard plane most nearly facing the screen [SEL-07].
3. **Drag** a rectangle in that plane, with snapping (§8.4). Increments follow the slider step, and the dimensions show live [SEL-04]. Typing digits during the drag opens an inline `L, W` entry.
4. **Release**: the longer side becomes L (the grain direction), and the thickness extrudes toward the viewer [SEL-05]. For a cylinder, the drag's long axis becomes the cylinder axis and the length, and the diameter comes from the toolbar.
5. The part gets an auto-generated name ("Board 7") [PART-10] and the model's default material.

### 8.2 Move, stretch and rotate

- **Selection handles** (drawn in the overlay): a stretch arrow on each face [SEL-14], move arrows along the three axes plus plane squares [SEL-15], and rotation arcs about the part's own axes and the world axes [PART-11].
- **Stretch**: the opposite face stays fixed. The drag value is projected onto the face normal and clamped by `maxStretch` (§9.2). Propagation follows §6.3.
- **Move**: a single-axis or in-plane delta, clamped by `maxMove`, which stops flush at the obstacle's face [COLL-02, SEL-17].
- **Rotate**: angles snap to 15°, 30°, 45°, 60° and 90° [PART-11], clamped by `maxRotate`.
- **Exact entry**: typing digits during any drag opens the inline entry box [SEL-15].
- **Pressure fine control** [INPUT-20], when enabled: the drag delta is scaled by `0.25 + 0.75·p`, where *p* is the pen pressure normalized over the range 0.2–0.8.

### 8.3 Mirror and arrays

- **Mirror** [DUP-02]: pick a plane (a part face, the plane between two faces, or a world plane through a picked point). The command creates the reflected copy in the same link group (creating the group if needed). Joints between parts that are mirrored together, and that would still touch after mirroring, are offered for duplication in a confirm dialog [DUP-08].
- **Linear array** [DUP-05]: a count plus a spacing, or a count spread evenly between two picked points.
- **Polar array** [DUP-06]: an axis (world Z through a picked point, or a part axis) and a count, with copies evenly spaced over 360° or over an entered angle.

### 8.4 Snapping and inference (`snapping/`)

- **Candidates**, collected from evaluated geometry within 12 px of the pointer: vertices, edge midpoints, face centers, edges, faces, the UCS origin and the grid.
- **Inference**: alignment with other parts' faces along the X, Y and Z axes (dashed guide lines), plus parallel and perpendicular cues [SEL-16].
- **Priority**: vertex > midpoint > face center > alignment > edge > face > increment.
- **Increment snapping**: values snap to the model's slider step [SEL-18]. Holding **Shift** during a drag turns snapping off (R-3).

---

## 9. Collisions (COLL)

### 9.1 Detection

- **Broad phase**: an AABB tree over each instance's world bounding box, rebuilt incrementally. With 500 parts or fewer, a sweep-and-prune pass is also adequate.
- **Narrow phase**: the kernel intersects the two **evaluated** solids (after joinery), and the pair is an error if the result's volume is greater than `EPS³ × 1000`. Because the solids already include their joinery, a tenon sitting in its mortise doesn't count as an overlap, and faces that merely touch give zero volume [COLL-04].
- **Exclusions**: pairs listed in `allowOverlapWith` [COLL-08], hidden parts (still checked; hiding isn't an exemption) and parts in other assemblies (still checked).
- `checkModel` runs after every commit (debounced by 300 ms). Each overlapping pair becomes a problem, and the intersection mesh is drawn in red in the viewport [COLL-01, UI-04].

### 9.2 Prevention during drags

- **Box-like parts aligned with the axis** (the common case): the free distance is computed analytically. For each obstacle whose projection overlaps the moving set's projection on the plane perpendicular to the drag (excluding the `EPS` band where faces only touch), it's the gap between the facing faces along the drag direction.
- **General case** (rotated or curved parts, rotations): a bisection search over the drag parameter, using the narrow-phase test above. It runs 12 iterations, or 6 while the drag is still live with exact refinement on release.
- **Moving set**: the dragged part, its link-group copies [COLL-06] and the parts carried along by propagation (§6.3).
- **Parts already colliding** [COLL-05]: obstacles that overlap the moving set when the drag starts are left out until they separate.
- **Bypasses**: sketch mode [COLL-07] and typed values [COLL-03] skip prevention. Any intersection that results is flagged instead.
- The value returned is also used to **cap the MEAS slider range** [MEAS-05].

---

## 10. Rendering

### 10.1 Renderer and viewports

- **One** `WebGLRenderer` and **one** canvas fill the drawing panel. Viewports are drawn with `setViewport`/`setScissor`, so there's one GL context and shared geometry for every layout [UI-06].
- Each viewport has its own camera (orthographic by default [VIEW-01]) and a `viewKind`: `front | back | left | right | top | bottom | iso | free`.
- **Perspective** [VIEW-01]: each viewport also has a `perspective` flag and a viewing `distance` (model diameters: the visible model's bounding sphere). Only `iso` and `free` views honour the flag; standard views are always drawn orthographic, and turning perspective on in one switches it to Iso first. The frame's `unitsPerPx` still holds on the plane through the view center, and the eye sits `distance × diameter` behind that center. The field of view follows from both: `fov = 2·atan(halfHeight·unitsPerPx / eye)`. So:
  - zooming changes `unitsPerPx`, which narrows or widens the field of view while the eye stays put, and the perspective doesn't change;
  - changing the distance moves the eye but keeps `unitsPerPx`, so the center plane keeps its size on screen (a dolly zoom) and only the amount of perspective changes;
  - zoom to fit enlarges the orthographic fit by how much nearer the box's near corner is than the center (`perspectiveFitScale`, capped at 4×).
  Presets are *Close up* 1, *At the bench* 2.5 (default) and *Across the room* 5; `[` / `]` step by √2 between 0.75 and 10. The flag and distance survive layout changes and are saved with saved views (`camera.perspective`, `camera.distance`, both optional in the file format). Tools that cast a view ray onto a plane use `renderer.rayDir()`, which is the view direction in orthographic views and runs from the eye through the pixel in perspective. Drag handles still convert screen movement with the center plane's `unitsPerPx`, so a drag is exact at the view center and approximate nearer or farther away. Drawing sheets stay orthographic.
- **Linked viewports** [UI-12] share a single *drafting frame*: one world-units-per-pixel scale and one pan center in world coordinates. Each standard view projects that center onto its own two axes, so Front and Top share X, and Front and Right share Z. Zooming or panning any standard view updates the shared frame. The Iso view keeps its own camera, but zoom-to-fit applies to it too.
- Switching to a standard view animates the camera over 200 ms (slerped rotation, eased zoom) [VIEW-02].
- Orbiting a standard view or Iso [INPUT-04] turns it into `free`, which hides dimensions [DIM-02]. Picking a view from the view cube, the View menu or a key snaps it back.
- **Render on demand**: frames are drawn only when the scene, camera or overlay changes.
- **High-DPI** [NFR-11]: the pixel ratio is `devicePixelRatio`, capped at 2. Lines and text live in the SVG overlay, so they stay crisp.

### 10.2 Scene synchronization

`render/sceneSync.ts` keeps one `THREE.Mesh` and one `THREE.LineSegments` (for edges) per instance, keyed by instance ID:

- Placement memo changes → update the object's world matrix. Three.js flips face winding automatically when the matrix determinant is negative, which handles mirrored copies.
- Evaluation key changes → swap in the cached `BufferGeometry`. Instances with the same key share one geometry object.
- Material, opacity or visibility changes → update the material or flags.

With up to 500 meshes, that's about 1,000 draw calls, which fits easily on the baseline integrated or 4 GB GPU at 60 fps [NFR-01]. If profiling shows otherwise, linked copies can switch to `InstancedMesh`.

### 10.3 Materials and appearance

- **Flat mode**: `MeshStandardMaterial` in the species' representative color, with a slightly darker tint on end grain (from the tags). Paint uses the palette's hex color [MAT-05, MAT-07].
- **Texture mode**: CC0 grain textures, loaded lazily per species and cached by the service worker [NFR-05]. UVs come from the worker: box projection in the **part's local frame**, aligned with the grain axis, with end-grain faces mapped to the end-grain texture.
- **Opacity** [VIEW-05] = the part's override if it has one, otherwise the model's opacity. Transparent parts render in a second pass (depth writes off, sorted back to front). Edges are always drawn opaque so the outline stays readable.
- **Joint highlight** [JOIN-09]: when on, triangles tagged with a joint cutter are colored with the highlight color through a vertex-color attribute.
- **Sheet goods**: edges show a ply-stripe texture in texture mode. Edge banding is a thin extra solid in the blank [PART-03, MAT-03].

### 10.4 Picking and hover

- `three-mesh-bvh` accelerates raycasting. A hover pick runs on every `pointermove`, including pen hover with no buttons pressed, and must take under 1 ms [INPUT-11].
- The face under the pointer is identified from the triangle's tag, which maps to a named face (`T+`) or a joint face. Edges are picked by their screen-space distance (under 6 px) to the feature-edge segments.
- **Clicking through stacked parts** [SEL-20]: repeated clicks at the same spot step through the ray's hits.

### 10.5 Edges and X-ray

- The feature edges come from the worker. Silhouette edges of curved parts are computed per view in the drawing pipeline only. On screen, the dihedral-angle edges plus shading are enough [VIEW-11].
- **X-ray** [VIEW-07]: the edges are drawn twice, first with `depthFunc = GreaterDepth` and a dashed, dim material (the hidden lines), then normally. Faces are drawn at 15% opacity.

### 10.6 Overlay (SVG)

Each viewport has an absolutely positioned `<svg>` rendered by Solid, holding the dimensions, handles, snap markers, guides, the inline entry box and the prompts.

- Overlay elements subscribe to that viewport's camera signal and project their 3-D anchors to screen pixels, so Solid updates only the attributes that change [DIM-04].
- Text is drawn at a constant `dimTextSize` pixels. Dimension text is always horizontal or aligned to read from bottom to top, never upside down [DIM-10].

### 10.7 Exploded view (VIEW-06, R-6)

- Each instance's displacement is `Σ over assembly levels of k · (center(item) − center(parent))`, where `k` is the explode factor (a slider from 0 to 1.5).
- The displacement is applied as a render-only offset, so the model doesn't change.
- Exploded views can be saved [VIEW-08] and placed on drawing sheets [OUT-05].

### 10.8 Section plane (VIEW-09)

A section is **view state**, like the camera: it belongs to one viewport, isn't on the undo stack, and doesn't touch the model, the worker's mirror of it, collisions, the cut list or dimensions.

```ts
interface SectionPlane {
  normal: Vec3;            // world; points toward the side that is cut away (the arrow)
  point: Vec3;             // a point on the plane, world
  ref?: { instId: InstId; face: FaceName; offset: number }; // named face it follows; offset inward from it
  on: boolean;             // Shift+S turns it off without losing it
  scope?: InstId[];        // "Selected parts only"; all visible parts when absent
  ghost: boolean;          // "Show removed side"
  detached?: boolean;      // the face it followed is gone
}
```

- **Following the model**: after each commit, a plane with a `ref` is rebuilt from that face's current world plane, moved `offset` inward (against the face's outward normal), keeping its flip. Only named planar faces (`T+`, `L-`, …, §10.4) can be a reference; a pick on a curved or joint face gives a fixed plane through the picked point with the triangle's normal. If the reference instance or face is gone, `ref` is dropped, `detached` is set and the plane stays put; the badge then reads *fixed*. The plane follows the face as drawn, explode offset included.
- **Clipping**: each viewport is drawn in its own pass (§10.1), so the renderer sets the cut for that pass. Part materials and their edge-line materials share one `clippingPlanes` array, filled with the viewport's plane before its pass and emptied after (three.js keys its programs by plane count, so this switches between cached programs). The grid, handles and overlay use materials without clipping. With a `scope`, parts outside it are drawn with unclipped twins of their materials, made lazily and sharing textures and uniforms. X-ray's hidden-line pass is clipped too. The plane is applied after the explode offset (§10.7), in world space, so exploded views section correctly.
- **Caps** (R-8): the worker gains `sectionCaps(q: { plane, instIds, offsets }): Promise<Cap[]>`. For each instance it transforms the cached solid (with its explode offset) so the plane is z = 0, slices it with manifold's `slice`, and returns the polygons with holes, triangulated, plus their outlines. The renderer draws each cap as a flat mesh in the part's material colour and opacity (copied at each pass, so selection and X-ray show on it), pushed back by a polygon offset so its outline, and a part face lying on the plane, draw over it; and its outline as edges. Only parts whose box the plane crosses are sliced, and the worker keeps their solids by evaluation key for the next request. Caps are tagged with their instance, so tapping a cap picks that part. While the handle is dragged at most one request is in flight (like the collision queries, §9.2); a cap that lags a frame or two shows the hollow inside briefly, which is acceptable.
- **Ghost**: with `ghost` on, the edges of the cut-away side are drawn once more, clipped by the negated plane, with X-ray's dim dashed material.
- **Picking and snapping**: BVH hits on the removed side of the plane (for instances in scope) are skipped, so the first hit is the cap or what's behind. Snap candidates on the removed side are ignored; the cap outlines add their vertices and edges as candidates, so Measure can measure a wall's thickness on the cut.
- **The Section tool** (§11.4):
  - *Hover*: a translucent plane, sized to the hovered part's bounds, previews on the face under the pointer, with the arrow on the side facing the viewer. Prompt: *Pick a face to cut along, or choose a direction*.
  - *Tap*: places the plane on that face (`offset` 0, so nothing of that part is cut yet) and shows the **arrow handle** at the face's center; typing a number opens the inline entry box (§11.4) for the offset (positive = deeper into the part; for a plane across an axis, its position from the UCS origin, as the badge shows). Prompt: *Drag the arrow or type an offset; tap the arrow to flip; Shift + tap a face to move the plane there*.
  - *Drag the arrow*: moves the plane along its normal using the center plane's `unitsPerPx` and the pen's drag scale (INPUT-20). It snaps (within the snap radius, `SNAP_PX`) to the faces of visible parts parallel to the plane (normals within 0.5°), its own part's included, and to their mid-planes; Shift turns snapping off (R-3). Snapping to a face of another part keeps the original `ref`, with the new offset.
  - *Tap the arrow*: negates `normal`, keeping the plane where it is.
  - *Shift + tap a face*: moves the plane through the tapped point with the same normal; if that face is a named face parallel to the plane, it becomes the `ref`. With a plane placed, a plain tap does nothing, so a near miss of the arrow doesn't move the plane; Shift shows the preview.
  - *Enter, Esc or another tool*: ends the tool and keeps the cut. Esc before the first tap leaves any earlier cut as it was.
- **Other ways in**: the view cube's menu (§12.2) has a *Section* heading: **Cut along X / Y / Z** (UCS axes; the plane goes through the center of the selection's bounds, or of the visible model's, arrow toward the viewer), **Flip**, **Show removed side** and **Selected parts only** (check items), and **Remove**. The viewport's context menu on a face has **Section here**, which places the plane on that face and starts the tool. The View menu has **Section** (S) and **Section on/off** (Shift+S).
- **Badge**: a `SectionBadge` in the viewport's lower corner shows *Section · 3/8″ from Leg FL* (or *fixed*, or *off*). Tapping it starts the tool on this plane; its × removes the section; hovering it shows the plane for as long as the pointer stays.
- **Saved views**: `SavedView.section` stores the plane as it is, `ref` included; restoring a view restores its section into the viewport.
- **Later, section views on sheets** (OUT-05): `sections(q)` (§7.1) gains an optional plane. The worker cuts each solid with `trimByPlane`, runs hidden-line removal (§13.2) on what's left, and returns the cut regions as filled polygons tagged by instance, so the hatch can follow the part's grain and material. The hatch style is decided when that work starts.

---

## 11. Input

### 11.1 Pointer normalization (`input/pointer.ts`)

- The viewport handles **Pointer Events** only, with `setPointerCapture` on press.
- Buttons are read from `event.buttons`: 1 = left (pen tip), 2 = right (lower switch), 4 = middle (upper switch) [INPUT-12]. `pointerType` and `pressure` are passed on to the tools.
- **Jitter** [INPUT-13]: a press that moves less than the threshold (4 CSS px for a pen, 2 px for a mouse; adjustable in preferences) before release counts as a click.
- **Press-and-hold** [INPUT-14]: a pen tip held for 600 ms without moving past the threshold opens the context menu (in the views, on the view cube and in the parts tree).
- **No browser menu** [INPUT-06]: a document-level `contextmenu` listener in `Workbench` prevents the browser's menu everywhere except text fields and selected text. The canvas, the view cube and the parts tree open their own menus first.

### 11.2 Navigation controller (`input/navigation.ts`)

| Gesture | Action | Req |
|---|---|---|
| Middle-drag | Pan (moves the shared drafting frame in linked standard views) | INPUT-02 |
| Ctrl + middle-drag | Zoom about the press point: drag up = zoom out, down = zoom in | INPUT-03 |
| Ctrl+Shift + middle-drag | Perspective view: viewing distance, drag up = closer (stronger perspective). Orthographic view: zoom | INPUT-03, VIEW-01 |
| Alt + middle-drag | Orbit around the selection's center, or the model's center if nothing is selected | INPUT-04 |
| Middle button during a left drag | Pan, or zoom while Ctrl is down; no orbit | INPUT-23 |
| Wheel | Zoom toward the cursor | INPUT-05 |
| Right click | Context menu | INPUT-06 |

**Pen pressure** [INPUT-20]: with the preference on, the zoom and distance drags are scaled by `pressureScale(pressure)` (a quarter at a light touch up to all of it pressed firmly), as handle drags are. A pen hovering with a side switch down reports pressure 0 and drags at the normal rate.

**Navigating during a drag** [INPUT-23]: while one button is down, the browser reports another going down or up as a `pointermove`, so the controller follows `event.buttons`. (A driver that sends the side switch as a separate mouse gives a real `pointerdown`, handled the same way.) The view that moves is the one the drag started in. Each step of the pan or zoom, and of the wheel, is followed by a drag event at the pointer, so the tool keeps up. Tools therefore keep a drag's start in world coordinates, never in screen pixels.

**Browser defaults suppressed** [INPUT-07]: `mousedown` with button 1 (middle) → `preventDefault`, which stops autoscroll and paste. `contextmenu` → `preventDefault`. An Alt `keydown`/`keyup` that is part of a navigation gesture → `preventDefault`, which keeps Chrome's menu from taking focus on Windows. This needs testing in the installed PWA window (see plan task 0.6).

### 11.3 Keyboard map

| Key | Action |
|---|---|
| F / B / L / R / T / U / I | Front, Back, Left, Right, Top, Bottom (U = underside), Iso, when the viewport has focus [INPUT-09] |
| Z | Zoom to fit. Shift+Z = zoom to selection |
| P | Perspective on or off in the active view (a standard view turns to Iso) [VIEW-01] |
| [ / ] | Closer / farther in a perspective view [VIEW-01, INPUT-17] |
| S / Shift+S | Section tool / the active viewport's section off or on [VIEW-09] |
| Esc | Cancel the tool or clear the selection |
| Delete | Delete (with the linked "one / all" prompt) |
| Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z | Undo / redo |
| Ctrl+C / X / V | Copy / cut / paste |
| Ctrl+N / O / S / Shift+S | New window / open / save / save as |
| Digits during a drag | Inline exact entry |

A **recommended Intuos Express Key map** (for example Undo, Esc, Front, Top, Right, Iso, toggle dimensions, toggle opacity) is shipped as a reference card under Help [INPUT-17, LIB-03]. It suggests `[` and `]` in place of a key for anyone who uses perspective often.

### 11.4 Tools

Every tool implements one state-machine interface:

```ts
interface Tool {
  id: ToolId; cursor: string; prompt: Accessor<string>;              // status bar [UI-05]
  onHover?(e: ToolPointer): void;  onDown?(e): void;  onMove?(e): void;  onUp?(e): void;
  onKey?(e: KeyboardEvent): boolean;  onCancel?(): void;
  overlay?: Component;                                                // previews, guides
}
```

The tools are Select (the default, with handles), Create (one per kind), Move, Rotate, Mirror, Linear array, Polar array, Joint (one per joint type: pick the type, then the host, then the guest [JOIN-01]), Shape (one per op), Dimension, Measure [DIM-14], Set origin [MODEL-02] and Section [VIEW-09, §10.8].

**Pie menu** [INPUT-21]: a right-*drag* (a press with the lower switch, then a move past the threshold) opens an eight-way radial menu of the active tool group, and releasing in a sector picks it. A plain right *click* still opens the context menu.

---

## 12. User interface (SolidJS)

### 12.1 Shell

The shell is a CSS grid: menu bar / toolbar / [parts tree | viewports | properties] / problems drawer / status bar [UI-01]. Splitters between the panes are draggable, and their sizes are saved in preferences [UI-07]. The theme uses dark blue, gray and white CSS custom properties [UI-09].

### 12.2 Components

| Component | Notes | Req |
|---|---|---|
| `MenuBar` | Custom drop-down menus with keyboard navigation | UI-02 |
| `Toolbar` | Zoom to fit and layout, Create with stock drop-down, tool groups; 32 px or larger targets; tooltips | UI-03, UI-08, LIB-03 |
| `Viewports`, `ViewCube` | The drawing area. Each viewport's cube shows its orientation and picks a view by face; right click (pen: hold) opens the views, Perspective with its viewing distances, the section commands, and the saved views, in the context menu's look. `SectionBadge` sits in a viewport's corner while it has a section | UI-06, VIEW-01..03, VIEW-08, VIEW-09 |
| `ContextMenu` | Part or empty-space actions; or a list of its own (the view cube's, the parts tree's): registered actions by ID mixed with its own commands, headings and checked entries | INPUT-06, INPUT-14 |
| `PartsTree` | Assemblies → instances → joints and shaping ops; drag to regroup; visibility, lock and isolate toggles; linked-copy badge "1 of 4". Right click, or a pen held still (600 ms), opens a menu for the row's kind (part, assembly, joint, shaping op, or empty space), built from `data-item` attributes on the rows; it acts on the selection, or on the row alone when it wasn't selected | UI-01, DUP-10, VIEW-10, INPUT-06, INPUT-14 |
| `PropertiesPane` | Switches on selection context: part / joint / shaping op / assembly / dimension / multi-selection / model | PROP-01..08 |
| `Accordion` | Joint and shaping sections inside the part properties | PROP-01 |
| `MeasureInput` | Text box + up/down arrows, slider below; preview and commit; ranges; quick picks | MEAS-01..10 |
| `ProblemsDrawer` | Grouped problems with a count badge; click to select and frame | UI-04 |
| `StatusBar` | Tool prompt, cursor coordinates (UCS), selection count, sketch-mode indicator | UI-05, COLL-07 |
| Dialogs | Delete one/all, confirm joint duplication, crash recovery, unsaved changes, file errors | DUP-07, DUP-08, FILE-08 |
| `SheetEditor` | Drawing-sheet layout: place, scale and move views; title block | OUT-01 |
| `CutListView`, `RoughListView`, `HardwareList`, `CuttingDiagramView` | Tables with CSV export and printing | OUT-10..13, HW-03 |
| `PaletteManager` | Create, edit, import and export palettes; the Sherwin-Williams palette can be hidden | MAT-08, MAT-13, MAT-14 |

### 12.3 MeasureInput behavior

- **Text box**: parsed on Enter or blur, reverted with Escape, red underline on invalid input. A mouse wheel over it steps by the arrow step [MEAS-06, MEAS-09].
- **Arrows**: each click steps by the arrow step (1/16″ or 1 mm), Shift-click by 10×. Holding repeats, starting after 400 ms and speeding up to 20 steps per second [MEAS-07].
- **Slider** (directly below): snaps to the slider-step stops. Uses pointer capture, so it works with the pen. Dragging previews the change, and release commits it as a single undo step [MEAS-08].
- **Range** [MEAS-05]: `min = 0`, `max = min(collisionLimit, max(fixedMax(field), 1.5 × value))`. The fixed maximums are thickness 4″ / 100 mm and length or width 96″ / 1500 mm. A typed value outside the range is accepted, and the range expands to include it.
- **Quick picks**: thickness fields have a drop-down of stock sizes [MEAS-10].

---

## 13. Dimensions and drawings

### 13.1 Auto dimensions (`dims/`)

Auto dimensions are generated per standard view and per drawing view [DIM-01, DIM-02]:

1. **Part sizes**: the L, W and T values that lie in the view plane, shown once for each group of linked copies (on the first copy), and once per span: parts of the same size in the same place along the axis share one dimension. They're drawn outside the assembly, below it (across the view) and to its right (up the view), with extension lines from the part.
2. **Overall**: the model's extents along the view's two axes, on the same sides and outermost. It's left out where a part's size already spans the whole assembly.
3. **Gaps and offsets**: for each pair of neighboring parallel faces along an axis that faces each other across empty space (leg set-back, shelf spacing). Chains of equal spacings are merged into one "N × spacing" label.
4. **Joint dimensions**: only in detail views, from the joint modules' `dims` hints [OUT-03]. They use the joinery precision [MODEL-06].

**Stable keys**: `kind:instId|defId:axis:view[:feature]`. A stored override (offset or deleted) [DIM-03, DIM-07] is applied by key, and "Restore auto dimensions" removes the overrides for a part or view [DIM-08].

**Clutter avoidance** [DIM-13]: each side's dimensions are nested in rows, shortest first: each goes one row beyond every shorter one it overlaps along its axis, so shorter dimensions are always nearer the assembly than longer ones over them (of equal lengths, an overall goes outside). Rows are spaced 1.5× the text height, and a short dimension counts as at least a label wide so neighbours' values don't collide. A user-placed offset (dragging) takes precedence. Zoom to fit leaves room round the model for its dimensions in the standard views (on every side, as the linked views share one center; the model keeps at least 65% of the viewport).

**Driving dimensions** [DIM-09, PARAM-04]: each auto dimension records the parameter path it measures (`{inst, param: 'L'}` or `{gap: [instA.face, instB.face]}`). Double-clicking opens `MeasureInput` inline. Committing runs `part.stretch` (which propagates as in §6.3) or a move that sets the gap. Typed values skip collision prevention [COLL-03].

### 13.2 Drawing geometry (hidden-line removal)

The worker builds 2-D line work for a view direction and scope:

1. Collect the **feature edges** (dihedral angle > 20°) of every instance in scope, transformed to world space.
2. Add the **silhouette edges** for that view direction (edges where one adjacent triangle faces the viewer and the other faces away). These matter for cylinders and turned parts.
3. Split every edge at its intersections with the projected edges of other parts. Then test each piece's midpoint for visibility with a ray cast toward the viewer against a BVH of the scope's triangles (with an `EPS` offset), and mark the piece visible or hidden.
4. Merge pieces that line up end to end, and return polylines tagged `visible` or `hidden`, plus face-region polygons for optional fills.

The result is exact for planar faces, which covers almost all of the geometry. Curves are as accurate as the faceting (§7.3), which is well below what a plotter can show.

### 13.3 Sheets, print and export

- Sheets render to **SVG** in paper units, with `viewBox` in inches or millimeters so 1:1 prints are true to scale [OUT-04]. A sheet contains:
  - the views (visible lines solid, hidden lines dashed as an option)
  - the dimensions (the same generator, laid out in paper space)
  - a title block (project, sheet, scale, date, units) [OUT-02]
  - a parts table.
- **Print / PDF**: a print route renders the chosen sheets one per page with CSS `@page { size: … }`, and the user prints or saves to PDF from Chrome's dialog. **1:1 templates** larger than the paper are tiled across pages with overlap marks [OUT-04].
- **SVG export**: the sheet SVG, or the outline of a single part face [OUT-20].
- **DXF export**: a small writer for DXF R12 ASCII (LINE, LWPOLYLINE, ARC, TEXT, layers `VISIBLE`, `HIDDEN`, `DIM`). The units are written to the `$INSUNITS` header [OUT-20].

### 13.4 Default sheet set (OUT-01)

When `model.sheets === null`, the default sheets are:

1. **Overall**: Front, Top and Right at a fitted standard scale, plus Iso, the title block and the parts table.
2. **One sheet per assembly** with more than one part: the assembly's three views plus Iso, and an exploded Iso if the assembly has joints.
3. **Detail sheets**: one view block per unique definition, showing the three views of the part with its joinery dimensions, packed several to a sheet [OUT-03].

Standard scales are 1:1, 1:2, 1:4, 1:8, 1:12 and 1:16 for inch models, and 1:1, 1:2, 1:5, 1:10 and 1:20 for metric.

---

## 14. Shop outputs

### 14.1 Cut list (OUT-11)

- **Rows**: instances are grouped by evaluation key (linked copies with identical joinery → one row with a quantity [DUP-12]). Each row has the label, name, quantity, overall L × W × T [§5.4], material, grain note and notes.
- **Derived items** from joints (loose tenons, splines, dowels, biscuits) are added as their own rows [JOIN-13].
- **Glued-up panels** [GRAIN-05] show as one row for the panel, with indented rows for the individual boards (width ÷ N, plus a 1/4″ jointing allowance per board).
- **CSV export** uses UTF-8 and quotes per RFC 4180. Lengths are formatted in the model's display format, with an extra decimal column for spreadsheets.

### 14.2 Rough lumber list, board feet and weight

- **Rough size** [OUT-12]: length + the length allowance (default 4″), width + the width allowance (default 1/2″), and the nominal thickness from R-5. A part's own allowances take precedence [PART-14].
- **Board feet** [OUT-13] = nominal T (in) × rough W (in) × rough L (in) / 144, totaled by species and with the waste factor applied. Metric models also show m³.
- **Sheet goods**: area per material, and a sheet count from the cutting-diagram result (or the area estimate before that exists).
- **Weight** [MAT-11] = Σ volume × density (`species.json`, at 12% moisture content), for wood and non-wood parts. Hardware has a nominal weight.

### 14.3 Cutting diagrams (OUT-10, Phase 4)

- **Input**: the stock inventory, by species and thickness. Boards are lengths (with optional widths), and sheets are length × width. The kerf width is a setting (default 1/8″ or 3 mm).
- **Solid lumber**: parts are first grouped by species and nominal thickness. Narrow boards are packed by **first-fit decreasing** on rough length. Wide boards use **guillotine 2-D packing** (best-area-fit with splitting along the shorter leftover). Parts are never rotated against the grain.
- **Sheets**: guillotine packing with a choice of rip-first or crosscut-first. Rotation is allowed only for materials with no grain (MDF, melamine) or when a part is marked "grain doesn't matter".
- **Output**: SVG diagrams per board or sheet, with part labels, plus an "extra stock needed" list when the inventory runs short.

### 14.4 Wood movement and warnings (GRAIN, Phase 4)

- **Movement** = width × coefficient (tangential, or radial for quartersawn stock; from `species.json`, USDA Wood Handbook values) × ΔMC, where ΔMC comes from the model's humidity range [GRAIN-03].
- **Cross-grain warnings** [GRAIN-02] are rules over joints (all are warnings only):
  - long-grain-to-cross-grain glue contact wider than 3″ (75 mm)
  - a panel in a groove with an expansion gap smaller than the estimated movement
  - a solid top glued along its width.

---

## 15. Persistence

### 15.1 Files (File System Access API)

- **Open**: `showOpenFilePicker({ types: [{ description: 'Emmenwood Designer model', accept: { 'application/vnd.emmenwood.mnwd+json': ['.mnwd'] } }] })`.
- **Reading**: if the first two bytes are the gzip signature (`1F 8B`), the file is decompressed with `DecompressionStream('gzip')`. The JSON is parsed, checked with **Valibot** against the schema for its version, migrated step by step (`migrations/vN_to_vN+1.ts`), and only then loaded [FILE-09].
- **Bad files**: any failure leaves the current window's model untouched and shows the error [NFR-22]. A file newer than the app is refused with a clear message [FILE-09].
- **Save**: `handle.createWritable()` → write → `close()`. Chrome writes to a temporary swap file and replaces the original on close, so saves are atomic [NFR-21].
- **Changed on disk** [FILE-12]: before saving, compare the file's current `lastModified` with the value recorded when it was opened or last saved. If they differ, ask before overwriting.
- **Unsaved changes** [FILE-05]: a dirty flag drives the title (`• Model name`) and a `beforeunload` prompt.

### 15.2 Windows and launching (FILE-11, FILE-07)

- **One model per window.** "New" and "Open" use the current window if it holds an empty, unchanged model. Otherwise they open a new window with `window.open('/?session=…')`.
- **Passing a file to a new window**: the `FileSystemFileHandle` is put in IndexedDB under a one-time token in the URL, and the new window reads it.
- **File handling**: the manifest declares `file_handlers` for `.mnwd` and `launch_handler: { client_mode: 'navigate-new' }`, so each opened file gets its own window. `window.launchQueue` delivers the handle [FILE-07].
- **Copy/paste between windows** uses the system clipboard (§6.2).

### 15.3 Autosave and recovery (FILE-08, NFR-20)

- Each window holds a **Web Lock** named `session:<id>` for as long as it's open.
- When the model is dirty, it's autosaved to OPFS at `autosave/<sessionId>.json` every 30 s, on `visibilitychange` to hidden, and before a large command (such as paste or delete-all). A small metadata record (title, time, original file handle) goes in IndexedDB.
- **On startup**, any autosaves whose session lock isn't held belong to crashed or killed windows. The app offers to recover them (into new windows) or discard them.
- After an explicit save, the session's autosave is deleted.

### 15.4 IndexedDB stores

| Store | Contents | Req |
|---|---|---|
| `recent` | File handles, names, thumbnails, last-opened time (20 most recent) | FILE-06 |
| `prefs` | User preferences (theme, panel sizes, step defaults, jitter, pressure, new-model units) | HIST-05 |
| `palettes` | User palettes, plus the Sherwin-Williams palette's visibility flag | MAT-13, MAT-14 |
| `library` | Saved assemblies (as clipboard-format JSON) and joint presets | ORG-03, LIB-02, JOIN-11 |
| `handoff` | One-time file handles for new windows | FILE-11 |

Library and palette items can be exported and imported as JSON files [HIST-06].

---

## 16. Data files (`src/data/`)

| File | Contents | Source |
|---|---|---|
| `species.json` | id, name, hardwood/softwood, flat color, texture IDs, density, Janka hardness, tangential and radial coefficients | USDA Forest Products Lab *Wood Handbook* (public domain) |
| `sheet-materials.json` | Baltic birch, veneer plywood, MDF, melamine, hardboard: actual thicknesses, density, grain flag | Common supplier specifications |
| `nonwood.json` | Ceramic tile, glass, steel, brass: density, color | — |
| `stock.json` | Toolbar thickness and diameter lists (inch and metric), nominal thickness list | Requirements SEL-02, SEL-03 |
| `tools.json` | Chisels, straight bits, router-bit profiles (roundover, chamfer, cove, ogee, bead, raised panel), dado widths, Domino sizes, biscuits, dowels | Generic manufacturer size ranges [JOIN-08] |
| `palettes/sherwin-williams.json` | number, name, hex (approximate), labeled "approximate" | Compiled once from public color listings. It's its own lazily loaded chunk, and the build flag `VITE_INCLUDE_SW=false` leaves it out [MAT-14] |

Species and materials are maintained in the code [MAT-06].

---

## 17. PWA, deployment and security

- **Service worker** (`vite-plugin-pwa`, `registerType: 'prompt'`): precaches the app shell, JS, CSS and the manifold WASM. Textures and the Sherwin-Williams palette are cached when first used. When a new version is waiting, a toast offers "Reload to update" [ARCH-07].
- **Manifest**: name, icons, `display: standalone`, theme colors, `file_handlers`, `launch_handler`.
- **Wrangler** (`wrangler.jsonc`): an assets-only Worker (no script) with `assets.directory = ./dist`, `not_found_handling = "single-page-application"`, and a custom-domain route for `designer.emmenwood.com` [DEV-03, ARCH-02].
- **Headers** (`public/_headers`):
  - `Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`. `wasm-unsafe-eval` is needed to compile the manifold WASM [NFR-31].
  - Long-lived immutable caching for hashed assets, and `no-cache` for `index.html` and `sw.js`.
- **No telemetry and no outbound requests** [NFR-32, NFR-30].

---

## 18. Performance budgets (NFR)

| Budget | Target | How it's met |
|---|---|---|
| Pan/zoom/orbit, 500 parts | 60 fps | Static geometry, on-demand rendering, shared geometries; no per-frame work in Solid |
| Edit one part + its joints (+ propagation) | < 100 ms | Worker evaluation, cache by key, analytic collision for box-like parts |
| Collision during drags | ≥ 30 fps | Analytic free distance; bisection only for rotated parts; results limited to one per frame |
| Hover pick | < 1 ms | BVH per geometry |
| Open a 500-part file | < 2 s | Parallel evaluation in the worker, with cached keys reused across linked copies; geometry streamed to the renderer as it arrives |
| Initial download | < 3 MB gzip, not counting the WASM | Code-split outputs and sheets; lazy textures and palettes |

Every phase measures against these budgets using a synthetic 500-part benchmark file (`tests/fixtures/bench-500.mnwd`).

**Measured at v1.0.0** (`E2E_GPU=1 mise run e2e`, `e2e/performance.spec.ts`; Intel HD Graphics 630, Linux, Chrome, 1280 × 720, quad layout):

| Budget | Target | Measured | |
|---|---|---|---|
| Orbit the 3-D view, 500 parts | 60 fps | 59–60 fps idle; 55 fps with the edited part's overlaps shown | met at rest |
| Edit one part's length | < 100 ms | 110–160 ms to the redrawn frame (command 8–10 ms, worker 6–9 ms) | **not met** |
| Open a 500-part file | < 2 s | 0.65 s | met |

The release pass brought the edit from 446 ms and the orbit from 6 fps. The changes:

- Dimensions and limits:
  - Overlays reuse their projection and lay out again only when their camera moves.
  - Automatic dimensions find neighbours from sorted boxes, not by testing every pair.
  - Collision boxes are cached per model state.
  - The properties' limits are worked out once the model has been still for 250 ms.
- Rendering and lists:
  - Only viewports whose camera moved are drawn again.
  - The problems list keeps its rows, and the parts tree indexes joints once per change, not in every row.
- Commands and the worker:
  - Patches and the evaluation go to the worker together.
  - The stretch command plans from a snapshot, not a copy of the whole model.

The edit's remaining time is the interface catching up: three dimensioned views, the tree,
the properties panel and Solid's own scheduling, at 5–20 ms each. Reaching 100 ms needs
dimensions worked out off the main thread, or for only the views that changed.

---

## 19. Testing strategy

| Level | Tooling | What it covers |
|---|---|---|
| Unit | `bun test` | Parsing and formatting (table-driven), Immer commands and undo, link-group math, propagation (§6.3) graphs, joint defaults and tool snapping, auto-dimension keys, rough list and board feet, cutting-diagram packing |
| Geometry | `bun test` + manifold-3d (it runs under Bun) | Each joint and shaping op: volume, bounding box, being a valid closed solid, no unintended collision with its partner; mirrored-copy equality; failure containment |
| Golden | `bun test` + fixtures | The reference projects (§1.4 of the requirements): expected cut-list rows, overall size, part count, problem count = 0 |
| Migration | `bun test` | Every `formatVersion` fixture opens and migrates [NFR-54] |
| End-to-end | Playwright (Chromium) | Create, stretch, join, save/open (persistence behind an injected in-memory file system, since the native pickers can't be automated); pen input through CDP `Input.dispatchMouseEvent` with `pointerType: 'pen'` |
| Performance | Playwright + the benchmark fixture | Frame time while orbiting, edit latency, open time compared with §18 |

**CI** [DEV-05]: `.github/workflows/ci.yml` runs `mise run check` (lint, type-check, unit, geometry and golden tests), the production build and the Playwright suite against it, on every push to `main` and every pull request. Tools come from `mise.toml`, so CI and local runs use the same versions. In CI, Playwright allows no `test.only`, retries a failing test once and annotates failures on the commit. A version tag (`v*`) also deploys: after the checks pass, a second job runs `mise run deploy` with the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets, in a `production` environment. Locally, `mise run check` and `mise run e2e` run the same steps.
