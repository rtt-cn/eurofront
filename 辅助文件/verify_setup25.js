"use strict"

/* 需求#25 node 行为模拟：前线格 / 堆叠限制 / HQ·SHQ 禁令 / 完成初设按钮状态。
 * 直接 require rules.js（与本会话同源），走 action/view 全链路：
 *  1) AX_FRONTLINE / SU_FRONTLINE 列表与堆叠限制基数核对；
 *  2) 初始 AX 布局：prompt「轴心国初设阶段(前线未填满单位)」+ overflow 存在 + end_setup=false；
 *  3) HQ/SHQ 单位 move 到前线格 REJECT，普通单位 ACCEPT；
 *  4) 填满全部前线格 → prompt 变「有格子超出堆叠限制」；
 *  5) 疏散超限格 → prompt「符合初设限制」+ end_setup=true → 完成初设 → active 交 SU。 */

const rules = require("../rules.js")

let pass = 0, fail = 0
function check(label, got, want) {
	const ok = JSON.stringify(got) === JSON.stringify(want)
	if (ok) { pass++; console.log("  ✓ " + label) }
	else { fail++; console.log("  ✗ " + label + "\n       got  " + JSON.stringify(got) + "\n       want " + JSON.stringify(want)) }
}

/* 构造东线初始 state（与 rules.setup 相同部署逻辑的副本） */
function fresh_state() {
	const data = require("../data.js")
	const east = require("../east.js")
	const units = []
	for (const e of east.deploy) units.push({ id: e.id, grid: e.grid, level: e.level })
	for (const e of east.startDead) {
		const u = data.units.find(x => x.id === e.id)
		const res = data.eliminated.findFor(u, n => (data.nations_by_code[n] || {}).side)
		const pan = res && data.panel_cells_by_name[res.cell]
		if (pan) units.push({ id: e.id, grid: String(pan.id), level: e.level })
	}
	for (const e of east.delayed) {
		const pan = data.panel_cells_by_name[e.date]
		if (pan) units.push({ id: e.id, grid: String(pan.id), level: e.level })
	}
	return {
		seed: 1, log: [], undo: [], units,
		active: "Axis Powers", scenario: "东线（1942年6月）", turn: 1, sel: null,
	}
}

const AX = [ "1033", "0533", "0633", "0733", "0932" ]
const SU = [ "1034", "0434", "0534", "0634", "0734", "0833", "0834", "0933" ]

console.log("## 1 前线格与堆叠限制")
const v0 = rules.view(fresh_state(), "Axis Powers")
/* 前线格集合通过被排除的目标体现：任取一个普通 AX 单位（装甲师），其可移目标
 * 中原属 AX 陆地范围的前线格不应出现——直接靠数据层验证更稳：从 view 无法取到
 * AX_FRONTLINE，故此处核对 view 可观察量（单位/格）并单独 require 数据重算。 */
{
	const data = require("../data.js")
	const geo = data.geography.cells
	const isW = id => !geo[id] || !geo[id].terrain || !geo[id].terrain.length
	const AXS = new Set(data.geography.controlRanges["小剧本轴心控制范围"])
	const SUS = new Set(data.geography.controlRanges["小剧本苏联控制范围"])
	const RC = new Map()
	for (const id in data.cells) { const c = data.cells[id]; RC.set(c.row + ":" + c.col, id) }
	const nbs = id => { const c = data.cells[id]; if (!c) return []
		const odd = (c.row % 2) === 1
		const dirs = odd ? [[-1,1],[-1,0],[0,1],[0,-1],[1,1],[1,0]] : [[-1,0],[-1,-1],[0,1],[0,-1],[1,0],[1,-1]]
		const out = []
		for (const [dr,dc] of dirs) { const n = RC.get((c.row+dr)+":"+(c.col+dc)); if (n) out.push(n) }
		return out }
	const axf = [...AXS].filter(h => !isW(h) && nbs(h).some(n => SUS.has(n) && !isW(n)))
	const suf = [...SUS].filter(h => !isW(h) && nbs(h).some(n => AXS.has(n) && !isW(n)))
	check("AX_FRONTLINE 集合", axf.sort(), AX.slice().sort())
	check("SU_FRONTLINE 集合", suf.sort(), SU.slice().sort())
}

console.log("## 2 初始 AX 布局（未选中）")
const s0 = fresh_state()
{
	const v = rules.view(s0, "Axis Powers")
	check("prompt", v.prompt, "轴心国初设阶段(前线未填满单位)")
	check("end_setup 灰", v.actions.end_setup, false)
	check("overflow 超限格（仅轴心国侧）", (v.overflow || []).sort(), [ "0829", "1231", "1632" ].sort())
	check("select_unit 含全部 AX 地图单位", v.actions.select_unit.length, 58)
}

console.log("## 3 HQ/SHQ 禁上 AX 前线格")
const s1 = fresh_state()
{
	/* 选中 HQ 单位（id 28 北方集团军群）再尝试 move 到前线格 */
	const u = s1.units.find(x => x.id === "28")
	check("HQ 初始所在格", u.grid, "0731")
	rules.action(s1, "Axis Powers", "select_unit", "28")
	const v = rules.view(s1, "Axis Powers")
	check("HQ 可移目标不含前线格", v.actions.move.some(h => AX.includes(h)), false)
	check("HQ 可移目标数>0", (v.actions.move || []).length > 0, true)
}

console.log("## 4 move 校验：贪心规划出满足状态并逐步执行")
/* 从初始布局出发，用真实 select_unit/move 动作把盘面调整为满足状态：
 * 第一步补满全部 AX 前线格（→ 此时提示应转为②不满足），
 * 第二步把超限格疏散到计数最小的合法格（→ 符合初设限制）。 */
function setup_helpers() {
	const data = require("../data.js")
	const geo = data.geography.cells
	const AXS = new Set(data.geography.controlRanges["小剧本轴心控制范围"])
	const SUS = new Set(data.geography.controlRanges["小剧本苏联控制范围"])
	const AXF = [ "1033", "0533", "0633", "0733", "0932" ]
	const limit = id => { const t = (geo[id] && geo[id].terrain) || []; if (t.includes("山地")) return 2; if (t.includes("沼泽")) return 3; return 4 }
	return { AXS, SUS, AXF, limit }
}
function isAXUnit(u) { return (require("../data.js").nations_by_code[u.nation] || {}).side === "AX" }
function isHQ(u) { return u.type === "HQ" || u.type === "SHQ" }
function ax_unit(id) { return require("../data.js").units.find(x => x.id === String(id)) }

const s2 = fresh_state()
const H = setup_helpers()
const COUNT_AX = () => {
	const p = new Map()
	for (const us of s2.units)
		if (/^\d{4}$/.test(us.grid) && isAXUnit(ax_unit(us.id)))
			p.set(us.grid, (p.get(us.grid) || 0) + 1)
	return p
}
const per = COUNT_AX()
/* 每执行一步后重算 per（单位位置会变），move 用当前格子计数 */
function step(from, to) {
	const movers = s2.units.filter(us => {
		const u = ax_unit(us.id)
		return us.grid === from && isAXUnit(u) && !isHQ(u)
	})
	if (!movers.length) throw new Error("no AX non-HQ unit at " + from)
	const us = movers[0]
	rules.action(s2, "Axis Powers", "select_unit", us.id)
	rules.action(s2, "Axis Powers", "move", to)
}
function recount() {
	const p = COUNT_AX()
	for (const g of p.keys()) per.set(g, p.get(g))
	for (const g of per.keys()) if (!p.has(g)) per.delete(g)
}
/* ① 补满前线格（0533/0733 为沼泽限 3，各仅补 1；其余各 1 即可） */
for (const h of H.AXF) {
	while (!per.get(h)) {
		const src = [ ...per ].filter(([ g, n ]) => H.AXS.has(g) && !H.SUS.has(g) && n > 1)
			.sort((a, b) => b[1] - a[1])[0]
		if (!src) throw new Error("no donor for frontline " + h)
		step(src[0], h)
		recount()
	}
}
{
	const v = rules.view(s2, "Axis Powers")
	check("提示：前线格已填满但仍有超限", v.prompt, "轴心国初设阶段(有格子超出堆叠限制)")
	check("end_setup 仍灰", v.actions.end_setup, false)
}
/* ② 疏散超限格至计数最小的合法格（非前线优先无关紧要，容量充足） */
let guard = 0
for (;;) {
	recount()
	const over = [ ...per ].filter(([ g, n ]) => n > H.limit(g))
	if (!over.length) break
	if (++guard > 400) throw new Error("greedy stuck: " + JSON.stringify(over))
	const [ g ] = over[0]
	const recv = [ ...per.keys() ].filter(r => H.AXS.has(r) && !H.SUS.has(r) && (per.get(r) || 0) < H.limit(r))
		.sort((a, b) => (per.get(a) || 0) - (per.get(b) || 0))[0]
	if (!recv) throw new Error("no receiver for " + g)
	step(g, recv)
}
{
	const v = rules.view(s2, "Axis Powers")
	check("提示：符合初设限制", v.prompt, "轴心国初设阶段(符合初设限制)")
	check("overflow 清空", v.overflow || null, null)
	check("end_setup 可点", v.actions.end_setup, true)
}

console.log("## 5 end_setup：不符合时拒绝 / 符合时移交 SU")
{
	const s3 = fresh_state()
	let err = ""
	try { rules.action(s3, "Axis Powers", "end_setup") } catch (e) { err = e.message }
	check("未完成时 end_setup REJECT", err, "初设尚未完成：前线未填满单位")
}
{
	/* 在 s2 满足状态上点完成初设 */
	const s4 = JSON.parse(JSON.stringify(s2))
	rules.action(s4, "Axis Powers", "end_setup")
	check("完成初设后 active=SU", s4.active, "Soviet Union")
	check("sel 清空", s4.sel, null)
	check("回合仍为 1", s4.turn, 1)
	/* 轮到 SU：view 不再给 AX 提供 end_setup / overflow，换 SU 初设提示 */
	const v = rules.view(s4, "Soviet Union")
	check("SU 得到初设提示", v.prompt.includes("初设阶段"), true)
	check("SU view 无 end_setup", "end_setup" in v.actions, false)
	/* AX 玩家此刻是等待者 */
	check("AX 等待提示", rules.view(s4, "Axis Powers").prompt, "等待 Soviet Union 行动")
}

console.log("## 6 SU 侧对称（HQ 不上 SU 前线格）")
{
	const s5 = JSON.parse(JSON.stringify(s2))	// 复用 §4 已满足的 AX 布局
	rules.action(s5, "Axis Powers", "end_setup")
	const suHQ = s5.units.filter(x => {
		const d = ax_unit(x.id)
		return (d.type === "HQ" || d.type === "SHQ")
			&& (require("../data.js").nations_by_code[d.nation] || {}).side === "SU"
	})
	const v = rules.view(s5, "Soviet Union")
	check("SU HQ/SHQ 初始不在 SU 前线格", suHQ.every(x => !SU.includes(x.grid)), true)
	/* 选中 SU HQ 移到首个 SU 前线格应被拒 */
	const hq = suHQ[0]
	let err = ""
	try {
		rules.action(s5, "Soviet Union", "select_unit", hq.id)
		rules.action(s5, "Soviet Union", "move", SU[0])
	} catch (e) { err = e.message }
	check("SU HQ move 到 SU 前线格 REJECT", err, "Invalid action: 该单位不能放置到目标格")
}

console.log("\n== " + pass + " passed, " + fail + " failed ==")
process.exit(fail ? 1 : 0)