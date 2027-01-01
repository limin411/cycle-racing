# Blender + Tripo 极高画质（Ultra HD）方案与 RustFS 分发规范

- **日期**：2027-01-01
- **序号**：`20270101-08`
- **类型**：`feat` / `decision` / `chore`
- **触发原因 / 关联提交**：用户提出为高性能机器通过 Blender + Tripo 提升场景与建模精细度，经三轮需求访谈确认全部关键决策（暂不改模型与业务代码，先固化方案与管线规范）。
- **涉及文件**：
  - 新增：`../specs/14-ultra-hd-blender-tripo-plan.md`
  - 修改：`../specs/README.md`、`./README.md`

## 一、变更背景

现有 `high` / `medium` / `low` 三档画质共用同一套 `.glb` 资产（约 `77 MB`，非色板贴图统一压至 `1024px`），高性能 PC 无法获得更精细的网格与高分贴图。经只读核查，`192.168.8.190` K3s 集群已运行 RustFS（`rustfs-0`，100 GiB Longhorn PVC，宿主机剩余 `428G`），适合承担独立高清包分发与源资产归档。

## 二、变更明细

| 编号 | 文档与章节 | 变更内容 |
| :--- | :--- | :--- |
| 1 | `14-ultra-hd-blender-tripo-plan.md` | 固化 11 项已确认决策、现状基线与约束、Tripo vs 纯 Blender 资产分工、极致发烧档预算（关键路面/地标 4K、单赛道 60~120 MB、面数约翻倍）、Tripo 网页版 + Blender 5.3 SOP、RustFS 桶/目录规划（`runtime/v1` + `sources/v1`）、服务端 `/assets-hd/*` 流式代理与 `sw.js` 排除策略、客户端 `ultra` 档回退设计，以及 `sunny_seaside` + `road_bike` 试点计划。 |
| 2 | `../specs/README.md` | 在方案文档目录中新增第 14 篇规范文档索引。 |
| 3 | `./README.md` | 在变更索引表追加 `20270101-08` 条目。 |

## 三、影响范围与兼容性

本轮仅新增规划文档与索引，**未改动**任何 `.blend`、`.glb`、源代码、`sw.js` 或 K3s/RustFS 在线配置。后续实施按“可选增强”落地，保持现有标准包与默认 `high` 档完全兼容。

## 四、待办 / 待确认项

- [ ] Phase U1：在 RustFS 创建私有桶 `cycle-racing-hd` 及最小权限凭据，落地 `--profile ultra` 校验、`build-assets-hd.mjs`、`sync-assets-hd.mjs`、服务端 `/assets-hd/*` 流式代理、`sw.js` 排除与客户端 `ultra` 档。
- [ ] Phase U2：以 `sunny_seaside` + `road_bike` 走通首批 Tripo + Blender 试点，并实测 4K 贴图浏览器显存占用（必要时评估接入 KTX2）、并发流式转发对 30Hz tick 的影响与 `high` vs `ultra` 画风一致性。
- [ ] Phase U3：按“通用道具头饰 → 其余赛道与车辆”逐步推广全量资产。
