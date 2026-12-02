/* 生成 ../hex.js —— 格子信息唯一权威来源
 *
 * ⚠ 【已失效·仅作存档】四个输入文件（hexes/geography/hex_names/pp_sources）
 *   已于 2026-10-08 从 ../ 删除，本脚本已不可再运行。
 *   此前它作为一次性迁移工具，把四个旧生成文件聚合为 hex.js；
 *   此后 hex.js 以【手写维护】为主——改格子数据直接编辑 ../hex.js。
 *
 * 产出格式说明：cells 每格一行紧凑对象，方便手改时按格子 id 定位编辑
 * （例：查/改第 0533 格 → 搜 "0533": 即可）。
 *
 * 本脚本读取的四个既有生成文件：
 *   ../hexes.js        几何坐标（cells[id].x/y/row/col）与邻接（neighbors）
 *   ../geography.js    地形(terrain)/国家(nation)/海域(seas)/战线(front)/
 *                      格边地形(edgeTerrains)/海洋湖泊格边(seaEdges)/
 *                      小剧本控制范围(controlRanges)
 *   ../hex_names.js    中文名(names) 与 城市表(cities)
 *   ../pp_sources.js   产值(pp.src)
 *
 * 用法：node 辅助文件/generate_hex_authority.js
 */
"use strict"

const fs = require("fs")
const path = require("path")

const DIR = path.resolve(__dirname, "..") // public/EuroFront
const hexes = require(path.join(DIR, "hexes.js"))
const geo = require(path.join(DIR, "geography.js"))
const hn = require(path.join(DIR, "hex_names.js"))
const pp = require(path.join(DIR, "pp_sources.js"))

/* ---- 聚合每一格的全部信息 ---- */
const cells = {}
for (const id in hexes.cells) {
	const c = hexes.cells[id]
	const g = geo.cells[id] || null
	const entry = { id, row: c.row, col: c.col, x: c.x, y: c.y }
	if (g && g.terrain && g.terrain.length) entry.terrain = g.terrain
	if (g && g.seas && g.seas.length) entry.seas = g.seas
	if (g && g.nation) entry.nation = g.nation
	if (g && g.front) entry.front = g.front
	if (hn.names && hn.names[id]) entry.name = hn.names[id]
	if (hn.cities && hn.cities[id] && hn.cities[id].length) entry.city = hn.cities[id]
	if (pp.src && pp.src[id]) entry.pp = pp.src[id]
	cells[id] = entry
}

/* ---- 每格查询辅助（等价旧 geography.geoOf/isLand/isSea/isCoastal） ---- */
/* 注意：函数体在序列化后位于 hex.js 顶层，只能引用同文件的全局名
 * hex（模块作用域内 var 声明，浏览器端同样可见），不得引用本脚本的
 * 局部变量（如上方 cells/renderOut——序列化后不再存在）。 */
function geoOf(id) {
	const c = hex.cells[id] || null
	return c
		? { terrain: c.terrain || [], nation: c.nation || null, seas: c.seas || [], front: c.front || null }
		: { terrain: [], nation: null, seas: [], front: null }
}
function isLand(id) { return !!hex.geoOf(id).nation }
function isSea(id) { return hex.geoOf(id).seas.length > 0 }
function isCoastal(id) {
	const c = hex.cells[id] || null
	return !!(c && c.nation && c.seas && c.seas.length > 0)
}

/* ---- 组装导出对象 ---- */
const out = {}
// 几何参数（原 hexes.js 顶层字段；hex_r 由 hex_w/2 派生，保守保留原值）
const g0 = geo.cells || {}
out.origin = hexes.origin
out.hex_w = hexes.hex_w
out.hex_h = hexes.hex_h
out.hex_r = hexes.hex_r
out.row_count = hexes.row_count
out.odd_row_cols = hexes.odd_row_cols
out.even_row_cols = hexes.even_row_cols
out.row_height = hexes.row_height
out.row_shift = hexes.row_shift
// 格子（唯一权威：几何 + 地形 + 国家 + 海域 + 战线 + 中文名 + 城市 + 产值）
out.cells = cells
// ---- 中文名/城市/产值不单独成表：中文名在 cells[id].name、城市在 city、
//      产值在 pp（data.js 现场派生 names/cities/src 兼容旧引用）
// 格边属性与控制范围
out.edgeTerrains = (geo.edgeTerrains && {
	names: geo.edgeTerrains.names || [],
	edges: geo.edgeTerrains.edges || {},
}) || { names: [], edges: {} }
out.seaEdges = (geo.seaEdges || []).slice()
out.controlRanges = (geo.controlRanges && { ...geo.controlRanges }) || {}
// 地形/国家名称列表（原 geography.names）
out.terrainNames = (geo.names && geo.names.terrain) || []
out.nationNames = (geo.names && geo.names.nation) || []
// 查询辅助
out.geoOf = geoOf
out.isLand = isLand
out.isSea = isSea
out.isCoastal = isCoastal

/* ---- 序列化为 JS 模块（原子写入，避免热重载读到半文件）
 * cells 表使用紧凑单行渲染（每格一行），便于此后手写维护。 */
const header = `/* ../hex.js — 格子信息唯一权威来源（手写维护）
 *
 * 本文件【允许直接手改、以手改为主】：首次由 辅助文件/generate_hex_authority.js
 * 聚合生成（一次性迁移工具，此后不要再运行，重跑会覆盖手写内容）；
 * 后续任何格子属性改动——几何/地形/国家/中文名/城市/产值——都直接编辑
 * 本文件此处，再 Ctrl+F5 刷新即可。改前建议先备份或记下原值。
 *
 * cells[id] = { id, row, col, x, y, terrain?, seas?, nation?, front?,
 *               name?, city?, pp? } —— 一颗格子的全部静态属性都在这里；
 * 规则判定地形/区域/中文名/产值一律读本文件（经 data.js 投影为
 * data.cells / data.geography / data.hex_names / data.pp_sources）。
 * 邻接表（hex.neighbors）不再写死数组：由格子 id 所在 row/col 网格按
 * odd-row 偏移公式推导，再剔除不存在的格；因此改格子编号/坐标后邻接
 * 自动保持正确。另导出 hex.neighbor_ids(id) 供规则层按需调用。
 */
`
/* 邻接推导段：不写死数组，由 row/col 网格按 odd-row 偏移公式推导 */
const NEIGHBOR_TAIL = `
/* ---- 六角格邻接【推导】— 不写死邻居数组 ---
 * 每格的邻居由 row/col 网格按 odd-row 偏移公式得到 6 个候选，
 * 再剔除网格中不存在的格（id 即“行2位+列2位”，row/col 直接读 cells）。
 * 公式：偶行用 [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1]]，
 *       奇行用 [[-1,0],[1,0],[0,-1],[0,1],[-1,1],[1,1]]
 * （1544 格全量比对，与旧写死表 100% 一致）。
 * hex.neighbors[id] 是该格邻居 id 列表（加载时由推导批量构建缓存，
 * 形态与旧“写死表”一致，data.neighbors 引用无需改动）；
 * 需要动态判断时可直接调用 hex.neighbor_ids(id)。
 */
var hex_exist = (function () {
	var m = {}
	for (var k in hex.cells) { var c = hex.cells[k]; m[c.row + "_" + c.col] = k }
	return m
})()
function hex_neighbor_ids(id) {
	var c = hex.cells[id]
	if (!c) return []
	var odd = c.row % 2 === 0
	var d = odd
		? [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1]]
		: [[-1,0],[1,0],[0,-1],[0,1],[-1,1],[1,1]]
	var out = []
	for (var i = 0; i < d.length; i++) {
		var nid = hex_exist[(c.row + d[i][0]) + "_" + (c.col + d[i][1])]
		if (nid !== undefined) out.push(nid)
	}
	return out
}
hex.neighbor_ids = hex_neighbor_ids
hex.neighbors = {}
for (var _k in hex.cells) hex.neighbors[_k] = hex_neighbor_ids(_k)
`

const file = path.join(DIR, "hex.js")
const body = "var hex = (typeof module !== \"undefined\" && module.exports)\n" +
	"    ? (module.exports = {})\n" +
	"    : (typeof window !== \"undefined\" ? (window.hex = {}) : {})\n\n" +
	"Object.assign(hex, " + renderObject(out) + ")\n" + NEIGHBOR_TAIL
const tmp = file + ".tmp"
fs.writeFileSync(tmp, header + body, "utf8")
fs.renameSync(tmp, file)

/* 统计输出 */
let withTerrain = 0, withNation = 0, withName = 0, withCity = 0, withPp = 0
for (const id in cells) {
	const c = cells[id]
	if (c.terrain) withTerrain++
	if (c.nation) withNation++
	if (c.name) withName++
	if (c.city) withCity++
	if (c.pp) withPp++
}
console.log("hex.js 生成完成")
console.log("  格子总数     :", Object.keys(cells).length)
console.log("  带地形       :", withTerrain)
console.log("  带国家/区域  :", withNation)
console.log("  带中文名     :", withName)
console.log("  带城市表     :", withCity)
console.log("  带产值       :", withPp)
console.log("  邻接表       :", Object.keys(cells).length, "格（全部由推导生成，无写死数组）")
console.log("  格边地形     :", Object.keys(out.edgeTerrains.edges).length)

/* 递归把普通对象渲染成 JS 字面量（键为字符串，两空格缩进）；
 * cells 表特判为「每格一行」的紧凑格式，方便手写维护时按 id 定位。 */
function renderObject(o, indent) {
	indent = indent || 0
	const pad = " ".repeat(indent)
	const pad2 = " ".repeat(indent + 1)
	const lines = []
	for (const k in o) {
		const v = o[k]
		if (k === "cells" && typeof v === "object" && v) {
			lines.push(pad2 + "\"cells\": " + renderCellsMap(v, indent + 1))
			continue
		}
		lines.push(pad2 + JSON.stringify(k) + ": " + renderValue(v, indent + 1))
	}
	return "{\n" + lines.join(",\n") + "\n" + pad + "}"
}
function renderCellsMap(m, indent) {
	const pad2 = " ".repeat(indent + 1)
	const cols = []
	for (const id in m) cols.push(pad2 + JSON.stringify(id) + ": " + JSON.stringify(m[id]))
	return "{\n" + cols.join(",\n") + "\n" + " ".repeat(indent) + "}"
}
function renderValue(v, indent) {
	if (v === null || v === undefined) return "null"
	if (typeof v === "number" || typeof v === "boolean") return JSON.stringify(v)
	if (typeof v === "string") return JSON.stringify(v)
	if (Array.isArray(v)) {
		if (!v.length) return "[]"
		const pad2 = " ".repeat(indent + 1)
		return "[\n" + pad2 + v.map(x => renderValue(x, indent + 1)).join(",\n" + pad2) + "\n" + " ".repeat(indent) + "]"
	}
	if (typeof v === "object") return renderObject(v, indent)
	if (typeof v === "function") {
		// 函数按原始源码序列化（脚本全靠同一份定义生成，无状态）
		return "(" + Function.prototype.toString.call(v) + ")"
	}
	return "null"
}