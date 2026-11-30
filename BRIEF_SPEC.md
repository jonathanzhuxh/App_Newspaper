# Newspaper 简报生成规范（供本机定时任务读取）

本规范定义 **Morning Newspaper** 与 **Evening Newspaper** 的生成流程、模板映射、模块结构与占位符格式。

## 一、版本与模板映射

| 版本 | 目标名称 | 使用模板 | 输出文件 | 专属栏目 |
| :--- | :--- | :--- | :--- | :--- |
| 早报（08:00 SGT） | **Morning Newspaper** | `template/morning-template.html` | `morning.html`、`index.html` | **小嶋阳菜**（不含金州勇士） |
| 晚报（20:00 SGT） | **Evening Newspaper** | `template/evening-template.html` | `evening.html`、`index.html` | **金州勇士**（不含小嶋阳菜） |

> 每次生成完成后，同步更新 `memory/memory-log.md` 用于跨期去重，并将最新一期同步覆盖至 `index.html`，然后提交并推送至 `main` 分支（GitHub Actions 将自动部署至 GitHub Pages）。

## 二、模块顺序与内容要求

1. **模块 1 · 运行日期、时间、生成时间**（报头日期栏）
   - `{{RUN_DATE}}`：运行日期（如 `2026年11月30日（周一）`）
   - `{{RUN_TIME}}`：本次信息抓取窗口（如早报 `11-29 20:00 – 11-30 08:00 SGT`，晚报 `11-30 08:00 – 20:00 SGT`）
   - `{{GENERATED_TIME}}`：实际生成时间戳（如 `2026-11-30 08:12 SGT`）
2. **模块 2 · 气象状况**（新加坡，来源 NEA / Haze.sg）
   - `{{WEATHER_CONDITION}}`：今日天气概况
   - `{{TEMP_RANGE}}`：气温区间（如 `24–32°C`）
   - `{{PSI_RANGE}}`：24 小时 PSI（如 `43–53`）
   - `{{PM25_RANGE}}`：1 小时 PM2.5（如 `5–10 µg/m³`）
3. **模块 3 · 汇率信息**（仅保留 `SGD / CNY` 与 `SGD / USD`，需标注较昨日涨跌幅）
   - `{{FX_SOURCE_NOTE}}`：数据来源链接与说明（如 `<a href="..." target="_blank" rel="noopener noreferrer">Wise</a> · 中间价`）
   - `{{FX_SGD_CNY}}` / `{{FX_SGD_USD}}`：最新汇率数值（保留 4 位小数）
   - `{{FX_SGD_CNY_DIR}}` / `{{FX_SGD_USD_DIR}}`：涨跌方向样式类，取值为 `up`、`down` 或 `flat`
   - `{{FX_SGD_CNY_CHANGE}}` / `{{FX_SGD_USD_CHANGE}}`：较昨日涨跌幅（如 `▲ +0.12%`、`▼ -0.03%`、`— 0.00%`）
4. **模块 4 · 本地新闻**（`{{LOCAL_NEWS_ITEMS}}`）
   - 使用 `<li><strong>标题：</strong>正文（<a href="..." target="_blank" rel="noopener noreferrer">来源</a>）</li>` 格式；首条将自动作为焦点条目高亮。
5. **模块 5 · 军队动态**（`{{SAF_ITEMS}}`）
   - 新加坡国防部（MINDEF）及 SAF 动态；无新增时输出单条 `<li><strong>暂无新增动态：</strong>...</li>`。
6. **模块 6 · 专题跟踪**（`{{SPECIAL_TOPICS_ITEMS}}`）
   - 长期跟踪专题（如新加坡重大工程、城市规划、社区专题等）；无新增时输出单条 `<li><strong>暂无新增动态：</strong>...</li>`。
7. **模块 7 · SpaceX**（`{{SPACEX_ITEMS}}`）
   - Falcon 9 / Starship / Starbase / 公司动态；未经官方证实的社区情报可附加 `<span class="tag-unverified">[未经证实，仅供参考]</span>`。
8. **模块 8 · 全球航天**（`{{GLOBAL_SPACE_ITEMS}}`）
   - 排除 SpaceX 后的全球航天发射、政策与任务动态。
9. **早报专属 · 小嶋阳菜**（仅 `template/morning-template.html`）
   - `{{HLT_ITEMS}}`：小嶋阳菜及 Her lip to 近期动态与风评要点
   - `{{HLT_TABLE_ROWS}}`：渠道/单品数据表格行（`<tr><td>...</td><td class="num">...</td><td class="note">...</td></tr>`，母公司行使用 `<tr class="totals">`）
   - `{{HLT_TABLE_CAPTION}}`：表格数据截止时间与说明
10. **晚报专属 · 金州勇士**（仅 `template/evening-template.html`）
    - `{{GSW_MATCHUP_SUMMARY}}`：顶部赛果/战绩/下场预告横幅
    - `{{GSW_ITEMS}}`：比赛复盘、球员表现与伤病动态
    - `{{GSW_BOXSCORE_TITLE}}`：赛果技术统计表头标题
    - `{{GSW_BOXSCORE_ROWS}}`：球员技术统计行（合计行使用 `<tr class="totals">`）
    - `{{GSW_BOXSCORE_CAPTION}}`：数据来源与缺阵名单说明
11. **参考来源**（`{{SOURCES_ITEMS}}`）
    - 按正文出现顺序列出 `<li>来源机构 — <a href="..." target="_blank" rel="noopener noreferrer">文章标题</a></li>`。
