# Newspaper

个人资讯电子报，每日 **08:00 / 20:00 SGT** 更新，通过私人领域入口阅读（顶部太阳/月亮图标切换早晚报）：

- **默认入口（最新一期）**：https://jonathanzhuxh.github.io/app_newspaper/
- **Morning Newspaper**：https://jonathanzhuxh.github.io/app_newspaper/morning.html
- **Evening Newspaper**：https://jonathanzhuxh.github.io/app_newspaper/evening.html

## 架构与加密

- **前端与密文**：本仓库仅存放阅读器、`newspaper-key.json` 与密文 `editions.enc.json`，不含明文简报或去重日志。
- **统一信封加密**：与 Career Studio、Private History 共用 `/private/envelope.js`。本机发布脚本仅使用 RSA 公钥加密，任意设备登录私人领域后自动解密。
- **本机保留文件**（已 `.gitignore`）：`index.html`、`morning.html`、`evening.html`、`memory/memory-log.md`。

## 目录与发布

- `template/`：早报与晚报 HTML 模板。
- `scripts/brief_helper.py`：拉取气象、汇率与 RSS 参考，渲染本机 HTML、更新去重日志，并调用 `scripts/encrypt-envelope.mjs` 加密生成 `editions.enc.json` 后推送（本机需安装 Node.js）。
- `BRIEF_SPEC.md`：简报栏目与占位符规范。
- `.github/workflows/daily-brief.yml`：部署静态阅读器到 GitHub Pages。

## 首次配置

1. 在私人领域 `/private/settings/` 的「应用加密密钥」生成 `newspaper-key.json`，放入仓库根目录并提交。缺少该文件时发布会中止，不会推送明文。
2. 在运行定时任务的 Mac 上安装 Node.js（官方安装包或 Homebrew），拉取最新代码即可。
