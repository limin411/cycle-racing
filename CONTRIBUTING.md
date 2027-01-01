# Contributing to Cycle Racing

Thank you for your interest in contributing to **Cycle Racing**! All contributions are submitted under the repository's [MIT License](./LICENSE).

## Local Development Workflow

1. Fork the repository and create a feature branch:
   ```bash
   git checkout -b feat/your-feature
   ```
2. Install dependencies and run the baseline checks:
   ```bash
   pnpm install
   pnpm check
   ```
3. Before opening a pull request, ensure `pnpm check` (`check:docs`, `check:ui`, `typecheck`, `test`, and `build`) passes.
4. If you modify Blender generators, exporters, validators, or asset build scripts, also run:
   ```bash
   BLENDER_PATH=/path/to/blender pnpm assets:build
   pnpm assets:test-pipeline
   ```

## Project Conventions

- **UI dropdowns**: Use the custom `CustomSelect` component in `packages/client` instead of native `<select>` elements for consistent cross-browser styling.
- **Graybox samples**: Keep `graybox_road` and `graybox_oval` intact under `blender/` so automated pipeline tests can regress against them.
- **Hand-maintained `.blend` assets**: Formal `.blend` files are listed in `blender/manual_assets.json`; `create_formal_assets.py` skips existing entries unless `--force` is passed.
- **Local tooling & secrets**: Never commit machine-specific paths, private keys, TLS certificates, `.agents/`, or `.pi/` configs. Use `BLENDER_PATH` to point at your local Blender executable.
- **Design docs & changelog**: When updating specification docs in [`docs/specs/`](./docs/specs/README.md), add a matching record in [`docs/changelog/`](./docs/changelog/README.md) and update its index table.
- **Multilingual READMEs**: Keep `README.md` (English), `README.zh-CN.md` (Simplified Chinese), and `README.zh-TW.md` (Traditional Chinese) in sync when updating top-level features, controls, or commands.
- **Third-party assets**: Only introduce clearly licensed assets (prefer CC0 or original work) and document them in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

## Commit Style

We recommend Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`).
