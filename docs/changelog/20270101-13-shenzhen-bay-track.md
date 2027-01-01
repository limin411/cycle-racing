# 新增深圳湾滨海环道（`shenzhen_bay`）OSM 实景驱动赛道与 Ultra HD 双档规划

- **日期**：2027-01-01
- **序号**：20270101-13
- **类型**：`feat` / `decision` / `chore`
- **触发原因 / 关联提交**：应用户需求落地基于真实城市场景（深圳市南山区深圳湾）的 `B + C` 双档赛道（晴朗蓝天白昼），同步规划并本地构建 Ultra HD 包
- **涉及文件**：
  - `../specs/15-shenzhen-bay-track-plan.md`
  - `../specs/README.md`
  - `../../THIRD_PARTY_NOTICES.md`
  - `../../blender/data/shenzhen_bay_osm.json`
  - `../../blender/scripts/fetch_shenzhen_bay_osm.py`
  - `../../blender/scripts/build_textures_szbay.py`
  - `../../blender/scripts/formal_track_shenzhen_bay.py`
  - `../../blender/scripts/build_hd_pilot.py`
  - `../../blender/scripts/test_pipeline.py`
  - `../../blender/manual_assets.json`
  - `../../scripts/check-track-clearance.mjs`
  - `../../packages/shared/src/assets/index.ts`
  - `../../packages/shared/src/assets/tracks/shenzhen_bay.meta.json`
  - `../../packages/shared/src/assets/catalog.json`
  - `../../packages/client/src/engine/oceanShader.ts`
  - `../../packages/client/src/engine/TrackScene.ts`
  - `../../packages/client/src/engine/skyPresets.ts`
  - `../../packages/client/src/i18n/{zh-CN,zh-TW,en}.ts`

## 一、变更背景

在现有 6 条虚构主题赛道基础上，验证并落地真实城市场景路线：**深圳市南山区深圳湾**（深圳人才公园内湖与星光大道、中国华润大厦「春笋」、深圳湾体育中心「春茧」、后海金融总部基地天际线、深圳湾公路大桥及对岸香港远山轮廓），同时满足以下原则：
1. 采用 **B + C 路线**：由 OpenStreetMap 真实数据驱动轮廓与高度，保持明快 Stylized-PBR 风格统一，并与 Ultra HD 包共享同一物理样条和 `.meta.json`。
2. 时段氛围为**晴朗蓝天白昼**（新增 `shenzhen_day` 天空预设）。
3. 零商业商标、离线可复现构建、严格遵守 OSM ODbL 1.0 署名规范。

## 二、变更明细

| 编号 | 模块 | 变更内容 |
| :--- | :--- | :--- |
| 1 | 方案规范 | 新增 `docs/specs/15-shenzhen-bay-track-plan.md`（标准包 + Ultra HD 4K/KTX2/RustFS 同步规划）并更新 `docs/specs/README.md` 与 `THIRD_PARTY_NOTICES.md` |
| 2 | OSM 数据 | 新增 `fetch_shenzhen_bay_osm.py` 与固化快照 `blender/data/shenzhen_bay_osm.json`（海岸线 171 点、人才公园 35 点、内湖 91 点、6 处地标、110 栋真实轮廓与高度建筑、大桥轴线） |
| 3 | 贴图与建模 | 新增 `build_textures_szbay.py`（11 张原创深圳湾幕墙/菱格/编织壳/红砖绿道/横幅/广告牌贴图，同步生成 2K 版至 gitignored `blender/textures-4k/final/`）及 `formal_track_shenzhen_bay.py` 生成 `shenzhen_bay.blend`（总长 `1209.0 m`、103 栋过滤后真实轮廓楼宇、157 个实例化道具） |
| 4 | 引擎渲染 | 新增 `shenzhen_day` 天空预设；升级 `oceanShader.ts` 新增 `coastalMode: 'bay'` 单侧海湾渐变遮罩并由 `TrackScene.ts` 绑定 `MAT_Water_ShenzhenBay`（不影响 `sunny_seaside`） |
| 5 | 渲染审查与修复 | 经 Blender EEVEE 多视角截图复核，修复起终点横幅/广告牌反向 UV 镜像、内湖与陆地凹多边形耳切三角化消除 Z-Fighting、陆地岸线平滑收口、远山山峰凹陷、大桥塔顶灯帽悬空及玻璃金属度过暗问题 |
| 6 | 双档构建 | 为 `build_hd_pilot.py` 增加 `--id` 单资产参数；标准 `track.glb` 压缩后 `6.78 MB`（`primitives=28`）；本地 Ultra HD `track.glb`（KTX2 + 4K/2K 贴图，`392,784 tris`）压缩后 `12.08 MB`（`primitives=28`） |

## 三、影响范围与兼容性

- 现有 6 条赛道与所有车辆/道具/物理参数保持零改动兼容。
- 线上 K3s RustFS 高清桶**尚未推送**，本地已生成 `build/hd-dist/tracks/shenzhen_bay/track.glb` 与更新后的 `catalog-hd.json`；人工实机确认后可按需执行 `pnpm assets:sync-hd` 上线。

## 四、待办 / 待确认项

- [ ] 人工打开浏览器实机体验 `shenzhen_bay`（`high` 与 `ultra` 画质对比、追击视角观感与海湾着色器过渡）
- [ ] 确认效果后执行 `pnpm assets:sync-hd` 将 `shenzhen_bay` Ultra HD 包同步至私有 RustFS 桶
- [ ] 可选：后续若需进一步拉高地标雕刻精度，可按 `15-shenzhen-bay-track-plan.md` §5.2 引入 Tripo Studio 精修 `spring_cocoon`、观景亭与红树林湿地丛
