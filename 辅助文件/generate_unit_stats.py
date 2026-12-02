# -*- coding: utf-8 -*-
"""辅助生成脚本（与模组运行无关，模组完成后可删除）

读取「兵种信息表.xlsx」，生成模组正式数据文件 ../unit_stats.js。
当前消费七列：
  - 移动力（= 单位在一个移动阶段中可移动的最大格数，移动阶段使用）；
  - 攻击火力 / 防御火力（= 作为攻击方/防御方时的火力等级 SF/DF；「无」=
    不参与开火，HQ/SHQ 即「无」；TF 为规则预留，兵种信息表暂无，命中判定
    见 rules.js fire_hits）；
  - AX恢复成本 / SU恢复成本（= 生产阶段中，该阵营恢复 1 点兵力需支付的
    产值 PP；「None」= 该阵营无此兵种编制，不可恢复——见 rules.js
    生产恢复使用）；
  - AX重建成本 / SU重建成本（= 生产阶段中，该阵营重建一个阵亡区域单位需
    支付的产值 PP；「None」= 该阵营无此兵种编制，不可重建——见 rules.js
    重建使用。重建成本与恢复成本各自取值，互不影响）。

表格中「HQ/SHQ」一行覆盖单位类型 HQ 与 SHQ 两个取值；
表格未列出的兵种（如 要塞、THQ）不在生成文件中，由规则层按移动力 0 /
火力「无」兜底。

用法：python generate_unit_stats.py
"""
import openpyxl

wb = openpyxl.load_workbook("兵种信息表.xlsx", data_only=True)
ws = wb.active
rows = list(ws.iter_rows(values_only=True))
assert rows[0][0] == "兵种名称" and rows[0][1] == "移动力", rows[0]

def norm(name):
    return str(name).strip()

def rc(v):
    """恢复/重建成本列取值：整数原样、'None' → None（该阵营无此编制）。"""
    if v is None or str(v).strip() in ("None", "无"):
        return None
    return int(v)

def enter(name, mv, atk, dfn, ax_rc, ax_rb, su_rc, su_rb, out):
    if norm(name) == "HQ/SHQ":
        for t in ("HQ", "SHQ"):
            out[t] = (int(mv), str(atk).strip(), str(dfn).strip(),
                      rc(ax_rc), rc(ax_rb), rc(su_rc), rc(su_rb))
    else:
        out[norm(name)] = (int(mv), str(atk).strip(), str(dfn).strip(),
                           rc(ax_rc), rc(ax_rb), rc(su_rc), rc(su_rb))

rows_data = {}
for row in rows[1:]:
    name, mv, atk, dfn, ax_rc, ax_rb, su_rc, su_rb, *_ = row
    if name is None or mv is None:
        continue
    if isinstance(mv, float) and mv.is_integer():
        mv = int(mv)
    enter(name, mv, atk, dfn, ax_rc, ax_rb, su_rc, su_rb, rows_data)

lines = [
    "/* ..\\unit_stats.js — 兵种信息表（自动生成，请勿手改）",
    " * 由 辅助文件/generate_unit_stats.py 读取 兵种信息表.xlsx 生成。",
    " * 修改兵种数据请更新表格后重跑脚本。",
    " *",
    " * 移动力 = 单位在一个移动阶段中可移动的最大格数（rules.js 移动阶段使用）；",
    " * 攻击火力/防御火力 = 该兵种作为攻击方/防御方时的火力等级（SF：掷出6计1伤；",
    " *   DF：5/6 计1伤；TF：4/5/6 计1伤——TF 为规则预留，见 rules.js fire_hits）；",
    " *   「无」= 不参与开火（HQ/SHQ；表格未列出的兵种如 要塞/THQ 亦按「无」兜底）。",
    " * 恢复成本 = 生产阶段恢复 1 点兵力需支付的产值 PP（AX/SU 各自取值；",
    " *   None = 该阵营无此兵种编制，不可恢复——见 rules.js 生产恢复）。",
    " * 重建成本 = 生产阶段重建 1 个阵亡区域单位需支付的产值 PP（AX/SU 各自取值；",
    " *   None = 该阵营无此兵种编制，不可重建——见 rules.js 生产重建。",
    " *   与恢复成本各自取值，互不影响）。",
    " */",
    "",
    "const s = (typeof module !== \"undefined\" && module.exports) ?",
    "\t(module.exports = {}) :",
    "\t(window.unit_stats = {})",
    "",
    "/* ---- 各兵种移动力 ---- */",
    "",
    "s.moves = {",
]
for name, (mv, _, _, _, _, _, _) in rows_data.items():
    lines.append(f"\t\"{name}\": {mv},")
lines.append("}")
lines.append("")
lines.append("/* ---- 各兵种火力等级（攻击/防御）---- */")
lines.append("")
lines.append("s.attack_fire = {")
for name, (_, atk, _, _, _, _, _) in rows_data.items():
    lines.append(f"\t\"{name}\": \"{atk}\",")
lines.append("}")
lines.append("")
lines.append("s.defense_fire = {")
for name, (_, _, dfn, _, _, _, _) in rows_data.items():
    lines.append(f"\t\"{name}\": \"{dfn}\",")
lines.append("}")
lines.append("")
lines.append("/* ---- 各兵种恢复成本（生产阶段，AX/SU 按阵营各自取值）---- */")
lines.append("")
lines.append("s.restore_cost = {")
for name, (_, _, _, ax_rc, _, su_rc, _) in rows_data.items():
    jsv = lambda v: "null" if v is None else str(v)
    lines.append(f"\t\"{name}\": {{ AX: {jsv(ax_rc)}, SU: {jsv(su_rc)} }},")
lines.append("}")
lines.append("")
lines.append("/* ---- 各兵种重建成本（生产阶段，AX/SU 按阵营各自取值）---- */")
lines.append("")
lines.append("s.rebuild_cost = {")
for name, (_, _, _, _, ax_rb, _, su_rb) in rows_data.items():
    jsv = lambda v: "null" if v is None else str(v)
    lines.append(f"\t\"{name}\": {{ AX: {jsv(ax_rb)}, SU: {jsv(su_rb)} }},")
lines.append("}")
lines.append("")

open("../unit_stats.js", "w", encoding="utf-8").write("\n".join(lines))
print("wrote ../unit_stats.js with", len(rows_data), "types")