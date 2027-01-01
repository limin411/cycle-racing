# 贡献指南

感谢关注并参与 **Cycle Racing** 的开发！

## 本地开发流程

1. Fork 本仓库并创建功能分支：
   ```bash
   git checkout -b feat/your-feature
   ```
2. 安装依赖并确保基线检查通过：
   ```bash
   pnpm install
   pnpm typecheck && pnpm test && pnpm build
   ```
3. 提交 PR 前请确认以上三项检查均通过；若修改了 Blender 建模、导出器或资产管线脚本，请同时运行：
   ```bash
   BLENDER_PATH=/path/to/blender pnpm assets:build
   pnpm assets:test-pipeline
   ```

## 项目约定

- **UI 组件**：`packages/client` 中所有下拉选择统一使用 `CustomSelect` 组件，避免使用原生 `<select>` 以保持跨端视觉一致性。
- **灰盒样板保护**：请保留 `blender/` 下的 `graybox_road` 与 `graybox_oval` 资产，供管线自动化测试回归使用。
- **手工正式模型**：正式 `.blend` 已登记在 `blender/manual_assets.json` 中，`create_formal_assets.py` 默认跳过已存在的登记文件，避免误覆盖手工改动。
- **本地环境配置**：请勿提交本机绝对路径、局域网私钥、证书、`.agents/` 或 `.pi/` 等个人开发工具配置；如需自定义 Blender 路径，请使用环境变量 `BLENDER_PATH`。
- **设计文档变更**：如修改 `docs/tasks/activate/20261230-18-init/` 下的规范文档，请同步在对应 `changelog/` 中补充一条变更记录。
- **第三方素材**：新增贴图、模型或音频请确保许可清晰（优先 CC0 或原创），并同步更新 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。

## 提交信息风格

推荐使用 Conventional Commits 风格，例如：`feat:`、`fix:`、`docs:`、`chore:`、`refactor:`、`test:`。
