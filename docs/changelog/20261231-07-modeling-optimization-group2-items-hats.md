# 全面优化建模 G2：道具 + 头饰

- **日期**：2026-12-31
- **序号**：`20261231-07`
- **类型**：`feat` / `fix` / `decision`
- **触发原因 / 关联提交**：`b7237c0`（全面优化建模 G2）；范围与预算见 `../specs/08-modeling-optimization.md`。用户后续指示：不再逐组确认，全部做完后统一通知。
- **涉及文件**：
  - 修改：`blender/scripts/formal_items.py`、`blender/scripts/formal_props.py`、`blender/scripts/formal_vehicle.py`
  - 重新生成：`blender/props/{item_box,item_banana,item_cone,hat_crown,hat_cap,hat_helmet,hat_bunny}.blend`、`blender/vehicles/{road_bike,mountain_bike}.blend`、对应 `packages/client/public/assets/**`
  - 修改文档：`../specs/03-blender-asset-spec.md`、`../specs/04-blender-export-pipeline.md`、`../specs/08-modeling-optimization.md`

## 一、变更背景

G1 把车辆与骑手换成了共享顶点、圆润的正式低模，但道具与头饰仍是逐面顶点的方块占位，挂在新头盔上既不贴合也不好看。本组按同一工具链重做 3 个道具与 4 款头饰。

## 二、变更明细

| 编号 | 文档与章节 | 变更前 | 变更后 | 原因 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `03` §5 道具/头饰清单 | 示例含 `item_bottle`、`hat_duck`、`hat_viking`、`hat_propeller` | 实际资产 `item_box`、`item_banana`、`item_cone` 与 `hat_crown`、`hat_cap`、`hat_helmet`、`hat_bunny` | 文档与实际资产对齐 |
| 2 | `03` §5 头饰原点 | “与头盔顶部贴合的佩戴点” | 佩戴点位于头饰底边 `Z = 0`、头盔轴线上；`Mount_Hat` 位于头盔顶点下方 `0.05 m` | 头饰以底边为原点，下移安装点后底边才能箍在头盔上而不是悬空 |
| 3 | `04` §3.1 / §6 面数校验 | 车辆 `8,000`、赛道 `45,000`、`hat_* 400` / `item_* 500` / 装饰 `800` | 车辆 `10,000`、赛道 `70,000`、`hat_* 1,200` / `item_* 1,500` / 装饰 `3,000` | 与 `08` 的新预算一致 |
| 4 | `08` §5 | — | 新增 G2 实施结果（面数、尺寸、头饰安装点口径） | 留痕 |

## 三、影响范围与兼容性

- 资产 ID、显示名、导出路径与协议均不变；`item_box` 仍为几何中心原点，其余底部贴地。
- 头饰网格原点保持在头盔轴线上（世界包围盒仍居中以满足校验器），客户端挂载时保留节点平移；`Mount_Hat` 位置变化随车辆 `.blend` / `.glb` 一起更新。
- 修复 `formal_props.add_gable_roof` 缺少 `mathutils.Vector` 导入导致的 `NameError`。

## 四、待办 / 待确认项

- [ ] 人工在浏览器/Blender 中确认四款头饰的造型与贴合（预览：`build/previews/group2-*.png`）。
- [ ] `hat_helmet` 改为气动头盔外壳后比旧版更长更矮（0.50 × 0.29 × 0.17 m），如需更大可调 `formal_items.py`。
