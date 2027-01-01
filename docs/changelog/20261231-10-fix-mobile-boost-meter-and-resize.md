# 修复移动端 HUD 尺寸异常（氮气条竖立成巨型胶囊）与尺寸自适应

- **日期**：2026-12-31
- **序号**：`20261231-10`
- **类型**：`fix`
- **触发原因 / 关联记录**：用户实机反馈——iPhone 17 Pro Max（微信内置浏览器横屏）中手机画面「尺寸很奇怪」：屏幕中央出现一个巨大的竖向胶囊状氮气条，遮挡赛车与赛道。日志见前文建模优化 QA 截图（`build/e2e/fix-mobile-*.png`）。
- **涉及文件**：
  - 修改：`packages/client/src/styles/main.css`、`packages/client/src/engine/TrackScene.ts`
  - 修改文档：`./README.md`（索引）

## 一、根因

1. **氮气条被竖立成 240px 高的胶囊**：Phase 2 把 `.hud-top-center` 改成了纵向 flex 容器（`flex-direction: column`，为了把状态胶囊放到氮气条下方），而 `#hud-boost` 仍保留 Phase 1 的 `flex: 0 1 240px`。在纵向容器里，flex-basis 作用于高度，于是氮气条变成 240px 高、被 `min-width: 132px` 撑宽的竖向大胶囊，居中悬在画面正中央。PC 端同样存在，只是此前未被注意到。
2. **iOS 内嵌浏览器（微信横屏）尺寸不自适应**：`#app` 用 `width: 100vw; height: 100dvh` 而不是跟随 `position: fixed; inset: 0`；`TrackScene` 只监听 `window.resize`，在微信工具栏/安全区变化或旋转后 iOS 延后更新尺寸时画布可能保持旧尺寸。另外微信提示横幅（`#wechat-banner`）会盖住竞速 HUD 顶部。
3. **大屏 iPhone 横屏未命中紧凑断点**：iPhone 17 Pro Max 横屏 CSS 视口为 `956×440`（微信 WebView 约 `860×382`），原来的 `max-width: 900px` / `max-height: 430px` 断点把 956 宽的 Safari 横屏排除在紧凑 HUD 与 88px 小地图之外。

## 二、修复内容

| 编号 | 变更 | 说明 |
| :--- | :--- | :--- |
| 1 | `#hud-boost` 改为 `flex: 0 0 auto; width: min(240px, 30vw); height: 38px` | 不再受纵向 flex 的 `flex-basis` 影响，恢复横向能量条；`max-height: 450px` 紧凑档为 `width: min(200px, 30vw); height: 30px` |
| 2 | `#app` 去掉 `width: 100vw; height: 100dvh`，仅保留 `position: fixed; inset: 0` | 画布区域与 WebView 视口一致，避免 iOS 单位与工具栏高度不一致 |
| 3 | `TrackScene` 增加 `orientationchange`（延后 250ms 重试）、`visualViewport.resize` 与容器 `ResizeObserver` | 微信横屏/工具栏变化/旋转后画布始终保持正确尺寸；`dispose()` 同步清理 |
| 4 | `body.has-wechat-banner` 下 `.hud-top` / `.hud-minimap` / `.hud-rank-delta` 下移 | 微信提示横幅不再盖住竞速 HUD |
| 5 | 断点 `max-width: 900px → 960px`、`max-height: 430px → 450px` | 覆盖 iPhone 17 Pro Max 等大屏 iPhone 横屏（956×440） |

## 三、验证结果

- `pnpm typecheck`、`pnpm test`（shared 77 / client 46 / server 71）、`pnpm build` 全部通过。
- 真实浏览器（ego-browser + CDP 设备模拟）验证：
  - PC `1280×720`：氮气条 `240×38 @ (537,10)`，横向；`build/e2e/fix-pc-1280.png`。
  - 大屏 iPhone 横屏 `956×440`（Safari UA）：紧凑 HUD，氮气条 `200×30 @ (401,6)`，小地图 88px；`build/e2e/fix-mobile-safari-956-race.png`。
  - 微信 UA `956×440`：提示横幅高 38px，HUD 整体下移到横幅下方（`.hud-top` 高 82，氮气条 `240×38 @ (372,44)`）；`build/e2e/fix-mobile-wechat-banner.png`。
  - 微信 WebView 近似 `860×382`：氮气条 `200×30 @ (342,6)`，小地图 88px，按钮区无重叠；`build/e2e/fix-mobile-860-race.png`。
- 验收后已关闭浏览器任务空间与服务，`3123` 端口释放。

## 四、待确认项

- [ ] 用户实机复测：因服务端用户运行在 `:3000`，需重新 `pnpm build` 并重启 `pnpm start`（新 CSS 已构建进 `packages/client/dist`）。
- [ ] 用户截图中左侧约 60px 黑色竖带为微信横屏 WebView 的原生安全区留边（非页面布局缺陷，页面内容按 WebView 可视宽度正常铺满）；用「在浏览器打开」（Safari）可获得完整横屏画面。
