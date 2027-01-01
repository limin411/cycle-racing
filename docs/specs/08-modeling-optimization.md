# 08 — 全面优化建模任务书

> 目标：把全部程序化低模资产从"方块占位"升级为"圆润、有细节、动作自然"的正式低模，并在新的面数/性能预算内完成。沿用 [05-implementation-plan.md](./05-implementation-plan.md) 的协作规范：每组资产先出预览图给人工确认，确认后本地 `git commit`，**严禁 `git push`**；`dist/`、`build/` 不提交；文档变更同步 `changelog/`。

---

## 1. 已确认的决策（访谈结论）

| 决策项 | 结论 |
| :--- | :--- |
| 方向 | 在不超性能上限的前提下把模型做**更精细、更好看**（不是减面） |
| 范围 | **全部模型**：车辆+骑手、道具+头饰、路边装饰、两条赛道场景 |
| 验收方式 | 原定每组先给人工看预览图；**用户后续指示：不再逐组确认，全部做完后统一通知**（各组预览图仍保留在 `build/previews/`） |
| 造型/配色 | 可重新设计；保持低模风格与"白天海滨 / 夜晚霓虹"两个主题 |
| 面数上限（均衡档） | 车+骑手 `10,000`、道具 `1,500`、头饰 `1,200`、装饰 `3,000`、单条赛道静态 `70,000` |
| 手机端底线 | 每帧绘制 `≤ 140` 次、三角面 `≤ 200,000`（PC 端不设红线，保持高画质） |
| 赛道布局 | 允许重新设计；长度与难度保持约 `950 ~ 1,050 m`，弯道与起伏更有趣 |
| 机关密度（密集档） | 每条赛道 6 条加速带、3 个跳台、12 个道具箱、3 段侧风区 |
| 新增装饰 | 海滨：帆船、礁石、救生塔、云朵；霓虹：汽车、行人、公交站、广告塔；会动的做简单循环动作 |
| 骑手动作 | 模型与 6 套动作一起优化 |
| 提交节奏 | 每组本地提交一次，不推送 |

## 2. 分组与验收

| 组 | 范围 | 验收要点 | 状态 |
| :--- | :--- | :--- | :--- |
| **G1 车辆+骑手** | `road_bike`、`mountain_bike`（车架/轮组/传动/车把/坐垫 + 骑手身体/头盔/服装 + 6 套动作） | 管线测试：壳体全部闭合且朝外、关节混合蒙皮、脚在踏板上（≤ 7 cm）、手在车把上（≤ 6 cm）、首尾帧闭合、面数 4,000~10,000；真实浏览器验证曲柄与脚同步；预览图人工确认 | **已完成**（`aa0ff26`） |
| **G2 道具+头饰** | `item_box`、`item_banana`、`item_cone`、`hat_crown`、`hat_cap`、`hat_helmet`、`hat_bunny` | 同上通用检查 + 原点/贴地/面数上下限；头饰与新头盔顶部贴合 | **已完成**（见 §5） |
| **G3 路边装饰** | 现有 6 种装饰重做 + 新增 8 种（帆船、礁石、救生塔、云朵、汽车、行人、公交站、广告塔） | 面数上下限、实例化、动效（循环动作）接入；预览图 | **已完成**（见 §5） |
| **G4 两条赛道** | `sunny_seaside`、`neon_city` 重新设计布局、机关密集、场景丰满 | 赛道校验器、机关数量、长度 950~1,050 m、手机端实测 ≤ 140 DC / ≤ 200k 面；预览图 + 试玩确认 | **已完成**（见 §5；手感试玩待人工） |

## 3. 通用建模工具与测试

- `blender/scripts/lowpoly.py`：共享顶点几何工具（圆管/放样/回转体/椭球/环/盒），闭合壳体且法线朝外，50° 锐边角平滑着色，支持逐环骨骼权重。
- `blender/scripts/formal_vehicle.py`：参数化车辆布局、骑手网格、IK 姿态求解器与 6 套动作。
- `blender/scripts/inspect_vehicle.py`：从 `.blend` 的几何与求值后的动画反推质量报告（壳体朝向、蒙皮、脚/手对位、首尾闭合）。
- `blender/scripts/render_previews.py`：EEVEE 预览渲染（多视角 + 指定动作帧，曲柄按客户端同一约定旋转）。
- `blender/scripts/formal_props.py`：道具/装饰的保存与材质辅助（`save_prop_geo` 按部件保存，支持独立枢轴与发光面板）。
- `blender/scripts/formal_items.py` / `formal_decor.py`：道具+头饰 / 14 种路边装饰的参数化生成器。
- `blender/scripts/inspect_prop.py`：道具壳体闭合/朝向与面数报告。
- `packages/client/src/engine/decorAnimation.ts`：装饰实例动效纯函数（`bob` 轻晃 / `drift` 飘移 / `drive` 沿赛道行驶 / `wave` 挥手）。
- `blender/scripts/test_pipeline.py`：资产管线测试（最终 270 项检查，含道具/装饰质量门槛与装饰实例总面数门槛）。

## 4. 回归命令

```bash
pnpm typecheck && pnpm test && pnpm build
pnpm assets:generate-formal && pnpm assets:build --force
python3 blender/scripts/test_pipeline.py
PORT=3123 pnpm start   # 浏览器验收；验收后停止服务并确认 3123 端口无监听
```

## 5. 实施结果

### G2 道具 + 头饰

| 资产 | 面数 | 尺寸（米） | 说明 |
| :--- | ---: | :--- | :--- |
| `item_box` | 1,412 | 0.68 × 0.68 × 0.77 | 礼物盒 + 丝带蝴蝶结 + 问号徽章；原点几何中心（`center`） |
| `item_banana` | 716 | 0.95 × 0.89 × 0.23 | 四瓣香蕉皮，果柄与果蒂；底部贴地 |
| `item_cone` | 420 | 0.43 × 0.43 × 0.70 | 圆锥 + 两道白色反光带 + 方形底座 |
| `hat_crown` | 400 | 0.30 × 0.28 × 0.27 | 五角尖冠 + 宝石 + 珍珠 |
| `hat_cap` | 402 | 0.31 × 0.45 × 0.19 | 鸭舌帽（帽檐朝 `-Y`） |
| `hat_helmet` | 368 | 0.29 × 0.50 × 0.17 | 气动头盔外壳 + 通风槽 + 尾灯 |
| `hat_bunny` | 432 | 0.32 × 0.29 × 0.37 | 兔耳发箍 |

- 头饰安装点 `Mount_Hat` 从"头盔顶点上方 12 mm"下调为"顶点下方 50 mm"：头饰以底边为 `Z = 0`，下移后帽檐/冠圈正好箍在头盔上，不再悬空（`build/previews/group2-hatfit.png` 四款头饰 × 三视角）。
- 头饰网格原点保持在头盔轴线上（世界包围盒仍居中以满足校验器），客户端挂载时保留节点平移。

### G3 路边装饰（14 种）

| 资产 | 面数 | 资产 | 面数 |
| :--- | ---: | :--- | ---: |
| `tree_palm` | 1,136 | `rock` | 456 |
| `tree_pine` | 700 | `lifeguard_tower` | 788 |
| `lamp_post` | 520 | `cloud` | 690（原点几何中心） |
| `beach_umbrella` | 544 | `car` | 1,074（车头朝 `-Y`） |
| `spectator_stand` | 1,044 | `pedestrian` | 946（身体 790 + 独立枢轴手臂 `Arm` 156） |
| `neon_sign` | 516（发光面板） | `bus_stop` | 512 |
| `sailboat` | 622 | `billboard` | 660（发光面板） |

- 动效：赛道元数据 `instances[*].anim` 携带 `kind/speed/phase/amp/offset/dir`，客户端 `decorAnimation.ts` 逐帧计算——帆船 `bob`、云朵 `drift`、汽车 `drive`（沿中心线 + 横向偏移行驶，逆行时车头调转）、行人 `wave`（手臂绕肩部枢轴摆动）；11 项单元测试覆盖。
- 管线测试新增门槛：单条赛道的装饰实例总面数 `≤ 45,000`（保证手机端 8 辆车 + 赛道 + 装饰 `≤ 200,000` 面）。
- 预览：`build/previews/group3-decor-a.png`、`group3-decor-b.png`。

### G4 两条赛道

| | `sunny_seaside` 阳光海滨环道 | `neon_city` 霓虹都市立交 |
| :--- | :--- | :--- |
| 长度 | 1,000.0 m（500 采样点） | 1,000.0 m（500 采样点） |
| 路宽 | 11.25 ~ 12.76 m | 10.56 ~ 12.10 m |
| 最大坡度 | 0.0605 | 0.0380 |
| 最小弯道半径（要求） | 16.2 m（10.98） | 26.6 m（9.95） |
| 静态三角面 | 22,772 | 41,766 |
| 机关 | 1 起终点、5 检查点、6 加速带、3 跳台、12 道具箱、3 侧风区 | 同左 |
| 装饰实例 | 35 个（棕榈 8、遮阳伞 5、路灯 6、救生塔 2、礁石 4、帆船 4、看台 3、云朵 3） | 35 个（路灯 8、霓虹灯牌 5、汽车 5、行人 5、看台 3、松树 4、广告塔 3、公交站 2） |
| 动效实例 | 帆船 `bob`、云朵 `drift` | 汽车 `drive`（3 顺行 12 m/s、2 逆行 9.5 m/s，横向偏移约 ±10.4 ~ 10.9 m）、行人 `wave` |

- 布局：海滨为岬角爬坡（最高 13 m）+ S 弯 + 礁石点连续弯 + 200 m 堤道桥拱，另有灯塔小岛、栈桥亭、两排沙滩小屋、彩旗、风向袋、浮标；都市为 **8 字形立交**（高架 12 m 跨越低层 4 m，净空 8 m），两侧设辅路供汽车行驶，配 24 栋亮窗塔楼、发光街道网格与天际线。
- 路面：虚线中线、弯道红白路缘、栈道式路肩；都市为发光边线、带灯护栏、桥面底板与桥墩、检查点龙门与光环。
- 机关间距：起跑后 40 m 内无机关，机关之间最小间隔 17.9 m（海滨）/ 21.4 m（都市）。
- 预览：`build/previews/g4/{sunny_seaside,neon_city}_{top,high34}.png`。

### 全量验证（全部四组完成后）

- `pnpm typecheck`：通过；`pnpm test`：**194 通过**（shared 77 / server 71 / client 46），失败 0；`pnpm build`：通过。
- `python3 blender/scripts/test_pipeline.py`：**270 项检查全部通过**。
- 真实浏览器（8 车手 6 AI，`aiDifficulty=hard`）：

| 场景 | 画质 | Draw Call | 三角面 | 控制台错误 |
| :--- | :--- | ---: | ---: | :--- |
| 阳光海滨（PC `1280×720`） | 高 | 112 | 179,182 | `[]` |
| 霓虹都市（PC `1280×720`） | 高 | 142 ~ 145 | 214,586 | `[]` |
| 阳光海滨（手机 `844×390`） | 中 | 最大 103 | 最大 129,688 | `[]` |
| 霓虹都市（手机 `844×390`） | 中 | 最大 108 | 最大 148,008 | `[]` |

  手机端两条赛道均满足 `≤ 140` Draw Call、`≤ 200,000` 面；每条赛道 12 个道具箱；帆船/云朵/汽车/行人动效在浏览器内实测随时间变化；四款头饰贴合头盔。
- 截图：`build/e2e/modeling-*.png`；验收后已停止服务并确认 `3123` 端口释放。

### 已知遗留

- 海滨静态场景只用了 23k / 70k 的面数预算，沙地 apron 较均匀；泻湖浅水轮廓在俯视图略有棱角（纯外观）。
- PC 端 8 人局约 112 ~ 145 Draw Call（桌面不设红线）。
- 真机多端联调、手感试玩与美术人工验收仍待人工进行。

---

## 6. 2027-01-01 视觉整体升级（方案 A · 精致卡通低模）

> 用户反馈“整体画面质感还是太差，很简陋”，经两轮访谈确定：先看 3 张同赛道同机位 Blender 风格对比图（精致低模 / 半写实 PBR / 高饱和街机卡通）再定方向；最终选定 **A · 精致卡通低模**，并确定全场景（3D + 界面）一次性重做、手工 Blender 文件作为正式源文件且保留自动导出/检查并放宽规则、手机预算放宽到约 200 Draw Call / 30 万三角面且默认中档即开全套新效果。

### 6.1 视觉方向与对比图

- 对比图（同一 `sunny_seaside` 起点直道、同一机位、现用资产）：`build/previews/style-compare/` 下 `A-refined-lowpoly.png`（选定）、`B-semi-realistic-pbr.png`、`C-arcade-toon.png`、`00-style-options-sheet.png`。
- 选定风格 A 的核心手段：不改变现有低模几何气质，以**材质差异 + 程序化细节 + 暖阳/冷补光 + 层次天空 + 环境反射 + 软阴影 + 界面质感统一**提升完成度，避免写实贴图与低模几何不搭以及手机贴图/包体压力。

### 6.2 3D 渲染与材质升级

| 层 | 实现 | 关键文件 |
| :--- | :--- | :--- |
| 色板 PBR 元数据 | 按 `generate_palette.py` 4×16 色块表维护每色粗糙度/金属度/发光/细节类型；运行时生成 16×16 RGBA `DataTexture`（R=发光/2、G=粗糙度、B=金属度、A=细节类型/10）并映射到 `MAT_Palette` 的 `roughnessMap`/`metalnessMap`；不新增 glb 贴图、不拆分网格 | `packages/client/src/engine/palettePbr.ts`、`palettePbr.test.ts` |
| 程序化细节着色器 | `onBeforeCompile` 注入世界坐标噪声/波纹（兼容 track 合并后局部缩放与 InstancedMesh）：沥青颗粒、沙地波纹、草地斑块、木纹、动态水面涟漪、屋瓦、拉丝金属、橡胶颗粒、泡沫；注入按色块发光（霓虹/加速带/水面微光）；`setPaletteTime` 驱动水波动画；Low 档关闭细节噪声 | `packages/client/src/engine/paletteMaterial.ts`、`AssetManager.ts` |
| 天空与氛围 | 四段渐变天空（顶/中/地平/底）+ 太阳/城市辉光 + 霓虹夜星点；`sunny_day` 暖阳主光 `3.3` + 冷补光 `0.28` + 半球光 `0.44` + 轻度雾；`neon_night` 冷紫主光 + 品红补光 + 深靛天空；天空/灯光/曝光/雾全部由 `skyPresets.ts` 配置驱动 | `skyPresets.ts`（+ 测试）、`TrackScene.ts` |
| 环境反射与色调映射 | Three.js `NeutralToneMapping`（Khronos PBR Neutral）保留色相；由天空渐变烘焙 `PMREM` 环境贴图（`scene.environment` + `environmentIntensity`），供金属车圈、水面、玻璃反射；`PCFSoftShadowMap` | `TrackScene.ts` |
| 阴影分级 | 手机默认 Medium 与 PC High 均开启实时方向光软阴影（随聚焦车手移动）：Medium 1024²、High 2048²；Low 仅保留车底假阴影；中/高档载具、头饰、装饰实例投影；`normalBias 0.05` 修复路缘阴影噪点 | `TrackScene.ts`、`VehicleView.ts` |
| 动态分辨率 | 手机自动进入 Medium；每 2s 读取平滑 FPS：`<42` 像素比降 0.15、`>54` 升 0.08、死区 42~54 保持不变，钳制 `[0.8, cap]`（手机 cap 1.5），降分辨率但不降材质/阴影档位 | `adaptiveQuality.ts`、`adaptiveQuality.test.ts`、`TrackScene.ts` |
| 车架与骑行服材质拆分 | 在 Blender 中给 `road_bike.blend` / `mountain_bike.blend` 的 `Rider_Mesh` 增加 `MAT_TeamFabric`（粗糙 0.62、无清漆），车架 `MAT_TeamColor` 改为清漆漆面（粗糙 0.24、金属 0.12、Coat 0.55，导出 `KHR_materials_clearcoat`）；运行时按角色克隆队服颜色 | `blender/vehicles/*.blend`、`AssetManager.cloneTeamMaterial(color, role)`、`VehicleView.ts` |
| 相机取景 | 横屏/PC 追击相机拉近（FOV 58°、后 4.8m、高 2.0m、前视 4.0m），竖屏同步收紧（FOV 78°、后 7.2m、高 2.55m、前视 5.0m），让车手与材质细节更突出 | `cameraRig.ts`、`cameraRig.test.ts` |
| 手工资产流程 | 新增 `blender/manual_assets.json` 登记 25 个正式 `.blend`；`create_formal_assets.py` 默认跳过已存在登记文件（仅 `--force` 覆盖）；`pnpm assets:build` 仍自动导出、Meshopt 压缩、校验并同步 catalog；`test_pipeline.py` 新增登记表/跳过行为与 `Rider_Mesh` 材质槽检查 | `blender/manual_assets.json`、`create_formal_assets.py`、`test_pipeline.py` |

### 6.3 界面（大厅 / HUD / 结算）统一升级

- 仅追加视觉层（不改布局断点）：玻璃卡片改为径向高光 + 深蓝渐变 + 内描边；主按钮渐变与内高光增强；品牌徽标/标题、彩条、二维码卡片、玩家卡片、准备/开始按钮升级；HUD 胶囊/氮气条/小地图/设置按钮/触控按键增加玻璃层次与高光；结算卡片/排名行/设置抽屉/浮层提示统一色系。
- 文件：`packages/client/src/styles/main.css`。

### 6.4 全量验证（2027-01-01）

- `pnpm typecheck`：通过；`pnpm test`：**212 通过**（shared 77 / client 64 / server 71），失败 0；`pnpm build`：通过。
- `python3 blender/scripts/test_pipeline.py`：**276 项检查全部通过**。
- `pnpm assets:build`：2 辆车重新导出（primitive 9，含 `MAT_TeamFabric` 与 clearcoat）、其余 25 项因未改动跳过；catalog 同步通过。
- 真实浏览器（ego-browser + CDP）：

| 场景 | 画质 | Draw Call | 三角面 | 控制台错误 | 截图 |
| :--- | :--- | ---: | ---: | :--- | :--- |
| 阳光海滨 · PC `1280×720` | 高 | 182 | 233,480 | `[]` | `build/e2e/final4-styleA-pc-sunny-early.png` / `-mid.png` |
| 霓虹都市 · 手机竖屏 `440×956` | 中（默认） | 110 | 158,524 | `[]` | `build/e2e/final6-styleA-mobile-portrait-neon.png` |
| 加入 / 大厅 · 手机竖屏 `440×956` | — | — | — | `[]` | `build/e2e/final-styleA-mobile-join.png` / `final-styleA-mobile-lobby-sunny.png` |
| 加入 / 大厅 · PC `1280×720` | — | — | — | `[]` | `build/e2e/styleA2-join-pc.png` / `styleA2-lobby-pc.png` |

- 手机竖屏 HUD 重叠检查：`boostMinimap=false`、`steerBrake=false`、`itemBoost=false`；画布 `660×1434`（DPR 1.5 上限）；实际中档 FPS ~46（无头 Chromium 软件渲染，仅作相对参考）。
- 验收后已关闭浏览器任务空间并停止服务，`3123` 端口释放。

### 6.5 2027-01-01 审核修复与剩余物理真机项

- [x] 浏览器仿真审核与缺陷修复：修复手机端自适应分辨率未生效（`renderFrame(dt, true)`）、首 3 秒自动降档永久写 `localStorage`、赛道标线量化 Z-Fighting、海滨栈桥亭/小屋屋顶、Three.js 0.188 阴影警告、iOS 音频 `interrupted` 恢复、多视口 HUD/微信横幅/设置层级与海面波纹/霓虹路面高光（详见 `../changelog/20270101-02-audit-and-real-device-review.md`）。
- [ ] 物理真机复测手机中档帧率、发热与程序化细节在移动端 GPU 的耗时（桌面仿真无法测出真实手机 GPU 功耗与发热；必要时调 `adaptiveQuality.ts` 阈值或 `skyPresets.ts` 强度）。
- [ ] 主观审美终审（若有个人偏好可继续微调 `.blend` 后用 `pnpm assets:build` 导出）。
