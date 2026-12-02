/* 辅助生成脚本（与模组运行无关，模组完成后可删除）
 *
 * 从 hex.html 工具导出的规格 json（hex1~hex4 任一份，几何完全相同）生成模组正式数据文件：
 *   ../../hexes.js —— 六角格网络定义（几何参数 + cells + neighbors）
 *
 * 用法：node generate_hexes.js
 * 输出文件由脚本整体重写，勿手改；如需调整格子网络请更新规格 json 后重跑。
 *
 * 新版规格 json（hex.html v6）结构与旧版 hex-spec.json 不同：
 *   - 顶层含 tool / map / map_size / orientation / labeling / hex / origin / grid /
 *     disabled / disabled_edges / terrains / edge_terrains / edge_styles / cells / neighbors；
 *   - cells[id] = { row, col, x, y }（x/y 为格中心，地图像素坐标）；
 *   - neighbors[id] = [...]（已含「禁用格边」影响，是权威数据）；
 *   - grid.rows = { count, odd_cols, even_cols }；grid.row_spacing / even_shift / shift_dir。
 *
 * 自动选择规格文件：优先 hex2(国家).json，其次 hex1/hex3/hex4，最后 hex-spec.json。
 */

const fs = require("fs")
const path = require("path")

const BASE = __dirname
const SPECS = [
	"hex2(国家).json",
	"hex1(基础地形).json",
	"hex3(海域).json",
	"hex4(战线划分).json",
	"hex-spec.json",
]
const OUT = path.join(__dirname, "..", "hexes.js")

function loadSpec() {
	for (const name of SPECS) {
		const p = path.join(BASE, name)
		if (fs.existsSync(p)) {
			try {
				const spec = JSON.parse(fs.readFileSync(p, "utf8"))
				if (spec && spec.cells && spec.grid && spec.grid.rows)
					return { name, spec }
			} catch (e) { /* 继续尝试下一个 */ }
		}
	}
	throw new Error("未找到可用的规格 json（hex1~hex4 或 hex-spec.json）")
}

const { name: specName, spec } = loadSpec()

/* ---- cells ---- */

const cells = {}
for (const [id, c] of Object.entries(spec.cells)) {
	cells[id] = { id, row: c.row, col: c.col, x: c.x, y: c.y }
}

/* ---- neighbors（直接使用 spec.neighbors，权威）---- */
const neighbors = {}
for (const a of Object.keys(cells)) {
	let list = (spec.neighbors && spec.neighbors[a]) || []
	list = list.filter(b => cells[b])	// 剔除指向不存在格子的引用
	neighbors[a] = list
}

/* ---- 几何参数（来自 spec） ---- */

const hex = spec.hex
const grid = spec.grid.rows
const origin = spec.origin

/* ---- 输出 hexes.js ---- */

function dumpObj(obj, indent) {
	const pad = " ".repeat(indent)
	const lines = Object.entries(obj).map(([k, v]) => {
		if (Array.isArray(v))
			return `${pad}${JSON.stringify(k)}: [${v.map(JSON.stringify).join(", ")}],`
		return `${pad}${JSON.stringify(k)}: ${JSON.stringify(v)},`
	})
	return "{\n" + lines.join("\n") + "\n" + pad.slice(0, -1) + "}"
}

const out = `/* ${path.relative(__dirname, OUT)} — 六角格网络定义
 * 自动生成文件，请勿手改。
 * 由 辅助文件/generate_hexes.js 读取 ${specName} 生成；
 * 修改格子网络：更新规格 json（hex.html v6 工具导出的初版，后续
 * 标注地形/特殊类型后一并回归）。
 * cells[id] = { id, row, col, x, y }（x/y 为格中心，地图像素坐标）。
 * neighbors[id] = [...]：与 id 相邻的格子 id 列表（六角格六邻）。
 */

const hex = (typeof module !== "undefined" && module.exports) ?
	(module.exports = {}) :
	(window.hexes = {})

/* ---- 几何参数（规格 json） ---- */

hex.origin = ${JSON.stringify({ x: origin.x, y: origin.y })}
hex.hex_w = ${hex.w}
hex.hex_h = ${hex.h}
hex.hex_r = ${(hex.w / 2).toFixed(3)}
hex.row_count = ${grid.count}
hex.odd_row_cols = ${grid.odd_cols}
hex.even_row_cols = ${grid.even_cols}
hex.row_height = ${spec.grid.row_spacing}
hex.row_shift = ${spec.grid.even_shift}

/* ---- 六角格 ---- */

hex.cells = ${dumpObj(cells, 0)}

/* ---- 相邻关系 ---- */

hex.neighbors = ${dumpObj(neighbors, 0)}
`

fs.writeFileSync(OUT, out)

const total = Object.keys(cells).length
const edge = Object.values(neighbors).filter(n => n.length < 6).length
console.log(`读取规格：${specName}`)
console.log(`生成完成：${total} 个格子，小于 6 邻的边界格 ${edge} 个 → ${OUT}`)
