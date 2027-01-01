# 全量审核、移动端仿真与视觉/管线缺陷修复

- **日期**：2027-01-01
- **序号**：`20270101-02`
- **类型**：`fix` / `test` / `review` / `chore`
- **触发原因 / 关联记录**：用户指示按审核建议清理过时文档，并委托代为审核与处理原定人工/真机项。本次完成全量测试、资产管线校验、多视口 `ego-browser` 仿真与逐张截图美术复核，发现并修复 8 项真实缺陷（含赛道量化导致的标线闪烁、栈桥亭屋顶错位、手机自适应分辨率未生效、iOS 音频 `interrupted` 未恢复等）。
- **涉及文件**：
  - 修改：`blender/scripts/formal_tracks.py`、`blender/tracks/sunny_seaside.blend`、`blender/tracks/neon_city.blend`、`scripts/build-assets.mjs`、`packages/client/public/assets/tracks/*`、`packages/client/src/engine/TrackScene.ts`、`packages/client/src/engine/paletteMaterial.ts`、`packages/client/src/engine/palettePbr.ts`、`packages/client/src/audio/AudioManager.ts`、`packages/client/src/audio/audio.test.ts`、`packages/client/src/input/InputManager.ts`、`packages/client/src/main.ts`、`packages/client/src/styles/main.css`
  - 文档：`../specs/README.md`、`../specs/07-phase3-implementation-plan.md`、`../specs/08-modeling-optimization.md`、`./20270101-01-visual-overhaul-refined-lowpoly.md`、`./README.md`

## 一、发现并修复的缺陷

| 编号 | 级别 | 问题与根因 | 修复 |
| :--- | :--- | :--- | :--- |
| 1 | P0 | **两条赛道标线与路面严重 Z-Fighting 闪烁**：`scripts/build-assets.mjs` 对 `join()` 合并了 ~1,400 m 地面/海面圆盘的静态赛道执行 `meshopt({ level: 'medium' })`，14-bit 位置量化步长约 `8.5 cm`，将仅高于路面 `3~4 cm` 的白边线、虚线中线、霓虹灯条压入沥青平面 | 赛道 GLB 改为保留 float32 `POSITION`，仅量化 UV/权重/颜色并继续使用 `EXT_meshopt_compression`（`FILTER` 模式）；`sunny_seaside` 压缩后 `395.5 KB`、`neon_city` `705.9 KB`，彻底消除标线闪烁 |
| 2 | P0 | **海滨栈桥亭与灯塔小屋屋顶穿模/旋转异常**：`formal_tracks.py` 在 `end`（已含赛道高度 Z）上再次叠加 `deck_z`，且误用 4 边 `g.tube` 生成屋顶导致菱形屋顶斜插向下穿透甲板/墙体 | 改为复用平底人字屋顶 `add_roof()`（右手法向朝外）并重新生成 `sunny_seaside.blend` 与 GLB |
| 3 | P1 | **手机端动态分辨率实际上未生效 + 首 3 秒掉帧永久锁死低画质**：`main.ts` 每帧传 `dt * slowMo.scale` 给 `renderFrame(dtOverride)`，但 `TrackScene.ts` 以 `typeof dtOverride !== 'number'` 禁用自适应；同时首 3 秒探测会将低于 45 FPS 的设备永久写入 `localStorage` 为 `low` | `renderFrame` 增加 `allowAdaptive` 参数由 `main.ts` 显式开启；手机端跳过会关闭阴影/细节的永久降档探测，PC 端自动降档也不再覆盖 `localStorage` |
| 4 | P1 | **iOS Safari 音频 `interrupted` 状态无法恢复**：切后台/控制中心/来电后 WebKit 可能进入 `'interrupted'` 而非 `'suspended'`；原代码仅判断 `'suspended'`，且设置抽屉开启音效未触发解锁 | `AudioManager.ts`、`InputManager.ts` 同时处理 `'suspended'` 与 `'interrupted'`（补单测）；`main.ts` 在开启音效设置时调用 `unlockAudio()` / `audio.unlock()` |
| 5 | P1 | **多视口 HUD / 弹窗遮挡与横屏输入框缩放风险**：`667×375` 横屏顶栏左/中/右三组碰撞；`320×568` 竖屏微信双行横幅压住顶栏；横屏输入框 `font-size: 14px` 会触发 iOS Safari 自动放大；全局 `⚙️` 与设置抽屉层级（`z-index: 26/18/22`）低于加入/大厅/结算面板（`40`）；底部已连接胶囊在大厅/结算遮挡按钮与称号卡；窄竖屏结算右上角 `⚙️` 压住标题副文案 | `main.css` 补全 `667×375` 横屏压缩规则、`320~340px` 微信横幅让位、横屏输入框保持 `16px`、提升设置按钮/抽屉/Toast 层级（`45/48/50/60`）、在加入/大厅/结算隐藏冗余 `connected` 胶囊、窄竖屏结算面板增加顶部让位 |
| 6 | P2 | **Three.js 0.188 弃用警告**：`THREE.PCFSoftShadowMap` 每次启动打印 `has been removed` 警告 | 切换为 `THREE.PCFShadowMap`，实测控制台错误与警告均为 `[]` |
| 7 | P2 | **海面远处波纹摩尔纹 & 霓虹夜赛道路面高光偏刺眼**：高频正弦波纹无距离衰减；`night_asphalt` 粗糙度 `0.46` 在主光下泛出较强白光 | `paletteMaterial.ts` 为水波叠加距离衰减（`45~210 m`）；`palettePbr.ts` 将 `night_asphalt` 粗糙度调至 `0.62` |
| 8 | 流程 | **文档滞后**：`20270101-01` 仍写着“尚未提交”（实际已提交于 `08e3277`） | 已更正该条目并同步 `README.md`、`07`、`08` |

## 二、验证结果（2027-01-01）

- `pnpm typecheck`：通过（shared / client / server）。
- `pnpm test`：**212 通过**（shared 77 / client 64 / server 71），含新增 iOS `'interrupted'` 音频恢复单测。
- `pnpm build`：通过；客户端产物外部 URL 扫描仅 `http://www.w3.org/1999/xhtml`（SVG 命名空间）与 `http://localhost:3000` 默认兜底，无任何外部 CDN。
- 资产管线：`python3 blender/scripts/test_pipeline.py` **276 项检查全部通过**（含栈桥亭/小屋屋顶重建后复跑）。
- `ego-browser` 多视口真服务验收（双端同局完整跑通 `sunny_seaside` 与 `neon_city`、结算、回大厅、设置抽屉、微信横幅仿真、iPhone UA + Touch 仿真）：
  - 视口覆盖：PC `1280×720`（注：实际宿主窗口 `2560×1247`）、手机竖屏 `440×956` / `390×844` / `320×568`（含微信横幅）、手机横屏 `844×390` / `956×440` / `667×375`（含微信横幅）。
  - 全部视口重叠检查：`leftRight` / `boostMinimap` / `hudTopMinimap` / `leftBoost` / `rightBoost` / `steerBrake` / `itemBoost` / `bannerHudTop` / `bannerMinimap` 全部为 `false`。
  - UI 检查：加入/大厅/结算 `⚙️` 可点击、设置抽屉位于大厅上方、横屏输入框 `fontSize: 16px`、结算页冗余已连接胶囊隐藏、阳光海滨 1 圈结算含 8 行（6 AI）+ 6 个趣味称号。
  - 性能与报错：阳光海滨 PC `159 DC / 215,924 tris`、手机 `390×844` 默认中档 `103 DC / 137,704 tris`（`pixelRatio: 1.5`、`adaptiveEnabled: true`）；双端 `errors: []`、`warns: []`。
  - 视觉截图核对（已逐张打开审阅）：`build/e2e/audit/`、`build/e2e/audit2/`、`build/e2e/audit3/` 确认标线锐利、栈桥亭屋顶归位、霓虹高光柔和、玻璃 UI 统一。
  - 清理：已关闭 `ego-browser` 任务空间并停止 `:3123` 测试服务。

## 三、仍需真机/本人确认的物理限制项

- [ ] **物理真机硬件复测**（桌面仿真无法替代）：在真实 iOS Safari、Android Chrome 与微信内置浏览器中确认 GPU 帧率/发热、自适应降分辨率体验、扬声器实际音色/震动反馈、刘海/灵动岛/Home Bar 安全区与单手/双手拇指舒适度。
- [ ] **主观审美与聚会手感微调**：当前程序化美术、配色、AI 三档强度、机关密度已通过自动化与截图审核；若需微调个人偏好可在真机试玩后调整。
