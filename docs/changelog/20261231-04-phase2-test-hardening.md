# Phase 2 测试加固、缺陷修复与 E2E 验收

- **日期**：2026-12-31
- **序号**：`20261231-04`
- **类型**：`feat` / `fix` / `test` / `decision` / `chore`
- **触发原因 / 关联记录**：测试充分性审计（3 路只读并行审计）发现无效断言、客户端/E2E 空白与预测/音频/规格口径问题；按用户指示“按照建议处理”完成四路加固与浏览器验收。
- **涉及文件**：
  - 新增：`packages/client/src/ui/settingsStorage.ts`、`packages/client/src/ui/settingsStorage.test.ts`、`packages/client/src/ui/hudState.ts`、`packages/client/src/ui/hudState.test.ts`、`packages/client/src/net/NetClient.test.ts`、`packages/server/src/ai/AiDriver.test.ts`
  - 修改：`packages/shared/src/{protocol/messages.ts,phase2.test.ts,physics/step.test.ts,track/spline.test.ts}`、`packages/server/src/{room/RoomManager.ts,room/phase2.test.ts,room/RoomManager.test.ts,ai/AiDriver.ts}`、`packages/client/src/{net/NetClient.ts,audio/AudioManager.ts,audio/audio.test.ts,ui/AppUI.ts,ui/minimap.test.ts,styles/main.css,main.ts}`
  - 修改：`../specs/02-technical-architecture.md`、`../specs/06-phase2-implementation-plan.md`、`./README.md`

## 一、规格与协议决策落盘

| 编号 | 决策 / 变更 | 原因 |
| :--- | :--- | :--- |
| 1 | `RacerSnapshot` 新增可选 `magnetTimer?: number`，服务端快照显式下发，客户端 `racerStateFromSnapshot` 还原并在 `mergeAuthoritativeNonPositional` 同步 | 修复原客户端将 `magnetTimer` 硬编码为 `0` 导致 3.5s 磁力期间本地预测丢失 `MAGNET_SPEED_MULT`/吸附牵引、必然漂移的问题（同步 `02` §3.3、`06` §3） |
| 2 | 尾流横向判定维持严格 `< 1.4m`（1.4m 不触发），`06` T2.1 验收表述改为“边界值（严格 <1.4m 生效）” | 对齐 `01` §1.2/`06` T2.3 与 `drafting.ts` 实现，消除“含边界值”歧义 |
| 3 | 压弯内线判定统一为 `|d| ≥ 1.5m 且 curvature*d > 0`，`06` T2.3 文案由 `curvature*d > 0.15` 更正 | 旧乘积阈值在灰盒赛道最小曲率 `0.004` 下不可达；对齐常量表与实现 |
| 4 | 路障滚动速度统一为 `CONE_ROLL_SPEED = 18`，`06` T2.2 文案由 `v=12` 更正；`06` T2.6 预测字段清单补齐 `magnetTimer/crosswindTimer/coneSlowTimer` | 消除文档漂移，锁定实现与测试口径 |
| 5 | AI 持有道具后延迟改为从“获得道具”起算 `0.5~1.5s`（每次获得重新计时） | 对齐 `06` T2.4 行为描述；原实现使用全局启动计时器，空手等待后拿到道具会立即释放 |

## 二、缺陷修复与测试加固

| 模块 | 变更 | 覆盖测试 |
| :--- | :--- | :--- |
| shared | 锁定 Phase 2 全部常量与 `ITEM_WEIGHTS`/`ITEM_SPECS` 字面值；补 RNG 确定性与 `rollItem` 边界；尾流/压弯/橡皮筋精确边界；照应 `computeProgress` 的橡皮筋积分；`stepRacer` 草稿极速/磁力/路障减速/护盾横风/超级冲刺过期/落地封顶与多 tick 能量不变量；barrel exports 补齐 | `phase2.test.ts`、`step.test.ts`、`spline.test.ts` 共 75 |
| server | `worldItems` 快照深拷贝并新增只读 `getWorldItems()`；修正无效的 `getWorldItems?.()` 断言与条件跳过的结算断言；补香蕉皮 25s/路障 18m 过期与 `item_expire`、槽位唯一、空手/pending 序号记录、观战/完赛车手排除、横风 20m 边界+护盾抵挡、真实 `RoomManager` 种子掉落、`fillToRacers` 0/4/6/8 多真人矩阵、AI rematch 重建、房主迁移排除 AI、断线超时 `disconnected=true`、AI 结算称号、AI 确定性/延迟 | `phase2.test.ts`、`RoomManager.test.ts`、`AiDriver.test.ts` 共 65 |
| client | 抽取 `settingsStorage` 并测默认值/旧版兼容/音量钳制/损坏 JSON/storage 异常/旧手机转向键迁移/双键持久化；`NetClient` 导出快照恢复、字段合并与 `buildPredictionStepOptions` 并测 magnetTimer/预测参数；`AudioManager` 捕获 `resume/suspend` 拒绝、disposed 后不再分配节点、补 `item_expire`/轮盘 tick/`boost_sprint` 使用与测试；抽取 `hudState` 测道具槽状态机/名次 delta/冲线慢动作；修复无道具时每帧重写 DOM；`AppUI` 接入 `itemRollEndsAtServerTime` 进度条且 `main.ts` 接入轮盘 tick、冲线慢动作与 `flashEffect('finish'/'draft')`；补 MiniMap 空样本/极小画布测试 | `audio.test.ts`、`settingsStorage.test.ts`、`hudState.test.ts`、`NetClient.test.ts`、`minimap.test.ts`、`InputManager.test.ts` 共 25 |

## 三、验证结果

- `pnpm typecheck`：通过（shared / server / client）。
- `pnpm test`：**165 个测试全部通过**（shared 75 / server 65 / client 25），较加固前 127 增加 38 个。
- `pnpm build`：通过（client chunk 922.77 kB 仅 Vite 体积警告，无失败）。
- 构建产物外部 URL 扫描：仅 `http://www.w3.org/1999/xhtml` 命名空间与 `http://localhost:3000` 回退地址，**无外部 CDN/音频/字体引用**。
- 真实服务 E2E（PC `1280×720` + 手机模拟 `844×390`，详见 `build/e2e/report.json` 与 `phase2-p*.png`）：
  - 2 真人同局 + `fillToRacers=8` → 8 名车手（6 AI），6 个道具箱；大厅无 “Phase 2 启用” 占位文案。
  - PC 拾取 `energy_drink` → 1.2s 滚动（HUD `is-rolling` / `--roll-progress`）→ 就绪 → Space 使用 → `superSprintTimer=1.833` + 状态“超级冲刺”；手机触屏使用 `slipstream_magnet` → `magnetTargetId=ai_4`；对局观测到路障命中、护盾抵挡（`shield_break` + `item_hit blocked=true`）、`item_expire` 与 8 次冲线。
  - 结算榜 8 行含 6 个 AI 徽章与“道具大师 / 香蕉皮收藏家”等称号；手机端 Draw Call：竞速 52 / 结算 85（均 ≤ 90），PC 端竞速 119 / 结算 100（桌面端无 ≤90 红线）。
  - 音效设置：关闭音效 + 音量 35 实时生效并写入 `cycle_racing_settings_v1`；刷新后设置保持且会话自动重连回结算页；再恢复音效/音量成功。
  - 房主迁移：PC 在结算页刷新期间房主转移至 PhoneP2（`isHost=true`），PC 重连为非房主；PC 在竞速中刷新后恢复 racer 席位继续比赛。
  - `return_to_lobby` 清除全部 AI（2 真人 / 0 AI）；重新以 `fillToRacers=8` 发车生成 `ai_7..ai_12` 共 6 AI 与 6 道具箱。
  - 配置关闭回归：`fillToRacers=0 + itemsEnabled=false` 在房间配置生效，发车后 1 真人 / 0 AI / 0 道具箱 / 0 世界道具。
  - 双端控制台/未捕获异常收集均为 `[]`；验收结束已停止服务并确认 `3123` 端口无监听进程。

## 四、待人工确认项

- [ ] 真机多端长局联调（iOS Safari / Android Chrome / 多手机同局）与手感试玩仍建议人工进行。
- [ ] PC 端 8 人局 Draw Call 在竞速阶段约 111~119（手机端 ≤90 达标）；如需 PC 也保持 ≤90 需另行做车辆/道具合批优化。
- [ ] `06` T2.2 中 `banana_peel` 的碰撞阈值沿用现有 `1.2m`，如后续调整需同步常量与测试。
