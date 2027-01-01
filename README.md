<p align="center">
  <strong>English</strong> | <a href="./README.zh-CN.md">简体中文</a> | <a href="./README.zh-TW.md">繁體中文</a>
</p>

# Cycle Racing

A LAN multiplayer 3D arcade party cycling game built with **Three.js**, **Blender**, and **Node.js WebSocket**. Start the server with a single command, then scan the QR code from **PCs (keyboard)** and **phones (touchscreen, portrait or landscape)** on the same Wi-Fi network to jump straight into a race with zero installation.

![Sunny Seaside Loop gameplay](./docs/screenshots/sunny-seaside.png)

## Screenshots

| Join Room & 3D Showcase | Neon City Overpass (Night Race) |
| :---: | :---: |
| ![Join room](./docs/screenshots/join.png) | ![Neon City Overpass](./docs/screenshots/neon-city.png) |

## Features

- **Zero-install LAN multiplayer**: Automatically discovers your physical LAN IPv4 address and displays a join QR code in the terminal and lobby. Up to **8 racers** per match with **AI backfill** (Easy / Medium / Hard) and automatic bot takeover on disconnect.
- **Arcade cycling & party items**: Slipstream drafting, sprint boosts, ramp jumps, gentle rubber-banding, and **6 party items** (Energy Drink, Banana Peel, Traffic Cone, Crosswind Gust, Aero Shield, Slipstream Magnet).
- **Stylized-PBR 3D art & asset pipeline**:
  - 2 formal bikes (`road_bike` and `mountain_bike`) with shared IK-rigged rider and 6 animation clips.
  - 4 wearable party hats (`crown`, `helmet`, `cap`, `bunny`) and 14 animated/static scenery props.
  - 2 themed tracks: **Sunny Seaside Loop** (`sunny_seaside`) and **Neon City Overpass** (`neon_city`), featuring custom ocean shaders, weather particles, bloom post-processing, and adaptive resolution.
  - Automated `Blender → .glb + .json → gltf-transform / Meshopt → catalog.json` pipeline. Pre-built `.glb` assets are committed, so **Blender is not required** to run the game.
- **Procedural Web Audio BGM & SFX**: Zero external copyrighted audio files. Includes 4 original 64-step synthesized loops (Lobby, Sunny Seaside, Neon Night, Results) with **final-lap tempo and pitch boost**, independent mute/volume controls, and manual jukebox mode.
- **Candy-party custom UI & i18n**: Full in-game localization (**English / 简体中文 / 繁體中文**) with auto-detection and live language switching, custom portal dropdowns (`CustomSelect`, zero native `<select>` elements), desktop keybind legend, **fullscreen mode**, persisted quality/audio preferences, and responsive portrait/landscape mobile controls.

## Quick Start

### Prerequisites

- **Node.js**: `v24.x` recommended (verified on `v24.16.0`)
- **pnpm**: `12.x` (pinned via `packageManager` as `pnpm@12.31.0`)
- **Blender** *(optional)*: Only needed to edit `.blend` files or rebuild/export 3D assets. Recommended version: **Blender 5.3+** (override executable path via `BLENDER_PATH`).

### Build and Start the LAN Server

```bash
pnpm install
pnpm build
pnpm start
```

The server prints the LAN URL, discovered network candidates, and an ASCII QR code. Open the URL in your desktop browser and scan the QR code with phones on the same Wi-Fi network (default port `3000`).

Override the bind address or port with CLI flags or environment variables:

```bash
# CLI flags
pnpm start -- --host 192.168.1.25 --port 3000

# Environment variables
HOST=192.168.1.25 PORT=8080 pnpm start
```

### LAN Troubleshooting

- Make sure your PC and phones are connected to the same Wi-Fi / LAN subnet.
- If phones cannot connect, check that **AP isolation (client isolation)** is disabled on your router and allow inbound TCP traffic for the server port in your firewall.
- If VPN/TUN or virtual adapters cause the wrong IP to be picked, pass `--host` or set `HOST` explicitly.

### Development Mode

```bash
pnpm dev
```

`pnpm dev` starts `@cycle-racing/server` (`tsx watch`) and `@cycle-racing/client` (Vite on port `5173`, with `/ws`, `/api`, and `/health` proxied to `127.0.0.1:3000`). To test the unified single-port build over LAN, run `pnpm build && pnpm start`.

### Docker

```bash
HOST=192.168.1.25 docker compose up --build
```

Set `HOST` to your host machine's LAN IP so the generated QR code points phones to your computer rather than the container bridge address.

## Controls

### Desktop Keyboard

| Keys | Action |
| :--- | :--- |
| `A` / `D` or `←` / `→` | Steer left / right |
| `W` / `↑` | Accelerate / pedal |
| `S` / `↓` | Brake / slow down |
| `Shift` / `J` / `K` | Sprint boost / start burst |
| `Space` / `E` / `Enter` | Use item |
| `C` / `B` | Rear-view camera |
| `T` | Toggle auto-pedal cruise |
| `F` | Toggle fullscreen mode |
| `M` | Mute / unmute background music |

### Mobile Touch & Gamepad

- Works in both **portrait and landscape** orientations.
- Auto-pedal cruise is enabled by default on mobile; large thumb controls cover steering (button or joystick mode, configurable in Settings), braking, sprint boost, and item use.
- Gamepad API controllers are also supported.

## Project Structure

```text
cycle-racing/
├── packages/
│   ├── shared/     # Spline coordinates, arcade physics, item tables, protocol types & catalog metadata
│   ├── server/     # Authoritative Node.js HTTP + WebSocket server (30 Hz sim), AI drivers & LAN QR
│   └── client/     # Three.js renderer, post-processing, procedural BGM/SFX, input layer & UI (+ public/assets)
├── blender/
│   ├── scripts/    # Blender generators, exporters, validators, texture builder & pipeline tests
│   ├── textures/   # CC0 Poly Haven source maps, original art & processed Stylized-PBR textures
│   ├── palettes/   # Shared palette atlas
│   ├── vehicles/   # Vehicle .blend sources (including graybox sample)
│   ├── props/      # Item, hat & scenery prop .blend sources
│   └── tracks/     # Track .blend sources (including graybox oval)
├── scripts/
│   └── build-assets.mjs  # Incremental export, gltf-transform / Meshopt compression & catalog sync
├── docs/           # Documentation hub, screenshots, design specs & changelog
├── .github/        # GitHub Actions CI workflow
├── README.md
├── README.zh-CN.md
├── README.zh-TW.md
├── CONTRIBUTING.md
├── THIRD_PARTY_NOTICES.md
└── LICENSE
```

## Common Commands

| Command | Description |
| :--- | :--- |
| `pnpm check` | Run all checks: docs links, no native `<select>`, `typecheck`, `test`, and `build` |
| `pnpm check:docs` | Validate relative Markdown links across the repository |
| `pnpm check:ui` | Ensure zero native `<select>` elements exist in `packages/client` |
| `pnpm typecheck` | Run TypeScript checks across `shared`, `client`, and `server` |
| `pnpm test` | Run all Vitest unit tests |
| `pnpm build` | Build production bundles for `shared`, `server`, and `client` |
| `pnpm start` | Start the LAN server (default `0.0.0.0:3000`) |
| `pnpm assets:build` | Incrementally export/compress Blender assets and sync `catalog.json` (requires Blender; append `-- --force` to rebuild all) |
| `pnpm assets:generate-formal` | Run formal procedural asset generators (respects `blender/manual_assets.json`) |
| `pnpm assets:generate-graybox` | Regenerate graybox sample assets |
| `pnpm assets:test-pipeline` | Run `blender/scripts/test_pipeline.py` asset pipeline tests |
| `pnpm git:sync-remotes` | Push the current branch to all configured Git remotes (`-- --tags` for tags) |

> On Linux, Windows, or custom macOS installs, specify Blender via `BLENDER_PATH`, e.g.:
> `BLENDER_PATH=/path/to/blender pnpm assets:build`

## Documentation

Browse the documentation index in [docs/README.md](./docs/README.md):

- [Design Specs & Architecture (`docs/specs/`)](./docs/specs/README.md) *(in Simplified Chinese)*
- [Changelog (`docs/changelog/`)](./docs/changelog/README.md) *(in Simplified Chinese)*
- [Changelog](./CHANGELOG.md)
- [Code of Conduct](./CODE_OF_CONDUCT.md)
- [Security Policy](./SECURITY.md)
- [Contributing Guide](./CONTRIBUTING.md)
- [Third-Party Notices & Asset Attribution](./THIRD_PARTY_NOTICES.md)

## License

This project is licensed under the [MIT License](./LICENSE).
