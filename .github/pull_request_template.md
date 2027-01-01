## Summary

<!-- Describe what this PR changes and why. -->

## Type of Change

- [ ] Bug fix (`fix`)
- [ ] New feature (`feat`)
- [ ] Refactor / chore (`refactor` / `chore`)
- [ ] Documentation (`docs`)
- [ ] Blender asset / pipeline change

## Verification Checklist

- [ ] `pnpm check` passes (`check:docs`, `check:ui`, `typecheck`, `test`, `build`)
- [ ] If UI strings changed, updated `en`, `zh-CN`, and `zh-TW` dictionaries in `packages/client/src/i18n/`
- [ ] No native `<select>` elements introduced (use `CustomSelect`)
- [ ] If Blender assets or exporters changed, ran `pnpm assets:build` and `pnpm assets:test-pipeline`
- [ ] If `docs/specs/` changed, recorded the update in `docs/changelog/`
- [ ] If top-level features/controls changed, kept `README.md`, `README.zh-CN.md`, and `README.zh-TW.md` in sync
