# 视觉整体升级（方案 A · 精致卡通低模）与手工资产流程

- **日期**：2027-01-01
- **序号**：`20270101-01`
- **类型**：`feat` / `fix` / `test` / `decision` / `chore`
- **触发原因 / 关联记录**：用户反馈“整体画面质感还是太差，很简陋”，提出是否用 Blender MCP 精修所有材质。两轮访谈确认：先出 3 张同赛道同机位 Blender 风格对比图；用户选定 **A · 精致卡通低模**；全场景 3D + 界面一次性全量重做；手工 Blender `.blend` 为正式源文件，保留自动导出/检查并放宽规则；手机预算放宽至约 200 DC / 30 万面并默认开启全套新效果。
- **涉及文件**：
  - 新增：`blender/manual_assets.json`、`packages/client/src/engine/palettePbr.ts`、`palettePbr.test.ts`、`paletteMaterial.ts`、`adaptiveQuality.ts`、`adaptiveQuality.test.ts`
  - 修改：`packages/client/src/engine/TrackScene.ts`、`AssetManager.ts`、`VehicleView.ts`、`skyPresets.ts`、`skyPresets.test.ts`、`cameraRig.ts`、`cameraRig.test.ts`、`packages/client/src/styles/main.css`、`blender/vehicles/road_bike.blend`、`blender/vehicles/mountain_bike.blend`、`blender/scripts/create_formal_assets.py`、`blender/scripts/test_pipeline.py`、`packages/client/public/assets/vehicles/*`（重新导出）
  - 文档：`../specs/02-technical-architecture.md`、`../specs/03-blender-asset-spec.md`、`../specs/04-blender-export-pipeline.md`、`../specs/08-modeling-optimization.md`、`../specs/README.md`、`./README.md`

## 一、风格对比与用户决策

| 决策点 | 结果 |
| :--- | :--- |
| 目标风格 | 先出 3 张同赛道同机位 Blender 渲染对比图 → 用户选定 **A · 精致卡通低模**（对比图保留在 `build/previews/style-compare/`） |
| 改造范围 | 3D 场景 + 大厅 / HUD / 结算界面一起升级，不逐组确认 |
| 手机性能 | 放宽到约 200 Draw Call / 30 万三角面；默认中档即开新材质、阴影、环境反射与全部效果，必要时自动降分辨率 |
| 资产制作方式 | 直接用 Blender 精修正式 `.blend`；保留自动导出/压缩/检查，放宽规则并让生成脚本不再覆盖手工文件 |

## 二、实现内容

| 编号 | 变更 | 说明 |
| :--- | :--- | :--- |
| 1 | 色板 PBR 参数系统 `palettePbr.ts` | 与 `generate_palette.py` 4×16 色块表对齐，定义每色粗糙度/金属度/发光/细节类型；生成 16×16 RGBA `DataTexture`（R=发光/2、G=粗糙度、B=金属度、A=细节类型/10），挂接为全局 `MAT_Palette` 的 `roughnessMap`/`metalnessMap`；不新增 glb 纹理、不拆网格、不加 draw call |
| 2 | 程序化细节着色器 `paletteMaterial.ts` | `onBeforeCompile` 注入世界坐标噪声/波纹（兼容合并赛道缩放与 InstancedMesh）：沥青颗粒、沙地波纹、草地斑块、木纹、动态水面涟漪与去反射水体色阶、屋瓦、拉丝金属、橡胶颗粒、泡沫；按色块注入霓虹/水面/加速带发光；`setPaletteTime` 驱动水波；Low 档关闭细节噪声 |
| 3 | 天空、光照、环境反射与色调映射 | 4 段渐变天空 + 太阳/城市辉光 + 霓虹星点；`sunny_day` 暖阳主光 + 冷补光 + 半球光 + 轻雾，`neon_night` 深靛紫夜空；Three.js `NeutralToneMapping`；`PMREMGenerator` 由天空渐变烘焙环境贴图供金属/水面反射；`PCFSoftShadowMap` 阴影随聚焦车手移动；修复路缘阴影噪点（`normalBias 0.05`） |
| 4 | 画质分层与自适应分辨率 | 手机自动进入 Medium（1024² 实时阴影、抗锯齿、完整装饰与细节、DPR ≤ 1.5）；High（PC）2048² 阴影、DPR ≤ 2；Low 保留色板 PBR/发光/天空但关闭真实阴影与细节噪声、DPR 1.0；`adaptiveQuality.ts` 每 2s 按 FPS 调整像素比（<42 降 0.15、>54 升 0.08，钳制 0.8~cap） |
| 5 | 车架清漆 / 骑行服布面拆分 | Blender 中修改两辆正式车：`Rider_Mesh` 的队服槽改为新材质 `MAT_TeamFabric`（粗糙 0.62、无清漆），`MAT_TeamColor` 设为清漆漆面（粗糙 0.24、金属 0.12、Coat 0.55，导出 `KHR_materials_clearcoat`）；`AssetManager.cloneTeamMaterial(hex, role)` 与 `VehicleView` 按角色/材质名分别克隆 |
| 6 | 追击相机取景拉近 | 横屏 FOV 62→58、后 5.6→4.8m、高 2.15→2.0m、前视 2.6→4.0m；竖屏后 8.4→7.2m、高 2.75→2.55m、前视 4.2→5.0m（保持竖屏水平 FOV 断言） |
| 7 | 界面玻璃质感统一 | 追加视觉层：玻璃卡片径向高光+深蓝渐变+内描边；主按钮/品牌徽标/标题/彩条/卡片/玩家行/准备开始按钮；HUD 胶囊/氮气条/小地图/设置按钮/触控键高光层次；结算排名/设置抽屉/Toast 统一色系；不改断点与布局 |
| 8 | 手工资产流程与管线测试 | 新增 `blender/manual_assets.json`（25 个正式 `.blend`）；`create_formal_assets.py` 默认跳过已存在登记文件（`--force` 才覆盖）；`test_pipeline.py` 新增登记表/跳过行为检查与 `Rider_Mesh` 使用 `MAT_TeamFabric`、`Frame_Body` 使用 `MAT_TeamColor` 的 GLB 检查 |

## 三、验证结果

- `pnpm typecheck` 通过；`pnpm test` **212 通过**（shared 77 / client 64 / server 71）；`pnpm build` 通过；`pnpm assets:build` 重新导出 2 辆车并通过校验/压缩/同步。
- `python3 blender/scripts/test_pipeline.py` **276 项全部通过**。
- 浏览器实测（ego-browser + CDP，控制台错误均为 `[]`）：
  - 阳光海滨 PC `1280×720` 高画质：182 DC / 233,480 面；截图 `build/e2e/final4-styleA-pc-sunny-early.png`、`final4-styleA-pc-sunny-mid.png`。
  - 霓虹都市手机竖屏 `440×956` 默认中档：110 DC / 158,524 面，FPS ~46（无头 Chromium 软件渲染）；画布 `660×1434`；HUD 无重叠；截图 `build/e2e/final6-styleA-mobile-portrait-neon.png`。
  - 手机竖屏加入/大厅与 PC 加入/大厅截图：`build/e2e/final-styleA-mobile-join.png`、`final-styleA-mobile-lobby-sunny.png`、`styleA2-join-pc.png`、`styleA2-lobby-pc.png`。
- 验收后已关闭浏览器任务空间并停止服务，`3123` 端口释放。

## 四、待办 / 待确认项

- [ ] 真机复测手机中档帧率/发热与程序化细节耗时，必要时调 `adaptiveQuality.ts` 阈值或 `skyPresets.ts` 强度。
- [ ] 人工美术验收：整体色温/饱和度、水面波纹、霓虹夜空辉光、界面质感；可继续在 Blender 中手工精修 `.blend` 后 `pnpm assets:build` 导出。
- [x] 本轮改动已随本地提交 `08e3277` 落盘（严禁 push）。
