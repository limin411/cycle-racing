# `v0.4` 全模式矩阵、影子幽灵车与 `/tv` 大屏投屏

- **日期**：2027-01-01
- **序号**：`20270101-06`
- **类型**：`feat` / `test` / `chore`
- **触发原因 / 关联任务书**：[12-v0.4-implementation-plan.md](../specs/12-v0.4-implementation-plan.md)
- **变更内容**：
  - 玩法模式扩展为 6 种：`single`、`grand_prix`、`elimination`、`team_battle`、`party_chaos`、`time_trial`
  - 新增 `set_team` / `tv_watch` 协议消息、`eliminated` / `team` 快照字段、`player_eliminated` / `chaos_event` 事件、`teamBattle` 结算汇总
  - 新增 `GhostReplay` 量化采样、PostgreSQL 幂等迁移 `v2`（`ghost_replays` 表）+ 内存降级与 `GET /api/ghosts/:trackId`
  - 新增 `/tv` 独立只读大屏导播模式（不占 8 人名额、自动导播镜头、常驻扫码二维码、顶部公告条）

## 验证状态

- `pnpm check` 全部通过：
  - `check:docs`：46 个 Markdown 文件，0 断链
  - `check:ui`：客户端零原生 `<select>`
  - `typecheck`：`shared` / `client` / `server` 均零错误
  - 单元测试与集成测试共 **259 / 259** 通过（`shared` 91、`client` 78、`server` 90，含 `v04.test.ts` 覆盖 6 模式校验、幽灵帧量化/跨圈插值、同队跳过碰撞与团队总分、淘汰赛末位淘汰、疯狂乱斗全局事件、计时赛幽灵录制与 `GET /api/ghosts/:trackId`、`tv_watch` 零席位广播）
  - 生产构建 `pnpm build` 通过
- `ego-browser` 双标签页实机验收（`1280×720`）：
  - 大厅模式下拉列出全部 6 种模式，`team_battle` 正确显示红/蓝队切换按钮
  - `/tv?banner=2027 局域网自行车派对赛` 访问 `/health` 返回 `players: 1, tvWatchers: 1`（不占参赛名额）
  - 大厅俯瞰二维码墙 + 竞速自动导播（`[0-4]` 切换追击 / 俯瞰镜头）均渲染正常，`errors: []`、`pageErrors: []`
