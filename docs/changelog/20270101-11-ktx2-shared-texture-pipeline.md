# 20270101-11 — KTX2 显存压缩、跨 GLB 共享贴图库与全量重打包

- **日期**：2027-01-01
- **类型**：`feat` / `perf` / `test` / `chore`
- **关联规范**：[14-ultra-hd-blender-tripo-plan.md](../specs/14-ultra-hd-blender-tripo-plan.md)

## 变更摘要

1. **共享 KTX2 PBR 贴图库与跨 GLB 去重**（`scripts/build-assets-hd.mjs`）
   - 基于本地 `toktx v4.4.2`（无需 `sudo`），将 32 张 `blender/textures-4k/final/*.png` 母版单次编码为 `build/hd-dist/textures/*.ktx2`（`72.32 MB`）：
     - 4K 主 `*_albedo`（`bark_albedo` 2K、`plaster*_albedo` 1K）：ETC1S `clevel=2, qlevel=255`（sRGB）；
     - 2K 全部 `*_normal`：线性 UASTC `quality=2, rdo=1.5, zcmp=12`；
     - 1K 全部 `*_rough`：线性 ETC1S `clevel=2, qlevel=220`。
   - 从单个 GLB 中剥离共享贴图，仅将引用、UV 变换（`KHR_texture_transform`）、`texCoord`、wrap 模式与 `normalScale` 写入 `material.extras.hdTextures`。
   - 非共享内嵌贴图（广告牌、立面、横幅、霓虹灯、轮胎/布料法线）压缩为 `KHR_texture_basisu`（UASTC `q2 + zcmp 12`）；`palette_main` 与 `chibi_face` 严格豁免保持无损 PNG。
   - 新增 `--repack` 模式以跳过未变化的 Blender 导出，直接重打包 KTX2 与 `catalog-hd.json`。
2. **本地 Basis 解码器与客户端共享缓存**（零 CDN）
   - 将 Three.js `0.188.0` 的 `basis_transcoder.{js,wasm}`（56 KB + 515 KB）复制至 `packages/client/public/basis/`。
   - `AssetManager` 接入 `KTX2Loader`（由 `TrackScene` 构造时调用 `configureKtx2(renderer)` 探测 BC7/ASTC/ETC2/S3TC 支持），新增 `hdSharedTextures` 与并发去重的 `hdSharedTexturePromises`；带 UV 变换的材质通过 `clone()` 共用同一 GPU `Source`；`releaseHdAssets()` 按代际安全释放，不重复销毁共享纹理或 `MAT_Palette`。
   - `main.ts` 仅在 `totalBytes >= 2 MB` 时显示 `toast.hdLoading`，消除小道具 `0.1 / 0.1 MB` 闪现。
3. **代理与同步脚本支持 `.ktx2`**
   - `packages/server/src/http/hdAssetsProxy.ts` 白名单新增 `/^textures\/[A-Za-z0-9_-]{1,64}\.ktx2$/` 与 `image/ktx2` MIME。
   - `scripts/sync-assets-hd.mjs` 补充 `.ktx2` 的 `image/ktx2` Content-Type 与 `immutable` 缓存头。
4. **单测补强**
   - `AssetManager.test.ts` 新增并发共享 KTX2 去重、`KHR_texture_transform` / `normalScale` 保留及 `releaseHdAssets()` 单次释放用例。
   - `hdAssetsProxy.test.ts` 新增 `textures/*.ktx2` 放行与路径穿越/非 `.ktx2` 拒绝用例。

## 实测对比

| 指标 | 旧包（4K WebP + 2K PNG 内嵌） | 新包（共享 KTX2 + 内嵌 KTX2） |
| --- | ---: | ---: |
| `build/hd-dist` 全量 38 资产总体积 | `365 MB` | **`100.23 MB`** |
| `sunny_seaside/track.glb` | `95.81 MB` | **`4.1 MB`** |
| `lifeguard_tower.glb` / `rock.glb` / `spectator_stand.glb` | `24.87` / `21.97` / `22.11 MB` | **`165.5` / `60.3` / `504.3 KB`** |
| `sunny_seaside` + 7 道具首次总下载 | `~194 MB` | **`68.47 MB`** |
| `sunny_seaside` + 7 道具共享贴图 GPU 显存（含 mipmap） | `~2,102 MB` | **`~131.3 MB`** |

## 验证

- `pnpm check` 通过（55 篇文档零断链、零原生 `<select>`、typecheck、全量单测与构建均通过，`dist/basis/basis_transcoder.{js,wasm}` 就绪）。
- RustFS `runtime/v1/` 同步与在线 `ego-browser` 验收在上传推送后执行记录。
