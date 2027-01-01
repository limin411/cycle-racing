# Third-Party Notices & Asset Attribution

本项目（Cycle Racing）的源代码以 [MIT License](./LICENSE) 发布。以下说明项目所含素材与主要开源依赖的来源及许可情况。

## 3D 贴图与美术资产

### 1. CC0 PBR 源贴图（`blender/textures/cc0/`）

以下 9 组基础材质贴图（每组含 `albedo` / `normal` / `rough` 共 27 张）来源于 **Poly Haven**，遵循 **CC0 1.0 Universal (Public Domain)** 许可，并经 `blender/scripts/build_textures.py` 调色加工为 Stylized-PBR 成品贴图（输出至 `blender/textures/final/`）：

- `asphalt`
- `bark`
- `concrete`
- `grass`
- `plaster`
- `rock`
- `roof`
- `sand`
- `wood`

### 2. 原创插画与程序化资产

- `blender/textures/art/` 中的广告牌、霓虹招牌、建筑立面与起跑拱门横幅贴图为本项目定制生成的原创美术贴图。
- `blender/scripts/build_textures.py` 合成的程序化贴图（如角色表情、车衣、加速带箭头、问号箱、轮胎纹路、湿路面粗糙度等）为本项目原创。
- `blender/{vehicles,props,tracks}/*.blend` 与 `packages/client/public/assets/**/*.glb` 均为本项目构建/导出产物。

## 音频资产

- 背景音乐（`packages/client/src/audio/BgmPlayer.ts`）与游戏音效均由 **Web Audio API 实时程序化合成**，不包含任何第三方版权音频文件。

## 主要开源依赖

| 依赖 | 许可证 | 用途 |
| :--- | :--- | :--- |
| [three](https://github.com/mrdoob/three.js) | MIT | 3D 渲染与后处理 |
| [ws](https://github.com/websockets/ws) | MIT | Node.js WebSocket 服务端 |
| [qrcode](https://github.com/soldair/node-qrcode) | MIT | 局域网加入二维码生成 |
| [@gltf-transform/core, extensions, functions](https://github.com/donmccurdy/glTF-Transform) | MIT | glTF 优化、去重与纹理压缩 |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) | MIT | Meshopt 几何压缩与解码 |
| [sharp](https://github.com/lovell/sharp) | Apache-2.0 | 构建期贴图 WebP/PNG 处理 |
| [vite](https://github.com/vitejs/vite) | MIT | 前端开发与打包 |
| [typescript](https://github.com/microsoft/TypeScript) | Apache-2.0 | 类型检查与编译 |
| [vitest](https://github.com/vitest-dev/vitest) | MIT | 单元测试 |

各依赖的完整版权声明与许可证文本请以对应 npm 包内附带的文件为准。
