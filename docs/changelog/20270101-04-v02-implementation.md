# `v0.2` 实施：体验闭环、大奖赛连赛、轻社交、3D 领奖台与持久化底座

- **日期**：2027-01-01
- **序号**：`20270101-04`
- **类型**：`feat` / `test` / `chore`
- **触发原因 / 关联任务书**：[10-v0.2-implementation-plan.md](../specs/10-v0.2-implementation-plan.md)
- **涉及文件**：
  - `packages/shared/src/vehicles/stats.ts`、`packages/shared/src/protocol/messages.ts`、`packages/shared/src/physics/step.ts`、`packages/shared/src/index.ts`、`packages/shared/src/v02.test.ts`
  - `packages/server/src/persistence/*`、`packages/server/src/http/lan.ts`、`packages/server/src/room/RoomManager.ts`、`packages/server/src/index.ts`、`packages/server/src/v02.test.ts`
  - `packages/client/src/engine/podiumShowcase.ts`、`packages/client/src/engine/TrackScene.ts`、`packages/client/src/audio/AudioManager.ts`、`packages/client/src/net/NetClient.ts`、`packages/client/src/ui/RecordsModal.ts`、`packages/client/src/ui/hudState.ts`、`packages/client/src/ui/AppUI.ts`、`packages/client/src/main.ts`、`packages/client/src/styles/main.css`、`packages/client/src/i18n/{en,zh-CN,zh-TW}.ts`、`packages/client/src/ui/v02.test.ts`
  - `deploy/k3s/*`、`.env.example`、`docs/specs/10-v0.2-implementation-plan.md`、`docs/specs/README.md`、`docs/changelog/README.md`

## 一、核心交付

- **轻度车型特性 + 公平开关**：`road_bike`（极速/尾流）与 `mountain_bike`（路肩抗性/腾空/抗撞）进入前后端共享物理与选车四维属性条，房主可一键切回纯外观公平模式。
- **多赛道积分大奖赛（Grand Prix）**：支持 `single` / `grand_prix` 模式切换，按 `15/12/10/8/6/4/2/1` 累计积分与总冠军判定，结算页支持「下一赛段」。
- **3D 领奖台结算**：新增 `PodiumShowcase`，前三名站上金/银/铜领奖台循环播放 `Celebrate` 动画并伴随彩带粒子，结算卡底置半透明避免遮挡舞台。
- **大厅实时改装与房主管理**：大厅内置换装抽屉（即时改昵称/车队色/头饰并同步 3D 展示台），新增房主踢人与倒计时取消发车。
- **局内计时、特技反馈与轻社交**：HUD 实时比赛计时器、圈速统计、空中特技/完美落地/新纪录提示与音效；车铃（`Q`/`H`）与紧凑折叠表情气泡（4 枚）+ 观战加油喝彩。
- **可选 PostgreSQL 持久化与档案认领**：新增 `PersistenceStore`（`MemoryStore` 零库默认 + `PostgresStore` 幂等迁移），支持 `/api/leaderboards/:trackId`、`/api/matches`、`/api/profile/:id` 及加盐 `scrypt` 限流的 `/api/profile/claim` 与 `/api/profile/login`。
- **内网 K3s 部署清单**：新增 `deploy/k3s/` 无凭据模板与 `PUBLIC_URL` 二维码覆盖支持（`replicas: 1`、`strategy: Recreate`）。

## 二、验证状态

- `pnpm check` 全量通过：`check:docs`（42 个 Markdown，0 断链）、`check:ui`（零原生 `<select>`）、`typecheck`（`shared` / `client` / `server`）、**240 项单元测试**（`shared` 83 / `client` 78 / `server` 79）与全仓库构建通过。
- `ego-browser` 实机验收（PC `1280×720`、手机竖屏 `390×844`、手机横屏 `844×390`）：
  - 发现并修复 6 项真实体验缺陷：表情弹出层 `pointer-events` 穿透、排行榜非激活标签对比度、倒计时“取消发车”居中排布、换装“应用”按钮换行、手机横屏顶栏隐藏冗余计时器、结果页去除不透明背景并修正 3D 领奖台相机优先级与 `#race-hud` 隐藏规则。
  - 最终验收结果：`consoleErrs: []`、`pageErrors: []`，手机横竖屏 HUD 零重叠，3D 金/银/铜领奖台与彩带及三位车手 `Celebrate` 动画完整呈现，🔥 头顶表情气泡实点触发正常。
  - 验收截图归档于 `build/e2e/v02/`（本地未跟踪目录），测试服务与浏览器任务空间均已清理。
