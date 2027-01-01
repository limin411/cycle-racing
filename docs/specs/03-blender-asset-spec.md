# 03 — Blender 建模、绑定、材质与场景资产规范

> **目标**：让每一次在 Blender 中创建的自行车、骑手、赛道与聚会道具，都能以**零手动修图、零代码硬编码**的方式无缝导入 Three.js，同时满足**手机浏览器 60 FPS** 性能预算。

---

## 1. 全局工程铁律（所有 `.blend` 文件通用）

| 规范项 | 强制标准 | 原因说明 |
| :--- | :--- | :--- |
| **Blender 版本** | **Blender 5.3（兼容 5.1+ 官方 Blender Lab MCP 扩展）** | 统一 glTF 2.0 导出器行为、Geometry Nodes 兼容性以及 MCP 实时交互能力。 |
| **单位制** | Metric（公制），`Unit Scale = 1.0`，**1 Blender 单位 = 1 米** | 保证车轮半径、路宽、坡度与物理速度完全 1:1 对应。 |
| **正面朝向（极重要！）** | 所有可移动物体（车、骑手、道具）正面统一朝向 **`-Y`**（按小键盘 `1` 正视图看到车头正脸） | Blender 默认开启 `+Y Up` 导出 glTF 时，`-Y` 自动映射为 Three.js 的 **`+Z`（正前方）**，与 `Object3D.lookAt()` 天然对齐，绝不反着跑！ |
| **地面高度** | 车辆/道具底部轮胎或底面紧贴 **`Z = 0`** 平面 | 确保放置在赛道表面时不浮空、不陷地。 |
| **Apply Transforms** | 导出前所有 Mesh 的旋转须为 `(0,0,0)`、缩放须为 `(1,1,1)`（`Ctrl+A → Rotation & Scale`） | 防止导出到 Three.js 后法线反转、骨骼动画畸变或子物体偏移。 |
| **面朝向与非流形** | 统一外法线（`Shift+N`），开启 Viewport `Face Orientation` 检查无红面；关闭双面渲染（除树叶/旗帜外） | 移动端开启背面剔除节省一半片元着色开销。 |
| **命名字符集** | 仅限英文、数字与下划线（`a-zA-Z0-9_`），禁止中文与空格 | 避免脚本解析、URL 编码与 Three.js `getObjectByName()` 异常。 |

---

## 2. 美术风格与材质色板规范（提效 + 省显存）

采用 **明快 Low-Poly 风格化（Flat Shading 或加权法线 + 无缝卡通色块）**：

> **正式资产着色约定（2026-12-31 建模优化）**：正式车辆/骑手/道具/头饰/装饰使用**共享顶点 + 50° 锐边角的平滑着色**（圆管、轮胎、肢体、头盔圆润，盒体与建筑保持棱角），由 `blender/scripts/lowpoly.py` 的 `Geo.to_object()` 统一处理；灰盒资产仍可用逐面顶点的 Flat Shading。

### 2.1 共享色板工作流（Color Palette Atlas）
- 全项目共用一张 `blender/palettes/palette_main.png`（`256×256` 网格色块图，按 **`16×16` 网格划分，每色块 `16×16 px`**，包含车架漆面、皮肤、金属、草地、柏油、木头、霓虹色等）。
- 建模时将同色面片 UV 缩小成一个点移到对应色块的**中心位置**即可——**无需复杂 UV 展开，无需烘焙法线贴图，整个场景只需极少材质槽！**
- **防串色约束**：Blender 贴图采样插值设为 `Closest`（Three.js 运行时对应 `THREE.NearestFilter` 且关闭 `generateMipmaps`）；构建管线对 `palette_main.png` 豁免有损 WebP 转换，始终保留**无损 PNG**（约 2~4 KB），防止 WebP 4:2:0 色度抽样造成相邻色块串色。
- 材质节点只使用标准 **Principled BSDF**：
  - 仅接 `Base Color`、`Roughness`、`Metallic`、`Emission`（霓虹/加速带用）。
  - **禁止**使用 Blender 专属程序化纹理节点（Noise/Musgrave/ColorRamp）直接导出（glTF 不支持，必须提前烘焙或改用色板）。

> **2027-01-01 精致低模视觉升级（方案 A）**：`.glb` 仍只内嵌 `palette_main.png`，不新增贴图也不拆分网格。客户端 `palettePbr.ts` 按色板单元格维护粗糙度/金属度/发光/细节类型元数据，`paletteMaterial.ts` 在运行时生成 16×16 ORM DataTexture 并注入世界坐标程序化细节（沥青颗粒、沙地波纹、草地斑块、木纹、动态水面涟漪、屋瓦、拉丝金属、橡胶颗粒、泡沫），同时保留 Three.js 标准 PBR 光照/阴影/环境反射。
>
> **手工维护正式源文件**：正式 `.blend` 登记在 `blender/manual_assets.json`；`create_formal_assets.py` 默认跳过已存在的登记条目（仅 `--force` 用程序化生成器覆盖）。手工改完仍由 `pnpm assets:build` 自动导出、Meshopt 压缩、校验与同步 catalog。

### 2.2 保留特殊材质名（Three.js 运行时动态替换）
以下材质名由 Three.js 识别并在运行时动态改色/做动画，命名必须精确匹配：

| 材质名称 | 用途 | Three.js 运行时行为 |
| :--- | :--- | :--- |
| `MAT_Palette` | 通用静态色板材质（接 `palette_main.png`） | 运行时统一替换为全局唯一 `MAT_Palette` 单例（`NearestFilter`、禁 mipmap）；额外挂接按色板单元格生成的 ORM 数据贴图与程序化细节着色器 |
| `MAT_TeamColor` | 车架、前叉等**清漆漆面**（导出 `KHR_materials_clearcoat`） | 运行时按玩家在大厅选定的**队服颜色**动态克隆：车架保持清漆光泽（粗糙度 ~0.24），按角色只替换材质颜色 |
| `MAT_TeamFabric` | 骑手骑行服 / 头盔布面（`Rider_Mesh`，无清漆） | 运行时与车架分开按队服颜色克隆：粗糙度 ~0.62、无金属/清漆，避免整辆车的漆面/布料同质感 |
| `MAT_BoostPad` | 加速带表面（带箭头纹理 UV） | 运行时滚动 `map.offset.y` 实现流动发光箭头 |
| `MAT_Emissive_Trim` | 霓虹灯条/路边提示灯 | 保持自发光效果，PC/手机均可显眼引导弯道 |

---

## 3. 资产规范 A：自行车 + 骑手（`blender/vehicles/*.blend`）

### 3.1 尺寸与面数预算
- **总尺寸参考**：车长约 `1.75m ~ 1.85m`，车把宽 `0.55m`，连骑手总高约 `1.55m`（适度卡通比例，头盔略大 1.15× 让远景更有辨识度）。
- **三角面预算（含骑手）**：
  - **目标值**：`6,000 ~ 9,000 tris`
  - **硬上限（校验器阻断线）**：`10,000 tris`（校验器告警线 `9,000`）
  - **下限（管线测试）**：正式车辆不得低于 `4,000 tris`，防止细模回退成方块占位
- **贴图预算**：仅 1 张共享色板 `palette_main.png`（不额外带 2K/4K 独立贴图）。

### 3.2 必须遵守的层级结构与节点命名
Three.js 通过精确节点名称驱动车轮旋转、前叉转向、脚踏转动与头饰挂载：

```text
Bike_Root                       (Empty，原点在两轮触地投影中心 Z=0)
├── Frame_Body                  (Mesh，车架/坐垫/后叉/水壶架；使用 MAT_TeamColor + MAT_Palette)
├── Wheel_Rear                  (Mesh，后轮；原点必须在后轮轴心！)
├── Crankset                    (Mesh，牙盘+曲柄；原点必须在中轴轴心！)
├── Fork_Handlebar              (Empty 或 Mesh，前叉+车把；原点在头管转向轴心，保持未旋转 (0,0,0) 与缩放 (1,1,1)；Blender 中绕局部 Z 轴转向，导出 Three.js 后绕局部 Y 轴转向)
│   └── Wheel_Front             (Mesh，前轮，作为 Fork_Handlebar 子物体；原点在前轮轴心！)
├── Mount_FX_Boost              (Empty，车尾排气管/后轮后方，用于生成氮气冲刺粒子)
└── Rider_Armature              (Armature，骑手骨架，变形骨 ≤ 24 根，必须含 Head 骨骼)
    ├── Rider_Mesh              (Mesh，骑手模型，带 Armature 修改器；骑行服/头盔布面使用 MAT_TeamFabric，Pad 与皮肤等使用 MAT_Palette)
    └── Mount_Hat               (Empty，必须以 Bone Parent 绑定到 Head 骨骼，用于动态挂载派对头饰)
```

> **原点（Origin）、父级与旋转轴检查要点**：
> - `Wheel_Front` 与 `Wheel_Rear` 的 Origin 必须在各自的轮轴正中心，且轮胎最低点贴地 `Z = 0`，否则轮子转起来会偏心上下跳动！
> - `Wheel_Front` 必须是 `Fork_Handlebar` 的子物体，`Fork_Handlebar` 在导出到 Three.js（Y-Up）后绕局部 **`Y` 轴**转向（`rotation.y = -steer * maxForkAngle`）；前后轮绕局部 **`+X` 正向**向前滚动（`wheel.rotation.x += Δs / wheelRadius`）。
> - `Mount_Hat` **必须**以 Bone Parent 方式挂在 `Rider_Armature` 的 `Head` 骨骼下（不可挂在 `Bike_Root`），确保 `Pedal_Sprint` 站姿摇车、`Aero_Tuck` 俯身与 `Celebrate` 欢呼时头饰始终贴合头盔。
> - 导出脚本 `export_vehicle.py` 会自动根据 `Wheel_Rear` 的包围盒高度计算 `wheelRadius` 写入 manifest，无需手填。

### 3.3 骑手骨骼与 6 套标准动画（NLA Tracks）
- **骨骼精简**：**变形骨（`use_deform = True`）**控制在 **18 ~ 24 根**（骨盆、脊柱×2、`Head`、左右大/小臂、手、左右大/小腿、脚），避免手指和面部细骨（极大减轻手机端 Skinning GPU 负担）；制作阶段允许使用 IK/FK 控制骨，取消其 `Deform` 勾选即可，导出脚本会开启 `export_def_bones=True` 自动过滤。必须保留名为 **`Head`** 的变形骨供 `Mount_Hat` 绑定。
- **动画帧率**：统一 **30 FPS**。
- **踏板同步约定（正式资产）**：`Pedal_Sit` / `Pedal_Sprint` / `Aero_Tuck` 每套动作恰好对应曲柄旋转 **1 圈**（`crankAngle = 2π · clipTime / clipDuration`），脚掌始终落在踏板上；`Jump_Air` / `Hit_Spin` / `Celebrate` 曲柄停在固定中性角 **`π/2`**（左脚在前）。客户端按同一约定驱动 `Crankset.rotation.x`（纯函数见 `packages/client/src/engine/crankSync.ts`），切换姿态时踏板不会与脚脱开。
- **关节蒙皮（正式资产）**：骑手在膝、肘、腰、肩等关节处使用 2 根骨骼的混合权重（每顶点 ≤ 4 个影响），其余部位刚性绑定；管线测试会检查混合顶点数、脚与踏板、手与车把的对位误差以及首尾帧闭合。
- **管理方式**：每套动作制作完成后，在 Action Editor 点击 **Push Down** 压入 **NLA Track**，且 Track 与 Action 使用下表精确命名（脚本按 `NLA_TRACKS` 导出，避免导出杂乱草稿动作）：

| 动画名称 | 建议时长 | 是否循环 | 说明与触发时机 |
| :--- | :--- | :--- | :--- |
| `Pedal_Sit` | 30 帧（1.0s = 1 圈踏频） | 循环 | 标准坐姿踩踏；Three.js 按车速动态缩放 `timeScale` |
| `Pedal_Sprint` | 20 帧（0.67s） | 循环 | 站姿左右大幅摇车冲刺；氮气加速时平滑淡入（`crossFadeTo`） |
| `Aero_Tuck` | 15 帧（静态/微呼吸） | 循环 | 趴低身体贴近车把；下坡极速或吸尾流满速时触发 |
| `Jump_Air` | 24 帧 | 单次/保持 | 腾空抬前轮或单手举臂耍帅；经过跳台离地时触发 |
| `Hit_Spin` | 30 帧 | 单次 | 踩中香蕉皮/路障后惊慌失衡摆手动作（配合车身旋转） |
| `Celebrate` | 45 帧 | 循环 | 冲线或领奖台双手高举欢呼 |

> **踩踏联动小技巧**：做 `Pedal_Sit` 时让脚部在 0 帧与 30 帧完全重合，且一圈完整对应曲柄旋转 `360°`；这样 Three.js 用同一个相位角驱动 `Crankset` 与 `Pedal_Sit` 就绝不穿模。

---

## 4. 资产规范 B：赛道工程（`blender/tracks/<track_id>.blend`）

赛道文件必须按 **4 个顶级集合（Collection）** 严格组织，导出脚本会自动识别每个集合的职责：

```text
Scene Collection
├── TRACK_SPLINE          # 仅放 1 条闭合曲线：Track_Centerline
├── TRACK_VISUAL          # 静态场景几何体（导出为 track.glb）
├── TRACK_INSTANCES       # 重复装饰物的 Empty 锚点（导出到 JSON，Three.js 用 InstancedMesh 渲染）
└── TRACK_TRIGGERS        # 玩法机关的 Empty 锚点（起终点、加速带、跳台、道具箱、侧风区）
```

### 4.1 `TRACK_SPLINE`（赛道中心线核心）
- 集合内**有且仅有 1 个 Curve 对象**，命名为 `Track_Centerline`。
- 样条类型必须为 **`BEZIER` 或 `POLY`**，设为 **Cyclic（闭合曲线，`Alt+C` / Active Spline → Cyclic U）**，且**强制设置 `curve.twist_mode = 'Z_UP'`**（严禁使用 Blender 默认的 `MINIMUM`，防止闭合起伏赛道在首尾接缝处发生法向扭转！）。
- **曲线方向约定**：沿发车前进方向布点（若方向反了，编辑模式下全选执行 `Segments → Switch Direction`）。
- **自定义属性（Custom Properties）、路宽与路肩**：
  - `default_width`（Float，默认 `10.0`，单位米，推荐 `9.0 ~ 14.0m`）：柏油路面基准宽度，方便 8 人大集团超车与躲道具。若局部需要变宽或收窄（如终点大直道宽 14m、窄桥 7m），使用控制点 **Mean Radius**（`Alt+S`）作为倍率：`roadWidth = default_width × radius`。
  - `shoulder_width`（Float，默认 `2.5`，单位米）：单侧路肩/草地缓冲宽度；超出 `±roadWidth/2` 触发 Off-road 减速，物理硬墙边界在 `±(roadWidth/2 + shoulder_width)`。
  - 弯道外高内低倾斜（Banking）直接使用控制点的 **Tilt（倾斜，快捷键 `Ctrl+T`）**，导出脚本会按 `Z_UP` 标架与实测右手公式提取到路面法向 `up` 与右向量 `right`！
- **最小弯道曲率半径约束**：赛道任何弯道中心线曲率半径须满足 **`R >= max(roadWidth / 2) + shoulder_width + 2.0m`**（推荐 ≥ `12m`），防止弯道内侧路面与护栏网格自相交折叠。
- **推荐赛道尺度**：单圈长度 **`900m ~ 1,500m`**（按街机平均速度 `16~20 m/s` 计算，单圈 50~75 秒，2~3 圈刚好 2~3 分钟黄金派对时长）。

### 4.2 `TRACK_VISUAL`（静态渲染场景）
- 包含：柏油路面（推荐用 `Geometry Nodes` 或 `Array + Curve` 沿 `Track_Centerline` 生成，保证视觉路面与中心线 100% 严丝合缝！）、路肩、护栏、拱门、地形山体、水体、标志性地标建筑。
- **三角面硬上限**：单条赛道静态网格总计 **`≤ 70,000 tris`**（校验器告警线 `60,000`；移动端友好）。
- **防 Z-Fighting**：路面标线或路肩若叠加在路面之上，抬高 `0.02m` 以上，或直接切入路面网格共用顶点。
- **光照与天空盒**：不需要在 `.blend` 里放过多点光源（实时多光源会拖垮手机），Three.js 统一配置 1 盏主方向光 + 半球环境光 + 天空渐变 Shader；Blender 中只靠材质自发光表现灯光氛围。

### 4.3 `TRACK_INSTANCES`（批量装饰物实例锚点）
- 树木、路灯、观众席、遮阳伞、广告牌、气球等**重复超过 3 次的物体，严禁直接复制实体网格放在 `TRACK_VISUAL`！**
- 做法：在 `TRACK_INSTANCES` 中放置 **Empty（Plain Axes 或 Single Arrow）**，摆好位置、旋转和缩放（**严禁负缩放 `scale < 0`**，否则实例化网格法线翻转），并给每个 Empty 添加自定义属性：
  - `prop_id`（String）：对应 `blender/props/<prop_id>.blend` 导出的模型 ID，如 `tree_palm`、`lamp_post`、`spectator_stand`、`car`。
  - 可选的动效自定义属性（导出为 `track_meta.json` 中实例的 `anim` 字段，客户端按时间纯函数计算，无需状态）：
    - `anim_kind`：`bob`（上下轻晃 + 轻微横摇，帆船）、`drift`（水平飘移，云朵）、`drive`（沿中心线行驶，汽车）、`wave`（摆动 `Arm` 部件，行人）。
    - `anim_speed`：`bob`/`drift`/`wave` 为每秒周期数，`drive` 为米/秒；`anim_phase`：`bob`/`drift`/`wave` 为弧度初相，`drive` 为起始弧长（米）；`anim_amp`：`bob`/`drift` 为米，`wave` 为弧度；`anim_offset`：`drive` 的横向偏移 `d`（米）；`anim_dir`：`drive` 方向（`+1` 顺行、`-1` 逆行）。
- 进阶高效做法：可在 Blender 中用 Geometry Nodes 沿路边撒点预览（Instance on Points），导出前 `Make Instances Real` 转成空物体或由导出脚本直接读取指定点云网格顶点！

### 4.4 `TRACK_TRIGGERS`（赛道机关与玩法触发器）
在 `TRACK_TRIGGERS` 集合内放置 **Empty（Cube 显示类型最直观）**，导出脚本会自动将其世界坐标投影到最近的 `Track_Centerline` 点，计算出赛道逻辑坐标 `(s, d)` 写入 `track_meta.json`。

> **区域锚点基准**：所有带长度的区域触发器（`BOOST_PAD`、`JUMP_RAMP`、`CROSSWIND_ZONE`）均以 Empty 投影点 `s` 作为**几何中心**，判定区间为 `[s - length / 2, s + length / 2]`（跨起终点按 `totalLength` 取模）。

| `trigger_type` 值 | 必需自定义属性 | 作用说明 |
| :--- | :--- | :--- |
| `START_FINISH` | 无（有且仅有 1 个，决定了 `s = 0` 的起终点位置！） | 起跑线与终点拱门判定线，脚本会以它重新对齐整条曲线的 `s = 0` 起点。 |
| `CHECKPOINT` | `order` (Int: 1, 2, 3...) | 防切弯作弊检查点（建议每圈均匀放 4~6 个）。 |
| `BOOST_PAD` | `length` (Float, 默认 6.0), `width` (Float, 默认 2.5), `power` (Float, 默认 1.4) | 地面加速带，轧过触发短时提速与音效（同时渲染发光箭头贴片）。 |
| `JUMP_RAMP` | `length` (Float, 默认 5.0), `width` (Float, 默认 3.0), `height` (Float, 默认 1.0), `launch_vy` (Float, 默认 7.5) | 街机跳台；上坡段按 `height` 线性抬升逻辑路面防止穿模，驶离末端自动赋予垂直速度 `launch_vy` 腾空并可触发空中特技。 |
| `ITEM_BOX` | `group_id` (String, 可选) | 道具箱刷新点（通常横向并排摆 3~4 个形成一排补给带），吃掉后 4 秒原地重生。 |
| `CROSSWIND_ZONE` | `length` (Float), `force` (Float, 正右负左), `width` (Float, 可选，省略时覆盖整条路面与路肩宽度) | 固定环境侧风区（如海滨大桥段），增加赛段变化。 |

> **属性名映射规则**：导出脚本统一将 Blender 自定义属性 `snake_case` 转为 JSON `camelCase`（`launch_vy` → `launchVy`，`group_id` → `groupId`），并为每个 `ITEM_BOX` 自动生成唯一 `id`（如 `box_01`）。

---

## 5. 资产规范 C：道具、头饰与装饰组件（`blender/props/*.blend`）

| 类别 | 文件命名示例 | 面数上限 | 原点（Origin）规范 |
| :--- | :--- | :--- | :--- |
| **聚会道具模型** | `item_box.glb`, `item_banana.glb`, `item_cone.glb` | `≤ 1,500 tris` | 底部中心 `Z = 0`（`item_box` 例外，原点在几何正中心方便自转悬浮） |
| **派对头饰（大厅可选）** | `hat_crown.glb`, `hat_cap.glb`, `hat_helmet.glb`, `hat_bunny.glb` | `≤ 1,200 tris` | 佩戴点 `(0, 0, 0)` 位于头饰底边（`Z = 0`）、头盔轴线上，正面朝 `-Y`；`Mount_Hat` 位于头盔顶点下方 `0.05 m`，使底边箍在头盔上 |
| **赛道实例化装饰** | `tree_palm.glb`, `tree_pine.glb`, `lamp_post.glb`, `beach_umbrella.glb`, `spectator_stand.glb`, `neon_sign.glb`, `sailboat.glb`, `rock.glb`, `lifeguard_tower.glb`, `cloud.glb`, `car.glb`, `pedestrian.glb`, `bus_stop.glb`, `billboard.glb` | `≤ 3,000 tris` | 物体底部与地面接触中心 `Z = 0`（`cloud` 例外，原点在几何正中心）；`pedestrian` 由 `pedestrian`（身体）与 `Arm`（肩部枢轴的手臂）两个网格节点组成 |

> **道具/头饰/装饰生成口径（2026-12-31 建模优化）**：全部由 `blender/scripts/formal_items.py` / `formal_decor.py` 用 `lowpoly.Geo` 共享顶点工具生成（闭合壳体、法线朝外），管线测试要求面数落在 `300 ~ 上限`（头饰）/ `400 ~ 上限`（装饰）区间内，防止回退成方块占位。

---

## 6. 美术交接自检速查表（导前 30 秒看一遍）

- [ ] 车头/道具正面是否朝向 Blender **`-Y`**？
- [ ] 所有网格是否已执行 **`Ctrl+A → Rotation & Scale`**？
- [ ] 车轮与牙盘 Origin 是否精确落在各自轴心且轮胎贴地 `Z ≈ 0`？`Wheel_Front` 是否为 `Fork_Handlebar` 子物体且 `Fork_Handlebar` 未旋转/缩放？
- [ ] `Mount_Hat` 是否已 Bone Parent 到 `Rider_Armature` 的 `Head` 骨骼？变形骨是否 `≤ 24` 根？
- [ ] 骑手 6 套动画是否已 Push Down 到 NLA Track 且命名完全一致？
- [ ] 赛道曲线 `Track_Centerline` 是否为 `BEZIER`/`POLY`、`twist_mode = 'Z_UP'`、闭合且前进方向正确？最小弯道半径是否满足 `R >= max(roadWidth/2) + shoulder_width + 2.0m`？是否放了唯一一个 `START_FINISH`？
- [ ] 所有重复树木/路灯是否已放进 `TRACK_INSTANCES` 且无负缩放，而非直接塞满 `TRACK_VISUAL`？
