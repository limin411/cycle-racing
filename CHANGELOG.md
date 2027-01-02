# Changelog

All notable user-facing changes to **Cycle Racing** are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

> Internal engineering decision logs and milestone notes are archived in [docs/changelog/](./docs/changelog/README.md) (in Simplified Chinese).

## [Unreleased]

## [2.0.0] - 2027-01-02

### Changed (Breaking v2.0 Upgrade)

- **Rapier 3D Rigid-Body Physics (60 Hz Server-Authoritative)**: Replaced spline-only arcade physics with `@dimforge/rapier3d-compat` WASM rigid-body simulation across all 11 formal tracks and 9 formal vehicles, featuring 4-point raycast suspension, auto-upright PD torque & anti-stuck recovery, surface-dependent grip/drag/conveyor physics, 3D checkpoint volumes, knockback tumbling, free off-track riding, and `ghost_soda` collision pass-through.
- **Colyseus Binary Delta Multiplayer**: Migrated real-time room sync from raw JSON WebSockets to **Colyseus 0.18** with decorator-free `@colyseus/schema` v5 binary delta encoding, 30s native reconnection, `/tv` read-only observers, Redis-ready seam, and **Zod v4** shared validation.
- **SolidJS + Tailwind CSS v4 Frontend**: Replaced monolithic imperative DOM UI (`AppUI.ts` 4,047 lines, `main.css` 6,889 lines) with modular SolidJS 1.9 components + Tailwind CSS v4 tokens (`39.5 kB` CSS bundle), strictly isolated from the 60 Hz imperative Three.js engine via a low-frequency Signals store.
- **Three.js Rendering Leap**: Added `pmndrs/postprocessing` merged uber-passes (`BloomEffect` + `FXAA`/`SMAA` + `Neutral` tone mapping + desktop `ultra` **N8AO** contact shadows), **CSM** cascaded shadow maps, automated **LOD1/LOD2** mesh generation, dual-backend `WebGL2` default / experimental **`WebGPURenderer` + TSL** node-material path (`?renderer=webgpu`).
- **AudioWorklet + HRTF 3D Spatial Audio**: Added off-main-thread `cycle-synth-processor` (`AudioWorkletProcessor`) plus HRTF `PannerNode` listener-tracked 3D positional audio cues with zero external copyrighted audio files.
- **All 11 Tracks Collider, LOD & Ultra HD 4K/KTX2 Pipeline**: Added `scripts/build-colliders-v2.mjs` (`collider.json`, `collider.glb`, `track_lod1.glb`, `track_lod2.glb`, `vehicle_lod1.glb`, `catalog-v2.json`), promoted `water_park`, `west_lake`, `toy_factory`, and `space_colony` into `blender/hd/tracks/` and rebuilt the full 11-track + 9-vehicle HD KTX2 pack.
- **Engineering & Observability**: Added **Drizzle ORM** PostgreSQL schema (`ghost_replays_v2`) with zero-DB memory fallback, **Biome**, **Playwright** multi-client & visual E2E suite, Prometheus-compatible **`GET /metrics`**, and `POST /api/v2/telemetry`.

## [1.4.0] - 2027-01-02

### Added

- **West Lake Loop (`west_lake`, 9th track)** & **Clockwork Toy Factory (`toy_factory`, 10th track)**: Complete Stylized-PBR Blender tracks with pagoda/pavilion lake landmarks, giant brass clockwork gears & building blocks, opposing forward/reverse conveyor belts, pendulums, barrier gates, bounce pads, and custom sky presets (`west_lake_day`, `toy_workshop`).
- **2 new bikes (6 → 8 formal vehicles)**: `recumbent_bullet` (low aero top-speed & draft bonus with rear tail fairing) and `folding_pocket` (nimble compact frame with folding latch & high air-landing energy).
- **2 new party items (14 → 16)**: `magnet_confetti` (`+45` energy & short burst) and `ghost_soda` (3.5s translucent phase-through across racers, obstacles, mud, and shoulders).
- **One-click Party Presets**: 4 curated lobby preset chips (`Icebreaker`, `Chaos Night`, `Pro Cup`, `TV Crown Brawl`) configuring mode, track, variant, mutators, and fair-play toggles instantly.

## [1.3.0] - 2027-01-02

### Added

- **Crown Chase mode (`crown_chase`, 7th mode)**: Timed 90-second brawl around one radiant giant crown (`prop_giant_crown.glb` + light pillar beacon). Holding scores `+1/sec` (`2×` frenzy during final 20s); bumping or hitting the holder steals the crown with 1.5s steal immunity.
- **5-second Auto Highlight Replay (`highlightReplay`)**: Server scores dramatic moments at 10 Hz (`pileup`, `photo_finish`, `crown_steal`, `air_chain`) and sends the top moment on race finish; clients show a captioned replay banner with a Skip button ahead of the 3D podium.
- **4 new light-mischief party items (10 → 14)**: `mega_bump` (1.5× giant form with hazard immunity), `item_swap` (swap held item with another racer, never swapping rank), `spring_pad` (`item_spring_pad.glb` decoy bounce hazard), and `sugar_pulse` (radial bump shockwave).
- **Splash Water Park track (`water_park`, 8th track)** & **Party Cargo Trike (`cargo_trike`, 6th bike)**: Complete Blender Stylized-PBR `.blend` assets, `water_sunny` sky preset, shallow-water strips & bounce pads, and full 3-locale i18n.

## [1.2.0] - 2027-01-02

### Added

- **Bunny-hop dodge (`hop`, free 1.0s cooldown)**: Added a single light skill action (`X` / `Z` / `L` on desktop, `HOP` button on mobile touch controls, `Y` / `RB` on gamepad) with input buffering that hops cleanly over bananas, cones, mud slicks, decoy boxes, and hoppable barriers/logs, awarding `+12` boost energy with a "Nice Dodge!" toast & chime.
- **7-track interactive retrofits & 7 new Blender Stylized-PBR props**: Retrofitted all 7 formal tracks with deterministic surface zones (`ice`, `mud`, `water`, shortcut boost strips), dynamic obstacles (`prop_pendulum`, `prop_neon_barrier`, `prop_rolling_log`), and bounce pads (`prop_bounce_pad`, `prop_surface_ice`, `prop_surface_mud`, `prop_surface_water`) rendered identically from shared physics poses while leaving static road clearance intact.
- **Mirror & Reverse track variants (`layoutVariant`)**: Pure shared spline & trigger transform with mirrored geometry winding correction and reverse ramp markers, expanding the 7 formal tracks into 21 distinct layouts.
- **Party Mutators (`mutators`)**: Stackable lobby modifiers — `low_gravity`, `giant_hazards`, `turbo_boost`, `mystery_boxes`, `all_ice`, and `double_items` — synchronized across physics, server hazards, HUD, and 3D visuals.
- **Lobby Map Voting**: Automatic 10-second 3-option vote (track + layout variant) after returning to lobby from results, with host start/override controls and live vote counts.

## [1.1.0] - 2027-01-02

### Added

- **Shenzhen Bay Coastal Loop (`shenzhen_bay`, 7th track)**: OpenStreetMap-driven photorealistic coastal skyline track featuring architectural 3D landmarks (Spring Bamboo, Spring Cocoon, Talent Park pavilion, Starlight Bridge, Shenzhen Bay Bridge), detailed curtain-wall skyscrapers, retail podiums, skybridges, 4K HDRI sky dome (`kloofendal_48d_partly_cloudy_puresky`), bay/lake water shaders, and offline-bundled Ultra HD support (zero runtime CDN calls).
- **CC0 1.0 photorealistic vegetation & PBR grass shaders (`shenzhen_bay`)**: Replaced baked cutout foliage with 7 GPU-instanced CC0 botanical props (`szbay_palm`, `szbay_palm_twin`, `szbay_banyan`, `szbay_urban_tree`, `szbay_shrub`, `szbay_flower_shrub`, `szbay_grass_tuft` — 21 scenery props total) sourced from BlenderKit CC0, OpenGameArt CC0 (Nobiax), and Poly Haven CC0, plus ambientCG CC0 (`Grass001` + `Grass004`) lawn maps. Added world-space anti-tiling grass shading with normal relief & anisotropic filtering (`grassShader.ts`) and vertex wind sway with warm backlit translucency (`foliageShader.ts`). Attributed in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
- **Optional Ultra HD (4K / KTX2) quality tier & streaming proxy**: Private RustFS / S3 `/assets-hd/*` proxy (`GET`/`HEAD` allowlist, SigV4, streaming pipe, `immutable` cache headers), shared KTX2 PBR texture library with locally bundled Basis WASM transcoder (zero CDN), and `ultra` quality budget/export scripts (`assets:build-hd`, `assets:sync-hd`).
- **Immediate full-pack HD preloading & live progress bar**: Selecting `Ultra` refreshes the active vehicle and track first, then concurrently preloads every remaining HD asset in `catalog-hd.json` (7 tracks, 5 vehicles, 34 props, and 32 shared KTX2 textures) with a non-blocking live progress bar (`#hd-progress-banner`) and abort protection when leaving `Ultra`.
- **IndexedDB versioned HD cache & Settings clear button**: Dual-store IndexedDB cache (`cycle-racing-hd-cache`, compatible with both HTTP LAN and HTTPS) with per-asset `sha256` 12-char version checks, incremental updates for changed assets only, orphan pruning, corruption self-healing, silent network fallback, and a desktop-only **Clear HD Cache** button in Settings.
- **Candy-Party UI refresh & lobby readiness**: Redesigned checkboxes/toggles to match the Candy-Party theme and required all non-host racers to be ready before starting.
- **Track overhauls & clearance checks**: Overhauled `sunny_seaside`, `neon_city`, `forest_trail`, `snow_village`, `desert_canyon`, `sky_park` and shared coastal/scenery props, added road-clearance checks (`pnpm check:tracks`), and added `neon_city` boundary rails.
- **Localized Shenzhen Bay README showcase**: Added `1280×720` Ultra HD screenshots of `shenzhen_bay` for English, Simplified Chinese, and Traditional Chinese, rebalanced all 3 README preview grids (`4×2`), and expanded `docs/README.md` specs navigation (`09–15`).
- **K3s & Jenkins CI/CD**: Automated K3s NodePort deployment (`deploy/k3s/deploy.sh`) and declarative `Jenkinsfile`.

### Fixed

- **Bidirectional Player / TV switching**: Added smooth switching between player and `/tv` broadcast views and enforced WebSocket exclusivity.
- **Grand Prix track count (`RoomManager`)**: Allowed `gpTracks` playlists with 7+ tracks so `shenzhen_bay` works seamlessly in Grand Prix mode.
- **Shenzhen Bay clearance & performance**: Trimmed shadow passes on low ground foliage, capped STD normal maps and triangle counts (`521,333` instanced tris, `60 FPS` on `high` / `52–60 FPS` on `ultra`), and cleared grandstand/bus-shelter sightlines.

## [1.0.0] - 2027-01-01

### Added

- **Expanded content (`v0.3`)**: 4 new themed tracks (`forest_trail`, `snow_village`, `desert_canyon`, `sky_park` — 6 total), 3 new formal bikes (`bmx_trick`, `cruiser_fat`, `aero_vintage` — 5 total), 4 new party items (`peloton_bell`, `decoy_box`, `triple_drink`, `mud_slick` — 10 total), 4 new wearable hats (8 total), 4 additional sky/weather presets, and 4 additional synthesized BGM loops (8 total + `auto`).
- **Modes, Ghost Replays & `/tv` broadcast (`v0.2`–`v0.4`)**: 3D podium showcase, Grand Prix series, Elimination, Team Battle (Red vs Blue), Party Chaos, Time Trial ghost replays (`/api/ghosts/:trackId`), vehicle stat traits with fair-play toggle, lobby live customization, emotes/bell, optional PostgreSQL persistence with anonymous profiles/passphrase claim, and read-only `/tv` director view.
- **Ecosystem & operations (`v1.0`)**: Event theme customization (`/api/event-config`), `ADMIN_TOKEN` admin/export endpoints, PWA manifest + Service Worker (excluding `/assets-hd/*`), and community mod scaffolding (`pnpm mod:scaffold`).

## [0.1.0] - 2027-01-01

### Added

- **LAN multiplayer core**: Single-command Node.js HTTP + WebSocket server (`30 Hz` authoritative simulation), automatic physical IPv4 discovery, QR code joining, up to 8 racers, AI backfill (`easy` / `medium` / `hard`), and automatic disconnect takeover.
- **Arcade cycling & party gameplay**: Slipstream drafting, sprint boosts, start burst timing, ramp jumps, gentle rubber-banding, and 6 party items (`energy_drink`, `banana_peel`, `traffic_cone`, `crosswind_gust`, `aero_shield`, `slipstream_magnet`).
- **Stylized-PBR 3D assets & pipeline**: `road_bike` and `mountain_bike` with IK-rigged rider and 6 animation clips, 4 wearable party hats, 14 animated/static scenery props, 2 themed tracks (`sunny_seaside`, `neon_city`), custom ocean shader, weather VFX, bloom post-processing, and `Blender -> GLB -> gltf-transform/Meshopt` automation.
- **Procedural Web Audio BGM & SFX**: 4 original 64-step synthesized loops (`lobby`, `sunny_day`, `neon_night`, `results`) with final-lap tempo/pitch boost, jukebox selector, independent mute/volume, and `M` shortcut.
- **Custom candy-party UI & cross-device support**: Custom portal dropdowns (`CustomSelect`, zero native `<select>`), desktop keybind legend, fullscreen mode (`F` shortcut + cross-browser `webkit*` support), persisted settings, and portrait/landscape mobile touch controls.
- **In-game internationalization (`en`, `zh-CN`, `zh-TW`)**: Runtime language switcher with auto-detection, localized UI, items, tracks, vehicles, hats, BGM track names, awards, toasts, and LAN notices.
- **Open-source engineering standards**: MIT licensing across all workspace packages, multilingual READMEs (`en`, `zh-CN`, `zh-TW`), reorganized `docs/` hub, Vite dev proxy & chunk splitting, Docker & Compose packaging, GitHub Actions CI & Release workflows, Dependabot, Issue/PR templates, `.editorconfig`, `.gitattributes`, `.node-version`, `.env.example`, and automated docs-link / no-native-select guards.
