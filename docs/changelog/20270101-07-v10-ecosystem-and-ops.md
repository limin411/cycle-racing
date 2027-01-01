# `v1.0` 开源生态、活动主题定制、管理接口与 PWA 收口

- **日期**：2027-01-01
- **序号**：`20270101-07`
- **类型**：`feat` / `test` / `chore`
- **触发原因 / 关联任务书**：[13-v1.0-implementation-plan.md](../specs/13-v1.0-implementation-plan.md)
- **变更内容**：
  - 根版本号升级为 `1.0.0`
  - 新增 `EventConfig`、`GET /api/event-config` 与 `MemoryStore` / `PostgresStore` 持久化（复用 `event_configs` 表）
  - 新增严格 Fail-Closed、常量时间鉴权的 `/api/admin/event-config`、`/api/admin/reset-records`、`/api/admin/export-results.csv`（含 CSV 公式注入中和）
  - 新增 PWA `manifest.webmanifest`、矢量图标与受限安全上下文注册的 `sw.js`
  - 新增 `scripts/scaffold-mod.mjs` 社区 Mod 脚手架、开发指南与运维备份/PWA 文档

## 验证状态

- `pnpm check` 全部通过：
  - `check:docs`：50 个 Markdown 文件，0 断链
  - `check:ui`：客户端零原生 `<select>`
  - `typecheck`：`shared` / `client` / `server` 均零错误
  - 单元测试与集成测试共 **261 / 261** 通过（`shared` 91、`client` 78、`server` 92，含 `v10.test.ts` 覆盖 `ADMIN_TOKEN` Fail-Closed `503`/`401`、活动配置校验持久化、CSV 公式注入中和、清空榜单/幽灵）
  - 生产构建 `pnpm build` 通过
- `scripts/scaffold-mod.mjs` 冒烟：成功生成 `sakura_loop`（赛道）与 `cargo_trike`（车辆）模板目录（`spec.json` + Blender 脚本骨架 + `README.md`）并清理临时目录。
- `ego-browser` 实机验收（`1280×720`）：
  - `GET /manifest.webmanifest` 返回 `200 OK`、`Content-Type: application/manifest+json; charset=utf-8`
  - 通过 `POST /api/admin/event-config` 动态更新后，访问 `/tv` 自动呈现标题 `Cycle Racing 1.0`、顶部横幅与 `--event-accent: #10b981`，`serviceWorker` 可用，`errors: []`、`pageErrors: []`
