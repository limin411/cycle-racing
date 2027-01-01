# Ultra HD（Phase U1 + 纯 Blender 试点）落地与端到端验证记录

- **日期**：2027-01-01
- **序号**：`20270101-09`
- **类型**：`feat` / `test` / `chore`
- **触发原因 / 关联记录**：接续 `20270101-08`（`14-ultra-hd-blender-tripo-plan.md`），完成全部可自动化工程、RustFS 私有桶部署、纯 Blender 试点（`road_bike` + `sunny_seaside`）、K3s 上线与端到端实测；仅保留需要人类账号/审美的 Tripo 网页出稿与最终视觉验收。
- **涉及文件**：
  - Blender / 脚本：`blender/scripts/common/validator.py`、`export_vehicle.py`、`export_track.py`、`export_prop.py`、`test_pipeline.py`、`blender/scripts/build_hd_pilot.py`、`scripts/build-assets-hd.mjs`、`scripts/sync-assets-hd.mjs`、`.gitignore`、`package.json`
  - 服务端 / 部署：`packages/server/src/http/hdAssetsProxy.ts`、`hdAssetsProxy.test.ts`、`packages/server/src/index.ts`、`.env.example`、`deploy/k3s/01-secret.example.yaml`、`02-deployment.yaml`、`README.md`
  - 客户端：`packages/client/public/sw.js`、`packages/client/src/engine/AssetManager.ts`、`AssetManager.test.ts`、`TrackScene.ts`、`VehicleView.ts`、`lobbyShowcase.ts`、`packages/client/src/ui/AppUI.ts`、`settingsStorage.ts`、`settingsStorage.test.ts`、`packages/client/src/i18n/{en,zh-CN,zh-TW}.ts`、`packages/client/src/main.ts`
  - 文档：`../specs/14-ultra-hd-blender-tripo-plan.md`、`./README.md`

## 一、实施摘要

| 模块 | 内容 |
| :--- | :--- |
| **校验与导出 `--profile ultra`** | `validator.py` 新增 `standard` / `ultra` 预算表（`ultra`：车辆 60k/80k、赛道 560k/720k、`hat_*`/`item_*` 20k、装饰 45k）；三个导出脚本支持 `--profile`，默认 `standard` 零破坏。 |
| **HD 构建与 RustFS 同步** | 新增 `build-assets-hd.mjs`（`blender/hd/` 增量导出、`2048`/`4096` WebP、赛道保 `float32 POSITION`、输出带 `sha256`/`version`/`sizeBytes` 的 `catalog-hd.json`）和纯 Node SigV4 `sync-assets-hd.mjs`（支持 `--ensure-bucket`、`--verify`、`--sources`、HEAD SHA-256 去重、`catalog-hd.json` 末位原子上传）。 |
| **RustFS 与 K3s Secret** | 在 `192.168.8.190` RustFS 创建私有桶 `cycle-racing-hd`（匿名 GET 返回 `403`）；向 `/root/k3s/credentials/cycle-racing-secret.yaml`（`0600`）写入 `HD_ASSETS_S3_*` 并注入 Deployment（`optional: true`）。 |
| **服务端 `/assets-hd/*` 流式代理** | 新增 `hdAssetsProxy.ts`：GET/HEAD + 严格白名单（阻断 `sources/` 与路径穿越）、AWS SigV4、流式 `pipe()`（零整包内存缓冲）、`Range` / `ETag` / `Cache-Control` 透传、客户端断开立即销毁上游连接、未配置返回 `404`。 |
| **客户端 `ultra` 档与 UI** | `sw.js`（`cycle-racing-v3`）显式跳过 `/assets-hd/`；`AssetManager` 支持探测 `catalog-hd.json`、流式下载进度回调、逐资产回退标准包与 `releaseHdAssets()` 安全显存释放；`TrackScene` 为 `ultra` 开启 4096² 阴影与 DPR ≤ 2.0；`AppUI` 仅桌面端展示“极高（高清模型）”。 |
| **纯 Blender 试点** | `build_hd_pilot.py` 基于标准源生成 `blender/hd/vehicles/road_bike.blend`（**59,088 面**，保 `wheelR=0.34`/`wheelbase=1.1`/17 骨/6 动画）和 `blender/hd/tracks/sunny_seaside.blend`（**102k 面**、`totalLength=1000.0571` 样条完全一致），压缩后分别为 **669 KB** 与 **19.24 MB**，已同步至 RustFS `runtime/v1/` 与 `sources/v1/blender-hd/`。 |

## 二、验证结果

- `pnpm check`（docs 52 文件 0 断链 / UI 零原生 `<select>` / typecheck / test / build）全部通过。
- `python3 blender/scripts/test_pipeline.py`：**278 checks 全部通过**（含新增 `standard` 阻断 / `ultra` 放行校验）。
- `inspect_vehicle.py` 检查 HD `road_bike.blend`：6 网格均 `invertedIslands=0`、1,623 混合权重顶点、6 套动画 `loopClosureError=0.0`、脚手对位完全达标。
- RustFS 私有性检查：`runtime/v1/catalog-hd.json` 与 `sources/v1/blender-hd/vehicles/road_bike.blend` 匿名请求均为 `HTTP 403`；二次 `pnpm assets:sync-hd -- --verify` 全部跳过（`uploaded=0 skipped=5`）。
- K3s 部署（镜像 `cycle-racing:hd-pilot-20270101152659`，`http://192.168.8.190:30380`）：
  - `/assets-hd/catalog-hd.json` `HTTP 200`（`no-cache`）；`track.glb?v=...` `HTTP 200`（`immutable`、`Range` 返回 `glTF` 头）；19.24 MB 流式传输 **3.54 s**，Pod 内存仅 **23Mi**。
  - 阻断检查：`sources/` 与 `.blend` 返回 `404`，`DELETE` 返回 `405`。
- `ego-browser` 端到端实测（零 JS 报错）：
  - PC `1280×720` `high`：`346,883` 面 / `291` DC / `60 FPS`，仅请求 `catalog-hd.json`（300 B）。
  - PC `1280×720` `ultra`：`553,605` 面 / `291` DC / `60 FPS`，进度提示 `18.5 / 19.2 MB` 正常显示，`hdCachedInSw=[]`，切回 `high` 精准恢复 `346,883` 面。
  - PC 8 人竞速 `sunny_seaside` `ultra`：`602,858` 面 / `494` DC / `60 FPS`，与同房手机 `medium` 联机正常。
  - 手机 UA `440×956`：下拉仅显示 `high`/`medium`/`low`，`/assets-hd/` 请求数为 `0`。

## 三、补充全量纯 Blender HD 资产与安全加固（同日续）

- **路径穿越前置拦截**：`packages/server/src/index.ts` 在 `new URL()` 规范化之前拦截原始 `/assets-hd/` 请求中的 `..`、`%2e` 与 `\`，直接返回 `HTTP 404`。
- **全部 5 辆正式车 + 6 条正式赛道 + 6 个海滨核心道具 HD 版已生成并同步 RustFS**（全部通过 `--profile ultra` 与 `inspect_vehicle.py` / `inspect_prop.py` 0 翻转面）：
  - 车辆（5）：`aero_vintage`（59,088 面 / 669 KB）、`road_bike`（59,088 面 / 669 KB）、`bmx_trick` / `cruiser_fat` / `mountain_bike`（对称细分前/后轮保护，54,164 面 / ~706 KB）。
  - 赛道（6）：`sunny_seaside`（19.24 MB）、`forest_trail`（9.57 MB）、`desert_canyon`（8.15 MB）、`neon_city`（7.65 MB）、`snow_village`（5.10 MB）、`sky_park`（3.53 MB）。
  - 海滨核心道具（6，纯 Blender 替代 Tripo 免费版导出受限方案）：`lifeguard_tower`（9,990 面 / 5.53 MB）、`rock`（12,768 面微雕刻 / 5.06 MB）、`tree_palm`（17,472 面 / 2.72 MB）、`sailboat`（9,608 面 / 1.70 MB）、`beach_umbrella`（13,632 面 / 1.75 MB）、`spectator_stand`（36,796 面 / 4.44 MB）。
  - 源归档（17）：全部 `blender/hd/` `.blend` 文件已同步至私有桶 `sources/v1/blender-hd/`。
- **Tripo Studio 实测结论**：`Tripo3d_Blender_Bridge` v1.1.0 已在 Blender 5.3.0 启用（仅 DCC 接收桥接）；在已登录免费账号（200 积分未消耗）实测 `H3.5` 开纹理 `65` 积分/个、`H3.0` 开纹理 `35` 积分/个，且点击「导出」弹出付费订阅墙（免费版不支持 `.glb` 导出与 `DCC Bridge`）。已零消耗关闭标签页并在 [tripo-hd-prompts.md](../guides/tripo-hd-prompts.md) 留存提示词与 12 张 1024×1024 参考图（`build/tripo-ref/`），供未来如升级 Tripo Pro 时直接启用。

## 四、待人类操作 / 最终验收项

- [ ] **Tripo 网页版出稿**（需人类账号与积分）：拖入 `build/tripo-ref/<prop>_front34.png`、参考 `docs/guides/tripo-hd-prompts.md` 提示词生成 6 个试点道具，原稿放 `build/tripo-raw/<prop>/raw.glb` 后通知继续 Blender 精修与上传上线。
- [ ] **可选 4K CC0 源贴图替换**：按需从 Poly Haven 下载 4K `Diffuse/Normal GL/Rough` 放入 `blender/textures-4k/`，替换后重导并复测显存。
- [ ] **主观美术验收 & Git 提交/推送授权**：查看 `build/e2e/ultra-pilot-*.png` 或访问 `http://192.168.8.190:30380` 体验「极高（高清模型）」；确认后授权是否 `git commit` + `push`（推送 Gitea 会触发 Jenkins 部署）。
