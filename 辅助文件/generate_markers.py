# -*- coding: utf-8 -*-
"""读取 标记算子定义.xlsx 生成 ../markers.js（自动生成，请勿手改）。

标记算子（非单位）定义：ID、名称、图片素材（counters/ 目录）、以及
仿 POG 的 bevel 外框参照（POG colors.css 中同名标记的色板，见 play.css
最下方 .piece.bevel_* 标记类）。表格改动后重跑本脚本即可。
"""
import json
import openpyxl

XLSX = "标记算子定义.xlsx"
OUT = "../markers.js"


def main():
    wb = openpyxl.load_workbook(XLSX, data_only=True)
    ws = wb["Sheet1"]

    markers = []
    for row in ws.iter_rows(min_row=2, values_only=True):
        if row[0] is None:
            continue
        mid, name, image, bevel = row
        name = str(name).strip()
        image = str(image).strip()
        bevel = str(bevel).strip()
        # bevel 参照列形如 "allied_war_status.webp"，去掉扩展名留存参照名
        if bevel.endswith(".webp"):
            bevel = bevel[:-len(".webp")]
        # 2026-10-06 空袭标记的 bevel 参照列填的是描述文字：「使用等同于GE单位的
        # bevel」→ POG 德国 GE 单位色板（.piece.bevel_ge）、「使用等同于SU单位的
        # bevel」→ POG 俄国 RU 单位色板（.piece.bevel_ru，SU=苏联）。
        if bevel == "使用等同于GE单位的bevel":
            bevel = "ge"
        elif bevel == "使用等同于SU单位的bevel":
            bevel = "ru"
        # 名称笔误归一：表格第 9 行「天气讲学」实为「天气降雪」（见图片名）
        if name == "天气讲学标记":
            name = "天气降雪标记"
        markers.append({
            "id": str(mid),
            "name": name,
            "image": image,
            "bevel": bevel,
        })

    lines = [
        "/* markers.js — 标记算子定义（自动生成，请勿手改）",
        " * 由 辅助文件/generate_markers.py 读取 标记算子定义.xlsx 生成。",
        " * 素材位于 counters/ 目录（180×180 PNG）；bevel 为 POG 同款参照",
        " *（POG 标记 bevel 色板，客户端按 .piece.bevel_* 类套用，见 play.css）。 */",
        "",
        "const m = (typeof module !== \"undefined\" && module.exports) ?",
        "\t(module.exports = {}) :",
        "\t(window.markers = {})",
        "",
        "m.markers = %s" % json.dumps(markers, ensure_ascii=False, indent="\t"),
        "",
    ]
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    print("生成 %s：%d 个标记算子" % (OUT, len(markers)))


if __name__ == "__main__":
    main()