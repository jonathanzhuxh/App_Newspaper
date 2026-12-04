#!/usr/bin/env python3
"""Lightweight local helper for Morning / Evening Newspaper:
1) `base`: fetches SGT time, NEA weather, Frankfurter FX (with daily % change), and RSS hints in ~2s.
2) `publish`: renders HTML template, updates local index.html & memory-log.md, publishes encrypted editions.enc.json, and git-pushes to main.
"""

from __future__ import annotations

import argparse
import json
import platform
import re
import shutil
import subprocess
import sys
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


def http_get_text(url: str, timeout: int = 15) -> str:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "NewspaperHelper/1.0 (+https://github.com/jonathanzhuxh/app_newspaper)"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def http_get_json(url: str, timeout: int = 15) -> dict:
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
        print(f"[warn] weather fetch failed: {exc}", file=sys.stderr)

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
        print(f"[warn] FX fetch failed: {exc}", file=sys.stderr)

    return {
        "FX_SOURCE_NOTE": "数据暂不可用",
        "FX_SGD_CNY": "—",
        "FX_SGD_CNY_DIR": "flat",
        "FX_SGD_CNY_CHANGE": "—",
        "FX_SGD_USD": "—",
        "FX_SGD_USD_DIR": "flat",
        "FX_SGD_USD_CHANGE": "—",
    }


def fetch_rss_hints() -> dict[str, list[str]]:
    hints: dict[str, list[str]] = {"cna_singapore": [], "upcoming_launches": []}
    try:
        xml_text = http_get_text(
            "https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml&category=10416"
        )
        root = ET.fromstring(xml_text)
        for it in root.findall(".//item")[:10]:
            title = (it.findtext("title") or "").strip()
            link = (it.findtext("link") or "").strip()
            pub = (it.findtext("pubDate") or "").strip()
            if title and link:
                hints["cna_singapore"].append(f"{title} ({pub}) | {link}")
    except Exception as exc:
        print(f"[warn] CNA RSS fetch failed: {exc}", file=sys.stderr)

    try:
        ll = http_get_json("https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=8")
        for r in ll.get("results", []):
            name = r.get("name", "")
            net = r.get("net", "")
            status = (r.get("status") or {}).get("abbrev", "")
            hints["upcoming_launches"].append(f"{name} | NET: {net} | {status}")
    except Exception as exc:
        print(f"[warn] Launch Library 2 fetch failed: {exc}", file=sys.stderr)

    return hints


def build_base(edition_arg: str) -> dict:
    now_sgt = datetime.now(SGT)
    edition = edition_arg if edition_arg in ("morning", "evening") else ("morning" if now_sgt.hour < 14 else "evening")
    weekday = WEEKDAYS_ZH[now_sgt.weekday()]
    run_date = f"{now_sgt.year}年{now_sgt.month}月{now_sgt.day}日（{weekday}）"
    generated_time = now_sgt.strftime("%Y-%m-%d %H:%M SGT")

    if edition == "morning":
        yesterday = now_sgt - timedelta(days=1)
        run_time = f"{yesterday.strftime('%m-%d')} 20:00 – {now_sgt.strftime('%m-%d')} 08:00 SGT"
    else:
        run_time = f"{now_sgt.strftime('%m-%d')} 08:00 – {now_sgt.strftime('%m-%d')} 20:00 SGT"

    return {
        "edition": edition,
        "now_sgt": now_sgt,
        "RUN_DATE": run_date,
        "RUN_TIME": run_time,
        "GENERATED_TIME": generated_time,
        **fetch_weather(),
        **fetch_fx(),
    }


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


def encrypt_editions() -> None:
    """Bundle the local plaintext editions and publish ONLY ciphertext (public-key envelope encryption)."""
    key_file = REPO_ROOT / "newspaper-key.json"
    if not key_file.exists():
        raise RuntimeError(
            "newspaper-key.json is missing. Generate it in the private portal (档案管理 → 应用加密密钥) "
            "and put it in the repo root; refusing to publish plaintext."
        )
    bundle = {}
    for name in ("index", "morning", "evening"):
        path = REPO_ROOT / f"{name}.html"
        if path.exists():
            bundle[name] = path.read_text(encoding="utf-8")
    # Scheduled jobs often run with a minimal PATH, so also look in the usual Homebrew locations.
    node = shutil.which("node") or next(
        (c for c in ("/opt/homebrew/bin/node", "/usr/local/bin/node") if Path(c).exists()), None)
    if not node:
        raise RuntimeError("node not found. Install it (brew install node); refusing to publish plaintext.")
    tmp = REPO_ROOT / ".editions.plain.json"
    try:
        tmp.write_text(json.dumps(bundle, ensure_ascii=False), encoding="utf-8")
        subprocess.run(
            [node, str(REPO_ROOT / "scripts/encrypt-envelope.mjs"), "newspaper",
             str(key_file), str(tmp), str(REPO_ROOT / "editions.enc.json")],
            cwd=REPO_ROOT, check=True,
        )
    finally:
        tmp.unlink(missing_ok=True)


def run_git(args: list[str], use_caffeinate: bool = False) -> None:
    cmd = (["caffeinate", "-i"] if use_caffeinate and platform.system() == "Darwin" else []) + ["git", *args]
    subprocess.run(cmd, cwd=REPO_ROOT, check=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Newspaper local helper")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_base = sub.add_parser("base", help="Fetch weather, FX, timestamps, and RSS hints as JSON")
    p_base.add_argument("--edition", default="auto", choices=["auto", "morning", "evening"])

    p_pub = sub.add_parser("publish", help="Render template from JSON, update memory, commit and push")
    p_pub.add_argument("--edition", default="auto", choices=["auto", "morning", "evening"])
    p_pub.add_argument("--json-file", required=True, help="Path to JSON file with news sections")
    p_pub.add_argument("--no-push", action="store_true", help="Render and commit locally without pushing")

    args = parser.parse_args()

    if args.cmd == "base":
        base = build_base(args.edition)
        base.pop("now_sgt", None)
        base["rss_hints"] = fetch_rss_hints()
        print(json.dumps(base, ensure_ascii=False, indent=2))
        return 0

    if args.cmd == "publish":
        base = build_base(args.edition)
        now_sgt = base.pop("now_sgt")
        edition = base.pop("edition")

        payload = json.loads(Path(args.json_file).read_text(encoding="utf-8"))
        replacements = {**base}
        for k, v in payload.items():
            if k != "MEMORY_SUMMARY" and isinstance(v, str):
                replacements[k] = v.strip()

        template_dir = REPO_ROOT / "template"
        tpl_path = template_dir / f"{edition}-template.html"
        html = tpl_path.read_text(encoding="utf-8")
        css_marker = "<!-- SHARED_EDITION_CSS -->"
        if html.count(css_marker) != 1:
            raise RuntimeError(f"Expected one shared CSS marker in {tpl_path.name}")
        css = (template_dir / "edition.css").read_text(encoding="utf-8")
        html = html.replace(css_marker, css, 1)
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
            mem_header = f"{now_sgt.strftime('%Y-%m-%d')} {'早报' if edition == 'morning' else '晚报'}窗口（{base['RUN_TIME']}）"
            update_memory_log(
                REPO_ROOT / "memory/memory-log.md",
                mem_header,
                [str(x) for x in mem_bullets],
                base["GENERATED_TIME"],
            )

        encrypt_editions()
        run_git(["add", "editions.enc.json"])
        status = subprocess.run(["git", "diff", "--cached", "--quiet"], cwd=REPO_ROOT)
        if status.returncode != 0:
            run_git(["commit", "-m", f"chore(brief): update {now_sgt.strftime('%Y-%m-%d')} {edition} newspaper"])
            if not args.no_push:
                run_git(["push", "origin", "main"], use_caffeinate=True)
        else:
            print("No changes to commit.")

        print(f"Published encrypted editions.enc.json ({base['GENERATED_TIME']})")
        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
