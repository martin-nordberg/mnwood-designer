# 0001. Geometry engine: manifold-3d with a cutter model

- **Status:** Accepted
- **Date:** 2026-12-23
- **Requirements:** ARCH-10, ARCH-11, ARCH-12, SHAPE-01..10, JOIN-01..10, NFR-02..04, NFR-23
- **Design:** [design.md §7](../design.md)

## Context

Every part is a blank (a box, cylinder, extruded outline or turned profile) changed by joints and shaping: tenons added, mortises and dadoes cut, edges rounded, faces tapered. Woodworking puts the hard cases first. An apron flush with the leg's outside face makes **coplanar faces** in every leg-to-apron joint, and two aprons meeting in one leg make tenons that collide. The engine must stay correct in those cases, stay fast enough to re-evaluate a part and its partners while a drag is in progress (under 100 ms), run in the browser, and use a license compatible with Apache-2.0 (DEV-06).

Q-ARCH-2 offered three options: (a) meshes with manifold-3d, (b) OpenCascade.js, a B-rep kernel with native fillets and STEP export but 10 MB or more of WASM, slower and LGPL, and (c) three-bvh-csg, which is simple but less robust. The requirements chose (a). Phase 0 had to confirm that it holds up.

## Decision

1. **manifold-3d 4.x** (WASM, Apache-2.0) runs in a **dedicated geometry worker per window**, reached through **Comlink**. Typed arrays are transferred, not copied.
2. Everything else talks to it through the narrow **`Kernel` interface** in `src/geometry/kernel/interface.ts`, so the engine stays swappable. Only `src/geometry/kernel/manifold.ts` imports manifold-3d.
3. **Cutter model.** Parts are built in their local frame by the §7.3 pipeline:
   - blank
   - plus joint additions (tenons, tongues), unioned in
   - taper, as `trimByPlane` half-spaces
   - shaping cutters, each the negative of the router-bit profile swept along the edge (a roundover is the square minus the quarter circle)
   - minus every joint cut (mortises, dadoes and so on), in **one batched subtract**
4. **Colliding tenons** are mitered apart with `trimByPlane` on the bisecting plane, leaving a 1/32″ gap (JOIN-10).
5. **Provenance tags.** Each primitive is re-marked with `asOriginal()`, and its original ID is mapped to a tag (blank face, tenon *n*, mortise *n*, cutter *n*). After the booleans, `runOriginalID` gives a tag for every triangle. Tags drive face picking, the joint highlight and UVs.
6. **Evaluation keys.** Each instance gets a 64-bit FNV-1a hash of everything that shapes it **in its local frame**: the definition, plus each joint's resolved parameters and contact region. Evaluated meshes are cached by key. Linked copies, mirrored ones included, share one mesh, because the renderer applies the mirror.
7. **Explicit memory.** WASM objects are freed through an arena (`own()` then `dispose(...)` in `finally`). Nothing relies on the garbage collector.

## Evidence

Phase 0 spikes (`src/geometry/spike/legCorner.ts` and `src/spike/bench/`) produced these results.

**Leg corner.** The spike builds a 1-3/4″ leg with a two-face taper and a stopped roundover, plus two flush aprons with haunched tenons that collide inside the leg and are mitered apart. Every check passes in Bun and in Chrome (`?spike=geometry`):

| Check | Result |
|---|---|
| All three solids valid and closed | `status() === "NoError"` |
| Overlap at the coplanar flush faces | 0 to 3.5 × 10⁻¹⁸ in³ (exact contact, no slivers) |
| Leg volume vs analytic (taper − roundover − mortises) | Equal to 10⁻⁶ in³ |
| Tags after union, subtract and trimByPlane | Blank, both mortises and roundover present on the leg; blank and tenon on the apron |
| Roundover faceting, 32 segments per circle at r = 1/4″ | Chord error 0.0012″, under the 0.002″ budget (§7.3) |

| Timing | Bun | Chrome worker |
|---|---|---|
| WASM load and init | n/a | 47 ms (602 KB, precached by the service worker) |
| Leg corner: aprons + leg | 11 ms | 25 ms (first run, cold JIT) |

**bench-500.** 500 boards with 288 mortise-and-tenon joints, tapers and roundovers. These are worker times:

| Case | Time |
|---|---|
| Whole model, no cache: 500 evaluations | 370 to 390 ms |
| Whole model, key cache: 22 distinct solids | 76 to 93 ms |
| Edit one apron (made unique and widened): apron plus a new leg key | 0.2 to 0.3 ms |

The mirrored legs of each table produce one key and one mesh, as §7.4 predicted.

## Consequences

- Fillets and chamfers are approximated by faceted cutters. Faceting is uniform across the model, so linked copies stay identical. STEP export (B-rep) is out of reach without another kernel. That's acceptable, because the outputs are drawings, cut lists and meshes.
- The interface grew from design §7.2 in small ways:
  - `union` takes an array.
  - `subtract` takes an array of cutters (the batched subtract).
  - `trimByPlane`, `translate`, `isValid` and `isEmpty` were added.
  - `revolve` and `sweep` will be added when turned and bent parts arrive (Phase 3).
- Contact regions in evaluation keys are rounded to 10⁻⁶ before hashing, so floating-point noise doesn't defeat the cache.
- Bun loads manifold's WASM directly, so geometry is unit-tested without a browser.

## Alternatives considered

- **OpenCascade.js**: exact B-rep, native fillets and STEP, but 10 MB or more of WASM, slower booleans, a harder API, and LGPL.
- **three-bvh-csg**: small and fast, but results aren't guaranteed manifold, and coplanar faces are its weak spot. Those faces are this domain's most common case.
- **JSCAD (pure JS)**: slower booleans and less robust on coplanar input.

## To verify

- Nothing machine-specific. The timings above have at least a 10× margin against the 100 ms edit budget.
