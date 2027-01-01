# 切换 `pi` 为全能力实测模式

- **日期**：2026-12-30
- **序号**：`20261230-04`
- **类型**：`chore` / `decision`
- **触发原因 / 关联记录**：用户在 T0.1 完成后明确要求尽可能调用 `pi` 全部能力（测试 `pi` 完整能力栈）。
- **涉及文件**：
  - 修改：`../specs/05-implementation-plan.md`、`./README.md`
  - 新增：`./20261230-04-enable-full-pi-capabilities.md`

## 一、变更明细

| 编号 | 文档与章节 | 变更前 | 变更后 | 原因 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `05` §1 | 禁用 MCP / extensions / session 并收窄 `--tools` | 统一改为 `pi --approve -p --model minimax-cn/DeepSeek-Flash --session-id cycle-racing-mvp`，并明确各子任务覆盖的 MCP / 扩展 / Skill 矩阵 | 完整测试 `mcp__blender`、`mcp__context7`、`subagent`、`task_update`、`managed-processes`、`context-compact`、`tdd`、`code-review`、`diagnosing-bugs`、`ego-browser` |

## 二、后续行动

- [ ] 以全能力模式继续推进 `T0.2`~`T1.5`，在最终报告中输出 `pi` 全能力实测评分表。
