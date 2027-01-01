# `v0.3` 内容大爆发：4 条新主题赛道、3 辆新车型、4 种新道具、4 款新头饰与 4 首原创 BGM

- **日期**：2027-01-01
- **序号**：`20270101-05`
- **类型**：`feat` / `test` / `chore`
- **触发原因 / 关联任务书**：[11-v0.3-implementation-plan.md](../specs/11-v0.3-implementation-plan.md)
- **核心新增资产（均经 Blender 5.3 生成、校验并 Meshopt/WebP 压缩导出，未覆盖 `manual_assets.json` 中任何现有资产）**：
  - 赛道（`2 → 6` 条正式赛道）：`forest_trail`（苍翠林道越野）、`snow_village`（雪山木屋小镇）、`desert_canyon`（赤岩峡谷环道）、`sky_park`（云端糖果乐园）
  - 车辆（`2 → 5` 辆正式车辆）：`bmx_trick`（街区特技 BMX）、`cruiser_fat`（厚胎海滩巡航车）、`aero_vintage`（复古竞速钢架车）
  - 道具模型（`3 → 5`）：`item_decoy_box`、`item_mud_slick`
  - 头饰（`4 → 8`）：`hat_frog`、`hat_beanie`、`hat_cowboy`、`hat_party`（含里程碑解锁规则与 `unlockAllCosmetics` 定义）
- **核心玩法与音画**：
  - 聚会道具池 `6 → 10`：`peloton_bell`（领骑风暴铃 + 头车预警）、`decoy_box`（山寨道具箱）、`triple_drink`（三连能量补给 `heldItemCharges=3`）、`mud_slick`（18 秒持续泥浆滩）
  - 新增 4 套天空/光照预设（`forest_morning`、`snow_dusk`、`desert_noon`、`sky_candy`）与对应飘叶/飘雪/沙尘/糖果星尘天气粒子
  - 新增 4 首 64 步原创程序化 Web Audio BGM 与 5 组新音效，三语言 `i18n`（EN / zh-CN / zh-TW）全量同步

## 验证状态

- `pnpm check` 全部通过：
  - `check:docs`：44 个 Markdown 文件，0 断链
  - `check:ui`：客户端零原生 `<select>`
  - `typecheck`：`shared` / `client` / `server` 均零错误
  - 单元测试共 **249 / 249** 通过（`shared` 87、`client` 78、`server` 84，含新增 `v03.test.ts` 覆盖 4 条新赛道/3 辆新车/4 款新头饰与 `triple_drink` 三连消耗、`decoy_box`、`mud_slick` 持续减速、`peloton_bell` 头车预警与护盾抵挡）
  - 生产构建 `pnpm build` 通过
- `ego-browser` 实机验收（`1280×720` 桌面 + `390×844` 窄屏）：
  - 大厅选项核验：6 条正式赛道、5 辆正式车型、8 款头饰（+ 无头饰）、0 原生 `<select>`
  - 视觉抽检：`forest_trail`、`snow_village`、`desert_canyon`、`sky_park` 4 套天空/光照预设与天气粒子正常，转台无穿模，`cruiser_fat` / `bmx_trick` / `aero_vintage` 与 `hat_frog` 渲染清晰
  - `sky_park` 实机竞速：`console.error: []`、`pageErrors: []`，窄屏 60 FPS / 462 DC、桌面软件渲染 31 FPS / 548 DC
- 遗留观察（不阻断 `v0.3`，留待后续打磨）：
  - `sky_park` 道具与气球可进一步合批降 DC（当前 ~462–548 DC）
  - PC 端窗口拉窄至 `390px` 时能量条右端与小地图轻微重叠；后续可在窄视口媒体查询下进一步收紧布局
  - `unlockAllCosmetics` 已在共享协议中定义，后续可按需接入房主配置开关与头饰解锁提示 UI
  - AI 起步集团偶发短暂模型重叠（沿自 `v0.1` 软碰撞）
