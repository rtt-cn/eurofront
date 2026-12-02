# -*- coding: utf-8 -*-
"""辅助生成脚本（与模组运行无关，模组完成后可删除）

从 hex 工具导出的四个规格文件生成模组正式数据文件：
  ../geography.js —— 地理数据（格子基础地形 / 国家归属 / 海域 / 战线）
  挂载方式：data.js 中 data.geography = require("./geography.js")（浏览器为 <script> 先行加载）

城市地形表不再由本文件生成：城市信息.xlsx 已作废（2026-10-07），城市数据改由
../hex_names.js 提供（generate_hex_names.py 从 大型/小型城市名称与位置.json、
城镇名称与位置.json 生成，含迁移来的要塞/首都等附加字段）。data.js 加载
hex_names.js 后用其 cities 覆盖 data.geography.cities，故本文件输出城市段为空表。

数据口径：
  - hex1(基础地形).json：格子基础地形（terrain，可多选）
  - hex2(国家).json：国家/地区归属（nation，单值；被标注即视为陆地格）
  - hex3(海域).json：海域范围（seas，可多选；含湖泊）
  - hex4(战线划分).json：四条战线（西线/东线/北线西部/地中海战线，一格一线，并集应=全体
    陆地格）以及仅小剧本使用的控制范围（小剧本轴心控制范围 / 小剧本苏联控制范围）

注意事项：
  - 三个规格文件的 terrain 数组值为 1-based 索引，需 -1 取名字。
  - hex2 中可能存在同名条目（历史版本出现过「摩洛哥」重复），语义无法区分，合并为单一名。
  - 标注格 id 不在 hexes.js cells 中时仅告警。
  - 脚本会校验「四战线并集 = 全体陆地格」，不符项打印告警但不阻断导入。

用法：python generate_geography.py
输出文件由脚本整体重写，勿手改；数据更新后重跑即可。
"""
import json
import os
import re

BASE = os.path.dirname(__file__)
HEXES = os.path.join(BASE, "..", "hexes.js")      # 用于 id 对齐校验
OUT = os.path.join(BASE, "..", "geography.js")
SRC_HEX1 = os.path.join(BASE, "hex1(基础地形).json")
SRC_HEX2 = os.path.join(BASE, "hex2(国家).json")
SRC_HEX3 = os.path.join(BASE, "hex3(海域).json")
SRC_HEX4 = os.path.join(BASE, "hex4(战线划分).json")

SCENARIO_NAMES = {"小剧本轴心控制范围", "小剧本苏联控制范围", "小剧本会使用到的纯海洋格"}  # hex4 中仅小剧本使用的条目
PURE_SEA_SCENARIO = "小剧本会使用到的纯海洋格"  # 东线小剧本扩展的可玩纯海洋格（无控制状态）


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def split_semi(v):
    """按全角分号拆海域列表；None/空返回空表"""
    if not v:
        return []
    return [s.strip() for s in str(v).split("；") if s and s.strip()]


def dedup(names):
    """以名字为准去重（同名条目合并），返回 (唯一名列表, 原1-based索引 -> 新1-based索引)"""
    uni = []
    seen = {}
    mapping = {}
    for i, n in enumerate(names):
        ni = (n or "").strip() or ("条目%d" % (i + 1))
        if ni not in seen:
            seen[ni] = len(uni)
            uni.append(ni)
        mapping[i + 1] = seen[ni] + 1
    return uni, mapping


def terrain_name_fix(name):
    """地形名归一化：hex 工具导出旧版用「沼泽」、新版 hex1 用「湿地」，但 rules.js
    中「沼泽」地形判定（进入停止/火力修正/堆叠限制/双倍防御）以「沼泽」为准——
    统一归一化为「沼泽」，避免重跑生成器静默破坏既有规则。"""
    return "沼泽" if name == "湿地" else name


def cell_marks(spec):
    """spec 的 terrains.cells -> { id: [1-based 索引...] }（过滤 0 与越界值）"""
    names = spec["terrains"]["names"]
    out = {}
    for cid, arr in (spec["terrains"]["cells"] or {}).items():
        vals = [t for t in arr if isinstance(t, int) and 1 <= t <= len(names)]
        if vals:
            out[cid] = vals
    return out


def main():
    h1 = load_json(SRC_HEX1)
    h2 = load_json(SRC_HEX2)
    h3 = load_json(SRC_HEX3)
    h4 = load_json(SRC_HEX4)

    terrain_names, tmap = dedup([terrain_name_fix(n) for n in h1["terrains"]["names"]])
    nation_names, nmap = dedup(h2["terrains"]["names"])
    sea_names, smap = dedup(h3["terrains"]["names"])

    # ---- hex4：四战线 + 小剧本控制范围 ----
    # front_names 与 fmap 手工构建：fmap 的键=原始 h4 terrains.names 的 1-based 索引
    # （dedup 的 mapping 基于「过滤掉小剧本名后的列表」重建索引，当小剧本名不在
    # 列表末尾时索引错位导致 fmap[t] KeyError，故在此手工构建，键对齐原始索引）。
    h4_names = h4["terrains"]["names"]
    front_names = []
    front_seen = {}
    fmap = {}
    for i, n in enumerate(h4_names):
        if n in SCENARIO_NAMES:
            continue
        ni = (n or "").strip() or ("条目%d" % (i + 1))
        if ni not in front_seen:
            front_seen[ni] = len(front_names)
            front_names.append(ni)
        fmap[i + 1] = front_seen[ni] + 1
    scenario_names = [n for n in h4_names if n in SCENARIO_NAMES]
    h4_marks = cell_marks(h4)
    front_marks = {}   # id -> 战线名（一格一线）
    scenario_marks = {n: [] for n in scenario_names}
    for cid, arr in h4_marks.items():
        for t in arr:
            nm = h4_names[t - 1] if 1 <= t <= len(h4_names) else None
            if nm in SCENARIO_NAMES:
                scenario_marks[nm].append(cid)
            elif nm and cid not in front_marks:
                front_marks[cid] = front_names[fmap[t] - 1]

    t_marks = cell_marks(h1)
    n_marks = cell_marks(h2)
    s_marks = cell_marks(h3)

    # ---- hex1 格边地形：海洋/湖泊格边（用户口径：以 hex1 edge_terrains 为准，一字不差）----
    # edge key 形如 "0136_0137"，值为 1-based 地形索引数组；
    # 规范化为「小 id_大 id」，仅收录含"海洋/湖泊"（索引 2）的格边。
    e_names = h1["edge_terrains"]["names"]
    sea_edge_keys = set()
    for ekey, evals in (h1["edge_terrains"].get("edges") or {}).items():
        if not isinstance(evals, list):
            continue
        if any(t == 2 for t in evals if isinstance(t, int) and 1 <= t <= len(e_names)):
            a, _, b = ekey.partition("_")
            sea_edge_keys.add((min(a, b), max(a, b)))
    sea_edges = sorted([f"{a}_{b}" for a, b in sea_edge_keys])

    # ---- hex1 格边地形全集（ZOC 等规则用，2026-10-04 录入）----
    # sea_edges 仅取含「海洋/湖泊」的边（前线判定用）；此处完整保留所有格边
    # 及其地形索引数组（源文件 1-based，与 names 一一对应，勿硬编码序数），
    # 供 ZOC 判定剔除 河流 / 海洋-湖泊 / 不可通过 三类格边。
    edge_terrains = {}
    for ekey, evals in (h1["edge_terrains"].get("edges") or {}).items():
        if not isinstance(evals, list) or not evals:
            continue
        a, _, b = ekey.partition("_")
        vals = [t for t in evals if isinstance(t, int) and 1 <= t <= len(e_names)]
        if vals:
            edge_terrains[f"{min(a, b)}_{max(a, b)}"] = vals

    land_ids = set(n_marks)
    all_ids = set(t_marks) | land_ids | set(s_marks) | set(front_marks)
    for ids in scenario_marks.values():
        all_ids.update(ids)

    # ---- 校验：四战线并集 = 全体陆地格 ----
    front_union = set(front_marks)
    missing = sorted(land_ids - front_union)
    excess = sorted(front_union - land_ids)
    if missing:
        print("战线覆盖缺口（陆地格未划入任何战线）：", missing)
    if excess:
        print("战线误标（非陆格被划入战线）：", excess)
    for sname, ids in scenario_marks.items():
        out_land = sorted(set(ids) - land_ids)
        if out_land and sname != PURE_SEA_SCENARIO:
            print("警告：%s 有 %d 格不在陆地上：" % (sname, len(out_land)), out_land)
        elif sname == PURE_SEA_SCENARIO:
            # 纯海洋格扩展可玩区（2026-10-07 用户定义）：本身即为海洋格，
            # 不在陆地上是预期；仍校验其是否命中 hex1 的「纯海洋格」地形。
            not_pure = [h for h in ids
                        if "纯海洋格" not in [terrain_names[tmap[i] - 1] for i in t_marks.get(h, [])]] 
            if not_pure:
                print("警告：%s 有 %d 格未标记『纯海洋格』地形：" % (sname, len(not_pure)), not_pure)

    # ---- id 对齐校验：标注格必须存在于 hexes.js ----
    with open(HEXES, encoding="utf-8") as f:
        hx_text = f.read()
    hex_ids = set(re.findall(r'"(\d{4})":\s*\{', hx_text))
    missing_ids = sorted(cid for cid in all_ids if cid not in hex_ids)
    if missing_ids:
        print("警告：以下标注格 id 不在 hexes.js cells 中（已照常导入）：")
        for cid in missing_ids:
            print("  ", cid)

    # ---- 合并各类别到 cells ----
    cells = {}
    for cid in all_ids:
        entry = {}
        if cid in t_marks:
            entry["terrain"] = [terrain_names[tmap[t] - 1] for t in t_marks[cid]]
        if cid in n_marks:
            entry["nation"] = nation_names[nmap[n_marks[cid][0]] - 1]
        if cid in s_marks:
            entry["seas"] = [sea_names[smap[t] - 1] for t in s_marks[cid]]
        if cid in front_marks:
            entry["front"] = front_marks[cid]
        cells[cid] = entry

    # ---- 城市表：已移交 ../hex_names.js（城市信息.xlsx 作废）----
    # data.js 加载 hex_names.js 后用其 cities 覆盖 data.geography.cities，
    # 故地理文件此处输出空表（结构保留，避免旧数据残留误导）。
    cities = {}

    # ---- 输出 geography.js ----
    data = {
        "names": {
            "terrain": terrain_names,
            "nation": nation_names,
            "sea": sea_names,
            "front": front_names,
        },
        "cells": cells,
        "cities": cities,
        "controlRanges": {n: scenario_marks[n] for n in scenario_names},
        "seaEdges": sea_edges,
        "edgeTerrains": {"names": e_names, "edges": edge_terrains},
    }
    header = (
        "/* ../geography.js — 地理数据\n"
        " * 自动生成文件，请勿手改。\n"
        " * 由 辅助文件/generate_geography.py 读取 hex1/hex2/hex3/hex4 生成；\n"
        " * 数据更新后续重新运行脚本即可。城市信息.xlsx 已作废（2026-10-07）：\n"
        " * 城市地形表见 ../hex_names.js（data.js 加载后覆盖本文件 cities 段）。\n"
        " * cells[id] = { terrain:[...], nation:'..', seas:[...], front:'..' }（仅含任一非空的格子；\n"
        " *   terrain/seas 可多值，nation/front 单值；被 nation 标注的格即陆地格，与 seas 并存即沿海格）\n"
        " * cities[id] = []（空表；城市数据由 hex_names.cities 提供）\n"
        " * controlRanges = { '小剧本轴心控制范围': [...], '小剧本苏联控制范围': [...],\n"
        " *   '小剧本会使用到的纯海洋格': [...] }（仅小剧本使用；第三份为东线小剧本扩展的\n"
        " *   可玩纯海洋格——无控制状态、不参与控制权判定，可玩区应将其并入）\n"
        " * seaEdges = [ '0136_0137', ... ]：海洋/湖泊格边（取自 hex1(基础地形).json edge_terrains\n"
        " *   中带『海洋/湖泊』标记的格边，key 规范化『小id_大id』；供东线前线格判定使用）\n"
        " * edgeTerrains = { names:[...], edges:{ '小id_大id': [1-based 索引...] } }：全部格边\n"
        " *   地形（源文件 1-based 索引，与 names 对照——河流/海洋湖泊/铁路/复杂地形格边/\n"
        " *   不可通过格边/海峡）；供 ZOC 等规则剔除 河流 / 海洋-湖泊 / 不可通过 格边）\n"
        " */\n"
    )
    out = header
    out += "var geography = (typeof module !== \"undefined\" && module.exports)\n"
    out += "    ? (module.exports = {})\n"
    out += "    : (typeof window !== \"undefined\" ? (window.geography = {}) : {})\n\n"
    out += "/* ---- 地理与城市数据 ---- */\n\n"
    out += "geography.names = " + json.dumps(data["names"], ensure_ascii=False, indent=1) + "\n\n"
    out += "geography.cells = " + json.dumps(data["cells"], ensure_ascii=False, indent=1) + "\n\n"
    out += "geography.cities = " + json.dumps(data["cities"], ensure_ascii=False, indent=1) + "\n\n"
    out += "geography.controlRanges = " + json.dumps(data["controlRanges"], ensure_ascii=False, indent=1) + "\n\n"
    out += "geography.seaEdges = " + json.dumps(data["seaEdges"], ensure_ascii=False, indent=1) + "\n\n"
    out += "geography.edgeTerrains = " + json.dumps(data["edgeTerrains"], ensure_ascii=False, indent=1) + "\n\n"
    out += (
        "/* ---- 查询辅助 ---- */\n"
        "function geoOf(id) {\n"
        "    return geography.cells[id] || { terrain: [], nation: null, seas: [], front: null }\n"
        "}\n"
        "function isLand(id) {\n"
        "    return !!geoOf(id).nation\n"
        "}\n"
        "function isSea(id) {\n"
        "    return geoOf(id).seas.length > 0\n"
        "}\n"
        "function isCoastal(id) {\n"
        "    var g = geography.cells[id]\n"
        "    return !!(g && g.nation && g.seas && g.seas.length > 0)\n"
        "}\n"
        "geography.geoOf = geoOf\n"
        "geography.isLand = isLand\n"
        "geography.isSea = isSea\n"
        "geography.isCoastal = isCoastal\n"
    )
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(out)

    # ---- 统计 ----
    land = sum(1 for c in cells.values() if c.get("nation"))
    sea = sum(1 for c in cells.values() if c.get("seas"))
    coastal = sum(1 for c in cells.values() if c.get("nation") and c.get("seas"))
    pure_land = sum(1 for c in cells.values() if c.get("nation") and not c.get("seas"))
    pure_sea = sum(1 for c in cells.values() if not c.get("nation") and c.get("seas"))
    print("写入 %s" % OUT)
    print("已收录格子 %d：陆地 %d（其中沿海 %d、纯陆 %d），纯海 %d"
          % (len(cells), land, coastal, pure_land, pure_sea))
    print("地形 %d 种、国家 %d 种、海域 %d 种、战线 %d 条（并集 %d 格）"
          % (len(terrain_names), len(nation_names), len(sea_names), len(front_names), len(front_union)))
    for sname, ids in scenario_marks.items():
        print("控制范围 %s：%d 格" % (sname, len(ids)))
    print("城市地形表见 ../hex_names.js（%d 格，本文件不再输出）" % len(cities))


if __name__ == "__main__":
    main()