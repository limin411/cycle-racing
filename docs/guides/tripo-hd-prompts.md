# Tripo Studio 网页版出稿指南（Ultra HD 试点与全量道具）

> 配套规范：[14-ultra-hd-blender-tripo-plan.md](../specs/14-ultra-hd-blender-tripo-plan.md)
> 目的：让美术/开发者只需在 **Tripo 网页版** 拖入参考图、粘贴提示词、挑选满意初稿后，用两条命令即可精修入库、导出并发布到私有 RustFS。

---

> **实测账户限制提示（2027-01-01）**：Tripo Studio 免费账号（200 积分）下 `H3.5` 开纹理 `65` 积分/个、`H3.0` 开纹理 `35` 积分/个，且点击「导出」与 `DCC Bridge` 均受付费订阅限制（`专业版` `$13/月` 按年或 `$20/月`）。在未升级前，已先以纯 Blender 路线升级全部 5 车 + 6 赛道 + 6 个海滨核心道具（`blender/hd/` 并同步至私有 RustFS）；后续若订阅 Tripo Pro，再按本指南通过已启用的 `Tripo3d_Blender_Bridge` 推入 Blender 替换即可。

## 1. 通用操作步骤

1. 打开 **Tripo Studio**，选择 **Image to 3D（图生 3D）**，拖入本机 `build/tripo-ref/<prop_id>_front34.png`（由 `render_previews.py` 从当前正式资产渲染生成）。
2. 在风格/提示词末尾固定追加以下风格锚点（防止跑偏成写实做旧风）：
   > `stylized cartoon arcade game asset, clean chunky bevels, bright sunlit coastal candy palette, smooth clean PBR shading, no gritty photoreal dirt or rust, single isolated prop, centered`
3. 下载 **`.glb`** 原稿（保留最高/中高质量拓扑与原始贴图），放入：
   ```text
   build/tripo-raw/<prop_id>/raw.glb
   ```
4. 导入 Blender 5.3 精修并保存为 `blender/hd/props/<prop_id>.blend`：
   - 单位公制 `1 单位 = 1 米`，正面朝 **`-Y`**，`Ctrl+A → Rotation & Scale`。
   - 底部贴 **`Z = 0`**（`item_box` 和 `cloud` 例外保持几何正中心）。
   - 清理内部废面与非流形边，控制三角面在 Ultra 预算内（`hat_*` / `item_*` ≤ **20k**，装饰道具 ≤ **45k**）。
   - 检查贴图亮度与饱和度，确保与现有卡通骑手及阳光海滨色调统一；统一使用标准 **Principled BSDF**。
   - 如有动态子部件（如 `pedestrian` 的 `Arm` 手臂枢轴），拆件重新定轴。
5. 一键校验、压缩、上传至私有 RustFS（同时归档 `blender/hd/` 与 `build/tripo-raw/`）：
   ```bash
   pnpm assets:build-hd
   HD_ASSETS_S3_ENDPOINT=http://192.168.8.190:30910 \
     HD_ASSETS_S3_ACCESS_KEY="<key>" \
     HD_ASSETS_S3_SECRET_KEY="<secret>" \
     pnpm assets:sync-hd -- --verify --sources
   ```
   游戏服务端通过 `catalog-hd.json` 增量感知，**无需重启 K3s Pod 或重新构建镜像**，客户端刷新或重新切换「极高」即可生效。

---

## 2. 首批试点 6 个道具（`sunny_seaside`）

参考图路径：`build/tripo-ref/`（已为每个道具生成 `front34` 与 `side` 视图）。

| 道具 ID | 贴图上限 | 面数目标 | 参考图 | Tripo 建议提示词（在通用锚点前） |
| :--- | :--- | :--- | :--- | :--- |
| `lifeguard_tower` | 4K | 12k~30k | `lifeguard_tower_front34.png` | Bright white-and-coral wooden coastal lifeguard watchtower on sturdy stilts, crisp handrails, ladder, sloped shingle roof, red rescue buoy hanging on side, clean flat glass window frames |
| `rock` | 2K | 8k~25k | `rock_front34.png` | Chunky sculpted coastal granite boulder cluster with smooth stylized facets, subtle warm sunlit top, soft rounded sea-worn edges, minimal moss accent near base |
| `tree_palm` | 2K | 10k~28k | `tree_palm_front34.png` | Vibrant curved tropical beach palm tree with segmented warm brown bark trunk, lush layered arching green palm fronds, small cluster of coconuts |
| `sailboat` | 4K | 10k~28k | `sailboat_front34.png` | Charming stylized coastal wooden sailboat with curved white-and-blue hull, tall mast, taut triangular striped main sail and jib sail, deck railing |
| `beach_umbrella` | 2K | 4k~12k | `beach_umbrella_front34.png` | Open striped beach parasol umbrella (coral red and cream white panels) with wooden pole, rounded top finial, scalloped edge trim |
| `spectator_stand` | 4K | 15k~40k | `spectator_stand_front34.png` | Cheerful coastal arcade race spectator grandstand with tiered bench seating, striped canopy awning roof, metal railings and side stairs |

---

## 3. 真正 4K CC0 源贴图升级（可选，进一步提升路面/建筑特写）

仓库当前 `blender/textures/cc0/` 为 **1024×1024** Poly Haven CC0 贴图（9 套：`asphalt`、`bark`、`concrete`、`grass`、`plaster`、`rock`、`roof`、`sand`、`wood`）。如需更高近景纹理锐度：
1. 在 [Poly Haven Textures](https://polyhaven.com/textures) 挑选匹配的 **4K** CC0 贴图（`Diffuse`/`Normal GL`/`Rough`）。
2. 将原图按同名放入 `blender/textures-4k/`（已被 `.gitignore` 忽略，并通过 `pnpm assets:sync-hd -- --sources` 归档到 RustFS）。
3. 在 `blender/hd/tracks/*.blend` 中替换为 4K 贴图后执行 `pnpm assets:build-hd`，并在浏览器 DevTools 中实测显存占用（若超过舒适区，再为 `build-assets-hd.mjs` 接入 KTX2 压缩）。
