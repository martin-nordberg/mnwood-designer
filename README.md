# mnwood-designer

Emmenwood Designer: browser-based parametric 3-D design for traditional woodworking and
cabinetmaking. It runs at [designer.emmenwood.com](https://designer.emmenwood.com) and installs
as an offline app (PWA). Models stay on the device; nothing is sent anywhere.

- Concept: [`docs/concept.md`](docs/concept.md)
- Requirements: [`docs/requirements.md`](docs/requirements.md)
- Design: [`docs/design.md`](docs/design.md)
- Implementation plan and requirement trace: [`docs/implementation-plan.md`](docs/implementation-plan.md)
- Architecture decisions: [`docs/adr/`](docs/adr/README.md)

## What it does (v1)

- **Parts:** boards, sheet goods, dowels and cylinders, solids, hardware from a catalog, and
  turned, shaped (profile) and bent-laminated parts. Every part is sized by its length, width and
  thickness, with grain direction and material.
- **Joinery:** 28 joint types (mortise and tenon, dovetails, box joints, dados, grooves, dowels,
  biscuits, pocket screws, knock-down hardware and more), parametric, and cut into the parts.
- **Shaping:** edge profiles, chamfers, tapers, arcs, holes and hole rows. Edges can be eased
  across the whole model.
- **Organising:** assemblies, linked copies (mirrored and arrayed), parameters and expressions,
  and frame-and-panel construction.
- **Checks:** collision limits while dragging, overlap detection, joint validity, and grain
  warnings (cross-grain glue joints, panel gaps too small for seasonal movement).
- **Outputs:**
  - a cut list and a rough-lumber list with waste and the board feet to buy;
  - cutting diagrams for boards and sheets;
  - an estimated weight;
  - drawing sheets with dimensioned views and notes, exported as PDF, SVG and DXF;
  - PNG images of a view.
- **Views:** quad or single layouts with a view cube, saved views, exploded views, x-ray,
  hidden lines and grain arrows. Automatic dimensions double as editable handles.
- **Input:** designed for a Wacom pen (pie menus, pressure for fine steps, ExpressKey maps) and
  just as usable with a mouse and keyboard. Help → _Shortcuts and pen reference_ lists every key.

## Development

Tools are pinned in `mise.toml`. With [mise](https://mise.jdx.dev) installed:

```sh
mise install        # bun, node, wrangler, gh
mise run install    # bun install
mise run dev        # dev server
mise run check      # lint, type-check, unit and geometry tests
mise run build      # type-check and build into dist/
mise run e2e        # build, then the Playwright suite against the production build
mise run deploy     # build, then deploy to designer.emmenwood.com
```

`mise run e2e` uses headless Chrome's software renderer. Set `E2E_GPU=1` to use the machine's
GPU. `e2e/performance.spec.ts` opens the 500-part benchmark, edits one part and orbits, and
logs the timings; judge the budgets (design §18) on real hardware with `E2E_GPU=1`.

### Fixtures

The reference projects in `tests/fixtures/` are golden tests: their cut lists, rough lists,
cutting diagrams, drawings and warnings are checked in `tests/reference/`. Regenerate them only
when a change in output is intended, then review the diff:

```sh
bun --conditions=browser scripts/make-fixtures.ts            # cabinet, bread box, trivet
bun scripts/make-bench.ts                                    # bench-500 (performance)
```

`tests/fixtures/migrations/v1.mnwd` is a format-version-1 file that uses every feature the
format can store. Every saved file must keep opening, so it is frozen from v1.0.0 on: never
regenerate it. A new format version gets its own fixture next to it, along with a migration
(see `scripts/make-migration-fixture.ts`).

Phase 0 spike pages: `/?spike=geometry`, `/?spike=viewport`, `/?spike=bench`, `/?spike=file`.

### CI and releases

`.github/workflows/ci.yml` runs lint, type-check, the unit tests, the build and the Playwright
suite on every push to `main` and every pull request. A `v*` tag also deploys to Cloudflare. That
needs two repository secrets, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, in a
`production` environment.

Releases are numbered by the local time they are cut, `YY.MM.DD.HH.mm` (`26.12.26.13.18`).
`mise run release` stamps that version into `src/app/version.ts` and `package.json`, commits it
and tags `v26.12.26.13.18`; then push `main` and the tag, and `mise run deploy`. The first
release, `v1.0.0`, came before this scheme.

## License

Apache-2.0. See [`LICENSE`](LICENSE).
