# Newspaper 简报生成规范（极简本机流程）

本仓库已内置轻量辅助脚本 `scripts/brief_helper.py`，自动完成**时间计算、新加坡气象抓取、汇率与涨跌幅计算、模板渲染、去重日志更新、以及防休眠 `git push`**。

## 一、三步极简执行流程

1. **拉取最新仓库并获取基础数据**（约 2 秒，无需 AI 搜索天气与汇率）：
   ```bash
   git pull --rebase origin main
   python3 scripts/brief_helper.py base --edition morning   # 早报；晚报改为 evening
   ```
   脚本输出 `RUN_DATE`、`RUN_TIME`、`GENERATED_TIME`、天气、汇率及 `rss_hints`（CNA 新加坡最新条目 + Launch Library 2 发射排期）。

2. **联网补全新闻并写入 JSON 文件**（例如 `/tmp/brief_content.json`）：
   参考 `memory/memory-log.md` 去重，补齐对应版本的栏目内容：
   - **开头固定速览（早/晚报通用）**：
     - `GSW_LATEST_SCORE`：金州勇士最新比分、当前战绩与下一场赛程一句话速览
     - `SPACEX_FALCON_LATEST`：最新猎鹰火箭发射与回收动态（一句话）
     - `SPACEX_DRAGON_LATEST`：最新龙飞船（载人/货运）发射与返回动态（一句话）
   - **正文章节（早/晚报通用）**：
     - `LOCAL_NEWS_ITEMS`：**本地新闻**（含榜鹅社区等新加坡本地新闻，`<li><strong>标题：</strong>正文（链接）</li>`）
     - `SAF_ITEMS`：**军队动态**（新加坡国防部 MINDEF 与 SAF）
     - `SPECIAL_TOPICS_ITEMS`：**专题跟踪**（仅追踪新加坡重大工程与城市规划：MRT/LRT、大士港、南北交通廊道 NSC、巴耶利峇空军基地 PLAB 迁移、长岛计划、南部濒水区等；**榜鹅社区不放这里，归入本地新闻**）
     - `SPACEX_ITEMS`：**SpaceX**（着重 Starship、Starbase 产线/测试、公司战略动态等）
     - `GLOBAL_SPACE_ITEMS`：**全球航天**（排除 SpaceX）
   - **早报专属（`morning`，不含【金州勇士】正文章节）**：
     - `HLT_ITEMS`、`HLT_TABLE_ROWS`、`HLT_TABLE_CAPTION`（**小嶋阳菜**）
   - **晚报专属（`evening`，不含【小嶋阳菜】正文章节）**：
     - `GSW_ITEMS`（着重**比赛复盘、技战术与球员分析**；最新比分已放开头速览）
     - `GSW_BOXSCORE_TITLE`、`GSW_BOXSCORE_ROWS`、`GSW_BOXSCORE_CAPTION`
   - **收尾字段（早/晚报通用）**：
     - `SOURCES_ITEMS`（参考来源 `<li>...</li>`）
     - `MEMORY_SUMMARY`（字符串数组，用于写入 `memory/memory-log.md`）

3. **一键渲染并推送**：
   ```bash
   python3 scripts/brief_helper.py publish --edition morning --json-file /tmp/brief_morning.json
   ```
   脚本会自动校验占位符、更新 `morning.html`（或 `evening.html`）、同步覆盖 `index.html`、更新 `memory/memory-log.md`，并在 macOS 上通过 `caffeinate -i` 防休眠执行 `git commit && git push origin main`。
