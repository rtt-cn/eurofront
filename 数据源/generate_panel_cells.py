# -*- coding: utf-8 -*-
"""辅助生成脚本（与模组运行无关，模组完成后可删除）

从「回合与生产面板格子定义信息.xlsx」生成模组正式数据文件：
  ../panel_cells.js —— 回合与生产面板的格子定义（id / 名称 / 左上角像素坐标 / 尺寸 / 所属区域）

用法：python generate_panel_cells.py
输出文件由脚本整体重写，勿手改；格子定义更新后重跑即可。
"""
import json
import os
import openpyxl

BASE = os.path.dirname(__file__)
SRC = os.path.join(BASE, "回合与生产面板格子定义信息.xlsx")
OUT = os.path.join(BASE, "..", "panel_cells.js")

wb = openpyxl.load_workbook(SRC, data_only=True)
ws = wb["Sheet1"]
cells = {}
for row in ws.iter_rows(min_row=2, values_only=True):
    if not row or row[0] is None:
        continue
    cid, name, x, y, size, area = row
    w, h = str(size).replace(" ", "").split("×")
    cells[int(cid)] = {
        "id": int(cid),
        "name": str(name).strip(),
        "x": int(x),
        "y": int(y),
        "w": int(w),
        "h": int(h),
        "area": (str(area).strip() if area else None),
    }

out = (
    "/* 回合与生产面板格子定义 —— 由 辅助文件/generate_panel_cells.py 自动生成，勿手改 */\n"
    "var panel_cells = (typeof module !== \"undefined\" && module.exports)\n"
    "    ? (module.exports = {})\n"
    "    : (typeof window !== \"undefined\" ? (window.panel_cells = {}) : {})\n"
    "Object.assign(panel_cells, "
    + json.dumps(cells, ensure_ascii=False, indent=1)
    + ")\n"
)
# 原子写入（临时文件 + os.replace）：避免服务器热重载在文件写到一半时
# 读到截断内容而 require 失败（load_rules 的 catch 会留下无 setup 的占位模块）。
import tempfile
tmp = tempfile.NamedTemporaryFile(
    mode="w", encoding="utf-8", dir=os.path.dirname(OUT),
    prefix=".panel_cells.", suffix=".tmp", delete=False)
with tmp:
    tmp.write(out)
os.replace(tmp.name, OUT)
print("wrote %d cells -> %s" % (len(cells), OUT))