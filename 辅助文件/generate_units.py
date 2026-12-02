# -*- coding: utf-8 -*-
"""辅助生成脚本（与模组运行无关，模组完成后可删除）

读取两张工具表，生成模组正式数据文件 ../units.js：
  - 「单位数据.xlsx」（列）：ID/国籍代码/单位名称/单位类型/规模/特殊身份/
    番号/兵力等级范围/初设兵力等级/初设位置
  - 「国家信息.xlsx」（列）：ID/Euro中的国家代码/中文名称/类型/参战状态/
    该国算子使用POG中的哪国bevel颜色

素材按“层”存放在 pieces/ 下六个子目录：
  第1层-底色 / 第2层-兵种 / 第3层-规模 / 第4层-特殊身份 / 第5层-番号 / 第6层-兵力数值
组装顺序：底色 → 兵种 → 规模 → 特殊身份 → 番号 → 兵力图。
  · 底色：优先 "{AX|AP}-{代码}底色.png"，单侧固定国回退 "{代码}底色.png"
    （BR/FR/GE/IT/PO/SU/US 只有单侧底色，无 AX-/AP- 前缀）。
  · 兵种：单位类型为 HQ/THQ/SHQ 时【不叠加】兵种层；类型“坦克”映射为“装甲”兵种图。
  · 特殊身份：表值为“无”不叠加；其余需在 第4层 有同名 png。
  · 番号：表值为“无”不叠加；其余在 第5层 取“番号{label}.png”或同名 png。
  · 兵力图：第6层“兵力{当前}-{最大}.png”，随兵力等级增减换图。

用法：python generate_units.py
输出文件由脚本整体重写，请勿手改；更新表格/增删素材后重跑即可。
"""

import os
import re
import openpyxl

BASE = os.path.dirname(os.path.abspath(__file__))
UNITS_XLSX = os.path.join(BASE, "单位数据.xlsx")
NATIONS_XLSX = os.path.join(BASE, "国家信息.xlsx")
PIECES_DIR = os.path.join(BASE, "..", "pieces")
OUT = os.path.join(BASE, "..", "units.js")

LAYERS = {
    "base": "第1层-底色",
    "type": "第2层-兵种",
    "scale": "第3层-规模",
    "special": "第4层-特殊身份",
    "label": "第5层-番号",
    "level": "第6层-兵力数值",
}

# 类型 → 兵种层文件名（不含扩展名）；None 表示该类型不叠加兵种层
TYPE_ASSET = {
    "步兵": "步兵", "机步": "机步", "山地步兵": "山地步兵",
    "骑兵": "骑兵", "要塞": "要塞", "装甲": "装甲", "两栖步兵": "两栖步兵",
    "突击": "突击", "伞兵": "伞兵", "坦克": "装甲",  # 坦克 → 装甲兵种图
    "卫戍": None,                                    # 卫戍不叠加兵种层
    "HQ": None, "THQ": None, "SHQ": None,            # 指挥部不叠加兵种层
}

# ---- 单位表 ----
units = []
ws = openpyxl.load_workbook(UNITS_XLSX)[
    openpyxl.load_workbook(UNITS_XLSX).sheetnames[0]]
for row in list(ws.iter_rows(values_only=True))[1:]:
    if row[0] is None:
        continue
    lo, hi = [int(x) for x in str(row[7]).split("-")]
    units.append({
        "id": str(row[0]).strip(),
        "nation": str(row[1]).strip(),
        "name": str(row[2]).strip(),
        "type": str(row[3]).strip(),
        "scale": str(row[4]).strip(),
        "special": str(row[5]).strip(),
        "label": str(row[6]).strip(),
        "level_min": lo,
        "level_max": hi,
        "level": int(row[8]),
        "start": str(row[9]).strip() if row[9] is not None else "",
    })
units_sorted = sorted(units, key=lambda u: int(u["id"]))

# ---- 国家表 ----
nations = []
ws_n = openpyxl.load_workbook(NATIONS_XLSX)[
    openpyxl.load_workbook(NATIONS_XLSX).sheetnames[0]]
for row in list(ws_n.iter_rows(values_only=True))[1:]:
    if row[0] is None:
        continue
    side_text = str(row[4]).strip()
    # 参战状态 → 初始阵营侧：固定国/亲轴 → AX；亲同盟 → AP；苏联 → SU。
    # 中立国（未真正加入）先按“亲”的一侧取底色与 bevel，政治事件可改。
    side = "SU" if side_text == "SU" else (
        "AP" if (side_text == "AP" or "亲同盟" in side_text) else "AX")
    nations.append({
        "code": str(row[1]).strip(),
        "name": str(row[2]).strip(),
        "type": str(row[3]).strip(),
        "side": side,
        "bevel": str(row[5]).strip(),
    })
nations_sorted = sorted(nations, key=lambda n: n["code"])

# ---- 素材清单（按层扫描 pieces 子目录） ----
assets_by_layer = {key: sorted(f for f in os.listdir(os.path.join(PIECES_DIR, d))
                               if f.lower().endswith(".png"))
                   for key, d in LAYERS.items()}
assets_flat = [{"layer": key, "file": f}
               for key in ("base", "type", "scale", "special", "label", "level")
               for f in assets_by_layer[key]]

# ---- 素材完备性校验（缺图仅警告，不阻止生成） ----
missing = []
for u in units_sorted:
    # 底色
    side = next((n["side"] for n in nations_sorted
                 if n["code"] == u["nation"]), "AX")
    base = side + "-" + u["nation"] + "底色.png"
    if base not in assets_by_layer["base"]:
        base = u["nation"] + "底色.png"
    if base not in assets_by_layer["base"]:
        missing.append("%s 需要底色 %s" % (u["name"], base))
    # 兵种层（HQ/THQ/SHQ 不叠加；坦克映射为装甲）
    t = TYPE_ASSET.get(u["type"])
    if t is not None and (t + "兵种.png") not in assets_by_layer["type"]:
        missing.append("%s 需要兵种 %s兵种.png" % (u["name"], t))
    # 规模层（规模为“无”的指挥部等不叠加规模层）
    if u["scale"] != "无" and (u["scale"] + "规模.png") not in assets_by_layer["scale"]:
        missing.append("%s 需要规模 %s规模.png" % (u["name"], u["scale"]))
    # 特殊身份层（表值“无”或残留“和”不叠加；“，/,”分隔的多个身份各叠一层——
    # 2026-10-07 用户更新：一个单位可有 2 个特殊身份，如「北线老兵单位，近卫单位」）
    if u["special"] not in ("无", "和"):
        for special in re.split(r"[，,]", u["special"]):
            sp = special.strip()
            if sp and (sp + ".png") not in assets_by_layer["special"]:
                missing.append("%s 需要特殊 %s.png" % (u["name"], sp))
    # 番号层（表值“无”不叠加；素材两种命名：“番号{label}.png”与“{label}.png”）
    if u["label"] != "无":
        lname = "番号" + u["label"] + ".png"
        if lname not in assets_by_layer["label"] and (u["label"] + ".png") not in assets_by_layer["label"]:
            missing.append("%s 需要番号 %s" % (u["name"], lname))
    # 兵力数值层
    for lv in range(u["level_min"], u["level_max"] + 1):
        if ("兵力%d-%d.png" % (lv, u["level_max"])) not in assets_by_layer["level"]:
            missing.append("%s 需要兵力%d-%d.png" % (u["name"], lv, u["level_max"]))

# ---- 拼 JSON ----
def json_value(v):
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return repr(v)
    return '"' + str(v).replace("\\", "\\\\").replace('"', '\\"') + '"'

def dump_map(arr):
    items = []
    for obj in arr:
        inner = ", ".join('%s: %s' % ('"%s"' % k, json_value(v))
                          for k, v in obj.items())
        items.append("    { " + inner + " }")
    return "[\n" + ",\n".join(items) + "\n]"

units_js = dump_map(units_sorted)
nations_js = dump_map(nations_sorted)
assets_js = "[\n" + ",\n".join(
    "    { layer: %s, file: %s }" % (json_value(a["layer"]), json_value(a["file"]))
    for a in assets_flat) + "\n]"

head = """/* ..\\units.js — 单位配方 / 国家信息 / 素材清单（自动生成，请勿手改）
 * 由 辅助文件/generate_units.py 读取 单位数据.xlsx、国家信息.xlsx 生成。
 * 修改单位或国家请更新表格后重跑脚本；新增素材需放入 pieces 对应层目录后重跑。
 *
 * 算子画面由客户端按”配方“实时组装（叠加顺序，素材按层存放于 pieces/）：
 *   底色(AX/AP-{代码}底色 或 {代码}底色，依阵营侧)
 *   -> 兵种({类型}兵种；HQ/THQ/SHQ 不叠加；坦克用装甲兵种)
 *   -> 规模({规模}规模) -> 特殊身份({特殊}.png) -> 番号(番号{番号}.png)
 *   -> 兵力图(兵力{当前}-{最大}.png，等级增减时换图)
 * 等级面之间仅“兵力等级数字/兵力图”不同，其余元素完全复用。
 * 立体边框（bevel）由 国家信息.bevel 决定（AH/BE 视阵营侧切换）。
 */

const u = (typeof module !== "undefined" && module.exports) ?
	(module.exports = {}) :
	(window.units = {})

/* ---- 单位配方 ---- */

u.units = %s

/* ---- 国家信息 ---- */

u.nations = %s

/* ---- 素材清单（pieces 各层目录，layer 为层名缩写） ---- */

u.assets = %s
""" % (units_js, nations_js, assets_js)

with open(OUT, "w", encoding="utf-8") as f:
    f.write(head)

print("生成完成：%d 个单位，%d 个国家，%d 张素材 → %s"
      % (len(units_sorted), len(nations_sorted), len(assets_flat), os.path.abspath(OUT)))
if missing:
    print("!! 缺失素材警告（%d 项）：" % len(missing))
    for m in missing:
        print("   - " + m)
else:
    print("素材完备性：全部通过")