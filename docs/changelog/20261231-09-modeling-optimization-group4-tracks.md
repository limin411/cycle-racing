# 全面优化建模 G4：两条赛道重新设计 + 全量验证

- **日期**：2026-12-31
- **序号**：`20261231-09`
- **类型**：`feat` / `fix` / `decision` / `test` / `chore`
- **触发原因 / 关联提交**：本次提交（全面优化建模 G4，G1~G4 收口）；范围与预算见 `../specs/08-modeling-optimization.md`。
- **涉及文件**：
  - 修改：`blender/scripts/formal_tracks.py`、`blender/scripts/render_previews.py`、`blender/scripts/test_pipeline.py`
  - 修改：`packages/shared/src/track/spline.test.ts`、`packages/server/src/room/RoomManager.test.ts`
  - 重新生成：`blender/tracks/{sunny_seaside,neon_city}.blend`、`packages/client/public/assets/tracks/**`、`packages/shared/src/assets/tracks/*.meta.json`、`catalog.json`
  - 修改文档：`../specs/07-phase3-implementation-plan.md`、`../specs/08-modeling-optimization.md`、`../specs/README.md`

## 一、变更背景

访谈确认：赛道布局可重新设计（长度 950 ~ 1,050 m、难度大致不变、弯道与起伏更有趣），机关加到密集档（6 加速带 / 3 跳台 / 12 道具箱 / 3 侧风区），场景要丰满。Phase 3 初版赛道接近平坦椭圆、机关稀疏。

## 二、变更明细

| 编号 | 文档与章节 | 变更前 | 变更后 | 原因 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `08` §2 / §5 | G4 待开始 | G4 已完成：两条赛道各 1,000.0 m、机关密集档、35 个装饰实例、动效实例；全量验证结果 | 留痕 |
| 2 | `07` 顶部说明 | “本文其余数字为 Phase 3 初版实测值” | 追加“建模优化后的实测值见 `08` §5” | 避免两份实测数字混用 |
| 3 | `README` 路线图 | — | 新增“全面优化建模四组资产重做与装饰动效”完成项 | 路线图同步 |
| 4 | 管线测试 | — | 正式赛道检查改为密集机关、8 种装饰、动画元数据、静态 ≤ 70,000 面、装饰实例总面数 ≤ 45,000 | 锁定新规格 |

## 三、影响范围与兼容性

- 赛道 ID、显示名、天空预设不变；长度均为 1,000.0 m（500 采样点），路宽、坡度、最小弯道半径均满足校验器。
- 机关数量变化：道具箱 8 → 12、加速带 3 → 6、跳台 1 → 3、侧风区 1~2 → 3。`spline.test.ts` 与 `RoomManager.test.ts` 的期望值已同步；依赖“第一个加速带在 s≈150 m”的物理测试改用确定性的 `graybox_oval`。
- 海滨：岬角爬坡 + S 弯 + 礁石点连续弯 + 200 m 堤道桥拱；都市：8 字形立交（高架 12 m 跨低层 4 m），两侧辅路供汽车行驶。
- `render_previews.py` 修正远裁剪面（默认 100 m 会让赛道预览整幅空白）。
- 实测：手机端（中画质）两条赛道最大 108 Draw Call / 148,008 面（≤ 140 / ≤ 200,000）；PC 端（高画质）112 ~ 145 Draw Call / 179k ~ 215k 面；双端控制台错误 `[]`。

## 四、待办 / 待确认项

- [ ] 人工试玩确认新赛道手感（弯道/跳台/侧风区难度、机关密度）。
- [ ] 海滨静态场景仅用 23k / 70k 面预算，可再丰富；泻湖浅水轮廓略有棱角（纯外观）。
- [ ] 真机多端联调与美术人工验收仍待人工进行。
