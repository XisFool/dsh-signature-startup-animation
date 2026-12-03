# AGENTS.md

`dsh-signature-startup-animation` 是 DeepSeek Harness 桌面版启动动画插件（`dsh.manifestVersion: 1`，通过 `cordis.patch.yml` 注入）。

## 架构与硬约束

- **双半区边界**：
  - **Host 半区**（`src/index.js`）：监听 `webserver/index-inject`，向注入表推入 `global`（`__DSH_SPLASH_MODE__`）与内联 `script`（读取 `lib/boot.js` 文本）两行纯 JSON 数据。保持 `src/index.js` 零第三方运行时依赖（仅用 Node 内置模块与 `./decision.js`），确保本地路径 `link:` 安装时不依赖 `node_modules`。
  - **注入方式**：只使用 `global` 与内联 `script` 注入行；严禁使用 `script-src`（外部加载失败会 reject `__DSH_BOOT_READY__` 导致应用无法启动）。
  - **页面半区**（`src/boot.js` → `src/splash/`）：作为经典 `<script>` 在应用挂载前同步挂载全视口遮罩，消费并删除 `globalThis.__DSH_SPLASH_MODE__`，由 `src/decision.js`（`decide()`）结合 `sessionStorage` 与 `localStorage` 决定是否播放。存在 `#root` 时通过 `waitForWorkspace` 等待工作区挂载及两次 `requestAnimationFrame`（超时 `2400 ms`）后再创建 Canvas 2D，外层看门狗为 `12000 ms`。任何异常、跳过或超时路径都必须移除遮罩，绝不阻塞工作区显示。
- **构建产物随库分发**：`scripts/build.mjs` 使用 `esbuild` 将 `src/boot.js` 与 `assets/`（`config.json`、`signature.svg`、`whale.svg`）打包为单文件 IIFE `lib/boot.js`（并转义 `</script`）以及离线预览页 `lib/preview.html`。`lib/` 必须提交到仓库，供直接目录安装、`.tgz` 打包及单元测试直接读取。

## 开发与验证流程

修改 `src/` 或 `assets/` 后，必须先构建再运行测试，并在提交前验证全部通过：

```powershell
pnpm run build   # 重新生成 lib/boot.js 与 lib/preview.html
pnpm test        # 运行 test/index.test.mjs（node --test）
pnpm run check   # 校验 src/index.js 与 lib/boot.js 语法
```

- `package.json` 声明了 `"packageManager": "pnpm@11.28.5"`，`pnpm-workspace.yaml` 设置了 `allowBuilds.esbuild: false`（禁止改为放行构建脚本）。若当前环境 `corepack pnpm` 报版本不匹配，直接使用 `pnpm` 或 `node scripts/build.mjs` / `node --test`。
- 离线视觉调试可直接用浏览器打开 `lib/preview.html`。

## 配置、合规定界与提交约定

- `cordis.patch.yml` 的 `config.mode` 仅支持 `every`（默认）、`daily`、`off`（与 `src/decision.js` 中的 `MODES` 保持一致）。Host 仅在就绪时收集一次注入行，改配置后需完全退出应用再重启生效；做临时实机验证时应使用隔离配置副本，保持仓库默认 `every` 不变。
- 改动 `assets/` 或 `src/splash/` 时，需同步核对 `LICENSE` 与 `THIRD-PARTY-NOTICES.md` 中的 Hershey Script 1-stroke 声明及 DeepSeek 品牌素材规范。
- Git 提交信息使用中文。
