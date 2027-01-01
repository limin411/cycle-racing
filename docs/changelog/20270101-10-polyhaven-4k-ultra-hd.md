# 纯 Blender + Poly Haven 4K CC0 全量 Ultra HD 升级与实测记录

- **日期**：2027-01-01
- **序号**：`20270101-10`
- **类型**：`feat` / `test` / `chore`
- **触发原因 / 关联记录**：接续 `20270101-09`；因 Tripo Studio 免费账号限制 `.glb` 导出与 `DCC Bridge`，用户确认改走 **纯 Blender + Poly Haven 4K CC0 贴图** 路线，升级全部 38 个 Ultra HD 资产并提交验收。
- **涉及文件**：
  - 新增：`scripts/fetch-polyhaven-4k.py`、`blender/scripts/build_textures_hd.py`、`blender/scripts/apply_hd_textures.py`
  - 修改：`blender/scripts/build_hd_pilot.py`、`./README.md`
  - RustFS（不入 Git）：`s3://cycle-racing-hd/runtime/v1/`（365 MB，38 个 `.glb`）、`s3://cycle-racing-hd/sources/v1/blender-hd/`（1.2 GB）、`s3://cycle-racing-hd/sources/v1/textures-4k/`（665 MB）

## 一、Poly Haven 4K CC0 材质清单（9 套 / 27 文件）

| 角色 | Poly Haven ID（CC0 1.0） | 成品分辨率（`textures-4k/final/`） |
| :--- | :--- | :--- |
| `asphalt`（含 `sunny` / `wet`） | `clean_asphalt` | 4096² 反照率 + 2048² 无损法线/粗糙度 |
| `bark` | `palm_tree_bark` | 4096² 反照率 + 2048² 无损法线/粗糙度 |
| `concrete` | `concrete_floor_01` | 4096² 反照率 + 2048² 无损法线/粗糙度 |
| `grass` | `leafy_grass` | 4096² 反照率 + 2048² 无损法线/粗糙度 |
| `plaster`（含 `cream`） | `beige_wall_001` | 4096² 反照率 + 2048² 无损法线/粗糙度 |
| `rock` | `rock_face_03` | 4096² 反照率 + 2048² 无损法线/粗糙度 |
| `roof` | `ceramic_roof_01` | 4096² 反照率 + 2048² 无损法线/粗糙度 |
| `sand` | `coast_sand_01` | 4096² 反照率 + 2048² 无损法线/粗糙度 |
| `wood` | `wood_floor` | 4096² 反照率 + 2048² 无损法线/粗糙度 |

## 二、全量资产与包体（38/38 已上线 RustFS）

- **车辆（5 辆）**：`road_bike` / `aero_vintage`（59,088 面 / 669 KB），`mountain_bike` / `bmx_trick` / `cruiser_fat`（对称保护 54,164 面 / ~706 KB）。
- **赛道（6 条）**：`sunny_seaside`（95.81 MB）、`forest_trail`（50.86 MB）、`desert_canyon`（39.40 MB）、`neon_city`（27.20 MB）、`snow_village`（21.96 MB）、`sky_park`（13.56 MB）。
- **道具/头饰/装饰（27 个，全量 1 级角折痕平滑 + `rock` 微雕刻 + `item_box`/`cloud` 保留中心原点）**：`lifeguard_tower`（24.87 MB）、`spectator_stand`（22.11 MB）、`rock`（21.97 MB）、`tree_palm`（8.98 MB）、`tree_pine`（8.95 MB）、`bus_stop`（8.31 MB）、`sailboat`（8.18 MB）、`beach_umbrella`（5.86 MB），其余 19 个轻资产 `26 KB ~ 320 KB`。

## 三、在线实测结果（`http://192.168.8.190:30380`）

- 全部 12 项 `sunny_seaside` HD 资源 `HTTP 200`（`road_bike` 命中浏览器 immutable 缓存 `7 ms`），**零 JS 报错**。
- `sunny_seaside` `track.glb`（95.81 MB）局域网流式加载 **15.2 s**；K3s Pod 内存仅 **`61Mi / 512Mi`**。
- 大厅：`1,372,994` 面 / `291` DC / `59.4 FPS` / `jsHeapMB: 507`。
- 8 人局内竞速（无头 Chromium 软件渲染）：`1,344,828` 面 / `461` DC / `24.9~37 FPS`（见截图左上角 `37 FPS · 461 DC`） / `jsHeapMB: 495`。
- 对比截图：`build/e2e/ultra-4k-seaside-lobby.png`、`build/e2e/ultra-4k-seaside-race.png`。

## 四、待用户验收与可选微调

- [ ] **真机独显验收**：在 `http://192.168.8.190:30380` 切换「极高（高清模型）」体验各赛道（海滨/霓虹/林道/峡谷/雪镇/糖果乐园），确认实际 FPS 与显存舒适度。
- [ ] **可选小优化**：① 仅当 `totalBytes >= 2 MB` 时显示 `正在加载高清资源…` Toast，避免开赛加载单辆 0.7 MB 车辆/道具箱时闪出提示；② 若实测某电脑在 `sunny_seaside` 帧率偏紧，可将 `albedo` 从 `4096` 调至 `2048` 或接入 `KTX2` GPU 压缩纹理。
- [ ] **Git 提交/推送授权**：验收通过后授权执行 `git commit` + 推送（推送 Gitea 会触发 Jenkins 固化部署）。
