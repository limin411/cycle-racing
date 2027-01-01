# Phase 0 ~ Phase 1 里程碑完成归档与收尾验收

- **日期**：2026-12-31
- **序号**：`20261231-01`
- **类型**：`chore` / `decision`
- **触发原因 / 关联提交**：Phase 0 提交 `4aafe67` 与 Phase 1 提交 `4425210` 已落地；本次完成 Phase 1 收尾（路线图勾选、基线回归验证与留痕）。
- **涉及文件**：
  - 修改：`../specs/README.md`（§4 路线图 Phase 0/1 勾选、§2 文档目录补充 `06`）
  - 新增：`./20261231-01-phase0-1-milestone-done.md`

## 一、变更背景

`4425210` 已实现 Phase 1 可玩局域网 MVP，但 `README.md` 路线图仍未勾选对应条目，且缺少里程碑完成留痕。本次按 changelog 铁律补齐归档，并重新跑通当前基线测试、构建与类型检查，为 Phase 2 施工建立干净基线。

## 二、变更明细

| 编号 | 文档与章节 | 变更前 | 变更后 | 原因 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `../specs/README.md` §4 | Phase 0 后 3 项、Phase 1 全部 3 项未勾选 | 全部勾选 `[x]` | 归档 Phase 0/1 已交付状态 |
| 2 | `../specs/README.md` §2 | 文档目录仅列至 `05` 与 `changelog` | 新增 `06-phase2-implementation-plan.md` 条目并将 `changelog` 顺延为第 7 项 | 建立 Phase 2 任务书入口 |

## 三、基线验证结果（2026-12-31）

| 命令 | 结果 |
| :--- | :--- |
| `pnpm test` | 通过：`shared` 2 文件 56 测试、`server` 1 文件 36 测试、`client` 1 文件 3 测试全部通过 |
| `pnpm build` | 通过：`shared`、`server`、`client`（Vite 生产构建）退出 0 |
| `pnpm typecheck` | 通过：3 个包 `tsc --noEmit` 全部退出 0 |

> 说明：Phase 0 的 `scripts/build-assets.mjs` 与灰盒资产自 `4425210` 后未变更，本次未重新执行 `assets:build` 以避免无意义刷新 `catalog.json` 时间戳；后续若修改资产/导出脚本再按 `T0.4` 验收命令回归。

## 四、影响范围与兼容性

- 仅文档状态更新，不影响运行时代码、协议与资产契约。
- Phase 2 任务书新增见 `20261231-02-phase2-implementation-plan.md`。

## 五、后续行动

- [ ] 按 `06-phase2-implementation-plan.md` 执行 `T2.1`~`T2.7`。
- [ ] 每个子任务验收通过后本地 commit（严禁 `git push`）。
