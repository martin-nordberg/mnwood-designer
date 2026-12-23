# 0002. File format: versioned JSON, optionally gzip

- **Status:** Accepted
- **Date:** 2026-12-23
- **Requirements:** FILE-01..12, NFR-20..22, R-4
- **Design:** [design.md §5, §15](../design.md)

## Context

Models live in the user's own files (FILE-01) with the `.mnwd` extension (FILE-02). They should be easy to inspect and diff, survive app upgrades (FILE-09) and never be half-written (NFR-21). A bad file must never damage the model that's open (NFR-22). Each window holds one model, and the OS should open `.mnwd` files in the installed app (FILE-07, FILE-11).

## Decision

1. **The envelope** is `{ format: "mnwd", formatVersion, appVersion, model, thumbnail? }`. `formatVersion` is an integer, bumped on any schema change.
2. **Plain, indented JSON by default.** Gzip is an option (`settings.compressOnSave`, R-4). Readers detect gzip by its magic bytes (`1F 8B`), not by extension or setting. Media type: `application/vnd.emmenwood.mnwd+json`.
3. **Read pipeline**: bytes → gunzip if needed → strict UTF-8 → `JSON.parse` → **envelope check** → refuse a newer `formatVersion` → migrate step by step (`migrations/vN_to_vN+1.ts`) → **Valibot** validation against that version's schema, including referential-integrity checks → load.
   - Each step returns a message for the user rather than throwing.
   - Validation errors name the field by dot path, for example `model.definitions.<id>.shape.length`.
4. **Writes** go through `FileSystemFileHandle.createWritable()`. Chrome writes a swap file and replaces the original on `close()`, so a save is atomic. Before saving, the file's `lastModified` is compared with the value recorded at open or save. If it differs, the user is asked before overwriting (FILE-12).
5. **Windows.** To hand a file to a new window, the app stores the `FileSystemFileHandle` in IndexedDB (`handoff` store) under a one-time `crypto.randomUUID()` token, expiring after 60 s. The token travels in the URL, and the receiving window removes it from the URL. OS launches come through `window.launchQueue`. One consumer is registered at startup, the manifest's `launch_handler: navigate-new` gives each file its own window, and any extra files are sent on to new windows.
6. **IDs** are 12-character base-36 strings. They're stable inside a file and regenerated on paste into another model.

## Evidence

From `src/persistence/` and `?spike=file`:

| Measure | Result |
|---|---|
| bench-500 plain JSON | 430 KB |
| bench-500 gzip | under 1/5 of that (tested) |
| Decode and validate bench-500 (Bun) | about 3 ms |

Browser tests (`e2e/file-spike.spec.ts`) use OPFS handles in place of the OS pickers. They cover:

- open and validate, then save gzipped and reopen
- the changed-on-disk prompt
- a damaged file refused with the field named, while the open model is kept
- the IndexedDB handoff to a new window, with the token consumed

Codec unit tests also cover a newer version refused with a clear message, dangling references, non-JSON, a truncated gzip, invalid UTF-8 and empty files.

## Consequences

- Each format version keeps its own frozen Valibot schema. A schema change means a version bump plus a migration and a test fixture for the old version.
- Readable JSON makes files about 5× larger than gzip. That's acceptable at these sizes (a 500-part model is under 0.5 MB), and the option to compress is there.
- The FSA pickers are Chromium-only, which is consistent with ARCH-01. Playwright can't drive OS pickers, so picker flows are checked by hand, while everything behind the handle is tested.
- The Phase 0 schema covers only the bench subset. Phase 1 replaces it with the full model of design §5, keeping the same envelope and version 1.

## Alternatives considered

- **Always gzip**: smaller, but files can't be inspected or diffed (R-4 chose plain).
- **A binary format (CBOR, MessagePack)**: no real benefit at these sizes, and it loses readability.
- **SQLite in OPFS as the document**: powerful, but the file would no longer be the user's own artifact (FILE-01), and it adds a large dependency.

## To verify

- On the user's machine, with the installed PWA: double-clicking a `.mnwd` file in Explorer opens it in its own window (the log reads "Launch: name.mnwd"), and opening two files gives two windows.
- Save, then Save As, to a real folder using the OS pickers.

**Verified 2026-12-23** on the Windows laptop with the Intuos, in the installed PWA: every item above passed.
