# -*- coding: utf-8 -*-
"""格子中文名与城市地形表生成器

用户定义（2026-10-07）：
  - 三份 JSON（大型/小型城市名称与位置 + 城镇名称与位置）联合为大量格子命名
    （人工名，如 0429=赫尔辛基、0430=科特卡、0533=沃尔霍夫）；
  - 未人工命名的格子按以下顺序生成方位名（参照城市 = 副本所在格）：
      ① 左格有大城市               → "XX东部"
      ② 右格有大城市               → "XX西部"
      ③ 左上/右上/左下/右下有大城市 → "XX东南"/"XX西南"/"XX东北"/"XX西北"
      ④ 前述全无 → 同序检查小城市
      ⑤ 再同序检查城镇
      ⑥ 都无 → 按本格地形："无名开阔地/无名森林/无名丘陵/无名山地/无名湿地/无名海洋"
  - 每个格子在游戏过程中都有一个确定的中文名（写死不变）；
  - 三份 JSON 同时提供城市地形（大城市/小城市/城镇），城市信息.xlsx 作废。

输出 ../hex_names.js：
  hex_names.names = { hex: 中文名 }       —— 全部格子（含人工名与方位/地形名）
  hex_names.cities = { hex: [城市...] }   —— 新城市地形表（取代原 geography.cities）
       城市条目含 name/size（大城市/小城市/城镇）；要塞/首都/生产等附加字段
       按「同格同名」从旧 geography.js cities 迁移，保证既有机制（要塞格
       0532 列宁格勒、2435 塞瓦斯托波尔，8 个首都格）不丢。

数据源：
  - 大型城市名称与位置.json / 小型城市名称与位置.json / 城镇名称与位置.json
  - ../hexes.js        —— 全部格子 id（命名全集）
  - ../geography.js    —— 每格地形（⑥默认名）
  - ../hex_names.js    —— 既存城市附加字段（要塞/首都等，同格同名自迁移；
       城市信息.xlsx 已作废后 geography.cities 为空表，迁移源改自此文件）

用法：python generate_hex_names.py
"""
import json
import math
import os
import re
import subprocess

BASE = os.path.dirname(__file__)
OUT = os.path.join(BASE, "..", "hex_names.js")
SRC_BIG = os.path.join(BASE, "大型城市名称与位置.json")
SRC_SMALL = os.path.join(BASE, "小型城市名称与位置.json")
SRC_TOWN = os.path.join(BASE, "城镇名称与位置.json")
SRC_HEXES = os.path.join(BASE, "..", "hexes.js")
SRC_GEO = os.path.join(BASE, "..", "geography.js")
SRC_CUR = os.path.join(BASE, "..", "hex_names.js")   # 既存产物：城市附加字段迁移源

# 层级优先级（同格冲突时取高优先）：大城市 > 小城市 > 城镇
LAYERS = [("大城市", SRC_BIG), ("小城市", SRC_SMALL), ("城镇", SRC_TOWN)]

# 方位（邻格相对本格）→ 命名后缀。角度以 60° 六方向计：0=右 1=右上 2=左上 3=左 4=左下 5=右下
# 用户定义：左格有大城市→"XX东部"（即本格在城之东），右→西部，左上→东南，右上→西南，
# 左下→东北，右下→西北。
DIR_SUFFIX = {3: "东部", 0: "西部", 2: "东南", 1: "西南", 4: "东北", 5: "西北"}

# ⑥地形默认名（geography.js cells[id].terrain 判定；沼泽已归一，用户沿用「湿地」称呼）
TERRAIN_DEFAULT = {
    "森林": "无名森林",
    "丘陵": "无名丘陵",
    "山地": "无名山地",
    "沼泽": "无名湿地",
    "纯海洋格": "无名海洋",
}


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def node_dump(js_path, expr):
    """用 node require 加载 js 模块并求值表达式，返回 Python 对象"""
    code = (
        "const m = require(process.argv[1]);"
        "const e = process.argv[2];"
        "process.stdout.write(JSON.stringify(e ? m[e] : m));"
    )
    out = subprocess.run(["node", "-e", code, os.path.abspath(js_path), expr],
                         capture_output=True, text=True, encoding="utf-8")
    if out.returncode != 0:
        raise RuntimeError("node 求值失败: %s" % out.stderr)
    return json.loads(out.stdout)


def dir_index(dx, dy):
    """邻格相对本格的方位（0=右,1=右上,2=左上,3=左,4=左下,5=右下；60° 分桶）。
    dx/dy 为邻格中心坐标差；y 向下，翻转后以正北为 90°。"""
    if dx == 0 and dy == 0:
        return None
    deg = math.degrees(math.atan2(-dy, dx))  # 标准数学角：右=0°，上=90°
    return round(deg / 60.0) % 6


def main():
    # ---- 1. 三份 JSON：人工名 + 城市地形表 ----
    # 逐层收集：name_by_hex[hex] = 人工名（层高的优先）；city_layer[hex] = 层级名
    name_by_hex = {}
    city_layer = {}
    city_names_by_hex = {}   # hex -> [(name, layer)] 全量（跨层按优先级取首名）
    for layer, path in LAYERS:
        spec = load_json(path)
        names = spec["terrains"]["names"]
        for h, idxs in (spec["terrains"]["cells"] or {}).items():
            for i in idxs:
                if not (1 <= i <= len(names)) or not names[i - 1]:
                    continue
                city_names_by_hex.setdefault(h, []).append((names[i - 1], layer))
    for h, lst in city_names_by_hex.items():
        # 按层级优先级（大城市 > 小城市 > 城镇）排序取首名；同格同名同层去重
        lst.sort(key=lambda t: [l for l, _ in LAYERS].index(t[1]))
        name_by_hex[h] = lst[0][0]
        city_layer[h] = lst[0][1]

    # ── 1b. 方位数据：三份 JSON 的 cells/neighbors 一致，取大城市文件 ----
    geom_spec = load_json(SRC_BIG)
    cells_geo = geom_spec["cells"]           # hex -> {row,col,x,y}
    neighbors = geom_spec["neighbors"]       # hex -> [邻格...]

    # ---- 2. 读取 geography.js（每格地形，⑥默认名用）----
    old_geo = node_dump(SRC_GEO, "")
    old_cells = old_geo.get("cells") or {}

    # 旧城市附加字段迁移源：既存 hex_names.js 的 cities（同格同名自迁移）——
    # 城市信息.xlsx 作废后 geography.cities 为空表，若从那里读会丢失
    # 要塞/首都等既有迁移字段；从上次产物读则每次重跑都保持不丢。
    cur_cities = {}
    if os.path.exists(SRC_CUR):
        cur = node_dump(SRC_CUR, "")
        cur_cities = cur.get("cities") or {}

    # 旧城市附加字段索引：按 (hex, name) 找旧条目，用于同格同名迁移
    def old_city_entry(h, name):
        for c in cur_cities.get(h, []):
            if c.get("name") == name:
                return c
        return None

    # ---- 3. 全部格子（hexes.js 命名全集）----
    hexes = node_dump(SRC_HEXES, "")
    all_hexes = sorted(hexes["cells"].keys())

    # ---- 4. 生成每个格子的名字 ----
    names = {}
    for h in all_hexes:
        if h in name_by_hex:
            names[h] = name_by_hex[h]
            continue
        # 方位命名：按 ④层（大城市）→ 小城市 → 城镇，各层内按 左/右/左上/右上/左下/右下
        found = None
        for layer, _ in LAYERS:
            if found:
                break
            for d in (3, 0, 2, 1, 4, 5):     # 左、右、左上、右上、左下、右下
                # 找方向 d 的邻格
                nb = None
                my = cells_geo.get(h)
                if not my:
                    continue
                for n in neighbors.get(h, []):
                    nc = cells_geo.get(n)
                    if not nc:
                        continue
                    if dir_index(nc["x"] - my["x"], nc["y"] - my["y"]) == d:
                        nb = n
                        break
                if nb is None:
                    continue
                # 该邻格是否属于当前层（人工名集合）
                if city_layer.get(nb) == layer:
                    found = name_by_hex[nb] + DIR_SUFFIX[d]
                    break
        if found:
            names[h] = found
            continue
        # ⑥ 地形默认名
        terr = old_cells.get(h, {}).get("terrain") or []
        nation = old_cells.get(h, {}).get("nation")
        if not nation:
            names[h] = "无名海洋"
            continue
        default = None
        for t in terr:
            if t in TERRAIN_DEFAULT:
                default = TERRAIN_DEFAULT[t]
                break
        names[h] = default or "无名开阔地"

    # ---- 5. 新城市地形表（三份 JSON 为准；附加字段同格同名迁移）----
    cities = {}
    for h, lst in city_names_by_hex.items():
        entries = []
        for nm, layer in lst:
            old = old_city_entry(h, nm)
            entry = {"name": nm, "size": layer}
            if old:
                for k in ("production", "resource", "port", "controls",
                          "adjacentSeas", "capitalOf", "fortress", "extra"):
                    if k in old and old[k] is not None:
                        entry[k] = old[k]
            entries.append(entry)
        cities[h] = entries

    # 城市表完全以三份 JSON 为准（城市信息.xlsx 已作废）：旧表独有城市
    # （不在三份 JSON 中的，如 1044 乌里扬诺夫斯克、2332 迈科普等）不再保留——
    # 生产重建/地形判定的大/小/城镇身份一律由三份 JSON 决定。

    # ---- 6. 输出 hex_names.js ----
    data = {"names": names, "cities": cities}
    header = (
        "/* ../hex_names.js — 格子中文名与城市地形表\n"
        " * 自动生成文件，请勿手改。\n"
        " * 由 辅助文件/generate_hex_names.py 读取 大型/小型城市名称与位置.json、\n"
        " * 城镇名称与位置.json（hex.html v6 导出）+ hexes.js + 旧 geography.js 生成。\n"
        " * names[hex] = 该格确定的中文名（人工名 / 方位名如『沃罗涅日东部』/ 地形名\n"
        " *   如『无名森林』）；内部代码仍以 4 位数字代号为主键，中文名仅作日志显示。\n"
        " * cities[hex] = [{ name, size, production, resource, port, controls,\n"
        " *   adjacentSeas, capitalOf, fortress, extra }]：新城市地形表（城市信息.xlsx\n"
        " *   已作废）；size 取 大城市/小城市/城镇（三份 JSON 层级），要塞/首都等\n"
        " *   附加字段按同格同名从旧 geography.cities 迁移。\n"
        " */\n"
    )
    out = header
    out += "var hex_names = (typeof module !== \"undefined\" && module.exports)\n"
    out += "    ? (module.exports = {})\n"
    out += "    : (typeof window !== \"undefined\" ? (window.hex_names = {}) : {})\n\n"
    out += "hex_names.names = " + json.dumps(data["names"], ensure_ascii=False, indent=1) + "\n\n"
    out += "hex_names.cities = " + json.dumps(data["cities"], ensure_ascii=False, indent=1) + "\n"
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(out)

    # ---- 统计 ----
    named_total = len(names)
    manual = sum(1 for h in all_hexes if h in name_by_hex)
    dir_named = sum(1 for h in all_hexes if h not in name_by_hex and names[h] not in TERRAIN_DEFAULT.values() and not names[h].startswith("无名"))
    terr_named = sum(1 for h in all_hexes if names[h].startswith("无名"))
    print("写入 %s" % OUT)
    print("总格 %d：人工名 %d、方位名 %d、地形默认名 %d" % (named_total, manual, dir_named, terr_named))
    print("城市地形表格子 %d、城市条目 %d（要塞格 %d、带首都 %d）"
          % (len(cities), sum(len(v) for v in cities.values()),
             sum(1 for v in cities.values() if any(c.get("fortress") for c in v)),
             sum(1 for v in cities.values() if any(c.get("capitalOf") for c in v))))
    for h, v in sorted(cities.items()):
        for c in v:
            if c.get("fortress") or c.get("capitalOf"):
                print("  迁移保:", h, c["name"], "fortress=", c.get("fortress"), "cap=", c.get("capitalOf"))


if __name__ == "__main__":
    main()