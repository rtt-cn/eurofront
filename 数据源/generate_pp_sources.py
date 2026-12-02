# -*- coding: utf-8 -*-
"""产值数据生成器：城市产值与资源格（xlsx）→ ../pp_sources.js

用户定义（2026-10-07 大型功能更新「产值变化」）：
  - 每个大城市的产值（部分大城市同时也是资源格，具有资源产值）与不是大城市
    但具有资源产值的资源格（如古里耶夫、迈科普、格罗兹尼……），都定义在
    《城市产值与资源格.xlsx》中；位置列为中文名（与大型/小型城市/城镇三份
    JSON 命名一致），城市产值列为该格的城市产值，资源产值列为资源产值。
  - 输出为一格一记录：pp_sources.src[hex] = { city, resource }（仅含产值为正
    的格子；城市产值与资源产值同为 0 的格不入表，如位置表中未标产值的行）。
  - 引擎侧（rules.js theoretical_pp）在此基础上叠加「剧本基础产值」，并要求
    该格位于己方控制的铁路网内才计产（AX 资源产值翻倍）。

数据源：
  - 城市产值与资源格.xlsx      —— 位置（中文名）/ 城市产值 / 资源产值
  - ../hex_names.js            —— 中文名 → 格子 id 反查（位置列全部可唯一映射）

用法：python generate_pp_sources.py
"""
import json
import os
import subprocess

import openpyxl

BASE = os.path.dirname(__file__)
OUT = os.path.join(BASE, "..", "pp_sources.js")
SRC_XLSX = os.path.join(BASE, "城市产值与资源格.xlsx")
SRC_HEXNAMES = os.path.join(BASE, "..", "hex_names.js")


def node_dump(js_path, expr):
    code = ("const m = require(process.argv[1]);"
            "const e = process.argv[2];"
            "process.stdout.write(JSON.stringify(e ? m[e] : m));")
    out = subprocess.run(["node", "-e", code, os.path.abspath(js_path), expr],
                         capture_output=True, text=True, encoding="utf-8")
    if out.returncode != 0:
        raise RuntimeError("node 求值失败: %s" % out.stderr)
    return json.loads(out.stdout)


def main():
    # ---- 1. 中文名 → 格子 id（hex_names.names 反查）----
    names = node_dump(SRC_HEXNAMES, "names")
    hex_of_name = {}
    for h, n in names.items():
        # 同一中文名多格（理论上不会有：人工名唯一），保留首见
        hex_of_name.setdefault(n, h)

    # ---- 2. 读 xlsx：位置/城市产值/资源产值 ----
    wb = openpyxl.load_workbook(SRC_XLSX, data_only=True)
    ws = wb.active
    rows = list(ws.iter_rows(values_only=True))
    header = [str(c).strip() if c is not None else "" for c in rows[0]]
    assert "位置" in header and "城市产值" in header and "资源产值" in header, \
        "表头不符合预期: %s" % header
    i_name, i_city, i_res = header.index("位置"), header.index("城市产值"), header.index("资源产值")

    src = {}
    unmatched = []
    for row in rows[1:]:
        name = str(row[i_name]).strip() if row[i_name] is not None else ""
        if not name:
            continue
        city = row[i_city] if isinstance(row[i_city], (int, float)) else 0
        res = row[i_res] if isinstance(row[i_res], (int, float)) else 0
        city, res = int(city), int(res)
        if city <= 0 and res <= 0:
            continue
        h = hex_of_name.get(name)
        if not h:
            unmatched.append(name)
            continue
        src[h] = {"city": city, "resource": res}

    # ---- 3. 输出 pp_sources.js ----
    data = {"src": src}
    header_c = (
        "/* ../pp_sources.js — 产值数据（自动生成，请勿手改）\n"
        " * 由 辅助文件/generate_pp_sources.py 读取《城市产值与资源格.xlsx》生成。\n"
        " * src[hex] = { city, resource }：该格的城市产值与资源产值（皆 ≥0，全 0 不入表）。\n"
        " * 引擎侧（rules.js theoretical_pp）：己方控制且位于己方铁路网内的格才计产，\n"
        " * AX 资源产值翻倍，并叠加剧本基础产值。\n"
        " */\n"
    )
    out = header_c
    out += "var pp_sources = (typeof module !== \"undefined\" && module.exports)\n"
    out += "    ? (module.exports = {})\n"
    out += "    : (typeof window !== \"undefined\" ? (window.pp_sources = {}) : {})\n\n"
    out += "pp_sources.src = " + json.dumps(data["src"], ensure_ascii=False, indent=1) + "\n"
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(out)

    # ---- 统计 ----
    city_total = sum(v["city"] for v in src.values())
    res_total = sum(v["resource"] for v in src.values())
    print("写入 %s" % OUT)
    print("产值格 %d（城市产值合计 %d、资源产值合计 %d）" % (len(src), city_total, res_total))
    print("城市产值格 %d、资源产值格 %d、兼具 %d"
          % (sum(1 for v in src.values() if v["city"] > 0),
             sum(1 for v in src.values() if v["resource"] > 0),
             sum(1 for v in src.values() if v["city"] > 0 and v["resource"] > 0)))
    if unmatched:
        print("警告：以下位置名未找到对应格子:", unmatched)


if __name__ == "__main__":
    main()