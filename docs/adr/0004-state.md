# 0004. State: immutable model, Immer patches, Solid memos

- **Status:** Accepted
- **Date:** 2026-12-23
- **Requirements:** ARCH-04, ARCH-12, HIST-01..04, PARAM-*, NFR-02
- **Design:** [design.md §6](../design.md)

## Context

The app needs undo with at least 200 levels (HIST-01) and drags that preview live but undo as one step (HIST-02). A geometry worker must stay in sync with the main thread (ADR 0001). The UI must stay fine-grained, so editing one part doesn't re-render 500. SolidJS 2 is the UI framework (ARCH-04). Its stores are mutable and draft-first, which doesn't fit undo by patches out of the box.

## Decision

1. The **document model is one immutable value** per window, held in a Solid signal.
2. **Every change is a command** run through Immer's `produceWithPatches`. The resulting `{ label, patches, inversePatches }` goes on the undo stack. The same patches are sent to the worker, which keeps a mirror of the model.
3. **Drags** run as transactions (`beginPreview`, then `preview` as many times as needed, then `commit` or `cancel`). Only the net change reaches the undo stack.
4. The **UI reads through Solid memos selected by ID**, such as `instance(id)` and `resolvedPlacement(id)`. Immer keeps unchanged subtrees by reference, and memos compare by reference, so only the memos of changed parts re-run.
5. **UI-only state** (selection, hover, tool, cameras, layout) lives in separate Solid stores and is never part of undo.
6. **Tests that use Solid's reactivity** run with Bun's `--conditions=browser`. Without it, Bun resolves `solid-js` to its non-reactive server build. The `test` and `check` Mise tasks set this.

## Evidence

From `tests/model/state-spike.test.ts`, on bench-500:

| Check | Result |
|---|---|
| Moving one apron | 1 patch |
| Unchanged instances | 499 of 500 keep their identity; `definitions` is the same object |
| `produceWithPatches` | 6.5 ms, first call including JIT warm-up; well under the drag budget |
| Inverse patches | Restore an equal model (undo) |
| Per-instance memo watchers after one edit | 1 change of 500 |

The worker side of the pipeline was measured in ADR 0001: an edit plus re-evaluation takes under 1 ms there.

## Consequences

- Commands are plain functions over Immer drafts. They're easy to unit-test without a UI.
- Patches give the undo stack, the worker sync and later the autosave journal from one source.
- Immer deep-freezes what it produces (by default, in every build), so accidental mutation fails loudly. `setAutoFreeze(false)` is the escape hatch if profiling ever shows a cost.
- Solid stores aren't used for the document. They're used only for UI state.

## Alternatives considered

- **Solid 2 stores for the model**: fine-grained by design, but undo and worker sync would need a parallel change log. Draft-first semantics would also mix with command logic.
- **Undo by snapshots**: simple, but 200 full snapshots of a large model cost memory, and snapshots don't give the worker a diff.
- **An event-sourced command log** (replay from the start): heavier, and replay time grows with history.

## To verify

- Nothing machine-specific. The first real use is Phase 1 (commands, undo and drag transactions).
