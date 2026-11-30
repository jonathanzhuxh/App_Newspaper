#!/usr/bin/env python3
"""Automated Morning / Evening Newspaper generator for GitHub Actions."""

from __future__ import annotations

import json
import os
import re
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

SGT = ZoneInfo("Asia/Singapore")
REPO_ROOT = Path(__file__).resolve().parent.parent

WEEKDAYS_ZH = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]

WEATHER_ZH_MAP = {
    "thundery showers": "雷阵雨",
    "afternoon thundery showers": "午后雷阵雨",
    "late morning and early afternoon thundery showers": "上午晚些至午后雷阵雨",
    "morning thundery showers": "早间雷阵雨",
    "passing showers": "阵雨",
    "showers": "阵雨",
    "light rain": "小雨",
    "moderate rain": "中雨",
    "heavy rain": "大雨",
    "partly cloudy": "多云",
    "partly cloudy (day)": "多云",
    "partly cloudy (night)": "夜间多云",
    "cloudy": "阴天",
    "overcast": "阴天",
    "fair": "晴朗",
    "fair (day)": "晴朗",
    "fair (night)": "晴朗",
    "fair and warm": "晴热",
    "windy": "有风",
    "hazy": "有霾",
    "slightly hazy": "轻度烟霾",
}


def http_get_text(url: str, timeout: int = 20) -> str:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "NewspaperGitHubBot/1.0 (+https://github.com/jonathanzhuxh/Newspaper)"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def http_get_json(url: str, timeout: int = 20) -> dict:
    return json.loads(http_get_text(url, timeout=timeout))


def translate_weather(forecast: str) -> str:
    key = forecast.strip().lower()
    if key in WEATHER_ZH_MAP:
        return WEATHER_ZH_MAP[key]
    for k, v in WEATHER_ZH_MAP.items():
        if k in key:
            return v
    return forecast.strip() or "多云"


def fetch_weather() -> dict[str, str]:
    result = {
        "WEATHER_CONDITION": "多云",
        "TEMP_RANGE": "24–32°C",
        "PSI_RANGE": "40–55",
        "PM25_RANGE": "5–15 µg/m³",
    }
    try:
        w = http_get_json("https://api.data.gov.sg/v1/environment/24-hour-weather-forecast")
        gen = w["items"][0]["general"]
        result["WEATHER_CONDITION"] = translate_weather(gen.get("forecast", ""))
        temp = gen.get("temperature", {})
        if "low" in temp and "high" in temp:
            result["TEMP_RANGE"] = f"{temp['low']}–{temp['high']}°C"
    except Exception as exc:
        print(f"[warn] weather forecast fetch failed: {exc}", file=sys.stderr)

    try:
        psi = http_get_json("https://api.data.gov.sg/v1/environment/psi")
        vals = [int(v) for v in psi["items"][0]["readings"]["psi_twenty_four_hourly"].values()]
        result["PSI_RANGE"] = f"{min(vals)}–{max(vals)}" if min(vals) != max(vals) else str(min(vals))
    except Exception as exc:
        print(f"[warn] PSI fetch failed: {exc}", file=sys.stderr)

    try:
        pm25 = http_get_json("https://api.data.gov.sg/v1/environment/pm25")
        vals = [int(v) for v in pm25["items"][0]["readings"]["pm25_one_hourly"].values()]
        result["PM25_RANGE"] = f"{min(vals)}–{max(vals)} µg/m³" if min(vals) != max(vals) else f"{min(vals)} µg/m³"
    except Exception as exc:
        print(f"[warn] PM2.5 fetch failed: {exc}", file=sys.stderr)

    return result


def format_fx_delta(cur: float, prev: float) -> tuple[str, str]:
    pct = ((cur - prev) / prev) * 100.0 if prev else 0.0
    if pct > 0.005:
        return "up", f"▲ +{pct:.2f}%"
    if pct < -0.005:
        return "down", f"▼ {pct:.2f}%"
    return "flat", "— 0.00%"


def fetch_fx() -> dict[str, str]:
    start = (datetime.now(timezone.utc) - timedelta(days=10)).strftime("%Y-%m-%d")
    url = f"https://api.frankfurter.app/{start}..?from=SGD&to=CNY,USD"
    try:
        data = http_get_json(url)
        dates = sorted(data.get("rates", {}).keys())
        if len(dates) >= 2:
            latest = data["rates"][dates[-1]]
            prev = data["rates"][dates[-2]]
            cny_cur, cny_prev = float(latest["CNY"]), float(prev["CNY"])
            usd_cur, usd_prev = float(latest["USD"]), float(prev["USD"])
            cny_dir, cny_chg = format_fx_delta(cny_cur, cny_prev)
            usd_dir, usd_chg = format_fx_delta(usd_cur, usd_prev)
            return {
                "FX_SOURCE_NOTE": f'<a href="https://www.frankfurter.app/" target="_blank" rel="noopener noreferrer">Frankfurter (ECB)</a> · {dates[-1]}',
                "FX_SGD_CNY": f"{cny_cur:.4f}",
                "FX_SGD_CNY_DIR": cny_dir,
                "FX_SGD_CNY_CHANGE": cny_chg,
                "FX_SGD_USD": f"{usd_cur:.4f}",
                "FX_SGD_USD_DIR": usd_dir,
                "FX_SGD_USD_CHANGE": usd_chg,
            }
    except Exception as exc:
        print(f"[warn] Frankfurter FX fetch failed: {exc}", file=sys.stderr)

    return {
        "FX_SOURCE_NOTE": "数据暂不可用",
        "FX_SGD_CNY": "—",
        "FX_SGD_CNY_DIR": "flat",
        "FX_SGD_CNY_CHANGE": "—",
        "FX_SGD_USD": "—",
        "FX_SGD_USD_DIR": "flat",
        "FX_SGD_USD_CHANGE": "—",
    }


def fetch_rss_snippets() -> str:
    snippets: list[str] = []
    try:
        xml_text = http_get_text(
            "https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml&category=10416"
        )
        root = ET.fromstring(xml_text)
        items = root.findall(".//item")[:10]
        snippets.append("### CNA Singapore 最新 RSS：")
        for it in items:
            title = (it.findtext("title") or "").strip()
            link = (it.findtext("link") or "").strip()
            pub = (it.findtext("pubDate") or "").strip()
            if title and link:
                snippets.append(f"- {title} ({pub}) -> {link}")
    except Exception as exc:
        print(f"[warn] CNA RSS fetch failed: {exc}", file=sys.stderr)

    try:
        ll = http_get_json("https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=8")
        snippets.append("\n### Launch Library 2 近期发射排期：")
        for r in ll.get("results", []):
            name = r.get("name", "")
            net = r.get("net", "")
            status = (r.get("status") or {}).get("abbrev", "")
            pad = ((r.get("pad") or {}).get("name")) or ""
            snippets.append(f"- {name} | NET: {net} | Status: {status} | Pad: {pad}")
    except Exception as exc:
        print(f"[warn] Launch Library 2 fetch failed: {exc}", file=sys.stderr)

    return "\n".join(snippets)


def call_gemini(prompt: str, api_key: str, model: str) -> str:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "tools": [{"google_search": {}}],
        "generationConfig": {"temperature": 0.2},
    }
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=180) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        err_body = err.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Gemini API HTTP {err.status}: {err_body}") from err

    candidates = body.get("candidates", [])
    if not candidates:
        raise RuntimeError(f"Gemini returned no candidates: {body}")
    parts = candidates[0].get("content", {}).get("parts", [])
    text = "".join(p.get("text", "") for p in parts if "text" in p)
    if not text.strip():
        raise RuntimeError(f"Gemini returned empty text: {body}")
    return text


def extract_json_object(raw: str) -> dict:
    fenced = re.search(r"```json\s*(\{.*\})\s*```", raw, re.S)
    if fenced:
        return json.loads(fenced.group(1))
    start = raw.find("{")
    end = raw.rfind("}")
    if start != -1 and end != -1 and end > start:
        return json.loads(raw[start : end + 1])
    raise ValueError(f"Could not extract JSON from Gemini response:\n{raw[:1000]}")


def update_memory_log(memory_path: Path, header: str, summary_bullets: list[str], now_str: str) -> None:
    text = memory_path.read_text(encoding="utf-8") if memory_path.exists() else "# **Daily Brief Memory Log**\n\n## **二、近期已播报新闻记录**\n"
    text = re.sub(r"最后更新：.*", f"最后更新：{now_str}", text, count=1)

    new_block = f"### **{header}**\n\n" + "\n".join(f"* {b}" for b in summary_bullets) + "\n"
    marker = "## **二、近期已播报新闻记录"
    idx = text.find(marker)
    if idx == -1:
        text = text.rstrip() + "\n\n" + marker + "**\n\n" + new_block
    else:
        line_end = text.find("\n", idx)
        prefix = text[: line_end + 1]
        rest = text[line_end + 1 :].lstrip("\n")
        sections = re.split(r"(?=^### \*\*)", rest, flags=re.M)
        kept = [s.strip() for s in sections if s.strip()][:1]
        text = prefix + "\n" + new_block + ("\n" + "\n\n".join(kept) + "\n" if kept else "")

    memory_path.write_text(text, encoding="utf-8")


def main() -> int:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        print("Error: GEMINI_API_KEY environment variable is required.", file=sys.stderr)
        return 1

    model = os.environ.get("GEMINI_MODEL", "gemini-4-hydrogen").strip() or "gemini-4-hydrogen"
    now_sgt = datetime.now(SGT)

    edition_env = os.environ.get("EDITION", "auto").strip().lower()
    if edition_env in ("morning", "evening"):
        edition = edition_env
    else:
        edition = "morning" if now_sgt.hour < 14 else "evening"

    weekday = WEEKDAYS_ZH[now_sgt.weekday()]
    run_date = f"{now_sgt.year}年{now_sgt.month}月{now_sgt.day}日（{weekday}）"
    generated_time = now_sgt.strftime("%Y-%m-%d %H:%M SGT")

    if edition == "morning":
        yesterday = now_sgt - timedelta(days=1)
        run_time = f"{yesterday.strftime('%m-%d')} 20:00 – {now_sgt.strftime('%m-%d')} 08:00 SGT"
        edition_title = "Morning Newspaper"
    else:
        run_time = f"{now_sgt.strftime('%m-%d')} 08:00 – {now_sgt.strftime('%m-%d')} 20:00 SGT"
        edition_title = "Evening Newspaper"

    weather = fetch_weather()
    fx = fetch_fx()
    rss_context = fetch_rss_snippets()
    memory_text = (REPO_ROOT / "memory/memory-log.md").read_text(encoding="utf-8")
    spec_text = (REPO_ROOT / "BRIEF_SPEC.md").read_text(encoding="utf-8")

    if edition == "morning":
        exclusive_keys = """
  "HLT_ITEMS": "1~4 条 <li>...</li>，小嶋阳菜与 Her lip to 近期动态与真实风评摘要",
  "HLT_TABLE_ROWS": "3~5 行 <tr><td>...</td><td class=\\"num\\">...</td><td class=\\"note\\">...</td></tr>，母公司 yutori 行用 <tr class=\\"totals\\">",
  "HLT_TABLE_CAPTION": "表格数据截止时间与说明（纯文本）","""
        exclusive_rule = "本期为 Morning Newspaper（早报），包含【小嶋阳菜】专栏，绝对不要包含金州勇士内容。"
    else:
        exclusive_keys = """
  "GSW_MATCHUP_SUMMARY": "单行赛果/战绩/下场预告（纯文本）",
  "GSW_ITEMS": "1~4 条 <li>...</li>，金州勇士赛果复盘、球员表现与伤病动态",
  "GSW_BOXSCORE_TITLE": "表头比赛标题，如 勇士 105–103 快船 · 2026-11-30 赛果技术统计（纯文本）",
  "GSW_BOXSCORE_ROWS": "球员技术统计 <tr>...</tr> 行（若今日无比赛则写 1 行说明），合计行用 <tr class=\\"totals\\">",
  "GSW_BOXSCORE_CAPTION": "数据来源与缺阵名单说明（纯文本）","""
        exclusive_rule = "本期为 Evening Newspaper（晚报），包含【金州勇士】专栏，绝对不要包含小嶋阳菜内容。"

    prompt = f"""你是 {edition_title} 的自动编辑。当前新加坡时间为 {generated_time}（{run_date}），本次信息窗口为 {run_time}。
请使用 Google Search 联网核查最新真实新闻与数据，结合下方参考规范与去重日志，生成本期中文简报。

重要规则：
1. {exclusive_rule}
2. 严格参考下方 memory/memory-log.md 去重，已播报过的旧闻不要重复（除非有实质性新进展）；无新增的栏目如实输出单条 `<li><strong>暂无新增动态：</strong>...</li>`。
3. 所有新闻正文链接必须使用真实可访问的 URL，格式为 `<a href="URL" target="_blank" rel="noopener noreferrer">来源名</a>`。
4. 只返回一个合法的 JSON 对象（用 ```json ... ``` 包裹），不要输出任何额外解释文字。JSON 必须包含以下字段：
{{
  "LOCAL_NEWS_ITEMS": "3~8 条 <li><strong>标题：</strong>正文（链接）</li>，新加坡本地新闻",
  "SAF_ITEMS": "1~3 条 <li>...</li>，新加坡军队动态（MINDEF / SAF）",
  "SPECIAL_TOPICS_ITEMS": "1~3 条 <li>...</li>，专题跟踪（新加坡重大工程、城市规划、榜鹅社区等）",
  "SPACEX_ITEMS": "1~4 条 <li>...</li>，SpaceX 发射、Starship 与公司动态",
  "GLOBAL_SPACE_ITEMS": "1~4 条 <li>...</li>，全球航天（排除 SpaceX）",{exclusive_keys}
  "SOURCES_ITEMS": "按引用顺序列出 <li>机构 — <a href=\\"...\\" target=\\"_blank\\" rel=\\"noopener noreferrer\\">标题</a></li>",
  "MEMORY_SUMMARY": ["本地新闻：...", "军队动态：...", "专题跟踪：...", "SpaceX：...", "全球航天：...", "专属栏目：..."]
}}

--- 参考规范 BRIEF_SPEC.md ---
{spec_text}

--- 去重基线 memory/memory-log.md ---
{memory_text}

--- 预抓取实时参考（请结合 Google Search 补充核实）---
{rss_context}
"""

    raw_response = call_gemini(prompt, api_key=api_key, model=model)
    payload = extract_json_object(raw_response)

    tpl_path = REPO_ROOT / f"template/{edition}-template.html"
    html = tpl_path.read_text(encoding="utf-8")

    replacements = {
        "RUN_DATE": run_date,
        "RUN_TIME": run_time,
        "GENERATED_TIME": generated_time,
        **weather,
        **fx,
    }
    for k, v in payload.items():
        if k != "MEMORY_SUMMARY" and isinstance(v, str):
            replacements[k] = v.strip()

    for k, v in replacements.items():
        html = html.replace("{{" + k + "}}", v)

    leftover = re.findall(r"\{\{.*?\}\}", html)
    if leftover:
        raise RuntimeError(f"Unreplaced template placeholders: {leftover}")

    out_file = REPO_ROOT / f"{edition}.html"
    out_file.write_text(html, encoding="utf-8")
    (REPO_ROOT / "index.html").write_text(html, encoding="utf-8")

    mem_bullets = payload.get("MEMORY_SUMMARY") or []
    if isinstance(mem_bullets, list) and mem_bullets:
        mem_header = f"{now_sgt.strftime('%Y-%m-%d')} {'早报' if edition == 'morning' else '晚报'}窗口（{run_time}）"
        update_memory_log(REPO_ROOT / "memory/memory-log.md", mem_header, [str(x) for x in mem_bullets], generated_time)

    print(f"Successfully generated {edition}.html and updated index.html at {generated_time}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
