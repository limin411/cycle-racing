# 04 — Blender 导出脚本规范与自动化资产管线

> **设计原则**：美术/建模阶段用 **一条命令** 完成「严格校验 → 导出 `.glb` 与元数据 `.json` → 几何与纹理压缩 → 同步到前后端目录」。任何命名错误、未应用缩放、面数超标在导出阶段直接报错拦截，不把坑留到 Three.js 联调时。

---

## 1. 端到端资产流水线总览

```text
Blender 源文件 (.blend)
   │
   │  Step 1: Blender 无头模式运行导出脚本 (支持命令行一键批处理)
   │  /Applications/Blender.app/Contents/MacOS/Blender -b <file.blend> --python blender/scripts/<script>.py -- <args>
   ▼
[Validator 校验器] ── 失败 ──► 打印带具体对象名的错误列表并退出 (Exit Code 1)
   │ 通过
   ▼
原始产出 (build/raw/)
   ├── vehicle.glb + vehicle_manifest.json    (或 prop.glb)
   └── track.glb   + track_meta.json
   │
   │  Step 2: Node 后处理脚本 (scripts/optimize-assets.mjs + gltf-transform)
   │  dedup -> prune -> meshopt 压缩 -> WebP 纹理压缩 -> 体积预算检查
   ▼
游戏运行目录（直接提交或构建打包）
   ├── packages/client/public/assets/vehicles/<id>/...   (.glb + manifest.json)
   ├── packages/client/public/assets/tracks/<id>/...     (.glb + meta.json)
   ├── packages/client/public/assets/props/<id>.glb
   └── packages/shared/src/assets/tracks/<id>.meta.json  (供 Node 服务端同步加载赛道数据)
```

---

## 2. 坐标系转换数学标准（脚本必严格遵循）

Blender 为 **右手 Z-Up**，glTF 2.0 / Three.js 为 **右手 Y-Up**。
Blender 官方 glTF 导出器开启 `export_yup=True` 时，本质是对场景施加绕 X 轴旋转 $-90^\circ$ 的正交变换 $C = R_x(-90^\circ)$。

所有导出到 JSON 中的位置、方向向量、旋转四元数与缩放，必须使用以下**完全一致的变换公式**，确保 JSON 里的样条线、道具点、实例点与 `.glb` 渲染网格像素级重合：

| 数据类型 | Blender（Z-Up） | Three.js / JSON（Y-Up） | 注意事项 |
| :--- | :--- | :--- | :--- |
| **3D 坐标 / 方向向量** | `(x, y, z)` | **`[x, z, -y]`** | 例如 Blender 前方 `(0, -1, 0)` → Three.js `[0, 0, 1]`（`+Z`） |
| **旋转四元数** | `q = (w, x, y, z)` | **`[q.x, q.z, -q.y, q.w]`** | **极易踩坑**：Blender 为 `(w,x,y,z)`，Three.js 为 `(x,y,z,w)`！ |
| **局部缩放** | `(sx, sy, sz)` | **`[sx, sz, sy]`** | 由 $C \cdot \text{diag}(s_x, s_y, s_z) \cdot C^{-1}$ 推导，仅交换 Y/Z |

Python 辅助函数标准实现（放于 `blender/scripts/common/coords.py`）：

```python
from mathutils import Vector, Quaternion

def vec3_b2t(v: Vector) -> list[float]:
    """Blender (x, y, z) -> Three.js [x, z, -y]"""
    return [round(v.x, 4), round(v.z, 4), round(-v.y, 4)]

def quat_b2t(q: Quaternion) -> list[float]:
    """Blender Quaternion(w, x, y, z) -> Three.js [x, y, z, w]"""
    return [round(q.x, 5), round(q.z, 5), round(-q.y, 5), round(q.w, 5)]

def scale_b2t(s: Vector) -> list[float]:
    """Blender Scale(x, y, z) -> Three.js [x, z, y]"""
    return [round(s.x, 4), round(s.z, 4), round(s.y, 4)]
```

---

## 3. 导出前自动校验器规范（`blender/scripts/common/validator.py`）

所有导出脚本执行前必须调用对应校验函数，校验结果分两级：
- **`ERROR`（阻断导出，返回退出码 1）**：必须修复。
- **`WARN`（打印告警但允许导出）**：如略接近面数上限或缺少可选动画。

### 3.1 通用校验项
1. 检查 Mesh 对象是否存在负缩放（`scale.x < 0` 等）或未应用的非 `(1,1,1)` 缩放（`ERROR`）。
2. 检查对象名与材质名是否包含非 ASCII / 空格字符（`ERROR`）。
3. 统计导出对象的三角面总数（通过 `depsgraph` 评估修改器后的真实面数），超预算报 `ERROR`：
   - 车辆+骑手：`> 8,000 tris` → `ERROR`（`> 6,500` → `WARN`）
   - 赛道静态网格：`> 45,000 tris` → `ERROR`（`> 35,000` → `WARN`）
   - 单个 Prop / 道具：`> 800 tris` → `ERROR`

### 3.2 车辆专项校验项
1. 必需节点存在性检查：`Bike_Root`, `Frame_Body`, `Wheel_Front`, `Wheel_Rear`, `Fork_Handlebar`, `Crankset`, `Rider_Armature`, `Rider_Mesh`（缺一即 `ERROR`）。
2. 父子关系检查：`Wheel_Front.parent == Fork_Handlebar`（否则 `ERROR`）。
3. 车轮原点居中检查：计算 `Wheel_Front` / `Wheel_Rear` 局部包围盒中心偏离 `(0,0,0)` 超过 `0.02m` 时报 `ERROR`（防止轮子偏心抖动）。
4. 材质检查：至少存在一个 `MAT_TeamColor` 材质槽用于玩家换色（缺失报 `WARN`）。
5. 动画检查：`Rider_Armature` 的 NLA Tracks 必须包含 `Pedal_Sit`、`Pedal_Sprint`（缺失报 `ERROR`）；缺少 `Aero_Tuck`、`Jump_Air`、`Hit_Spin`、`Celebrate` 报 `WARN`。

### 3.3 赛道专项校验项
1. 必需集合检查：`TRACK_SPLINE`、`TRACK_VISUAL`、`TRACK_TRIGGERS` 存在（`TRACK_INSTANCES` 可为空）。
2. 中心线检查：`TRACK_SPLINE` 内恰好只有 1 个 `CURVE` 对象 `Track_Centerline`，且 `spline.use_cyclic_u == True`（否则 `ERROR`）。
3. 起终点检查：`TRACK_TRIGGERS` 中 `trigger_type == "START_FINISH"` 的空物体**有且仅有 1 个**（否则 `ERROR`）。
4. 触发器完整性检查：每个触发器的 `trigger_type` 必须在白名单枚举内，且到中心线的投影距离不超过当地路宽的 `1.5` 倍（防止误把道具箱摆到山沟里，`WARN`）。

---

## 4. 导出脚本 1：`export_vehicle.py` 规范

### 4.1 调用方式
```bash
/Applications/Blender.app/Contents/MacOS/Blender \
  -b blender/vehicles/road_racer.blend \
  --python blender/scripts/export_vehicle.py \
  -- --id road_racer --out build/raw/vehicles/road_racer
```

### 4.2 脚本核心职责
1. 运行车辆专项 `Validator`。
2. **自动测量物理/渲染参数**（写进清单，无需人工量尺寸）：
   - `wheelRadiusFront` / `wheelRadiusRear`：取前后轮局部包围盒 Z 跨度的一半。
   - `wheelbase`：前后轮轴心沿前进方向的水平距离。
   - `crankCenter`：牙盘中心位置。
   - `animations`：提取 NLA Tracks 名称与帧时长（秒）。
3. 选中 `Bike_Root` 及其全部子层级，调用 `bpy.ops.export_scene.gltf`：
   ```python
   bpy.ops.export_scene.gltf(
       filepath=str(out_dir / "vehicle.glb"),
       export_format='GLB',
       use_selection=True,
       export_yup=True,
       export_apply=True,
       export_animations=True,
       export_animation_mode='NLA_TRACKS',
       export_skins=True,
       export_materials='EXPORT',
       export_draco_mesh_compression_enable=False,  # 交给 gltf-transform 统一压缩
   )
   ```
4. 输出 `vehicle_manifest.json`。

### 4.3 `vehicle_manifest.json` Schema 示例
```json
{
  "schemaVersion": 1,
  "id": "road_racer",
  "displayName": "极速公路车",
  "modelFile": "vehicle.glb",
  "stats": {
    "triangles": 5420,
    "bones": 21
  },
  "metrics": {
    "wheelRadiusFront": 0.34,
    "wheelRadiusRear": 0.34,
    "wheelbase": 1.02,
    "length": 1.78,
    "height": 1.54
  },
  "nodes": {
    "root": "Bike_Root",
    "wheelFront": "Wheel_Front",
    "wheelRear": "Wheel_Rear",
    "forkHandlebar": "Fork_Handlebar",
    "crankset": "Crankset",
    "mountHat": "Mount_Hat",
    "mountFxBoost": "Mount_FX_Boost"
  },
  "teamColorMaterial": "MAT_TeamColor",
  "animations": {
    "Pedal_Sit": { "duration": 1.0, "loop": true, "baseSpeedRef": 14.0 },
    "Pedal_Sprint": { "duration": 0.667, "loop": true, "baseSpeedRef": 20.0 },
    "Aero_Tuck": { "duration": 0.5, "loop": true },
    "Jump_Air": { "duration": 0.8, "loop": false },
    "Hit_Spin": { "duration": 1.0, "loop": false },
    "Celebrate": { "duration": 1.5, "loop": true }
  }
}
```

---

## 5. 导出脚本 2：`export_track.py` 规范

### 5.1 调用方式
```bash
/Applications/Blender.app/Contents/MacOS/Blender \
  -b blender/tracks/sunny_coast.blend \
  --python blender/scripts/export_track.py \
  -- --id sunny_coast --step 2.0 --out build/raw/tracks/sunny_coast
```

### 5.2 脚本核心算法流程
1. 运行赛道专项 `Validator`。
2. **高精度等弧长重采样 `Track_Centerline`**：
   - 将曲线临时转换为高密度评估折线（`depsgraph` 评估后的顶点序列，同时插值保留每点的 `radius` 与 `tilt`）。
   - 找到离 `START_FINISH` 空物体最近的曲线位置，**循环移位数组使该点成为 `s = 0.0` 起点**！
   - 按固定弧长步长 `--step 2.0`（每 2 米一个采样点，1200m 赛道仅 600 个点，JSON 体积约 90 KB，查表时间 $O(1)$！）重新插值采样：
     - 位置 `pos`（经 `vec3_b2t` 转换）
     - 单位切线 `tangent`
     - 结合曲线 `tilt`（弯道倾角）计算路面法向 `up` 与右向量 `right`
     - 坡度 `slope = tangent.y`（Y-Up 坐标系下切线垂直分量即为 $\sin\theta$）
     - 局部路宽 `width = default_width * radius`
3. **投影 `TRACK_TRIGGERS` 到赛道坐标 `(s, d)`**：
   - 遍历 `TRACK_TRIGGERS` 内所有 Empty，求其在重采样折线上的最近点与垂足：
     - 沿曲线距离 → `s`
     - `(triggerPos - curvePos) · right` → 横向偏移 `d`
   - 读取自定义属性（`trigger_type`, `length`, `width`, `power`, `launch_vy`, `order` 等）写入 `triggers` 数组。
4. **提取 `TRACK_INSTANCES` 实例表**：
   - 遍历 `TRACK_INSTANCES` 内所有带 `prop_id` 属性的 Empty，提取世界矩阵分解后的 `pos`、`quat`、`scale`（经第 2 节转换），按 `prop_id` 分组输出，方便 Three.js 直接 `new THREE.InstancedMesh(geo, mat, count)`。
5. **导出静态视觉场景 `track.glb`**：
   - 仅选中 `TRACK_VISUAL` 集合内的可见 Mesh，调用 `bpy.ops.export_scene.gltf` 导出 `track.glb`（自动过滤辅助曲线、触发器空物体和实例点）。
6. 输出 `track_meta.json`。

### 5.3 `track_meta.json` Schema 示例
```json
{
  "schemaVersion": 1,
  "id": "sunny_coast",
  "displayName": "阳光海滨环道",
  "modelFile": "track.glb",
  "totalLength": 1184.0,
  "sampleStep": 2.0,
  "defaultLaps": 2,
  "skyPreset": "sunny_day",
  "samples": [
    {
      "s": 0.0,
      "pos": [0.0, 0.0, 0.0],
      "tangent": [0.0, 0.0, 1.0],
      "right": [-1.0, 0.0, 0.0],
      "up": [0.0, 1.0, 0.0],
      "width": 12.0,
      "slope": 0.0,
      "bank": 0.0
    }
  ],
  "triggers": [
    { "type": "START_FINISH", "s": 0.0, "d": 0.0, "width": 12.0 },
    { "type": "CHECKPOINT", "order": 1, "s": 295.4, "d": 0.0, "width": 11.0 },
    { "type": "BOOST_PAD", "s": 142.0, "d": -2.5, "length": 6.0, "width": 2.6, "power": 1.45 },
    { "type": "JUMP_RAMP", "s": 410.0, "d": 1.8, "length": 5.0, "width": 3.0, "launchVy": 7.5 },
    { "type": "ITEM_BOX", "id": "box_01", "s": 210.0, "d": -3.0 },
    { "type": "ITEM_BOX", "id": "box_02", "s": 210.0, "d": 0.0 },
    { "type": "ITEM_BOX", "id": "box_03", "s": 210.0, "d": 3.0 }
  ],
  "instances": {
    "tree_palm": [
      { "pos": [14.2, 0.0, 22.5], "quat": [0.0, 0.38268, 0.0, 0.92388], "scale": [1.1, 1.15, 1.1] }
    ],
    "lamp_post": [
      { "pos": [-7.2, 0.0, 18.0], "quat": [0.0, 0.0, 0.0, 1.0], "scale": [1.0, 1.0, 1.0] }
    ]
  }
}
```

> **性能小技巧**：`samples` 按固定 `sampleStep = 2.0` 等距存储，运行时给定任意 `s`，直接用 `idx = Math.floor(s / sampleStep)` 就能 **$O(1)$ 常数时间**完成采样插值，服务端单核 30Hz 跑 12 辆车 CPU 占用几乎为 0！

---

## 6. 导出脚本 3：`export_prop.py`（道具 / 头饰 / 装饰）

用于导出 `blender/props/*.blend` 中的轻量单个资产（如 `item_banana.glb`、`hat_duck.glb`、`tree_palm.glb`）：
- 校验面数 ≤ 800 tris、原点贴地（`item_box` 除外）、已应用旋转与缩放。
- 导出单个 `.glb` 到 `build/raw/props/<id>.glb`。

---

## 7. 后处理压缩与一键同步脚本规范（`scripts/build-assets.mjs`）

在根目录 `package.json` 中提供统一命令：`pnpm assets:build`，内部串联：

1. **批量调用 Blender CLI**：扫描 `blender/vehicles/`、`blender/tracks/`、`blender/props/` 下有改动的 `.blend` 文件（按 mtime 增量导出），产出到 `build/raw/`。
2. **使用 `@gltf-transform/cli` 统一压缩**：
   - `dedup`（去重冗余材质/访问器）
   - `prune`（清理未引用节点与空数据）
   - `meshopt`（比 Draco 解压快 5~10 倍、且完美支持骨骼动画与顶点量化，极适合手机浏览器快速首屏！）
   - `webp --resize 1024 1024`（将内嵌 PNG/JPG 统一转为高压缩比 WebP，所有现代 iOS Safari 14+ 与 Android Chrome 原生支持）
3. **包体红线守门**：
   - 压缩后若单个 `vehicle.glb > 1.5 MB` 或单个 `track.glb > 5.0 MB` 打印明确体积警告。
4. **自动分发**：
   - `.glb` 与所有 JSON 同步至 `packages/client/public/assets/`。
   - `track_meta.json` 同步副本至 `packages/shared/src/assets/tracks/`（供 Node 服务端与 TypeScript 类型校验直接加载）。

---

## 8. 推荐首步落地清单

按此规范，下一步最稳妥的推进顺序是：
1. 先创建 `blender/scripts/` 下的 `common/coords.py`、`common/validator.py`、`export_vehicle.py`、`export_track.py`、`export_prop.py`。
2. 再写一个 `blender/scripts/create_graybox_samples.py`，直接用 Blender Python 自动生成 1 个符合全部规范的**灰盒自行车 `.blend`** 和 1 个**灰盒环形赛道 `.blend`**（含加速带、跳台、道具箱、实例树点），用来第一时间验证整条导出管线！
3. 导出管线绿灯通过后，立刻搭建 `packages/shared + server + client` 跑通局域网 PC + 手机联机！
