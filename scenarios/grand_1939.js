/* 1939–1945 全战役 — 剧本数据（第一阶段：控制权 + 起始兵力）
 *
 * 依据：EuroFront v1.17A 规则书 p68–70（1939: ASSAULT ON POLAND / HISTORICAL GAME）
 * 与 20.1–20.9、21.1。
 *
 * 重要：规则书的 1939 历史初设引用实体 OB 卡（Germany 1939-40 / Allies 1939-41 /
 * Soviets 1939），规则书本身不含逐单位卡表。本文件采用「约束性历史初设」：
 *   - 按 Starting Forces 表的同类型单位数 + 总 CV 选配；
 *   - 按 22.2 的 AGp / MD / 前线 / 大城市 / 马奇诺约束布置；
 *   - 逐项差异记录在 辅助文件/1939_setup_notes.md。
 */

"use strict"

const NAME = "1939–1945 全战役"

const ROLES = [ "Axis Powers", "Allied Powers", "Soviet Union" ]

const CONFIG = {
	startDate: { year: 1939, month: 9 },
	startIdx: 0,
	basePP: { AX: 37, AP: 24, SU: 55 },
	/* 1939 年 9 月开局跳过生产环节、各阵营都不产出 PP（用户 2026-11-11 裁定），
	 * 因此初始可用 PP 为 0；10 月生产阶段只计当月收入。 */
	initialPP: { AX: 0, AP: 0, SU: 0 },
	airPower: { AX: "TF", AP: "SF", SU: "SF" },
}

/* 1939 年 9 月 1 日的领土归属（按地图 nation 字段）。
 * 只列需要覆盖的；未列出的国家一律中立。 */
const NATION_OWNER = {
	AX: [ "德国", "捷克斯洛伐克" ],
	AP: [
		"英国", "法国北部", "法国南部", "科西嘉岛",
		"摩洛哥", "阿尔及利亚", "突尼斯",
		"波兰西部", "波兰东部",
		"埃及", "巴勒斯坦", "塞浦路斯", "马耳他", "直布罗陀",
		/* 2026-11-12 用户裁定：伊拉克、叙利亚、波斯**不由盟军控制**（保持中立）；
		 * 盟军仅按 20.921 享有基地驻留/通行权；伊拉克与波斯的产值割让给英国。 */
	],
	SU: [ "苏联" ],
}

/* 但泽（1124）为 1939 非军事化自由市：初设不得进入，控制权记中立。 */
const CONTROL_OVERRIDES = {
	"1124": "中立",
	/* 2026-11-15 用户裁定：中东三个基地格（哈巴尼亚/巴士拉/阿巴丹）
	 * 视为英国控制（伊拉克/波斯其余格仍中立）。 */
	"3441": "AP",
	"3744": "AP",
	"3645": "AP",
}

/* 起始兵力：单位数 / 总 CV（规则书 p68 表）。
 * hq 为指定 HQ id；其余按 type/count/cv 从该 nation 的算子池选配。 */
const FORCES = [
	{
		key: "AX-EF", side: "AX", nation: "GE", front: "东线",
		/* 1939-40 OB 卡：东普鲁士 / 波美拉尼亚 / 西里西亚 / 波希米亚 / 斯洛伐克 */
		groups: [
			{ area: "东普鲁士", center: "1027", radius: 3, units: [ "288", "289", "290" ] },
			{ area: "波美拉尼亚", center: "1123", radius: 3, units: [ "28", "291", "292", "293", "294" ] },
			{ area: "西里西亚", center: "1324", radius: 3, units: [ "26", "295", "296", "297" ] },
			{ area: "波希米亚", center: "1424", radius: 3, units: [ "30", "298", "299", "300", "301" ] },
			{ area: "斯洛伐克", center: "1628", radius: 3, units: [ "302", "303", "304", "305", "306" ] },
		],
	},
	{
		key: "AX-WF", side: "AX", nation: "GE", front: "西线",
		/* 1939-40 OB 卡：WEST 组 */
		groups: [
			{ area: "西线", center: "1218", radius: 4, units: [
				"25", "307", "308", "309", "310", "311", "312",
				"313", "314", "315", "316",
			] },
		],
	},
	{
		key: "SU-EF", side: "SU", nation: "SU", front: "东线",
		/* 1939 OB 卡：各军区（MD） */
		groups: [
			{ area: "列宁格勒军区", center: "0532", radius: 3, units: [ "407", "152", "153", "154" ] },
			{ area: "西部军区", center: "1231", radius: 3, units: [ "9", "155", "156", "157", "158", "159" ] },
			{ area: "乌克兰军区", center: "1632", radius: 3, units: [ "10", "160", "161", "162", "163", "164" ] },
			{ area: "南方军区", center: "2132", radius: 3, units: [ "11", "165", "166", "167" ] },
			{ area: "莫斯科军区", center: "1037", radius: 2, units: [ "8", "12", "168", "169", "170" ] },
			{ area: "北方军区", center: "0333", radius: 1, units: [ "13", "171", "172", "173" ] },
			{ area: "高加索军区", center: "2543", radius: 4, units: [ "175", "176", "177", "174" ] },
		],
	},
	{
		key: "FR-WF", side: "AP", nation: "FR", front: "西线",
		/* Allies 1939-41 OB 卡：FRANCE（GQG/1AG/2AG + 1A–10A + 山地/骑兵） */
		groups: [
			{ area: "法国本土", center: "1514", radius: 6, units: [
				"14", "15", "16",
				"222", "223", "224", "225", "226", "227", "228", "229",
				"230", "231", "232", "233", "234",
			] },
		],
	},
	{
		key: "FR-MF", side: "AP", nation: "FR", front: "地中海战线",
		/* FRENCH NORTH AFRICA：Afr / Mor / Oran / Alg / Tun */
		groups: [
			{ area: "摩洛哥", center: "3001", radius: 3, units: [ "236" ] },
			{ area: "奥兰", center: "3007", radius: 3, units: [ "239" ] },
			{ area: "阿尔及利亚", center: "3010", radius: 3, units: [ "237" ] },
			{ area: "突尼斯", center: "2916", radius: 3, units: [ "238" ] },
			{ area: "北非", center: "2916", radius: 4, units: [ "235" ] },
		],
	},
	{
		key: "BR-WF", side: "AP", nation: "BR", front: "西线",
		/* Allies 1939-41 OB 卡：BRITAIN / GIBRALTAR / MALTA */
		groups: [
			{ area: "不列颠", center: "1013", radius: 4, units: [
				"17", "19", "20", "242", "243", "244", "245", "246",
				"247", "248", "249", "250",
			] },
			{ area: "直布罗陀", center: "2804", radius: 1, units: [ "251" ] },
			{ area: "马耳他", center: "3119", radius: 1, units: [ "252" ] },
		],
	},
	{
		key: "BR-MF", side: "AP", nation: "BR", front: "地中海战线",
		/* EGYPT / HABBANIYA / JERUSALEM / KARACHI */
		groups: [
			{ area: "埃及", center: "3532", radius: 3, units: [ "18", "253" ] },
			{ area: "哈巴尼亚", center: "3441", radius: 1, units: [ "254" ] },
			{ area: "耶路撒冷", center: "3436", radius: 2, units: [ "255", "256" ] },
		],
	},
	{
		key: "PO", side: "AP", nation: "PO", front: "东线",
		hq: [ "7" ],
		entries: [
			{ type: "步兵", count: 11, cv: 27 },
			{ type: "骑兵", count: 1, cv: 2 },
		],
	},
]

/* 1939 增援（p68）。id 为 units.js 中的算子 id；缺失时由 build 时按同类型
 * 同 CV 替补，并在 notes 中记录。 */
const REINFORCEMENTS = [
	{ date: "1939年10月", side: "AX", entries: [ { id: "317", level: 1 }, { id: "318", level: 0 } ] },
	{ date: "1939年11月", side: "AX", entries: [ { id: "27", level: 3 }, { id: "319", level: 1 } ] },
	{ date: "1939年12月", side: "AX", entries: [ { id: "320", level: 1 }, { id: "321", level: 1 }, { id: "322", level: 1 }, { id: "323", level: 1 } ] },
	{ date: "1940年1月", side: "AX", entries: [ { id: "29", level: 0 }, { id: "324", level: 3 } ] },
	{ date: "1940年2月", side: "AX", entries: [ { id: "327", level: 1 }, { id: "325", level: 1 }, { id: "326", level: 1 } ] },
	{ date: "1940年3月", side: "AX", entries: [ { id: "329", level: 1 }, { id: "330", level: 1 } ] },
	{ date: "1940年4月", side: "AX", entries: [ { id: "331", level: 1 }, { id: "333", level: 1 }, { id: "334", level: 1 }, { id: "332", level: 1 } ] },
	{ date: "1939年10月", side: "AP", entries: [ { id: "257", level: 0 } ] },
	{ date: "1939年11月", side: "AP", entries: [ { id: "263", level: 1 } ] },
	{ date: "1940年1月", side: "AP", entries: [ { id: "258", level: 1 }, { id: "240", level: 1 } ] },
	{ date: "1940年3月", side: "AP", entries: [ { id: "241", level: 1 } ] },
	/* 规则书为 1/2/4 Gds Mech；现有 OOB 无近卫机步，暂以第1/2/4机械化军替代 */
	{ date: "1939年10月", side: "SU", entries: [ { id: "178", level: 1 } ] },
	{ date: "1939年12月", side: "SU", entries: [ { id: "179", level: 1 } ] },
	{ date: "1940年4月", side: "SU", entries: [ { id: "180", level: 1 } ] },
]

/* 1939–1941 历史日程（规则书 p70 与 22.x）。小国不得定时参战：
 * 只能经外交事件（DE）、被宣战或联盟反应加入。意大利/苏联同样没有
 * 定时参战（意大利走 DE IX 或宣战/联盟反应；苏联走轴心宣战或 DE SM）。
 * 定时参战只保留 20.32：美国 1941-12 参战。 */
const EVENTS = [
	/* 2026-11-11：DE PP（苏联兼并东波兰与波罗的海）不再做成定时自动事件——
	 * 它是 16.6 的盟军外交事件，必须由盟军提议、苏联确认（de_pending）后生效。 */
	{ id: "phony_war_1939_11", date: "1939年11月", type: "flag", flag: "phony_war",
		log: "假战（DE PW）生效" },
	{ id: "winter_war_1939_12", date: "1939年12月", type: "flag", flag: "winter_war",
		log: "冬季战争爆发（苏联 vs 芬兰，双方仍中立）" },
	{ id: "red_army_s1_1940_03", date: "1940年3月", type: "flag",
		flag: "red_army_reforms", value: 1,
		log: "红军改革 S1：HQ 成本 20→15 PP/step" },
	{ id: "red_army_s2_1941_01", date: "1941年1月", type: "flag",
		flag: "red_army_reforms", value: 2,
		log: "红军改革 S2：HQ 成本 15→10 PP/step" },
	{ id: "rb_1940_06", date: "1940年6月", type: "flag", flag: "rumania_ceded",
		log: "DE RB：罗马尼亚割让比萨拉比亚" },
	{ id: "rg_1940_08", date: "1940年8月", type: "flag", flag: "vienna_award",
		log: "DE RG：维也纳裁决，匈牙利获得北特兰西瓦尼亚" },
	{ id: "us_entry_1941_12", date: "1941年12月", type: "join_war",
		nation: "美国", side: "AP", regions: [], deploy: "US",
		deploy_regions: [ "英国" ], log: "美国参战，美军在英國部署" },
]

exports.events = EVENTS

/* ---- 控制权 ---- */
function buildControl(data) {
	const owner = {}
	for (const side of [ "AX", "AP", "SU" ])
		for (const n of NATION_OWNER[side])
			owner[n] = side
	const control = {}
	const playable = []
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (!c.nation)
			continue
		playable.push(h)
		control[h] = CONTROL_OVERRIDES[h] || owner[c.nation] || "中立"
	}
	return { control, playable }
}

/* ---- 起始兵力 ---- */
function eligible(pool, type, used) {
	return pool.filter(u => u.type === type && !used.has(u.id) &&
		!/SS|近卫/.test(u.name || ""))
}

function assign_levels(units, cv_total) {
	for (const u of units)
		u.level = u.level_min || 0
	let left = cv_total - units.reduce((s, u) => s + u.level, 0)
	while (left > 0) {
		let moved = false
		for (const u of units) {
			if (left <= 0)
				break
			if (u.level < u.level_max) {
				u.level++
				left--
				moved = true
			}
		}
		if (!moved)
			break
	}
}

function hq_levels(hqs, total) {
	const out = hqs.map(u => Object.assign({}, u, { level: u.level_min || 0 }))
	let left = total - out.reduce((s, u) => s + u.level, 0)
	while (left > 0) {
		let moved = false
		for (const u of out) {
			if (left <= 0)
				break
			if (u.level < u.level_max) {
				u.level++
				left--
				moved = true
			}
		}
		if (!moved)
			break
	}
	return out
}

function buildForces(data, control) {
	const byId = {}
	for (const u of data.units)
		byId[u.id] = u
	const byRC = new Map()
	for (const h in data.cells)
		byRC.set(data.cells[h].row + ":" + data.cells[h].col, h)
	const geo = data.geography.cells
	/* 用闭包注入，避免把 data 挂到 control 上污染状态 */
	const neigh = (h) => {
		const c = data.cells[h]
		const odd = (c.row % 2) === 1
		const dirs = odd
			? [ [ -1, 1 ], [ -1, 0 ], [ 0, 1 ], [ 0, -1 ], [ 1, 1 ], [ 1, 0 ] ]
			: [ [ -1, 0 ], [ -1, -1 ], [ 0, 1 ], [ 0, -1 ], [ 1, 0 ], [ 1, -1 ] ]
		return dirs.map(([ dr, dc ]) => byRC.get((c.row + dr) + ":" + (c.col + dc))).filter(Boolean)
	}
	const score = (h, side) => {
		let n = 0
		for (const x of neigh(h)) {
			const c = control[x]
			if (c && c !== side && c !== "中立")
				n += 1
			else if (c === "中立")
				n += 0.25
		}
		return n
	}

	const used = new Set()
	const units = []
	const chosenByKey = {}

	for (const f of FORCES) {
		const picked = []
		const pool = data.units.filter(u => u.nation === f.nation)

		/* OB 卡分组：显式单位 id + 卡面 CV（units.js 的 level 即 1939 卡面值） */
		if (f.groups) {
			for (const g of f.groups) {
				for (const id of g.units) {
					const u = byId[id]
					if (!u || used.has(id))
						continue
					picked.push({ id: u.id, level: u.level, type: u.type, area: g.area })
					used.add(id)
				}
			}
			chosenByKey[f.key] = picked
			units.push(...picked.map(u => Object.assign({}, u, { side: f.side, front: f.front, key: f.key })))
			continue
		}

		/* HQ：显式 id + 总 CV 分配 */
		const hqs = (f.hq || []).map(id => byId[id]).filter(Boolean)
		for (const u of hq_levels(hqs, f.hq_cv || hqs.reduce((s, x) => s + (x.level || 0), 0))) {
			picked.push({ id: u.id, level: u.level, type: u.type })
			used.add(u.id)
		}

		for (const e of f.entries) {
			const cands = eligible(pool, e.type, used).slice(0, e.count)
			if (cands.length < e.count)
				throw new Error(f.key + " 缺少 " + e.type + "：" + cands.length + "/" + e.count)
			const us = cands.map(u => ({ id: u.id, type: u.type, level_min: u.level_min, level_max: u.level_max }))
			assign_levels(us, e.cv)
			for (const u of us) {
				picked.push(u)
				used.add(u.id)
			}
		}
		chosenByKey[f.key] = picked
		units.push(...picked.map(u => Object.assign({}, u, { side: f.side, front: f.front, key: f.key })))
	}

	/* ---- 部署：每个 force 在所属战线、所属国家控制的格内，按边境分排序，
	 * 优先铺开（每格最多 3 个）。要塞优先放到马奇诺/Maginot 指定城。 ---- */
	const FORT_HEX = {
		"1516": true, "1617": true, "1716": true, // 梅斯/斯特拉斯堡/米卢斯
	}
	const placed = new Map()
	const out = []
	/* OB 分组地域：以卡面中心格为圆心、radius 步内的己方控制格 */
	const groupMeta = {}
	for (const f of FORCES)
		for (const g of f.groups || [])
			groupMeta[g.area] = { center: g.center, radius: g.radius, side: f.side }
	const zoneNear = (center, radius) => {
		const seen = new Set([ center ])
		let frontier = [ center ]
		for (let d = 0; d < radius; d++) {
			const next = []
			for (const h of frontier)
				for (const n of neigh(h)) {
					if (seen.has(n))
						continue
					seen.add(n)
					next.push(n)
				}
			frontier = next
		}
		return [ ...seen ].filter(h => control[h] && control[h] !== "中立")
	}
	const near_city = h => {
		const c = geo[h]
		if (c.city && c.city.length)
			return true
		return neigh(h).some(n => (geo[n].city || []).length)
	}
	for (const f of FORCES) {
		const zone = []
		for (const h of Object.keys(geo)) {
			const c = geo[h]
			if (!c.nation || c.front !== f.front)
				continue
			if (control[h] !== f.side)
				continue
			if (is_pure_sea(c))
				continue
			if (f.nation === "PO" && c.nation !== "波兰西部" && c.nation !== "波兰东部")
				continue
			if (f.nation === "FR" && f.front === "西线" && !/^法国/.test(c.nation) && c.nation !== "科西嘉岛")
				continue
			if (f.nation === "BR" && f.front === "西线" && c.nation !== "英国" && c.nation !== "直布罗陀" && c.nation !== "马耳他" && c.nation !== "塞浦路斯")
				continue
			if (f.nation === "FR" && f.front === "地中海战线" && ![ "摩洛哥", "阿尔及利亚", "突尼斯" ].includes(c.nation))
				continue
			if (f.nation === "BR" && f.front === "地中海战线" && ![ "埃及", "巴勒斯坦" ].includes(c.nation))
				continue
			if (f.nation === "GE" && f.front === "东线" && c.nation !== "德国")
				continue
			if (f.nation === "GE" && f.front === "西线" && c.nation !== "德国")
				continue
			/* 地中海战线的殖民地部队靠近城市/港口部署，避免落入无补给的
			 * 内陆深处（后续按 21.3 的到达地点规则细化）。 */
			if (f.front === "地中海战线" && !near_city(h))
				continue
			zone.push(h)
		}
		zone.sort((a, b) => score(b, f.side) - score(a, f.side))
		const list = chosenByKey[f.key]
		/* 要塞先放指定格 */
		for (const u of list.filter(x => x.type === "要塞")) {
			const h = zone.find(h => FORT_HEX[h] && (placed.get(h) || 0) < 3)
			if (h) {
				out.push({ id: u.id, grid: h, level: u.level, front: f.front, key: f.key })
				placed.set(h, (placed.get(h) || 0) + 1)
				u.__done = true
			}
		}
		for (const u of list) {
			if (u.__done)
				continue
			let h = null
			if (u.area && groupMeta[u.area]) {
				const m = groupMeta[u.area]
				const gz = zoneNear(m.center, m.radius)
					.filter(x => control[x] === f.side && (placed.get(x) || 0) < 3)
					.sort((a, b) => (placed.get(a) || 0) - (placed.get(b) || 0))
				h = gz[0] || null
			}
			if (!h) {
				zone.sort((a, b) => ((placed.get(a) || 0) - (placed.get(b) || 0)) ||
					(score(b, f.side) - score(a, f.side)))
				h = zone.find(x => (placed.get(x) || 0) < 3)
			}
			if (!h)
				h = zone[zone.length - 1]
			out.push({ id: u.id, grid: h, level: u.level, front: f.front, key: f.key, area: u.area })
			placed.set(h, (placed.get(h) || 0) + 1)
		}
	}
	return out
}

function is_pure_sea(c) {
	return (c.terrain || []).includes("纯海洋格")
}

exports.name = NAME
exports.roles = ROLES
exports.config = CONFIG
exports.forces = FORCES
exports.reinforcements = REINFORCEMENTS
exports.controlOverrides = CONTROL_OVERRIDES
exports.buildControl = buildControl
exports.buildForces = buildForces
/* 1939 波兰 OB 固定兵力（用户核对）：2×4/4、3×3/4、2×2/4、4×1/3、1×2/3 骑兵、HQ 2/2 */
exports.fixedLevels = {
	"140": 4, "141": 4,
	"142": 3, "143": 3, "144": 3,
	"145": 2, "146": 2,
	"148": 1, "149": 1, "150": 1, "151": 1,
	"147": 2,
	"7": 2,
}
