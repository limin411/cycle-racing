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
│       └── src/ui/                   # 零框架原生 TypeScript + HTML/CSS（大厅、HUD、手机虚拟按键、结算榜）
├── scripts/                          # 资产后处理流水线（gltf-transform 压缩与同步）
├── docs/                             # 设计文档与任务方案
└── package.json
```

---

## 2. 赛道坐标系与街机动力学模型

为避免 3D 刚体双轮物理翻车、调参难与手机算力瓶颈，游戏逻辑完全运行在**赛道曲线坐标系 `(s, d, h)`** 中，由 `track_meta.json` 驱动：

### 2.1 状态坐标定义
每辆车在逻辑层仅需维护以下核心变量：
- `s`（米）：沿赛道闭合样条中心线的弧长进度（范围 `[0, trackLength)`）。发车格采用 `4×2` 错位排布在起跑线后方（`s = totalLength - 2.5 / -5.5 / -8.5 / -11.5m`，`d` 分布于 `±0.55 * (roadWidth / 2)`），初始 `lap = 0`（发车首次正向跨过 `s = 0` 进入第 1 圈）；后续仅当按序经过全部 `CHECKPOINT`（`order = 1..K`）且正向跨越 `s = 0` 时才 `lap++`（防逆行回退误加圈与切弯作弊）。实时排名按 `lap * totalLength + s` 计算（未首次过线的发车段记为负偏移 `s - totalLength`），已冲线车手按 `finishTime` 固定名次。
- `d`（米）：相对赛道中心线的横向偏移（`0` 为中心，负为左、正为右）。`|d| > roadWidth / 2` 进入路肩/草地 Off-road 减速区（开氮气冲刺时无视），物理硬墙钳制在 `±(roadWidth / 2 + shoulderWidth)`。
- `h`（米）：相对当前路面的垂直腾空高度（平路为 `0`，经过跳台或受击弹跳时由抛物线重力 `g` 控制，支持空中特技）。
- `v`（m/s）：沿赛道前进速度；`vy`（m/s）：垂直腾空速度；`vd`（m/s）：横向变道速度。
- `boostEnergy`（0~100）、`posture`（`sit | sprint | tuck | air | spin | celebrate`）、`heldItem`、`shieldTimer`、`spinTimer`、`nextCheckpointOrder`、`lastItemUseSeq`。

### 2.2 世界坐标还原（逻辑 → Three.js 渲染）
给定 `(s, d, h)`，通过二分/等距索引查表并在相邻两个样条采样点间线性插值，得到：
- 中心点 $\vec{P}(s)$、切线 $\vec{T}(s)$、路面右向量 $\vec{R}(s)$、路面法向 $\vec{U}(s)$
- 车辆世界坐标：
  $$\vec{W} = \vec{P}(s) + d \cdot \vec{R}(s) + h \cdot \vec{U}(s)$$
- 车身姿态：在右手 Y-Up（车头朝 `+Z`）坐标系中，车手右侧为 $\vec{R} = \vec{T} \times \vec{U}$、局部 `+X` 为车手左侧 $-\vec{R}$，因此以正交右手基 $(-\vec{R}, \vec{U}, \vec{T})$（`makeBasis(-R, U, T)`，$\det = +1$ 无镜像翻转）构建基础朝向，再叠加：
  - **横向转向偏航角** `yawOffset = -atan2(vd, max(v, 2))`（局部 `+X` 为左侧，向右变道 `vd > 0` 须绕局部 `+Y` 负向偏航）
  - **街机压弯倾角** `leanAngle = clamp(+steer * speedFactor * degToRad(22), degToRad(-26), degToRad(26))`（绕局部 `+Z` 正向旋转使车顶 `+Y` 倾往 `-X` 右侧，纯视觉插值，手感跟手）
  - **前叉、车轮与踏频联动**：
    - 车轮每帧向前滚动：`wheel.rotation.x += Δs / wheelRadius`（绕局部 `+X` 正向，`wheelRadius` 从导出清单自动读取，彻底杜绝打滑）
    - 前叉转向：`fork.rotation.y = -steer * maxForkAngle`（Blender 局部 `Z` 轴导出到 Three.js 后变为局部 `Y` 轴，右转取负）
    - 骑手动画播放倍率 `action.timeScale = clamp(v / baseSpeed, 0.35, 2.2)`

### 2.3 速度与博弈核心公式（30Hz 固定步长 `dt = 1/30`）
每帧按顺序计算：
1. **目标极速**：基础极速（如 `16 m/s ≈ 57 km/h` 街机感速度）× 坡度修正（上坡降、下坡增）× 路肩草地修正（`|d| > roadWidth / 2` 且未冲刺时触发）× 尾流加成（`+15%`）× 氮气冲刺加成（`+38%`）× 橡皮筋修正（`±6%`）。
2. **曲率内线修正（Arc-Length 推进）**：沿赛道中心线弧长推进 `ds = (v * dt) / clamp(1 - curvature * d, 0.75, 1.25)`，其中有符号水平曲率 $\kappa = \frac{d\vec{T}}{ds} \cdot \vec{R}$（右弯为正、左弯为负，从 `track_meta.json` 插值读取），切内线真实缩短行驶距离、外道略长。
3. **加速/减速阻尼与跳台判定**：受击打滑（`spinTimer > 0`）时强阻力减速并锁定转向；所有区域触发器（`BOOST_PAD`、`JUMP_RAMP`、`CROSSWIND_ZONE`）统一以 `s` 为**几何中心**、区间 `[s - length / 2, s + length / 2]`（跨首尾按 `totalLength` 取模）。加速带瞬间赋予固定冲刺速度和 1.2 秒高极速窗口；驶上 `JUMP_RAMP` 期间按通过比例 $u \in [0, 1]$ 将逻辑路面抬升 `rampSurfaceH = u * height`，到达末端离地时赋予 `vy = launchVy`，避免车体先穿模穿过跳台网格再弹起。
4. **车与车轻量碰撞**：当两车 `|Δs| < 1.9m` 且 `|Δd| < 0.75m` 且 `|Δh| < 1.2m` 时，施加柔和横向弹开冲量，防止穿模的同时保留“卡位挤开对手”的聚会趣味，绝不出现物理鬼畜飞天。

### 2.4 默认街机物理常量表（`packages/shared/src/physics/constants.ts`）

| 常量名 | 默认值 | 单位 / 说明 |
| :--- | :--- | :--- |
| `TICK_RATE` | `30` | Hz（固定步长 `dt = 1 / 30`） |
| `BASE_MAX_SPEED` | `16.0` | m/s（约 `57.6 km/h` 基础极速） |
| `ACCEL_RATE` | `8.5` | m/s²（正常踩踏加速度） |
| `COAST_DECEL` | `3.2` | m/s²（松开油门滑行减速度） |
| `BRAKE_DECEL` | `14.0` | m/s²（刹车减速度） |
| `OFFROAD_SPEED_MULT` | `0.68` | 路肩/草地极速倍率（冲刺时无视） |
| `OFFROAD_DECEL` | `10.0` | m/s²（进入路肩额外阻力） |
| `SLOPE_ACCEL_FACTOR` | `9.0` | m/s²（坡度重力影响系数，乘以 `-slope`） |
| `SLOPE_MAX_SPEED_DELTA` | `0.25` | 坡度修正极速最大浮幅（`±25%`） |
| `STEER_MAX_LAT_SPEED` | `6.5` | m/s（满转向横向变道速度） |
| `STEER_RESPONSE` | `10.0` | 横向速度逼近目标的响应系数（1/s） |
| `GRAVITY` | `22.0` | m/s²（街机腾空重力） |
| `BOOST_SPEED_MULT` | `1.38` | 摇车冲刺极速倍率 |
| `BOOST_MIN_ENERGY` | `30` | 触发冲刺的最低氮气值（0~100） |
| `BOOST_DRAIN_PER_SEC` | `28` | 冲刺每秒消耗氮气 |
| `BOOST_PAD_DURATION` | `1.2` | 秒（加速带高极速窗口） |
| `BOOST_START_WINDOW_MS` | `1000` | ms（`GO!` 前弹射起步有效窗口） |
| `BOOST_START_BURST_SEC` | `1.5` | 秒（完美起步爆发时长） |
| `BOOST_START_STALL_SEC` | `0.5` | 秒（按早打滑停滞时长） |
| `COLLISION_DS` | `1.9` | m（纵向碰撞判定阈值） |
| `COLLISION_DD` | `0.75` | m（横向碰撞判定阈值） |
| `COLLISION_DH` | `1.2` | m（垂直碰撞判定阈值） |
| `COLLISION_PUSH_VD` | `4.5` | m/s（横向柔和弹开速度） |
| `FINISH_GRACE_SEC` | `15.0` | 秒（首名冲线后本局结束倒计时） |
| `DISCONNECT_TIMEOUT_SEC` | `10.0` | 秒（竞速中断线托管与房主迁移超时） |

---

## 3. 局域网联机与同步架构

### 3.1 零配置一键开房流程
房主在终端执行 `pnpm start`（或打包好的单命令）：
1. Node.js 进程监听 `0.0.0.0:3000`，默认运行在**纯 HTTP** 模式。遍历 `os.networkInterfaces()` 识别局域网 IPv4：优先选择 RFC1918 私有网段（`192.168.x.x` / `10.x.x.x` / `172.16-31.x.x`）的物理 Wi-Fi/以太网卡（如 macOS `en0`/`en1`、Linux `wlan0`/`eth0`），排除回环、`utun*`、`bridge*`、`docker*`、`awdl*` 及代理 TUN 网段（`198.18.0.0/15`）。支持 `--host` / `HOST` 环境变量手动指定，终端同时列出全部候选地址，并提醒关闭路由器「AP 隔离」与允许本机防火墙放行端口。
2. 同端口（默认 `:3000`）同时承载：
   - **HTTP 静态服务**：下发 `client/dist` 网页端与压缩后的 3D 资源。
   - **WebSocket 服务**（`/ws`）：房间通信与游戏同步。
   - **房主快捷页**：终端打印 ASCII 二维码 + 大厅界面显示高清二维码，手机系统相机/浏览器扫码即可进入（微信扫码打开后由前端检测 `MicroMessenger` UA 引导跳转 Safari/Chrome 等系统浏览器）。

### 3.2 同步模型：服务端权威 + 客户端预测 + 远端插值
- **服务端步进频率**：`30Hz` 固定 tick（`33.33ms`），运行全房间玩家 + AI 车手的动力学与道具判定。
- **快照广播频率**：`20Hz`（每 `50ms` 下发一次紧凑快照；局域网带宽充裕，也可直接 `30Hz`）。
- **本地玩家（零延迟手感）**：客户端每帧保存未确认的 `PlayerInput` 队列，立即用 `packages/shared` 同一套物理函数预测本地位置；收到服务端快照后，对比 `lastProcessedSeq`：
  - 偏差 `< 0.15m`：忽略；
  - 偏差 `0.15m ~ 2.0m`：指数平滑拉回（无感纠偏）；
  - 偏差 `> 2.0m`（如刚被道具击中或网络抖动）：快速插值校准。
- **时钟同步与 RTT 估算**：连接建立及对局期间周期性收发 `ping` / `pong`，客户端计算 `rtt` 与 `clockOffset = serverTime + rtt / 2 - Date.now()`；`race_countdown` 同时携带相对 `countdownMs` 与绝对 `startAtServerTime`。倒计时、弹射起步与远端插值时间轴统一使用校准后的服务端时间（严禁直接用手机本地 `Date.now()` 与 `serverTime` 相减）。
- **远端玩家与 AI**：维护 `80ms`（约 2~3 个快照）的历史缓冲区，按校准后的渲染时间戳在两帧快照间对 `(s, d, h, v, steer)` 做线性/Hermite 插值，再还原为 3D 世界坐标——即使 Wi-Fi 偶发丢包也能丝滑贴合弯道（在 `(s, d)` 空间插值不会像在 `(x, y, z)` 插值那样抄弯切进护栏！）。

### 3.3 WebSocket 核心协议概览
采用 JSON 控制信令（大厅/房间事件）+ 紧凑数组/二进制帧（高频竞速快照），首期统一轻量 JSON 即可满足 12 人局 < 25 KB/s：

```ts
export type RoomPhase = 'lobby' | 'countdown' | 'racing' | 'results';
export type PlayerRole = 'racer' | 'spectator';
export type Posture = 'sit' | 'sprint' | 'tuck' | 'air' | 'spin' | 'celebrate';
export type ItemId =
  | 'energy_drink'
  | 'banana_peel'
  | 'traffic_cone'
  | 'crosswind_gust'
  | 'aero_shield'
  | 'slipstream_magnet';

export type AiDifficulty = 'easy' | 'medium' | 'hard';

export interface RoomConfig {
  trackId: string;       // 默认 'sunny_seaside'；灰盒 'graybox_oval' 仅自动测试可见
  laps: number;          // 1 ~ 3
  itemsEnabled: boolean;
  fillToRacers: number;  // 0（关闭）或 4 / 6 / 8（自动补满目标总人数，默认 8；Phase 1 仅跑真人，Phase 2 接入 AI）
  rubberBand: boolean;
  aiDifficulty: AiDifficulty; // Phase 3：简单/中等/困难，默认 'medium'
}

export interface RoomPlayer {
  id: string;
  name: string;
  color: string;
  hatId: string;
  vehicleId: string;
  device: 'pc' | 'mobile';
  role: PlayerRole;       // 中途进房为 'spectator'，回大厅或 rematch 自动晋升为 'racer'
  isHost: boolean;
  isAi: boolean;
  ready: boolean;
  connected: boolean;
  disconnectedAt?: number;
}

export interface RoomState {
  phase: RoomPhase;
  config: RoomConfig;
  players: RoomPlayer[];
  activeTrackId: string;             // 当前正在进行/结算的赛道 ID
  raceStartedAtServerTime?: number;  // 当前局 GO! 时刻的服务端时间戳
  finishDeadlineServerTime?: number; // 首名冲线后的 15 秒关局截止时间
}

// Phase 2 字段（06 §3）为向后兼容的可选字段；服务端在所有快照中显式下发。
export interface RacerSnapshot {
  id: string;
  s: number;
  d: number;
  h: number;
  v: number;
  vy: number;
  vd: number;
  steer: number;
  lap: number;
  rank: number;
  nextCheckpointOrder: number;
  boostEnergy: number;
  posture: Posture;
  boosting: boolean;
  boostPadTimer: number;
  shieldTimer: number;
  spinTimer: number;
  stallTimer: number;
  startBurstTimer: number;
  heldItem: ItemId | null;
  pendingItem?: ItemId | null;
  itemRollEndsAtServerTime?: number | null;
  superSprintTimer?: number;
  drafting?: boolean;
  magnetTargetId?: string | null;
  magnetTimer?: number;
  crosswindTimer?: number;
  coneSlowTimer?: number;
  lastProcessedSeq: number;
  lastItemUseSeq: number;
  finished: boolean;
  finishTimeMs?: number;
  connected: boolean;
  isAi: boolean;
  maxSpeedSeen: number;
  airTimeTotal: number;
  offroadTimeTotal: number;
}

export interface WorldHazard {
  id: string;
  kind: 'banana_peel' | 'traffic_cone';
  ownerId: string;
  s: number;
  d: number;
  h: number;
  v: number;
  expiresAtServerTime: number;
}

export interface BoxState {
  id: string;
  active: boolean;
  respawnAtServerTime?: number;
}

export interface RaceResultRow {
  playerId: string;
  name: string;
  color: string;
  vehicleId: string;
  hatId: string;
  rank: number;
  finishTimeMs: number | null; // 未完赛为 null
  finished: boolean;
  disconnected: boolean;
  isAi: boolean;
  maxSpeedKmh: number;
  airTimeSec: number;
}

export interface PartyAward {
  id: string;
  title: string;
  description: string;
  playerId: string;
  playerName: string;
  valueLabel: string;
}

// Client -> Server
type C2SMessage =
  | { type: 'join'; name: string; color: string; hatId: string; device: 'pc' | 'mobile' }
  | { type: 'reconnect'; playerId: string; reconnectToken: string }
  | { type: 'ping'; clientTime: number }
  | { type: 'select_vehicle'; vehicleId: string }
  | { type: 'ready'; ready: boolean }
  | { type: 'room_config'; trackId: string; laps: number; itemsEnabled: boolean; fillToRacers: number; rubberBand: boolean; aiDifficulty?: AiDifficulty }
  | { type: 'start_race' }
  | { type: 'rematch' }
  | { type: 'return_to_lobby' }
  | { type: 'input'; data: PlayerInput };

// Server -> Client
type S2CMessage =
  | {
      type: 'welcome';
      playerId: string;
      reconnectToken: string;
      isHost: boolean;
      role: PlayerRole;          // 若中途进房则为 'spectator'
      room: RoomState;
      lanUrl: string;
      serverTime: number;
    }
  | { type: 'error'; code: string; message: string }
  | { type: 'pong'; clientTime: number; serverTime: number }
  | { type: 'room_update'; room: RoomState }
  | { type: 'race_countdown'; startAtServerTime: number; countdownMs: number; trackId: string; seed: number }
  | { type: 'snapshot'; tick: number; serverTime: number; racers: RacerSnapshot[]; worldItems: WorldHazard[]; itemBoxes: BoxState[] }
  | {
      type: 'event';
      kind:
        | 'item_pickup'
        | 'item_hit'
        | 'boost_pad'
        | 'lap_complete'
        | 'finish'
        | 'boost_start'
        | 'boost_stall'
        | 'item_roll_start'
        | 'item_roll_ready'
        | 'item_use'
        | 'shield_break'
        | 'item_expire';
      payload: Record<string, unknown>;
    }
  | { type: 'race_result'; rankings: RaceResultRow[]; awards: PartyAward[] };
```

> **中途进房观战流转**：当 `room.phase !== 'lobby'` 时收到 `join`，服务端分配 `role: 'spectator'` 并返回当前 `room.activeTrackId`，随后照常推送 `snapshot` 与 `race_result`；客户端进入实时 3D 观战（支持一键切换观战目标），在服务端处理 `return_to_lobby` 或 `rematch` 时自动将所有在线 `spectator` 晋升为 `racer`。

> **Phase 3 协议/资产扩展（见 07）**：`RoomConfig.aiDifficulty`（C2S 可选，旧客户端省略时保留当前房间值）；`TrackMeta` 增加可选 `hiddenInLobby`（灰盒测试道置 true），`catalog.json` 的 `vehicles/tracks` 条目支持可选 `hidden: true`（大厅过滤灰盒车/灰盒道）；`TrackMeta.skyPreset` 支持 `sunny_day` 与 `neon_night`，由客户端 `resolveSkyPreset()` 切换天空/灯光/雾；默认赛道 `sunny_seaside`，默认车辆 `road_bike`。

---

## 4. 手机浏览器性能红线与渲染策略

因为明确要求**手机浏览器直接开玩**，必须在架构阶段锁死性能预算，否则 iPhone/中端安卓很容易掉帧发烫：

### 4.1 硬性预算指标

| 指标 | 手机端预算上限 | 实现手段 |
| :--- | :--- | :--- |
| **同屏总三角面数** | **≤ 300,000 tris**（2027-01-01 视觉整体升级后放宽；2026-12-31 曾放宽至 200,000） | 8 辆车 × ≤10,000 面 ≈ 80k + 赛道主体 ≤ 70k + 实例化装饰与道具 ≤ 50k + 实时阴影/环境 Pass 余量；实测 PC 高画质 8 人局约 21.6~23.3 万面（含阴影 Pass） |
| **每帧 Draw Call** | **≤ 200 次**（2027-01-01 视觉整体升级后放宽；含实时阴影 Pass） | 8 辆车（`MAT_Palette` + `MAT_TeamColor` + `MAT_TeamFabric` 三材质拆分，每辆 9 个 primitive + 车底影/头饰）≈ 76~88 DC + 合并后静态赛道 ≤ 6 DC + `InstancedMesh` 装饰与道具 ≈ 20~40 DC + 阴影 Pass；客户端 `AssetManager` 将各 `.glb` 的 `MAT_Palette` 替换为全局唯一 PBR 材质（色板 NearestFilter + 16×16 ORM 数据贴图 + 世界坐标程序化细节），并通过 `gltf-transform join` 合并静态赛道网格 |
| **单局资源下载体积** | **≤ 10 MB**（局域网 < 1 秒加载） | `gltf-transform`（Meshopt 压缩 + 非色板贴图 WebP 压缩），贴图分辨率限制 ≤ 1024px；色板贴图保留无损 PNG，**不新增外部贴图**（PBR 参数/细节由客户端运行时生成） |
| **渲染像素比（DPR）** | 手机上限 `1.5` / PC 上限 `2.0`；手机实测 FPS < 42 时自动降低，最低 `0.8` | `adaptiveQuality.ts` 每 2 秒根据 `renderer.getPixelRatio()` 与平滑 FPS 调整：`<42` 降 0.15、`>54` 升 0.08，置于 `[0.8, cap]`；死区 `42~54` 保持 |
| **实时阴影** | 手机默认**中档开启** `1024×1024` PCFSoft 软阴影；PC 高画质 `2048×2048`；Low 档保留车底假阴影 | 主方向光阴影随聚焦车手移动，中/高档载具、头饰与装饰实例均投影；Low 档关闭真实阴影与程序化细节噪声 |
| **光照与后期** | 手机/PC 均启用 **Neutral（Khronos PBR Neutral）色调映射**、**PMREM 天空环境反射 IBL**、4 段渐变天空（霓虹夜含星点）；不启用 Bloom/SSAO | 以低成本保留色彩饱和度与金属/水面反光；暖阳主光 + 冷补光 + 半球光；水面涟漪/沥青颗粒等细节在统一色板着色器内程序化生成；屏幕速度线仍由 CSS 实现 |

> **离线局域网零 CDN 约束**：客户端必须通过 Vite 本地随包打包 Three.js 与 **`MeshoptDecoder`**（`three/examples/jsm/libs/meshopt_decoder.module.js`），并在加载资产前调用 `gltfLoader.setMeshoptDecoder(MeshoptDecoder)`；严禁在局域网环境引用任何外部 CDN 脚本、字体或 WASM 解码器。

### 4.2 移动端自动画质分层
进入游戏时根据 UA 自动选择档位（玩家可在设置面板手动切）：
- **High（PC 默认）**：抗锯齿开、`2048×2048` 实时方向光阴影、完整装饰密度与程序化细节、`DPR <= 2.0`
- **Medium（手机默认，自动检测统一进入）**：抗锯齿开、`1024×1024` 实时方向光阴影、完整装饰与程序化细节、`DPR <= 1.5`；实测 FPS < 42 时 `adaptiveQuality.ts` 自动下调像素比（最低 0.8）保帧率
- **Low（低端手机 / 手动降级）**：关闭抗锯齿、真实阴影与程序化细节噪声（保留色板 PBR 参数、发光与天空），使用车底假阴影、`DPR = 1.0`

### 4.3 防休眠、断线重连与房主迁移
- **纯 HTTP 局域网下的防休眠策略**：默认运行于纯 HTTP（`http://<lan-ip>:3000`，非 Secure Context），`navigator.wakeLock` 在该环境下不可用；代码仅将其作为可选渐进增强（`if (window.isSecureContext && 'wakeLock' in navigator)` 并包裹 `try/catch`），日常依赖玩家持续触控输入自然保活屏幕。
- **断线重连与 10 秒超时闭环**：客户端通过 `sessionStorage` 保留 `playerId` 与 `reconnectToken` 自动发送 `reconnect` 消息。竞速中断线由服务端 AI 临时托管 10 秒；10 秒内回连则无缝归还控制权，超过 10 秒仍未回连则由 AI 代跑完本局（不破坏名次与比赛推进），结算行标记为断线并在返回大厅时自动释放席位。
- **房主断线转移**：大厅内房主断线立即顺延、竞速中超时 10 秒后，服务端自动将房主权移交给房间内最早加入的在线真人玩家并广播 `room_update`。
