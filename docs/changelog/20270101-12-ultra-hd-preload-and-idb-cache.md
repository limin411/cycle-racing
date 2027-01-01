# 20270101-12 — Ultra HD 全量预加载、IndexedDB 版本化缓存与增量更新

- **日期**：2027-01-01
- **类型**：`feat` / `perf` / `test` / `docs`
- **关联规范**：[14-ultra-hd-blender-tripo-plan.md](../specs/14-ultra-hd-blender-tripo-plan.md)
- **关联提交**：`c69bd2d`、`2c95e1c`

## 背景

1. 玩家切换至「极高（Ultra）」画质后，原本仅加载当前赛道、当前车辆与对应道具，点击其他场景时才会临时拉取 10–18 MB 赛道 GLB 和新贴图，体验不够连贯。
2. 原先依赖浏览器 HTTP 磁盘缓存，容量与逐出策略不透明，也无法在设置里查看/清理已下载的高清包或按单文件版本精准增量更新。
3. 局域网部署多使用 `http://<IP>:30380`（非 Secure Context），`window.caches`（Cache API）与 Service Worker 不可用，需要同时兼容 HTTP 与 HTTPS 的本地二进制缓存方案。

## 变更摘要

1. **选择「极高」立即下载全部高清资源**（`c69bd2d`）
   - `AssetManager.preloadAllHdAssets()` 按「当前车辆 → 当前赛道 → 其余车辆 → 道具/头饰/装饰 → 其余赛道 → 独立共享贴图」顺序，以 **4 路并发**下载并解析 `catalog-hd.json` 中全部资源（当前全量约 `180.70 MB`：32 张共享 KTX2 贴图 `72.32 MB`、6 条赛道 `76.86 MB`、14 个装饰 `27.09 MB`、5 辆车 `3.42 MB`、5 个道具 `0.56 MB`、8 款头饰 `0.45 MB`）。
   - 切换至 `ultra` 时先刷新当前车辆与当前赛道为高清，随即无阻塞拉取剩余全部资源；浏览器已保存 `ultra` 设置刷新进入时同样在后台补齐。
   - 新增 `hdGeneration` 与 `AbortController`：切回低/中/高画质或调用 `releaseHdAssets()` 时立即中止在途下载并丢弃过期结果，不误触发 `toast.hdFallback`。
   - `AppUI` 新增独立非阻塞进度条 `#hd-progress-banner` 实时展示 `已下载 / 总大小 MB（百分比%）`，替代原有 FIFO 队列式 toast；同步补齐 `en` / `zh-CN` / `zh-TW` 文案。
2. **IndexedDB 版本化持久化缓存与增量更新**（`2c95e1c`）
   - 新增 `packages/client/src/engine/hdAssetCache.ts`（`cycle-racing-hd-cache` 双表：`meta` 存 `{ key, version, sizeBytes, updatedAt }`，`blobs` 存 `ArrayBuffer`），同时兼容局域网 `http://` 与 `https://`，继续保持 `packages/client/public/sw.js` 排除 `/assets-hd/`。
   - 事务内使用同步回调链读写，避免微任务导致的事务自动提交风险；无 `indexedDB` / 隐私模式 / 配额不足时静默降级为普通网络请求。
   - `AssetManager` 加载前对比本地 `version` 与 `catalog-hd.json` 的 `version`（`sha256` 前 12 位）：一致直接读本地缓存（零网络请求），变更则仅重下变更文件并覆盖；写入前执行 `buffer.slice(0)` 防止 KTX2 Worker 转移导致 `ArrayBuffer` detach。
   - 启用 `ultra` 且拿到有效 `catalog-hd.json` 后自动清理旧版本及已移除的孤儿条目；若本地缓存解析失败，自动删除并重新拉取一次自愈。
   - 桌面端设置面板新增 `#hd-cache-row`，展示当前高清缓存占用（MB）并提供「清理」按钮（复用 `settings-fs-btn` 糖果风样式）。

## 验证与部署

- `pnpm typecheck && pnpm test && pnpm build && pnpm check:ui && pnpm check:docs` 全部通过（`shared` 94、`client` 92、`server` 102 用例，新增 `hdAssetCache.test.ts` 3 项及 `AssetManager.test.ts` 4 项用例）。
- 已通过 `scripts/sync-remotes.mjs` 同步推送 `c69bd2d`、`2c95e1c` 至内网 `mirror` 与 GitHub `origin`。
- 已通过 `deploy/k3s/deploy.sh` 将镜像 `docker.io/library/cycle-racing:2c95e1c-20270101203825` 部署至 K3s（`http://192.168.8.190:30380`），所有冒烟检查通过，线上返回 `assets/index-B1TcU-b0.js` 与 `catalog-hd.json`（`Cache-Control: no-cache`）。
