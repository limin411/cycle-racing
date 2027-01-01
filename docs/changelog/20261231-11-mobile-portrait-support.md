# 手机竖屏游玩支持（自适应 HUD / 触控 / 追击相机）

- **日期**：2026-12-31
- **序号**：`20261231-11`
- **类型**：`feat` / `fix`
- **触发原因 / 关联记录**：用户提出“是否可以让这个游戏支持竖屏移动端”。原方案强制横屏并在竖屏显示“请横屏游玩”旋转蒙层；直接移除蒙层后，竖屏 440×956 下 62° 垂直 FOV 的水平视场仅约 31°，且顶部 HUD / 触控区未针对窄屏排布。
- **涉及文件**：
  - 新增：`packages/client/src/engine/cameraRig.ts`、`packages/client/src/engine/cameraRig.test.ts`
  - 修改：`packages/client/src/engine/TrackScene.ts`、`packages/client/src/styles/main.css`、`packages/client/src/ui/AppUI.ts`
  - 修改文档：`../specs/01-gameplay-and-controls.md`、`../specs/README.md`、`../specs/07-phase3-implementation-plan.md`、`./README.md`

## 一、实现内容

| 编号 | 变更 | 说明 |
| :--- | :--- | :--- |
| 1 | 新增 `cameraRig.ts` 纯函数（`resolveCameraRig` / `resolveCameraFov` / `isPortraitAspect` / `horizontalFov`） | 横屏与桌面保持原 rig（垂直 FOV 62°、冲刺 +12°、机位后 5.6 m / 高 2.15 m、前视 2.6 m）；竖屏（宽高比 < 0.85）切换专用 rig：垂直 FOV 78°（冲刺 90°）、机位后 8.4 m / 高 2.75 m、前视 4.2 m / 高 0.75 m，后视镜与大厅俯视轨道（半径 190 / 高 160）同步放大；`TrackScene` 按 `camera.aspect` 实时解析并平滑过渡 FOV。 |
| 2 | 移除“请横屏游玩”旋转引导蒙层 | 删除 `AppUI.ts` 中 `#rotate-overlay` 标记与 `updateOrientationState` 遮挡逻辑、`main.css` 旋转蒙层样式；微信提示与加入页提示改为不提“横屏”。 |
| 3 | 竖屏 HUD 布局（`@media (orientation: portrait) and (max-width: 1024px)`） | `.hud-top` 允许换行：第一行名次/圈数/速度 + 道具 + 设置，第二行整行居中氮气条与状态胶囊；小地图 88px 固定在右上；名次变化、toast、观战条与设置抽屉随竖屏重新定位；`body.has-wechat-banner` 下 HUD/小地图/toast/设置抽屉整体下移避开微信提示条。 |
| 4 | 竖屏触控与超窄屏（320–340px）适配 | 转向键、刹车/道具/冲刺网格与摇杆用 `clamp()` 随视口宽度缩放（320px 宽仍不重叠）；超窄屏压缩 HUD 内边距、字号与道具标签宽度，保证长道具名也不换行；竖屏竞速隐藏“已连接”胶囊（异常状态提示上移到触控区上方），全局修正 `#connection-status` 水平居中。 |
| 5 | 云朵无光照材质 | 竖屏更高的垂直视场会看到云朵底面，原标准材质在背光下呈暗绿色块；`TrackScene` 为 `cloud` 实例创建共享 `MeshBasicMaterial`（仍共享色板贴图与雾），云朵从下方看保持白色/浅蓝，横屏与 PC 一并受益。 |

## 二、验证结果

- 新增 `cameraRig.test.ts` 6 项测试（横屏回归、竖屏几何不变量、水平视场范围、阈值边界、非法宽高比回退、水平 FOV 计算）；`pnpm typecheck` 通过；`pnpm test` **200 通过**（shared 77 / client 52 / server 71）；`pnpm build` 通过。
- 真实浏览器（ego-browser + CDP，Safari iPhone UA、Android Chrome UA、微信 UA）验证：
  - 竖屏 `440×956`（Safari）：HUD 第一行 `y=6..38`、氮气条 `220×32 @ (110,46)`、小地图 `88×88 @ (344,84)`；转向键 84px，右侧网格 70/86px；关键元素无重叠；`build/e2e/portrait-final-440.png`、`portrait3-a/b/c/d.png`。
  - 竖屏 `360×800`（Android Chrome，含长道具名）：HUD 单行高 78，氮气条 `202×32 @ (79,46)`，转向键 70px、右侧 58/70px，无重叠；`portrait-final-360-longitem.png`。
  - 竖屏 `320×640`（含长道具名）：HUD 单行高 76，道具标签省略号截断，底部键区无重叠；`portrait-final-320-longitem.png`。
  - 竖屏 + 微信 UA `440×956`：提示条高 38px，HUD/小地图/toast 全部位于提示条下方且无遮挡；`portrait-wx-race.png`。
  - 竖屏 `360×800` 霓虹都市：夜景与相机正常，Draw Call ≤ 106 / 面数 ≤ 147k；`portrait-360-neon-a/b.png`。
  - 同一页面从 `440×956` 切到 `360×800` 再切到 `956×440` 横屏：画布尺寸、HUD 布局与相机 FOV 实时自适应，横屏回归无异常；`portrait-final-landscape-956.png`。
  - 验收后已关闭浏览器任务空间与服务，`3123` 端口释放。

## 三、待人工确认

- [ ] 真机竖屏手感：竖屏相机（更高更远 / FOV 78°）与转向/刹车/道具/冲刺拇指热区是否舒适，必要时在 `cameraRig.ts` 微调 `PORTRAIT_RIG` 与 CSS `clamp()` 数值。
- [ ] 微信内置浏览器与 iOS Safari 真机的安全区（刘海、底部 Home Bar）下 HUD/触控位置复测。
