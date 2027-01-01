# 落实首轮评审全部 15 项修订与关键取舍决策

- **日期**：2026-12-30
- **序号**：`20261230-02`
- **类型**：`fix` / `decision`
- **触发原因 / 关联记录**：用户确认 [20261230-01-init-baseline-and-review.md](./20261230-01-init-baseline-and-review.md) 首轮评审全部 15 项问题，并拍板 4 项设计取舍。
- **涉及文件**：
  - `../specs/README.md`
  - `../specs/01-gameplay-and-controls.md`
  - `../specs/02-technical-architecture.md`
  - `../specs/03-blender-asset-spec.md`
  - `../specs/04-blender-export-pipeline.md`

---

## 一、变更背景与已拍板决策

在进入 `blender/scripts/` 与 `packages/` 编码前，关闭首轮评审发现的全部 P0/P1/P2 缺陷，并固化以下 4 项用户确认的取舍决策：

1. **手机端 Draw Call 红线**：放宽至 **`≤ 90 DC`**（保留车架/骑手双材质拆分；客户端 `AssetManager` 将各 `.glb` 的 `MAT_Palette` 替换为全局唯一材质/贴图单例，并对静态赛道执行 `gltf-transform join` 合批）。
2. **局域网 HTTP 策略**：默认**纯 HTTP**（`http://<lan-ip>:3000`）；`navigator.wakeLock` 仅在 `window.isSecureContext === true` 时作为可选渐进增强。
3. **操控简化与防丢包**：
   - 腾空摆姿（`h > 0.3m`）**复用 `boost` 键**，手机端不增加新按钮。
   - `traffic_cone` 简化为**仅向正前方 `18m` 滚动**（与后置香蕉皮形成前攻后守分工）。
   - `PlayerInput.useItem: boolean` 改为递增 `itemUseSeq: number` 幂等消费。
4. **弯道内线优势**：加入温和曲率修正 `ds = (v * dt) / clamp(1 - curvature * d, 0.75, 1.25)`，其中有符号水平曲率 $\kappa = \frac{d\vec{T}}{ds} \cdot \vec{R}$（右弯为正、左弯为负；右侧 `d > 0` 在右弯时 `1 - κ*d < 1` 故弧长推进更快）。

---

## 二、变更明细（逐项对应关闭 `20261230-01` 的 15 项问题）

| 评审编号 | 文档与章节 | 变更前 | 变更后 | 原因 / 说明 |
| :--- | :--- | :--- | :--- | :--- |
| **P0-1** | `02` §2.2、`03` §3.2 | `yawOffset = atan2(...)`、`leanAngle = clamp(-steer ...)`；未明示 Three.js 前叉/车轮轴向符号 | 修正为 `yawOffset = -atan2(vd, max(v, 2))`、`leanAngle = clamp(+steer * speedFactor * degToRad(22), degToRad(-26), degToRad(26))`；明确 `fork.rotation.y = -steer * maxForkAngle`、`wheel.rotation.x += Δs / wheelRadius` | 匹配 `makeBasis(-R, U, T)` 右手 Y-Up 局部坐标系（`+X` 为左） |
| **P0-2** | `03` §4.1、`04` §3.3/§5.2 | 使用 `depsgraph.to_mesh()` 采样曲线；未约束 `twist_mode` 与曲线类型 | 强制/校验 `spline.type in {'BEZIER', 'POLY'}` 与 `curve.twist_mode = 'Z_UP'`；改用 `interpolate_bezier` 直接插值 `radius`/`tilt`，并固化实测右手倾角公式 | Blender 5.3.0 实测 `Curve.to_mesh()` 丢失 `radius` 与 `tilt`，且 `MINIMUM` 易造成闭合接缝扭转 |
| **P0-3** | `04` §5.2/§5.3 | 固定 `sampleStep = 2.0`，末段 `[N-1 → 0]` 可能不足 2m | 改为 `sampleCount = max(16, round(totalLength / targetStep))`、`sampleStep = totalLength / sampleCount`，Schema 增补 `sampleCount` 与取模插值说明 | 消除每圈过终点线接缝跳变，维持 $O(1)$ 查表 |
| **P0-4** | `02` §4.1、`03` §2.1、`04` §7 | `webp --resize 1024 1024` 无效语法；色板贴图被有损 WebP 压缩；缺离线解码器说明 | 改用 `@gltf-transform` 正确管线（`dedup`/`prune`/`join`/`resize`+`webp`/`meshopt` + `optimize` 参考命令）；`palette_main` 豁免 WebP 保留无损 PNG + `16×16` 色块/中心 UV/`NearestFilter` 禁 mipmap；`02` 明确本地打包 `MeshoptDecoder` 零 CDN | 修复命令报错、防色板串色、保证纯局域网可用 |
| **P0-5** | `04` §4.2 | 未适配 Blender 5.3 Layered/Slotted Actions；缺 `export_rest_position_armature`、`export_def_bones` 与 `OBJECT` 模式复位 | 导出时长直接读 NLA Strip（生成动画适配 `layers`/`slots`/`fcurve_ensure_for_datablock`）；导出参数补齐 `export_rest_position_armature=True`、`export_def_bones=True`；入口强制切回 `OBJECT` 模式 | 适配 Blender 5.3.0 API，防止姿态污染与控制骨超预算 |
| **P0-6** | `03` §3.2/§3.3、`04` §3.2 | `Mount_Hat` 位于 `Bike_Root` 下但注释允许挂头骨 | 将 `Mount_Hat` 移入 `Rider_Armature` 强制 Bone Parent 到 `Head` 变形骨；`validator.py` 增加该校验 | 防止站姿摇车/俯身/欢呼时头饰悬空 |
| **P1-1** | `README` §3.2、`01` §4.3、`02` §3.1/§4.3 | 默认假设 `wakeLock` 可用；未提微信内置浏览器；缺 `viewport-fit=cover`；IP 过滤较粗 | 确认默认纯 HTTP（`wakeLock` 仅 `isSecureContext` 可选增强）；新增 `MicroMessenger` UA 跳转引导；显式要求 `viewport-fit=cover` + `position: fixed; inset: 0`；IP 选择改为 RFC1918 私有网段白名单（排除 `utun*`/`bridge*`/`198.18.*`）+ `--host` 覆盖与 AP 隔离提示 | 解决真机与 macOS 代理网卡常见局域网联机痛点 |
| **P1-2** | `02` §3.2/§3.3 | `startAtServerTime` 与 `serverTime` 无时钟校准 | 新增 `ping` / `pong` 计算 `rtt` 与 `clockOffset`；`race_countdown` 补充相对 `countdownMs` | 避免多台手机系统时钟偏差导致倒计时/弹射起步错乱 |
| **P1-3** | `README` §3.2、`02` §4.1、`03` §2.2 | 手机端 Draw Call 红线 `≤ 40` 且未说明跨 `.glb` 材质去重 | 按决策放宽至 **`≤ 90 DC`**（列明 56~72 + ≤6 + ≤12 构成）；明确客户端 `AssetManager` 单例化 `MAT_Palette` 与 `gltf-transform join` 合批静态赛道 | 使预算与模型规范数学自洽、可落地 |
| **P1-4** | `01` §1.1、`02` §2.1、`03` §4.1、`04` §5.3 | 单一 `width` 字段无法区分柏油边缘与护栏硬墙 | 拆分为 `roadWidth` 与 `shoulderWidth`（默认 `2.5m`）；`|d| > roadWidth/2` 减速，硬墙钳制在 `±(roadWidth/2 + shoulderWidth)` | 完整支撑路肩 Off-road 与冲刺切弯玩法 |
| **P1-5** | `02` §2.3、`03` §4.4、`04` §3.3/§5.2/§5.3 | `JUMP_RAMP` 缺坡高 `height`；区域触发器 `s` 锚点未定义 | 为 `JUMP_RAMP` 增补 `height`（默认 `1.0`）并在上坡段线性抬升逻辑路面 `u * height`；统一所有区域触发器以 `s` 为几何中心 `[s - length/2, s + length/2]` | 消除跳台前半段穿模及前后端判定偏移 |
| **P1-6** | `01` §3/§4.1、`02` §2.1/§3.3/§4.3 | 缺发车格与 `lap=0` 规则、缺 `CHECKPOINT` 防切弯、缺断线/重连/重赛信令与房主迁移、`useItem` 布尔边沿易丢包 | 补 `4×2` 错位发车格、`lap=0` 首次过线与 `CHECKPOINT.order` 校验；补 `reconnect`/`ping`/`select_vehicle`/`rematch`/`return_to_lobby` 与 `reconnectToken`/`isHost`；明确 10 秒托管超时后 AI 代跑完局与房主顺延移交；`useItem` 改为 `itemUseSeq` | 闭环对局状态机与弱网可靠性 |
| **P2-1** | `01` §1.2/§2.1/§4.1/§4.2 | 腾空摆姿无按键；`traffic_cone` 向后投放无入口 | 腾空摆姿（`h > 0.3m`）复用 `boost`；`traffic_cone` 简化为仅向正前方 `18m` 滚出 | PC/手机一键交互闭环，无新增按钮 |
| **P2-2** | `02` §2.3、`03` §4.1、`04` §3.3/§5.2/§5.3 | 无弯道内线优势；缺最小曲率半径约束 | 加入 `curvature`（右弯正左弯负）及 `ds = (v * dt) / clamp(1 - curvature * d, 0.75, 1.25)`；规范并校验 `R >= max(roadWidth/2) + shoulderWidth + 2.0m` | 恢复竞速走线深度，防止急弯路面自交 |
| **P2-3** | `README` §4、`03` §4.3/§4.4、`04` §1/§3/§4/§5/§6/§7 | 脚本名/属性名/装饰 ID 冲突、缺 `catalog.json`、缺多项 `validator.py` 校验、`export_prop.py` 未分级 | 统一 `scripts/build-assets.mjs`、补齐重命名映射与 `catalog.json`；统一 `snake_case → camelCase` 与 `CROSSWIND_ZONE` 示例；统一 `lamp_post`/`spectator_stand`；补全 `Mount_Hat`/`Mount_FX_Boost`/`Fork_Handlebar`/变形骨 ≤ 24/轮胎贴地与圆度/实例负缩放校验；补齐 `crankCenter` 与 `baseSpeedRef` 来源；`export_prop.py` 按 400/500/800 分级并明确 `item_box` 居中例外；`README` Phase 0 补列 `export_prop.py` 与 `create_graybox_samples.py` | 消除全部跨文档与导出契约不一致 |

---

## 三、影响范围与兼容性

- **当前无业务代码受影响**：项目仍处于 Phase 0 规范收敛阶段。
- **契约变动摘要**（后续编写代码须直接按新版实现）：
  - `PlayerInput.useItem: boolean` → `PlayerInput.itemUseSeq: number`
  - `track_meta.json`: `sample.width` → `sample.roadWidth` + `sample.shoulderWidth` + `sample.curvature`，根级增补 `sampleCount` 与 `defaultShoulderWidth`，`JUMP_RAMP` 增补 `height`
  - `vehicle_manifest.json`: `metrics` 增补 `crankCenter`
  - `C2SMessage` / `S2CMessage`: 增补 `reconnect`、`ping`/`pong`、`select_vehicle`、`rematch`、`return_to_lobby` 与 `countdownMs`/`reconnectToken`/`isHost`
  - 新增运行期总索引 `catalog.json`

---

## 四、待办 / 下一步

- [ ] Phase 0 规范与契约已全面自洽，下一步可开始编写 `blender/scripts/`（`common/coords.py`、`common/validator.py`、`export_vehicle.py`、`export_track.py`、`export_prop.py`、`create_graybox_samples.py`）并实测跑通 `Blender 5.3 → .glb + .json → scripts/build-assets.mjs` 完整流水线。
