<p align="center">
  <a href="./README.md">English</a> | <strong>简体中文</strong> | <a href="./README.zh-TW.md">繁體中文</a>
</p>

# Cycle Racing

基于 **Three.js + Blender + Node.js WebSocket** 的局域网（LAN）多人网页 3D 街机自行车派对竞速游戏。房主一条命令开房，同一 Wi-Fi 下的 **PC 电脑（键盘）** 与 **手机（浏览器触屏，横屏 / 竖屏自适应）** 扫码零安装即刻同屏开赛。

![阳光海滨环道实机画面](./docs/screenshots/sunny-seaside.png)

## 界面预览

| 加入房间与 3D 展示台 | 霓虹都市立交（夜间赛） |
| :---: | :---: |
| ![加入房间](./docs/screenshots/join.png) | ![霓虹都市立交](./docs/screenshots/neon-city.png) |

## 核心特性

- **局域网零安装同服混战**：Node.js 服务自动探测物理局域网 IPv4 并在终端与大厅生成二维码，PC 与手机扫码即入；最多 **8 人同场**，支持 **AI 车手补位**（简单 / 中等 / 困难三档难度）与断线自动托管。
- **街机骑行与聚会道具**：支持**吸尾流破风、摇车氮气冲刺、跳台腾空**与温和落后补偿（Rubber-banding），内置 **6 种聚会道具**（能量饮料、香蕉皮、滚动路障锥、侧风阵风、破风护盾、尾流磁铁）。
- **Stylized-PBR 3D 美术与资产管线**：
  - 2 辆正式自行车（`road_bike` 追风公路车、`mountain_bike` 山野山地车）及共享 IK 绑定骑手与 6 套动画。
  - 4 款可穿戴派对头饰（皇冠、头盔、棒球帽、兔耳）与 14 种场景装饰道具。
  - 2 条主题赛道：**阳光海滨环道**（`sunny_seaside`）与**霓虹都市立交**（`neon_city`），包含动态海面、天气粒子、辉光后处理与自适应分辨率。
  - 完整 `Blender → .glb + .json → gltf-transform / Meshopt → catalog.json` 自动化校验与构建管线（已内置构建好的 `.glb` 资产，运行游戏**无需**安装 Blender）。
- **程序化 Web Audio 音乐与音效**：零外部版权音频文件，内置 4 首原创 64 步循环合成 BGM（大厅、阳光海滨、霓虹夜赛、领奖台结算），支持**最后一圈自动加速升调**、独立静音/音量与点唱机切换。
- **糖果风自定义 UI 与多语言**：内置 **English / 简体中文 / 繁體中文** 实时国际化切换与自动识别，自定义弹出式下拉菜单（`CustomSelect`，零原生 `<select>`）、PC 键位提示栏、**全屏模式**、画质与音乐设置持久化；手机端默认开启自动踩踏巡航，横竖屏实时自适应。

## 快速开始

### 环境要求

- **Node.js**：推荐 `v24.x`（已验证 `v24.16.0`）
- **pnpm**：`12.x`（仓库通过 `packageManager` 声明 `pnpm@12.31.0`）
- **Blender**（可选）：仅在修改 `.blend` 模型或重新生成/导出资产时需要，推荐 **Blender 5.3+**（可用环境变量 `BLENDER_PATH` 指定可执行文件路径）。

### 构建并启动局域网服务

```bash
pnpm install
pnpm build
pnpm start
```

启动后终端会打印本机局域网地址、候选网卡列表与 ASCII 二维码。电脑浏览器打开或同 Wi-Fi 手机扫码即可加入房间开赛（默认端口 `3000`）。

支持通过命令行参数或环境变量指定监听网卡与端口：

```bash
# 命令行参数
pnpm start -- --host 192.168.1.25 --port 3000

# 环境变量
HOST=192.168.1.25 PORT=8080 pnpm start
```

### 局域网联机排障

- 请确保 PC 与手机连接同一 Wi-Fi / 局域网网段。
- 若手机无法访问，请检查路由器是否开启了 **AP 隔离（客户端隔离）**，以及系统防火墙是否放行对应 TCP 端口。
- 若本机存在代理 TUN 或虚拟网卡导致自动选错 IP，可使用 `--host` / `HOST` 手动覆盖。

### 开发模式

```bash
pnpm dev
```

`pnpm dev` 会并行启动 `@cycle-racing/server`（`tsx watch`）与 `@cycle-racing/client`（Vite 端口 `5173`，已代理 `/ws`、`/api`、`/health` 至 `127.0.0.1:3000`）。联调完整单端口局域网构建时，建议运行 `pnpm build && pnpm start`。

### Docker 部署

```bash
HOST=192.168.1.25 docker compose up --build
```

请将 `HOST` 设为宿主机局域网 IP，确保生成的二维码指向宿主机而非容器网桥地址。

## 操作说明

### PC 键盘

| 按键 | 功能 |
| :--- | :--- |
| `A` / `D` 或 `←` / `→` | 左右转向 |
| `W` / `↑` | 加速踩踏 |
| `S` / `↓` | 刹车 / 减速 |
| `Shift` / `J` / `K` | 氮气冲刺 / 起步爆发 |
| `Space` / `E` / `Enter` | 使用道具 |
| `C` / `B` | 后视镜视角 |
| `T` | 切换自动巡航踩踏 |
| `F` | 切换全屏模式 |
| `M` | 背景音乐静音 / 恢复 |

### 手机触屏与手柄

- 支持**竖屏与横屏自适应**。
- 手机端默认开启自动踩踏巡航，拇指区提供转向（按钮/摇杆两种模式，可在设置抽屉切换）、刹车、氮气冲刺与道具触发大按钮。
- 同时支持浏览器 Gamepad API 手柄输入。

## 项目结构

```text
cycle-racing/
├── packages/
│   ├── shared/     # 共享样条坐标、街机动力学、道具表、网络协议与资产目录元数据
│   ├── server/     # Node.js HTTP + WebSocket 权威房间服务器（30Hz 模拟）、AI 车手与局域网二维码
│   └── client/     # Three.js 渲染引擎、后处理、程序化 BGM/SFX、输入层与糖果风 UI（含 public/assets）
├── blender/
│   ├── scripts/    # Blender 资产生成、导出、校验、纹理加工与管线测试脚本
│   ├── textures/   # CC0 Poly Haven 源贴图、原创插画贴图与 Stylized-PBR 成品贴图
│   ├── palettes/   # 共享调色板资产
│   ├── vehicles/   # 车辆 .blend 源文件（含灰盒样板）
│   ├── props/      # 道具 / 头饰 / 路边装饰 .blend 源文件
│   └── tracks/     # 赛道 .blend 源文件（含灰盒环道）
├── scripts/
│   └── build-assets.mjs  # 增量导出、gltf-transform / Meshopt 压缩与 catalog.json 同步脚本
├── docs/           # 文档导航、游戏截图、规范设计文档与变更记录
├── .github/        # GitHub Actions CI 工作流
├── README.md
├── README.zh-CN.md
├── README.zh-TW.md
├── CONTRIBUTING.md
├── THIRD_PARTY_NOTICES.md
└── LICENSE
```

## 常用命令

| 命令 | 说明 |
| :--- | :--- |
| `pnpm check` | 运行全部门禁：文档断链、禁原生 `<select>`、`typecheck`、`test` 与 `build` |
| `pnpm check:docs` | 校验仓库内全部 Markdown 相对链接 |
| `pnpm check:ui` | 检查 `packages/client` 无原生 `<select>` |
| `pnpm typecheck` | 全仓库 TypeScript 类型检查（`shared` / `client` / `server`） |
| `pnpm test` | 运行全部 Vitest 单元测试 |
| `pnpm build` | 构建 `shared`、`server` 与 `client` 生产产物 |
| `pnpm start` | 启动局域网服务器（默认监听 `0.0.0.0:3000`） |
| `pnpm assets:build` | 增量导出并压缩 Blender 资产、更新 `catalog.json`（需 Blender；加 `-- --force` 强制全量重导） |
| `pnpm assets:generate-formal` | 运行正式资产程序化生成脚本（受 `blender/manual_assets.json` 保护） |
| `pnpm assets:generate-graybox` | 生成灰盒测试样板资产 |
| `pnpm assets:test-pipeline` | 运行 `blender/scripts/test_pipeline.py` 资产管线校验测试 |
| `pnpm git:sync-remotes` | 将当前分支同步推送到全部已配置远端（`-- --tags` 同步标签） |

> 在 Linux / Windows 或自定义安装位置使用 Blender 时，请通过环境变量 `BLENDER_PATH` 指定路径，例如：
> `BLENDER_PATH=/path/to/blender pnpm assets:build`

## 文档导航

完整文档索引见 [docs/README.md](./docs/README.md)：

- [设计规范与技术架构（`docs/specs/`）](./docs/specs/README.md)（简体中文）
- [历史变更记录（`docs/changelog/`）](./docs/changelog/README.md)（简体中文）
- [版本更新日志（`CHANGELOG.md`）](./CHANGELOG.md)
- [行为准则（英文）](./CODE_OF_CONDUCT.md)
- [安全策略（英文）](./SECURITY.md)
- [贡献指南（英文）](./CONTRIBUTING.md)
- [第三方声明与素材归属（英文）](./THIRD_PARTY_NOTICES.md)

## 开源协议

本项目采用 [MIT License](./LICENSE) 开源。
