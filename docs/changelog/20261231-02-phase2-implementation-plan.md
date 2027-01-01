# 新增 Phase 2 街机派对核心乐趣任务书与契约扩展决策

- **日期**：2026-12-31
- **序号**：`20261231-02`
- **类型**：`feat` / `decision` / `chore`
- **触发原因 / 关联记录**：用户确认在 Phase 1 收尾后编写 Phase 2 可执行任务书；基于 `01` §1.2/§2 与 `02` §2.3/§3.3 将 Phase 2 拆解为可验收任务单元。
- **涉及文件**：
  - 新增：`../specs/06-phase2-implementation-plan.md`、`./20261231-02-phase2-implementation-plan.md`
  - 修改：`../specs/README.md`（§2 目录、§4 Phase 2 任务书入口）、`./README.md`（变更索引）

## 一、变更背景

Phase 0/1 已交付可玩 MVP，但 Phase 2 涉及的新协议字段、道具时序、AI 补位生命周期、断线托管与性能约束仍散落在 `01`/`02` 设计文档中，缺少逐项可施工、可验证的任务书。本次新增 `06-phase2-implementation-plan.md` 固化任务边界与默认参数，并记录本轮拍板的契约取舍。

## 二、变更明细

| 编号 | 文档与章节 | 变更前 | 变更后 | 原因 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | 新增 `06` §4~§5 | 无 Phase 2 任务拆分 | 定义 `T2.1`~`T2.7`：shared 契约/纯逻辑、服务端道具闭环、能量/橡皮筋、AI 补位与断线托管、Web Audio 音效、HUD 与世界表现、端到端验收，并给出验收命令与依赖顺序 | 让 Phase 2 可逐项施工与审查 |
| 2 | `06` §3 | Phase 1 协议未包含道具老虎机与部分状态字段 | 约定最小向后兼容扩展：`RacerSnapshot` 新增 `pendingItem`/`itemRollEndsAtServerTime`/`superSprintTimer`/`drafting`/`magnetTargetId`/`crosswindTimer`；`event.kind` 新增 `item_roll_start`/`item_roll_ready`/`item_use`/`shield_break`/`item_expire`；不改 C2S 消息、复用 `itemUseSeq` | 支撑 1.2s 老虎机、护盾/磁力/横风/道具反馈的前后端同步，同时保持兼容 |
| 3 | `06` §5 T2.1 | 道具掉落与充能参数未量化 | 固化尾流/压弯/落地/橡皮筋/6 道具/掉落权重表默认参数与边界口径 | 消除实现歧义并可单测锁定 |
| 4 | `06` §5 T2.3 | `stepRacer` 当前落地直接发放空中特技 +15，压弯/尾流/橡皮筋未接入服务端 | 明确落地 +25、腾空执行特技后完美落地再 +15；尾流/压弯/橡皮筋由服务端按纯函数计算后传入 | 对齐 `01` §1.2 并保证前后端预测一致 |
| 5 | `06` §5 T2.4 | `fillToRacers` 仅预留字段与 UI，AI 难度无协议字段 | AI 在 `start_race`/countdown 按目标总人数（仅计在线真人参赛者）生成，贯穿 countdown/racing/results，回大厅清除、rematch 重建；AI 不参与房主迁移/准备/重连；本轮不新增 `aiDifficulty`（固定中等强度） | 明确 AI 生命周期与边界，避免协议扩张 |
| 6 | `06` §1.3 / §2 | 无 | 明确不在范围（正式美术资产、AI 难度选择、持久化、外部 CDN）与协议变更管理、TDD、性能红线（手机 DC ≤ 90）、本地提交与清理规则 | 锁定范围与工程质量底线 |

## 三、影响范围与兼容性

- 新增协议字段均为可选/向后兼容扩展；既有 C2S/S2C 字段语义不变。`T2.1` 施工时需同步更新 `02-technical-architecture.md` §3.3 并在 changelog 追加记录。
- 本轮仅文档改动，不影响当前运行时代码与 Phase 1 行为。
- 默认参数（尾流、充能、道具时长/范围/权重、AI 补位策略）作为实施基线；如实施中调参需同步更新 `06` 与该参数表并留痕。

## 四、待办 / 待确认项

- [ ] 按 `06-phase2-implementation-plan.md` §6 顺序执行 `T2.1`~`T2.7`，每任务验收后本地 commit（严禁 `git push`）。
- [ ] `T2.1` 落地时同步修订 `02` §3.3 协议 Schema 并登记 changelog。
- [ ] `T2.5` 若在设置抽屉新增音频控件，需同步确认与现有 `UiSettings` 持久化字段兼容。
