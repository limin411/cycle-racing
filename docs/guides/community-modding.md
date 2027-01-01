# Community Modding Guide (Custom Tracks & Vehicles)

Cycle Racing uses a strict, validated Blender → glTF/Meshopt → `catalog.json` pipeline so community tracks and vehicles work identically on PC and mobile browsers.

## 1. Scaffold a New Mod

```bash
# Create a track template
pnpm mod:scaffold --type track --id sakura_loop --name "Sakura Loop"

# Create a vehicle template
pnpm mod:scaffold --type vehicle --id cargo_trike --name "Cargo Trike"
```

Templates are written under `mod-templates/` (you can override with `--out <dir>`). The script enforces lowercase `snake_case` IDs, prevents path traversal, and never overwrites existing folders.

## 2. Author & Export Rules

- **Coordinate system**: Blender right-handed Z-Up (`origin` at ground contact `Z=0.0`, transform scale applied to `(1, 1, 1)`).
- **Budgets**:
  - Vehicles: ≤ 10,000 triangles per bike + rider rig; required nodes (`Bike_Root`, `Wheel_Front`, `Wheel_Rear`, `Fork_Front`, `Crank_Pedals`, `Mount_Hat`) and 6 actions (`Sit`, `Sprint`, `Tuck`, `Air`, `Spin`, `Celebrate`).
  - Tracks: ≤ 70,000 road/world triangles; ≤ 50,000 instanced decor triangles.
- **Asset protection**: Existing curated `.blend` files are listed in `blender/manual_assets.json` and skipped unless `--force` is passed.

See [03-blender-asset-spec.md](../specs/03-blender-asset-spec.md) and [04-blender-export-pipeline.md](../specs/04-blender-export-pipeline.md) for exact schemas.

## 3. Validate & Register

1. Save your `.blend` into `blender/tracks/<id>.blend` or `blender/vehicles/<id>.blend`.
2. Run:
   ```bash
   pnpm assets:test-pipeline
   pnpm assets:build
   ```
3. For a new **track**: import `<id>.meta.json` in `packages/shared/src/assets/index.ts` and add i18n keys (`track.<id>`) in `packages/client/src/i18n/{en,zh-CN,zh-TW}.ts`.
4. For a new **vehicle**: add light trait stats to `VEHICLE_STATS` & `VEHICLE_STAT_BARS` in `packages/shared/src/vehicles/stats.ts` and i18n keys (`vehicle.<id>`).
5. Run `pnpm check` to verify docs, zero native `<select>`, types, tests, and production bundle.
