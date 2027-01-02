# 局域网网页版 3D 自行车聚会竞速游戏 — 立项与设计方案

> **定位**：基于 **Three.js + Blender + Node.js WebSocket** 的局域网（LAN）多人网页 3D 自行车街机派对竞速游戏。房主一键开房，局域网内的 **PC 电脑（键盘）** 与 **手机（浏览器触屏，横屏 / 竖屏自适应）** 扫码零安装即刻同屏开赛。

---

## 1. 核心目标与产品定调

| 维度 | 确定方向 | 说明 |
| :--- | :--- | :--- |
| **玩法基调** | **街机聚会娱乐（Arcade Party）** | 保留自行车特有的**吸尾流破风、摇车冲刺、腾空特技**，结合**聚会道具互坑、加速带、跳台与落后补偿（Rubber-banding）**，保证新手 10 秒上手、多人聚会全程欢声笑语。 |
| **终端支持** | **PC 键盘 + 手机浏览器触屏同服混战** | 同一局域网扫码进入，PC 键盘与手机触屏通过统一输入抽象接入，手机端默认开启“自动踩踏巡航 + 大按钮拇指热区”，单局不累手、不误触。 |
| **美术与资产** | **Blender Low-Poly 风格化 + 规范先行** | 先确立严格的 Blender 建模、绑定、材质色板与 Python 自动化导出规范，确保后续每辆车、每条赛道导出即可直接运行，不返工。 |
| **联机形态** | **局域网零安装（LAN Web）** | 房主启动 Node.js 服务，终端与大厅生成局域网二维码；局域网 RTT 1~10ms，采用 30Hz 服务端权威模拟 + 客户端预测/插值，丝滑无外挂。 |

---

## 2. 方案文档目录

本目录按“玩法交互 → 技术架构 → Blender 资产规范 → Blender 自动化导出管线”拆分：

1. **[01-gameplay-and-controls.md](./01-gameplay-and-controls.md)**
   - 街机骑行手感、氮气/尾流/特技系统、聚会道具池与落后补偿机制
   - 局域网大厅与开房流程（扫码加入、AI 补位、结算播报）
   - **PC 键盘 + 手机触屏（横屏 / 竖屏自适应）**双端交互与防误触设计规范
2. **[02-technical-architecture.md](./02-technical-architecture.md)**
   - Monorepo 项目目录与技术栈选型
   - 赛道样条坐标系 `(s, d, h)` 街机动力学模型（替代重型刚体物理）
   - 局域网 WebSocket 权威同步协议、插值策略与**手机浏览器性能红线**
3. **[03-blender-asset-spec.md](./03-blender-asset-spec.md)** *(当前优先落地)*
   - Blender 全局坐标系、单位制、原点（Pivot）与 Apply Transform 铁律
   - 自行车 + 骑手模型拆分、严格节点命名表、面数预算、色板换色与 6 套核心动画规范
   - 赛道集合（Collection）分层、曲线规范、空物体实例与触发器自定义属性表
   - 道具与场景装饰资产标准
4. **[04-blender-export-pipeline.md](./04-blender-export-pipeline.md)** *(当前优先落地)*
   - Blender 右手 Z-Up → Three.js/glTF 右手 Y-Up 精确数学转换规则
   - 导出前自动化校验（Validator）清单
   - `export_vehicle.py`、`export_track.py`、`export_prop.py`、`generate_palette.py` 导出脚本规范与完整 JSON Schema（含 `catalog.json`）
   - `gltf-transform` 压缩与资源同步 CLI 流水线
5. **[05-implementation-plan.md](./05-implementation-plan.md)** *(Phase 0~1 执行任务书)*
   - 子任务拆分表（`T0.1`~`T0.4`、`T1.1`~`T1.5`）、交付物边界与验收命令
   - `pi`（`minimax-cn/DeepSeek-Flash`）执行 + 审查/打回/接管协作流程
6. **[06-phase2-implementation-plan.md](./06-phase2-implementation-plan.md)** *(Phase 2 执行任务书)*
   - 子任务拆分表（`T2.1`~`T2.7`）：道具系统、尾流/氮气/橡皮筋、AI 补位与断线托管、Web Audio 音效、HUD 与屏幕特效、端到端验收
7. **[07-phase3-implementation-plan.md](./07-phase3-implementation-plan.md)** *(Phase 3 执行任务书 / 人工交接清单)*
   - 程序化正式车辆/骑手/道具头饰、阳光海滨环道 + 霓虹都市立交、昼夜天空预设、AI 难度三档、资产管线命令与人工交接项
8. **[08-modeling-optimization.md](./08-modeling-optimization.md)** *(全面优化建模任务书)*
   - 四组资产（车辆+骑手 / 道具+头饰 / 路边装饰 / 两条赛道）的重做口径、新面数与性能预算、每组验收与本地提交节奏、实施结果与全量验证
9. **[09-product-roadmap.md](./09-product-roadmap.md)** *(产品中长期演进蓝图 v0.2 → v1.0)*
   - 经访谈确认的玩法、内容、模式、轻社交、`/tv` 活动大屏、PostgreSQL 可选持久化、匿名档案/口令认领与内网 K3s 部署规划
10. **[10-v0.2-implementation-plan.md](./10-v0.2-implementation-plan.md)** *(`v0.2` 可执行任务书)*
    - 锁定大奖赛积分表、车型轻特性数值、车铃/表情、PostgreSQL 降级策略、认领安全规则与 `deploy/k3s/` 交付范围
11. **[11-v0.3-implementation-plan.md](./11-v0.3-implementation-plan.md)** *(`v0.3` 内容扩展任务书)*
    - 4 条全新 Blender 主题赛道、3 辆正式自行车、4 种新聚会道具（6 → 10）、4 款新头饰（4 → 8）、4 首原创 BGM 与新天空/天气预设
12. **[12-v0.4-implementation-plan.md](./12-v0.4-implementation-plan.md)** *(`v0.4` 全模式与 `/tv` 大屏任务书)*
    - 淘汰赛、红蓝团队对抗、疯狂道具乱斗、计时挑战影子幽灵车与独立只读 `/tv` 导播投屏入口
13. **[13-v1.0-implementation-plan.md](./13-v1.0-implementation-plan.md)** *(`v1.0` 开源生态、活动定制与运维收口任务书)*
    - 活动主题配置、`ADMIN_TOKEN` 管理/导出/清榜接口、PWA Manifest + SW、社区 Mod 脚手架与运维备份指南
14. **[14-ultra-hd-blender-tripo-plan.md](./14-ultra-hd-blender-tripo-plan.md)** *(Blender + Tripo 极高画质方案与 RustFS 分发规范)*
    - Tripo + Blender vs 纯 Blender 分工、独立 `ultra` 高清包预算（4K / 60~120 MB）、RustFS 私有桶与 `/assets-hd/*` 流式代理、`sunny_seaside` + `road_bike` 试点计划
15. **[15-shenzhen-bay-track-plan.md](./15-shenzhen-bay-track-plan.md)** *(深圳湾滨海环道 OSM 实景驱动与 Ultra HD 双档方案)*
    - 基于真实 OpenStreetMap（ODbL 1.0）海岸线/人才公园/内湖/后海楼群/春笋/春茧/深圳湾大桥轮廓，晴朗蓝天白昼 `shenzhen_day` 预设、单侧海湾着色器升级及 Ultra HD 4K/KTX2/RustFS 同步规划
16. **[16-v1.2-implementation-plan.md](./16-v1.2-implementation-plan.md)** *(`v1.2` 飞跃派对：小跳手感、老图焕新与投票词条)*
    - 新增短冷却免费小跳避障、现有 7 条赛道地形/动态机关改造、镜像/反向跑法、趣味规则词条开关、大厅投票选图与 7 个新 Blender 机关/地表资产
17. **[17-v1.3-implementation-plan.md](./17-v1.3-implementation-plan.md)** *(`v1.3` 抢冠乱斗、高光回放与水上乐园)*
    - 新增抢皇冠大乱斗模式、赛后 5s 自动高光回放、4 种轻度搞怪新道具（10→14）、波波水上乐园新赛道（#8）、聚会三轮货运车（#6）及配套 Blender 资产
18. **[18-v1.4-implementation-plan.md](./18-v1.4-implementation-plan.md)** *(`v1.4` 地标新环线、发条工厂与一键派对剧本)*
    - 新增西湖风韵环湖道（#9）、发条玩具工厂（#10）、低趴破风躺车（#7）、灵巧小折叠车（#8）、吸星礼炮 & 透明汽水（14→16）与 4 套开房一键派对剧本
19. **[19-v2.0-upgrade-plan.md](./19-v2.0-upgrade-plan.md)** *(`v2.0` 全面技术栈升级可执行规范蓝图)*
    - 锁定 Rapier 3D 刚体物理（60Hz 服务端权威 + 自动直立）、Colyseus 二进制增量同步、SolidJS + Tailwind CSS v4、Three.js 渲染跃迁（`pmndrs/postprocessing` / CSM / N8AO / LOD / 实验 WebGPU+TSL）、AudioWorklet + HRTF 空间音效、全量 11 赛道 4K PBR/KTX2 + 碰撞/LOD 管线、Drizzle ORM + Biome + Playwright + `/metrics` 与 `P0 → P7` 阶段门禁
20. **[changelog/](../changelog/README.md)** *(变更留痕)*
   - 方案历次评审、修订与关键决策的变更日志索引与登记规范

> **变更留痕铁律**：每次对本方案目录（`README.md`、`01`~`04` 及后续新增文档）进行设计修订、契约调整或评审归档，**必须**同步在 [changelog/](../changelog/README.md) 新增一条变更记录并更新索引表。

---

## 3. 可行性与风险评估汇总

### 3.1 为什么高度可行
- **本机环境就绪**：已确认本机具备 Node.js `v24.16.0`、pnpm `12.31.0`、**Blender 5.3.0**（已装官方 Blender Lab MCP 扩展 `1.0.3`）以及 `blender-mcp` CLI。
- **局域网天然低延迟**：省去公网服务器部署、WebRTC NAT 穿透、复杂回滚网络代码，30Hz 服务端权威状态同步带宽不足 20 KB/s（12 人局）。
- **低成本高表现**：Low-Poly + 单张色板纹理（Color Palette Atlas）+ `InstancedMesh` 批量渲染，既大幅降低 Blender 制作成本，又能确保中低端手机浏览器稳定 60 FPS。

### 3.2 四大关键风险与对策

| 风险点 | 潜在问题 | 本方案对策 |
| :--- | :--- | :--- |
| **物理失控** | 真实双轮刚体极易翻车、操控难、跨设备物理不一致 | 采用**赛道中心线样条 `(s, d, h)` + 街机动力学方程**，由服务端 30Hz 统一解算，客户端只做预测和压弯视觉倾斜。 |
| **手机端卡顿与误触** | 手机显存有限、横竖屏地址栏/工具栏遮挡、触屏手势触发浏览器刷新/返回 | 车身 ≤ 10k 面/辆、赛道 ≤ 70k、装饰实例 ≤ 50k，手机同屏红线 **≤ 200 Draw Call / ≤ 300,000 三角面**（共享色板单例 + `InstancedMesh` + 静态赛道合批 + 手机自适应降分辨率至 0.8）；默认中档即开实时软阴影、环境反射与程序化材质细节；`viewport-fit=cover` + `position: fixed; inset: 0` + `touch-action: none` + 微信跳转引导；默认自动踩踏解放右手。 |
| **Blender 资产返工** | 坐标系朝向反向、未应用缩放导致动画炸裂、车轮半径写死导致打滑 | **先立规范再建资产**：脚本在导出阶段自动校验节点与 Transform，并自动测量车轮半径、投影触发器坐标写入 JSON。 |
| **人数太少不够嗨** | 局域网测试或聚会只有 2~3 人，吸尾流和道具互坑体验打折 | 服务端内置 **AI 车手补位**（默认凑齐 8 人同屏），支持大厅一键开关与调整难度。 |

---

## 4. 分阶段实施路线图

### Phase 0：规范与导出工具先行（1~2 天）
- [x] 敲定本目录全部设计规范与资产导出契约
- [x] 初始化 pnpm Monorepo 根目录、`tsconfig.base.json` 与资产构建依赖
- [x] 在 `blender/scripts/` 实现 `common/coords.py`、`common/validator.py`、`generate_palette.py`、`export_vehicle.py`、`export_track.py`、`export_prop.py`、`create_graybox_samples.py` 与管线测试套件
- [x] 生成灰盒 `.blend` 样板（1 辆占位车 + 1 条环形测试道 + 6 个道具/头饰/装饰），跑通 `Blender → .glb + .json → scripts/build-assets.mjs → catalog.json` 完整流水线

### Phase 1：局域网双端可玩 MVP（4~5 天）
- [x] 初始化 pnpm Monorepo（`shared` / `server` / `client`）
- [x] 跑通赛道样条加载、街机骑行、加速带、跳台与 30Hz 服务端权威同步
- [x] 跑通局域网扫码进房、PC 键盘 + 手机横屏触屏双端同局竞速、圈数与结算

### Phase 2：街机派对核心乐趣（4~5 天）
> 可执行任务书见 **[06-phase2-implementation-plan.md](./06-phase2-implementation-plan.md)**（`T2.1`~`T2.7`）。

- [x] 实现 6 种聚会道具、尾流吸风充能、氮气摇车冲刺、落地小加速与落后补偿
- [x] 加入 AI 车队补位与 Web Audio 引擎（风声、棘轮、道具音效、倒计时与冲线欢呼）
- [x] 补全 HUD（小地图、氮气条、道具槽、名次动态提示、受击/破风屏幕特效）

### Phase 3：正式 Blender 风格化资产替换与打磨（程序化初版已完成，待人工验收）
> 可执行任务书与交接清单见 **[07-phase3-implementation-plan.md](./07-phase3-implementation-plan.md)**。
- [x] 程序化正式低模初版：`road_bike` / `mountain_bike` + 共享骑手绑定与 6 套动画；道具/头饰/装饰升级（待人工美术验收）
- [x] 两条主题赛道：**阳光海滨环道**（`sunny_seaside`）与**霓虹都市立交**（`neon_city`）+ 昼/夜天空预设；灰盒道仅留给自动测试
- [x] 大厅 AI 难度三档（简单 / 中等 / 困难，默认中等）与默认赛道/车辆切换
- [x] 浏览器多端仿真联调与缺陷修复（PC + 手机横竖屏 `320~956` + 微信横幅仿真 + 完整对局/结算/设置/音频审计，详见 `../changelog/20270101-02-audit-and-real-device-review.md`）
- [ ] 物理真机抽查（iOS Safari / Android Chrome / 微信真机 GPU 帧率发热、安全区、扬声器音色与手感）
- [x] 全面优化建模四组资产重做（车辆+骑手 / 道具+头饰 / 路边装饰 14 种 / 两条赛道重新设计）与装饰动效；单元测试 194、管线 270 项、手机端实测 ≤ 140 Draw Call / ≤ 200,000 面
- [x] 手机竖屏游玩支持：移除强制横屏蒙层，新增竖屏 HUD / 触控布局（320px 宽起）、竖屏追击相机（`cameraRig.ts`）与无光照云朵材质；横竖屏切换实时自适应
- [x] 精致低模视觉整体升级（方案 A）：色板 PBR 参数与程序化纹理着色器、四段渐变天空 + 太阳/城市辉光 + 星点、暖阳主光/冷补光/PMREM 环境反射、手机中档默认实时软阴影与自适应降分辨率、近景追击相机、车架清漆/骑行服布面拆分、界面玻璃质感统一（详见 `../changelog/20270101-01-visual-overhaul-refined-lowpoly.md`）
- [x] 截图美术复核与视觉缺陷修复（消除赛道标线量化 Z-Fighting、修复栈桥亭/灯塔小屋屋顶、海面波纹距离衰减、霓虹路面高光柔化，详见 `../changelog/20270101-02-audit-and-real-device-review.md`）
- [ ] 主观美术审美终审（如有个人偏好微调）
