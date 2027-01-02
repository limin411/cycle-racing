<p align="center">
  <strong>English</strong> | <a href="./README.zh-CN.md">简体中文</a> | <a href="./README.zh-TW.md">繁體中文</a>
</p>

# Cycle Racing

A LAN multiplayer 3D arcade party cycling game built with **Three.js**, **Blender**, and **Node.js WebSocket**. Start the server with a single command, then scan the QR code from **PCs (keyboard)** and **phones (touchscreen, portrait or landscape)** on the same Wi-Fi network to jump straight into a race with zero installation.

![Shenzhen Bay Coastal Loop gameplay](./docs/screenshots/en/shenzhen-bay.png)

## Screenshots

| Join Room & 3D Showcase | Room Lobby & QR Code |
| :---: | :---: |
| ![Join room](./docs/screenshots/en/join.png) | ![Room lobby](./docs/screenshots/en/lobby.png) |

| Sunny Seaside Loop | Neon City Overpass (Night Race) |
| :---: | :---: |
| ![Sunny Seaside Loop](./docs/screenshots/en/sunny-seaside.png) | ![Neon City Overpass](./docs/screenshots/en/neon-city.png) |

| Emerald Forest Trail | Alpine Snow Village |
| :---: | :---: |
| ![Emerald Forest Trail](./docs/screenshots/en/forest-trail.png) | ![Alpine Snow Village](./docs/screenshots/en/snow-village.png) |

| Red Rock Canyon | Cloud Candy Park |
| :---: | :---: |
| ![Red Rock Canyon](./docs/screenshots/en/desert-canyon.png) | ![Cloud Candy Park](./docs/screenshots/en/sky-park.png) |

## Features

- **Zero-install LAN multiplayer & broadcast `/tv` view**: Automatically discovers your physical LAN IPv4 address and displays a join QR code in the terminal and lobby. Up to **8 racers** per match with **AI backfill** (Easy / Medium / Hard), disconnect takeover, lobby ready-check, and a dedicated read-only **`/tv` spectator director mode** with bidirectional player/TV switching.
- **6 game modes & 10 party items**: Play **Single Race**, **Grand Prix**, **Elimination**, **Team Battle** (Red vs Blue), **Party Chaos**, and **Time Trial** (with **ghost replay** racing). Features slipstream drafting, sprint boosts, ramp jumps, bike stat traits, gentle rubber-banding, and **10 party items** (Energy Drink, Banana Peel, Traffic Cone, Crosswind Gust, Aero Shield, Slipstream Magnet, Peloton Bell, Decoy Box, Triple Drink, Mud Slick).
- **Stylized-PBR 3D art & optional Ultra HD (4K / KTX2) pack**:
  - **5 formal bikes** (`road_bike`, `mountain_bike`, `bmx_trick`, `cruiser_fat`, `aero_vintage`) with shared IK-rigged rider and 6 animation clips.
  - **8 wearable party hats** (`crown`, `helmet`, `cap`, `bunny`, `beanie`, `cowboy`, `frog`, `party`), **5 item props**, and **21 scenery props** (14 stylized/animated props + 7 CC0 photorealistic subtropical botanical props for Shenzhen Bay).
  - **7 tracks**: 6 stylized themed tracks — **Sunny Seaside Loop** (`sunny_seaside`), **Neon City Overpass** (`neon_city`), **Emerald Forest Trail** (`forest_trail`), **Alpine Snow Village** (`snow_village`), **Red Rock Canyon** (`desert_canyon`), and **Cloud Candy Park** (`sky_park`) — plus the OSM-driven photorealistic **Shenzhen Bay Coastal Loop** (`shenzhen_bay`) featuring custom architecture & landmarks, 4K HDRI sky, bay/lake water shaders, anti-tiling PBR lawn grass, and wind-swaying CC0 trees/palms/shrubs. All tracks support weather particles, bloom post-processing, and adaptive resolution.
  - Optional desktop-only **Ultra HD** quality tier streamed from a private RustFS / S3 bucket via `/assets-hd/*`, using **shared KTX2 PBR textures** with a bundled local Basis WASM transcoder (zero CDN), **immediate full-pack preloading** with a live progress bar, and an **IndexedDB versioned cache** (works on both HTTP LAN and HTTPS) for zero-download reloads, per-file incremental updates, orphan pruning, self-healing, and one-click cache clearing in Settings.
  - Automated `Blender → .glb + .json → gltf-transform / Meshopt → catalog.json` pipeline. Pre-built standard `.glb` assets are committed, so **Blender is not required** to run the game.
- **Procedural Web Audio BGM & SFX**: Zero external copyrighted audio files. Includes **8 original 64-step synthesized loops** (Lobby, Sunny Seaside, Neon Night, Forest Morning, Snow Dusk, Desert Noon, Sky Candy, Results) with **auto scene-following**, **final-lap tempo and pitch boost**, independent mute/volume controls, and manual jukebox mode.
- **Candy-party custom UI, PWA & ops**: Full in-game localization (**English / 简体中文 / 繁體中文**) with auto-detection and live switching, custom portal dropdowns (`CustomSelect`, zero native `<select>` elements), Candy-Party toggles, desktop keybind legend, **fullscreen mode**, persisted preferences, portrait/landscape mobile controls, optional **PostgreSQL** persistence (records, ghost replays, anonymous profiles), event branding & `ADMIN_TOKEN` admin API, PWA shell caching (excluding `/assets-hd/*`), **K3s deployment manifests**, and **Jenkins CI/CD**.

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
│   ├── build-assets.mjs      # Incremental standard asset export, Meshopt compression & catalog.json sync
│   ├── build-assets-hd.mjs   # Optional Ultra HD 4K/KTX2 export & shared texture repack pipeline
│   ├── sync-assets-hd.mjs    # SigV4 upload/sync script for private RustFS / S3 HD asset buckets
│   └── scaffold-mod.mjs      # Community mod package scaffolding helper
├── deploy/k3s/     # K3s deployment manifests, automated deploy script & runbook
├── Jenkinsfile     # Declarative CI/CD pipeline for LAN K3s deployment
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
| `pnpm check:tracks` | Run track clearance checks across generated tracks |
| `pnpm typecheck` | Run TypeScript checks across `shared`, `client`, and `server` |
| `pnpm test` | Run all Vitest unit tests |
| `pnpm build` | Build production bundles for `shared`, `server`, and `client` |
| `pnpm start` | Start the LAN server (default `0.0.0.0:3000`) |
| `pnpm assets:build` | Incrementally export/compress standard Blender assets and sync `catalog.json` (requires Blender; append `-- --force` to rebuild all) |
| `pnpm assets:build-hd` | Build optional Ultra HD assets with shared KTX2 PBR textures (`-- --repack` to skip unchanged Blender exports) |
| `pnpm assets:sync-hd` | Upload Ultra HD runtime assets and `catalog-hd.json` to a private RustFS / S3 bucket |
| `pnpm mod:scaffold` | Scaffold a community mod package |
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
