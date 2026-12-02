# App_Newspaper · Morning & Evening Newspaper

个人资讯电子报，每日 **08:00 / 20:00 SGT** 自动更新，通过受保护的私人领域入口阅读（顶部支持太阳/月亮图标切换早晚报）：

- **默认入口（最新一期）**：https://jonathanzhuxh.github.io/app_newspaper/
- **Morning Newspaper（早报直达）**：https://jonathanzhuxh.github.io/app_newspaper/morning.html
- **Evening Newspaper（晚报直达）**：https://jonathanzhuxh.github.io/app_newspaper/evening.html

## 内容结构

### 开头固定速览
1. **报头时间栏**：运行日期、运行时间、生成时间
2. **气象状况**：新加坡今日天气、气温、24 小时 PSI、1 小时 PM2.5（NEA / Haze.sg）
3. **汇率信息**：`SGD / CNY`、`SGD / USD` 及较昨日涨跌幅（Frankfurter / ECB）
4. **金州勇士 · 最新比分**：最新赛果、战绩与下场赛程
5. **SpaceX · 猎鹰与龙飞船**：最新猎鹰火箭发射/回收与龙飞船动态

### 正文章节
- **本地新闻**：新加坡本地新闻、民生与社区动态
- **军队动态**：新加坡国防部（MINDEF）与武装部队（SAF）动态
- **专题跟踪**：新加坡重大工程与城市规划进展
- **SpaceX**：Starship、Starbase 产线/测试与公司动态
- **全球航天**：全球其他航天发射与政策动态（排除 SpaceX）
- **小嶋阳菜**（*Morning Newspaper 早报专属*）：动态追踪与 Her lip to 渠道口碑表
- **金州勇士**（*Evening Newspaper 晚报专属*）：比赛复盘、技战术与球员分析及技术统计表

## 目录与自动化说明

- `template/`：`morning-template.html` 与 `evening-template.html`（早/晚报独立模板）
- `scripts/brief_helper.py`：本地辅助脚本（自动拉取时间、天气、汇率、RSS 参考，并渲染提交推送）
- `BRIEF_SPEC.md`：简报生成规范与模板占位符说明
- `memory/memory-log.md`：近期已播报新闻去重与状态基线（**仅保存在本机，不提交**）
- `.github/workflows/daily-brief.yml`：GitHub Pages 阅读器部署工作流

## 加密发布

- 仓库中**不再包含明文**：`index.html` / `morning.html` / `evening.html` / `memory/` 仅存在于本机（已 `.gitignore`）。
- `brief_helper.py publish` 把三份 HTML 打包后用 `newspaper-key.json` 里的 **RSA 公钥**加密成 `editions.enc.json` 再 push（需要本机有 `node`）。
- 阅读器在你登录私人领域后（任何设备）自动解密，无需额外令牌。
- 初始配置：私人领域 → 档案管理 → 应用加密密钥 → 下载 `newspaper-key.json` → 放到仓库根目录并提交。缺少该文件时发布会中止，绝不推送明文。
