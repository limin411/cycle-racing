# 06 — Phase 2 街机派对核心乐趣可执行任务书

> 本文件将 [01-gameplay-and-controls.md](./01-gameplay-and-controls.md)、[02-technical-architecture.md](./02-technical-architecture.md) 中 Phase 2 的玩法与系统契约拆解为可逐项施工、可自动验证的任务单元（`T2.1`~`T2.7`），沿用 [05-implementation-plan.md](./05-implementation-plan.md) 的协作协议（`pi` 全能力执行 + 审查兜底 + 每里程碑本地 `git commit`，严禁 `git push`）。

---

## 1. 本轮范围与前置状态

### 1.1 已完成基线（Phase 0 + Phase 1，提交 `4425210`）
- Phase 0：Blender 导出/校验管线、灰盒车/赛道/道具样板、`gltf-transform` 压缩与 `catalog.json` 同步。
- Phase 1：`shared` 样条/街机物理/协议；`server` 房间状态机、30Hz 权威 tick、20Hz 快照、观战/重连/房主迁移/15s 完赛倒计时；`client` 三端输入、本地预测、远端插值、零框架 UI、局域网二维码与双端可玩 MVP。
- 现有预留（本阶段必须真正接通）：`RoomConfig.itemsEnabled` / `rubberBand` / `fillToRacers`、`RacerState` 的 `shieldTimer` / `spinTimer` / `heldItem` / `lastItemUseSeq` / `draft?` / `rubberBand?` 选项、`ITEM_BOX` 触发器与 `BoxState` / `WorldHazard` 协议类型、HUD 道具槽与结算 `PartyAward` 框架。

### 1.2 Phase 2 交付目标
1. 6 种聚会道具完整可用（拾取 → 1.2s 老虎机 → 使用 → 命中/护盾/失效 → 快照与事件同步）。
2. 能量循环闭环：吸尾流 +18/s 且 +15% 极速、精准压弯 +10/s、落地 +25 / 完美落地额外 +15、氮气摇车冲刺（已有基础）与 `rubberBand` 温和橡皮筋开关。
3. AI 车手补位（`fillToRacers`）与竞速中断线 10s 临时托管 / 超时 AI 代跑。
4. 全程序化 Web Audio 音效系统（零外部音频文件/CDN）与手机端手势解锁、静音/音量设置。
5. HUD 补全（小地图、名次动态提示、道具老虎机、护盾/尾流/侧风/受击反馈）与世界道具/陷阱 3D 表现，保持手机端 Draw Call `≤ 90`。
6. 双端端到端验收通过，无控制台/WebGL 错误、无残留监听进程。

### 1.3 明确不在本轮范围
- 正式 Low-Poly 车辆/赛道/材质资产替换（Phase 3）；灰盒资产继续使用。
- 大厅 AI 难度选择器（`RoomConfig` 本轮不新增 `aiDifficulty` 字段，AI 使用固定中等强度常量；该功能已在 Phase 3 按 `07-phase3-implementation-plan.md` 落地）。
- 存档/账号/公网联机/排行榜持久化。
- 任何外部 CDN 资源（字体、音频、WASM、贴图）。

---

## 2. 全局约束与协作规范

1. **执行与审查**：沿用 `05` §1：`pi --approve -p --model minimax-cn/DeepSeek-Flash --session-id cycle-racing-mvp "<prompt>"`；每个子任务独立核对 `git diff` 并跑验收命令；同一子任务最多打回 2 次，之后审查方接管修复并在 changelog 标注。
2. **测试先行**：纯函数 / 服务端状态机 / 客户端可单测模块先写失败测试再实现（`tdd`），关键概率与随机行为必须用可注入种子 PRNG 保证测试确定性。
3. **协议变更管理**：Phase 2 允许的最小协议扩展见 §3；实施时同步修改 `02-technical-architecture.md` §3.3 代码块，并按铁律在 `changelog/` 登记。
4. **离线与性能红线**：客户端构建产物不得出现任何外部 `https://` 脚本/音频/字体请求；手机端整帧 Draw Call `≤ 90`、三角面 `≤ 120k`；新增渲染优先复用模板与 `InstancedMesh`/对象池。
5. **提交策略**：每个任务验收通过后本地 `git commit`（只提交本任务相关源码与文档，严禁 `git push`）。
6. **验证清理**：任何启动的测试服务必须在验证结束显式停止并确认端口释放；`dist/`、`build/` 不提交。

---

## 3. Phase 2 最小协议扩展清单（`T2.1` 落盘）

> 原则：只增可选/向后兼容字段，不改已有字段语义，不新增 C2S 消息（继续复用 `input.itemUseSeq` 触发道具）。

| 位置 | 新增/扩展 | 说明 |
| :--- | :--- | :--- |
| `RacerSnapshot` | `pendingItem: ItemId \| null` | 已拾取但处于 1.2s 老虎机滚动中的锁定道具 |
| `RacerSnapshot` | `itemRollEndsAtServerTime: number \| null` | 老虎机结束的服务端时间戳 |
| `RacerSnapshot` | `superSprintTimer: number` | 能量水壶强制超级冲刺剩余秒数 |
| `RacerSnapshot` | `drafting: boolean` | 当前是否处于吸尾流状态（含护盾视为吸尾流） |
| `RacerSnapshot` | `magnetTargetId: string \| null` | 超能吸风钩锁定的前车 ID |
| `RacerSnapshot` | `magnetTimer: number` | 超能吸风钩剩余秒数（用于客户端预测同步，避免磁力期间预测漂移） |
| `RacerSnapshot` | `crosswindTimer: number` | 被横风干扰剩余秒数（用于警告与风声表现） |
| `RacerSnapshot` | `coneSlowTimer: number` | 撞路障减速剩余秒数（用于预测与反馈） |
| `S2CMessage event.kind` | 新增 `item_roll_start`、`item_roll_ready`、`item_use`、`shield_break`、`item_expire` | 复用已有 `item_pickup`、`item_hit`；payload 至少含 `playerId`，命中类含 `victimId`/`attackerId`/`itemId`/`blocked` |
| `RacerState`（shared 内部） | `pendingItem`、`itemRollEndsAt`、`superSprintTimer`、`magnetTargetId`、`magnetTimer`、`crosswindTimer`、`coneSlowTimer`、`drafting`、`lastConsumedItemSeq`、道具统计计数（使用/命中/被香蕉皮命中/护盾抵挡等） | 结算趣味称号与客户端预测使用；统计字段不必全部进入快照 |
| `WorldHazard` / `BoxState` | 复用现有结构 | 香蕉皮/路障通过 `worldItems` 同步；道具箱通过 `itemBoxes` 同步 `active` 与 `respawnAtServerTime` |

---

## 4. Phase 2 任务清单

| 任务 ID | 范围与核心交付物 | 验收命令 / 检查项 |
| :--- | :--- | :--- |
| **T2.1** | `shared` 契约与纯逻辑：新增 Phase 2 常量与协议字段；`physics` 纯函数（尾流判定、橡皮筋、压弯充能、完美落地奖励、道具对速度/状态的作用入口）；`items` 名次加权掉落表与可注入种子 PRNG；同步更新 `02` §3.3 与 changelog | `pnpm --filter @cycle-racing/shared test && pnpm --filter @cycle-racing/shared build` 100% 通过；掉落分布与边界单测通过 |
| **T2.2** | `server` 道具完整闭环：`ITEM_BOX` 碰撞拾取（4s 重生）、1.2s 老虎机锁定与到期入槽、`itemUseSeq` 幂等消费、6 种道具效果、`WorldHazard` 生成/移动/碰撞/过期、护盾抵挡、磁力锁定、横风范围作用；快照/事件同步；道具类趣味称号统计 | `pnpm --filter @cycle-racing/server test && pnpm --filter @cycle-racing/server build` 100% 通过；6 种道具与护盾/重放/过期/禁用开关均有测试 |
| **T2.3** | `shared` + `server` 能量循环与平衡：吸尾流 +18/s 与 +15%、护盾视为吸尾流、精准压弯 +10/s、落地 +25 与完美落地额外 +15、`rubberBand` 开关生效（落后 >80m 至多 +6%，领先 >100m -3%）；移除 UI 中“Phase 2 启用”占位文案 | `pnpm test` 全量通过；`step`/`RoomManager` 单测覆盖各充能路径与开关 |
| **T2.4** | `server` AI 补位与断线托管：`packages/server/src/ai/AiDriver.ts`（走线、避障/吃箱、吸尾流、按条件冲刺与用道具，种子可复现）；`fillToRacers` 生命周期；断线 10s 内 AI 临时托管回连归还、超时后 AI 代跑完赛；AI 不参与房主迁移/准备校验/席位回收 | `pnpm --filter @cycle-racing/server test && build` 100% 通过；AI 补位数量、生命周期、托管归还与超时测试通过 |
| **T2.5** | `client` 音频：`packages/client/src/audio/AudioManager.ts` 全程序化 Web Audio 合成（风声/棘轮/冲刺/倒计时/老虎机/6 种道具使用与命中/护盾碎裂/圈数/冲线欢呼/UI），手势解锁、页面隐藏挂起、静音与音量持久化设置 | `pnpm --filter @cycle-racing/client test && build` 通过；构建产物无外部音频/CDN 请求；单测覆盖事件映射与设置持久化 |
| **T2.6** | `client` HUD 与世界表现：小地图（Canvas 2D 绘制赛道与车手点）、名次升降提示、道具槽老虎机滚动与就绪态、氮气条/护盾/吸尾流/横风/受击反馈、冲线慢动作与 Celebrate；追踪并渲染 `worldItems`、道具箱 active 状态、护盾气泡、磁力牵引线（对象池/实例化，DC ≤ 90） | `pnpm test && pnpm build` 全量通过；双端手测/截图核对；`__CYCLE_RACING_APP__` 调试信息 Draw Call ≤ 90 |
| **T2.7** | 端到端验收：真实服务启动 PC(1280×720)+手机横屏(844×390) 双端 + AI 补位完整一局：大厅配置、道具拾取/滚动/使用、陷阱命中/护盾、尾流/氮气/橡皮筋、小地图、音频解锁与静音、结算 AI 行与称号、零控制台/WebGL 错误；验完停服释放端口 | 全量验证脚本/流程退出 0，报告与截图归档 `build/e2e/`，无残留监听进程 |

---

## 5. 任务明细与验收口径

### T2.1 `shared` Phase 2 契约与纯逻辑

**新增文件/模块（建议）**
- `packages/shared/src/physics/drafting.ts`：`isDrafting(follower, field, meta)` 与充能计算。
- `packages/shared/src/physics/rubberBand.ts`：`computeRubberBand(selfProgress, leaderProgress, enabled)`。
- `packages/shared/src/items/roll.ts`：`rollItem(rank, totalRacers, rng)`（可注入 `rng: () => number`，默认 Math.random 由服务端传入种子 PRNG）。
- `packages/shared/src/items/spec.ts`：6 道具 ID、持续时间、范围、权重表与类型定义。
- 扩展 `packages/shared/src/physics/constants.ts`（保留现有 25 项不改值，仅追加）：

| 常量名（建议） | 默认值 | 说明 |
| :--- | :--- | :--- |
| `DRAFT_MIN_DISTANCE` / `DRAFT_MAX_DISTANCE` | `2` / `14` | 前车在自车前方沿 `s` 的纵向距离区间（米） |
| `DRAFT_MAX_LATERAL` | `1.4` | 横向偏差绝对上限（米） |
| `DRAFT_SPEED_MULT` | `1.15` | 吸尾流极速倍率 |
| `DRAFT_ENERGY_PER_SEC` | `18` | 吸尾流每秒充能 |
| `CORNER_CHARGE_MIN_CURVATURE` | `0.004` | 判定“弯道”的最小 `|curvature|`（1/m） |
| `CORNER_CHARGE_MIN_SPEED_FRAC` | `0.75` | 需达到基础极速的比例 |
| `CORNER_CHARGE_INNER_MIN` | `1.5` | 内线判定最小 `|d|`（米），且 `curvature * d > 0` 同号内线 |
| `CORNER_CHARGE_ENERGY_PER_SEC` | `10` | 精准压弯每秒充能 |
| `LANDING_ENERGY` | `25` | 任意落地充能（已有实现值对齐命名） |
| `PERFECT_LANDING_ENERGY` | `15` | 本轮空中摆姿特技后的完美落地额外充能 |
| `RUBBER_BAND_TRAIL_START_M` | `80` | 落后超过该距离开始 + 极速补偿 |
| `RUBBER_BAND_TRAIL_MAX` | `1.06` | 落后补偿上限（+6%） |
| `RUBBER_BAND_LEAD_START_M` | `100` | 领先超过该距离开始 - 极速惩罚 |
| `RUBBER_BAND_LEAD_MAX` | `0.97` | 领先惩罚上限（-3%） |
| `ITEM_ROLL_DURATION_MS` | `1200` | 老虎机滚动时长 |
| `ITEM_BOX_RESPAWN_MS` | `4000` | 道具箱重生（对齐 `03` §4） |
| `ITEM_BOX_PICKUP_DS` / `ITEM_BOX_PICKUP_DD` | `1.2` / `1.6` | 吃到道具箱的纵向/横向判定阈值（米），可调但需单测锁定边界 |
| `ENERGY_DRINK_SUPER_SPRINT_SEC` | `2.5` | 能量水壶超级冲刺时长（回满 100、无视路肩与轻度碰撞） |
| `BANANA_LIFETIME_SEC` | `25` | 香蕉皮存在时间 |
| `BANANA_SPIN_SEC` | `1.2` | 踩香蕉皮原地打滑时长 |
| `BANANA_SPEED_MULT` | `0.4` | 踩香蕉皮降速 60%（目标速度乘 0.4） |
| `CONE_TRAVEL_DISTANCE` | `18` | 路障向前直线滚动距离（米） |
| `CONE_ROLL_SPEED` | `18` | 路障滚动速度（m/s，略快于基础极速以便命中前方对手；达到 18m 后消失） |
| `CONE_SLOW_DURATION_SEC` | `1.0` | 撞路障弹跳减速持续时间，速度乘 `0.5` |
| `CROSSWIND_GUST_RANGE_M` | `20` | 横风道具作用于前方 20m 内所有对手 |
| `CROSSWIND_GUST_DURATION_SEC` | `2.0` | 横风持续时间 |
| `CROSSWIND_GUST_FORCE` | `18.0` | 横风侧向加速度（m/s²，方向朝当前较近的赛道边缘） |
| `AERO_SHIELD_DURATION_SEC` | `6.0` | 破风护盾持续时长，抵挡 1 次攻击，全程视为吸尾流 |
| `MAGNET_DURATION_SEC` | `3.5` | 超能吸风钩持续时间 |
| `MAGNET_RANGE_M` | `120` | 锁定前方最近对手的最大纵向范围（超出不触发） |
| `MAGNET_SPEED_MULT` | `1.18` | 磁力牵引期间极速倍率（并自动向目标 `d` 贴近） |

**`stepRacer` 选项扩展**
- 保留现有 `rubberBand` / `draft` 选项，改为由服务端按 `T2.1` 纯函数计算后传入；`stepRacer` 内部不再硬编码 1。
- 新增 `superSprint?: boolean`、`magnetTarget?: { d: number } | null`、`crosswindForce?: number` 等最小输入，保证服务端/客户端本地预测调用同一套 `stepRacer` 逻辑；新增字段全部可选，保持 `T1` 测试兼容。
- 调整落地奖励为“落地 +25；本次腾空执行过空中摆姿特技（`airTrickUsed`）则落地再 +15”，移除当前“按下特技瞬间直接 +15”的实现，确保与 `01` §1.2 一致。

**掉落权重（写入 `item/spec.ts`，测试锁定）**

| 名次组 | `energy_drink` | `banana_peel` | `traffic_cone` | `crosswind_gust` | `aero_shield` | `slipstream_magnet` |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| 第 1~2 名 | 0 | 30 | 30 | 10 | 30 | 0 |
| 第 3~5 名 | 24 | 20 | 20 | 16 | 16 | 4 |
| 第 6~8 名 | 40 | 4 | 4 | 8 | 10 | 34 |

**验收**
- `pnpm --filter @cycle-racing/shared test && pnpm --filter @cycle-racing/shared build` 全绿。
- 边界单测：尾流距离 2/14m 与横向 1.4m 边界（按 01 §1.2 严格 `< 1.4m` 生效，1.4m 不触发）、护盾视为吸尾流；橡皮筋 80m/100m 阈值与关闭开关；压弯内线符号（右弯 `κ>0` 需 `d>0`）；完美落地 +15 仅在腾空按过特技时发放；掉落权重各名次组概率分布（种子 RNG 大量采样误差 < 1%）且第 1~2 名不出 `slipstream_magnet`。
- 同步更新 `02` §3.3 代码块与 `changelog/` 记录。

---

### T2.2 服务端道具系统完整闭环

**交付物**
- 新增 `packages/server/src/items/`（或 `RoomManager` 拆出 `ItemSystem.ts`）处理：
  1. **道具箱**：`ITEM_BOX` 触发器转 `BoxState`（已有）；每 tick 检测未完成/非观战车手与 `active` 道具箱的 `(Δs, Δd)` 判定，命中后置 `active=false` + `respawnAtServerTime=now+4000`，广播 `item_pickup` 与 `item_roll_start`，写入 `pendingItem`、`itemRollEndsAt`；一个车手同时只能有 1 个 `heldItem` 或 `pendingItem`（正在滚动时重复撞箱不重复拾取）。
  2. **老虎机到期**：tick 内到达 `itemRollEndsAtServerTime` 时把 `pendingItem` 移入 `heldItem`，清空 pending，广播 `item_roll_ready`（含 `playerId`、`itemId`）。
  3. **道具使用**：输入 `itemUseSeq` 严格递增且 `> lastConsumedItemSeq` 时幂等消费一次；无道具或 pending 中仍记录序号但不产生效果；只对 `racing` 阶段、非 `finished` 生效。释放后清空 `heldItem`，广播 `item_use`。
  4. **6 种道具效果**（严格按 §T2.1 常量与 `01` §2.1）：
     - `energy_drink`：`boostEnergy=100` + `superSprintTimer=2.5`，期间 `stepRacer` 无视路肩减速并屏蔽 `resolveRacerCollisions` 的轻量弹开冲量。
     - `banana_peel`：在释放者当前 `(s, d, h=0)` 生成静态 `WorldHazard`（`duration=25s`）；后车经过满足碰撞阈值即命中：`spinTimer=1.2`、速度降至当前 40%、锁定转向；护盾优先抵挡。
     - `traffic_cone`：在释放者前方生成沿 `s` 前进的 `WorldHazard`（`v=CONE_ROLL_SPEED=18`），累计滚动 18m（或撞到首个对手/过期后失效）；撞到对手时触发弹跳减速（速度 ×0.5，持续约 1s，可复用 `stallTimer` 或新增 `coneSlowTimer`，需在 `RacerState`/快照明确）。
     - `crosswind_gust`：对释放者前方 20m 内（沿 `s`，同向）所有对手施加 2s 侧向力（`crosswindTimer=2`），`stepRacer` 按 `CROSSWIND_GUST_FORCE` 推向赛道边缘并触发警告事件。
     - `aero_shield`：`shieldTimer=6`，期间视为吸尾流且首次受到香蕉皮/路障/横风攻击时消耗 1 层抵挡（广播 `shield_break`/`item_hit` `blocked=true`），其余时间免疫横风区与道具侧风（现有横风区逻辑已判断 `shieldTimer <= 0`）。
     - `slipstream_magnet`：锁定前方 120m 内最近对手（`magnetTargetId`、`magnetTimer=3.5`），期间对锁定目标施加自动贴近与超车加速度（由 `stepRacer` 统一处理，锁定目标跨圈后失效/重新不锁）；广播 `item_use` 与结束 `item_expire`。
  5. **禁用开关与重置**：`itemsEnabled=false` 时暂停道具箱拾取、清空 pending/held/worldItems（或开局不生成），不产生任何道具事件；`beginCountdown`、`returnToLobby` 正确重置全部道具状态；观战/已完赛车手不拾取不使用。
  6. **结算称号扩展**：在现有 `computePartyAwards` 基础上补充道具类趣味称号（如“香蕉皮收藏家”“道具大师”等），需要的统计字段在 `RacerState` 中累计并在 `RaceResultRow` 可扩展或仅用于 `PartyAward`。
- 快照序列化补齐 §3 新增字段，`worldItems` 深拷贝输出，`itemBoxes` 状态与重生时间一致。

**验收**
- `pnpm --filter @cycle-racing/server test && pnpm --filter @cycle-racing/server build` 全绿。
- 测试覆盖：拾取与 4s 重生、滚动 1.2s 到期、槽位唯一、`itemUseSeq` 重放/跳号幂等、6 种道具逐一生效、护盾抵挡一次后失效、香蕉皮 25s 过期、路障 18m 后失效、横风只影响 20m 内前方对手、`itemsEnabled=false` 全禁用、观战/完赛车手不参与、结算含 AI 与道具称号。
- 用种子 RNG 验证名次掉落表在真实 `RoomManager` 对局中生效（不必跑完整 3 圈，可用 `tick` 注入或测试推进）。

---

### T2.3 能量循环与橡皮筋平衡

**交付物**
- 服务端 `stepRacing` 每 tick 按纯函数计算并传入 `stepRacer`：
  - **吸尾流**：同向未完成车手中，存在位于自车前方 `[2, 14]m`、`|Δd| < 1.4` 的最近车手即激活；`draft=1.15` 且 `boostEnergy += 18/s`（封顶 100）；护盾 `shieldTimer > 0` 直接视为吸尾流（不要求实际前车）；快照 `drafting` 标记供客户端特效。
  - **精准压弯**：满足 `|curvature| ≥ 0.004`、`v ≥ 0.75 * BASE_MAX_SPEED`、内线 `|d| ≥ 1.5m 且 curvature*d > 0`、未打滑/腾空时 `+10/s`。
  - **落地与完美落地**：`stepRacer` 落地统一 `+25`；本次腾空曾触发空中摆姿特技则额外 `+15`（见 T2.1 调整）。
  - **橡皮筋**：`config.rubberBand=true` 时按 `leaderProgress - selfProgress`（`lap * totalLength + s`，发车负偏移正确处理）计算：落后 > 80m 线性升至最多 `1.06`；领先 > 100m 线性降至最低 `0.97`；关闭时恒为 `1`；结果传入 `stepRacer` 的 `rubberBand`。
- 客户端大厅摘要文案移除“（Phase 2 启用）”改为实际生效描述（`fillToRacers` 由 T2.4 接入）。

**验收**
- `pnpm test` 全量通过；`step.test.ts` 与 `RoomManager.test.ts` 覆盖：尾流 2/14m 与 1.4m 边界、护盾吸尾流、压弯充能速度/曲率/内线符号、落地与完美落地、橡皮筋开关与 80/100m 阈值、经历多 tick 后能量不超过 100 且不为负。
- 客户端本地预测与服务器使用同一套选项，避免尾流/橡皮筋导致的预测漂移（在 `NetClient` 预测调用中同步计算 `draft` 与 `rubberBand`，或在快照纠偏中覆盖；测试比对）。

---

### T2.4 AI 车手补位与断线托管

**交付物**
- `packages/server/src/ai/AiDriver.ts`（或同目录模块）：
  - 输入 `(racer, allRacers, meta, worldItems, itemBoxes, config, rng)`，输出标准 `PlayerInput`（`seq`/`itemUseSeq` 由服务端内部递增）。
  - 行为：沿目标 `d`（弯道内线前瞻 + 避让前方陷阱/车辆 + 无道具且 `itemsEnabled` 时偏向最近 `active` 道具箱）转向；`throttle=1`；在直道/可用能量时按条件 `boost=1`；滞后 0.5~1.5s 使用持有的道具（前/后车距离决定使用时机）；自然形成跟车吸尾流；不穿透硬墙（依赖 `stepRacer` 钳制）。
  - 决策种子由 `race_countdown.seed` 派生并注入 PRNG，保证同种子回放可复现测试。
- **补位生命周期**：
  - `start_race` / `beginCountdown` 时按 `config.fillToRacers` 补足 AI 至目标总人数（目标人数统计在线真人参赛者，不含观战/离线；`0` 不补；真人已 ≥ 目标不补；最多 `MAX_RACERS=8`）。
  - AI `RoomPlayer`：`id` 如 `ai_1`，`name` 如 `AI 1`，`isAi=true`，`role='racer'`，`ready=true`，`connected=true`，`device='pc'`，配色取未占用 `TEAM_COLORS`，车辆/头饰取目录默认；不生成 `reconnectToken`，不参与房间重连表。
  - AI 席位在 `countdown/racing/results` 期间保留并出现在 `room_update`/`room.players`/`race_result`（`isAi=true`）；`return_to_lobby` 清除全部 AI；`rematch` 清理旧 AI 后按当前配置与新真人名单重新补位。
  - 现有房主迁移、准备校验、在线真人过滤、`rematch`/`start_race` 权限、重连逻辑必须全部排除 AI（已有 `!isAi` 过滤处复核，避免 AI 被当真人房主候选或“等待真人准备”卡住）。
- **断线托管**：
  - 真人竞速中断线后立即由 AI 控制器接管（代替当前“输入归零滑行”），10s 内重连成功则立刻交还 `lastInput` 控制权并广播状态；超过 10s 继续由 AI 代跑至完赛/结算，结果行 `disconnected=true`，回大厅释放席位（沿用现有流程）。
  - AI 自身不触发断线/房主迁移；全员掉线保护与 15s 完赛倒计时保持现有行为。

**验收**
- `pnpm --filter @cycle-racing/server test && build` 全绿。
- 测试覆盖：`fillToRacers` 为 0/4/6/8 时 AI 数量（含真人 1/2/3 人与目标小于真人数）；AI 生命周期（开赛生成、结算保留、回大厅清除、再来一局按新配置重建）；AI 不成为房主、不影响准备/发车；AI 能完成一圈并触发冲线与结算；断线 10s 内回连恢复真人输入、超时后 AI 代跑且结果 `disconnected=true`；同种子 AI 输入序列可复现。

---

### T2.5 客户端全程序化 Web Audio 音效

**交付物**
- 新增 `packages/client/src/audio/AudioManager.ts`（及必要的合成器/噪声工具模块）：
  - 直接复用/接收 `InputManager.getAudioContext()`（或等价持有的 `AudioContext`），仅在 `unlockAudio()` 用户手势后 `resume()`；未解锁、不可用或被静音时所有方法安全 no-op。
  - 全程序化：Oscillator / Gain / BiquadFilter / 噪声 Buffer 合成，不加载任何音频文件，不引用外部 URL。
  - 音效事件映射（至少）：
    - 引擎与速度：随 `v` 变化的风声/胎噪 + 随速度变化的棘轮咔哒声（按速度调频，不做逐帧创建节点）。
    - 倒计时 `3/2/1/GO!` 提示音、弹射起步成功与链条打滑、冲刺持续声。
    - 道具：拾取、老虎机 1.2s 滚动 tick、就绪提示、`energy_drink`/`banana_peel`/`traffic_cone`/`crosswind_gust`/`aero_shield`/`slipstream_magnet` 各自使用/命中/碎裂/失效音效。
    - 圈数完成、冲线庆祝、UI 准备/发车/结算轻提示。
  - 静音与音量：扩展 `UiSettings`（如 `soundEnabled: boolean`、`masterVolume: number`）在设置抽屉提供开关/滑块并持久化至 `localStorage`（沿用 `cycle_racing_settings_v1` 兼容旧数据）；页面 `visibilitychange` 时挂起/恢复；提供 `dispose()`。
- `main.ts` 连接 `NetClient` 事件、快照状态（速度/冲刺/打滑/圈数）、倒计时与 UI 交互到 `AudioManager`，避免每 tick 重建音频节点。

**验收**
- `pnpm --filter @cycle-racing/client test && pnpm --filter @cycle-racing/client build` 通过；`pnpm build` 正常。
- 单测（mock AudioContext / 纯工具函数）覆盖事件→音效映射、静音/音量持久化与旧设置兼容、未解锁时调用不抛错；构建产物搜索无外部 `https://` 音频/字体/CDN 引用。
- 手机端首次点击「加入房间 / 准备」后有声，静音开关实时生效且刷新后保持。

---

### T2.6 客户端 HUD、道具/陷阱渲染与屏幕特效

**交付物**
- **小地图**：新增 `packages/client/src/ui/MiniMap.ts`（Canvas 2D，独立轻量覆盖层，不增加 WebGL Draw Call）：用赛道 `samples` 投影绘制闭合赛道轮廓，绘制所有车手点位（本地高亮、AI/远端区分、观战目标标记）与可能的道具箱/陷阱可选标记；按 DPR 缩放且手机上保持低开销，支持 `resize`/`dispose`。
- **HUD 增强**（`AppUI.ts` + `styles/main.css`）：
  - 顶部名次动态提示：名次上升/下降时弹出短时 `+1` / `-1` 提示与名次徽章动效。
  - 道具槽：基于 `pendingItem` + `itemRollEndsAtServerTime` 显示滚动动画（图标轮播/模糊），到期切换 `heldItem` 就绪高亮；`heldItem` 为 null 时保持空态；手机道具按钮就绪脉冲。
  - 状态提示：吸尾流（`drafting`）速度线/图标提示、护盾剩余时间环、被横风/打滑屏幕边缘警告、受击闪屏（沿用/增强现有 `main.ts` 已触发的 `vibrate` 与 UI 事件）。
  - 冲线慢动作（短时 `timeScale`/FOV 或视觉暂停）与 `Celebrate` 姿态保持；结算榜显示 AI 徽章与新增道具称号（已有样式与 `isAi` 支持，补齐数据展示）。
- **世界表现**（`TrackScene.ts` / `VehicleView.ts` / 新对象池模块）：
  - 根据快照 `itemBoxes` 同步道具箱显隐/旋转/重生状态（当前已有 `item_box` 模板与实例，补齐 `active` 与 `respawnAtServerTime` 驱动）。
  - 渲染 `worldItems`：`banana_peel` 用 `item_banana` 模板、`traffic_cone` 用 `item_cone` 模板（对象池复用，支持 `s/d/v` 更新与过期回收）；`h` 与姿态使用既有 `(s,d,h)` 还原逻辑。
  - 护盾半透明气泡（复用球体几何 + 透明材质，随 `shieldTimer` 显隐/脉动）；磁力牵引线（Line/Bézier，锁定 `magnetTargetId`）；冲刺/尾流/横风粒子或屏幕 CSS 特效（遵守手机端无后处理红线）。
  - 所有新增动态网格使用对象池/`InstancedMesh`，确保 8 人 + 道具 + 陷阱场景下手机端整帧 Draw Call ≤ 90。
- **客户端预测/插值**（`NetClient.ts`）：将新增快照字段同步到预测状态与远端缓冲（`pendingItem`/`itemRollEndsAtServerTime`/`superSprintTimer`/`drafting`/`magnetTargetId`/`magnetTimer`/`crosswindTimer`/`coneSlowTimer`），预测调用与服务器一致的 `draft`/`rubberBand` 计算（见 T2.3），道具命中大偏差走快速校准。

**验收**
- `pnpm test && pnpm build` 全量通过；无外部 CDN 请求。
- 单元测试：MiniMap 坐标投影纯函数、HUD 道具槽/名次提示状态机（可用 DOM 测试或纯 reducer 测试）、快照字段同步。
- 浏览器手测：双端可见小地图、道具老虎机、护盾/牵引线/香蕉皮/路障/横风表现；`__CYCLE_RACING_APP__` 调试信息中 Draw Call 在双端 ≤ 90；控制台零错误。

---

### T2.7 端到端验收

**验收流程（建议用 `managed-processes` + `ego-browser` 执行，最终结果归档到 `build/e2e/report.json` 与截图）**
1. 全量基线：`pnpm typecheck && pnpm test && pnpm build` 退出 0；静态产物检查无外部 `https://` CDN 脚本/音频引用。
2. 启动真实服务（`pnpm start` 或构建后 `node packages/server/dist/index.js`，确保加载最新 `client/dist`），校验 `/health`、`/api/lan-info`、首页与资源 HTTP 200。
3. PC 端 `1280×720` 进入大厅：验证 `itemsEnabled` 开关、`rubberBand` 开关、`fillToRacers` 选项（文案不再出现“Phase 2 启用”），选择 `fillToRacers=8` 后发车应自动补足 AI 至 8 名参赛者（如 2 真人 + 6 AI）。
4. 手机横屏 `844×390` 扫码/直达加入，验证双端同局：倒计时、弹射起步、AI 行驶、道具箱拾取与 1.2s 老虎机、至少一次道具使用与陷阱命中/护盾抵挡、吸尾流/氮气/压弯充能可见、小地图与名次提示、结算榜含 AI 行与趣味称号、再来一局/回大厅 AI 清理与重建。
5. 断线托管：竞速中让一方断开（或关闭页面）验证 10s 内重连归还控制、超时后 AI 代跑；验证房主迁移仍正常。
6. 音频：首选手势解锁后有声、静音/音量生效并刷新保持；检查无音频文件外部请求。
7. 质量红线：PC 与手机端全程零控制台错误/未捕获异常/WebGL 错误；手机端 Draw Call ≤ 90；游戏操作不触发页面缩放/滚动/返回手势。
8. 用 `fillToRacers=0` 或 `itemsEnabled=false` 各做一次快速开关回归验证配置生效。
9. 停止服务并确认端口释放，无残留进程；截图与 `report.json` 更新至 `build/e2e/`（不提交 build 产物）。

**验收标准**：以上 1~9 全部通过并记录验证摘要，最终本地 commit 标记 Phase 2 里程碑完成。

---

## 6. 推荐执行顺序与依赖

```text
T2.1（shared 契约/纯函数）
  ├─► T2.2（服务端道具）──► T2.4（AI 与断线托管，依赖道具世界状态）
  ├─► T2.3（能量/橡皮筋）
  └─► T2.5（音频，可与 T2.2/T2.3 并行）
T2.2 + T2.3 + T2.4 ──► T2.6（HUD/渲染/预测接入）
T2.5 + T2.6 ─────────► T2.7（端到端验收）
```

- 每完成一个任务通过验收后执行一次本地 `git commit`；提交信息格式沿用 `feat: ...` / `docs: ...` / `fix: ...`。
- 任何为通过验收而调整的默认参数，必须同步更新本任务书常量表与 `changelog/` 记录。
