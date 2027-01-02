# Third-Party Notices & Asset Attribution

The source code of **Cycle Racing** is licensed under the [MIT License](./LICENSE). This file documents the licenses and sources of bundled assets and key open-source dependencies.

## 3D Textures & Art Assets

### 1. CC0 PBR Source Maps (`blender/textures/cc0/`)

The following 9 base material sets (`albedo`, `normal`, and `rough` maps — 27 files total) come from **Poly Haven** under the **CC0 1.0 Universal (Public Domain)** dedication and are color-graded by `blender/scripts/build_textures.py` into Stylized-PBR outputs under `blender/textures/final/`:

- `asphalt`
- `bark`
- `concrete`
- `grass`
- `plaster`
- `rock`
- `roof`
- `sand`
- `wood`
- `szbay_ph_granite` (`granite_tile`), `szbay_ph_pavers` (`concrete_pavers`), and `szbay_ph_mountain` (`aerial_grass_rock`) — **Poly Haven** CC0 1.0 source maps for `shenzhen_bay`
- `szbay_acg_grass001_*` (`Grass001`) and `szbay_acg_grass004_*` (`Grass004`) — **ambientCG** (**CC0 1.0 Universal**, https://ambientcg.com) photographic lawn PBR maps for `shenzhen_bay`

### 1c. CC0 3D Botanical Foliage Props (`blender/props/szbay_*.blend`)

The photorealistic subtropical trees, shrubs, and 3D lawn grass clusters on `shenzhen_bay` are derived from the following **CC0 1.0 Universal (Public Domain)** 3D assets, optimized and repacked for real-time WebGL instancing by `blender/scripts/build_szbay_foliage_props.py`:

- `szbay_palm` — derived from **BlenderKit** `Palm Tree Medium Dense` by Amanpreet Bajwa (**CC0 1.0 Universal**)
- `szbay_palm_twin` — derived from **OpenGameArt** `Free Palm Treez V3` (`palm_dual`) by Nobiax / Yughues (**CC0 1.0 Universal**)
- `szbay_banyan` — derived from **Poly Haven** `island_tree_02` (**CC0 1.0 Universal**)
- `szbay_urban_tree` — derived from **Poly Haven** `tree_small_02` (**CC0 1.0 Universal**)
- `szbay_shrub` — derived from **BlenderKit** `Shrub` (`LeafSet04`) by Blendkit Community (**CC0 1.0 Universal**)
- `szbay_flower_shrub` — derived from **Poly Haven** `periwinkle_plant` (**CC0 1.0 Universal**)
- `szbay_grass_tuft` — derived from **Poly Haven** `grass_bermuda_01` (**CC0 1.0 Universal**)

### 1b. CC0 Environment HDRI (`packages/client/public/assets/env/`)

- `shenzhen_day_1k.hdr` — **Poly Haven** `kloofendal_48d_partly_cloudy_puresky` (1K equirectangular HDR, **CC0 1.0 Universal**) used offline for real PMREM IBL reflections on the `shenzhen_bay` track.
- `shenzhen_sky_4k.webp` — **Poly Haven** `kloofendal_48d_partly_cloudy_puresky` (tonemapped equirectangular resized to 4K WebP, **CC0 1.0 Universal**) used offline for the crisp sky dome and water cloud reflections on the `shenzhen_bay` track.

### 2. Original Illustrations & Procedural Assets

- `blender/textures/art/` contains custom-generated billboard, neon sign, building facade, and start-arch banner artwork created for this project.
- Procedural textures synthesized by `blender/scripts/build_textures.py` (character face, jersey, boost pad chevrons, mystery box panel, tire tread, wet asphalt roughness, etc.) are original to this project.
- `blender/{vehicles,props,tracks}/*.blend` and `packages/client/public/assets/**/*.glb` are project-authored source and exported assets.

### 3. Map Data (`blender/data/shenzhen_bay_osm.json`)

- Geographic coastline, park boundary, inner lake, building footprints/heights, and landmark anchor coordinates for the `shenzhen_bay` track are derived from **OpenStreetMap** data (`© OpenStreetMap contributors`, licensed under the **Open Database License — ODbL 1.0**, https://www.openstreetmap.org/copyright). Commercial brand logos and trademarks are omitted.

## Audio Assets

- Background music (`packages/client/src/audio/BgmPlayer.ts`) and sound effects are synthesized procedurally in real time using the **Web Audio API**. No third-party copyrighted audio files are bundled.

## Key Open-Source Dependencies

| Dependency | License | Purpose |
| :--- | :--- | :--- |
| [three](https://github.com/mrdoob/three.js) | MIT | 3D rendering and post-processing |
| [ws](https://github.com/websockets/ws) | MIT | Node.js WebSocket server |
| [qrcode](https://github.com/soldair/node-qrcode) | MIT | LAN join QR code generation |
| [@gltf-transform/core, extensions, functions](https://github.com/donmccurdy/glTF-Transform) | MIT | glTF optimization, dedup, and texture compression |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) | MIT | Meshopt geometry compression and decoding |
| [sharp](https://github.com/lovell/sharp) | Apache-2.0 | Build-time WebP/PNG texture processing |
| [vite](https://github.com/vitejs/vite) | MIT | Frontend dev server and bundler |
| [typescript](https://github.com/microsoft/TypeScript) | Apache-2.0 | Type checking and compilation |
| [vitest](https://github.com/vitest-dev/vitest) | MIT | Unit test runner |

Refer to each dependency's installed package directory for full copyright and license texts.
