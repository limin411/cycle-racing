# Phase 2 街机派对核心乐趣实施完成

- **日期**：2026-12-31
- **序号**：`20261231-03`
- **类型**：`feat` / `fix` / `decision` / `chore`
- **触发原因 / 关联记录**：用户指示按 `06-phase2-implementation-plan.md` 开始实施直至需人工交接；本次完成 `T2.1`~`T2.7` 实现与验收。
- **涉及文件**：
  - 新增：`packages/shared/src/physics/drafting.ts`、`packages/shared/src/physics/rubberBand.ts`、`packages/shared/src/items/{spec,roll}.ts`、`packages/shared/src/phase2.test.ts`
  - 新增：`packages/server/src/ai/AiDriver.ts`、`packages/server/src/room/phase2.test.ts`
  - 新增：`packages/client/src/audio/{AudioManager.ts,audio.test.ts}`、`packages/client/src/ui/{MiniMap.ts,minimap.test.ts}`
  - 修改：`packages/shared/src/{protocol/messages.ts,physics/constants.ts,physics/step.ts,physics/step.test.ts,index.ts}`、`packages/server/src/room/RoomManager.ts`、`packages/client/src/{main.ts,net/NetClient.ts,engine/TrackScene.ts,engine/VehicleView.ts,ui/AppUI.ts,styles/main.css}`
  - 修改：`../specs/02-technical-architecture.md`、`../specs/06-phase2-implementation-plan.md`、`../specs/README.md`、`./README.md`

## 一、变更明细

| 编号 | 文档 / 模块 | 变更内容 | 原因 |
| :--- | :--- | :--- | :--- |
| 1 | `02` §3.3 | `RacerSnapshot` 增加 `pendingItem`、`itemRollEndsAtServerTime`、`superSprintTimer`、`drafting`、`magnetTargetId`、`crosswindTimer`、`coneSlowTimer`；`event.kind` 增加 `item_roll_start`、`item_roll_ready`、`item_use`、`shield_break`、`item_expire` | 落地 `T2.1`/`T2.2` 道具老虎机、护盾、磁力与横风同步契约 |
| 2 | `06` §5 常量表 | 补充 `MAGNET_SPEED_MULT=1.18`；调参落盘：`CORNER_CHARGE_INNER_MIN` 改为内线最小 `\|d\|=1.5m` 且 `curvature*d>0`、`CONE_ROLL_SPEED=18`、`CROSSWIND_GUST_FORCE=18.0` | 原建议参数在灰盒赛道曲率与 30Hz 阻尼下无法生效，按单测边界修正并保留调参留痕 |
| 3 | `README` §4 | Phase 2 三项路线图条目勾选完成 | 归档已完成状态 |
| 4 | `T2.1` shared | 新增尾流判定/充能、压弯充能、橡皮筋、道具权重表与种子 PRNG；`stepRacer` 支持超级冲刺、横风、磁力、路障减速、护盾吸尾流与完美落地奖励（落地 +25，腾空特技后额外 +15） | 前后端共享权威物理与预测 |
| 5 | `T2.2`/`T2.3` server | 实现道具箱 4s 重生、1.2s 老虎机、`itemUseSeq` 幂等、6 种道具效果、`WorldHazard` 移动/命中/过期/护盾抵挡、掉落权重与道具称号；服务端接入尾流/压弯充能与 `rubberBand` 开关 | 落实聚会道具与能量循环 |
| 6 | `T2.4` server | 新增 `AiDriver` 与 `fillToRacers` 生命周期（开赛补位、结算保留、回大厅清理、rematch 重建）；断线真人由 AI 接管，10s 内重连归还控制，超时不回收 | 落实 AI 补位与断线托管 |
| 7 | `T2.5`/`T2.6` client | 新增全程序化 Web Audio 音效与静音/音量设置持久化；新增 Canvas 2D 小地图、名次升降提示、道具老虎机/状态提示/屏幕特效、陷阱与道具箱同步、护盾气泡与磁力牵引线；共享预测同步新字段 | 落实 HUD/音频与表现层 |
| 8 | `T2.7` 验收 | 单测 `pnpm test`（shared 68 / server 51 / client 8 共 127 通过）、`pnpm typecheck`、`pnpm build` 全通过；真实服务 PC 1280×720 + 手机横屏 844×390 冒烟通过（AI 4 人局、道具拾取→滚动→使用→路障生成、小地图/音效设置 DOM、PC Draw Call 80 ≤ 90、手机 51 ≤ 90） | 验证功能与性能红线 |

## 二、影响范围与兼容性

- 新增协议字段为可选向后兼容字段，C2S 消息与 Phase 1 字段语义不变；`RacerState` 新增必填字段仅影响内部构造（`createStartGrid`/快照还原已补齐）。
- 既有 Phase 1 测试显式将 `fillToRacers` 设为 `0` 保留真人场景；Phase 2 新增测试覆盖 AI 补位与生命周期。
- 默认调参变更（路障速度、横风强度、内线判定、磁力速度）均写入 `06` 常量表并在此留痕。

## 三、待办 / 待确认项

- [ ] 真机长局多端联调（iOS Safari / Android Chrome / 多手机同局）与正式美术资产替换留待 Phase 3 或人工复核。
- [ ] 如需 AI 难度选择器（`aiDifficulty`）需后续协议扩展并另行确认。
- [ ] 图标/音效手感与参数可按人工试玩反馈微调（同步更新 `06` 与 changelog）。
