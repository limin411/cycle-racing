# 立项初始基线归档与首轮全面评审记录

- **日期**：2026-12-30
- **序号**：`20261230-01`
- **类型**：`init` / `chore` / `review`
- **触发原因 / 关联基线提交**：用户要求检查本套方案是否存在问题，并在方案内新建 `changelog/` 目录留痕；基线提交 `2f3e6c8`（含初始立项提交 `c744c56`）。
- **本机验证环境**：Node.js（`/usr/local/bin/node`）、pnpm（`/Users/lijiamin/.npm-global/bin/pnpm`）、**Blender 5.3.0**（hash `02f0899d78e3`）。
- **涉及文件**：
  - 新增：`./README.md`、`./20261230-01-init-baseline-and-review.md`
  - 修改：`../README.md`（补充 `changelog/` 索引入口与强制留痕说明）
  - 仅评审未修改：`../01-gameplay-and-controls.md`、`../02-technical-architecture.md`、`../03-blender-asset-spec.md`、`../04-blender-export-pipeline.md`

---

## 一、方案初始基线归档

初版方案共 5 份文档（基线提交 `2f3e6c8`）：

| 文档 | 定位与初始范围 |
| :--- | :--- |
| `README.md` | 局域网网页版 3D 自行车聚会竞速游戏总纲、风险评估与 Phase 0~3 路线图 |
| `01-gameplay-and-controls.md` | 街机骑行循环、氮气/尾流/特技、6 大聚会道具与落后补偿、大厅流程、PC 键盘 + 手机横屏触屏交互 |
| `02-technical-architecture.md` | pnpm Monorepo 结构、赛道样条 `(s, d, h)` 动力学、30Hz 权威同步协议、手机浏览器性能红线 |
| `03-blender-asset-spec.md` | Blender 5.3 全局铁律、共享色板、车辆/骑手层级与 6 套动画、赛道 4 集合分层与触发器属性、道具规范 |
| `04-blender-export-pipeline.md` | Z-Up → Y-Up 坐标转换、`validator.py` 校验清单、`export_vehicle.py` / `export_track.py` / `export_prop.py` 规范与 `gltf-transform` 管线 |

---

## 二、本次实际变更

1. 新建 `changelog/` 目录及 [README.md](./README.md)，确立每次变更必须登记的规则、命名规范、类型标签、记录模板与索引表。
2. 更新 [../README.md](../README.md)，在文档目录中补充 `changelog/` 入口，并添加强制留痕提醒。
3. **未改动 `01`~`04` 正文**：本次仅做评审归档，所有修订建议待用户确认后再在下一条变更记录（`20261230-02-...`）中统一落盘。

---

## 三、首轮全面评审发现的问题清单（共 15 项）

> 以下结论基于逐文档静态审阅，以及在本机 **Blender 5.3.0** 中对 glTF 导出器（`io_scene_gltf2`）、Curve 评估网格、Curve 倾角与 Action API 的实测验证。

### P0：必现 Bug / 管线报错（6 项）

| 编号 | 涉及文档与章节 | 问题描述 | 建议修复方案 |
| :--- | :--- | :--- | :--- |
| **P0-1** | `02` §2.2、`03` §3.2 | **车辆偏航角 `yawOffset` 与压弯倾角 `leanAngle` 符号均反向**。在 `makeBasis(-R, U, T)` 右手 Y-Up 局部坐标系下，车头为 `+Z`、`+X` 为车手左侧、`-X` 为车手右侧。右转（`vd > 0`、`steer > 0`）时，绕 `+Y` 正旋转会把车头 `+Z` 转往 `+X`（左），绕 `+Z` 负旋转会把车顶 `+Y` 倾往 `+X`（左），与预期完全相反。同时 `03` §3.2 未明确 `Fork_Handlebar` 导出到 Three.js 后的旋转轴与符号。 | 修正 `02` §2.2 为 `yawOffset = -atan2(vd, max(v, 2))`、`leanAngle = clamp(+steer * speedFactor * 22°, -26°, 26°)`；在 `03` §3.2 与 `04` 中明确导出到 Three.js 后 `Fork_Handlebar` 绕局部 **`Y` 轴**旋转且 `rotation.y = -steer * maxForkAngle`，车轮前进绕局部 **`+X` 正向** `+Δs / wheelRadius`。 |
| **P0-2** | `04` §5.2、`03` §4.1 | **Blender 5.3.0 曲线采样方案不可行，且未锁定 `twist_mode='Z_UP'`**。本机实测 `evaluated_get(depsgraph).to_mesh()` 对 Curve 仅输出 `.edge_verts` / `.corner_vert` / `.corner_edge` / `position` 属性，**丢失 `radius` 与 `tilt`**；且 Blender 3D Curve 默认 `twist_mode='MINIMUM'` 会导致闭合赛道首尾接缝处扭转。 | 强制并校验 `curve.twist_mode = 'Z_UP'`；限定样条类型为 `BEZIER` / `POLY`，直接读取控制点并用 `mathutils.geometry.interpolate_bezier` 同步插值位置、`radius` 与 `tilt`。固化本机实测（`tilt=+30°`、前向 `-Y` 时局部右点升至 `Z=+0.5`）验证的右手倾角公式：$\vec{R}_0=\text{normalize}(\vec{T}\times\vec{U}_0),\,\vec{U}_{\text{flat}}=\vec{R}_0\times\vec{T},\,\vec{R}=\cos(\text{tilt})\vec{R}_0-\sin(\text{tilt})\vec{U}_{\text{flat}},\,\vec{U}=\sin(\text{tilt})\vec{R}_0+\cos(\text{tilt})\vec{U}_{\text{flat}}$。 |
| **P0-3** | `04` §5.3 | **样条等距步长尾段接缝跳变**。当 `totalLength` 不是 `sampleStep = 2.0` 的整数倍时，末段 `[N-1 → 0]` 实际弧长小于 `2.0`，运行时仍按固定 `sampleStep` 查表线性插值会导致每圈经过终点线瞬间位置与切线跳变。 | 导出时改为均匀整除步长：`N = round(totalLength / targetStep)`、`sampleStep = totalLength / N`，保证 `N` 段等长闭合（`s[N-1] + sampleStep == totalLength`）。 |
| **P0-4** | `04` §7、`03` §2.1、`02` §4.1 | **`gltf-transform` 语法错误、色板串色与离线解码器缺失**。① `@gltf-transform/cli` 的 `webp` 命令不支持 `--resize 1024 1024`（缩放需单独用 `resize --width 1024 --height 1024` 或改用 `optimize`）；② `256×256` 共享色板 `palette_main.png` 仅数 KB，有损 WebP 4:2:0 压缩与 mipmap/线性采样会导致相邻色块串色；③ `02` 未明确客户端本地离线打包 `MeshoptDecoder`（局域网场景不能依赖 CDN）。 | 将命令修正为链式 `resize` + `webp` + `meshopt` 或 `gltf-transform optimize input.glb output.glb --compress meshopt --texture-compress webp --texture-size 1024`；对 `palette_main.png` 保留无损 PNG（或关闭对该贴图的有损转换）、明确色块边距与 `NearestFilter`/禁 mipmap；在 `02` 明确通过 `three/examples/jsm/libs/meshopt_decoder.module.js` 本地随包分发解码器。 |
| **P0-5** | `04` §4.2、§8 | **Blender 5.3 动画 API 变更与骨骼导出风险**。本机实测 Blender 5.3.0 的 `Action` 已使用 Slotted/Layered Actions（无旧版 `action.fcurves` 属性）；同时 `export_scene.gltf` 代码示例中漏配 `export_rest_position_armature=True`（默认为 `False`，当前帧姿态会污染 Rest Pose）与 `export_def_bones=True`（易将 IK/控制骨一起导出导致超 24 骨预算），且未强调导出前切回 `OBJECT` 模式。 | 脚本读取动画时长优先取 NLA Strip `frame_end - frame_start`（新建动作适配 Blender 5.3 Layered/Slotted Actions 或 `fcurve_ensure_for_datablock`）；导出参数补齐 `export_rest_position_armature=True`、`export_def_bones=True`（并规范变形骨标记），导出脚本入口统一强制切换 `OBJECT` 模式。 |
| **P0-6** | `03` §3.2 | **`Mount_Hat` 父级定义自相矛盾**。节点树中 `Mount_Hat` 位于 `Bike_Root` 直系子节点下，但右侧注释却写“挂在骑手头部骨骼或 `Bike_Root` 预留位”。若挂在 `Bike_Root`，执行 `Pedal_Sprint`（站姿摇车）、`Aero_Tuck`（俯身）、`Celebrate`（欢呼）时头饰将悬空脱离头盔。 | 强制要求 `Mount_Hat` 以 Bone Parent 方式挂到 `Rider_Armature` 的 `Head` 骨骼下，并在 `validator.py` 中增加该父级约束校验。 |

### P1：架构 / 平台 / 联机高危隐患（6 项）

| 编号 | 涉及文档与章节 | 问题描述 | 建议修复方案 |
| :--- | :--- | :--- | :--- |
| **P1-1** | `02` §3.1、§4.3、`01` §4.3 | **非 HTTPS 局域网与移动端平台限制未处理**。① `http://192.168.x.x` 属非安全上下文，`navigator.wakeLock` 不可用；② iOS 微信内置浏览器扫码后常锁死竖屏且体验受限；③ `env(safe-area-inset-*)` 若未在 `index.html` 配置 `viewport-fit=cover` 则始终为 `0`；④ macOS 常见 TUN/代理虚拟网卡（如 `198.18.*`、`utun*`、`bridge*`），简单过滤回环仍可能选错局域网 IP，且路由器开启 AP 隔离会阻断互通。 | `wakeLock` 标明为可选增强（仅安全上下文生效，或提供可选自签/mkcert 本地 HTTPS）；增加 `MicroMessenger` UA 检测引导跳转 Safari/系统浏览器；明确 `viewport-fit=cover`；IP 选择采用私有网段白名单（优先 `en0`/物理局域网）+ `--host` 覆盖参数，并在终端/排障提示 AP 隔离。 |
| **P1-2** | `02` §3.2~3.3 | **客户端与服务端时钟未同步**。`race_countdown.startAtServerTime` 与 `snapshot.serverTime` 若直接与手机本地 `Date.now()` 比较，不同设备数秒的时钟偏差会导致倒计时错位与弹射起步判定失真。 | 协议中增加 `ping/pong`（测量 RTT 与 `clockOffset`），并在 `race_countdown` 中同步携带相对字段 `countdownMs`，客户端统一以校正后的服务端时钟渲染倒计时与插值时间戳。 |
| **P1-3** | `02` §4.1、`03` §3.2 | **手机端 Draw Call 预算 `≤ 40` 与资产拆分方案数学冲突**。按当前车辆层级（`Frame_Body` 含 `MAT_TeamColor`+`MAT_Palette` 计 2 DC、前后轮 2 DC、牙盘 1 DC、`Rider_Mesh` 双材质 2 DC、头饰 1 DC、车底影 1 DC），单车约 7~9 DC，8 车即达 56~72 DC，叠加赛道静态网格与多类 `InstancedMesh` 装饰，实际整帧约 80~95 DC；且不同 `.glb` 各自内嵌的 `palette_main.png` 在 Three.js 加载后不会自动合并为同一材质实例。 | 在客户端 `AssetManager` 中按材质名去重并共享 `MAT_Palette` 单例、合并静态赛道网格，并将手机端预算调整为可落地红线（如 **Medium/Low `≤ 90 DC`**，或明确采用单材质顶点色/UV 查表染色以压回 `≤ 40 DC`）。 |
| **P1-4** | `01` §1.1、`02` §2.1、`04` §5.3 | **`Off-road` 路肩减速与 `d ∈ [-halfWidth, +halfWidth]` 硬钳制矛盾**。单一 `width` 字段无法同时表示“柏油路面边缘”（进入开始减速）与“护栏硬墙边界”（物理钳制不可越界）。 | 将样条宽度数据拆分为 `roadWidth`（柏油可全速行驶宽）与 `shoulderWidth`（单侧路肩/草地宽，硬边界为 `±(roadWidth / 2 + shoulderWidth)`），或补齐 `offroadMargin` 字段。 |
| **P1-5** | `03` §4.4、`04` §5.3 | **`JUMP_RAMP` 缺坡高 `height` 且触发区 `s` 锚点未定义**。缺少坡高时车辆驶上跳台前半段逻辑高度仍为 `h=0`，会直接穿模穿过跳台网格再在末端弹起；同时未定义触发区 `s` 是中心还是起点，易导致前后端判定偏移半个触发长度。 | 为 `JUMP_RAMP` 增补 `height`（斜坡抬升高度）自定义属性与 JSON 字段，并统一约定所有区域触发器（`BOOST_PAD`、`JUMP_RAMP`、`CROSSWIND_ZONE`）以 `s` 为**几何中心**，判定区间为 `[s - length/2, s + length/2]`（考虑首尾环绕取模）。 |
| **P1-6** | `01` §3、`02` §2.1/§3.3/§4.3 | **对局状态机与同步协议存在多处缺口**。① 缺少 8 人错位发车格（Start Grid）布局与 `lap = 0` 首次过线语义；② 缺少依据 `CHECKPOINT.order` 验证有效圈数的防逆行/防切弯状态机；③ `C2SMessage` 缺 `reconnect`、`ping`、`rematch`/`return_to_lobby`、`select_vehicle` 等消息；④ 缺房主断线转移策略及 AI 托管 10 秒超时后的处理定义；⑤ `PlayerInput.useItem: boolean` 为边沿布尔值，在弱网丢包或帧率差异下易漏触发或重复触发。 | 补充发车格 `(s0, d0)`、`lap` 从 `0`（发车线前）起算及检查点位掩码校验规则；补齐缺失信令类型与房主转移/超时离房策略；将 `useItem` 改为独立可靠控制消息或递增序号 `itemUseSeq`（服务端去重消费）。 |

### P2：操控闭环、细节约束与跨文档一致性（3 项）

| 编号 | 涉及文档与章节 | 问题描述 | 建议修复方案 |
| :--- | :--- | :--- | :--- |
| **P2-1** | `01` §1.2、§2.1、`01` §4.1~4.3 | **部分操控玩法未闭环**。① §1.2 提到“腾空时按键摆姿可触发完美落地额外 `+15`”，但未分配按键与输入字段；② §2.1 `traffic_cone` 写“向前滚出（或向后投放）”，但 `PlayerInput` 和手机端均无方向修饰键或向后投放入口。 | 明确“腾空摆姿”直接复用 `boost` 按键（空中按住/点按触发）；明确 `traffic_cone` 交互规则（简化为仅向前投放，或在 PC 增加 `S+道具` / 明确手机端对应操作）。 |
| **P2-2** | `02` §2.3、`03` §4.1、`04` §5.2 | **弯道内线优势与最小曲率半径约束缺失**。仅用 `ds = v * dt` 积分弧长时，外道与内道前进速度换算的 `s` 增量完全相同，切内线没有距离优势；同时 `03`/`04` 未约束赛道最小弯道曲率半径，过急弯道会导致路面内侧自交折叠。 | 在动力学中可选加入温和曲率修正 `ds = v * dt / (1 + κ * d)`（需限定分母下界如 `>= 0.6` 并同步说明 `κ` 符号约定）；在 `03`/`04` 增加最小弯道半径规范与校验：`R >= maxHalfWidth + shoulderWidth + 2m`。 |
| **P2-3** | `03`、`04` 多处 | **跨文档命名与 `validator.py` 校验漏项**。① 脚本名冲突：`04` §1 写 `optimize-assets.mjs` vs §7 写 `build-assets.mjs`；② 原始与运行清单文件名转换未明示（`vehicle_manifest.json` → `manifest.json`、`track_meta.json` → `meta.json`），且缺 `assets_catalog.json` 总索引；③ 属性命名不一致：`03` `launch_vy` / `group_id` vs `04` `launchVy` / `id`，`04` 示例缺 `CROSSWIND_ZONE` 与 `width` 字段说明；④ 装饰 ID 不一致：`03` §4.3 `lamp_modern` / `spectator_group` vs `03` §5 & `04` §5.3 `lamp_post` / `spectator_stand`；⑤ `validator.py` 漏检 `Mount_Hat`、`Mount_FX_Boost`、骨骼数 `≤ 24`、轮胎贴地 `Z ≈ 0` 与圆度、`TRACK_INSTANCES` 负缩放；⑥ `vehicle_manifest.json` 中 `crankCenter` 与 `baseSpeedRef` 未说明写入/来源规则；⑦ `export_prop.py` 未按 `03` §5 类别分级面数上限（头饰 400 / 道具 500 / 装饰 800）及 `item_box` 居中例外。 | 统一脚本名为 `scripts/build-assets.mjs`，补充资产重命名映射与 `assets_catalog.json` 索引规范；统一自定义属性→JSON 字段映射表（含 `CROSSWIND_ZONE`）与示例装饰 ID；补齐 `validator.py` 遗漏校验项、清单字段来源与 `export_prop.py` 按类别校验逻辑。 |

---

## 四、影响范围与兼容性

- **当前无运行时代码受影响**：仓库尚处于 Phase 0 文档阶段（仅包含设计文档与 MCP 配置）。
- **后续落地前置关系**：在开始编写 `blender/scripts/` 与 `packages/shared/` 前，建议优先拍板修复全部 **P0** 与 **P1** 项，避免按有缺陷的契约开发后返工。

---

## 五、待办 / 待确认项

- [ ] 确认是否按上述建议修订 `01`~`04` 文档（并新增 `20261230-02-...` 变更记录留痕）。
- [ ] 确认以下 4 项设计取舍：
  1. **手机端 Draw Call 红线**：放宽为 `≤ 90 DC`（保留当前双材质拆分，客户端共享色板单例），还是重构为单材质着色以守住 `≤ 40 DC`？
  2. **局域网 HTTPS 策略**：默认纯 HTTP 并将 `wakeLock` 降级为可选能力，还是同时提供可选本地 HTTPS 脚本？
  3. **操控简化**：腾空摆姿是否复用 `boost` 键？`traffic_cone` 是否简化为仅向前投放（或支持 `S/刹车 + 道具` 向后）？
  4. **曲率内线修正**：是否在首期街机公式中加入 `ds = v * dt / (1 + κ * d)`？
