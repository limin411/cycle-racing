# 全面优化建模 G3：路边装饰重做 + 8 种新增装饰与动效

- **日期**：2026-12-31
- **序号**：`20261231-08`
- **类型**：`feat` / `decision` / `test`
- **触发原因 / 关联提交**：`766034c`（全面优化建模 G3）；范围与预算见 `../specs/08-modeling-optimization.md`。
- **涉及文件**：
  - 修改：`blender/scripts/formal_decor.py`、`blender/scripts/export_prop.py`
  - 新增：`packages/client/src/engine/decorAnimation.ts`、`packages/client/src/engine/decorAnimation.test.ts`
  - 修改：`packages/client/src/engine/TrackScene.ts`
  - 重新生成：`blender/props/*.blend`（14 种装饰）、`packages/client/public/assets/props/*.glb`
  - 修改文档：`../specs/03-blender-asset-spec.md`、`../specs/04-blender-export-pipeline.md`、`../specs/08-modeling-optimization.md`

## 一、变更背景

赛道两侧的装饰决定主题观感。原有 6 种装饰是方块占位；访谈确认新增帆船、礁石、救生塔、云朵（海滨）与汽车、行人、公交站、广告塔（都市），会动的做简单循环动作。

## 二、变更明细

| 编号 | 文档与章节 | 变更前 | 变更后 | 原因 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `03` §5 装饰清单 | 4 种示例 | 14 种实际装饰；`cloud` 原点在几何正中心；`pedestrian` 由 `pedestrian` + `Arm`（肩部枢轴）两个网格节点组成 | 文档与实际资产对齐 |
| 2 | `03` §4.3 实例锚点 | 仅 `prop_id` | 新增可选动效属性 `anim_kind/speed/phase/amp/offset/dir`，导出为实例的 `anim` 字段 | 帆船轻晃、云朵飘移、汽车沿赛道行驶、行人挥手 |
| 3 | `04` §6 原点校验 | 仅 `item_box` 自动 `center` | `item_box` 与 `cloud` 自动 `center` | 云朵需要以中心为原点飘移 |
| 4 | `08` §5 | — | 新增 G3 实施结果（14 种装饰面数、动效口径、管线门槛） | 留痕 |

## 三、影响范围与兼容性

- `track_meta.json` 的 `instances[*]` 新增可选 `anim` 字段（向后兼容；旧赛道无该字段时按静态处理）。
- 客户端 `decorAnimation.ts` 为纯函数（时间 → 位姿），11 项单元测试；`TrackScene` 只对带动画的实例逐帧更新矩阵。
- 管线测试新增“单条赛道装饰实例总面数 ≤ 45,000”门槛，用来保证手机端 8 辆车 + 赛道 + 装饰不超过 200,000 面。
- 每种装饰面数控制在 456 ~ 1,136（管线允许 400 ~ 3,000）。

## 四、待办 / 待确认项

- [ ] 人工确认 14 种装饰造型（预览：`build/previews/group3-decor-a.png`、`group3-decor-b.png`）。
- [ ] 礁石顶部浅色面从背后看略显斑驳、路灯单臂导致灯杆偏离原点约 0.4 m（纯外观）。
