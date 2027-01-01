<p align="center">
  <a href="./README.md">English</a> | <a href="./README.zh-CN.md">简体中文</a> | <strong>繁體中文</strong>
</p>

# Cycle Racing

基於 **Three.js + Blender + Node.js WebSocket** 的區域網路（LAN）多人網頁 3D 街機自行車派對競速遊戲。房主一條指令開房，同一 Wi-Fi 下的 **PC 電腦（鍵盤）** 與 **手機（瀏覽器觸控，橫向 / 直向自適應）** 掃描 QR Code 零安裝即刻同場開賽。

![陽光海濱環道實機畫面](./docs/screenshots/sunny-seaside.png)

## 畫面預覽

| 加入房間與 3D 展示台 | 霓虹都市立交（夜間賽） |
| :---: | :---: |
| ![加入房間](./docs/screenshots/join.png) | ![霓虹都市立交](./docs/screenshots/neon-city.png) |

## 核心特色

- **區域網路零安裝同服混戰**：Node.js 服務自動偵測實體區域網路 IPv4 並在終端機與大廳產生 QR Code，PC 與手機掃碼即入；最多 **8 人同場**，支援 **AI 車手補位**（簡單 / 中等 / 困難三檔難度）與斷線自動託管。
- **街機騎乘與派對道具**：支援**吸尾流破風、搖車氮氣衝刺、跳台騰空**與溫和落後補償（Rubber-banding），內建 **6 種派對道具**（能量飲料、香蕉皮、滾動路障錐、側風陣風、破風護盾、尾流磁鐵）。
- **Stylized-PBR 3D 美術與資產管線**：
  - 2 輛正式自行車（`road_bike` 追風公路車、`mountain_bike` 山野山地車）及共用 IK 骨架騎士與 6 套動畫。
  - 4 款可穿戴派對頭飾（皇冠、頭盔、棒球帽、兔耳）與 14 種場景裝飾道具。
  - 2 條主題賽道：**陽光海濱環道**（`sunny_seaside`）與**霓虹都市立交**（`neon_city`），包含動態海面、天氣粒子、輝光後製與自適應解析度。
  - 完整 `Blender → .glb + .json → gltf-transform / Meshopt → catalog.json` 自動化驗證與建置管線（已內建建置好的 `.glb` 資產，執行遊戲**無須**安裝 Blender）。
- **程序化 Web Audio 音樂與音效**：零外部版權音訊檔案，內建 4 首原創 64 步循環合成 BGM（大廳、陽光海濱、霓虹夜賽、頒獎台結算），支援**最後一圈自動加速升調**、獨立靜音/音量與點唱機切換。
- **糖果風自訂 UI 與多語言**：內建 **English / 简体中文 / 繁體中文** 即時國際化切換與自動偵測，自訂彈出式下拉選單（`CustomSelect`，零原生 `<select>`）、PC 鍵位提示欄、**全螢幕模式**、畫質與音樂設定持久化；手機端預設開啟自動踩踏巡航，直向與橫向即時自適應。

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
│   └── build-assets.mjs  # 增量匯出、gltf-transform / Meshopt 壓縮與 catalog.json 同步腳本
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
| `pnpm typecheck` | 全倉庫 TypeScript 型別檢查（`shared` / `client` / `server`） |
| `pnpm test` | 執行全部 Vitest 單元測試 |
| `pnpm build` | 建置 `shared`、`server` 與 `client` 正式產物 |
| `pnpm start` | 啟動區域網路伺服器（預設監聽 `0.0.0.0:3000`） |
| `pnpm assets:build` | 增量匯出並壓縮 Blender 資產、更新 `catalog.json`（需 Blender；加 `-- --force` 強制全量重匯） |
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
