# 全面优化建模 G1：车辆 + 骑手 + 6 套动作

- **日期**：2026-12-31
- **序号**：`20261231-06`
- **类型**：`feat` / `decision` / `test` / `chore`
- **触发原因 / 关联记录**：用户要求"全面优化建模"。经四轮访谈确认：方向为"更精细、更好看"、范围为全部模型、每组做完先给人工看预览图、造型配色可重做（保持低模风格与双主题）、面数上限取均衡档（车+骑手 10,000 / 道具 1,500 / 头饰 1,200 / 装饰 3,000 / 赛道静态 70,000）、手机端底线放宽为 140 Draw Call 与 20 万面、赛道布局可重新设计且机关加到密集档、可大量新增装饰（会动的做简单循环动作）、骑手动作一起优化、每组确认后本地提交不推送。详见 `../08-modeling-optimization.md`。
- **涉及文件**：
  - 新增：`blender/scripts/{lowpoly.py,formal_vehicle.py,inspect_vehicle.py,render_previews.py}`、`packages/client/src/engine/{crankSync.ts,crankSync.test.ts}`、`docs/tasks/activate/20261230-18-init/08-modeling-optimization.md`、`docs/tasks/activate/20261230-18-init/changelog/20261231-06-modeling-optimization-group1-vehicles.md`
  - 修改：`blender/scripts/{create_formal_assets.py,test_pipeline.py}`、`blender/scripts/common/validator.py`、`blender/vehicles/{road_bike,mountain_bike}.blend`、`packages/client/src/engine/VehicleView.ts`、`packages/client/public/assets/vehicles/{road_bike,mountain_bike}/*`、`packages/client/public/assets/catalog.json`、`packages/shared/src/assets/catalog.json`
  - 修改文档：`../02-technical-architecture.md`、`../03-blender-asset-spec.md`、`../07-phase3-implementation-plan.md`、`../README.md`、`./README.md`

## 一、决策与规格变更

| 编号 | 决策 / 变更 | 原因与口径 |
| :--- | :--- | :--- |
| 1 | 面数上限（均衡档）：车+骑手 `10,000`（告警 `9,000`）、道具 `1,500`、头饰 `1,200`、装饰 `3,000`、单条赛道静态 `70,000`（告警 `60,000`） | 访谈确认；正式车辆另设 `4,000` 下限，防止回退成方块占位 |
| 2 | 手机端性能底线放宽为每帧绘制 `≤ 140` 次、三角面 `≤ 200,000`；PC 不设红线 | 访谈确认；为更丰富的模型与装饰留出空间 |
| 3 | 正式资产着色改为**共享顶点 + 50° 锐边角平滑着色**（圆管/肢体/头盔圆润，盒体保持棱角） | 低模风格不变，但圆管与肢体不再呈现明显棱面 |
| 4 | 骑手改为放样身体 + **关节混合蒙皮**（膝/肘/腰/肩 2 骨骼混合，每顶点 ≤ 4 影响） | 动作更自然；管线测试锁定混合顶点数 ≥ 40 且无未绑定顶点 |
| 5 | 动作约定：`Pedal_Sit`/`Pedal_Sprint`/`Aero_Tuck` 每套恰好对应曲柄 1 圈；`Jump_Air`/`Hit_Spin`/`Celebrate` 曲柄停在中性角 `π/2`；六套动作首尾帧闭合 | 让脚始终落在踏板上；客户端按同一约定驱动 `Crankset` |
| 6 | 客户端新增 `crankSync.ts` 纯函数：曲柄角由踩踏动作时间推导、切换姿态时按当前曲柄角对齐动作相位、非踩踏动作把曲柄向前转到中性角 | 旧实现只在踩踏时累加角度且切换姿态时动作归零，脚与踏板会错位 |
| 7 | 传动系改到骑手右侧（`-X`），左侧为碟刹；车把/坐垫/水壶/后拨/飞轮/链条/辐条/气嘴等细节补齐 | 提升真实感与可辨识度 |
| 8 | 每组资产先出预览图人工确认，确认后本地提交，不推送 | 访谈确认 |

## 二、实现摘要

| 模块 | 变更 |
| :--- | :--- |
| 几何工具 | 新增 `lowpoly.py`：`Geo` 共享顶点构建器（`tube`/`surface`/`sweep_around`/`disc`/`ring`/`torus`/`ellipsoid`/`box`/`oriented_box`/`bar`/`polyline`），闭合壳体且法线朝外，逐环骨骼权重，50° 锐边角平滑着色；附带壳体朝向检查函数 |
| 车辆 | 新增 `formal_vehicle.py`：参数化公路车/山地车布局（轮径、轴距、五通、座管、头管、前叉、车把、握把、骑手髋部与前倾角），圆管车架、牙盘/曲柄/踏板/链条/后拨/飞轮、弯把与手变（公路）、避震前叉与宽把（山地）、带胎纹的山地胎、辐条/花鼓/碟片/气嘴；骑手为放样躯干、椭球头与头盔、四肢圆管、手套、骑行鞋、队服条纹/口袋/袖口/袜口 |
| 动作 | 姿态求解器（FK + 两段骨 IK）逐帧求解并写入四元数关键帧；脚踝目标由踏板位置与踩踏相位推出，手腕目标由握把位置推出；冲刺离座、俯身握下把、腾空单手举拳、被撞失衡、双手欢呼 |
| 质量检查 | 新增 `inspect_vehicle.py`（壳体朝向、蒙皮统计、脚/踏板与手/车把对位、首尾闭合）与 `render_previews.py`（EEVEE 预览）；`test_pipeline.py` 新增正式车辆质量测试段 |
| 客户端 | `VehicleView` 改用 `crankSync.ts`：曲柄角 = `2π · 动作时间 / 动作时长`，切换到踩踏动作时把动作时间对齐到当前曲柄角，非踩踏动作时曲柄以 12 rad/s 向前转到 `π/2` |
| 文档 | 新增 `08-modeling-optimization.md`；`03` 更新面数上限、着色约定、踏板同步与蒙皮约定；`02` 更新手机端预算；`07` 顶部加预算更新说明；`README` 目录新增 `08` |

## 三、验证结果

- `pnpm typecheck`：通过（shared / server / client）。
- `pnpm test`：**183 通过**（shared 77 / server 71 / client 35，新增 `crankSync` 7 项），失败 0。
- `pnpm build`：通过（仅 Vite >500 kB 警告）。
- `python3 blender/scripts/test_pipeline.py`：**190 项检查全部通过**（较上一版 +40：正式车辆质量段 40 项，负例"超预算头饰"随新上限调整）。
- 实测数据：`road_bike` 7,366 面 / 19 变形骨 / 高 1.65 m；`mountain_bike` 8,154 面 / 19 变形骨 / 高 1.66 m；脚与踏板最大偏差 0.055 m（阈值 0.07），手与车把最大偏差 0.022 m（阈值 0.06），首尾帧闭合误差 0。
- 真实浏览器（PC `1280×720` High + 手机模拟 `844×390` Medium，8 车手 6 AI，阳光海滨环道）：曲柄与脚相位误差约 0°（踩踏动作）；头饰贴合新头盔；双端控制台错误 `[]`；手机端竞速 87 Draw Call / 73,684 面（≤ 140 / ≤ 200,000）。验收后已停止服务并确认 `3123` 端口释放。
- 预览图：`build/previews/group1-*.png`（公路车/山地车三视角、踩踏四相位、冲刺、俯身、欢呼、腾空、被撞）与 `build/e2e/group1-*.png`（游戏内截图）；`build/` 不提交。

## 四、待人工确认 / 后续交接项

- [ ] **G1 预览图人工确认**（车辆比例、骑手造型、头盔、配色、六套动作姿态）；确认后本地提交，不推送。
- [ ] G2 道具+头饰、G3 路边装饰（含 8 种新增与动效）、G4 两条赛道（重新设计布局、机关密集、场景丰满）按同一节奏推进。
- [ ] G4 完成后需要人工试玩确认新赛道手感（长度 950~1,050 m、机关密集档）。
