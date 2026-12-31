# Phase 3 程序化正式资产、双主题赛道与 AI 难度三档

- **日期**：2026-12-31
- **序号**：`20261231-05`
- **类型**：`feat` / `decision` / `chore` / `test`
- **触发原因 / 关联记录**：用户要求把后续可自动化完成的部分全部做完，直到只剩人工交接；经访谈确认：做到 Phase 3 可自动化初版（程序化正式低模车辆/骑手/道具/头饰 + 两条主题赛道），大厅加入简单/中等/困难 AI 难度，仅守住手机端 ≤90 Draw Call，本地按里程碑提交不推送，真机联调与美术人工验收留待人工。
- **涉及文件**：
  - 新增：`blender/scripts/create_formal_assets.py`、`blender/vehicles/{road_bike,mountain_bike}.blend`、`blender/tracks/{sunny_seaside,neon_city}.blend`、`blender/props/{hat_cap,hat_helmet,hat_bunny,tree_pine,beach_umbrella,spectator_stand,neon_sign}.blend`、`packages/client/src/engine/{skyPresets.ts,skyPresets.test.ts}`、`docs/tasks/activate/20261230-18-init/07-phase3-implementation-plan.md`
  - 修改：`blender/scripts/{create_graybox_samples.py,export_vehicle.py,export_track.py,generate_palette.py,test_pipeline.py}`、`scripts/build-assets.mjs`、`package.json`、`packages/shared/src/{protocol/messages.ts,track/spline.ts,assets/index.ts,assets/catalog.json,assets/tracks/*.meta.json}`、`packages/server/src/{ai/AiDriver.ts,room/RoomManager.ts}`、`packages/client/src/{main.ts,engine/TrackScene.ts,ui/AppUI.ts,net/NetClient.ts}`、测试文件与资产产物（`packages/client/public/assets/**`）
  - 修改文档：`../README.md`、`../02-technical-architecture.md`、`../06-phase2-implementation-plan.md`、`./README.md`

## 一、决策与规格变更

| 编号 | 决策 / 变更 | 原因与口径 |
| :--- | :--- | :--- |
| 1 | Phase 3 自动化边界：程序化正式低模初版接入游戏，真机多端联调与美术审美验收留给人工 | 访谈确认；可自动验证的面数/节点/动画/触发器/性能全部由脚本与测试锁定 |
| 2 | 正式车辆：`road_bike`（追风公路车）+ `mountain_bike`（山野山地车），共享骑手骨架与 6 套 NLA 动画 | 大厅“选择爱车”只展示两辆正式车；灰盒车 `graybox_road` 仅在 `catalog.json` 标记 `hidden: true` 留给自动测试；默认车辆 `road_bike` |
| 3 | 两条主题赛道：`sunny_seaside`（阳光海滨环道，975.2m，`sunny_day`）+ `neon_city`（霓虹都市立交，984.4m，`neon_night`） | 大厅只展示两条主题赛道；灰盒测试环道 `hiddenInLobby=true` 保留给自动测试；默认赛道 `sunny_seaside`；两条赛道均含 5 检查点、3 加速带、1 跳台、1/2 横风区、8 道具箱及实例化主题装饰 |
| 4 | 道具/头饰/装饰全部升级为正式低模，并新增 `hat_cap`/`hat_helmet`/`hat_bunny` 与 `tree_pine`/`beach_umbrella`/`spectator_stand`/`neon_sign` | 满足两条主题赛道氛围与头饰选择；全部通过 validator 面数/原点/节点检查；重复装饰走 `TRACK_INSTANCES` + `InstancedMesh` |
| 5 | 大厅加入 AI 难度三档：`aiDifficulty: 'easy' | 'medium' | 'hard'`，默认 `medium` | `RoomConfig` 与 C2S `room_config` 扩展（C2S 可选向后兼容，省略保留当前值）；`AiDriver` 三档 profile 在视野、避障/觅箱范围、弯道冲刺阈值、道具延迟、转向增益与简单档周期性松油门上有可测差异 |
| 6 | 只守住手机端 Draw Call ≤90、三角面 ≤120k；PC 保持高画质 | 访谈确认；不为了非硬指标削减桌面装饰/光效 |
| 7 | 每里程碑本地提交，严禁 `git push` | 沿用项目约定与访谈确认 |
| 8 | `pnpm assets:generate-graybox` 仅重建灰盒车/灰盒道（`--only base`），不再覆盖正式道具/头饰/装饰；正式资产统一由 `pnpm assets:generate-formal` 负责 | 避免手工重跑灰盒脚本回退正式资产；管线测试缺失文件恢复顺序为先 base 后 formal |

## 二、实现摘要

| 模块 | 变更 |
| :--- | :--- |
| 资产脚本 | 新增 `create_formal_assets.py`：参数化程序化生成 2 辆车/骑手（19 变形骨 + 6 动画）、13 个道具/头饰/装饰、2 条主题赛道（含路肩/沙滩/浅海/深海/灯塔/高架桥墩/地面霓虹网格/前景塔楼/远景天际线/霓虹门架/实例装饰）；`generate_palette.py` 追加 Row 3 共 16 个主题色格（总计 64 个命名色）；`export_vehicle.py` 输出 `hiddenInLobby`、`export_track.py` 输出 `hiddenInLobby`；`scripts/build-assets.mjs` 将隐藏标记写入 `catalog.json` |
| 共享协议/数据 | `AiDifficulty` 三档类型与常量/标签/校验；`RoomConfig.aiDifficulty`；`DEFAULT_TRACK_ID='sunny_seaside'`、`DEFAULT_VEHICLE_ID='road_bike'`；新增 `sunny_seaside`/`neon_city` 静态 meta 与 `TrackMeta.hiddenInLobby`、`VehicleCatalogEntry.hidden`/`TrackCatalogEntry.hidden`；`catalog.json` 更新为 3 车/3 道（灰盒隐藏）/3 道具/4 头饰/6 装饰 |
| 服务端 | `handleRoomConfig` 校验 `aiDifficulty`（缺省保留当前值）；AI 补位与断线托管使用房间难度；默认 AI 车辆改用 `road_bike`；新赛道/正式车辆加入测试覆盖 |
| 客户端 | 大厅新增 AI 难度下拉框、配置摘要与 `configKey`；车辆/赛道选项过滤 `hidden` 并优先默认项；`TrackScene` 新增 `resolveSkyPreset()` 昼夜天空/灯光/雾预设与 `skyPreset` 调试字段；默认预加载过滤隐藏资产 |
| 测试 | shared 77 / server 71 / client 28 共 **176 通过**；新增 AI 难度、正式资产目录/赛道元数据、天气预设测试；`blender/scripts/test_pipeline.py` 扩至 **150 项检查**（正式车/赛道/13 道具/隐藏标记/负例） |

## 三、验证结果

- `pnpm typecheck`：通过（shared / server / client）。
- `pnpm test`：**176 通过**（shared 77 / server 71 / client 28），失败 0。
- `pnpm build`：通过（client 打包体积约 1.13 MB，仅 Vite >500 kB 警告）。
- `pnpm assets:build --force`：19 个资产全部导出/压缩/同步成功；赛道静态合批后 `sunny_seaside` 3 primitive、`neon_city` 5 primitive（≤6），无外部 CDN 资源。
- `python3 blender/scripts/test_pipeline.py`：**150 项检查全部通过**（含 10 项负例）。
- 真实服务 E2E（PC `1280×720` High + 手机模拟 `844×390` Medium/iPhone UA；`build/e2e/report.json`）：
  - 大厅：赛道仅显示阳光海滨环道/霓虹都市立交，车辆仅显示追风公路车/山野山地车，头饰 4 款 + 无头饰，AI 难度三档默认中等；默认加载阳光海滨环道（`sunny_day`）。
  - 阳光海滨 1 圈（`easy` + `fillToRacers=8` + 2 真人）：8 车手（6 AI）、8 道具箱、7 公路车 + 1 山地车、8 个头饰挂载、主题装饰实例齐全；PC High DC 123（视角变化时约 123~151）/49,766 tris；手机 Medium DC **53** / 27,414 tris，触控按钮可见。
  - 结算：8 行（6 行 AI 徽章），手机结算 DC **87**；返回大厅后 AI 清空（2 真人）。
  - 霓虹都市 1 圈（`hard` + 2 真人）：8 车手（6 AI）、8 道具箱、7 公路车 + 1 山地车、8 个头饰挂载、霓虹灯牌/路灯/看台/松树实例组；`neon_night` 生效；PC High DC 178 / 61,954 tris；手机 Medium DC **78** / 37,430 tris，触控按钮可见。
  - 双端控制台/未捕获异常均为 `[]`；验收结束已停止服务并确认 `3123` 端口无监听进程。
  - 截图归档：`build/e2e/phase3-pc-{lobby-sunny,sunny-racing,sunny-results,neon-racing}.png`、`phase3-mobile-{sunny-racing,sunny-results,neon-racing}.png`（`build/` 不提交）。

## 四、待人工确认 / 后续交接项

- [ ] 真机多端联调（iOS Safari / Android Chrome / 多手机同局）与真实网络长局试玩。
- [ ] 三档 AI 强度、新赛道难度与道具密度的手感确认，必要时由人微调参数并同步文档 + changelog。
- [ ] 程序化正式低模初版的美术人工验收与局部打磨（比例、动画、灯光、装饰摆放）。
- [ ] 可选：PC 端当前 8 人局约 114~178 Draw Call（无桌面红线），如需压低需另做车辆/道具/静态装饰合批优化。
