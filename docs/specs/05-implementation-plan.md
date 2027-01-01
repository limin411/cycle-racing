# 05 — Phase 0~1 可执行任务书与协作调度规范

> 本文件将 [01~04 文档](./README.md) 拆解为可逐项执行、可自动验证的施工单元，并固化 **DeepSeek-Flash 执行 + Antigravity 审查兜底** 的协作协议。

---

## 1. 已拍板协作与范围决策

1. **本轮范围**：完成 **Phase 0（导出/校验管线 + 灰盒样板 + 压缩同步）** 与 **Phase 1（PC 键盘 + 手机横屏触屏局域网联机可玩 MVP）**。
2. **执行模型（全能力模式）**：`pi --approve -p --model minimax-cn/DeepSeek-Flash --session-id cycle-racing-mvp "<prompt>"`。
   - 启用 `--approve` 信任项目级 `.pi/mcp.json`（激活 Blender 5.3 MCP `mcp__blender`），同时保持 `mcp__context7`、`mcp__exa`、`mcp__firecrawl`（经 `tool_search` 按需发现）可用。
   - 复用固定 `--session-id cycle-racing-mvp`，贯通会话记忆、`task_update` 进度跟踪与 `context-compact`。
   - 全量启用本地扩展（`subagent`、`managed-processes`、`task-progress`、`context-compact`、`system-notify`）与内置 Skills（`tdd`、`code-review`、`diagnosing-bugs`、`ego-browser`、`research`）。
   - **禁止**再传入 `--no-mcp` / `--no-extensions` / `--no-session` 或收窄 `--tools`；`-p` 无交互模式提醒模型勿调用 `ask_user`。
   - 能力测试映射：`T0.2`（`task_update` + `mcp__blender` 文档 + `subagent`）→ `T0.3`（`mcp__blender` `.blend` 检视/渲染预览）→ `T0.4`（`mcp__context7` 查 `@gltf-transform` v4 + `code-review`）→ `T1.1`（`tdd` + `subagent`）→ `T1.2`（`tdd`）→ `T1.3`（`mcp__context7` 查 Three.js `0.188`）→ `T1.4`（`subagent` + `code-review`）→ `T1.5`（`managed-processes` + `ego-browser`）；打回重试时使用 `diagnosing-bugs`。
3. **打回与接管阈值**：每个子任务由审查方独立核对 `git diff` 并运行验收命令；同一子任务最多打回 DeepSeek-Flash 修复 **2 次**，若第 2 次仍未通过则由审查方直接接管修复并在里程碑说明中标注。
4. **中途进房**：`lobby` 外阶段扫码进入的玩家自动以 `role: 'spectator'` 观战实时 3D 画面，返回大厅或再来一局时自动晋升为 `'racer'`。
5. **AI 补位语义**：配置字段统一为 `fillToRacers`（`0` 关闭 / `4` / `6` / `8`，默认 `8`；Phase 1 仅跑真人、预留字段与界面，Phase 2 接入 AI）。
6. **前端 UI 栈**：`packages/client/src/ui/` 采用**零框架原生 TypeScript + HTML/CSS**。
7. **Git 提交策略**：每完成并通过一个里程碑审查，执行一次本地 `git commit`（严禁 `git push`）。

---

## 2. Phase 0 任务清单（Milestone 1）

| 任务 ID | 范围与核心交付物 | 验收命令 / 检查项 |
| :--- | :--- | :--- |
| **T0.1** | 根目录 `package.json`、`pnpm-workspace.yaml`、`tsconfig.base.json`；`packages/{shared,server,client}` 骨架及依赖安装（`@gltf-transform/*`、`meshoptimizer`、`sharp`、`typescript`、`vitest`、`tsx`、`ws`、`qrcode`、`three`、`vite`） | `pnpm install` 退出 0；Node 动态导入 `@gltf-transform/core` / `extensions` / `functions` / `meshoptimizer` / `sharp` 输出 `DEPS_OK` |
| **T0.2** | `blender/scripts/common/{__init__,coords,validator}.py`、`blender/scripts/{generate_palette,export_vehicle,export_track,export_prop}.py` | `python3 -m py_compile ...` 退出 0；`generate_palette.py` 生成有效 `256×256` PNG；代码审阅确认无 `action.fcurves` / `Curve.to_mesh()` 等 Blender 5.3 陷阱 |
| **T0.3** | `blender/scripts/create_graybox_samples.py`（1 辆灰盒车、1 条灰盒环道、6 个灰盒道具/头饰/装饰）与 `blender/scripts/test_pipeline.py`（正向导出校验 + ≥6 条负向 Validator 用例） | Blender 无头运行 `create_graybox_samples.py` 退出 0；`python3 blender/scripts/test_pipeline.py` 全部正向及负向断言通过 |
| **T0.4** | `scripts/build-assets.mjs`（增量 mtime、`--force`、`@gltf-transform` 压缩、`join` 仅赛道、`palette_main` 豁免 WebP 保留 PNG、体积预警、同步产物与生成 `catalog.json`） | `pnpm assets:build -- --force` 退出 0；GLB 检查确认 `EXT_meshopt_compression` 存在、`palette_main` 为 `image/png`、`boost_pad_arrow` 为 `image/webp`、车含 6 动画且无 `CTRL_Test`、静态赛道 primitive `<= 6` |

---

## 3. Phase 1 任务清单（Milestone 2）

| 任务 ID | 范围与核心交付物 | 验收命令 / 检查项 |
| :--- | :--- | :--- |
| **T1.1** | `packages/shared`：`protocol/messages.ts`、`track/spline.ts`、`physics/{constants,step}.ts`、`assets/index.ts`、`index.ts` 及 Vitest 单测 | `pnpm --filter @cycle-racing/shared test && pnpm --filter @cycle-racing/shared build` 100% 通过；核对 `makeBasis(-R, U, T)` 与转向/压弯/曲率符号 |
| **T1.2** | `packages/server`：`http/lan.ts`（RFC1918 白名单 + ASCII/DataURL 二维码）、`room/RoomManager.ts`（完整状态机、30Hz 权威 tick、20Hz 快照、观战、重连、房主迁移、15s 完赛倒计时）、`index.ts`（静态服务 + `/api/lan-info` + `/health` + `/ws`）及 WS 集成测试 | `pnpm --filter @cycle-racing/server test && pnpm --filter @cycle-racing/server build` 100% 通过 |
| **T1.3** | `packages/client` 引擎层：`index.html`（`viewport-fit=cover`）、`engine/AssetManager.ts`（本地 `MeshoptDecoder`、`MAT_Palette` 全局单例 `NearestFilter` 禁 mipmap）、`engine/VehicleView.ts`（`SkeletonUtils.clone`、动画混合、车轮/前叉联动、假阴影）、`engine/TrackScene.ts`（DPR 上限、画质分级、`InstancedMesh`、跟随/后视/观战相机、Draw Call 统计） | `pnpm --filter @cycle-racing/client build` 退出 0；构建产物不含任何外部 `https://` CDN 脚本 |
| **T1.4** | `packages/client` 交互与界面层：`input/InputManager.ts`（PC + Gamepad + 手机多点触控 Pointer Events）、`net/NetClient.ts`（`ping`/`pong` 时钟同步、本地预测纠偏、80ms 远端插值）、`ui/` + `styles/main.css`（零框架原生 TS、微信引导、竖屏旋转提示、加入/大厅/HUD/观战/设置/结算）、`main.ts`（可选 `wakeLock`） | 根目录 `pnpm test && pnpm build` 全量通过 |
| **T1.5** | 端到端与浏览器验证：启动真实服务，校验静态资源 HTTP 200；验证 PC (`1280×720`) + 手机横屏 (`844×390`) 双端进房、二维码、倒计时、赛跑推进、中途观战、零控制台/WebGL 错误及 Draw Call `<= 90`，验证完成后关闭测试服务 | 全量验证脚本退出 0，无残留监听进程 |

---

## 4. 环境约定

- **Blender 路径**：默认 `/Applications/Blender.app/Contents/MacOS/Blender`（支持环境变量 `BLENDER_PATH` 覆盖）。
- **离线局域网**：严禁客户端引用任何外部 CDN 资源；`MeshoptDecoder` 随 Vite 本地打包。
- **测试清理**：任何验证阶段启动的测试服务器必须在步骤结束时显式退出并确认端口释放。
