# 补齐 Phase 0~1 契约留白并建立可执行任务书

- **日期**：2026-12-30
- **序号**：`20261230-03`
- **类型**：`feat` / `decision` / `chore`
- **触发原因 / 关联记录**：实施前就绪核查完成，用户确认 8 项执行与设计决策并启动 Phase 0 + Phase 1 自动调度实施。
- **涉及文件**：
  - 修改：`../specs/README.md`、`../specs/01-gameplay-and-controls.md`、`../specs/02-technical-architecture.md`、`../specs/04-blender-export-pipeline.md`、`./README.md`
  - 新增：`../specs/05-implementation-plan.md`、`./20261230-03-phase0-1-readiness-and-plan.md`

## 一、已拍板的 8 项决策

1. **推进范围**：本轮完成 Phase 0（导出/校验管线 + 灰盒样板 + 压缩同步）与 Phase 1（PC 键盘 + 手机横屏触屏局域网联机可玩 MVP）。
2. **文档先行**：先补全规范中的 Schema / 常量 / 协议留白并落盘任务书，再开始写代码。
3. **协作模式**：自动调用 `pi`（`minimax-cn/DeepSeek-Flash`）按子任务施工，每步由审查方独立核对 diff 并跑验证。
4. **兜底上限**：同一子任务最多打回 DeepSeek-Flash 修复 2 次，仍不过则由审查方接管修复。
5. **中途进房**：非 `lobby` 阶段扫码加入的玩家自动设为 `role: 'spectator'` 观战实时 3D 画面，返回大厅或再来一局时自动晋升为 `'racer'`。
6. **AI 补位语义**：配置字段由 `aiCount` 改为 `fillToRacers`（`0` 关闭 / `4` / `6` / `8`，默认 `8`；Phase 1 仅跑真人、预留协议与 UI，Phase 2 接入 AI）。
7. **前端 UI 技术**：`packages/client/src/ui/` 采用零框架原生 TypeScript + HTML/CSS。
8. **Git 提交**：每个里程碑验收通过后自动执行本地 `git commit`（严禁 `git push`）。

## 二、变更明细

| 编号 | 文档与章节 | 变更前 | 变更后 | 原因 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `01` §3 | 文案写“AI 补位人数(默认补满 8 人)”，未定义中途进房规则 | 明确“自动补满目标总人数（关闭/4/6/8，默认 8）”；补充中途进房自动观战、下局入座规则 | 消除与协议字段冲突，闭环聚会中途扫码体验 |
| 2 | `02` §1、§2.4、§3.3 | 未指定前端 UI 栈；缺物理常量默认值；`RoomState`/`RacerSnapshot`/`WorldHazard`/`BoxState`/`RaceResultRow`/`PartyAward` 仅出现类型名未定义字段；使用 `aiCount` | 明确零框架原生 TS + HTML/CSS；补齐 §2.4 25 项默认物理常量表；补齐全部联机 TypeScript 接口，替换 `aiCount` 为 `fillToRacers`，增补 `role`、`activeTrackId`、`error` 消息及 `boost_start`/`boost_stall` 事件 | 让前后端实现与 `DeepSeek-Flash` 施工有唯一精确契约 |
| 3 | `04` §3.2、§3.3、§6、§6.5、§7.1、§8 | 缺 `generate_palette.py` 规范与 `catalog.json` Schema；缺 `export_prop.py` CLI 参数；缺车辆父链与曲线单样条/缩放校验；灰盒样板未覆盖道具 | 新增 §6.5 色板与加速带贴图生成规范、§7.1 `catalog.json` 完整 Schema、`export_prop.py` 调用参数、车辆父链及曲线校验；扩充灰盒样板含 6 个道具/头饰/装饰并补充根目录 workspace 初始化步骤 | 完整闭环 Phase 0 导出与 `palette_main` 无损豁免测试 |
| 4 | `README.md`、`05-implementation-plan.md` | 无独立可执行任务书 | 新增 `05-implementation-plan.md` 列出 `T0.1`~`T0.4`、`T1.1`~`T1.5` 交付物、验收命令与协作流程，并在 `README.md` 补齐入口与 Phase 0 项 | 便于按子任务调度、审查与回归验收 |

## 三、影响范围与兼容性

- 当前仓库尚未包含业务代码，所有修改均为 Phase 0~1 施工前契约完善。
- 关键字段变更：`RoomConfig.aiCount` → `RoomConfig.fillToRacers`；`RoomPlayer.role` 新增 `'racer' | 'spectator'`；新增 `catalog.json` Schema。

## 四、后续行动

- [ ] 提交 Milestone 0 文档变更。
- [ ] 按 `05-implementation-plan.md` 顺序推进 `T0.1`~`T0.4` 与 `T1.1`~`T1.5`。
