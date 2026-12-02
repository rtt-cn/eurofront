# -*- coding: utf-8 -*-
"""辅助生成脚本（与模组运行无关，模组完成后可删除）

从「东线小剧本算子信息.xlsx」生成东线教学剧本的初始部署数据：
  ../Scenary(east).js —— deploy(开局在地图) / delayed(后续增援) / startDead(开局阵亡) / unmatched(未匹配)

单位按「名称」与 ../units.js 中的单位精确匹配（units.js 由 generate_units.py 生成，
名称不含空格差异；同名字单位在本数据中不存在）。无法匹配的行只记录进 unmatched，
不进入任何部署列表，交由人工在表格中修正后重跑本脚本。

位置列约定（表格第4列）：
  4 位数字  —— 初设格子 id（如 0731），开局部署于此、以「初设兵力等级」出场；
  YYYY年…  —— 后续增援到达月份，开局不上场（进入 delayed）。增援月份不分上/
               下半月：写入 delayed 时规约为「YYYY年M月」（如 1943年2月）；
               rules.js 在每月第一回合将其生成到待部署增援格。
  '阵亡区域' —— 开局即位于阵亡区域（进入 startDead，具体阵亡格由 eliminated.js 判定）。

第5列为「初设兵力类型」（兵力池）：初设阶段转移兵力时该单位从哪个池增减
（如 HQ兵力/步兵兵力/装甲兵力/机步兵力/仆从国步兵/仆从国卫戍/骑兵兵力/突击兵力）。
仅 deploy 单位需要（delayed/startDead 单位初设阶段不上场，池无意义）；deploy
行的第5列保证有值（缺失/为空的 deploy 行会在此告警，请人工修正后重跑）。

用法：python generate_east_deploy.py
输出文件由脚本整体重写，勿手改。
"""
import json
import os
import re
import openpyxl

BASE = os.path.dirname(__file__)
SRC = os.path.join(BASE, "东线小剧本算子信息.xlsx")
UNITS_JS = os.path.join(BASE, "..", "units.js")
OUT = os.path.join(BASE, "..", "Scenary(east).js")

# 从 units.js 中抽取 id -> name（该文件由脚本生成，字段顺序固定：id, nation, name…）
name_by_id = {}
with open(UNITS_JS, encoding="utf-8") as f:
    text = f.read()
for m in re.finditer(r'\{\s*"id":\s*"([\w-]+)",\s*"nation":\s*"[^"]*",\s*"name":\s*"([^"]*)"', text):
    name_by_id[m.group(1)] = m.group(2)
id_by_name = {name: uid for uid, name in name_by_id.items()}

wb = openpyxl.load_workbook(SRC, data_only=True)
ws = wb["Sheet1"]

deploy, delayed, start_dead, unmatched = [], [], [], []
warn_pool = []

def norm_pos(v):
    if v is None:
        return ""
    s = str(v).strip()
    return s

for row in ws.iter_rows(min_row=2, values_only=True):
    # 列：序号(0) 名称(1) 初设兵力等级(2) 初设位置(3) 初设兵力类型(4)
    if not row or row[1] is None:
        continue
    name = str(row[1]).strip()
    level = int(row[2]) if row[2] is not None else 1
    pos = norm_pos(row[3])
    pool = str(row[4]).strip() if row[4] is not None else ""

    uid = id_by_name.get(name)
    if not uid:
        unmatched.append({"name": name, "pos": pos, "level": level})
        continue

    if re.fullmatch(r"\d{3,4}", pos):
        if not pool:
            warn_pool.append(name)
        deploy.append({"id": uid, "grid": pos.zfill(4), "level": level, "pool": pool})
    elif re.match(r"\d{4}年", pos):
        # 增援月份不分上/下半月（2026-10-10 用户定义）：规约为「YYYY年M月」，
        # 如 "1943年2月上半月" → "1943年2月"；rules.js 据此在每月第一回合
        # 把单位生成到待部署增援格。
        m = re.match(r"(\d{4}年\d{1,2}月)", pos)
        delayed.append({"id": uid, "level": level, "date": m.group(1) if m else pos})
    elif pos == "阵亡区域":
        start_dead.append({"id": uid, "level": level})

# 重新生成前保留旧文件末尾的「剧本配置段」（east.config 为手写维护段，不随表格
# 重写；脚本只负责 deploy/delayed/startDead/unmatched 四段。找不到旧文件或旧文件
# 尚无配置段时，本轮不追加任何配置段）
CONFIG_MARKER = "/* ==== 剧本配置段"
config_tail = ""
try:
    with open(OUT, encoding="utf-8") as f:
        _old = f.read()
    _i = _old.find(CONFIG_MARKER)
    if _i >= 0:
        config_tail = _old[_i:].rstrip("\n")
except OSError:
    pass

lines = [
    "/* ../Scenary(east).js — 东线教学剧本初始部署（自动生成，勿手改）",
    " * 由 辅助文件/generate_east_deploy.py 读取 东线小剧本算子信息.xlsx 生成；",
    " * 表格更新后重新运行脚本即可。",
    " * deploy     : 开局在地图上的单位（初设位置=格子 id，初设兵力等级=level，",
    " *              pool=第5列「初设兵力类型」——初设阶段转移兵力所用的兵力池）",
    " * delayed    : 开局不上场、到增援回合才生成的单位（date=增援月份「YYYY年M月」，",
    " *              不分上/下半月；规则在每月第一回合生成到待部署增援格）",
    " * startDead  : 开局即位于阵亡区域的单位（具体阵亡格见 eliminated.js findFor）",
    " * unmatched  : 表格中有、但 units.js 中无同名称单位的行（需人工核对修正）",
    " * east.config: 剧本初始设置段（手写维护，脚本重跑时原样保留）",
    " */",
    'var east = (typeof module !== "undefined" && module.exports)',
    '    ? (module.exports = {})',
    '    : (typeof window !== "undefined" ? (window.east = {}) : {})',
    "",
    "east.deploy = " + json.dumps(deploy, ensure_ascii=False, indent=1) + "",
    "",
    "east.delayed = " + json.dumps(delayed, ensure_ascii=False, indent=1) + "",
    "",
    "east.startDead = " + json.dumps(start_dead, ensure_ascii=False, indent=1) + "",
    "",
    "east.unmatched = " + json.dumps(unmatched, ensure_ascii=False, indent=1),
    "",
]
# east.config 为手写配置段：重新生成后原样追加在文件末尾（脚本不生成此段内容）
if config_tail:
    lines += ["", config_tail, ""]
with open(OUT, "w", encoding="utf-8") as f:
    f.write("\n".join(lines))

print("deploy=%d delayed=%d startDead=%d unmatched=%d" % (
    len(deploy), len(delayed), len(start_dead), len(unmatched)))
for u in unmatched:
    print("  UNMATCHED:", u)
for n in warn_pool:
    print("  WARN 第5列(初设兵力类型)为空的 deploy 行:", n)