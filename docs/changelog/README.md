# 方案变更记录（Changelog）规范与索引

本目录用于记录 `docs/specs/` 方案的全部历史变更、评审结论与关键决策，确保每次演进都可追溯、可复盘。

---

## 1. 强制留痕规则

> **铁律**：凡对本方案目录下的文档（`README.md`、`01`~`04` 及后续新增方案文件）进行设计修订、接口/Schema 调整、评审结论归档或里程碑更新，**必须**同步完成以下两步：
> 1. 在 `changelog/` 目录下新增一条独立变更记录文件。
> 2. 在本文件下方的「变更索引表」中追加对应条目（按时间顺序排列，最新条目在最前或按序号递增均可，本项目统一按**序号递增追加**，便于审阅演进脉络）。

---

## 2. 文件命名规范

格式：`YYYYMMDD-NN-<short-slug>.md`

- `YYYYMMDD`：变更日期（本地时间，如 `20261230`）。
- `NN`：当日两位递增序号（`01`、`02`、`03`…）。
- `<short-slug>`：简短英文摘要，仅使用小写字母、数字与连字符（`a-z0-9-`）。

示例：`20261230-01-init-baseline-and-review.md`

---

## 3. 变更类型标签

| 标签 | 含义 | 适用场景 |
| :--- | :--- | :--- |
| `init` | 立项基线 | 记录初始方案版本与文档边界 |
| `review` | 方案评审 | 归档技术审计、风险与问题清单（即使尚未改正文） |
| `fix` | 缺陷修复 | 修复公式、坐标系、Schema、API 或跨文档不一致 |
| `feat` | 新增设计 | 新增玩法、协议、校验规则或管线能力 |
| `decision` | 关键决策 | 记录方案取舍理由（如预算放宽、机制简化） |
| `chore` | 流程与目录 | 新增目录、调整文档结构或维护规范 |

---

## 4. 标准记录模板

```markdown
# <变更标题>

- **日期**：YYYY-MM-DD
- **序号**：YYYYMMDD-NN
- **类型**：`fix` / `feat` / `review` / `decision` / `chore`
- **触发原因 / 关联提交**：<说明来源或 git commit>
- **涉及文件**：
  - `../specs/xx-xxx.md`

## 一、变更背景

<说明为什么要做这次变更或评审>

## 二、变更明细

| 编号 | 文档与章节 | 变更前 | 变更后 | 原因 |
| :--- | :--- | :--- | :--- | :--- |

## 三、影响范围与兼容性

<是否影响导出脚本、JSON Schema、前后端协议或资产规范>

## 四、待办 / 待确认项

- [ ] <后续行动或需确认的决策点>
```

---

## 5. 变更索引表

| 序号 | 日期 | 类型 | 记录文件 | 摘要 |
| :--- | :--- | :--- | :--- | :--- |
| `20261230-01` | 2026-12-30 | `init` / `chore` / `review` | [20261230-01-init-baseline-and-review.md](./20261230-01-init-baseline-and-review.md) | 建立 `changelog/` 留痕规范、归档立项初始基线，并记录首轮全面评审发现的 15 项问题（P0×6 / P1×6 / P2×3）；`01`~`04` 正文待确认后修订。 |
| `20261230-02` | 2026-12-30 | `fix` / `decision` | [20261230-02-apply-review-fixes.md](./20261230-02-apply-review-fixes.md) | 落实首轮评审全部 15 项修订及 4 项用户确认决策（Draw Call ≤ 90、纯 HTTP、空中复用 `boost` + `traffic_cone` 仅向前、曲率内线修正 `1 - κ*d`），Phase 0 规范契约闭环。 |
| `20261230-03` | 2026-12-30 | `feat` / `decision` / `chore` | [20261230-03-phase0-1-readiness-and-plan.md](./20261230-03-phase0-1-readiness-and-plan.md) | 补齐物理常量表、联机消息 Schema、`catalog.json`、`generate_palette.py`、灰盒道具规范，固化 8 项执行决策（`fillToRacers`、中途观战、零框架 UI、DeepSeek-Flash + 2 次打回接管），新增 `05-implementation-plan.md`。 |
| `20261230-04` | 2026-12-30 | `chore` / `decision` | [20261230-04-enable-full-pi-capabilities.md](./20261230-04-enable-full-pi-capabilities.md) | 应用户要求切换为 `pi --approve --session-id cycle-racing-mvp` 全能力模式，完整启用项目级 Blender MCP、Context7、`subagent`、`task_update`、`managed-processes` 及内置 Skills。 |
| `20261231-01` | 2026-12-31 | `chore` / `decision` | [20261231-01-phase0-1-milestone-done.md](./20261231-01-phase0-1-milestone-done.md) | 归档 Phase 0/1 里程碑完成：勾选路线图对应项，记录 `pnpm test`/`build`/`typecheck` 基线回归全部通过。 |
| `20261231-02` | 2026-12-31 | `feat` / `decision` / `chore` | [20261231-02-phase2-implementation-plan.md](./20261231-02-phase2-implementation-plan.md) | 新增 `06-phase2-implementation-plan.md`：拆分 `T2.1`~`T2.7`，固化道具/尾流/橡皮筋默认参数、最小协议扩展、AI 补位生命周期与性能红线。 |
| `20261231-03` | 2026-12-31 | `feat` / `fix` / `decision` / `chore` | [20261231-03-phase2-implementation.md](./20261231-03-phase2-implementation.md) | 完成 Phase 2 实施：6 道具闭环、尾流/压弯/橡皮筋、AI 补位与断线托管、Web Audio、小地图/HUD/特效；单测 127 通过并完成双端冒烟。 |
| `20261231-04` | 2026-12-31 | `feat` / `fix` / `test` / `decision` / `chore` | [20261231-04-phase2-test-hardening.md](./20261231-04-phase2-test-hardening.md) | 测试加固与缺陷修复：补 `magnetTimer` 协议与预测、设置/音频/HUD/NetClient/AI/道具边界测试至 165 通过；修复磁力预测、音频拒绝/释放、AI 道具延迟、HUD 道具槽与冲线慢动作；完成 PC/手机 E2E 与 `report.json` 更新。 |
| `20261231-05` | 2026-12-31 | `feat` / `decision` / `chore` / `test` | [20261231-05-phase3-procedural-assets-and-ai-difficulty.md](./20261231-05-phase3-procedural-assets-and-ai-difficulty.md) | 完成 Phase 3 可自动化初版：程序化 2 辆正式车/骑手 6 动画 + 13 个道具头饰装饰 + 阳光海滨/霓虹都市双主题赛道 + 昼夜天空预设 + AI 难度三档；隐藏灰盒车/道；测试 176、管线 150 项、PC/手机 E2E 通过，结清人工交接清单。 |
| `20261231-06` | 2026-12-31 | `feat` / `decision` / `test` / `chore` | [20261231-06-modeling-optimization-group1-vehicles.md](./20261231-06-modeling-optimization-group1-vehicles.md) | 全面优化建模 G1：新增共享顶点几何工具与参数化车辆/骑手生成器（圆管车架、传动细节、放样骑手、关节混合蒙皮）、IK 求解的 6 套动作、曲柄同步纯函数与客户端接入；面数上限与手机端预算上调；管线测试 190 项、单元测试 183 项、真实浏览器验证通过，待人工看图确认。 |
| `20261231-07` | 2026-12-31 | `feat` / `fix` / `decision` | [20261231-07-modeling-optimization-group2-items-hats.md](./20261231-07-modeling-optimization-group2-items-hats.md) | 全面优化建模 G2：3 个道具与 4 款头饰用共享顶点工具重做；`Mount_Hat` 下移到头盔顶点下方 5 cm 使头饰箍在头盔上；修复 `formal_props` 缺失导入；同步 `03`/`04` 的资产清单与面数校验。 |
| `20261231-08` | 2026-12-31 | `feat` / `decision` / `test` | [20261231-08-modeling-optimization-group3-decor.md](./20261231-08-modeling-optimization-group3-decor.md) | 全面优化建模 G3：6 种装饰重做并新增帆船/礁石/救生塔/云朵/汽车/行人/公交站/广告塔；实例 `anim` 元数据与客户端 `decorAnimation.ts` 动效（轻晃/飘移/行驶/挥手）；管线新增装饰实例总面数门槛。 |
| `20261231-09` | 2026-12-31 | `feat` / `fix` / `decision` / `test` / `chore` | [20261231-09-modeling-optimization-group4-tracks.md](./20261231-09-modeling-optimization-group4-tracks.md) | 全面优化建模 G4：两条赛道重新设计（各 1,000 m、密集机关、35 个装饰实例、动效实例）；修正预览远裁剪；同步单测期望；全量验证（单测 194、管线 270 项、手机端 ≤ 108 DC / ≤ 148k 面）通过。 |
| `20261231-10` | 2026-12-31 | `fix` | [20261231-10-fix-mobile-boost-meter-and-resize.md](./20261231-10-fix-mobile-boost-meter-and-resize.md) | 修复氮气条因纵向 flex 被撑成 240px 高竖立胶囊（移动端画面中央巨型元素）；`#app` 改为跟随固定视口；画布监听 orientationchange/visualViewport/ResizeObserver；微信横幅下移竞速 HUD；断点扩到大屏 iPhone 横屏 956×440。 |
| `20261231-11` | 2026-12-31 | `feat` / `fix` | [20261231-11-mobile-portrait-support.md](./20261231-11-mobile-portrait-support.md) | 手机竖屏支持：移除强制横屏蒙层；新增 `cameraRig` 竖屏追击相机（FOV 78°/+12°、机位更高更远）与 6 项单测；竖屏 HUD/触控布局覆盖 320px 宽；微信横幅避让；云朵无光照材质修复暗绿色块。 |
| `20270101-01` | 2027-01-01 | `feat` / `fix` / `test` / `decision` / `chore` | [20270101-01-visual-overhaul-refined-lowpoly.md](./20270101-01-visual-overhaul-refined-lowpoly.md) | 视觉整体升级（用户选定方案 A 精致卡通低模）：色板 PBR 数据贴图 + 世界坐标程序化细节着色器、4 段天空/PMREM 环境反射/Neutral 色调映射、手机中档默认软阴影与自适应降分辨率、近景追击相机、Blender 车架清漆/骑行服布面拆分、手工 `.blend` 登记保护与测试、界面玻璃质感统一；单测 212、管线 276 项通过。 |
| `20270101-02` | 2027-01-01 | `fix` / `test` / `review` / `chore` | [20270101-02-audit-and-real-device-review.md](./20270101-02-audit-and-real-device-review.md) | 全量审核与移动端仿真复核：修复赛道 `meshopt` 位置量化导致标线 Z-Fighting、海滨栈桥亭/小屋屋顶错位、手机自适应分辨率未生效与首 3s 永久降档、iOS 音频 `interrupted` 恢复、多视口 HUD/微信横幅/设置层级/输入框 16px、Three.js 0.188 阴影警告、海面摩尔纹与霓虹路面高光；并同步文档与清理过时状态。 |
| `20270101-03` | 2027-01-01 | `feat` / `decision` / `chore` | [20270101-03-product-roadmap-blueprint.md](./20270101-03-product-roadmap-blueprint.md) | 归档 `v0.2 → v1.0` 产品玩法与功能中长期演进蓝图（`09-product-roadmap.md`）：领奖台、大奖赛、轻度车型特性、轻社交与反馈、新赛道/新车/新道具建模、全模式矩阵、`/tv` 大屏投屏、PostgreSQL 可选持久化、匿名档案/可选口令认领与内网 K3s 部署规划。 |
| `20270101-04` | 2027-01-01 | `feat` / `test` / `chore` | [20270101-04-v02-implementation.md](./20270101-04-v02-implementation.md) | 落地 `v0.2`：轻度车型特性与公平开关、多赛道积分大奖赛、3D 领奖台、大厅实时改装与房主踢人/取消发车、计时与特技反馈、车铃/表情气泡与观战喝彩、PostgreSQL 可选持久化 + 匿名档案/口令认领、`deploy/k3s/` 清单与单测。 |
| `20270101-05` | 2027-01-01 | `feat` / `test` / `chore` | [20270101-05-v03-content-expansion.md](./20270101-05-v03-content-expansion.md) | 落地 `v0.3`：新增 4 条 Blender 主题赛道（林道/雪镇/峡谷/云端糖果）、3 辆正式车（BMX/厚胎巡航/复古钢架）、4 种聚会道具（6→10）、4 款头饰（4→8）、4 套天空/天气粒子与 4 首原创 BGM。 |
| `20270101-06` | 2027-01-01 | `feat` / `test` / `chore` | [20270101-06-v04-modes-ghost-tv.md](./20270101-06-v04-modes-ghost-tv.md) | 落地 `v0.4`：新增淘汰赛、红蓝团队对抗、疯狂道具乱斗、计时挑战影子幽灵车（`ghost_replays` + `/api/ghosts/:trackId`）与独立只读 `/tv` 导播投屏入口。 |
| `20270101-07` | 2027-01-01 | `feat` / `test` / `chore` | [20270101-07-v10-ecosystem-and-ops.md](./20270101-07-v10-ecosystem-and-ops.md) | 落地 `v1.0`：活动主题定制配置、`ADMIN_TOKEN` 管理/清榜/CSV 导出接口、PWA Manifest + Service Worker、社区 Mod 脚手架与运维指南。 |
| `20270101-08` | 2027-01-01 | `feat` / `decision` / `chore` | [20270101-08-ultra-hd-blender-tripo-plan.md](./20270101-08-ultra-hd-blender-tripo-plan.md) | 归档 `14-ultra-hd-blender-tripo-plan.md`：固化 Blender + Tripo 极高画质分工、极致发烧档预算、RustFS 私有桶存储/源归档与 `/assets-hd/*` 内网代理方案，以及 `sunny_seaside` + `road_bike` 试点计划。 |
| `20270101-09` | 2027-01-01 | `feat` / `test` / `chore` | [20270101-09-ultra-hd-pilot-implemented.md](./20270101-09-ultra-hd-pilot-implemented.md) | 落地 Phase U1 + 纯 Blender 试点：`--profile ultra`、HD 构建/RustFS SigV4 同步、K3s 私有桶与 `/assets-hd/*` 流式代理、`sw.js` 排除、客户端 `ultra` 档、`road_bike`/`sunny_seaside` HD 试点；`pnpm check`、278 项管线测试与在线浏览器对比/联机/手机隔离验证通过。 |
| `20270101-10` | 2027-01-01 | `feat` / `test` / `chore` | [20270101-10-polyhaven-4k-ultra-hd.md](./20270101-10-polyhaven-4k-ultra-hd.md) | 纯 Blender + Poly Haven 4K CC0 全量升级：下载并调色 9 套 4K/2K 材质，批量替换并构建全部 38 个 HD `.glb`（运行时 365 MB + 源归档 1.87 GB 同步至私有 RustFS），在线实测 95.8 MB 海滨赛道流式加载零报错、Pod 内存 61Mi。 |
| `20270101-11` | 2027-01-01 | `feat` / `perf` / `test` / `chore` | [20270101-11-ktx2-shared-texture-pipeline.md](./20270101-11-ktx2-shared-texture-pipeline.md) | 接入 KTX2 显存压缩与共享贴图库（本地 Basis WASM、零 CDN）：32 张共享 PBR 母版 + 内嵌 KTX2 重打包，`runtime/v1/` 365 MB → 100.23 MB，海滨 + 7 道具下载 194 MB → 68.47 MB、显存 ~2.1 GB → ~131 MB。 |
| `20270101-12` | 2027-01-01 | `feat` / `perf` / `test` / `docs` | [20270101-12-ultra-hd-preload-and-idb-cache.md](./20270101-12-ultra-hd-preload-and-idb-cache.md) | Ultra HD 体验升级：切至「极高」立即全量并发预加载全部高清资源（`#hd-progress-banner` 实时总进度条 + 中止保护），接入兼容局域网 HTTP/HTTPS 的 IndexedDB 版本化双表缓存（按 `sha256` 前 12 位增量更新、孤儿清理、损坏自愈）与设置面板「清理高清缓存」按钮。 |
| `20270101-13` | 2027-01-01 | `feat` / `decision` / `chore` | [20270101-13-shenzhen-bay-track.md](./20270101-13-shenzhen-bay-track.md) | 新增 `shenzhen_bay`（深圳湾滨海环道）OSM 实景驱动赛道（`1209.0 m`、晴朗蓝天白昼 `shenzhen_day`、单侧海湾着色器、春笋/春茧/星光桥/后海楼群/深圳湾大桥），并同步规划与本地构建标准包（`6.78 MB`）及 Ultra HD KTX2 包（`12.08 MB`）。 |
| `20270102-01` | 2027-01-02 | `feat` / `decision` / `chore` | [20270102-01-v12-implementation-plan.md](./20270102-01-v12-implementation-plan.md) | 归档 `16-v1.2-implementation-plan.md`：规划 `v1.2` 飞跃派对（免费小跳避障、7 条老赛道机关与地形焕新、镜像/反向跑法、趣味规则词条、大厅投票选图与 7 个 Blender 新道具）。 |
| `20270102-02` | 2027-01-02 | `feat` / `test` / `chore` | [20270102-02-v12-implemented.md](./20270102-02-v12-implemented.md) | 落地 `v1.2.0`：免费小跳避障、7 图地形/动态机关改造与 7 个 Blender 新资产、镜像/反向变体、6 种趣味词条与 10s 大厅投票选图。 |
| `20270102-03` | 2027-01-02 | `feat` / `decision` / `chore` | [20270102-03-v13-implementation-plan.md](./20270102-03-v13-implementation-plan.md) | 归档 `17-v1.3-implementation-plan.md`：规划 `v1.3` 抢皇冠大乱斗、赛后 5s 高光回放、4 个轻度搞怪新道具、`water_park` 新赛道与 `cargo_trike` 新车型。 |
| `20270102-04` | 2027-01-02 | `feat` / `test` / `chore` | [20270102-04-v13-implemented.md](./20270102-04-v13-implemented.md) | 落地 `v1.3.0`：抢皇冠大乱斗、5s 高光回放、4 个新道具（10→14）、`water_park` 新赛道（#8）、`cargo_trike` 新车型（#6）与新 Blender props。 |
| `20270102-05` | 2027-01-02 | `feat` / `decision` / `chore` | [20270102-05-v14-implementation-plan.md](./20270102-05-v14-implementation-plan.md) | 归档 `18-v1.4-implementation-plan.md`：规划 `v1.4` 西湖风韵环湖道、发条玩具工厂、2 辆新车、2 个新道具与 4 套一键派对剧本。 |
| `20270102-06` | 2027-01-02 | `feat` / `test` / `chore` | [20270102-06-v14-implemented.md](./20270102-06-v14-implemented.md) | 落地 `v1.4.0`：`west_lake` 与 `toy_factory` 新赛道（共 10 条）、`recumbent_bullet` 与 `folding_pocket` 新车（共 8 辆）、`magnet_confetti` 与 `ghost_soda`（共 16 道具）及 4 套一键派对剧本。 |
| `20270102-07` | 2027-01-02 | `feat` / `decision` / `chore` | [20270102-07-v20-upgrade-plan.md](./20270102-07-v20-upgrade-plan.md) | 归档 `19-v2.0-upgrade-plan.md`：锁定 `v2.0` 全面技术栈升级蓝图（Rapier 3D 60Hz 权威物理 + 自动直立、Colyseus 二进制增量同步、SolidJS + Tailwind v4、Three.js 渲染跃迁 + 实验 WebGPU/TSL、AudioWorklet + HRTF、11 赛道 4K PBR/KTX2 + 碰撞/LOD、Drizzle/Biome/Playwright/`/metrics` 及 `P0 → P7` 门禁）。 |
| `20270102-08` | 2027-01-02 | `feat` / `decision` / `test` | [20270102-08-v20-implemented.md](./20270102-08-v20-implemented.md) | 落地 `v2.0.0` 全面升级：Rapier 3D 60Hz + Colyseus 0.18 + SolidJS/Tailwind v4 + `pmndrs/postprocessing`/CSM/N8AO/实验 WebGPU+TSL + AudioWorklet/HRTF + Drizzle ORM + Biome + `/metrics` + 全 11 赛道碰撞/LOD 与 4K KTX2 高清包（本地 `377 MB`）；全量 325 单测、管线测试与 Playwright E2E 通过。 |
