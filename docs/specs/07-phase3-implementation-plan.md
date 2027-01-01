# 07 — Phase 3 程序化正式资产、双主题赛道与 AI 难度任务书 / 交接清单

> 本文件记录 Phase 3 可自动化初版的范围、任务验收口径、资产/构建命令与人工交接清单。
>
> **预算更新（2026-12-31）**：面数上限与手机端性能底线已由 [08-modeling-optimization.md](./08-modeling-optimization.md) 调整——车+骑手 ≤ 10,000、道具 ≤ 1,500、头饰 ≤ 1,200、装饰 ≤ 3,000、单条赛道静态 ≤ 70,000；手机端 ≤ 140 Draw Call、≤ 200,000 三角面。本文其余数字为 Phase 3 初版实测值；全面优化建模（G1~G4）后的资产与赛道实测值见 [08-modeling-optimization.md](./08-modeling-optimization.md) §5。沿用 [05-implementation-plan.md](./05-implementation-plan.md) 的协作规范：每阶段验收通过后本地 `git commit`，严禁 `git push`；`dist/`、`build/` 不提交；任何文档变更同步 `changelog/`。

---

## 1. 范围与已确认决策

| 决策项 | 结论 |
| :--- | :--- |
| 自动化范围 | 做到 Phase 3 可自动化初版：程序化正式低模车辆/骑手/道具/头饰与两条主题赛道并接入游戏；**真机多端联调与美术审美验收留给人工** |
| 正式车辆 | **追风公路车**（`road_bike`）+ **山野山地车**（`mountain_bike`），共享同一套骑手模型、骨骼与 6 套 NLA 动画；大厅只显示两辆正式车，灰盒车仅保留给自动测试 |
| 主题赛道 | **阳光海滨环道**（`sunny_seaside`，白天 `sunny_day`）+ **霓虹都市立交**（`neon_city`，夜晚 `neon_night`）；大厅只显示两条主题赛道，灰盒测试环道（`graybox_oval`）`hiddenInLobby=true` 仅留给自动测试；默认赛道为 `sunny_seaside` |
| 道具/头饰/装饰 | 现有道具/头饰/装饰全部升级为正式低模；新增 `hat_cap`、`hat_helmet`、`hat_bunny` 与 `tree_pine`、`beach_umbrella`、`spectator_stand`、`neon_sign` |
| AI 难度 | 大厅新增 **简单 / 中等 / 困难** 三档（默认中等）；`RoomConfig.aiDifficulty` 进入协议、服务端校验与 AI 行为配置；旧客户端省略字段时保留当前房间设置 |
| 性能红线 | 只守住手机端每帧 Draw Call ≤ 90、三角面 ≤ 120k；PC 端保持高画质，不为了非硬指标削减桌面装饰或光效 |
| 提交策略 | 每个里程碑验收通过后本地提交，不推送远程 |

### 1.1 不在本轮自动化范围（人工交接）

- iOS Safari / Android Chrome / 多手机同局真机长局联调与手感试玩。
- 正式美术的审美验收、局部造型/配色/灯光打磨（程序化初版已符合面数预算与规范，可继续人工微调）。
- 若未来要求 PC 端也达到 ≤ 90 Draw Call，需要另做车辆/道具/静态装饰合批优化。

---

## 2. 资产与实现清单

### 2.1 资产构建

- 生成脚本：`blender/scripts/create_formal_assets.py`（支持 `--only vehicles|props|tracks|all`）。
- 一键命令：
  - 重新生成全部正式 `.blend` 源文件：`pnpm assets:generate-formal`
  - 导出 + 压缩 + 同步 `catalog.json` / 元数据 + 清理孤儿：`pnpm assets:build --force`
  - 资产管线校验（含灰盒基线与正式资产正/负例）：`pnpm assets:test-pipeline`
  - 灰盒基线生成：`pnpm assets:generate-graybox`（仅重建 `graybox_road`/`graybox_oval`，不会覆盖正式道具/头饰/装饰）
- 色板：`blender/palettes/palette_main.png` 保留 16×16 网格，新增 Row 3 主题色（海面/沙滩/屋顶/建筑/霓虹/山林等 16 色；共 64 个命名色格）。

| 类别 | 资产 ID | 规格 |
| :--- | :--- | :--- |
| 车辆 | `road_bike`（追风公路车）、`mountain_bike`（山野山地车） | 19 变形骨（≤24）、6 套标准 NLA 动画、车轮半径 0.34/0.36m、三角面约 1.6k（≤8k）、`MAT_Palette + MAT_TeamColor` 共 8 primitive/辆 |
| 赛道 | `sunny_seaside`（阳光海滨环道） | 长度 975.2m，宽 10.9–13.0m，`sunny_day`；5 检查点、3 加速带、1 跳台、1 横风桥段、8 道具箱；棕榈/遮阳伞/路灯/看台实例化；灯塔地标 + 沙滩/浅海/深海分层 |
| 赛道 | `neon_city`（霓虹都市立交） | 长度 984.4m，宽 10.3–12.3m，`neon_night`；5 检查点、3 加速带、1 跳台、2 横风段、8 道具箱；霓虹灯牌/路灯/看台/松树实例化；高架桥墩、前景塔楼、远景天际线、地面霓虹网格 |
| 道具 | `item_box`、`item_banana`、`item_cone` | 正式低模；`item_box` 原点几何中心，其余底部贴地；各 64–216 tris（≤500） |
| 头饰 | `hat_crown`、`hat_cap`、`hat_helmet`、`hat_bunny` | 底部贴地；各 124–208 tris（≤400）；均挂载到 `Mount_Hat`（Bone Parent 到 `Head`） |
| 装饰 | `tree_palm`、`tree_pine`、`lamp_post`、`beach_umbrella`、`spectator_stand`、`neon_sign` | 各 92–540 tris（≤800）；重复装饰全部通过 `TRACK_INSTANCES` + `InstancedMesh` 渲染；`neon_sign` 带 `MAT_Emissive_Trim` 发光面板（2 primitive） |

### 2.2 协议与大厅

- `RoomConfig` 新增 `aiDifficulty: 'easy' | 'medium' | 'hard'`（默认 `medium`）；C2S `room_config` 新增可选 `aiDifficulty` 向后兼容；`AI_DIFFICULTIES` / `AI_DIFFICULTY_LABELS` / `DEFAULT_AI_DIFFICULTY` / `isAiDifficulty` 由 shared 导出。
- 服务端 `handleRoomConfig` 校验难度并在 `room_update` 广播；AI 补位与断线托管使用当前难度配置：
  - 简单：更短前瞻、更晚用道具（1.2–2.4s）、更少冲刺、周期性松油门（每 8 tick 抬一次油门）。
  - 中等：保持 Phase 2 行为（前瞻 14m、道具 0.5–1.5s、弯道阈值 0.008）。
  - 困难：更长前瞻/觅箱/避障范围、更早用道具（0.25–0.75s）、更宽弯道冲刺阈值、更强转向增益。
- 大厅新增 `AI 难度` 下拉框，并进入 `configKey`、配置摘要（`简单/中等/困难`；`fillToRacers=0` 显示未启用）。
- 默认配置：`DEFAULT_TRACK_ID='sunny_seaside'`、`DEFAULT_VEHICLE_ID='road_bike'`；`catalog.json` 支持 `hidden: true` 隐藏灰盒车/灰盒道，大厅下拉框与默认预加载均过滤隐藏项。
- 天空预设：`TrackMeta.skyPreset` 驱动 `resolveSkyPreset()`（`sunny_day` / `neon_night`）；夜晚预设调整天空渐变、清屏色、指数雾、半球光与主方向光；`__RACE_DEBUG__.skyPreset` 可观测。
- 共享静态赛道元数据新增 `sunny_seaside` 与 `neon_city`；`getTrackMeta('graybox_oval')` 仍可用（测试/调试），但大厅不可见。

---

## 3. 任务与验收结果

| 任务 ID | 交付物 | 验收 |
| :--- | :--- | :--- |
| **T3.1** | AI 难度三档协议/服务端/客户端/测试 | `AI_DIFFICULTIES`/`isAiDifficulty`、`RoomConfig.aiDifficulty`、`AiDriver` 难度配置与测试通过；旧客户端省略字段保留当前值 |
| **T3.2** | 程序化正式车辆/骑手/道具/头饰 | `road_bike`/`mountain_bike` 与 13 个道具/头饰/装饰通过 `common.validator` 与面数/原点/层级/6 动画校验 |
| **T3.3** | 两条主题赛道 + 夜晚天空 | 两条赛道通过 validator/管线；`sunny_day`/`neon_night` 场景切换、隐藏灰盒道、大厅仅展示正式资产 |
| **T3.4** | 资产管线与目录更新 | `pnpm assets:build --force` 同步 catalog/shared meta、静态赛道 ≤6 primitive；`pnpm assets:test-pipeline` 150 项检查全部通过 |
| **T3.5** | 文档、changelog 与交接清单 | 新增本文件、更新 `README`/`02`、新增 `../changelog/20261231-05-...` 并更新索引 |
| **T3.6** | 全量验证与真实浏览器 E2E | `pnpm typecheck` / `pnpm test`（176）/ `pnpm build` 通过；PC + 手机真实服务双端验收通过并停服清端口 |

### 3.1 自动化验证汇总

- `pnpm typecheck`：通过（shared / server / client）。
- `pnpm test`：**176 通过**（shared 77 / server 71 / client 28），失败 0。
- `pnpm build`：通过（client bundle 约 1.13 MB，仅 Vite >500 kB 警告）。
- 资产管线：`python3 blender/scripts/test_pipeline.py` **150 项检查全部通过**（含灰盒基线、2 辆正式车、2 条正式赛道、13 个正式道具/头饰/装饰、10 个负例）。
- 真实 E2E（PC `1280×720` High + 手机模拟 `844×390` Medium/iPhone UA；详见 `build/e2e/report.json`）：
  - 大厅选项：赛道仅 `阳光海滨环道 / 霓虹都市立交`；车辆仅 `追风公路车 / 山野山地车`；头饰 4 款 + 无头饰；AI 难度三档默认中等；默认加载 `sunny_seaside`（`sunny_day`）。
  - 阳光海滨 1 圈（`aiDifficulty=easy`，`fillToRacers=8`，2 真人）：8 车手（6 AI）、8 道具箱；场景含 7 辆公路车 + 1 辆山地车、8 个头饰挂载、棕榈/遮阳伞/路灯/看台实例组。PC DC 123 / 49,766 tris；手机 DC **53** / 27,414 tris，触控按钮可见。
  - 结算：8 行（6 行 AI 徽章），手机结算 DC 87；返回大厅后 AI 清空（2 真人）。
  - 霓虹都市（`aiDifficulty=hard`，2 真人）：8 车手（6 AI）、8 道具箱；夜景 `neon_night`；场景含 7 公路 + 1 山地、8 头饰、霓虹灯牌/路灯/看台/松树实例组。PC DC 178 / 61,954 tris；手机 DC **78** / 37,430 tris，触控按钮可见。
  - 双端控制台/未捕获异常均为 `[]`；验收结束已停止服务并确认 `3123` 端口无监听进程。
  - 截图：`build/e2e/phase3-pc-lobby-sunny.png`、`phase3-pc-sunny-racing.png`、`phase3-pc-sunny-results.png`、`phase3-pc-neon-racing.png`、`phase3-mobile-sunny-racing.png`、`phase3-mobile-sunny-results.png`、`phase3-mobile-neon-racing.png`。

---

## 4. 人工交接清单

### 4.1 审核与真机待办

- [x] **浏览器多端仿真联调与代码审计（2027-01-01）**：已完成 PC + 手机横竖屏（`320×568`~`956×440`、iPhone UA、微信横幅仿真）完整双端赛跑与结算、音频 `interrupted` 恢复、输入框 `16px` 防缩放、HUD/设置层级修复与零控制台错误/警告验证（见 `../changelog/20270101-02-audit-and-real-device-review.md`）。
- [x] **截图美术复核与重大缺陷修复（2027-01-01）**：修复两条赛道标线量化 Z-Fighting、海滨栈桥亭/小屋屋顶错位、海面摩尔纹与霓虹路面高光；车辆比例/头饰贴合/玻璃界面复核通过。
- [ ] **物理真机抽查**：桌面仿真无法替代真实 iOS Safari / Android Chrome / 微信真机的 GPU 帧率发热、物理刘海/Home Bar 安全区、实际扬声器音色/震动与主观手感/审美终审。

### 4.2 可选后续（非阻塞）

- [ ] PC 端 8 人局当前约 114–178 Draw Call（桌面高画质无 ≤90 红线）；若希望桌面也压低，可对车辆材质槽、装饰实例或静态赛道做进一步合批。
- [ ] 如需更高精细度正式美术，可直接修改 `blender/scripts/create_formal_assets.py` 后重新执行 `pnpm assets:generate-formal && pnpm assets:build --force`；导出 validator 会自动拦截面数/节点/原点违规。
- [ ] 如需调整赛道主题装饰数量或地标，修改 `TRACK_SPECS` 中对应 `props`/`boost_pads`/`checkpoints` 后重跑资产与管线测试。

### 4.3 常用回归命令

```bash
pnpm typecheck
pnpm test
pnpm build
pnpm assets:generate-formal
pnpm assets:build --force
pnpm assets:test-pipeline
PORT=3123 pnpm start   # 局域网验收；验收后停止服务并确认 3123 端口无监听
```
