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
   │  Step 2: Node 后处理脚本 (scripts/build-assets.mjs + @gltf-transform)
   │  dedup -> prune -> join(仅静态赛道) -> resize/webp(豁免色板 PNG) -> meshopt -> 体积检查 + catalog.json
   ▼
游戏运行目录（直接提交或构建打包）
   ├── packages/client/public/assets/catalog.json              (资产总索引)
   ├── packages/client/public/assets/vehicles/<id>/...         (vehicle.glb + manifest.json)
   ├── packages/client/public/assets/tracks/<id>/...           (track.glb + meta.json)
   ├── packages/client/public/assets/props/<id>.glb
   ├── packages/shared/src/assets/catalog.json                 (服务端资产索引副本)
   └── packages/shared/src/assets/tracks/<id>.meta.json        (供 Node 服务端同步加载赛道数据)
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
1. 检查 Mesh 对象是否存在负缩放（`scale.x < 0` 等）或未应用的非 `(1,1,1)` 缩放（`ERROR`）；检查 `TRACK_INSTANCES` 中的 Empty 是否存在负缩放（`ERROR`）。
2. 检查对象名与材质名是否包含非 ASCII / 空格字符（`ERROR`）。
3. 统计导出对象的三角面总数（通过 `depsgraph` 评估修改器后的真实面数），超预算报 `ERROR`：
   - 车辆+骑手：`> 10,000 tris` → `ERROR`（`> 9,000` → `WARN`）
   - 赛道静态网格：`> 70,000 tris` → `ERROR`（`> 60,000` → `WARN`）
   - 单个 Prop / 道具（按 `03` §5 类别分级）：`hat_* > 1,200 tris` → `ERROR`；`item_* > 1,500 tris` → `ERROR`；装饰 Prop `> 3,000 tris` → `ERROR`

### 3.2 车辆专项校验项
1. 必需节点存在性检查：`Bike_Root`, `Frame_Body`, `Wheel_Front`, `Wheel_Rear`, `Fork_Handlebar`, `Crankset`, `Mount_Hat`, `Mount_FX_Boost`, `Rider_Armature`, `Rider_Mesh`（缺一即 `ERROR`）；且除 `Bike_Root` 外所有必需节点必须沿父链归属于 `Bike_Root`（否则 `ERROR`）。
2. 父子关系检查：`Wheel_Front.parent == Fork_Handlebar`（否则 `ERROR`）；`Mount_Hat.parent == Rider_Armature and Mount_Hat.parent_type == 'BONE' and Mount_Hat.parent_bone == 'Head'`（否则 `ERROR`）。
3. `Fork_Handlebar` 变换检查：无论为 Empty 或 Mesh，局部旋转须为 `(0,0,0)`、缩放须为 `(1,1,1)`（否则 `ERROR`）。
4. 车轮原点居中、贴地与圆度检查：
   - `Wheel_Front` / `Wheel_Rear` 局部包围盒中心偏离 `(0,0,0)` 超过 `0.02m` 报 `ERROR`（防止轮子偏心抖动）。
   - 世界坐标最低点 `minZ` 偏离 `0.0` 超过 `0.02m` 报 `ERROR`（确保轮胎贴地）。
   - 局部垂直与前后跨度差 `|spanZ - spanY| > 0.02m` 报 `ERROR`（防止非正圆轮胎）。
5. 骨骼预算检查：`Rider_Armature` 中变形骨（`bone.use_deform == True`）数量 `> 24` 或缺失 `Head` 变形骨报 `ERROR`。
6. 材质检查：至少存在一个 `MAT_TeamColor` 材质槽用于玩家换色（缺失报 `WARN`）。
7. 动画检查：`Rider_Armature` 的 NLA Tracks 必须包含 `Pedal_Sit`、`Pedal_Sprint`（缺失报 `ERROR`）；缺少 `Aero_Tuck`、`Jump_Air`、`Hit_Spin`、`Celebrate` 报 `WARN`。

### 3.3 赛道专项校验项
1. 必需集合检查：`TRACK_SPLINE`、`TRACK_VISUAL`、`TRACK_TRIGGERS` 存在（`TRACK_INSTANCES` 可为空）。
2. 中心线检查：`TRACK_SPLINE` 内恰好只有 1 个 `CURVE` 对象 `Track_Centerline`，其 `len(curve.splines) == 1`、缩放为 `(1, 1, 1)`，且满足 `spline.use_cyclic_u == True`、`spline.type in {'BEZIER', 'POLY'}`、`curve.twist_mode == 'Z_UP'`（否则 `ERROR`）。
3. 最小弯道半径检查：基于重采样切线计算水平曲率，若最小弯道半径 `< max(roadWidth / 2) + shoulderWidth + 2.0m` 报 `ERROR`（防止内侧路面自交）。
4. 起终点检查：`TRACK_TRIGGERS` 中 `trigger_type == "START_FINISH"` 的空物体**有且仅有 1 个**（否则 `ERROR`）。
5. 实例与触发器完整性检查：`TRACK_INSTANCES` 中的 Empty 严禁负缩放（`ERROR`）；每个触发器的 `trigger_type` 必须在白名单枚举内，`JUMP_RAMP` 缺失 `height` 时报 `WARN` 并回退默认值 `1.0`；触发器到中心线的投影距离超过当地半宽（`roadWidth / 2 + shoulderWidth`）的 `1.5` 倍时报 `WARN`（防止误将道具箱摆到山沟里）。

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
1. **导出前环境复位**：强制切回 `OBJECT` 模式（`if bpy.context.mode != 'OBJECT': bpy.ops.object.mode_set(mode='OBJECT')`），确保 `Bike_Root` 及其全部子层级可见且可选中。
2. 运行车辆专项 `Validator`。
3. **自动测量物理/渲染参数**（写进清单，无需人工量尺寸）：
   - `wheelRadiusFront` / `wheelRadiusRear`：取前后轮局部包围盒 Z 跨度的一半。
   - `wheelbase`：前后轮轴心沿前进方向的水平距离。
   - `crankCenter`：`Crankset` 世界原点相对 `Bike_Root` 的坐标（经 `vec3_b2t` 转换写入 `metrics.crankCenter`）。
   - `animations`：**Blender 5.3 Layered/Slotted Actions 兼容**——Blender 5.0+ 已移除旧版 `action.fcurves`，导出脚本统计动画时长直接读取 NLA Track Strip 的 `(strip.frame_end - strip.frame_start) / scene.render.fps`；而通过 Python 生成关键帧的脚本（如 `create_graybox_samples.py`）须使用 `action.layers` / `action.slots` / `action.fcurve_ensure_for_datablock(...)` API。`baseSpeedRef` 优先读取 NLA Track 或 Action 自定义属性 `base_speed_ref`，未配置时按默认参考值回退（`Pedal_Sit: 14.0`、`Pedal_Sprint: 20.0`）。
4. 选中 `Bike_Root` 及其全部子层级，调用 `bpy.ops.export_scene.gltf`：
   ```python
   bpy.ops.export_scene.gltf(
       filepath=str(out_dir / "vehicle.glb"),
       export_format='GLB',
       use_selection=True,
       export_yup=True,
       export_apply=True,
       export_rest_position_armature=True,     # 防止当前帧姿态污染 Rest Pose
       export_def_bones=True,                  # 仅导出变形骨，排除 IK/控制骨
       export_animations=True,
       export_animation_mode='NLA_TRACKS',
       export_skins=True,
       export_materials='EXPORT',
       export_draco_mesh_compression_enable=False,  # 交给 gltf-transform 统一压缩
   )
   ```
5. 输出 `vehicle_manifest.json`。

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
    "crankCenter": [0.0, 0.31, -0.04],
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
1. **导出前环境复位**并运行赛道专项 `Validator`。
2. **直接基于控制点的高精度闭合采样 `Track_Centerline`**（**禁止使用 `depsgraph.to_mesh()`**——Blender 5.3.0 实测 `Curve.to_mesh()` 仅保留 `position` 属性而**丢失 `radius` 与 `tilt`**）：
   - 仅支持 `BEZIER`（按每段 `mathutils.geometry.interpolate_bezier(p0, h0r, h1l, p1, subdiv)` 细化，并对参数 $t \in [0, 1]$ 同步线性插值 `radius` 与 `tilt`）和 `POLY` 样条，所有点乘以 `curve_obj.matrix_world` 转到世界空间。
   - 计算折线累计弧长，找到离 `START_FINISH` 空物体最近的曲线位置，**循环移位折线使该点成为 `s = 0.0` 起点**。
   - **均匀整除闭合重采样（消除终点线跳变）**：设目标步长为 `--step 2.0`，计算 `sampleCount = max(16, round(totalLength / targetStep))` 与实际均匀步长 **`sampleStep = totalLength / sampleCount`**，严格采样 `i = 0 .. sampleCount - 1`，确保末段 `[sampleCount-1 → 0]` 与其余段长度完全一致！
   - 对每个采样点计算 **Blender Z-Up（`twist_mode='Z_UP'`）右手倾斜标架**（转换 `vec3_b2t` 之前，已在本机 Blender 5.3.0 `tilt=+30°`、前向 `-Y` 下实测验证）：
     - $\vec{U}_0 = (0, 0, 1)$
     - $\vec{R}_0 = \text{normalize}(\vec{T} \times \vec{U}_0)$
     - $\vec{U}_{\text{flat}} = \vec{R}_0 \times \vec{T}$
     - $\vec{R} = \cos(\text{tilt})\,\vec{R}_0 - \sin(\text{tilt})\,\vec{U}_{\text{flat}}$
     - $\vec{U} = \sin(\text{tilt})\,\vec{R}_0 + \cos(\text{tilt})\,\vec{U}_{\text{flat}}$
   - 导出字段：
     - `pos`、`tangent`、`right`、`up`（全部经 `vec3_b2t` 转换至 Three.js Y-Up）
     - `slope = tangent.y`（Y-Up 下切线垂直分量即为 $\sin\theta$）
     - `bank = tilt`（弧度，保留原始倾角供调试与校验）
     - `roadWidth = default_width * radius`、`shoulderWidth = shoulder_width`
     - 有符号水平曲率 `curvature = ((T[(i+1)%N] - T[(i-1)%N]) / (2 * sampleStep)) · R[i]`（**右弯为正、左弯为负**，运行时用于 `ds = (v * dt) / clamp(1 - curvature * d, 0.75, 1.25)`）
3. **投影 `TRACK_TRIGGERS` 到赛道坐标 `(s, d)`**：
   - 遍历 `TRACK_TRIGGERS` 内所有 Empty，求其在重采样折线上的最近点与垂足（`s` 为区域**几何中心**，运行时判定区间 `[s - length/2, s + length/2]`）：
     - 沿曲线距离 → `s`
     - `(triggerPos - curvePos) · right` → 横向偏移 `d`
   - 统一将 Blender 自定义属性 `snake_case` 转为 JSON `camelCase`（`launch_vy` → `launchVy`、`group_id` → `groupId`），`JUMP_RAMP` 读取 `height`（缺省 `1.0`），`CROSSWIND_ZONE` 读取 `length`、`force` 及可选 `width`（缺省整条路面加路肩宽度），并为 `ITEM_BOX` 按序分配唯一 `id`（如 `box_01`）。
4. **提取 `TRACK_INSTANCES` 实例表**：
   - 遍历 `TRACK_INSTANCES` 内所有带 `prop_id` 属性的 Empty，提取世界矩阵分解后的 `pos`、`quat`、`scale`（经第 2 节转换），按 `prop_id` 分组输出，方便 Three.js 直接 `new THREE.InstancedMesh(geo, mat, count)`。
5. **导出静态视觉场景 `track.glb`**：
   - 仅选中 `TRACK_VISUAL` 集合内的可见 Mesh，调用 `bpy.ops.export_scene.gltf` 导出 `track.glb`（自动过滤辅助曲线、触发器空物体和实例点）。后续由 `scripts/build-assets.mjs` 对静态网格执行 `join` 按材质合批，压低赛道 Draw Call 至 ≤ 6。
6. 输出 `track_meta.json`。

### 5.3 `track_meta.json` Schema 示例
```json
{
  "schemaVersion": 1,
  "id": "sunny_coast",
  "displayName": "阳光海滨环道",
  "modelFile": "track.glb",
  "totalLength": 1184.0,
  "sampleCount": 592,
  "sampleStep": 2.0,
  "defaultShoulderWidth": 2.5,
  "defaultLaps": 2,
  "skyPreset": "sunny_day",
  "samples": [
    {
      "s": 0.0,
      "pos": [0.0, 0.0, 0.0],
      "tangent": [0.0, 0.0, 1.0],
      "right": [-1.0, 0.0, 0.0],
      "up": [0.0, 1.0, 0.0],
      "roadWidth": 12.0,
      "shoulderWidth": 2.5,
      "slope": 0.0,
      "bank": 0.0,
      "curvature": 0.0
    }
  ],
  "triggers": [
    { "type": "START_FINISH", "s": 0.0, "d": 0.0, "width": 12.0 },
    { "type": "CHECKPOINT", "order": 1, "s": 295.4, "d": 0.0, "width": 11.0 },
    { "type": "BOOST_PAD", "s": 142.0, "d": -2.5, "length": 6.0, "width": 2.6, "power": 1.45 },
    { "type": "JUMP_RAMP", "s": 410.0, "d": 1.8, "length": 5.0, "width": 3.0, "height": 1.0, "launchVy": 7.5 },
    { "type": "CROSSWIND_ZONE", "s": 680.0, "d": 0.0, "length": 45.0, "width": 17.0, "force": 3.5 },
    { "type": "ITEM_BOX", "id": "box_01", "groupId": "grp_01", "s": 210.0, "d": -3.0 },
    { "type": "ITEM_BOX", "id": "box_02", "groupId": "grp_01", "s": 210.0, "d": 0.0 },
    { "type": "ITEM_BOX", "id": "box_03", "groupId": "grp_01", "s": 210.0, "d": 3.0 }
  ],
  "instances": {
    "tree_palm": [
      { "pos": [14.2, 0.0, 22.5], "quat": [0.0, 0.38268, 0.0, 0.92388], "scale": [1.1, 1.15, 1.1] }
    ],
    "car": [
      { "pos": [0.0, 0.0, 0.0], "quat": [0.0, 0.0, 0.0, 1.0], "scale": [1.0, 1.0, 1.0],
        "anim": { "kind": "drive", "speed": 12.0, "phase": 40.0, "offset": 10.6, "dir": 1 } }
    ],
    "lamp_post": [
      { "pos": [-7.2, 0.0, 18.0], "quat": [0.0, 0.0, 0.0, 1.0], "scale": [1.0, 1.0, 1.0] }
    ]
  }
}
```

> **性能小技巧**：`samples` 采用均匀整除步长 `sampleStep = totalLength / sampleCount` 存储，运行时给定任意 `s ∈ [0, totalLength)`，直接用 `idx = Math.floor(s / sampleStep) % sampleCount` 与 `nextIdx = (idx + 1) % sampleCount` 就能 **$O(1)$ 常数时间**无缝闭合插值，服务端单核 30Hz 跑 12 辆车 CPU 占用几乎为 0！

---

## 6. 导出脚本 3：`export_prop.py`（道具 / 头饰 / 装饰）

用于导出 `blender/props/*.blend` 中的轻量单个资产（如 `item_banana.glb`、`hat_cap.glb`、`tree_palm.glb`）：
- **调用方式**：
  ```bash
  /Applications/Blender.app/Contents/MacOS/Blender \
    -b blender/props/item_box.blend \
    --python blender/scripts/export_prop.py \
    -- --id item_box --out build/raw/props/item_box [--origin bottom|center]
  ```
- **按类别分级面数校验**（对齐 `03` §5）：`hat_*` ≤ `1,200 tris`、`item_*` ≤ `1,500 tris`、其他装饰资产 ≤ `3,000 tris`；校验已应用旋转与缩放（无负缩放）。
- **原点校验**：默认 `--origin bottom` 要求底部贴地 `Z ≈ 0`；**`item_box` 与 `cloud` 例外**，未显式传 `--origin` 时自动采用 `center`，校验原点位于几何正中心（道具箱自转悬浮、云朵飘移）。
- 导出单个 `.glb` 到 `build/raw/props/<id>.glb`。

---

## 6.5 共享色板与贴图生成脚本：`generate_palette.py`

纯 Python（仅依赖标准库 `struct` + `zlib`）生成两张基础资产贴图到 `blender/palettes/`：
- `blender/palettes/palette_main.png`：`256×256` RGBA 无损 PNG，按 `16×16` 网格划分（每色块 `16×16 px`），同时在模块内导出 `PALETTE_COLORS` 映射表与 `palette_uv(col, row)` 中心坐标计算函数（确保 UV 精确落在色块中心，避免边缘采样串色）。
  - Row 0：中性与基础材质（柏油深灰、路肩土黄、草地翠绿/深绿、沙地、白标线、红白路肩、金属银/深钢、橡胶黑、木棕、皮肤等）
  - Row 1：高饱和车队与聚会色（竞速红、海洋蓝、阳光黄、薄荷绿、活力橙、霓虹紫、粉红、青色等）
  - Row 2：霓虹与发光点缀色（加速青、警告橙、紫红等）
- `blender/palettes/boost_pad_arrow.png`：`256×256` RGBA 发光箭头贴图（用于 `MAT_BoostPad` 流动 UV 动画；在 `build-assets.mjs` 中会被正常转为 WebP 以实测豁免/压缩双路径）。
- **色板 PBR 元数据（运行时，不增加 glb 贴图）**：`packages/client/src/engine/palettePbr.ts` 按与 `ROW_DEFINITIONS` 一致的 4×16 顺序维护每个色块的粗糙度/金属度/发光/细节类型；`paletteMaterial.ts` 生成 16×16 `DataTexture`（R=发光强度/2、G=粗糙度、B=金属度、A=细节类型 id/10），并以 `onBeforeCompile` 注入世界坐标程序化细节。修改 `generate_palette.py` 的色块顺序或新增颜色时，必须同步更新 `palettePbr.ts`。

---

## 7. 后处理压缩与一键同步脚本规范（`scripts/build-assets.mjs`）

在根目录 `package.json` 中提供统一命令：`pnpm assets:build`，内部串联：

1. **批量调用 Blender CLI**：扫描 `blender/vehicles/`、`blender/tracks/`、`blender/props/` 下有改动的 `.blend` 文件（按 mtime 增量导出），产出到 `build/raw/`。
   - **手工正式源文件保护**：登记在 `blender/manual_assets.json` 的 `.blend` 视为正式手工源文件；`blender/scripts/create_formal_assets.py` 默认跳过已存在的登记文件（只有显式 `--force` 才用程序化生成器覆盖），避免重建时冲掉 Blender 精修内容。
   - 车辆材质固定为 `MAT_Palette` + `MAT_TeamColor`（车架清漆）+ `MAT_TeamFabric`（骑行服/头盔布面）；`test_pipeline.py` 会校验三者均导出且 `Rider_Mesh` 使用布面槽。
2. **使用 `@gltf-transform` 统一压缩**：
   - 推荐通过 Node API（`@gltf-transform/core` + `@gltf-transform/functions`）精确控制每步，等价 CLI 链为：
     1. `dedup`（去重冗余材质/访问器）
     2. `prune`（清理未引用节点与空数据）
     3. `join`（**仅对静态赛道 `track.glb` 执行**，按材质合并静态网格压低 Draw Call 至 ≤ 6）
     4. `resize --width 1024 --height 1024` + `webp`（**仅对非色板贴图执行**；通用一体化参考命令为 `gltf-transform optimize in.glb out.glb --compress meshopt --texture-compress webp --texture-size 1024`）
     5. `meshopt`（比 Draco 解压快 5~10 倍且完美支持骨骼动画与顶点量化，配合前端本地打包 `MeshoptDecoder`）
   - **色板贴图无损豁免规则**：脚本须识别并跳过名称包含 `palette_main` 的纹理，**禁止对其做有损 WebP 转换**，保留无损 PNG（2~4KB），彻底避免相邻色块串色。
3. **包体红线守门**：
   - 压缩后若单个 `vehicle.glb > 1.5 MB` 或单个 `track.glb > 5.0 MB` 打印明确体积警告。
4. **重命名同步与总索引 `catalog.json` 生成**：

| 原始产出 (`build/raw/`) | 运行时目标路径 |
| :--- | :--- |
| `vehicles/<id>/vehicle.glb` | `packages/client/public/assets/vehicles/<id>/vehicle.glb` |
| `vehicles/<id>/vehicle_manifest.json` | `packages/client/public/assets/vehicles/<id>/manifest.json` |
| `tracks/<id>/track.glb` | `packages/client/public/assets/tracks/<id>/track.glb` |
| `tracks/<id>/track_meta.json` | `packages/client/public/assets/tracks/<id>/meta.json` 与 `packages/shared/src/assets/tracks/<id>.meta.json` |
| `props/<id>.glb` | `packages/client/public/assets/props/<id>.glb` |
| *（自动扫描汇总生成）* | `packages/client/public/assets/catalog.json` 与 `packages/shared/src/assets/catalog.json`（列出所有可用车辆、赛道、头饰与道具 ID/显示名/路径） |

### 7.1 `catalog.json` Schema 示例

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-12-30T12:00:00.000Z",
  "vehicles": [
    {
      "id": "graybox_road",
      "displayName": "灰盒公路车",
      "modelUrl": "/assets/vehicles/graybox_road/vehicle.glb",
      "manifestUrl": "/assets/vehicles/graybox_road/manifest.json",
      "triangles": 1200
    }
  ],
  "tracks": [
    {
      "id": "graybox_oval",
      "displayName": "灰盒测试环道",
      "modelUrl": "/assets/tracks/graybox_oval/track.glb",
      "metaUrl": "/assets/tracks/graybox_oval/meta.json",
      "totalLength": 1000.0,
      "defaultLaps": 2,
      "skyPreset": "sunny_day"
    }
  ],
  "props": {
    "items": [
      { "id": "item_box", "modelUrl": "/assets/props/item_box.glb" },
      { "id": "item_banana", "modelUrl": "/assets/props/item_banana.glb" },
      { "id": "item_cone", "modelUrl": "/assets/props/item_cone.glb" }
    ],
    "hats": [
      { "id": "hat_crown", "modelUrl": "/assets/props/hat_crown.glb" }
    ],
    "decor": [
      { "id": "tree_palm", "modelUrl": "/assets/props/tree_palm.glb" },
      { "id": "lamp_post", "modelUrl": "/assets/props/lamp_post.glb" }
    ]
  }
}
```

---

## 8. 推荐首步落地清单

按此规范，下一步最稳妥的推进顺序是：
1. 初始化根目录 `package.json`、`pnpm-workspace.yaml`、`tsconfig.base.json` 与三个子包骨架，安装 `@gltf-transform/*`、`meshoptimizer`、`sharp` 等构建与运行依赖。
2. 先创建 `blender/scripts/` 下的 `common/coords.py`、`common/validator.py`、`generate_palette.py`、`export_vehicle.py`、`export_track.py`、`export_prop.py`。
3. 再写一个 `blender/scripts/create_graybox_samples.py`，直接用 Blender Python 自动生成 1 个符合全部规范的**灰盒自行车 `.blend`**、1 个**灰盒环形赛道 `.blend`**（含加速带、跳台、侧风区、道具箱、实例树/灯点）以及 **6 个灰盒道具/头饰/装饰 `.blend`**（`item_box`、`item_banana`、`item_cone`、`hat_crown`、`tree_palm`、`lamp_post`），并用自动化负向测试套件验证 `validator.py` 确实能阻断错误资产！
4. 编写 `scripts/build-assets.mjs` 跑通 `Blender 5.3 → .glb + .json → @gltf-transform（色板豁免 WebP）→ catalog.json` 完整绿灯后，立刻推进 `packages/shared + server + client` 局域网 PC + 手机联机！
