# 14 — Blender + Tripo 极高画质（Ultra HD）建模、管线与 RustFS 分发方案

> **定位**：在不影响现有手机端与默认轻量化体验的前提下，为高性能 PC 新增可选的 **“极高（Ultra）”画质档**，通过 **Tripo 网页版初稿 + Blender 5.3 精修**（静态道具/地标/自然物）与 **纯 Blender 精密建模**（车辆/骑手/路面地形）升级全量场景精细度，并利用现有 K3s **RustFS 对象存储**按需分发与归档源资产。

---

## 1. 已敲定决策汇总

| 决策项 | 结论 |
| :--- | :--- |
| **当前阶段交付** | 先固化本方案与管线规范文档，暂不直接修改 `.blend` / `.glb` 模型与业务代码 |
| **升级范围** | 全量场景：路边道具、地标建筑、赛道地形与环境、以及车辆与骑手 |
| **美术风格** | 保持现有**明快风格化卡通 PBR**（不转向写实，避免与卡通骑手及糖果风 UI 割裂） |
| **分发架构** | **按需加载独立高清包**（新增 `ultra` /“极高”画质档）；手机与普通用户继续只下载现有轻量包 |
| **开启方式** | 默认仍为 `high`（高画质）；玩家在设置抽屉手动切到 `ultra`（极高 / 高清模型）后才拉取高清资源 |
| **精细度目标** | **极致发烧档**：关键地标与主路面支持 4K 贴图，单条高清赛道允许 `60~120 MB`，面数较现行上限约翻倍 |
| **Tripo 接入方式** | 手工在 **Tripo 网页版（Studio）** 生成与挑选满意初稿，下载 `.glb` 后导进 **Blender** 精修（不接 API 密钥） |
| **存储与分发** | 复用 `192.168.8.190` 现有 K3s **RustFS**（100 GiB Longhorn PVC），同时存放**运行时高清包**与**源资产归档** |
| **浏览器拉取链路** | 经 `cycle-racing` 服务端**内网代理**（`/assets-hd/*` → 集群内 `http://rustfs.rustfs.svc.cluster.local:9000`），保持桶私有、零 CORS |
| **降级策略** | 可选增强（与 PostgreSQL 可选持久化一致）：未配置 RustFS 或单件高清资源缺失/拉取失败时，自动无缝回退现有普通包 |
| **首批试点** | **`sunny_seaside`（阳光海滨环道）+ `road_bike`（追风公路车）** |

---

## 2. 现状基线与约束（来自当前仓库实测）

- **资产规模现状**：`packages/client/public/assets` 共约 `77 MB`（`tracks/` `50 MB`、`props/` `24 MB`、`vehicles/` `2.1 MB`）；其中 `sunny_seaside/track.glb` 约 `18.8 MB`，`lifeguard_tower.glb` 约 `5.5 MB`，`rock.glb` 约 `5.0 MB`，`spectator_stand.glb` 约 `4.2 MB`。
- **纹理现状**：正式资产已使用 `blender/scripts/pbr_kit.py` 的 Stylized-PBR 贴图管线（`blender/textures/final/` 共约 `66 MB`），而 `scripts/build-assets.mjs` 目前将非色板贴图统一压缩缩放至 **`1024×1024` WebP（质量 88）**。
- **校验上限现状**（`blender/scripts/common/validator.py`）：
  - 车辆：告警 `30,000` / 阻断 `36,000` 三角面（当前正式车辆 `14,968`~`20,260` 面）；变形骨 `≤ 24` 根。
  - 赛道：告警 `280,000` / 阻断 `360,000` 三角面。
  - 道具：`hat_*`、`item_*` 上限 `10,000` 三角面；装饰道具上限 `20,000` 三角面。
- **画质档现状**（`packages/client/src/engine/TrackScene.ts`、`settingsStorage.ts`）：目前仅有 `high` / `medium` / `low` 三档，且**共用完全相同的 `.glb` 文件**，仅切换阴影尺寸、抗锯齿、DPR、道具投影及特效细节。
- **离线缓存现状**（`packages/client/public/sw.js`）：当前 Service Worker 会缓存全部同源 `GET` 静态响应（仅跳过 `/api/*`、`/health`、`/ws`）。接入 `/assets-hd/*` 时**必须将 `/assets-hd/*` 加入跳过列表**，避免数百 MB 的 4K `.glb` 撑爆浏览器 Cache Storage。
- **RustFS 现状**（`192.168.8.190` 只读核查）：命名空间 `rustfs` 下 `rustfs-0` 运行正常（`docker.io/rustfs/rustfs:1.0.7`），S3 API NodePort `30910`（集群内 `http://rustfs.rustfs.svc.cluster.local:9000`），Longhorn PVC `100Gi`（宿主机剩余约 `428G`）。

---

## 3. 资产分工：哪些走 Tripo + Blender，哪些走纯 Blender

> **核心原则**：Tripo 擅长快速生成有机形态与复杂静态造型；凡涉及**精确机械轴心、骨骼蒙皮、曲柄同步动画、动态换色槽与赛道样条数学契合**的部件，必须由 Blender 精密制作并严格遵守既有契约。

| 资产类别 | 制作路径 | 关键约束（必须保持与普通包一致） |
| :--- | :--- | :--- |
| **路边装饰与自然物**（礁石、棕榈树、松树、帆船、遮阳伞、云朵等） | **Tripo 初稿 → Blender 精修** | 保持 `Z = 0` 底部原点（`cloud` 为几何中心）、无负缩放、风格化色块与 PBR 统一 |
| **地标与大型静态建筑**（救生塔、看台、公交站、广告牌、霓虹招牌、木屋、峡谷岩柱） | **Tripo 初稿 → Blender 精修/重构硬表面** | 扁平玻璃/牌面/发光字建议 Blender 补建干净平面，保留 `MAT_Emissive_Trim` 等特殊材质 |
| **聚会道具与头饰**（香蕉皮、路障锥、道具箱、皇冠/青蛙帽/兔耳等） | **Tripo 初稿 → Blender 精修**（几何规整件也可纯 Blender） | 保持既有碰撞尺寸比例与佩戴底边原点（`hat_*` 箍在头盔 `Mount_Hat`）；`item_box` 原点在中心 |
| **车辆 + 骑手**（5 款正式车 + 共享骑手） | **纯 Blender 精密建模**（严禁直接用 Tripo 整车网面） | 保留 `03-blender-asset-spec.md` §3 全部节点命名（`Bike_Root`、`Frame_Body`、`Wheel_Front/Rear`、`Fork_Handlebar`、`Crankset`、`Mount_Hat`、`Mount_FX_Boost`、`Rider_Armature`、`Rider_Mesh`）、车轮贴地与圆度、变形骨 `≤ 24`、6 套 NLA 动画、踏板同步及 `MAT_TeamColor` / `MAT_TeamFabric` |
| **赛道可行驶路面、护栏、跳台与路肩** | **纯 Blender / 样条几何节点** | 必须与 `TRACK_SPLINE` 导出的 `track_meta.json` 严格 1:1 重合；`TRACK_VISUAL` 仍严禁把重复超过 3 次的大物件塞进静态网格；**不得复用普通包已有的量化错位问题**（位置保持 `float32`） |
| **赛道外围远景山体、礁岸与背景地貌** | **Tripo 单个岩块/建筑模块 + Blender 排布/雕刻** | 提高近景边缘过渡精细度，避免与主路面穿模或挡住追击相机视线 |

> **合规提醒（MIT 开源仓库）**：本项目代码采用 MIT 协议；在将任何 Tripo 生成模型或其衍生 `.glb` 发布到公开 GitHub 仓库前，需核对所用 Tripo 订阅方案的商用/开源再分发条款。按本方案把 HD 资产存放在私有 RustFS（不提交进主 Git），天然规避了公开分发限制。

---

## 4. 极高档（Ultra HD）技术预算与校验标准

为避免“发烧档”无节制失控，在 `validator.py`（可通过 `--profile ultra` 切换）与 `build-assets-hd.mjs` 中设立独立预算：

| 指标 | 普通包（Standard，现行） | 极高档（Ultra HD，新预算） |
| :--- | :--- | :--- |
| **车辆 + 骑手面数** | 告警 `30k` / 阻断 `36k`（实际 `15k~20k`） | 告警 `60k` / 阻断 `80k`（目标 `35k~60k`，增补辐条、碟刹、走线、链条、骑行鞋与头盔通气孔） |
| **赛道静态网格面数** | 告警 `280k` / 阻断 `360k` | 告警 `560k` / 阻断 `720k` |
| **单个道具 / 头饰面数** | `hat_*` / `item_*` `≤ 10k`；装饰 `≤ 20k` | `hat_*` / `item_*` `≤ 20k`；装饰 `≤ 45k` |
| **贴图上限与格式** | `1024×1024` WebP（q88）；法线/`palette_main` 豁免 | 关键地标/主路面 **`4096×4096`**、其余道具/车辆 **`2048×2048`** WebP（q92）；法线图与 `palette_main` 保持无损 PNG（或后期评估 KTX2/BasisU 以大幅降低浏览器显存占用） |
| **单辆高清车体体积告警线** | `8.0 MB` | `20.0 MB` |
| **单条高清赛道体积告警线** | `25.0 MB` | `120.0 MB`（目标 `60~120 MB`） |
| **渲染增强**（仅 `ultra` 档） | `high`：2048² 阴影、DPR ≤ 2 | 可选 4096² 阴影贴图、更高各向异性过滤、全量装饰投影与更高 Bloom/水面细节精度 |

> **显存提醒（4K 贴图风险）**：一张未压缩 `4096×4096` RGBA 贴图在 GPU 显存中约占 **85 MB**（含 mipmap）；单条赛道若带多张 4K 贴图（反照率+法线+粗糙度），显存占用很容易超过 **1 GB**。因此**仅对大面积主路面和核心地标启用 4K**，小装饰优先 2K；试点时必须实测 Chrome 显存占用与切换耗时。若超出舒适区，优先引入 **KTX2 / UASTC**（GPU 原生压缩纹理）而不是降画质。

---

## 5. Tripo 网页版 + Blender 5.3 标准作业流程（SOP）

### 5.1 Tripo 网页版出稿要求
1. **提示词 / 参考图风格统一**：始终附加明亮卡通风格化锚点（如 *stylized cartoon arcade, clean chunky bevels, bright coastal/candy palette, no gritty photoreal dirt, game-ready single prop*），必要时截取当前游戏里对应道具的三视图或配色截图做**图生 3D**。
2. **部件拆分出稿**：复杂地标（如救生塔、看台）优先拆成主体结构、屋顶、配件单独生成或只取造型骨架，避免粘连成一团难改材质。
3. **导出格式**：下载未过度塌陷的高/中模 `.glb` 或 `.obj` + 原始贴图，第一时间留档到本机暂存区并后续归档到 RustFS `sources/`。

### 5.2 Blender 5.3 精修与标准化检查（可用 Blender MCP 辅助）
1. **比例与朝向对齐**：公制 1 单位 = 1 米，正面朝 **`-Y`**，`Ctrl+A → Rotation & Scale` 应用变换；确认底面贴 **`Z = 0`**（`item_box`、`cloud` 例外保持几何中心）。
2. **拓扑清理与减面**：清理孤立点、内部废面、非流形边；用 Remesh / Decimate + 人工修边控制到 Ultra 面数区间，统一外法线（`Shift+N`）。
3. **材质与风格校准（关键）**：
   - 将 Tripo 输出的灰暗/写实贴图调亮饱和度，统一接入标准 **Principled BSDF**；禁止导出 Blender 专属程序化节点。
   - **法线/粗糙度/金属度分离校验**，防止出现过度油腻高光或黑块。
   - 保留特殊材质命名契约：`MAT_TeamColor`、`MAT_TeamFabric`、`MAT_BoostPad`、`MAT_Emissive_Trim`。
   - 需做动态摆动/行驶的道具（如 `pedestrian` 的 `Arm` 手臂枢轴）必须在 Blender 中重新拆件定轴。
4. **源文件落盘**：保存为独立高清源文件（建议路径见第 6 节），**不覆盖现有标准版 `.blend`**（或在 `blender/hd/` 下单独维护，避免普通包被误重导撑爆）。

---

## 6. RustFS 存储结构与资产管线设计

### 6.1 RustFS 桶与目录规划
在 `192.168.8.190` 现有 RustFS 上新建专用私有桶 **`cycle-racing-hd`**（仅对集群内 `cycle-racing` 服务端提供只读凭据，上传使用独立写入凭据，**不开启匿名公开读与 CORS**）：

```text
s3://cycle-racing-hd/
├── runtime/v1/                              # 运行时高清包（由 /assets-hd/* 代理）
│   ├── catalog-hd.json                      # 仅登记已上线的高清资产条目与版本哈希/字节数
│   ├── vehicles/<id>/vehicle.glb            # 注意：复用普通包 manifest.json 或在变化时提供 hd manifest
│   ├── tracks/<id>/track.glb                # 与普通包 track_meta.json 100% 共享物理样条/触发器/实例表
│   └── props/<id>.glb
└── sources/v1/                              # 源资产归档（不对前端暴露）
    ├── tripo-raw/<category>/<id>/<date>/    # Tripo 原始下载模型 + 提示词/参考图记录
    ├── blender-hd/
    │   ├── vehicles/<id>.blend
    │   ├── tracks/<id>.blend
    │   └── props/<id>.blend
    └── textures-4k/<id>/                    # 原始 4K 贴图母版
```

> **物理一致铁律**：`runtime/v1/` 下的高清赛道与车辆**严禁改变逻辑样条、触发器位置与轮轴尺寸**——仍复用现有 `track_meta.json` 和 `manifest.json` 物理字段，确保选 `ultra` 档的玩家与选 `low` 档的手机玩家在同一局联机中碰撞、速度和位置 100% 一致。

### 6.2 本地源码与构建脚本扩展（后续开发时落地）
1. **独立高清源目录**（不提交大文件进 Git，添加到 `.gitignore`）：
   - 本地工作区：`blender/hd/{vehicles,tracks,props}/*.blend` + `build/hd-raw/` + `build/hd-dist/`。
2. **新增导出与上传脚本**：
   - `scripts/build-assets-hd.mjs`：复用 `export_vehicle.py` / `export_track.py` / `export_prop.py`（加 `--profile ultra` 启用放宽的面数校验），按资源类型应用 `2048` / `4096` WebP 压缩（`track.glb` 仍跳过 `POSITION` 量化防标线 Z-Fighting），生成 `catalog-hd.json`（含 `sizeBytes`、`sha256`、`version` 供前端进度条与强缓存）。
   - `scripts/sync-assets-hd.mjs`：通过 S3 SigV4（`path-style`，复用 `.env` 注入的 RustFS 凭据，**凭据绝不写入 Git**）将 `build/hd-dist/` 同步至 `s3://cycle-racing-hd/runtime/v1/`，并支持 `--sources` 归档 `tripo-raw/`、`blender/hd/` 与 `textures-4k/` 至 `sources/v1/`。
   - **增量更新友好**：因为 `catalog-hd.json` 按资产逐项登记，**未制作高清版的资产自动回退到普通包**，可一棵树、一座塔地渐进上线。

---

## 7. 服务端代理与前端加载设计（后续开发时落地）

### 7.1 服务端 `/assets-hd/*` 流式代理（`packages/server`）
- **新增环境变量**（`.env.example` 与 `deploy/k3s/02-deployment.yaml`）：
  - `HD_ASSETS_S3_ENDPOINT`（K3s 内默认 `http://rustfs.rustfs.svc.cluster.local:9000`）
  - `HD_ASSETS_S3_BUCKET`（如 `cycle-racing-hd`）
  - `HD_ASSETS_S3_PREFIX`（默认 `runtime/v1`）
  - `HD_ASSETS_S3_ACCESS_KEY` / `HD_ASSETS_S3_SECRET_KEY`（写入 `/root/k3s/credentials/cycle-racing-secret.yaml`，`0600`）
- **安全与性能约束**：
  - 仅放行 `GET` / `HEAD` 与白名单路径字符（防路径穿越），且**仅映射 `runtime/v1/` 前缀**，绝对禁止访问 `sources/v1/`。
  - **纯流式转发**（`Readable` pipe，严禁整包 `arrayBuffer()` 读进 Node 内存），避免 `512Mi` Pod 内存限制在多人拉取 `120 MB` 赛道时 OOM 或卡住 30Hz 模拟 tick。
  - 支持 HTTP **`Range`** 请求与 **`ETag` / `Cache-Control: public, max-age=31536000, immutable`**（配合 `catalog-hd.json` 的内容哈希查询参数或版本路径，改版秒更新、平时零重复下载）。
  - **优雅降级**：未配置 `HD_ASSETS_S3_ENDPOINT` 时 `/assets-hd/catalog-hd.json` 返回 `404`（或空 manifest），服务端正常启动，前端自动隐藏/禁用“极高”切换并回退 `high` 档。

### 7.2 客户端 `ultra` 画质档（`packages/client`）
- **类型与设置**：`QualityTier` 扩展为 `'ultra' | 'high' | 'medium' | 'low'`（`settingsStorage.ts` 兼容旧存档；移动端默认隐藏或置灰提示仅限桌面端）。
- **下载体验**：
  - 切换 `ultra` 时先拉取 `/assets-hd/catalog-hd.json`，显示**预计下载大小与加载进度条**（如“正在加载高清赛道 42 / 96 MB”）。
  - `AssetManager` 按 `assetId` 查找 `catalog-hd.json`：命中且加载成功则使用 HD 几何/贴图；缺失或网络失败则静默回退普通包并弹轻量提示（绝不阻断进房或开赛）。
  - `ultra` → `high` 切换或离开赛道时，正确释放旧 HD 几何与纹理显存（避免重复 `dispose` 共享单例 `MAT_Palette`）。
- **Service Worker 排除**：更新 `packages/client/public/sw.js`，**显式跳过 `url.pathname.startsWith('/assets-hd/')`**，避免离线缓存被数百 MB 的 4K `.glb` 撑爆。
- **渲染器参数**：`ultra` 档可将主方向光阴影贴图升至 `4096×4096`、保留全量道具投影与更高像素比上限，同时关闭低帧率永久降档对玩家手动 `ultra` 档的意外覆盖（或先弹 Toast 提示）。

---

## 8. 分阶段落地与试点计划

### Phase U1：管道骨架与 `ultra` 档开关（已完成，2027-01-01）
- [x] 在 RustFS 创建私有桶 `cycle-racing-hd`（匿名 GET 返回 `403`）并将 `HD_ASSETS_S3_*` 写入 `/root/k3s/credentials/cycle-racing-secret.yaml`（`0600`）。
- [x] 落地 `validator.py --profile ultra`、`blender/scripts/export_*.py --profile`、`scripts/build-assets-hd.mjs`、`scripts/sync-assets-hd.mjs`（纯 Node SigV4）。
- [x] 落地服务端 `/assets-hd/*` 流式代理 + `sw.js` 排除 + 客户端 `ultra` 档、进度提示、逐资产回退与 `releaseHdAssets()`。
- [x] 落地纯 Blender 试点脚本 `blender/scripts/build_hd_pilot.py`，导出并上传 `road_bike` HD（59,088 面 / 669 KB）与 `sunny_seaside` HD（102k 面 / 19.24 MB）至 RustFS，并在 K3s 上线实测。

### Phase U2：首批试点（`sunny_seaside` + `road_bike`）
- **Tripo + Blender 试点资产**（阳光海滨代表性道具，待人类在 Tripo 网页版生成并放入 `build/tripo-raw/` 后在 Blender 精修至 `blender/hd/props/<id>.blend`）：
  1. `lifeguard_tower`（硬表面+标志建筑，验证风格对齐与木纹/栏杆 2K~4K 效果）
  2. `rock`（有机形态，最能体现 Tripo 雕刻优势）
  3. `tree_palm`（植被剪影与叶片层次）
  4. `sailboat`、`beach_umbrella`、`spectator_stand`（补齐海滨中近景）
- **纯 Blender 试点资产**（已完成几何细分试点，待人工看图决定是否进一步增补车体部件与 4K CC0 源贴图）：
  1. `road_bike`（高精度车架焊缝/管型、辐条、碟刹、链条、骑行鞋与头盔细节，严格通过全部节点与 6 套 NLA 动画校验）
  2. `sunny_seaside` 静态路面、栈桥、海堤与近景地形细化（关键路面/地标上 4K 贴图）
- **试点验收门槛**：
  - `sunny_seaside` HD 包总计 `60~120 MB`，单局切换无崩溃、与普通包客户端同房联机位置/碰撞 100% 一致。
  - 主流独显 PC 实测稳定 60 FPS，显存占用与局域网首载时间在可接受范围（如不达标则优先引入 KTX2 压缩）。
  - 人工截图对比 `high` vs `ultra`（加入台/起跑线/救生塔/栈桥/弯道近景），确认画风仍与卡通 UI 统一。

### Phase U3：全量推广（其余 5 条赛道 + 4 辆车 + 剩余道具）
- 顺序建议：**通用道具与头饰**（全赛道受益）→ **`neon_city` + `mountain_bike`**（验证夜景 4K 发光）→ **`forest_trail` / `snow_village` / `desert_canyon` / `sky_park`** → **`aero_vintage` / `bmx_trick` / `cruiser_fat`**。

---

## 9. 待后续实施前确认的技术细节

- **Tripo 导出开源合规**：如未来计划把部分 HD 模型直接开源放回 GitHub，需提前核对对应 Tripo 会员协议。
- **Node Pod 内存与并发限制**：在 `deploy/k3s/02-deployment.yaml` 实测多人同时拉取 HD 资源时的流式转发内存与 30Hz tick 抖动；若并发压力明显，再考虑在同一 Ingress / 轻量 Nginx sidecar 处直接代理 RustFS。

---

## 10. KTX2 显存压缩与共享贴图库升级（已落地，2027-01-01）

在纯 Blender + Poly Haven 4K CC0 全量试点实测后，发现 `sunny_seaside` + 7 个核心道具在未压缩 RGBA 模式下 GPU 显存高达 **`~2,102 MB`**（且同一套 `wood / concrete / rock / grass / plaster / roof` 贴图在赛道与多个道具 GLB 中重复嵌入，8 张 2K 无损 PNG 法线占了赛道体积的 64%）。现已落地组合优化：

1. **独立共享 KTX2 PBR 贴图库**（`build/hd-dist/textures/*.ktx2` → `/assets-hd/textures/<name>.ktx2?v=<sha12>`）：
   - 32 张母版贴图直接由无损 `blender/textures-4k/final/*.png` 单次编码（`toktx v4.4.2`）。
   - 分级编码策略：主 `*_albedo`（4K，以及 `bark_albedo` 2K、`plaster*_albedo` 1K）采用 **ETC1S `clevel=2, qlevel=255`**；全部 `*_normal`（2K）采用线性 **UASTC `quality=2, rdo=1.5, zcmp=12`**；全部 `*_rough`（1K）采用线性 **ETC1S `clevel=2, qlevel=220`**。
   - 运行时 `AssetManager` 按贴图名通过 `hdSharedTextures` + `hdSharedTexturePromises` 单例去重共享，保留 `KHR_texture_transform` / `texCoord` / `wrapS` / `wrapT` / `normalScale`（带变换的材质克隆 CPU 视图、共用同一 GPU `Source`）。
2. **GLB 内非共享贴图 KTX2 化 + 豁免保护**：
   - 广告牌、立面、横幅、霓虹发光牌与轮胎/布料法线以 `KHR_texture_basisu`（UASTC `quality=2, zcmp=12`）嵌入 GLB；`palette_main`、`chibi_face` 严格保持无损 PNG。
   - 解码器本地打包于 `packages/client/public/basis/basis_transcoder.{js,wasm}`（零 CDN，仅首次启用 `ultra` 时按需加载）。
3. **代理与构建脚本联动**：
   - `/assets-hd/*` 白名单新增 `textures/*.ktx2`（`image/ktx2`，带 `?v=` 返回 `immutable` 强缓存）。
   - `scripts/build-assets-hd.mjs` 新增 `--repack` 增量重打包模式与 `catalog-hd.json` 的 `textures` 字段。
   - 客户端加载提示过滤 `< 2 MB` 小文件，消除 `0.1 / 0.1 MB` 闪现。
4. **实测收益（对比 4K WebP + 2K PNG 内嵌旧包）**：
   - 全量 `runtime/v1/` 体积：**`365 MB` → `100.23 MB`**（缩减 **3.6×**，其中 32 张共享贴图合计 `72.32 MB`）。
   - `sunny_seaside/track.glb`：**`95.81 MB` → `4.1 MB`**（**23×**）；`lifeguard_tower.glb`：`24.87 MB` → `165.5 KB`；`rock.glb`：`21.97 MB` → `60.3 KB`；`spectator_stand.glb`：`22.11 MB` → `504.3 KB`。
   - `sunny_seaside` + 7 道具首次总下载：**`~194 MB` → `68.47 MB`**（**2.8×**）；跨赛道切换直接复用共享贴图。
   - `sunny_seaside` + 7 道具共享贴图 GPU 显存（含 mipmap）：**`~2,102 MB` → `~131.3 MB`**（**~16×**）。

---

## 11. 全量预加载与 IndexedDB 版本化缓存（已落地，2027-01-01）

在全量 6 条赛道 + 5 辆车 + 27 个道具 + 32 张共享 KTX2 贴图上线后（总体积约 **`180.70 MB`**），为避免切换赛道时再临时等待下载并支持跨刷新复用与按文件增量更新，现已落地两项升级：

1. **选择「极高」立即下载全部高清资源**（`c69bd2d`）：
   - `AssetManager.preloadAllHdAssets()` 先优先刷新当前车辆与当前赛道，随即以 4 路并发拉取并解析 `catalog-hd.json` 其余全部车辆、道具/头饰/装饰、赛道与独立共享贴图；若用户已保存 `ultra` 刷新进入，首屏就绪后亦自动补齐。
   - 客户端使用独立非阻塞进度条 `#hd-progress-banner` 实时显示总进度（`已下载 / 总大小 MB（百分比%）`），切回低/中/高画质时立即中止在途下载并释放显存（`AbortController` + `hdGeneration`，不误触发回退提示）。
2. **IndexedDB 版本化持久化缓存与清理入口**（`2c95e1c`）：
   - 新增 `packages/client/src/engine/hdAssetCache.ts`（`cycle-racing-hd-cache`，拆分 `meta` 与 `blobs` 双表），同时兼容局域网 `http://` 与 `https://`，继续保持 `sw.js` 排除 `/assets-hd/`。
   - 按资源 `version`（`sha256` 前 12 位）比对缓存：一致直接读取本地 `ArrayBuffer`（零网络请求），变更时仅重下对应文件并自动清理旧版本/孤儿条目；写入前 `slice(0)` 防止 KTX2 Worker 转移 detach，解析损坏时自动删除并重拉一次自愈，存储不可用或配额满时静默降级网络请求。
   - 桌面端设置面板新增 `#hd-cache-row` 显示缓存占用并提供「清理」按钮。
