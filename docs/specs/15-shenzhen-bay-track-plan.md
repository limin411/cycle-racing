# 15 — 深圳湾滨海环道（`shenzhen_bay`）OSM 实景驱动与 Ultra HD 双档方案

> **定位**：基于 **OpenStreetMap（OSM）真实海岸线、深圳人才公园、内湖、后海金融总部基地楼群与核心地标位置**，打造兼具真实空间辨识度与明快 Stylized-PBR 风格的 **晴朗蓝天白昼** 实景赛道，并同步规划与标准包 **100% 共享物理样条和 `.meta.json`** 的 **Ultra HD（4K / KTX2 / RustFS）极高画质包**。

---

## 1. 已敲定决策

| 决策项 | 结论 |
| :--- | :--- |
| **赛道 ID 与名称** | `shenzhen_bay`（简体：深圳湾滨海环道 / 繁体：深圳灣濱海環道 / EN: Shenzhen Bay Coastal Loop） |
| **实现路线** | **B + C**：OSM 真实地理轮廓/建筑高度驱动 + 风格化精修；同步落地标准包并规划/构建 Ultra HD 双档 |
| **时段与光线氛围** | **晴朗蓝天白昼**（新增独立 `shenzhen_day` 天空预设：通透南海天蓝、暖亮正午偏午后阳光、清爽海雾） |
| **美术风格** | **真实轮廓与方位 + 明快 Stylized-PBR**：保留卡通骑手/糖果风 UI 的视觉协调性，不贴写实卫星图或商业品牌商标 |
| **物理一致铁律** | 标准包与 Ultra HD 包共用同一份 `Track_Centerline`、`shenzhen_bay.meta.json` 与 `catalog` 样条参数；手机与 PC `ultra` 联机碰撞/圈速 100% 一致 |
| **数据离线可复现** | 通过 `blender/scripts/fetch_shenzhen_bay_osm.py` 将 OSM 数据固化为 `blender/data/shenzhen_bay_osm.json`，日常构建零外网依赖 |
| **合规署名** | 在 `THIRD_PARTY_NOTICES.md` 与本规范记录 **© OpenStreetMap contributors（ODbL 1.0）**；地标仅做建筑造型致敬，去除真实商业商标文字 |

---

## 2. OSM 真实数据快照与坐标映射

- **数据源**：Overpass API（`overpass-api.de`），抓取区域覆盖深圳市南山区**深圳人才公园、中国华润大厦（春笋）、深圳湾体育中心（春茧）、后海总部基地楼群、后海大桥/望海路海岸线与深圳湾公路大桥轴线**。
- **固化快照**：`blender/data/shenzhen_bay_osm.json`（含 `coastline` 171 点、`talentPark` 35 点、`innerLake` 91 点、`landmarks` 6 处、`buildings` 110 栋真实轮廓与高度、`roads` 5 条主干道参考、`shenzhenBayBridgeAxis` 跨海大桥方位）。
- **投影与缩放**：
  - 局部原点：`LAT0 = 22.5160° N, LON0 = 113.9440° E`（等距矩形投影，Blender `+X = 东`，`+Y = 北`，Exporter 自动转为 Three.js Y-Up）。
  - 赛道水平缩放系数：**`WORLD_SCALE = 0.36`**（真实环湖+滨海段约 3.4 km → 浓缩后单圈目标 **`1,150 ~ 1,380 m`**，2 圈约 2.3~2.8 分钟，契合街机派对节奏）。
  - 建筑垂直比例：使用平滑高度映射（保证 **春笋** 实际 `392.5 m` 在场景中仍为压倒性最高地标 `~140 m`，**后海楼群** `200~340 m` → `70~118 m`，**春茧** 体育馆保持醒目的大跨度白色编织贝壳造型）。

---

## 3. 赛道动线与地标布局

环道沿**深圳人才公园外围真实方位**逆时针行进（发车在东侧望海路滨海段朝北，右眺深圳湾、左览内湖与后海天际线）：

1. **望海路滨海直道（起终点 `s = 0`）**：宽阔滨海骑行大道，东侧开阔碧蓝深圳湾与远处对岸香港山脊，西侧**人才公园内湖与人才星光大道**。
2. **后海二桥北弯 → 春茧体育中心段**：紧邻真实方位的白色编织贝壳**春茧（深圳湾体育馆 + 游泳馆）**，弯道适度外高内低倾斜（Banking）。
3. **科苑南路 / 后海 CBD 峡谷直道**：西侧矗立**春笋（中国华润大厦）**与按 OSM 真实轮廓/高度生成的后海摩天玻璃幕墙楼群；配套公交站、路灯、椰风棕榈与沿线驶过的小汽车。
4. **人才公园南岸 → 观海栈道 → 深圳湾大桥远景**：南侧掠过红树林湿地与木栈道，海湾南东方向横跨一座**深圳湾公路大桥（双斜拉索桥塔造型）**作为标志性海面天际线。
5. **后海大桥东岸返程段**：轻微起伏桥面 + **`CROSSWIND_ZONE` 海风侧风区**，两侧海面波光粼粼，直冲终点拱门。

**玩法机关配置**（符合 `03-blender-asset-spec.md` 与 `check-track-clearance.mjs`）：
- `CHECKPOINT`：5 个均匀分布防切弯检查点
- `BOOST_PAD`：6 条地面流动发光加速带
- `JUMP_RAMP`：3 座街机跳台（带坡面净空与起跳抬升）
- `ITEM_BOX`：4 组 × 3 个（共 12 个道具箱）
- `CROSSWIND_ZONE`：3 段海风侧风区（大桥/海堤观景段）
- 路面基准宽 `12.4 m`，单侧路肩 `2.6 m`（硬墙 `±8.8 m`），最小曲率半径满足 `R >= max(roadWidth/2) + shoulder + 2.0 m`。

---

## 4. 天空预设、海湾着色器与代码接入

1. **新增晴朗蓝天白昼预设 `shenzhen_day`**（`packages/client/src/engine/skyPresets.ts`）：
   - 高饱和通透天蓝渐变（`0x0f75eb` → `0x4cb0ff` → `0xb8e6ff`），低浓度清透海雾（`fogDensity: 0.00046`），暖亮南海阳光与柔和蓝天冷补光。
   - `BgmPlayer.ts` 自动将该预设映射至清朗海滨旋律（`sunny_day`）。
2. **升级 `oceanShader.ts` 支持单侧海湾遮罩**：
   - 新增材质名钩子 `MAT_Water_ShenzhenBay`（不破坏原有 `MAT_Water_Seaside` 的 `sunny_seaside` 环岛泻湖效果）：
     - 浅蓝绿近岸（靠近西侧南山海岸线）过渡到深湛蓝外海（东/南方向深圳湾），**不再使用圆心泻湖圈**。
     - 保留距离衰减防摩尔纹、菲涅尔天空反射与阳光碎钻高光。
3. **注册与多语言**：
   - `packages/shared/src/assets/index.ts`：静态引入 `shenzhen_bay.meta.json`
   - `packages/client/src/i18n/{zh-CN,zh-TW,en}.ts`：`track.shenzhen_bay`
   - `scripts/check-track-clearance.mjs`：纳入净空与路面连续性自动审计
   - `blender/scripts/test_pipeline.py`：纳入 `FORMAL_TRACKS` 校验

---

## 5. 标准包纹理与 Ultra HD（4K / KTX2 / RustFS）同步规划

### 5.1 标准包（Mobile-Friendly，提交入 Git）
- 复用现有 Stylized-PBR 公共贴图（`asphalt_sunny_*`、`concrete_*`、`grass_*`、`sand_*`、`wood_*`、`rock_*`）以共享显存与管线。
- 新增深圳湾专属风格化贴图（`blender/textures/final/`，`1024×1024` / 横幅宽屏）：
  - `szbay_glass_teal.png` / `szbay_glass_blue.png` / `szbay_glass_silver.png`：现代幕墙窗格与阳光高光反射（不含商业商标）
  - `szbay_residential_facade.png`：后海滨海住宅明亮浅米白+阳台玻璃立面
  - `szbay_chunsun_diagrid.png`：春笋菱格斜交网格幕墙专属贴图
  - `szbay_start_banner.png`：晴朗蓝白青渐变赛事起终点拱门横幅
  - `szbay_billboard_bay.png`：深圳湾骑行节风格化宣传广告牌（原创图案）
- **性能目标**：
  - 静态三角面 `≤ 120k`（远低于 `validator.py` 告警线 `280k` / 硬上限 `360k`）
  - 合批 Primitives `≤ 40`（远低于 `64` Draw-Call 预算）
  - 压缩后 `track.glb` 目标 `≤ 15 MB`（`POSITION` 保持 `float32`，防止标线 Z-Fighting）

### 5.2 Ultra HD 极高画质包规划（`blender/hd/tracks/shenzhen_bay.blend` → RustFS）

| 维度 | 规划规格 |
| :--- | :--- |
| **共享 PBR 母版（零额外重复下载）** | 直接复用现有 `build/hd-dist/textures/*.ktx2` 中 32 张 4K/2K/1K 共享贴图（`asphalt_sunny`、`concrete`、`grass`、`wood`、`rock`、`sand` 等） |
| **深圳湾专属 HD 贴图（建议 2K~4K KTX2）** | `szbay_glass_*`、`szbay_chunsun_diagrid`、`szbay_start_banner`、`szbay_billboard_bay` 经 `KHR_texture_basisu`（UASTC q2 + Zstd12）内嵌或扩展进入共享贴图库 |
| **纯 Blender 几何精修** | `build_hd_pilot.py` + 专属细分规则：对春笋斜交网格、春茧编织壳体、星光桥栏杆、深圳湾大桥拉索与护栏进行棱边保持 `Subsurf` / 细分强化，同时严守道路/触发器/原点零漂移 |
| **可选 Tripo Studio 精修清单** | 若后续希望进一步拉高地标雕刻细节，可在 `build/tripo-raw/` 按需补充：`spring_cocoon`（春茧异形屋盖外壳）、`talent_park_pavilion`（人才公园观景亭雕塑）、`mangrove_cluster`（红树林湿地丛），导入 Blender 清理减面并统一明快 Stylized-PBR 后合入 `blender/hd/` |
| **体积与面数预算** | Ultra `track.glb` 目标 **`8 ~ 25 MB`**（若后续新增 4K 幕墙母版与 Tripo 雕塑，整体仍控制在 `≤ 120 MB` 红线内）；静态三角面目标 **`100k ~ 320k`**（远低于 Ultra `560k` 告警 / `720k` 硬上限） |
| **RustFS 分发与缓存** | 经 `pnpm assets:build-hd` 输出至本地 `build/hd-dist/tracks/shenzhen_bay/track.glb`，确认效果后由运维执行 `pnpm assets:sync-hd` 推送至 `s3://cycle-racing-hd/runtime/v1/`；客户端自动走 `/assets-hd/*` 流式代理与 IndexedDB 版本化增量缓存（`sw.js` 已排除 `/assets-hd/`） |
| **远端同步策略** | 本次实施先在本地完成 `blender/hd/tracks/shenzhen_bay.blend` 与 `build/hd-dist/` 产物校验与净空测试；未经确认**不自动推送**线上 K3s RustFS 桶 |

---

## 6. 验收清单

- [ ] `blender/data/shenzhen_bay_osm.json` 可离线复现，且 `THIRD_PARTY_NOTICES.md` 已注明 OSM ODbL 署名
- [ ] `blender/scripts/formal_track_shenzhen_bay.py` 生成的 `shenzhen_bay.blend` 通过 `export_track.py` 与 `validator.py`（零 ERROR）
- [ ] `pnpm assets:build` 与 `pnpm assets:build-hd` 均成功产出标准包与本地 Ultra HD 包（`shenzhen_bay`）
- [ ] `pnpm check:tracks`（含 `--hd`）确认零障碍、路面连续无异常凸起、Primitives ≤ 64、道具不侵占赛道
- [ ] Blender / 实机多角度渲染核验：望海路起终点、春茧弯道、春笋+后海 CBD 峡谷、南岸观海+深圳湾大桥、俯视全图（对比真实 OSM 海岸线与内湖相对方位）
- [ ] `pnpm check` 与 `pnpm assets:test-pipeline` 全量通过
