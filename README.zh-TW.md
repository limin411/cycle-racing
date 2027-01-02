<p align="center">
  <a href="./README.md">English</a> | <a href="./README.zh-CN.md">简体中文</a> | <strong>繁體中文</strong>
</p>

# Cycle Racing

基於 **Three.js + Blender + Node.js WebSocket** 的區域網路（LAN）多人網頁 3D 街機自行車派對競速遊戲。房主一條指令開房，同一 Wi-Fi 下的 **PC 電腦（鍵盤）** 與 **手機（瀏覽器觸控，橫向 / 直向自適應）** 掃描 QR Code 零安裝即刻同場開賽。

![深圳灣濱海環道實機畫面](./docs/screenshots/zh-TW/shenzhen-bay.png)

## 畫面預覽

| 加入房間與 3D 展示台 | 房間大廳與掃碼加入 |
| :---: | :---: |
| ![加入房間](./docs/screenshots/zh-TW/join.png) | ![房間大廳](./docs/screenshots/zh-TW/lobby.png) |

| 陽光海濱環道 | 霓虹都市立交（夜間賽） |
| :---: | :---: |
| ![陽光海濱環道](./docs/screenshots/zh-TW/sunny-seaside.png) | ![霓虹都市立交](./docs/screenshots/zh-TW/neon-city.png) |

| 蒼翠林道越野 | 雪山木屋小鎮 |
| :---: | :---: |
| ![蒼翠林道越野](./docs/screenshots/zh-TW/forest-trail.png) | ![雪山木屋小鎮](./docs/screenshots/zh-TW/snow-village.png) |

| 赤岩峽谷環道 | 雲端糖果樂園 |
| :---: | :---: |
| ![赤岩峽谷環道](./docs/screenshots/zh-TW/desert-canyon.png) | ![雲端糖果樂園](./docs/screenshots/zh-TW/sky-park.png) |

## 核心特色

- **區域網路零安裝同服混戰與 `/tv` 投屏導播**：Node.js 服務自動偵測實體區域網路 IPv4 並在終端機與大廳產生 QR Code，PC 與手機掃碼即入；最多 **8 人同場**，支援 **AI 車手補位**（簡單 / 中等 / 困難三檔難度）、斷線託管、大廳全員準備檢查，以及獨立唯讀 **`/tv` 大螢幕導播檢視**與玩家端/TV 端雙向切換。
- **6 種模式與 10 種派對道具**：支援**單場競速、積分大獎賽、淘汰賽、紅藍團隊對抗、瘋狂道具亂鬥、計時挑戰（含影子幽靈車）**；具備吸尾流破風、搖車氮氣衝刺、跳台騰空、輕度車型特性、溫和落後補償與 **10 種派對道具**（能量飲料、香蕉皮、滾動路障錐、側風陣風、破風護盾、尾流磁鐵、車群鈴鐺、偽裝道具箱、三連飲料、泥漿陷阱）。
- **Stylized-PBR 3D 美術與可選極高（4K / KTX2）高清包**：
  - **5 輛正式自行車**（`road_bike`、`mountain_bike`、`bmx_trick`、`cruiser_fat`、`aero_vintage`）及共用 IK 骨架騎士與 6 套動畫。
  - **8 款可穿戴派對頭飾**（皇冠、頭盔、棒球帽、兔耳、針織帽、牛仔帽、青蛙帽、派對帽）、**5 種道具模型**與 **21 種場景裝飾道具**（14 種卡通/動畫道具 + 7 種深圳灣 CC0 寫實亞熱帶植被）。
  - **7 條賽道**：6 條卡通主題賽道——**陽光海濱環道**（`sunny_seaside`）、**霓虹都市立交**（`neon_city`）、**蒼翠林道越野**（`forest_trail`）、**雪山木屋小鎮**（`snow_village`）、**赤岩峽谷環道**（`desert_canyon`）、**雲端糖果樂園**（`sky_park`），以及基於真實 OpenStreetMap 海岸線與地標的寫實海濱都市賽道——**深圳灣濱海環道**（`shenzhen_bay`，含春筍/春繭等地標與精細化幕牆裙樓、4K HDRI 天空、海灣/湖泊水體著色器、反平鋪 PBR 草坪與隨風搖曳的 CC0 棕櫚/榕樹/灌木），配天氣粒子、輝光後製與自適應解析度。
  - 桌面端可選**極高（Ultra HD）**畫質檔：透過 `/assets-hd/*` 串流代理按需從私有 RustFS / S3 儲存桶分發，內建**共用 KTX2 PBR 貼圖庫**與本機 Basis WASM 解碼器（零 CDN）；切換「極高」後**立即並行下載全部高清資源**並顯示即時總進度條，搭配相容區域網路 HTTP / HTTPS 的 **IndexedDB 版本化快取**，實現二次載入零請求、依單檔版本增量更新、孤兒清理、損壞自癒與設定面板一鍵清除快取。
  - 完整 `Blender → .glb + .json → gltf-transform / Meshopt → catalog.json` 自動化驗證與建置管線（已內建標準 `.glb` 資產，執行遊戲**無須**安裝 Blender）。
- **程序化 Web Audio 音樂與音效**：零外部版權音訊檔案，內建 **8 首原創 64 步循環合成 BGM**（大廳、陽光海濱、霓虹夜賽、晨霧林道、雪鎮黃昏、赤岩峽谷、雲端糖果、頒獎台結算），支援**自動跟隨場景、最後一圈自動加速升調**、獨立靜音/音量與點唱機切換。
- **糖果風自訂 UI、PWA 與維運**：內建 **English / 简体中文 / 繁體中文** 即時國際化切換與自動偵測，自訂彈出式下拉選單（`CustomSelect`，零原生 `<select>`）、糖果風開關元件、PC 鍵位提示欄、**全螢幕模式**、設定持久化與手機直橫向自適應；支援可選 **PostgreSQL** 持久化（戰績/幽靈錄影/匿名檔案）、活動客製化與 `ADMIN_TOKEN` 管理介面、PWA 離線殼快取（排除 `/assets-hd/*`）、**K3s 部署清單**與 **Jenkins CI/CD**。

## 快速開始

### 環境需求

- **Node.js**：建議 `v24.x`（已驗證 `v24.16.0`）
- **pnpm**：`12.x`（倉庫透過 `packageManager` 宣告 `pnpm@12.31.0`）
- **Blender**（選用）：僅在修改 `.blend` 模型或重新產生/匯出資產時需要，建議 **Blender 5.3+**（可透過環境變數 `BLENDER_PATH` 指定執行檔路徑）。

### 建置並啟動區域網路服務

```bash
pnpm install
pnpm build
pnpm start
```

啟動後終端機會印出本機區域網路網址、候選網卡清單與 ASCII QR Code。電腦瀏覽器開啟或同 Wi-Fi 手機掃碼即可加入房間開賽（預設連接埠 `3000`）。

支援透過命令列參數或環境變數指定監聽網卡與連接埠：

```bash
# 命令列參數
pnpm start -- --host 192.168.1.25 --port 3000

# 環境變數
HOST=192.168.1.25 PORT=8080 pnpm start
```

### 區域網路連線排障

- 請確保 PC 與手機連接同一 Wi-Fi / 區域網路網段。
- 若手機無法連線，請確認路由器是否已關閉 **AP 隔離（用戶端隔離）**，以及系統防火牆是否已放行對應 TCP 連接埠。
- 若本機存在代理 TUN 或虛擬網卡導致自動選錯 IP，可使用 `--host` / `HOST` 手動覆寫。

### 開發模式

```bash
pnpm dev
```

`pnpm dev` 會並行啟動 `@cycle-racing/server`（`tsx watch`）與 `@cycle-racing/client`（Vite 連接埠 `5173`，已代理 `/ws`、`/api`、`/health` 至 `127.0.0.1:3000`）。驗證完整單一連接埠區域網路建置時，建議執行 `pnpm build && pnpm start`。

### Docker 部署

```bash
HOST=192.168.1.25 docker compose up --build
```

請將 `HOST` 設為宿主機區域網路 IP，確保產生的 QR Code 指向宿主機而非容器橋接位址。

## 操作說明

### PC 鍵盤

| 按鍵 | 功能 |
| :--- | :--- |
| `A` / `D` 或 `←` / `→` | 左右轉向 |
| `W` / `↑` | 加速踩踏 |
| `S` / `↓` | 煞車 / 減速 |
| `Shift` / `J` / `K` | 氮氣衝刺 / 起步爆發 |
| `Space` / `E` / `Enter` | 使用道具 |
| `C` / `B` | 後視鏡視角 |
| `T` | 切換自動巡航踩踏 |
| `F` | 切換全螢幕模式 |
| `M` | 背景音樂靜音 / 恢復 |

### 手機觸控與手把

- 支援**直向與橫向自適應**。
- 手機端預設開啟自動踩踏巡航，拇指區提供轉向（按鈕/搖桿兩種模式，可在設定抽屜切換）、煞車、氮氣衝刺與道具觸發大按鈕。
- 同時支援瀏覽器 Gamepad API 遊戲手把輸入。

## 專案結構

```text
cycle-racing/
├── packages/
│   ├── shared/     # 共用樣條座標、街機動力學、道具表、網路協定與資產目錄中繼資料
│   ├── server/     # Node.js HTTP + WebSocket 權威房間伺服器（30Hz 模擬）、AI 車手與區域網路 QR Code
│   └── client/     # Three.js 渲染引擎、後製、程序化 BGM/SFX、輸入層與糖果風 UI（含 public/assets）
├── blender/
│   ├── scripts/    # Blender 資產產生、匯出、驗證、貼圖加工與管線測試腳本
│   ├── textures/   # CC0 Poly Haven 來源貼圖、原創插畫貼圖與 Stylized-PBR 成品貼圖
│   ├── palettes/   # 共用色盤資產
│   ├── vehicles/   # 車輛 .blend 原始檔（含灰盒樣板）
│   ├── props/      # 道具 / 頭飾 / 路邊裝飾 .blend 原始檔
│   └── tracks/     # 賽道 .blend 原始檔（含灰盒環道）
├── scripts/
│   ├── build-assets.mjs      # 標準資產增量匯出、Meshopt 壓縮與 catalog.json 同步腳本
│   ├── build-assets-hd.mjs   # 可選極高畫質 4K/KTX2 匯出與共用貼圖庫重打包腳本
│   ├── sync-assets-hd.mjs    # 私有 RustFS / S3 高清資源桶 SigV4 同步腳本
│   └── scaffold-mod.mjs      # 社群 Mod 腳手架產生腳本
├── deploy/k3s/     # K3s 部署清單、自動化 deploy.sh 與維運說明
├── Jenkinsfile     # 區域網路 K3s 宣告式 CI/CD 流水線
├── docs/           # 文件導覽、遊戲截圖、規範設計文件與變更紀錄
├── .github/        # GitHub Actions CI 工作流程
├── README.md
├── README.zh-CN.md
├── README.zh-TW.md
├── CONTRIBUTING.md
├── THIRD_PARTY_NOTICES.md
└── LICENSE
```

## 常用指令

| 指令 | 說明 |
| :--- | :--- |
| `pnpm check` | 執行全部檢查：文件斷鏈、禁原生 `<select>`、`typecheck`、`test` 與 `build` |
| `pnpm check:docs` | 驗證倉庫內全部 Markdown 相對連結 |
| `pnpm check:ui` | 檢查 `packages/client` 無原生 `<select>` |
| `pnpm check:tracks` | 檢查產生賽道的路面淨空與障礙物避讓 |
| `pnpm typecheck` | 全倉庫 TypeScript 型別檢查（`shared` / `client` / `server`） |
| `pnpm test` | 執行全部 Vitest 單元測試 |
| `pnpm build` | 建置 `shared`、`server` 與 `client` 正式產物 |
| `pnpm start` | 啟動區域網路伺服器（預設監聽 `0.0.0.0:3000`） |
| `pnpm assets:build` | 增量匯出並壓縮標準 Blender 資產、更新 `catalog.json`（需 Blender；加 `-- --force` 強制全量重匯） |
| `pnpm assets:build-hd` | 建置可選極高畫質共用 KTX2 資產包（加 `-- --repack` 跳過未變更 Blender 匯出） |
| `pnpm assets:sync-hd` | 將高清執行期包與 `catalog-hd.json` 同步上傳至私有 RustFS / S3 儲存桶 |
| `pnpm mod:scaffold` | 產生社群 Mod 目錄範本 |
| `pnpm assets:generate-formal` | 執行正式資產程序化產生腳本（受 `blender/manual_assets.json` 保護） |
| `pnpm assets:generate-graybox` | 產生灰盒測試樣板資產 |
| `pnpm assets:test-pipeline` | 執行 `blender/scripts/test_pipeline.py` 資產管線驗證測試 |
| `pnpm git:sync-remotes` | 將目前分支同步推送到全部已設定遠端（`-- --tags` 同步標籤） |

> 在 Linux / Windows 或自訂安裝位置使用 Blender 時，請透過環境變數 `BLENDER_PATH` 指定路徑，例如：
> `BLENDER_PATH=/path/to/blender pnpm assets:build`

## 文件導覽

完整文件索引請參閱 [docs/README.md](./docs/README.md)：

- [設計規範與技術架構（`docs/specs/`）](./docs/specs/README.md)（簡體中文）
- [歷史變更紀錄（`docs/changelog/`）](./docs/changelog/README.md)（簡體中文）
- [版本更新日誌（`CHANGELOG.md`）](./CHANGELOG.md)
- [行為準則（英文）](./CODE_OF_CONDUCT.md)
- [安全政策（英文）](./SECURITY.md)
- [貢獻指南（英文）](./CONTRIBUTING.md)
- [第三方聲明與素材歸屬（英文）](./THIRD_PARTY_NOTICES.md)

## 開源授權

本專案採用 [MIT License](./LICENSE) 開源授權。
