# Architecture decision records

Each record captures one significant choice: its context, the decision, the evidence behind it and what follows from it [DEV-08]. A record is never rewritten after it's accepted. A later record **supersedes** it and links back.

| # | Title | Status |
|---|---|---|
| [0001](0001-geometry-engine.md) | Geometry engine: manifold-3d with a cutter model | Accepted |
| [0002](0002-file-format.md) | File format: versioned JSON, optionally gzip | Accepted |
| [0003](0003-renderer-and-viewports.md) | Renderer: one Three.js canvas with scissored orthographic viewports | Accepted |
| [0004](0004-state.md) | State: immutable model, Immer patches, Solid memos | Accepted |

The Phase 0 measurements quoted in these records came from Linux on an Intel Core i7-7700 with HD Graphics 630, using Chrome headless on the real GPU (`E2E_GPU=1 mise run e2e`). The [exit criteria](../implementation-plan.md) that need the user's Windows machine and Intuos tablet are listed in each record under **To verify**.

## Template

```markdown
# NNNN. Title

- **Status:** Proposed | Accepted | Superseded by NNNN
- **Date:** YYYY-MM-DD
- **Requirements:** IDs

## Context
## Decision
## Evidence
## Consequences
## Alternatives considered
## To verify
```
