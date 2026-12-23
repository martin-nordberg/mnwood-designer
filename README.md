# mnwood-designer

Emmenwood Designer: browser-based 3-D design for traditional woodworking and cabinetmaking.

- Concept: [`docs/concept.md`](docs/concept.md)
- Requirements: [`docs/requirements.md`](docs/requirements.md)
- Design: [`docs/design.md`](docs/design.md)
- Implementation plan: [`docs/implementation-plan.md`](docs/implementation-plan.md)
- Architecture decisions: [`docs/adr/`](docs/adr/README.md)

## Development

Tools are pinned in `mise.toml`. With [mise](https://mise.jdx.dev) installed:

```sh
mise install        # bun, node, wrangler, gh
mise run install    # bun install
mise run dev        # dev server
mise run check      # lint, type-check, tests
mise run build      # production build into dist/
mise run e2e        # build, then browser tests (E2E_GPU=1 to use the real GPU)
mise run deploy     # build, then deploy to designer.emmenwood.com
```

Phase 0 spike pages: `/?spike=geometry`, `/?spike=viewport`, `/?spike=bench`, `/?spike=file`.

## License

Apache-2.0. See [`LICENSE`](LICENSE).
