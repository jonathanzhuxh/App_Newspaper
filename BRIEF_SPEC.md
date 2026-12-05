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
   按下方「优先参考来源」查找并核对新闻，每期检查当期相关栏目的「固定社媒来源」，参考 `memory/memory-log.md` 去重，补齐对应版本的栏目内容：
   - **开头固定速览（早/晚报通用）**：
     - `GSW_LATEST_SCORE`：金州勇士最新比分、当前战绩与下一场赛程一句话速览
     - `SPACEX_FALCON_LATEST`：最新猎鹰火箭发射与回收动态（一句话）
     - `SPACEX_DRAGON_LATEST`：最新龙飞船（载人/货运）发射与返回动态（一句话）
   - **正文章节（早/晚报通用）**：
     - `LOCAL_NEWS_ITEMS`：**本地新闻**（新加坡本地新闻、民生与社区动态，`<li><strong>标题：</strong>正文（链接）</li>`）
     - `SAF_ITEMS`：**军队动态**（新加坡国防部 MINDEF 与 SAF）
     - `SPECIAL_TOPICS_ITEMS`：**专题跟踪**（仅追踪新加坡重大工程与城市规划：MRT/LRT、大士港、南北交通廊道 NSC、巴耶利峇空军基地 PLAB 迁移、长岛计划、南部濒水区等）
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

## 二、优先参考来源（生成流程第 2 步）

RSS、Atom 和媒体报道用来发现线索。固定检查相关官方账号和本人发布的公开社媒原帖；原帖是其自身公告、发言和现场素材的一手来源。日期、工程状态、赛果和发射结果以相应正式记录为准。下列来源是编辑优先级，不表示已接入 `base`；天气、空气质量、汇率及现有 `rss_hints` 保持原流程。

| 栏目 | 优先参考 | 补充与备用 |
| --- | --- | --- |
| 新加坡本地 | [CNA 新加坡 RSS](https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml&category=10416)（已接入）、[海峡时报新加坡 RSS](https://www.straitstimes.com/news/singapore/rss.xml)、[联合早报新加坡栏目](https://www.zaobao.com.sg/news/singapore) | [Mothership](https://mothership.sg/)补社区和民生（其 [RSS](https://mothership.sg/feed/) 严格 XML 解析未通过，先读网页）；[SFA 食品安全警报](https://www.sfa.gov.sg/rss/annual-listing-food-alerts)只在有相关更新时使用。早报 [RSSHub 路由](https://rsshub.app/zaobao/znews/singapore)未验证，先以原栏目为准。 |
| Punggol、交通与重大工程 | [JTC Punggol Digital District](https://www.jtc.gov.sg/about-jtc/news-and-stories?press-estate=punggol-digital-district)、[LTA 新闻室](https://www.lta.gov.sg/content/ltagov/en/newsroom.html)、[NParks 新闻](https://www.nparks.gov.sg/news)为官方网页；[URA 新闻稿 RSS](https://www.ura.gov.sg/Corporate/Media-Room/Media-Releases/rss.xml)、[MPA 新闻稿 RSS](https://www.mpa.gov.sg/feeds/media-releases)可直连 | [Land Transport Guru](https://landtransportguru.net/)补巴士、车站与线路细节，生效日期回官方核对；[商业时报](https://www.businesstimes.com.sg/rss-feeds)补企业与地产，按专题选取。 |
| MINDEF / SAF | [MINDEF 最新发布 RSS](https://www.mindef.gov.sg/news-and-events/latest-releases/rss.xml) | 以内文公告为准。 |
| SpaceX | [Launch Library 2](https://ll.thespacedevs.com/docs)给排期（已接入）；[SpaceX 发射页](https://www.spacex.com/launches/)核对发射时间与结果 | [NASASpaceflight 文章 RSS](https://www.nasaspaceflight.com/feed/)优先提供现场和行业线索；阅读器可读，Mac 直连待测，失败时用 [NSF YouTube Atom](https://www.youtube.com/feeds/videos.xml?channel_id=UCSUu1lih2RifWkKtDOJdsBA)。[Ars Technica Space](https://arstechnica.com/space/feed/)补技术背景。 |
| 全球航天 | [NASA 新闻 RSS](https://www.nasa.gov/news-release/feed/)、[ESA 最新新闻 RSS](https://www.esa.int/rss/latest-news-homepage.rss) | [JPL 新闻 RSS](https://www.jpl.nasa.gov/feeds/news/)补深空任务；与 NASA 和 SpaceX 栏目去重。 |
| 勇士 | [NBA 官方赛程及技术统计](https://www.nba.com/schedule/warriors)核对赛果、数据与下一场 | [Dubs Talk RSS](https://feeds.simplecast.com/XRRpWZze)和 [Golden State of Mind Atom](https://www.goldenstateofmind.com/rss/index.xml)补英文复盘和轮换分析；区分评论、传闻与事实。 |
| 品牌动态 | [Her lip to 新闻 Atom](https://herlipto.jp/blogs/news.atom)、[品牌运营公告 Atom](https://herlipto.jp/blogs/information.atom)、[yutori IR](https://yutori.tokyo/ir/news/) | 固定查小嶋阳菜本人和 Her lip to 官方社媒（见下节）。 |

- 同一事件在不同媒体、社媒或栏目出现，只留一次，优先链接原发公告或原创报道。转载不算第二个独立来源。
- 单源超时、被拒绝或返回过期条目时，改查官方网页或备用源；不要把旧内容当本期新闻，也不要把抓取失败当作没有新闻。付费内容只用已核实的公开信息，不推断正文。

## 三、固定社媒来源（X / Instagram）

在第 2 步按当期栏目检查以下公开账号。优先核对与报道相关的原创帖，引用时给原帖链接及发布时间。同一消息跨平台只收一次；账号转发的说法不因此变成其一手消息。

| 栏目 | X | Instagram |
| --- | --- | --- |
| SpaceX（早、晚） | [SpaceX](https://x.com/SpaceX) | [SpaceX](https://www.instagram.com/spacex/) |
| 全球航天（早、晚） | [NASA](https://x.com/NASA)、[ESA](https://x.com/esa) | [NASA](https://www.instagram.com/nasa/)、[ESA](https://www.instagram.com/europeanspaceagency/) |
| NBA / 勇士（早、晚核对速览；晚报用于正文） | [NBA](https://x.com/NBA)、[金州勇士](https://x.com/warriors) | [NBA](https://www.instagram.com/nba/)、[金州勇士](https://www.instagram.com/warriors/) |
| 小嶋阳菜 / Her lip to（早报） | [小嶋阳菜](https://x.com/kojiharunyan)、[Her lip to](https://x.com/Herlipto_info) | [小嶋阳菜](https://www.instagram.com/nyanchan22/)、[Her lip to](https://www.instagram.com/herlipto/) |

- 航天主要看首发公告、任务更新和现场影像；发射日期、状态和结果与任务官网核对。NBA 主要看联盟和球队的公告、声明、赛后发言及视频；比分和技术统计仍取官方比赛记录。品牌与本人原帖适合确认发布和发言，具体活动日期、销售或公司事项按对应官网或公告核对。
- 固定检查不等于固定刊登，也不等于自动抓取已接入。RSSHub 生成的订阅只有在验证能持续读取新帖后才作为读取渠道；若不可用，直接查公开原帖，仍无法核实则用官网或其他已验证来源，不阻塞出报。不得把读不到写成「没有更新」。
