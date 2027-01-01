# Changelog

All notable user-facing changes to **Cycle Racing** are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

> Internal engineering decision logs and milestone notes are archived in [docs/changelog/](./docs/changelog/README.md) (in Simplified Chinese).

## [0.1.0] - 2027-01-01

### Added

- **LAN multiplayer core**: Single-command Node.js HTTP + WebSocket server (`30 Hz` authoritative simulation), automatic physical IPv4 discovery, QR code joining, up to 8 racers, AI backfill (`easy` / `medium` / `hard`), and automatic disconnect takeover.
- **Arcade cycling & party gameplay**: Slipstream drafting, sprint boosts, start burst timing, ramp jumps, gentle rubber-banding, and 6 party items (`energy_drink`, `banana_peel`, `traffic_cone`, `crosswind_gust`, `aero_shield`, `slipstream_magnet`).
- **Stylized-PBR 3D assets & pipeline**: `road_bike` and `mountain_bike` with IK-rigged rider and 6 animation clips, 4 wearable party hats, 14 animated/static scenery props, 2 themed tracks (`sunny_seaside`, `neon_city`), custom ocean shader, weather VFX, bloom post-processing, and `Blender -> GLB -> gltf-transform/Meshopt` automation.
- **Procedural Web Audio BGM & SFX**: 4 original 64-step synthesized loops (`lobby`, `sunny_day`, `neon_night`, `results`) with final-lap tempo/pitch boost, jukebox selector, independent mute/volume, and `M` shortcut.
- **Custom candy-party UI & cross-device support**: Custom portal dropdowns (`CustomSelect`, zero native `<select>`), desktop keybind legend, fullscreen mode (`F` shortcut + cross-browser `webkit*` support), persisted settings, and portrait/landscape mobile touch controls.
- **In-game internationalization (`en`, `zh-CN`, `zh-TW`)**: Runtime language switcher with auto-detection, localized UI, items, tracks, vehicles, hats, BGM track names, awards, toasts, and LAN notices.
- **Open-source engineering standards**: MIT licensing across all workspace packages, multilingual READMEs (`en`, `zh-CN`, `zh-TW`), reorganized `docs/` hub, Vite dev proxy & chunk splitting, Docker & Compose packaging, GitHub Actions CI & Release workflows, Dependabot, Issue/PR templates, `.editorconfig`, `.gitattributes`, `.node-version`, `.env.example`, and automated docs-link / no-native-select guards.
