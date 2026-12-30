# 02 — 系统架构、局域网联机与移动端性能预算

## 1. Monorepo 项目结构

采用 **pnpm workspace + TypeScript** 管理，核心原则是**运动学与赛道数学前后端共享（`packages/shared`）**，保证服务端权威模拟与客户端本地预测 100% 行为一致。

```text
cycle-racing/
├── blender/                          # Blender 源工程与导出自动化（详见 03/04 文档）
│   ├── vehicles/                     # 自行车 + 骑手 .blend
│   ├── tracks/                       # 各赛道 .blend
│   ├── props/                        # 道具与通用装饰 .blend
│   ├── palettes/                     # 公共色板纹理（palette_main.png）
│   └── scripts/                      # export_vehicle.py / export_track.py / validator.py
├── packages/
│   ├── shared/                       # 前后端共享代码（零 DOM/Node 依赖）
│   │   ├── src/track/                # 赛道样条查询、Frenet 标架插值、触发器判定
│   │   ├── src/physics/              # 街机自行车动力学、尾流/冲刺/碰撞/橡皮筋公式
│   │   └── src/protocol/             # WebSocket 消息类型、房间状态与常量
│   ├── server/                       # Node.js 局域网服务端
│   │   ├── src/room/                 # 房间状态机、发车/圈数/道具/结算逻辑
│   │   ├── src/ai/                   # AI 车手决策（走线、抢道具、吸尾流）
│   │   └── src/http/                 # 托管 client 构建产物 + LAN IP/二维码接口
│   └── client/                       # Vite + Three.js 前端
│       ├── public/assets/            # 经压缩后的 .glb 与 manifest.json
│       ├── src/engine/               # Three.js 场景、相机、InstancedMesh、动画混合器
│       ├── src/net/                  # WebSocket 客户端、本地预测与远端快照插值
│       ├── src/input/                # PC 键盘 + 手机触屏 + 手柄统一输入适配
│       ├── src/audio/                # Web Audio 合成与音效池
│       └── src/ui/                   # 大厅、HUD、手机虚拟按键、结算榜
├── scripts/                          # 资产后处理流水线（gltf-transform 压缩与同步）
├── docs/                             # 设计文档与任务方案
└── package.json
```

---

## 2. 赛道坐标系与街机动力学模型

为避免 3D 刚体双轮物理翻车、调参难与手机算力瓶颈，游戏逻辑完全运行在**赛道曲线坐标系 `(s, d, h)`** 中，由 `track_meta.json` 驱动：

### 2.1 状态坐标定义
每辆车在逻辑层仅需维护以下核心变量：
- `s`（米）：沿赛道闭合样条中心线的弧长进度（范围 `[0, trackLength)`，过 `trackLength` 时 `lap++`）。
- `d`（米）：相对赛道中心线的横向偏移（`0` 为中心，负为左、正为右，边界钳制在 `[-halfWidth, +halfWidth]`）。
- `h`（米）：相对当前路面的垂直腾空高度（平路为 `0`，经过跳台或受击弹跳时由抛物线重力 `g` 控制，支持空中特技）。
- `v`（m/s）：沿赛道前进速度；`vy`（m/s）：垂直腾空速度；`vd`（m/s）：横向变道速度。
- `boostEnergy`（0~100）、`posture`（`sit | sprint | tuck | air | spin | celebrate`）、`heldItem`、`shieldTimer`、`spinTimer`。

### 2.2 世界坐标还原（逻辑 → Three.js 渲染）
给定 `(s, d, h)`，通过二分/等距索引查表并在相邻两个样条采样点间线性插值，得到：
- 中心点 $\vec{P}(s)$、切线 $\vec{T}(s)$、路面右向量 $\vec{R}(s)$、路面法向 $\vec{U}(s)$
- 车辆世界坐标：
  $$\vec{W} = \vec{P}(s) + d \cdot \vec{R}(s) + h \cdot \vec{U}(s)$$
- 车身姿态：在右手 Y-Up（车头朝 `+Z`）坐标系中，车手右侧为 $\vec{R} = \vec{T} \times \vec{U}$、局部 `+X` 为车手左侧 $-\vec{R}$，因此以正交右手基 $(-\vec{R}, \vec{U}, \vec{T})$（`makeBasis(-R, U, T)`，$\det = +1$ 无镜像翻转）构建基础朝向，再叠加：
  - **横向转向偏航角** `yawOffset = atan2(vd, max(v, 2))`
  - **街机压弯倾角** `leanAngle = clamp(-steer * speedFactor * 22°, -26°, 26°)`（纯视觉插值，手感极其跟手）
  - **车轮与踏频联动**：
    - 车轮每帧旋转角度 $\Delta\theta = \Delta s / \text{wheelRadius}$（`wheelRadius` 从导出清单自动读取，彻底杜绝打滑）
    - 骑手动画播放倍率 `action.timeScale = clamp(v / baseSpeed, 0.35, 2.2)`

### 2.3 速度与博弈核心公式（30Hz 固定步长 `dt = 1/30`）
每帧按顺序计算：
1. **目标极速**：基础极速（如 `16 m/s ≈ 57 km/h` 街机感速度）× 坡度修正（上坡降、下坡增）× 路肩草地修正 × 尾流加成（`+15%`）× 氮气冲刺加成（`+38%`）× 橡皮筋修正（`±6%`）。
2. **加速/减速阻尼**：受击打滑（`spinTimer > 0`）时强阻力减速并锁定转向；加速带（`BOOST_PAD`）瞬间赋予固定冲刺速度和 1.2 秒高极速窗口。
3. **车与车轻量碰撞**：当两车 `|Δs| < 1.9m` 且 `|Δd| < 0.75m` 且 `|Δh| < 1.2m` 时，施加柔和横向弹开冲量，防止穿模的同时保留“卡位挤开对手”的聚会趣味，绝不出现物理鬼畜飞天。

---

## 3. 局域网联机与同步架构

### 3.1 零配置一键开房流程
房主在终端执行 `pnpm start`（或打包好的单命令）：
1. Node.js 进程遍历 `os.networkInterfaces()` 自动识别局域网 IPv4（如 `192.168.1.25`，优先 Wi-Fi/以太网，过滤回环与虚拟网卡）。
2. 同端口（默认 `:3000`）同时承载：
   - **HTTP 静态服务**：下发 `client/dist` 网页端与压缩后的 3D 资源。
   - **WebSocket 服务**（`/ws`）：房间通信与游戏同步。
   - **房主快捷页**：终端打印 ASCII 二维码 + 大厅界面显示高清二维码，手机微信/系统相机扫码即可在浏览器打开进入。

### 3.2 同步模型：服务端权威 + 客户端预测 + 远端插值
- **服务端步进频率**：`30Hz` 固定 tick（`33.33ms`），运行全房间玩家 + AI 车手的动力学与道具判定。
- **快照广播频率**：`20Hz`（每 `50ms` 下发一次紧凑快照；局域网带宽充裕，也可直接 `30Hz`）。
- **本地玩家（零延迟手感）**：客户端每帧保存未确认的 `PlayerInput` 队列，立即用 `packages/shared` 同一套物理函数预测本地位置；收到服务端快照后，对比 `lastProcessedSeq`：
  - 偏差 `< 0.15m`：忽略；
  - 偏差 `0.15m ~ 2.0m`：指数平滑拉回（无感纠偏）；
  - 偏差 `> 2.0m`（如刚被道具击中或网络抖动）：快速插值校准。
- **远端玩家与 AI**：维护 `80ms`（约 2~3 个快照）的历史缓冲区，按渲染时间戳在两帧快照间对 `(s, d, h, v, steer)` 做线性/Hermite 插值，再还原为 3D 世界坐标——即使 Wi-Fi 偶发丢包也能丝滑贴合弯道（在 `(s, d)` 空间插值不会像在 `(x, y, z)` 插值那样抄弯切进护栏！）。

### 3.3 WebSocket 核心协议概览
采用 JSON 控制信令（大厅/房间事件）+ 紧凑数组/二进制帧（高频竞速快照），首期统一轻量 JSON 即可满足 12 人局 < 25 KB/s：

```ts
// Client -> Server
type C2SMessage =
  | { type: 'join'; name: string; color: string; hatId: string; device: 'pc' | 'mobile' }
  | { type: 'ready'; ready: boolean }
  | { type: 'room_config'; trackId: string; laps: number; itemsEnabled: boolean; aiCount: number; rubberBand: boolean }
  | { type: 'start_race' }
  | { type: 'input'; data: PlayerInput };

// Server -> Client
type S2CMessage =
  | { type: 'welcome'; playerId: string; room: RoomState; lanUrl: string }
  | { type: 'room_update'; room: RoomState }
  | { type: 'race_countdown'; startAtServerTime: number; trackId: string; seed: number }
  | { type: 'snapshot'; tick: number; serverTime: number; racers: RacerSnapshot[]; worldItems: WorldHazard[]; itemBoxes: BoxState[] }
  | { type: 'event'; kind: 'item_pickup' | 'item_hit' | 'boost_pad' | 'lap_complete' | 'finish'; payload: Record<string, unknown> }
  | { type: 'race_result'; rankings: RaceResultRow[]; awards: PartyAward[] };
```

---

## 4. 手机浏览器性能红线与渲染策略

因为明确要求**手机浏览器直接开玩**，必须在架构阶段锁死性能预算，否则 iPhone/中端安卓很容易掉帧发烫：

### 4.1 硬性预算指标

| 指标 | 手机端预算上限 | 实现手段 |
| :--- | :--- | :--- |
| **同屏总三角面数** | **≤ 120,000 tris** | 8 辆车 × 6,500 面 ≈ 52k + 赛道主体 ≤ 40k + 实例化装饰 ≤ 28k |
| **每帧 Draw Call** | **≤ 40 次** | 共享单张色板贴图 + 环境装饰全用 `InstancedMesh` + 合并静态赛道网格 |
| **单局资源下载体积** | **≤ 10 MB**（局域网 < 1 秒加载） | `gltf-transform`（Meshopt 压缩 + WebP 纹理），贴图分辨率限制 ≤ 1024px |
| **渲染像素比（DPR）** | 手机上限 `1.5` / PC 上限 `2.0` | `renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1.5 : 2))` |
| **实时阴影** | 手机默认 **Fake Blob Shadow（车底圆影贴片）** | 省掉整套 ShadowMap Pass；PC 端开启 `1024×1024` 单方向光软阴影 |
| **后处理（Post-processing）** | 手机默认关闭 Bloom/SSAO | 用屏幕 CSS 速度线 + 颜色光晕贴片实现街机速度感，零额外 GPU 开销 |

### 4.2 移动端自动画质分层
进入游戏时根据 UA + `hardwareConcurrency` + 前 3 秒实测 FPS 自动选择档位（玩家可在设置面板手动切）：
- **High（PC 默认）**：抗锯齿开、实时方向光阴影、完整装饰密度、`DPR <= 2.0`
- **Medium（旗舰手机默认）**：抗锯齿开、车底假阴影、完整装饰、`DPR <= 1.5`
- **Low（老旧手机降级）**：关闭抗锯齿、车底假阴影、远距装饰剔除减半、`DPR = 1.0`

### 4.3 防休眠与断线重连
- 对局中调用 **Screen Wake Lock API**（支持的浏览器）防止手机长时间只按边缘键被系统误判熄屏。
- 手机切后台回切或 Wi-Fi 闪断时，通过 `sessionStorage` 保留 `playerId` 自动重连回当前房间继续比赛（断线期间由服务端 AI 临时托管 10 秒）。
