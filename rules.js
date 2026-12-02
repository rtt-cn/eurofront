"use strict"

const data = require("./data.js")
const east = require("./Scenary(east).js")
const barbarossa = require("./Scenary(Barbarossa).js")
const grand1939 = require("./scenarios/grand_1939.js")
const stats = require("./unit_stats.js")

const ROLES = data.roles
const UNITS_BY_ID = Object.fromEntries(data.units.map(u => [u.id, u]))

/* 15.1/15.2：每个海区的海军基地（控制港）与拦截值，由
 * `辅助文件/sea_bases.json` 提供（源自规则书 15.1 抽取，2026-10-31）。
 * 控制该港的阵营控制整个海区；缺项时退回「港口多数」近似。 */
const SEA_BASES = (() => {
	try {
		return require("./辅助文件/sea_bases.json")
	} catch (e) {
		return {}
	}
})()

/* 17.7 西班牙志愿军：红色（共和派）城市 —— 用户 2026-11-01 提供。
 * 大城市可建 2 个共和卫戍，小城市 1 个；其余西班牙城市为黑色（国民派）。 */
const SPANISH_RED_MAJOR = new Set([ "2306", "2411" ])         /* 马德里 / 巴塞罗那 */
const SPANISH_RED_CITIES = new Set([ ...SPANISH_RED_MAJOR,
	"2008", "2503", "2608", "2609", "2704", "2807" ])
const SPANISH_REP_IDS = new Set([ "410", "411", "412", "413", "414", "415" ])
/* 17.7 反向：黑色（国民派）小城市（用户 2026-11-01 提供；没有黑色大城市）。
 * 2026-11-03：国民卫戍改用 OB 卡的 4 个算子 81-84（原 420-427 已删除）。 */
const SPANISH_BLACK_CITIES = new Set([ "2703", "2705", "2604", "2605",
	"2404", "2205", "2308", "2106" ])
const SPANISH_NAT_IDS = new Set([ "81", "82", "83", "84" ])

/* 17.7：西班牙当前所属阵营（优先看单位侧映射，其次 nation_status） */
function spain_side(state) {
	const ns = state && state.nation_side && state.nation_side.SP
	if (ns)
		return ns
	return nation_side(state, "西班牙")
}

/* 15.12 / 1.371：海峡节点。控制任一相邻陆格的阵营「command」该海峡，
 * 敌方海军行动（海运/补给/登陆）不能通过；中立控制的海峡可通行。 */
const STRAITS = (() => {
	try {
		return require("./辅助文件/straits.json")
	} catch (e) {
		return []
	}
})()
const STRAIT_BY_PAIR = (() => {
	const m = new Map()
	for (const s of STRAITS)
		for (const [ a, b ] of [ [ s.seas[0], s.seas[1] ], [ s.seas[1], s.seas[0] ] ])
			m.set(a + "|" + b, s)
	return m
})()
/* 15.511（用户 2026-11-02 裁定）：海峡按「格对」判定——straits.json 的
 * hexes 即海峡两侧的陆格，两格之间的步进视为过海峡。 */
const STRAIT_BY_HEXPAIR = (() => {
	const m = new Map()
	for (const s of STRAITS) {
		const hs = s.hexes || []
		for (let i = 0; i < hs.length; i++)
			for (let j = i + 1; j < hs.length; j++) {
				m.set(hs[i] + "|" + hs[j], s)
				m.set(hs[j] + "|" + hs[i], s)
			}
	}
	return m
})()

/* 15.511（用户 2026-11-02 补充数据）：这些多海区格两侧海区并不连通，
 * 不能用作「换乘点」（直接步进仍按共享海区判定）。 */
const NO_TRANSFER_HEXES = new Set([
	"0819", "0918", "0511", "2335", "2235", "2134",
	"2926", "3027", "2822", "2623", "1110", "2703",
])

/* 15.511：全陆格边——即使两格共享海区也不能通过。 */
const ALL_LAND_EDGES = (() => {
	const s = new Set()
	for (const p of [ "0424-0523", "0528-0629", "0629-0529", "0910-0811",
		"0910-1011", "0807-0907", "0807-0906", "1116-1216", "1115-1116" ]) {
		const [ a, b ] = p.split("-")
		s.add(a + "|" + b)
		s.add(b + "|" + a)
	}
	return s
})()

/* 1939 全战役专用规则开关：东线/巴巴罗萨等旧剧本没有 engine 字段。 */
function is_grand(state) {
	return !!(state && state.engine === "grand")
}

/* 1939 全战役的三种「模式」：标准三人局、双人局（盟军玩家兼管苏联）、
 * 单人 SOLO（一人控制三个阵营）。三种模式共用同一套初设/规则数据，
 * 只是玩家席位（scenario_roles）不同；引擎内部的 state.active 始终是
 * 三个「行动席位」之一，由下面的映射把玩家角色转换成当前行动席位。 */
const GRAND_3P_SCENARIO = grand1939.name
const GRAND_2P_SCENARIO = grand1939.name + "（双人）"
const GRAND_SOLO_SCENARIO = grand1939.name + "（单人SOLO）"
const GRAND_SCENARIO_SET = new Set([
	GRAND_3P_SCENARIO,
	GRAND_2P_SCENARIO,
	GRAND_SOLO_SCENARIO,
])
const GRAND_SEATS = [ "Axis Powers", "Allied Powers", "Soviet Union" ]
const GRAND_SOLO_ROLE = "Solo"

function is_grand_scenario(scenario) {
	return GRAND_SCENARIO_SET.has(scenario)
}

function grand_mode(scenario) {
	if (scenario === GRAND_2P_SCENARIO)
		return "2p"
	if (scenario === GRAND_SOLO_SCENARIO)
		return "solo"
	if (scenario === GRAND_3P_SCENARIO)
		return "3p"
	return null
}

/* 某个行动席位由哪个玩家角色控制。 */
function grand_controller_of_seat(scenario, seat) {
	const mode = grand_mode(scenario)
	if (!mode)
		return seat
	if (mode === "solo")
		return GRAND_SOLO_ROLE
	if (mode === "2p" && seat === "Soviet Union")
		return "Allied Powers"
	return seat
}

/* 当前行动席位。state.active 在三种 1939 模式里都保存行动席位。 */
function grand_current_seat(state, current) {
	if (!is_grand_scenario(state.scenario))
		return current
	if (current === grand_controller_of_seat(state.scenario, state.active))
		return state.active
	return current
}

/* 当前玩家角色能够看到的阵营。双人模式中盟军玩家需要同时看到盟军与
 * 苏联单位；SOLO 模式一人控制三方。 */
function grand_controlled_sides(scenario, role) {
	const mode = grand_mode(scenario)
	if (mode === "solo")
		return [ "AX", "AP", "SU" ]
	if (mode === "2p" && role === "Allied Powers")
		return [ "AP", "SU" ]
	const side = SIDE_OF_ROLE[role]
	return side ? [ side ] : []
}

/* 用于回合顺序/生产/收入结算的「行动席位」列表。东线两席剧本沿用
 * 自己的两个角色；1939 三种模式固定为三个行动席位。 */
function scenario_seats(scenario) {
	if (is_grand_scenario(scenario))
		return GRAND_SEATS
	return scenario_roles(scenario)
}

/* ---- 海区模型（2026-10-21 第十一轮）----
 * 从 hex.js 的 seas 字段派生：每个海区包含哪些格、哪些港口、与哪些海区相通。
 * 海区相通 = 同一格同时标注两个海区（海峡/交汇），或相邻格分别标注。 */
const SEA_AREAS = (() => {
	const m = {}
	const byRC = new Map()
	for (const h in data.cells)
		byRC.set(data.cells[h].row + ":" + data.cells[h].col, h)
	const nbrs = h => {
		const c = data.cells[h]
		if (!c)
			return []
		const odd = (c.row % 2) === 1
		const dirs = odd
			? [ [ -1, 1 ], [ -1, 0 ], [ 0, 1 ], [ 0, -1 ], [ 1, 1 ], [ 1, 0 ] ]
			: [ [ -1, 0 ], [ -1, -1 ], [ 0, 1 ], [ 0, -1 ], [ 1, 0 ], [ 1, -1 ] ]
		return dirs.map(([ dr, dc ]) => byRC.get((c.row + dr) + ":" + (c.col + dc))).filter(Boolean)
	}
	const add = (name, h) => {
		if (!m[name])
			m[name] = { name, hexes: new Set(), ports: new Set(), next: new Set() }
		m[name].hexes.add(h)
	}
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		for (const s of c.seas || [])
			add(s, h)
	}
	for (const h in data.geography.cells) {
		if (!is_port_hex(h))
			continue
		const c = data.geography.cells[h]
		for (const s of c.seas || [])
			if (m[s])
				m[s].ports.add(h)
	}
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (!c.seas || c.seas.length < 2)
			continue
		for (const a of c.seas)
			for (const b of c.seas)
				if (a !== b)
					m[a] && m[a].next.add(b)
	}
	/* 相邻格的所属海区也视为相通（覆盖海峡/沿岸水域） */
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (!c.seas || !c.seas.length)
			continue
		for (const n of nbrs(h)) {
			const d = data.geography.cells[n]
			if (!d || !d.seas || !d.seas.length)
				continue
			for (const a of c.seas)
				for (const b of d.seas)
					if (a !== b && m[a] && m[b])
						m[a].next.add(b)
		}
	}
	return m
})()

/* 15.1 地图外海区（2026-10-31 用户定义）：地图上没有格，但规则层必须可用。
 * 各海区的海军基地是地图外 Area（`sea_bases.json` 的 area 字段）。
 * 相邻关系按用户给的规则书清单；双向建立。 */
const OFF_MAP_SEAS = {
	"挪威海": [ "北大西洋", "北海", "北冰洋", "挪威沿岸", "北角海" ],
	"北角海": [ "挪威海", "北冰洋", "巴伦支海" ],
	"巴伦支海": [ "北冰洋", "白海", "北角海" ],
	"白海": [ "巴伦支海" ],
	"北冰洋": [ "挪威海", "北大西洋", "北角海", "巴伦支海" ],
	"印度洋": [ "红海", "大西洋", "波斯湾" ],
}
for (const name in OFF_MAP_SEAS) {
	if (!SEA_AREAS[name])
		SEA_AREAS[name] = {
			name, hexes: new Set(), ports: new Set(), next: new Set(), offMap: true,
		}
	for (const n of OFF_MAP_SEAS[name]) {
		if (!SEA_AREAS[n])
			SEA_AREAS[n] = { name: n, hexes: new Set(), ports: new Set(), next: new Set() }
		SEA_AREAS[name].next.add(n)
		SEA_AREAS[n].next.add(name)
	}
}

function is_port_hex(h) {
	const c = (data.geography.cells || {})[h]
	if (!c)
		return false
	const t = c.terrain || []
	if (t.indexOf("大港口") !== -1 || t.indexOf("小港口") !== -1)
		return true
	return (c.city || []).some(x => x.port)
}

/* 15.32 港口容量：大港 2，小港 1（每玩家回合） */
function port_capacity(h) {
	const key = String(h)
	if (key.startsWith("AREA:")) {
		const a = OFF_MAP_AREAS[key.slice(5)]
		if (!a || !a.port)
			return 0
		return a.majorPort ? 2 : 1
	}
	const c = (data.geography.cells || {})[h]
	if (!c)
		return 0
	return (c.terrain || []).indexOf("大港口") !== -1 ? 2 : 1
}

/* 15.65：Unengaged BH 作为临时小港（capacity 1） */
function bh_at(state, h, side) {
	return (state.beachheads || []).find(b => b.hex === h && b.side === side)
}

/* 15.64：风暴海盆中的 BH 失效（无港口/补给/岸轰能力） */
function bh_disrupted(state, b) {
	if (!b)
		return true
	const seas = ((data.geography.cells || {})[b.hex] || {}).seas || []
	return seas.some(s => sea_in_storm(state, s))
}

function port_capacity_left(state, h, side) {
	let cap = 0
	if (String(h).startsWith("AREA:"))
		cap = port_capacity(h)
	else if (is_port_hex(h))
		cap = port_capacity(h)
	else if (side) {
		const b = bh_at(state, h, side)
		if (b && !is_engagement_hex(state, h) && !bh_disrupted(state, b))
			cap = 1
	}
	return cap - ((state.port_used && state.port_used[h]) || 0)
}

function use_port(state, h, n) {
	state.port_used = state.port_used || {}
	state.port_used[h] = (state.port_used[h] || 0) + n
}

function port_seas(h) {
	const c = (data.geography.cells || {})[h]
	if (!c || !is_port_hex(h))
		return []
	return (c.seas || []).filter(s => SEA_AREAS[s])
}

/* 12.5 风暴海盆：把海区名归入六大海盆 */
function sea_basin(name) {
	if (!name)
		return null
	if (/里海/.test(name))
		return "里海海盆"
	if (/黑海|亚速|马尔马拉/.test(name))
		return "黑海海盆"
	if (/东波罗的海|里加湾|芬兰湾|波的尼亚/.test(name))
		return "东波罗的海海盆"
	if (/西波罗的海|斯卡格拉克|卡特加特/.test(name))
		return "西波罗的海海盆"
	if (/地中海|第勒尼安|亚得里亚|爱奥尼亚|爱琴|利古里亚|里昂湾|阿尔沃兰/.test(name))
		return "地中海海盆"
	if (/北极|巴伦支|白海|挪威海/.test(name))
		return "北极海盆"
	return "大西洋海盆"
}

function sea_in_storm(state, sea) {
	return !!state.storm_basin && sea_basin(sea) === state.storm_basin
}

/* 15.1/15.2：海军基地格所在「地区」→ 政治国家，用于判断基地是否属中立国。 */
const BASE_OWNER_REGION = {
	"利比亚": "意大利", "意大利": "意大利",
	"希腊": "希腊", "土耳其": "土耳其", "丹麦": "丹麦", "挪威": "挪威",
	"英国": "英国", "直布罗陀": "英国", "埃及": "英国", "巴勒斯坦": "英国",
	"伊拉克": "英国", "马耳他": "英国", "塞浦路斯": "英国",
	"法国北部": "法国", "法国南部": "维希", "科西嘉岛": "维希",
	"摩洛哥": "维希", "阿尔及利亚": "维希", "突尼斯": "维希",
	"德国": "德国", "但泽": "德国", "苏联": "苏联", "瑞典": "瑞典",
	"波罗的海国家": "苏联",
}
function base_owner_nation(region) {
	if (!region)
		return null
	if (BASE_OWNER_REGION[region])
		return BASE_OWNER_REGION[region]
	return CODE_BY_NATION[region] ? region : null
}

function sea_control_now(state, sea, ignoreAir) {
	/* 20.2：意大利参战后 Ionian / Central Med 归轴心 */
	if (state.engine === "grand" && nation_side(state, "意大利") === "AX" &&
		[ "爱奥尼亚海", "中地中海" ].indexOf(sea) !== -1)
		return "AX"
	/* 13.32：Allied Air Supremacy + Naval Supremacy → 大西洋海盆全部归盟军 */
	if (!ignoreAir && state.engine === "grand" && allied_air_supremacy(state) &&
		naval_supremacy(state, true) === "AP" && sea_basin(sea) === "大西洋海盆")
		return "AP"
	/* 20.26：意大利战败后，地中海本部海域归盟军 */
	if (state.engine === "grand" && state.flags && state.flags.italy_defeated &&
		sea_basin(sea) === "地中海海盆" &&
		[ "红海", "波斯湾", "印度洋" ].indexOf(sea) === -1)
		return "AP"
	const area = SEA_AREAS[sea]
	if (!area)
		return "中立"
	/* 15.1/15.2：海军基地（控制港）归属决定海区控制；无基地数据时退回多数近似。
	 * 中立国的基地不控制海区（1939 的意大利/希腊/土耳其/丹麦/挪威等）。 */
	const nb = SEA_BASES[sea]
	if (nb) {
		if (nb.side)
			return nb.side
		if (nb.base) {
			const cell = (data.geography.cells || {})[nb.base]
			const owner = base_owner_nation(cell && cell.nation)
			if (owner && is_neutral_nation(state, owner))
				return "中立"
			const bs = (state.control || {})[nb.base]
			if (bs === "AX" || bs === "AP" || bs === "SU")
				return bs
		}
		/* 15.1 注：部分海区的海军基地在地图外 Area（用关键港口定义）。 */
		if (nb.area) {
			const d = OFF_MAP_AREAS[nb.area]
			const nname = d && (data.nations_by_code[d.nation] || {}).name
			if (!(nname && is_neutral_nation(state, nname))) {
				const as = (state.areas || {})[nb.area]
				if (as === "AX" || as === "AP" || as === "SU")
					return as
			}
		}
	}
	let ax = 0, ap = 0
	for (const h of area.ports) {
		const st = (state.control || {})[h]
		if (st === "AX")
			ax++
		else if (st === "AP")
			ap++
	}
	if (ax && !ap)
		return "AX"
	if (ap && !ax)
		return "AP"
	if (ax && ap)
		return "争议"
	return "中立"
}

function sea_reachable(state, from, to, side) {
	return !!sea_path_raw(state, from, to, side,
		naval_supremacy(state) === side)
}

/* 15.55：可作为撤离主体的单位（海岸格、未移动、可登陆兵种） */
function can_sea_evacuate(state, us, side) {
	const u = us && UNITS_BY_ID[us.id]
	const c = us && (data.geography.cells || {})[us.grid]
	return !!u && on_map(us.grid) && c && c.seas && c.seas.length &&
		side_of_unit(u) === side && !us.moved && (us.moves_left || 0) > 0 &&
		!is_engagement_hex(state, us.grid) &&
		[ "步兵", "机步", "装甲", "山地步兵", "两栖步兵", "伞兵" ].includes(u.type)
}

/* 15.55：海上撤离必须有可到达的友方港口，且目标港口有已激活 HQ。
 * 只用于按钮/动作合法性判断，避免在没有任何撤离目标时显示按钮并卡在
 * 「请选择友方港口」状态。 */
/* 15.55：撤离时的追击火力。速度按 1（两栖步兵 2）计算，
 * 追击方火力 = 移动力对比（DF > SF > 无），逐 cv 掷骰。 */
function sea_evac_pursuit(state, us) {
	const from = us.grid
	const side = side_of_unit(UNITS_BY_ID[us.id])
	const speed = UNITS_BY_ID[us.id].type === "两栖步兵" ? 2 : 1
	const ret_mp = weather_mp(state, us, speed)
	let total = 0
	for (const p of state.units) {
		if (p.grid !== from || p.id === us.id)
			continue
		const pu = UNITS_BY_ID[p.id]
		if (!pu || side_of_unit(pu) === side)
			continue
		if (!p.level || fire_power_for(pu, true) === "无")
			continue
		const p_mp = weather_mp(state, p, move_points_for(pu))
		const fp = p_mp > ret_mp ? "DF" : (p_mp === ret_mp ? "SF" : "无")
		if (fp === "无")
			continue
		const rolls = []
		for (let i = 0; i < p.level; i++)
			rolls.push(rng_d6(state))
		rolls.sort((a, b) => b - a)
		const hits = fire_hits(fp, rolls)
		total += hits
		state.log.push(">追击 " + pu.name + "(" + fp + ")：" + rolls.join("/"))
	}
	for (let i = 0; i < total && on_map(us.grid); i++)
		reduce_unit_level(state, us)
	state.log.push(">追击共造成 " + total + " 点伤害")
	return total
}

/* 15.55：Sea Evacuation = 反向登陆，目标港口必须有「Invasion HQ」
 *（invasion_hq / invasion_hq_blitz），由它指挥撤离；每 HQ 1 次（闪击 2 次）。
 * 2026-11-13：改为按规则用 Invasion HQ 判定（原先只要求「已激活 HQ」，
 * 导致只有伦敦一个目标港；且不应消耗 Supreme Move）。 */
function invasion_hq_at(state, h, side) {
	return state.units.find(x => x.grid === h &&
		state.hq_orders && is_invasion_order(state.hq_orders[x.id]) &&
		side_of_unit(UNITS_BY_ID[x.id]) === side)
}

function invasion_wave_left(state, hq) {
	const ord = state.hq_orders[hq.id]
	if (!ord)
		return false
	const max = ord.kind === "invasion_blitz" ? 2 : 1
	return (((state.invasion_waves || {})[hq.id]) || 0) < max
}

function sea_evac_targets(state, us) {
	if (!us || !on_map(us.grid))
		return []
	const side = side_of_unit(UNITS_BY_ID[us.id])
	const out = []
	for (const h of (state.playable || [])) {
		if (h === us.grid || !is_port_hex(h))
			continue
		if ((state.control || {})[h] !== side)
			continue
		if (state.units.some(x => x.grid === h &&
			side_of_unit(UNITS_BY_ID[x.id]) !== side))
			continue
		const hq = invasion_hq_at(state, h, side)
		if (!hq || !invasion_wave_left(state, hq))
			continue
		/* 5.72：盟军 HQ 只能指挥同国籍/英美/小国部队（法国等大国单位除外） */
		if (!allied_shq_can_command_unit(state, hq, us))
			continue
		if (!sea_reachable(state, us.grid, h, side))
			continue
		out.push(h)
	}
	return out
}

/* 原始海路 BFS：allowEnemy=true 时允许穿越敌方控制海区（之后由拦截判定）。 */
/* 15.12：敌控海峡阻断。控制任一相邻陆格即为 command；中立海峡可通行。 */
function strait_blocked(state, a, b, side) {
	const s = STRAIT_BY_PAIR.get(a + "|" + b)
	if (!s)
		return false
	const enemies = enemies_of(side)
	return s.hexes.some(h => enemies.indexOf((state.control || {})[h]) !== -1)
}

/* 15.11 Seapower Restrictions（2026-10-31）：
 * - 里海：只有苏联可使用任何形式的海权；
 * - 黑海：盟军不得使用（苏联可以）；
 * - 地中海：苏联不得使用，除非土耳其属于盟军。 */
function turkey_allied(state) {
	return nation_side(state, "土耳其") === "AP"
}

function sea_side_allowed(state, side, sea) {
	if (/里海/.test(sea))
		return side === "SU"
	const basin = sea_basin(sea)
	if (basin === "黑海海盆")
		return side !== "AP"
	if (basin === "地中海海盆" && side === "SU")
		return turkey_allied(state)
	return true
}

/* 15.1 侧栏：大西洋↔印度洋必须经南非「停靠」，不允许连续通过好望角。
 * 南非目前是地图外 Area，尚未建模 Area 停靠点，故该边对海运直接封闭。 */
function cape_passage_blocked(a, b) {
	return (a === "大西洋" && b === "印度洋") ||
		(a === "印度洋" && b === "大西洋")
}

function sea_path_raw(state, from, to, side, allowEnemy, ignoreAir, exclude) {	const start = port_seas(from)
	const goal = new Set(port_seas(to))
	if (!start.length || !goal.size)
		return null
	const enemies = enemies_of(side)
	const blocked = s => !!(exclude && exclude.has(s))
	const ok = s => !blocked(s) && sea_side_allowed(state, side, s) &&
		(allowEnemy || enemies.indexOf(sea_control_now(state, s, ignoreAir)) === -1)
	const prev = new Map()
	const q = []
	for (const s of start)
		if (ok(s)) {
			prev.set(s, null)
			q.push(s)
		}
	while (q.length) {
		const cur = q.shift()
		if (goal.has(cur)) {
			const path = []
			let x = cur
			while (x) {
				path.unshift(x)
				x = prev.get(x)
			}
			return path
		}
		for (const n of (SEA_AREAS[cur].next || [])) {
			if (prev.has(n) || !ok(n))
				continue
			/* 15.12：敌方 command 的海峡不能通过 */
			if (strait_blocked(state, cur, n, side))
				continue
			/* 15.1 侧栏：大西洋↔印度洋必须经南非「停靠」，不允许连续通过。
			 * 只限制海运（战略移动）；海运补给的绕非航线（Southern Seaway）不受此限。 */
			if (!allowEnemy && cape_passage_blocked(cur, n))
				continue
			prev.set(n, cur)
			q.push(n)
		}
	}
	return null
}

/* 海道数量（15.8 简化） */
function seaway_count(state, side, ignoreAir) {
	const ctrl = state.control || {}
	let n = 0
	if (side === "AP") {
		/* Southern Seaway：南非航线，默认盟军可用（除非 Karachi 被轴心控制）。
		 * 15.81：Karachi 是地图外 Area，不是格（旧判定用不存在的格 3843，恒真）。 */
		if (((state.areas || {})["卡拉奇"] || "") !== "AX")
			n++
		/* Middle Seaway：伦敦—亚历山大 不经敌方海区（只算地中海航线，
		 * 绕好望角属 Southern Seaway，不能顶替） */
		if (sea_path_raw(state, "1013", "3532", "AP", false, ignoreAir,
			new Set([ "印度洋" ])))
			n++
		/* Northern Seaway：任一挪威港口由盟军控制 */
		for (const h in data.geography.cells)
			if (ctrl[h] === "AP" && data.geography.cells[h].nation === "挪威" &&
				is_port_hex(h)) {
				n++
				break
			}
	} else if (side === "AX") {
		/* Northern Seaway：轴心控制挪威港口 */
		let nor = false
		for (const h in data.geography.cells)
			if (ctrl[h] === "AX" && data.geography.cells[h].nation === "挪威" &&
				is_port_hex(h)) {
				nor = true
				break
			}
		if (nor)
			n++
		/* Middle Seaway：控制直布罗陀或苏伊士 */
		if (ctrl["2804"] === "AX" || ctrl["3635"] === "AX")
			n++
	}
	return n
}

function axis_northern_seaway(state) {
	if (!state.engine || state.engine !== "grand")
		return false
	const ctrl = state.control || {}
	let den = false, nor = false
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (!c || !is_port_hex(h))
			continue
		if (c.nation === "丹麦" && ctrl[h] === "AX") den = true
		if (c.nation === "挪威" && ctrl[h] === "AX") nor = true
	}
	return den && nor
}

function naval_supremacy(state, ignoreAir) {
	if (axis_northern_seaway(state) && nation_side(state, "意大利") === "AX")
		return "parity"
	const ap = seaway_count(state, "AP", ignoreAir)
	const ax = seaway_count(state, "AX", ignoreAir)
	if (ap > ax)
		return "AP"
	if (ax > ap)
		return "AX"
	return "parity"
}

/* 海运/登陆穿越敌方海区时的拦截（15.72 简化：每个敌控海区掷 1d6，1-2 退回）。 */
/* 15.72 / 15.73：海运/登陆拦截。
 * 简化：每个敌控海区掷 1 骰；按 FNS/NP/ENS 表区分 Repulse 与 Hit。
 * 返回 { repulse, hits }，由调用方决定返回港口/扣 cv。 */
/* 15.71：海区拦截值（三角数字）；缺数据按 1。 */
function sea_interdict_value(state, sea) {
	const b = SEA_BASES[sea]
	const v = b && typeof b.value === "number" ? b.value : 1
	return Math.max(1, v)
}

function sea_interdict_result(state, path, side, invasion) {
	if (!path || !path.length)
		return { repulse: false, hits: 0 }
	const sup = naval_supremacy(state)
	const enemy = enemies_of(side)[0]
	const bal = sup === side ? "FNS" : (sup === enemy ? "ENS" : "NP")
	const R = invasion
		? { FNS: 3, NP: 2, ENS: 1 }[bal]
		: { FNS: 4, NP: 3, ENS: 2 }[bal]
	const H = invasion
		? { FNS: 4, NP: 5, ENS: 6 }[bal]
		: { FNS: 3, NP: 4, ENS: 5 }[bal]
	let repulse = false, hits = 0
	for (const s of path) {
		const ctl = sea_control_now(state, s)
		/* 20.16：被突袭国控制的海区，拦截作废 */
		if (sea_suppressed_by_surprise(state, s, ctl)) {
			state.log.push(">" + s + "：20.16 突袭国控制，拦截作废")
			continue
		}
		if (enemies_of(side).indexOf(ctl) === -1)
			continue
		/* 15.72：每个敌方海区按「拦截值」掷同等数量的骰 */
		const v = sea_interdict_value(state, s)
		const rolls = []
		for (let i = 0; i < v; i++)
			rolls.push(rng_d6(state))
		state.log.push(">" + s + " 拦截（值 " + v + "，" + bal + "）：" +
			rolls.join("/") + "（R≤" + R + " / H≥" + H + "）")
		if (rolls.some(r => r <= R))
			repulse = true
		for (const r of rolls)
			if (r >= H)
				hits++
	}
	return { repulse, hits }
}

/* 15.72：敌方移动全部结束后统一结算海运拦截。 */
function resolve_pending_interdict(state) {
	const q = state.pending_interdict || []
	state.pending_interdict = []
	for (const p of q) {
		const us = state.units.find(x => x.id === p.unit)
		if (!us)
			continue
		const u = UNITS_BY_ID[us.id]
		const itc = sea_interdict_result(state, p.path, p.side, !!p.invasion)
		if (itc.repulse) {
			us.grid = p.from
			us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
			state.log.push(">15.72：" + u.name + " 被击退，返回出发港 " +
				hex_name(p.from))
		}
		for (let i = 0; i < itc.hits && on_map(us.grid); i++)
			reduce_unit_level(state, us)
		/* 被消灭则不再处理 */
		if (!on_map(us.grid))
			state.log.push(">15.72：" + u.name + " 在拦截中损失殆尽")
	}
}

function sea_interdicted(state, path, side) {
	return sea_interdict_result(state, path, side, false).repulse
}

/* 20.16：被突袭国控制的海区，15.7 拦截作废（nullified）。
 * 判定 = 该海区的海军基地属被突袭国，且该海区当前确实由其阵营控制。 */
function sea_suppressed_by_surprise(state, sea, ctl) {
	const nb = SEA_BASES[sea]
	if (!nb)
		return false
	let owner = null
	if (nb.base) {
		const cell = (data.geography.cells || {})[nb.base]
		owner = base_owner_nation(cell && cell.nation)
	} else if (nb.area) {
		const d = OFF_MAP_AREAS[nb.area]
		owner = d && (data.nations_by_code[d.nation] || {}).name
	}
	if (!owner || !is_surprised(state, owner))
		return false
	return ctl === nation_side(state, owner)
}

/* 确定性随机（2026-10-21 接手基线）：
 * 规则层不得直接使用 Math.random——服务器会对 state 做快照/回放，随机必须由
 * state.rng 派生，才能保证同一局在重载、回放、断线重连后结果一致。
 * xorshift32，状态只存一个 32 位整数，可 JSON 序列化。 */
function seed_of(seed) {
	const s = String(seed == null ? "0" : seed)
	let h = 2166136261
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i)
		h = Math.imul(h, 16777619)
	}
	return (h >>> 0) || 0x9e3779b9
}

function rng_next(state) {
	let x = (state.rng >>> 0)
	if (!x)
		x = 0x9e3779b9
	x ^= (x << 13)
	x >>>= 0
	x ^= (x >>> 17)
	x ^= (x << 5)
	x >>>= 0
	state.rng = x
	return x / 4294967296
}

function rng_int(state, n) {
	return Math.floor(rng_next(state) * n)
}

function rng_d6(state) {
	return 1 + rng_int(state, 6)
}

function hex_name(h) {
	const n = data.hex_names && data.hex_names.names
	return (n && n[h]) || String(h)
}

function move_points_for(u) {
	return (stats.moves && stats.moves[u.type]) || 0
}

/* 6.71 + 用户定义：#1 跨战线移动时，速度/移动成本一律按「起始格所在战线」
 * 的天气计算；进入格只沿用其地形，不套用目标战线的天气修正。 */
function move_start_hex(us) {
	return us.phase_start || us.grid
}

function terrain_stops_unit(state, us, grid) {
	const u = UNITS_BY_ID[us.id] || us
	if (!u || u.type === "骑兵")
		return false
	const t = (data.geography && data.geography.cells[grid] || {}).terrain || []
	if (t.includes("山地"))
		return true
	/* 2026-10-11 用户定义：降雪影响区中沼泽的“移动进入后立即停止”不生效。
	 * 天气按起始格所在战线判定（6.71）。 */
	return t.includes("沼泽") &&
		hex_weather(state, move_start_hex(us)) !== "降雪"
}

function edge_is_strait(a, b) {
	return edge_has(a, b, "海峡")
}

/* 6.33 Hexside Limit：Clear 2；非 Clear 或 Mud 1。交战/脱战共用。 */
/* 21.351/21.441：从其他战线进入 MF/NF 的部队立即适应损失。
 * MF -2 cv；NF -1 cv（Scandinavian 部队与已在当地者除外）。 */
/* 17.61/17.62：北非 6 大港 / MF 沙漠区 7 大港控制 */
const NA_PORTS = [ "3010", "2916", "3419", "3524", "3532", "3635" ]
const MF_DESERT_PORTS = NA_PORTS.concat([ "3744" ])

function controls_all_ports(state, side, ports) {
	return ports.every(h => (state.control || {})[h] === side)
}

/* 21.351/21.372：MF 控制胜利取消适应/维护 */
function mf_port_control(state, side) {
	return controls_all_ports(state, side, NA_PORTS)
}

function mf_desert_control(state, side) {
	return controls_all_ports(state, side, MF_DESERT_PORTS)
}

function maybe_acclimatize(state, us, fromGrid, toGrid) {
	if (state.engine !== "grand")
		return
	const toF = grand_front_of_hex(toGrid)
	const fromF = grand_front_of_hex(fromGrid)
	if (toF !== "MF" && toF !== "NF") {
		delete us.acclimated
		return
	}
	if (fromF === toF || us.acclimated === toF)
		return
	const side = side_of_unit(UNITS_BY_ID[us.id])
	if (toF === "MF" && mf_port_control(state, side)) {
		us.acclimated = toF
		return
	}
	const u = UNITS_BY_ID[us.id]
	const loss = toF === "MF" ? 2 : 1
	for (let i = 0; i < loss && us.level > 0; i++)
		reduce_unit_level(state, us)
	us.acclimated = toF
	state.log.push(">" + (u ? u.name : us.id) + " 进入 " + toF +
		" 适应损失 -" + loss + " cv")
}

/* 16.711 / 7.7：Norway/Vichy/Portugal 在士气崩溃后 Ambivalent。 */
function is_ambivalent(state, nation) {
	if (nation === "挪威")
		return !!(state.flags && state.flags.norway_np)
	if (nation === "维希")
		return !!(state.demoralized && state.demoralized["维希"])
	if (nation === "葡萄牙")
		return !!(state.demoralized && state.demoralized["葡萄牙"])
	return false
}

/* 7.7 投降骰由「盟军单位的掷骰」触发（20.486/20.75 原文均为
 * “a US unit rolls … in combat”），不是 ambivalent 单位自己的骰子：
 *   挪威（DE NP 生效）：盟军 1-2；
 *   维希：美军 1-2 / 英军 1；
 *   葡萄牙：美军 1 / 英军 1-2（与维希相反）。
 * 返回 n 表示掷出 1..n 触发；0 表示不触发。 */
function capitulation_range(state, nation, shooterCode) {
	if (!is_ambivalent(state, nation))
		return 0
	if (nation === "挪威")
		return (state.flags && state.flags.norway_np) ? 2 : 0
	const US = CODE_BY_NATION["美国"], BR = CODE_BY_NATION["英国"]
	const table = nation === "维希" ? { [US]: 2, [BR]: 1 }
		: nation === "葡萄牙" ? { [US]: 1, [BR]: 2 } : null
	return (table && table[shooterCode]) || 0
}

/* 算子国籍代码 → 政治国家名（与 is_ambivalent 的口径一致）。 */
function nation_name_of_code(code) {
	if (code === "VF")
		return "维希"
	const n = (data.nations || []).find(x => x.code === code)
	return n ? n.name : null
}

/* 7.7：消灭某战斗中某国的全部单位（盟军掷骰/20.486 击退共用）。 */
function eliminate_nation_in_battle(state, hex, nation) {
	const victims = state.units.filter(us => us.grid === hex &&
		nation_name_of_code((UNITS_BY_ID[us.id] || {}).nation) === nation)
	for (const us of victims) {
		state.log.push(">" + UNITS_BY_ID[us.id].name + " Capitulate（7.7）")
		eliminate_unit(state, us)
	}
	return victims.length
}

/* 7.7：盟军掷出该国投降区间时，该战斗内该国全部单位被消灭。 */
function capitulation_check(state, hex, shooterCode, rolls) {
	if (!rolls || !rolls.length)
		return false
	const names = []
	for (const us of state.units) {
		if (us.grid !== hex)
			continue
		const n = nation_name_of_code((UNITS_BY_ID[us.id] || {}).nation)
		if (n && names.indexOf(n) === -1)
			names.push(n)
	}
	let any = false
	for (const n of names) {
		const r = capitulation_range(state, n, shooterCode)
		if (!r || !rolls.some(x => x <= r))
			continue
		if (eliminate_nation_in_battle(state, hex, n))
			any = true
	}
	return any
}

/* 20.486 侧栏：盟军以 DR 1 击退维希突击 → 维希单位全体投降（7.7）。 */
function vichy_repulse_capitulation(state, hex, defSide, rolls) {
	if (defSide !== "AP" || !rolls || rolls.indexOf(1) === -1)
		return false
	if (!is_ambivalent(state, "维希"))
		return false
	const hasVichy = state.units.some(x => x.grid === hex &&
		nation_name_of_code((UNITS_BY_ID[x.id] || {}).nation) === "维希")
	if (!hasVichy)
		return false
	eliminate_nation_in_battle(state, hex, "维希")
	return true
}

/* 7.7：Ambivalent 单位只在盟军突击时「掷 1 才击退」，泥泞的 1-3、
 * 空降的 1-3 等一律降为 1。 */
function repulse_range_for(state, us, atkSide, base) {
	/* base=0 表示该格本就不可击退（20.16 突袭领土），不得被 ambivalent 抬回 1 */
	if (!base)
		return 0
	if (atkSide !== "AP")
		return base
	const n = nation_name_of_code((UNITS_BY_ID[us.id] || {}).nation)
	return is_ambivalent(state, n) ? 1 : base
}

function fire_power_for(u, atk) {
	const m = (atk ? stats.attack_fire : stats.defense_fire) || {}
	return m[u.type] || "无"
}

/* 20.56 SA/SB：苏联 Shock/Mech 第一次升级，Armor 第二次升级。 */
function soviet_upgrade_fire(state, u, atk, fp) {
	if (side_of_unit(u) !== "SU" || !state.flags)
		return fp
	const lv = state.flags.soviet_buildup || 0
	if (lv <= 0)
		return fp
	if (u.type === "突击")
		return atk ? "TF" : "DF"
	if (u.type === "机步")
		return "DF"
	if (lv >= 2 && u.type === "装甲")
		return atk ? "TF" : "DF"
	return fp
}

const FIRE_ORDER = ["SF", "DF", "TF"]
function bump_fire(fp) {
	const i = FIRE_ORDER.indexOf(fp)
	return i < 0 ? fp : FIRE_ORDER[Math.min(i + 1, FIRE_ORDER.length - 1)]
}

function is_ss_unit(u) {
	return !!u && !!(u.name || "").includes("SS")
}

function fire_hits(fp, rolls) {
	if (fp === "SF")
		return rolls.filter(r => r === 6).length
	if (fp === "DF")
		return rolls.filter(r => r === 5 || r === 6).length
	if (fp === "TF")
		return rolls.filter(r => r >= 4).length
	return 0
}

function attack_fire_at(state, us) {
	// 0兵力（卫戍等）不开火
	if (!us.level)
		return "无"
	const t = ((data.geography.cells || {})[us.grid] || {}).terrain || []
	let fp = fire_power_for(UNITS_BY_ID[us.id], true)
	fp = soviet_upgrade_fire(state, UNITS_BY_ID[us.id], true, fp)

	/* 21.36：MF 沙漠区 Armor 进攻 TF、Mech 进攻 DF */
	const isMF = grand_front_of_hex(us.grid) === "MF"
	if (isMF && !t.includes("山地")) {
		if (UNITS_BY_ID[us.id].type === "装甲")
			fp = "TF"
		else if (UNITS_BY_ID[us.id].type === "机步")
			fp = "DF"
	}
	/* 山地单位在山地 DF */
	if (t.includes("山地") && UNITS_BY_ID[us.id].type === "山地步兵" &&
		fp !== "无" && fp !== "TF")
		fp = "DF"
	/* 21.45：NF 山地单位 DF/DF；芬兰步兵在本土 DF/DF；瑞典步兵 SF/DF */
	if (state.engine === "grand" && grand_front_of_hex(us.grid) === "NF") {
		const uid = UNITS_BY_ID[us.id]
		const home = (data.geography.cells[us.grid] || {}).nation
		if (uid.type === "山地步兵")
			fp = "DF"
		else if (uid.nation === "FI" && uid.type === "步兵" && home === "芬兰")
			fp = "DF"
		else if (uid.nation === "SW" && uid.type === "步兵" && home === "瑞典")
			fp = "SF"
	}

	if (is_ss_unit(UNITS_BY_ID[us.id]))
		fp = bump_fire(fp)
	/* 15.66：两栖单位在自己的 BH 格内，进攻/防守都获得岸轰 DF；风暴中的 BH 失效。
	 * 15.67：苏军海岸集团军（190）不享受该 DF。 */
	if (UNITS_BY_ID[us.id].type === "两栖步兵" && String(us.id) !== SOVIET_BH_UNIT &&
		bh_at(state, us.grid, side_of_unit(UNITS_BY_ID[us.id])) &&
		!bh_disrupted(state, bh_at(state, us.grid, side_of_unit(UNITS_BY_ID[us.id]))))
		fp = "DF"
	/* 2026-10-11 用户定义：降雪影响区中沼泽的“攻击火力降至SF”不生效 */
	if (t.includes("沼泽") && hex_weather(state, us.grid) !== "降雪" && fp !== "无")
		return "SF"
	/* 2026-10-11 用户定义：泥泞影响区战斗中攻击方所有单位火力降至 SF */
	if (hex_weather(state, us.grid) === "泥泞" && fp !== "无")
		return "SF"
	/* 12.45 第一次 EF 冬季：Axis EF 单位 Snow 进攻火力 SF */
	if (first_ef_winter(state) && side_of_unit(UNITS_BY_ID[us.id]) === "AX" &&
		hex_weather(state, us.grid) === "降雪" &&
		grand_front_of_hex(us.grid) === "EF" && fp !== "无")
		return "SF"
	return fp
}

/* 12.33：泥泞中攻击方所有单位火力降至 SF，但攻城炮（2.34）不受影响。 */
function attacker_firepower(state, us, atkSide, hex) {
	const sg = siege_gun_fire(state, us, atkSide, hex)
	if (sg)
		return sg
	let fp = attack_fire_at(state, us)
	if (hex_weather(state, us.grid) === "泥泞" && fp !== "无" && fp !== "SF")
		fp = "SF"
	return fp
}

function defense_fire_at(state, us) {
	// 0兵力（卫戍等）不开火
	if (!us.level)
		return "无"
	/* 20.72 Eben Emael：被空降突击后失去要塞能力，按步兵计算火力 */
	let fp = fire_power_for(us.fort_broken
		? Object.assign({}, UNITS_BY_ID[us.id], { type: "步兵" })
		: UNITS_BY_ID[us.id], false)
	fp = soviet_upgrade_fire(state, UNITS_BY_ID[us.id], false, fp)
	/* 20.41 French Artillery：法国步兵（军级、炮兵强）防御火力 DF，进攻仍 SF；
	 * 20.44 法国士气崩溃后炮兵效果永久失去，回退 SF/SF。 */
	const fDef = UNITS_BY_ID[us.id] || {}
	if (state.engine === "grand" && fDef.nation === "FR" && fDef.type === "步兵" &&
		!is_ffc(state, us) &&
		!(state.demoralized && state.demoralized["法国"]))
		fp = "DF"

	/* 21.36：MF 沙漠区 Armor/Mech 防守 DF */
	const dt = ((data.geography.cells || {})[us.grid] || {}).terrain || []
	if (grand_front_of_hex(us.grid) === "MF" && !dt.includes("山地") &&
		(UNITS_BY_ID[us.id].type === "装甲" || UNITS_BY_ID[us.id].type === "机步"))
		fp = "DF"
	if (dt.includes("山地") && UNITS_BY_ID[us.id].type === "山地步兵" &&
		fp !== "无" && fp !== "TF")
		fp = "DF"
	/* 21.45：NF 山地单位 DF/DF；芬兰/瑞典步兵在本土 DF */
	if (state.engine === "grand" && grand_front_of_hex(us.grid) === "NF") {
		const uid = UNITS_BY_ID[us.id]
		const home = (data.geography.cells[us.grid] || {}).nation
		if (uid.type === "山地步兵" ||
			(uid.nation === "FI" && uid.type === "步兵" && home === "芬兰") ||
			(uid.nation === "SW" && uid.type === "步兵" && home === "瑞典"))
			fp = "DF"
	}

	if (is_ss_unit(UNITS_BY_ID[us.id]))
		fp = bump_fire(fp)
	/* 15.66：两栖单位在自己的 BH 格内，防守获得岸轰 DF；风暴中的 BH 失效。
	 * 15.67：苏军海岸集团军（190）不享受该 DF。 */
	if (UNITS_BY_ID[us.id].type === "两栖步兵" && String(us.id) !== SOVIET_BH_UNIT &&
		bh_at(state, us.grid, side_of_unit(UNITS_BY_ID[us.id])) &&
		!bh_disrupted(state, bh_at(state, us.grid, side_of_unit(UNITS_BY_ID[us.id]))))
		fp = "DF"
	if (fp === "无" || fp === "TF")
		return fp
	return is_big_city_hex(us.grid) ? "DF" : fp
}

function fortress_fire_boost_unit(state, hex, defSide) {
	if (!is_fortress_hex(hex))
		return null
	const eng = hex_engagement(state, hex)
	if (!eng || eng.defender !== defSide)
		return null
	const fireRank = { SF: 0, DF: 1, TF: 2 }
	const units = state.units.filter(us => us.grid === hex &&
		side_of_unit(UNITS_BY_ID[us.id]) === defSide &&
		defense_fire_at(state, us) !== "无")
	if (!units.length)
		return null
	const maxLv = Math.max(...units.map(us => us.level))
	const tops = units.filter(us => us.level === maxLv)
	if (tops.length === 1)
		return tops[0].id
	return tops
		.slice()
		.sort((a, b) =>
			fireRank[defense_fire_at(state, a)] - fireRank[defense_fire_at(state, b)] ||
			(b.entry || 0) - (a.entry || 0))[0].id
}

/* 2026-10-11 用户定义：GE 第54步兵军的攻城炮为剧本能力。蓝色方案自
 * 1942年6月（开局）即生效；巴巴罗萨剧本须到 1942年6月（含）起才获得，
 * 此前该军与普通步兵军无异。 */
function siege_gun_available(state) {
	if (!state || state.scenario !== BARBAROSSA_SCENARIO)
		return true
	const ds = date_base(state)
	const m0 = (ds.month - 1) + Math.floor((state.date_idx || 0) / 2)
	const year = ds.year + Math.floor(m0 / 12)
	const month = m0 % 12 + 1
	return year > 1942 || (year === 1942 && month >= 6)
}

function siege_gun_fire(state, us, atkSide, hex) {
	const u = UNITS_BY_ID[us.id]
	if (!u || !u.name.includes("第54步兵军"))
		return null
	if (!siege_gun_available(state))
		return null
	if (state.siege_lost && state.siege_lost[us.id])
		return null
	if (!is_fortress_hex(hex))
		return null
	const eng = hex_engagement(state, hex)
	if (!eng || eng.attacker !== atkSide)
		return null
	return "TF"
}

function mark_siege_gun_lost(state, us) {
	const u = UNITS_BY_ID[us.id]
	if (!u || !u.name.includes("第54步兵军"))
		return
	/* 巴巴罗萨中 1942年6月前尚无攻城炮能力，彼时被消灭不构成丧失；
	 * 能力生效期（蓝色方案全程 / 巴巴罗萨 1942年6月起）被消灭即永久丧失。 */
	if (!siege_gun_available(state))
		return
	if (!state.siege_lost)
		state.siege_lost = {}
	state.siege_lost[us.id] = true
}

function is_active_hq(state, us) {
	const o = state.hq_orders && state.hq_orders[us.id]
	return !!o
}

function order_projects_range(ord) {
	return !!ord && !ord.shq && (ord.kind === "activate" || ord.kind === "blitz")
}

function is_active_shq(state, us) {
	const u = UNITS_BY_ID[us.id]
	const o = state.hq_orders && state.hq_orders[us.id]
	return !!(u && u.type === "SHQ" && o)
}

/* 5.8 / 6.62：Supreme Move 由 SHQ 或 THQ 提供，不绑定 HQ 类型；
 * THQ 每 cv 1 次 Supreme Move，SHQ 每 cv 2 次。 */
function is_supreme_hq(state, us) {
	const u = UNITS_BY_ID[us.id]
	const o = state.hq_orders && state.hq_orders[us.id]
	return !!(u && (u.type === "SHQ" || u.type === "THQ") && o)
}

function supreme_cmd_per_cv(u) {
	return u && u.type === "THQ" ? 1 : 2
}

function shq_cmd_of(state, us) {
	return (typeof us.shq_cmd_left === "number") ? us.shq_cmd_left : 0
}

function hq_can_move_in_hq_phase(state, us) {
	const ord = state.hq_orders && state.hq_orders[us.id]
	/* 14.21：空降 HQ 不能部署/移动，其激活只能用于空降 */
	if (ord && ord.kind === "airdrop")
		return false
	return !!ord && ord.kind === "activate"
}

function hq_can_move_in_active_hq_phase(state, us) {
	const ord = state.hq_orders && state.hq_orders[us.id]
	if (!ord)
		return false
	/* 14.21：空降 HQ 的激活只能用于空降，不能同时进行普通（闪击）激活 */
	if (ord.kind === "airdrop")
		return false
	if (state.phase === "blitz_hq_move")
		return ord.kind === "blitz"
	return ord.kind === "activate"
}

function eliminate_unit(state, us) {
	const u = UNITS_BY_ID[us.id]
	const res = data.eliminated.findFor(u,
		n => (data.nations_by_code[n] || {}).side)
	const pan = res && data.panel_cells_by_name[res.cell]
	if (pan) {
		us.grid = String(pan.id)
		if (state.revealed && state.revealed[us.id])
			delete state.revealed[us.id]

		mark_siege_gun_lost(state, us)

		mark_perm_restricted(state, us)
	}
}

function reduce_hq_level(state, us) {
	// HQ 兵力 1→0 先保留在场，0 再受 1 点才送阵亡区
	if ((us.level || 0) > 0) {
		us.level = +us.level - 1
	} else {
		eliminate_unit(state, us)
	}
}

function reduce_unit_level(state, us) {
	const u = UNITS_BY_ID[us.id]
	// 卫戍（level_min 0）：兵力 1→0 先保留在场，0 再受 1 点才送阵亡区
	if (us.level > u.level_min) {
		us.level = +us.level - 1
	} else {
		eliminate_unit(state, us)
	}
	return us
}

function end_hq_activation(state, us, unmoved) {
	const u = UNITS_BY_ID[us.id]

	/* 2026-10-12 用户定义：停止激活时同步移除「空降HQ.png」图层 */
	if (state.airdrop_hq === us.id)
		state.airdrop_hq = null

	reduce_hq_level(state, us)

	if (state.hq_orders && state.hq_orders[us.id])
		delete state.hq_orders[us.id]

	if (!unmoved)
		us.rail_loaded = true

	if (state.revealed && state.revealed[us.id]) {
		const eng = hex_engagement(state, us.grid)
		const mySide = side_of_unit(u)
		if (!(eng && eng.attacker === mySide))
			delete state.revealed[us.id]
	}

	us.shq_cmd_left = 0
	return us
}

function end_combat_deactivation(state) {
	for (const us of state.units) {
		const ord = state.hq_orders && state.hq_orders[us.id]
		if (!ord)
			continue
		if (ord.kind === "activate")
			end_hq_activation(state, us, true)
		else if (ord.kind === "blitz") {
			reduce_hq_level(state, us)
			/* 2026-10-11 用户定义修复：闪击 HQ -1 兵力后，激活等级同步
			 * 缩小（指挥范围/闪击战斗阶段空袭标记的等级与范围随之缩小） */
			ord.lv = Math.max(Math.min(us.level, 3), 0)
		} else if (ord.kind === "airdrop") {
			/* 空降命令到战斗阶段即告完成，同普通停止激活：-1 兵力、命令
			 * 收回、空降HQ图层一并移除（清理逻辑在 end_hq_activation 内） */
			end_hq_activation(state, us, true)
		}
	}
}

function end_combat_phase(state) {
	end_combat_deactivation(state)
	state.combat_stage = null
	state.sel = null
	state.log.push("战斗阶段结束")
	const blitzOnMap = state.units.some(us => {
		const ord = state.hq_orders && state.hq_orders[us.id]
		return ord && ord.kind === "blitz" && on_map(us.grid)
	})
	if (blitzOnMap) {

		for (const us of state.units) {
			const u = UNITS_BY_ID[us.id]
			if (side_of_unit(u) === action_side(state) &&
				(on_map(us.grid) || area_of_grid(us.grid))) {
				us.moves_left = weather_mp(state, us, move_points_for(u))
				us.moved_steps = 0
				us.moved = false
				us.phase_start = us.grid

				us.retreat = false
				/* 14.3：散布中的伞兵在闪击阶段不能移动 */
				if (us.airdrop_unit) {
					us.moves_left = 0
					us.moved = true
				}
			}
		}
		state.phase_start_engagements = state.units
			.filter(us => on_map(us.grid))
			.map(us => us.grid)
			.filter((h, i, a) => a.indexOf(h) === i && is_engagement_hex(state, h))
		state.edge_crossings = {}
		state.battles = {}
		state.auto_battles = {}
		state.retreats = {}
		state.retreat_pairs = {}
		state.rearguard = {}
		state.hq_rail = null
		state.shq_advance = null

		state.blitz_start_overflow = movement_overflow(state)
		update_control(state)
		state.phase = "blitz_move"

		if (state.log.length && state.log[state.log.length - 1] !== "")
			state.log.push("")
		state.log.push("闪击移动阶段")
	} else {

		clear_rail_loaded(state, action_side(state))
		enter_supply_phase(state)
	}
}

function end_blitz_phase(state) {
	for (const us of state.units) {
		const ord = state.hq_orders && state.hq_orders[us.id]
		if (ord && ord.kind === "blitz")
			end_hq_activation(state, us, true)
	}

	clear_rail_loaded(state, action_side(state))
	enter_supply_phase(state)
}

function clear_rail_loaded(state, side) {
	for (const us of state.units) {
		if (side_of_unit(UNITS_BY_ID[us.id]) === side)
			us.rail_loaded = false
	}
}

function enter_supply_choice(state) {
	state.active = state.supply_choice.side === "AX" ? "Axis Powers" : "Soviet Union"
}

/* 2026-10-12 用户定义：补给阶段「检查空降单位会合」环节（自动执行，介于
 * 更新格子控制权与断补检查之间）。对每个盖上「空降单位.png」图层的单位：
 * ① 同格有其他非空降己方单位；或 ② 相邻（非海洋/湖泊、非不可通过格边）一
 * 个己方控制的非交战格——满足其一即会合，移除图层；否则无条件消灭并输出
 * “无法会合”日志。 */
function airdrop_meetup_check(state) {
	for (const us of state.units) {
		if (!us.airdrop_unit || !on_map(us.grid))
			continue
		const mySide = side_of_unit(UNITS_BY_ID[us.id])
		const mate = state.units.some(x => x !== us && x.grid === us.grid &&
			!x.airdrop_unit && side_of_unit(UNITS_BY_ID[x.id]) === mySide)
		/* 14.5：散布伞兵所在格本身为友方（控制权）也算会合 */
		const ownFriendly = (state.control || {})[us.grid] === mySide
		const meet = mate || ownFriendly || hex_neighbors(us.grid).some(n =>
			!edge_has(us.grid, n, "海洋/湖泊") &&
			!edge_has(us.grid, n, "不可通过格边") &&
			(state.control || {})[n] === mySide &&
			!is_engagement_hex(state, n))
		us.airdrop_unit = false
		us.airdrop_from = null
		if (!meet) {
			state.log.push("   " + UNITS_BY_ID[us.id].name + "无法会合！")
			eliminate_unit(state, us)
		}
	}
}

/* ---- 15.6 BeachHead 算子（2026-10-31）----
 * 每个 BH 是一枚带状态的算子：ready / prep / lost / emplaced。
 * 盟军/苏军的每个两栖单位都有对应的 BH；多出来的是备用算子。 */
const AMPHIB_UNITS = { AP: [ "246", "270", "271", "272", "274" ], SU: [ "190" ] }
/* 15.67：苏军海岸集团军 —— 其 BH 只补给自身/相邻格，且不提供 DF */
const SOVIET_BH_UNIT = "190"

/* 15.67：苏军 BH 只补给「自身格 + 相邻格」（不形成 2 格补给线） */
function soviet_bh_supplied_ids(state) {
	const out = new Set()
	for (const b of (state.beachheads || [])) {
		if (b.side !== "SU" || bh_disrupted(state, b))
			continue
		const near = new Set([ b.hex, ...hex_neighbors(b.hex) ])
		for (const us of state.units) {
			if (!on_map(us.grid) || side_of_unit(UNITS_BY_ID[us.id]) !== "SU")
				continue
			if (near.has(us.grid))
				out.add(us.id)
		}
	}
	return out
}

function bh_init_counters() {
	const out = []
	for (const side of [ "AP", "SU" ]) {
		const ready = side === "AP" ? 6 : 0
		const prep = side === "AP" ? 4 : 0
		const units = AMPHIB_UNITS[side] || []
		let n = 0
		const add = status => {
			n++
			out.push({
				id: "BH-" + side + "-" + n, side,
				unit: units[n - 1] || null, status, hex: "",
			})
		}
		for (let i = 0; i < ready; i++)
			add("ready")
		for (let i = 0; i < prep; i++)
			add("prep")
		/* 15.67：苏军海岸集团军的 BH 1941-11 才到场，到场时是 Prep */
		if (side === "SU")
			add("unarrived")
	}
	return out
}

function sync_bh_counts(state) {
	const c = {
		ready: { AP: 0, SU: 0 }, prep: { AP: 0, SU: 0 }, lost: { AP: 0, SU: 0 },
	}
	for (const b of (state.bh_counters || []))
		if (c[b.status] && c[b.status][b.side] !== undefined)
			c[b.status][b.side]++
	state.bh_ready = c.ready
	state.bh_prep = c.prep
	state.bh_lost = c.lost
}

function bh_counter_of(state, side, status) {
	return (state.bh_counters || []).find(b => b.side === side && b.status === status)
}

function enter_supply_phase(state) {
	if (state.engine !== "grand")
		update_control(state)
	state.log.push("补给阶段")
	/* 登陆部队在补给阶段建立滩头（15.62：BH 须 Ready、且其对应两栖单位在该格） */
	if (state.engine === "grand") {
		state.beachheads = state.beachheads || []
		for (const us of state.units) {
			if (!us.invasion_unit || !on_map(us.grid))
				continue
			const u = UNITS_BY_ID[us.id]
			const c = data.geography.cells[us.grid]
			const side = side_of_unit(u)
			if (u && u.type === "两栖步兵" && c && c.seas && c.seas.length &&
				!state.beachheads.some(b => b.hex === us.grid && b.side === side)) {
				const counter = (state.bh_counters || []).find(b =>
					b.side === side && b.status === "ready" &&
					(!b.unit || b.unit === us.id))
				if (counter) {
					counter.status = "emplaced"
					counter.hex = us.grid
					state.beachheads.push({
						hex: us.grid, side, bh: counter.id,
					})
					state.log.push(">" + hex_name(us.grid) + " 建立滩头（" +
						counter.id + "）")
					sync_bh_counts(state)
				}
			}
			us.invasion_unit = false
		}
		/* 登陆散布恢复后重新计算控制权 */
		update_control(state)
		compute_sea_supply(state)
		/* 敌控且无友军单位的滩头被消灭 */
		const kept = []
		for (const b of state.beachheads) {
			const hasFriend = state.units.some(us => us.grid === b.hex &&
				side_of_unit(UNITS_BY_ID[us.id]) === b.side)
			if (hasFriend || (state.control || {})[b.hex] === b.side) {
				kept.push(b)
				continue
			}
			if (b.bh) {
				const c = (state.bh_counters || []).find(x => x.id === b.bh)
				if (c) {
					c.status = "lost"
					c.hex = ""
				}
			}
			sync_bh_counts(state)
		}
		state.beachheads = kept
	}
	airdrop_meetup_check(state)
	/* 空降命令与掉落计数按回合重置 */
	state.airdrop_hq = null
	state.airdrop_mode = null
	state.airdrop_drops = {}
	const r = resolve_supply(state)
	state.phase = "supply"

	const oos = state.out_of_supply || {}
	const total = state.units.filter(us => on_map(us.grid) &&
		side_of_unit(UNITS_BY_ID[us.id]) === r.side && oos[us.id] === true).length
	state.log.push("补给阶段")
	state.log.push(">" + r.side + "共有" + total + "个断补单位")

	if (!state.supply_choice)
		finish_supply(state)
	else
		enter_supply_choice(state)
}

function finish_supply(state) {
	state.turn++

	state.supply_choice = null
	state.monthly_acted = state.monthly_acted || []
	if (state.monthly_acted.indexOf(state.turn_side) === -1)
		state.monthly_acted.push(state.turn_side)
	/* 政治阶段：战败/征服（16.7 简化） */
	if (state.engine === "grand") {
		run_politics(state, state.turn_side)
		/* 19.1：突发胜利可在任意时点判定（柏林陷落/产能 2 倍） */
		if (check_victory(state))
			return
	}

	/* 2026-10-21：按本半月的完整顺序找下一个尚未行动的席位；
	 * 两席与三席共用，第二战场/Turn Order 变化只改 fortnight_turn_order。 */
	const order = (state.turn_order && state.turn_order.length)
		? state.turn_order : fortnight_turn_order(state)
	const next = order.find(seat => state.monthly_acted.indexOf(seat) === -1)
	if (next) {
		enter_command_phase(state, next)
	} else {
		state.date_idx = (state.date_idx || 0) + 1
		begin_grand_turn(state)
	}
}

function enter_combat_phase(state) {
	if (state.log.length && state.log[state.log.length - 1] !== "")
		state.log.push("")
	state.log.push("战斗阶段")
	/* 21.392/21.472：空降 MF/NF 后若本阶段没有同格海上登陆，则组合未成立，
	 * 伞兵撤回出发格（不留非法局面）。 */
	if (state.combined_drop) {
		const cd = state.combined_drop
		const us = state.units.find(x => x.id === cd.paras)
		if (us && us.grid === cd.hex) {
			us.grid = us.airdrop_from || us.grid
			us.airdrop_unit = false
			us.airdrop_from = null
			us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
			if ((state.battles || {})[cd.hex] === "assault" &&
				!state.units.some(x => x.grid === cd.hex))
				delete state.battles[cd.hex]
			state.log.push(">21.392/21.472：组合突击未成立（无同格登陆），伞兵撤回出发格")
		}
		state.combined_drop = null
	}
	const seen = new Set()
	const engagements = []
	for (const us of state.units) {
		if (!on_map(us.grid) || seen.has(us.grid))
			continue
		seen.add(us.grid)
		if (is_engagement_hex(state, us.grid))
			engagements.push(us.grid)
	}
	state.combat_hexes = engagements
	state.sel = null
	state.edge_crossings = {}
	state.shq_advance = null
	state.hq_rail = null
	/* 18.4：只有 Area 交战时也进入 Combat phase，由 area_combat 结算 */
	const areaEngagedNames = is_grand(state) ? Object.keys(OFF_MAP_AREAS)
		.filter(name => area_engaged(state, name)) : []
	if (!engagements.length && areaEngagedNames.length) {
		state.phase = "combat"
		state.combat_stage = "declare"
		state.combat_hexes = []
		state.area_combat_list = areaEngagedNames
		state.log.push(">Area 交战：" + areaEngagedNames.join("、"))
		return
	}
	if (engagements.length) {

		for (const h of engagements)
			if (!state.battles[h] && is_fortress_hex(h)) {
				const eng = hex_engagement(state, h)
				if (eng && eng.attacker === action_side(state))
					state.battles[h] = "battle"
			}

		const all_marked = engagements.every(h => state.battles[h])
		if (!all_marked)
			state.combat_stage = "declare"
		else if (active_hq_units(state).length) {
			state.combat_stage = "air"
			init_air_marks(state)
		} else
			state.combat_stage = "settle"
		state.phase = "combat"
	} else {
		state.log.push(">无交战格，跳过战斗阶段")

		end_combat_phase(state)
	}
}

/* 当前日期的月份（1-12）：每月含上/下半月两个 idx。
 * 起始日期取 state.date_start（setup 时按剧本写入），缺省为东线基准。 */
function date_base(state) {
	return (state && state.date_start) || { year: 1942, month: 6 }
}
function month_of_date_idx(state, idx) {
	const ds = date_base(state)
	const m0 = (ds.month - 1) + Math.floor((idx || 0) / 2)
	return m0 % 12 + 1
}

/* 格子的战线归属（数据 geography.cells[hex].front）→ 查询该格天气
 * （2026-10-11 用户定义）：地中海战线永远干燥；西线、北线西部看西线天气；
 * 东线看东线天气；无归属（海洋等）视作干燥。 */
function hex_weather(state, hex) {
	const front = ((data.geography && data.geography.cells[hex]) || {}).front
	if (front === "西线" || front === "北线西部")
		return state.weather_west || "干燥"
	if (front === "东线")
		return state.weather_east || "干燥"
	return "干燥"
}

/* 泥泞/降雪天气下的移动力（2026-10-11 用户定义）：泥泞时非骑兵视为 1、
 * 骑兵视为 2；降雪时移动力 -1，突击与卫戍单位除外（保持 1，不会降为 0）；
 * 非泥泞/降雪格返回原移动力。 */
function weather_mp(state, us, base, hex) {
	const u = UNITS_BY_ID[us.id]
	/* #1：默认按单位当前所在格；跨战线移动中传入起始格，保证成本按
	 * 起始格所在战线计算（6.71）。 */
	const h = hex || us.grid
	const w = hex_weather(state, h)
	let mp = base
	if (w === "泥泞")
		mp = u.type === "骑兵" ? 2 : 1
	else if (w === "降雪") {
		if (u.type === "突击" || u.type === "卫戍")
			mp = 1
		else
			mp = Math.max((base || 0) - 1, 1)
	}
	/* 21.442：芬兰步兵在芬兰本土降雪时速度 2 */
	if (state.engine === "grand" && u.nation === "FI" && u.type === "步兵" &&
		w === "降雪" && ((data.geography.cells[h] || {}).nation === "芬兰"))
		mp = 2
	/* 12.45 第一次 EF 冬季：Axis EF 单位 Snow 速度 1 */
	if (first_ef_winter(state) && side_of_unit(u) === "AX" &&
		w === "降雪" && grand_front_of_hex(h) === "EF")
		mp = 1
	/* 13.32 盟军空中优势：西线轴心单位速度 −1（最低 1） */
	if (state.engine === "grand" && side_of_unit(u) === "AX" &&
		allied_air_supremacy(state) && grand_front_of_hex(h) === "WF")
		mp = Math.max(mp - 1, 1)
	return mp
}

function allied_air_supremacy(state) {
	if (state.engine !== "grand")
		return false
	const ym = grand_year_month(state)
	return at_least_ym(ym, 1944, 6)
}

function extended_air_range(state) {
	if (state.engine !== "grand")
		return false
	const ym = grand_year_month(state)
	return at_least_ym(ym, 1943, 12)
}

/* 12.45：第一次 EF 冬季。EF 在 3–5 月开启时，冬季瘫痪延到下一个冬季；
 * 6–11 月开启则当年 12 月开始；12–2 月开启则当前冬季。 */
function ef_open_ym(state) {
	if (state.flags && state.flags.ef_opened)
		return state.flags.ef_opened
	if (state.scenario === BARBAROSSA_SCENARIO)
		return { year: 1941, month: 6 }
	if (is_grand(state))
		return { year: 1941, month: 6 }
	return null
}

function first_ef_winter(state) {
	if (!(is_grand(state) || state.scenario === BARBAROSSA_SCENARIO))
		return false
	if (is_grand(state) && !(state.front_active && state.front_active.EF))
		return false
	const open = ef_open_ym(state)
	if (!open)
		return false
	let wy = open.year
	if (open.month >= 3 && open.month <= 5)
		wy = open.year + 1
	else if (open.month === 12)
		wy = open.year
	else if (open.month <= 2)
		wy = open.year - 1
	const ym = grand_year_month(state)
	return (ym.year === wy && ym.month === 12) ||
		(ym.year === wy + 1 && ym.month <= 5)
}

function note_ef_open(state) {
	state.flags = state.flags || {}
	if (!state.flags.ef_opened)
		state.flags.ef_opened = grand_year_month(state)
}

/* 指挥瘫痪判定（2026-10-11 用户定义）：激活时若指挥瘫痪，激活等级 -1
 * （0 级不能激活、1 级不能闪击激活）。造成原因：① 泥泞影响区激活；
 * ② AX 在降雪影响区激活。豁免：陆军总司令部（26）位于华沙（1426）、
 * 苏联最高统帅部（8）位于莫斯科（1037）时无视天气造成的瘫痪。 */
/* 跨河突击（2026-10-11 用户定义）：目前唯一放置突击标记的原因是「首次
 * 接战且跨过河流/海峡格边」。该原因在下列情形被压制——需放置时改放战斗
 * 标记：① 目标格位于降雪影响区；② 巴巴罗萨第 1 回合 AX 移动/闪击移动
 * 阶段（奇袭日）。其他突击原因（后续的空降突击、两栖突击）不受压制。 */
function cross_river_assault_suppressed(state, grid) {
	if (hex_weather(state, grid) === "降雪")
		return true
	return state.scenario === BARBAROSSA_SCENARIO &&
		action_side(state) === "AX" &&
		state.date_idx === (state.date_first_idx || 0) &&
		(state.phase === "movement" || state.phase === "blitz_move")
}

/* 空降范围（2026-10-11 用户定义）：从空降 HQ 所在格出发，按六角格邻接
 * 逐层扩散 radius 步内的所有格子——任意格，不受控制权、格边与地形阻挡。
 * 目标格合法性（纯海洋格/山地格除外、撤退标记格不可移入）由 airdrop_targets
 * 统一处理，动作与视图共用，避免两处分歧。SHQ 的空降半径为其激活等级的
 * 两倍。纯几何扩散，不依赖局面状态。 */
function airdrop_range(src, radius) {
	const out = new Set()
	let frontier = [ src ]
	const seen = new Set([ src ])
	for (let d = 0; d < radius && frontier.length; d++) {
		const next = []
		for (const h of frontier) {
			for (const n of hex_neighbors(h)) {
				if (seen.has(n))
					continue
				seen.add(n)
				if (!(data.geography && data.geography.cells[n]))
					continue
				out.add(n)
				next.push(n)
			}
		}
		frontier = next
	}
	return out
}

/* 14.6：伞兵 Grounding——不能再空降，重建/恢复成本减半，保留 DF；
 * 不可逆。德国伞兵在盟军空中优势（13.32）生效时自动 Grounded。 */
function para_is_grounded(state, u) {
	if (!u || u.type !== "伞兵")
		return false
	const side = side_of_unit(u)
	if (u.nation === "GE" && state.engine === "grand" &&
		allied_air_supremacy(state))
		return true
	return !!(side && state.paras_grounded && state.paras_grounded[side])
}

function ground_paras(state, side) {
	state.paras_grounded = { ...(state.paras_grounded || {}), [side]: true }
	state.log.push(">" + side_label(side) + "伞兵全部 Grounded（14.6）")
}

/* 21.392 / 21.472：MF、NF 内禁止空降，**除非与同一格的海上登陆组合**。
 * 组合的判定：本方此刻正处于登陆模式（state.sea_invasion），且该格是这次登陆的
 * 合法目标（港口 + 航线可达 + 非己方控制）。顺序固定为「先开登陆模式 → 再空降」。 */
function sea_invasion_side(state) {
	const sess = state.sea_invasion
	if (!sess || !sess.unit)
		return null
	const us = state.units.find(x => x.id === sess.unit)
	return us ? side_of_unit(UNITS_BY_ID[us.id]) : null
}

function combined_drop_ok(state, h) {
	const side = sea_invasion_side(state)
	if (!side || !state.sea_invasion)
		return false
	const c = (data.geography.cells || {})[h]
	if (!c || !is_port_hex(h))
		return false
	if ((state.control || {})[h] === side)
		return false
	/* 21.391：MF 的登陆必须跨战线，同战线不构成合法登陆 → 也不能组合 */
	const f = grand_front_of_hex(h)
	const fromF = grand_front_of_hex(state.sea_invasion.from)
	if ((f === "MF" || fromF === "MF") && f === fromF)
		return false
	return !!sea_reachable(state, state.sea_invasion.from, h, side)
}

function airdrop_targets(state, src, radius) {
	const out = []
	for (const h of airdrop_range(src, radius)) {
		const terr = (data.geography && data.geography.cells[h] || {}).terrain || []
		if (terr.includes("纯海洋格") || terr.includes("山地"))
			continue
		const f = grand_front_of_hex(h)
		if (f === "MF" || f === "NF") {
			/* 21.392/21.472：只有与「同一格的海上登陆」组合时才允许 */
			if (!combined_drop_ok(state, h))
				continue
		}
		if (is_retreat_locked(state, h))
			continue
		out.push(h)
	}
	return out
}

function hq_paralyzed(state, us) {
	/* 返回全部指挥瘫痪原因（可为多层，每层使激活等级 -1）。现有原因：
	 * 天气（泥泞不分侧 / 降雪仅 AX）与巴巴罗萨奇袭；豁免格只免天气。
	 * 奇袭（2026-10-11 用户定义）：巴巴罗萨第 1 回合（1941年6月下半月），
	 * SU 激活任意己方 HQ 均受一层指挥瘫痪。任意——含豁免格上的最高统帅部。 */
	const causes = []
	if (state.scenario === BARBAROSSA_SCENARIO &&
		side_of_unit(UNITS_BY_ID[us.id]) === "SU" &&
		state.date_idx === (state.date_first_idx || 0))
		causes.push("奇袭")
	/* 20.16：被突袭国家的 HQ 全部 disrupted（无豁免格例外） */
	const hqNation = nation_name_of_code((UNITS_BY_ID[us.id] || {}).nation)
	if (hqNation && is_surprised(state, hqNation))
		causes.push("突袭")
	/* 20.44：法国士气崩溃后，**所有法国 HQ 永久 disrupted**（含 SHQ；
	 * 下面的首都豁免只免天气，本条不受其影响）。以 `state.demoralized["法国"]`
	 * 为一次性闸门，崩溃后即使盟军收复失地也不解除。 */
	if (is_grand(state) && hqNation === "法国" &&
		state.demoralized && state.demoralized["法国"] &&
		!is_ffc(state, us))
		causes.push("法国崩溃")
	/* 5.32 / 12.42：London/Berlin/Warsaw/Moscow 的 SHQ 不受天气干扰 */
	const uDef = UNITS_BY_ID[us.id] || {}
	if (uDef.type === "SHQ" &&
		[ "1013", "1321", "1426", "1037" ].indexOf(String(us.grid)) !== -1)
		return causes
	/* 21.34：MF 内 Alien HQ 被 disrupted；只有意大利 CS(1) / 盟军 ME THQ(18) 不受。 */
	if (is_grand(state) && grand_front_of_hex(us.grid) === "MF") {
		const side = side_of_unit(UNITS_BY_ID[us.id])
		const exempt = (side === "AX" && String(us.id) === "1") ||
			(side === "AP" && String(us.id) === "18")
		if (!exempt)
			causes.push("MF Alien")
	}
	/* 21.43：Dietl 在 NF 降雪时 disrupted；苏联 Nth HQ 离开 NF 时 disrupted。 */
	if (is_grand(state)) {
		const f = grand_front_of_hex(us.grid)
		if (String(us.id) === "27" && f === "NF" &&
			hex_weather(state, us.grid) === "降雪")
			causes.push("Dietl Snow")
		if (String(us.id) === "13" && f !== "NF")
			causes.push("Nth Outside NF")
	}
	const w = hex_weather(state, us.grid)
	if (w === "泥泞")
		causes.push("泥泞")
	/* 12.42：雪天格内所有 HQ 各 −1；仅 SU 与 Scandinavian（FI/SW/NO/DK）豁免 */
	if (w === "降雪" && side_of_unit(UNITS_BY_ID[us.id]) !== "SU" &&
		NF_RESIDENT_NATIONS.indexOf(uDef.nation) === -1)
		causes.push("降雪")
	return causes
}

/* 西线天气判定（2026-10-11 用户定义）：3-10月固定干燥；12、1月固定泥泞；
 * 11、2月各半概率干燥/泥泞。 */
function roll_west_weather(state, month) {
	if (month === 11 || month === 2)
		return rng_next(state) < 0.5 ? "干燥" : "泥泞"
	if (month === 12 || month === 1)
		return "泥泞"
	return "干燥"
}

/* 东线天气判定（2026-10-11 用户定义）：6-9月固定干燥；12、1、2月固定降雪；
 * 4月固定泥泞；10、5月各半概率泥泞/干燥；11、3月各半概率泥泞/降雪。 */
function roll_east_weather(state, month) {
	if (month === 10 || month === 5)
		return rng_next(state) < 0.5 ? "泥泞" : "干燥"
	if (month === 11 || month === 3)
		return rng_next(state) < 0.5 ? "泥泞" : "降雪"
	if (month === 12 || month === 1 || month === 2)
		return "降雪"
	if (month === 4)
		return "泥泞"
	return "干燥"
}

function enter_weather_phase(state) {
	const month = month_of_date_idx(state, state.date_idx)
	if (state.engine === "grand") {
		const wf = grand_roll_weather(state, "west", month)
		const ef = grand_roll_weather(state, "east", month)
		state.weather_west = wf.weather
		state.weather_east = ef.weather
		state.storm_basin = ef.storm || wf.storm || null
		state.weather_rolls = { west: wf.sum, east: ef.sum }
	} else {
		state.weather_east = roll_east_weather(state, month)
		state.weather_west = roll_west_weather(state, month)
	}
	/* 2026-10-21：天气确定后锁定本半月三席顺序，补给阶段轮转直接读它 */
	state.turn_order = fortnight_turn_order(state)
	state.log.push(">东线天气：" + state.weather_east)
	state.log.push(">西线天气：" + state.weather_west)
	if (state.storm_basin)
		state.log.push(">风暴海盆：" + state.storm_basin)
}

/* 规则书 12.1 / 12.5：双方各掷 1d6，和决定天气；奇数=Mud，偶数=Dry/Snow。
 * WF 3–10 月固定 Dry；EF 6–9 月固定 Dry；其余月份按 weather table。
 * 风暴只在 Mud/Snow 的奇数和中出现，且一次只影响一个海盆。 */
function grand_roll_weather(state, front, month) {
	const d1 = rng_d6(state)
	const d2 = rng_d6(state)
	const sum = d1 + d2
	const odd = sum % 2 === 1
	let weather = "干燥"
	if (front === "west") {
		if (month === 12 || month === 1)
			weather = "泥泞"
		else if (month === 11 || month === 2)
			weather = odd ? "泥泞" : "干燥"
		else
			weather = "干燥"
	} else {
		if (month === 12 || month === 1 || month === 2)
			weather = "降雪"
		else if (month === 4)
			weather = "泥泞"
		else if (month === 10 || month === 5)
			weather = odd ? "泥泞" : "干燥"
		else if (month === 11 || month === 3)
			weather = odd ? "泥泞" : "降雪"
		else
			weather = "干燥"
	}
	let storm = null
	if ((weather === "泥泞" || weather === "降雪") && odd) {
		const table = front === "west"
			? { 3: "地中海海盆", 11: "地中海海盆", 7: "西波罗的海海盆", 5: "大西洋海盆", 9: "大西洋海盆" }
			: { 3: "黑海海盆", 11: "黑海海盆", 7: "东波罗的海海盆", 5: "北极海盆", 9: "北极海盆" }
		storm = table[sum] || null
	}
	return { sum, weather, storm }
}

/* 增援到达（2026-10-10 用户定义重做）：每月第一回合开始（begin_grand_turn，
 * 含开局初设结束）检查 east.delayed 中「本月增援」的单位——增援月份是该单位
 * 内在的剧本信息（date = "YYYY年M月"，不分上/下半月）。匹配且尚未生成的单位
 * 生成到对应侧的待部署增援格（AX 0924 / SU 0925 / AP 0815），之前算子不存在
 * 于任何位置；未部署的单位保留在待部署格，不会重复生成，玩家日后可随时从该
 * 格选中并部署到主地图（初设/生产阶段的部署交互，见 pending_reinforcements）。 */
/* 11.82 Advanced Arrival：把一个未来月份的增援提前到本月（花 cadre 成本）。 */
function parse_cn_month(label) {
	const m = /(\d{4})年(\d{1,2})月/.exec(label || "")
	return m ? (+m[1]) * 12 + (+m[2]) : null
}

function advance_reinf_args(state, side) {
	if (state.engine !== "grand" || state.advanced_reinf_done)
		return []
	const cur = parse_cn_month(date_month_label(state, state.date_idx || 0))
	const existing = new Set(state.units.map(us => String(us.id)))
	let next = Infinity
	for (const e of scenario_delayed(state) || []) {
		const idx = parse_cn_month(e.date)
		if (idx == null || cur == null || idx <= cur)
			continue
		if (existing.has(String(e.id)))
			continue
		const u = UNITS_BY_ID[e.id]
		if (!u || side_of_unit(u) !== side)
			continue
		next = Math.min(next, idx)
	}
	if (next === Infinity)
		return []
	const out = []
	for (const e of scenario_delayed(state) || []) {
		if (parse_cn_month(e.date) !== next)
			continue
		if (existing.has(String(e.id)))
			continue
		const u = UNITS_BY_ID[e.id]
		if (u && side_of_unit(u) === side)
			out.push(String(e.id))
	}
	return out
}

function spawn_month_reinf(state) {
	const label = date_month_label(state, state.date_idx || 0)
	const existing = new Set(state.units.map(us => String(us.id)))
	let seq = state.units.reduce((m, us) => Math.max(m, us.entry || 0), 0)
	const names = []
	for (const e of scenario_delayed(state) || []) {
		if (e.date !== label)
			continue
		if (existing.has(String(e.id)))
			continue
		/* JI：苏联第 3/4 突击集团军（195/196）不到达 */
		if (state.flags && state.flags.soviet_ji &&
			(e.id === "195" || e.id === "196"))
			continue
		const u = UNITS_BY_ID[e.id]
		if (!u)
			continue
		const hex = DEPLOY_HEXES[side_of_unit(u)]
		if (!hex)
			continue
		state.units.push({
			id: String(e.id), grid: hex, level: +e.level, entry: ++seq,
			arrived_ym: current_ym_key(state),
		})
		existing.add(String(e.id))
		names.push(u.name)
	}
	if (names.length) {
		if (state.log.length && state.log[state.log.length - 1] !== "")
			state.log.push("")
		state.log.push(">" + label + "增援到达待部署增援格：" + names.join("、"))
	}
	/* 15.67：苏军 BH（海岸集团军）1941-11 到场，到场时为 Prep */
	const ymNow = grand_year_month(state)
	for (const b of (state.bh_counters || [])) {
		if (b.status !== "unarrived" || b.side !== "SU")
			continue
		if (ymNow.year > 1941 || (ymNow.year === 1941 && ymNow.month >= 11)) {
			b.status = "prep"
			state.log.push(">苏军 BeachHead 到场（Prep）")
			sync_bh_counts(state)
		}
	}
}

/* 本半月的玩家回合顺序（2026-10-21 三席骨架）。
 * 规则书 4.22：
 *   第二战场前 · EF 干燥/泥泞：AX → AP → SU
 *   第二战场前 · EF 降雪：  SU → AX → AP
 *   第二战场后 · EF 干燥/泥泞：AP → AX → SU
 *   第二战场后 · EF 降雪：  AP → SU → AX
 * 东线两席剧本保持旧行为：降雪 SU 先手，否则 AX 先手。 */
function fortnight_turn_order(state) {
	const seats = scenario_seats(state.scenario)
	if (seats.length <= 2)
		return state.weather_east === "降雪" ? [ seats[1], seats[0] ] : [ seats[0], seats[1] ]
	const AX = "Axis Powers"
	const AP = "Allied Powers"
	const SU = "Soviet Union"
	const snow = state.weather_east === "降雪"
	if (state.second_front)
		return snow ? [ AP, SU, AX ] : [ AP, AX, SU ]
	return snow ? [ SU, AX, AP ] : [ AX, AP, SU ]
}

function weather_first_role(state) {
	/* 行动顺序只看东线天气（2026-10-11 用户定义：西线天气不影响） */
	const order = fortnight_turn_order(state)
	return order[0] || scenario_seats(state.scenario)[0]
}

function enter_command_phase(state, seat) {
	state.turn_side = seat
	state.active = seat
	state.phase = "command"
	state.sel = null
	state.undo = []
	state.port_used = {}
	state.invasion_waves = {}
	state.hexside_used = {}
	state.pending_interdict = []
	/* 1939 开局：先保留剧本给定的控制权，进入移动阶段后再按 ZOC 重算 */
	if (!state.control_freeze)
		update_control(state)
	for (const us of state.units)
		us.cmd_moved = false
	state.command_start_overflow = movement_overflow(state)
	const side = side_name_of_seat(seat)
	const cls = side === "SU" ? ".h3 su " : side === "AP" ? ".h3 ap " : ".h3 "
	state.log.push("", cls + side + "行动回合", "", "指挥阶段")
}

function begin_grand_turn(state) {
	state.turn_side = weather_first_role(state)

	state.monthly_acted = []
	/* 每个半月的补给损耗去重（10.5：同一单位不得在盟/苏两个补给阶段各掉一次） */
	state.supply_hit = {}

	state.log.push("", ".h1 " + date_label(state, state.date_idx), "")
	/* 定时历史事件（1939–41 日程）：在月初生产之前执行。
	 * 16.32：定时参战的平时生产也交给玩家选择，先进入部署生产子阶段，
	 * 确认后再继续本回合的增援/生产流程。 */
	const joined = apply_timed_events(state, { deferProduction: true })
	if (joined) {
		start_recent_joins_phase(state, "begin_turn")
		return
	}
	continue_grand_turn(state)
}

/* begin_grand_turn 在定时参战子阶段确认后继续的部分。 */
function continue_grand_turn(state) {
	if (check_victory(state))
		return
	/* 每月第一回合：结算本月增援到达（2026-10-10 用户定义——增援月份不分
	 * 上/下半月，当月生成到待部署增援格；开局初设结束也经此进入 1942年6月）。 */
	spawn_month_reinf(state)
	/* 16.732：铁托解散后满 3 个月的季节开始复出 */
	maybe_return_tito(state)
	/* 剧本月度数据调整（2026-10-12 用户定义：生产阶段之前生效） */
	apply_month_tweaks(state)
	if (is_top_half(state.date_idx)) {
		state.log.push("生产阶段")
		if (state.date_idx === 0) {
			state.log.push(">第1个月跳过生产阶段")
			enter_weather_phase(state)
			enter_command_phase(state, weather_first_role(state))
		} else {
			state.phase = "production"
			state.active = "Axis Powers"
			state.sel = null
			state.undo = []

			update_control(state)

			/* 上个月的 Transfer 在本月生产开始时到达 */
			if (state.engine === "grand") {
				process_transfers(state)
				apply_maintenance(state)
				/* 16.84：维希志愿军在下次生产阶段到达 */
				arrive_pending_volunteers(state)
			}

			/* 11.2：月初把本月收入加入可用 PP（上月存下的 PP 保留） */
			if (state.engine === "grand") {
				collect_national_pp(state)
				if (state.italy_mech_pending) {
					const mech = state.units.find(x => x.id === "55")
					if (mech) {
						mech.grid = "3419"
						state.log.push(">意大利第20摩托化军到达的黎波里")
					}
					state.italy_mech_pending = false
				}
				state.pp_start = {}
				state.pp = state.pp || {}
				state.front_pp = state.front_pp || {}
				for (const seat of scenario_seats(state.scenario)) {
					const side = SIDE_OF_ROLE[seat]
					if (!side)
						continue
					const inc = grand_front_income(state, side)
					let fp = state.front_pp[side]
					if (!fp) {
						fp = { WF: 0, EF: 0, MF: 0, NF: 0 }
						fp.WF = current_pp(state, side)
					}
					for (const f of [ "WF", "EF", "MF", "NF" ])
						fp[f] = (fp[f] || 0) + (inc[f] || 0)
					state.front_pp[side] = fp
					state.pp[side] = fp.WF + fp.EF + fp.MF + fp.NF
					state.pp_start[side] = state.pp[side]
					state.log.push(">" + side_label(side) + "本月收入 " +
						(inc.WF + inc.EF + inc.MF + inc.NF) + " PP（WF" + inc.WF +
						"/EF" + inc.EF + "/MF" + inc.MF + "/NF" + inc.NF +
						"），可用 " + state.pp[side] + " PP")
				}
			}

			detect_unrestorable(state)

			state.restored = {}

			state.rebuilt_at = {}
			state.rebuild_sel = null

			state.reinf_sel = null

			state.v_elim = false
			state.v_eliminated = {}

			state.ss_restored = 0
			state.ss_front = {}
			state.disbanded = {}
			state.advanced_reinf_done = false

		}
	} else {

		enter_weather_phase(state)
		enter_command_phase(state, weather_first_role(state))
	}
}

/* 各剧本基础信息（2026-10-11 分层：东线在 Scenary(east).js，巴巴罗萨在
 * Scenary(Barbarossa).js）。东线值兼作缺省。 */
const BASE_PP = (east.config && east.config.basePP) || { AX: 40, SU: 12 }
const INITIAL_PP = (east.config && east.config.initialPP) || { AX: 80, SU: 56 }

const PP_SRC = (data.pp_sources && data.pp_sources.src) || {}

/* 全战役 Basic Production（规则书 11.31）：S39…W44 共 12 个季节。 */
const GRAND_BASIC = {
	AX: [ -30, -30, -30, -30, -30, -25, -20, -15, -10, -5, 0, 0 ],
	AP: [ -20, -15, -10, -5, 0, 10, 20, 30, 40, 50, 60, 60 ],
	SU: [ -24, -24, -24, -18, -12, -6, 0, 8, 8, 8, 8, 8 ],
}

/* 18.0 地图边缘 Area：由 off_map_areas.json 生成。
 * 连接端点：{type:"area",name} 或 {type:"hex",hex}。 */
let AREA_LAYOUT = { areas: {}, links: [] }
try {
	AREA_LAYOUT = require("./辅助文件/off_map_areas.json")
} catch (e) {
	AREA_LAYOUT = { areas: {}, links: [] }
}
const OFF_MAP_AREAS = {}
for (const name in (AREA_LAYOUT.areas || {})) {
	const a = AREA_LAYOUT.areas[name]
	OFF_MAP_AREAS[name] = {
		pp: a.pp || 0,
		resourcePp: a.resourcePp || 0,
		nation: a.nation || "BR",
		terrain: a.terrain || "clear",
		sizeType: a.sizeType || "small",
		zone: a.zone || "",
		port: !!a.port,
		majorPort: !!a.majorPort,
		portType: a.portType || "normal",
		adjacentSeas: a.adjacentSeas || [],
		keyPortSea: a.keyPortSea || "",
		x: a.x, y: a.y, w: a.w, h: a.h,
	}
}
const AREA_LINKS = {}
const AREA_MAP_LINKS = {}
function area_link_end(ep) {
	if (!ep)
		return null
	if (ep.type === "area")
		return { type: "area", name: ep.name }
	if (ep.type === "hex")
		return { type: "hex", hex: ep.hex }
	return null
}
for (const l of (AREA_LAYOUT.links || [])) {
	const from = area_link_end(l.from), to = area_link_end(l.to)
	if (!from || !to)
		continue
	const link = { from, to, distance: l.distance || 1, type: l.type || "road" }
	if (from.type === "area") {
		(AREA_LINKS[from.name] = AREA_LINKS[from.name] || []).push(link)
		if (to.type === "hex")
			(AREA_MAP_LINKS[from.name] = AREA_MAP_LINKS[from.name] || []).push(to.hex)
	}
	if (to.type === "area") {
		(AREA_LINKS[to.name] = AREA_LINKS[to.name] || []).push(link)
		if (from.type === "hex")
			(AREA_MAP_LINKS[to.name] = AREA_MAP_LINKS[to.name] || []).push(from.hex)
	}
}

/* 15.3：Area 港口格 = 有 port 且带 adjacentSeas 的区域（2026-11-13 用户裁定）。
 * 区域港口按相邻海域参数参与海运：2 个相邻海域表示同属两个海区。 */
function area_port_seas(name) {
	const d = OFF_MAP_AREAS[name]
	if (!d || !d.port)
		return []
	return (d.adjacentSeas || []).slice()
}

function area_is_friendly(state, name, side) {
	if (area_nation_side(name) === side)
		return true
	return (state.areas || {})[name] === side
}

/* Area 港口的海区键是英文（数据原样），地图格用中文海区名；这里做别名归一。
 * 2026-11-13 用户裁定：Area 的 adjacentSeas 即"该格所属海区"。
 * 2026-11-15 用户确认的对应表：地图上不存在对应海区的键（barents_sea /
 * nordkapp_sea / norwegian_sea / white_sea / indian_ocean）不做近似，
 * 只在 Area 之间按同名键互通。 */
const SEA_ALIAS = {
	atlantic_ocean: [ "大西洋" ],
	red_sea: [ "红海" ],
	persian_gulf: [ "波斯湾" ],
	gulf_of_bothnia: [ "波的尼亚湾" ],
	south_caspian: [ "里海南部" ],
	norwegian_leads: [ "挪威沿岸" ],
	barents_sea: [],      /* 地图无此海区，不做近似 */
	nordkapp_sea: [],     /* 地图无此海区，不做近似 */
	norwegian_sea: [],    /* 地图无此海区，不做近似 */
	white_sea: [],        /* 地图无此海区，不做近似 */
	indian_ocean: [],     /* 地图无此海区；只在 Area 之间互通 */
}

function canon_seas(list) {
	const out = new Set()
	for (const s of list || []) {
		const a = SEA_ALIAS[s]
		if (a && a.length) {
			for (const x of a)
				out.add(x)
		} else {
			out.add(s)
		}
	}
	return [ ...out ]
}

/* 海区邻接：同一格出现两个海区即视为相邻（换乘点） */
const SEA_ADJ = (() => {
	const adj = new Map()
	const add = (a, b) => {
		if (a === b)
			return
		if (!adj.has(a))
			adj.set(a, new Set())
		if (!adj.has(b))
			adj.set(b, new Set())
		adj.get(a).add(b)
		adj.get(b).add(a)
	}
	for (const h in (data.geography.cells || {})) {
		const s = (data.geography.cells[h].seas || [])
		for (let i = 0; i < s.length; i++)
			for (let j = i + 1; j < s.length; j++)
				add(s[i], s[j])
	}
	/* Area 港口的多海区同样互为相邻（2 个相邻海域 = 同时属于两个海区） */
	for (const name in OFF_MAP_AREAS) {
		const s = canon_seas(OFF_MAP_AREAS[name].adjacentSeas || [])
		for (let i = 0; i < s.length; i++)
			for (let j = i + 1; j < s.length; j++)
				add(s[i], s[j])
	}
	return adj
})()

/* 两个海区集合之间最少经过几个海区（同海区 = 1，相邻 = 2，以此类推） */
function sea_route(sa, sb) {
	sa = canon_seas(sa)
	sb = canon_seas(sb)
	if (!sa.length || !sb.length)
		return null
	const b = new Set(sb)
	const direct = sa.find(s => b.has(s))
	if (direct)
		return [ direct ]
	const prev = new Map()
	const seen = new Set(sa)
	let frontier = sa.slice()
	while (frontier.length) {
		const next = []
		for (const s of frontier) {
			for (const n of (SEA_ADJ.get(s) || [])) {
				if (seen.has(n))
					continue
				seen.add(n)
				prev.set(n, s)
				if (b.has(n)) {
					const path = [ n ]
					let cur = n
					while (prev.has(cur)) {
						cur = prev.get(cur)
						path.unshift(cur)
					}
					return path
				}
				next.push(n)
			}
		}
		frontier = next
	}
	return null
}

function sea_dist(sa, sb) {
	const r = sea_route(sa, sb)
	return r ? r.length : Infinity
}

/* Area 港口出发的海运目标：友方港口格 + 友方 Area 港口格 */
function area_sea_targets(state, area, side, limit) {
	const out = new Map()
	const seas = area_port_seas(area)
	if (!seas.length || !area_is_friendly(state, area, side))
		return out
	for (const h of (state.playable || [])) {
		if (!is_port_hex(h) || (state.control || {})[h] !== side)
			continue
		if (state.units.some(x => x.grid === h &&
			side_of_unit(UNITS_BY_ID[x.id]) !== side))
			continue
		const c = (data.geography.cells || {})[h] || {}
		const dd = sea_dist(seas, c.seas || [])
		if (dd <= limit)
			out.set(h, dd)
	}
	for (const name in OFF_MAP_AREAS) {
		if (name === area)
			continue
		const s2 = area_port_seas(name)
		if (!s2.length || !area_is_friendly(state, name, side))
			continue
		const dd = sea_dist(seas, s2)
		if (dd <= limit)
			out.set("AREA:" + name, dd)
	}
	return out
}

/* 港口格出发的海运目标：友方港口格 + 友方 Area 港口格 */
function hex_sea_targets(state, side, grid, limit) {
	const out = new Map()
	const seas = ((data.geography.cells || {})[grid] || {}).seas || []
	for (const h of (state.playable || [])) {
		if (h === grid || !is_port_hex(h) || (state.control || {})[h] !== side)
			continue
		if (state.units.some(x => x.grid === h &&
			side_of_unit(UNITS_BY_ID[x.id]) !== side))
			continue
		const p = sea_path_raw(state, grid, h, side, true)
		if (p && p.length <= limit)
			out.set(h, p.length)
	}
	for (const name in OFF_MAP_AREAS) {
		const s2 = area_port_seas(name)
		if (!s2.length || !area_is_friendly(state, name, side))
			continue
		const dd = sea_dist(seas, s2)
		if (dd <= limit)
			out.set("AREA:" + name, dd)
	}
	return out
}

/* 15.3：Area 港口格是否可作为海运起点（单位在 Area 内时） */
function area_sea_entries(state, area, side) {
	const seas = area_port_seas(area)
	if (!seas.length || !area_is_friendly(state, area, side))
		return []
	return [ { area, seas } ]
}

/* 18.1：区域的国家决定其阵营。 */
function area_nation_side(name) {
	const d = OFF_MAP_AREAS[name]
	return d ? (data.nations_by_code[d.nation] || {}).side : null
}

function area_links(name) {
	return AREA_LINKS[name] || []
}
function area_map_links(name) {
	return AREA_MAP_LINKS[name] || []
}
function area_link_hexes(name) {
	const out = []
	for (const l of area_links(name)) {
		if (l.from.type === "hex") out.push(l.from.hex)
		if (l.to.type === "hex") out.push(l.to.hex)
	}
	return [ ...new Set(out) ]
}

/* 18.1/18.4：Area 通过地图端点、Area 连接或港口海域保持连通。 */
function area_connected(state, name, seen) {
	const d = OFF_MAP_AREAS[name]
	if (!d)
		return false
	const side = (state.areas || {})[name] || area_nation_side(name)
	if (d.port)
		return true
	seen = seen || new Set()
	if (seen.has(name))
		return false
	seen.add(name)
	for (const h of area_map_links(name))
		if ((state.control || {})[h] === side)
			return true
	for (const l of area_links(name)) {
		const other = l.from.type === "area" ? l.from.name :
			l.to.type === "area" ? l.to.name : null
		if (!other || (state.areas || {})[other] !== side)
			continue
		if (area_connected(state, other, seen))
			return true
	}
	return false
}

function area_route_open(state, name, side) {
	const d = OFF_MAP_AREAS[name]
	if (!d)
		return false
	if ((state.areas || {})[name] === side)
		return true
	for (const h of area_map_links(name))
		if ((state.control || {})[h] === side)
			return true
	for (const l of area_links(name)) {
		const other = l.from.type === "area" ? l.from.name :
			l.to.type === "area" ? l.to.name : null
		if (other && (state.areas || {})[other] === side)
			return true
	}
	return false
}

/* 18.3：Area 单位使用伪格 "AREA:<name>"，不参与六角格控制/战斗。 */
function area_grid(name) {
	return "AREA:" + name
}

function area_of_grid(grid) {
	return typeof grid === "string" && grid.startsWith("AREA:") ?
		grid.slice(5) : null
}

/* 18.3/18.4：Area 内单位、Route 通行与 Area 战斗。
 * Area 使用伪格，不参与六角格 ZOC/控制；战斗用基础火力，无地形修正。 */
/* 18.12：区域堆叠由地形决定，与六角格一致。 */
function area_stack_limit(name) {
	const t = (OFF_MAP_AREAS[name] || {}).terrain || "clear"
	if (t === "mountain" || t === "tundra")
		return 2
	if (t === "marsh" || t === "desert")
		return 3
	return 4
}

/* 18.22：沿 Area Route 计算等效格距离。 */
function area_route_distances(state, start) {
	const dist = { [start]: 0 }
	const q = [ start ]
	while (q.length) {
		const cur = q.shift()
		for (const l of area_links(cur)) {
			const other = l.from.type === "area" ? l.from.name :
				l.to.type === "area" ? l.to.name : null
			if (!other || dist[other] != null)
				continue
			dist[other] = dist[cur] + l.distance
			q.push(other)
		}
	}
	return dist
}

/* 18.23：Area 空袭范围沿 Route 计算（普通 HQ = cv，SHQ = 2×cv）。
 * 地图内 HQ：到 Route 地图端点的格距 + Route 长度；Area 内 HQ：Area 间 Route 距离。 */
function hex_path_distance(a, b, maxDepth) {
	if (a === b)
		return 0
	const seen = new Set([ a ])
	let frontier = [ a ]
	for (let d = 1; d <= (maxDepth || 12); d++) {
		const next = []
		for (const h of frontier) {
			for (const n of hex_neighbors(h)) {
				if (seen.has(n))
					continue
				if (n === b)
					return d
				seen.add(n)
				next.push(n)
			}
		}
		frontier = next
	}
	return null
}

function area_air_distance(state, us, areaName) {
	const area = area_of_grid(us.grid)
	if (area) {
		const dist = area_route_distances(state, area)
		return dist[areaName] !== undefined ? dist[areaName] : null
	}
	let best = null
	for (const h of area_map_links(areaName)) {
		const l = area_links(areaName).find(x =>
			(x.from.type === "hex" && x.from.hex === h) ||
			(x.to.type === "hex" && x.to.hex === h))
		const w = l ? (l.distance || 0) : 0
		const d = hex_path_distance(us.grid, h)
		if (d === null)
			continue
		const total = d + w
		if (best === null || total < best)
			best = total
	}
	return best
}

/* 18.23：可空袭的 Area 列表（交战、有敌方单位、在己方某活跃 HQ 的 Route 范围内）。 */
function area_air_targets(state, side) {
	const out = []
	for (const name in OFF_MAP_AREAS) {
		if (!area_engaged(state, name))
			continue
		if (!enemies_of(side).some(s => area_units(state, name, s).length))
			continue
		let best = null
		for (const { us, ord } of active_hq_units(state)) {
			if (side_of_unit(UNITS_BY_ID[us.id]) !== side)
				continue
			const u = UNITS_BY_ID[us.id]
			let range = u.type === "SHQ" ? ord.lv * 2 : ord.lv
			if (side === "AP" && extended_air_range(state))
				range = u.type === "SHQ" ? ord.lv * 3 : ord.lv * 2
			const d = area_air_distance(state, us, name)
			if (d !== null && d <= range && (!best || d < best.d))
				best = { name, hq: us.id, d, level: ord.lv }
		}
		if (best)
			out.push(best)
	}
	return out
}

function area_command_ok(state, us) {
	const name = area_of_grid(us.grid)
	if (!name)
		return false
	const side = side_of_unit(UNITS_BY_ID[us.id])
	for (const id in (state.hq_orders || {})) {
		const hq = state.units.find(x => x.id === id)
		if (!hq || side_of_unit(UNITS_BY_ID[hq.id]) !== side)
			continue
		const ord = state.hq_orders[id]
		if (!ord || ord.kind === "blitz" && false)
			continue
		const hqArea = area_of_grid(hq.grid)
		const cmdr = (UNITS_BY_ID[hq.id].type === "SHQ" ? 2 : 1) * (ord.lv || 0)
		if (hqArea) {
			const d = area_route_distances(state, hqArea)[name]
			if (d != null && d <= cmdr)
				return true
		} else if (on_map(hq.grid)) {
			const cr = command_range_hexes(state, hq.grid, cmdr, side)
			if (area_map_links(name).some(h => cr.has(h)))
				return true
		}
	}
	return false
}

function area_units(state, name, side) {
	const g = area_grid(name)
	return state.units.filter(us => us.grid === g &&
		(!side || side_of_unit(UNITS_BY_ID[us.id]) === side))
}

function area_engaged(state, name) {
	const g = area_grid(name)
	const sides = new Set()
	for (const us of state.units) {
		if (us.grid !== g)
			continue
		const s = side_of_unit(UNITS_BY_ID[us.id])
		if (s)
			sides.add(s)
	}
	return sides.size > 1
}

/* 18.11：只有无争议敌军占领才改变 Area 控制。 */
function area_claim(state, name, side) {
	if (area_units(state, name, enemies_of(side)[0]).length)
		return false
	state.areas[name] = side
	state.area_original = state.area_original || {}
	state.area_original[name] = side
	return true
}

/* 18.52：District 交战时港口被围，不能作为 Sea Supply 来源；
 * Region 仍可按 Original Defender 使用港口/铁路。 */
function area_supply_ok(state, name, side) {
	if (!area_engaged(state, name))
		return area_connected(state, name)
	if ((OFF_MAP_AREAS[name] || {}).sizeType === "small" ||
		(state.area_original || {})[name] !== side) {
		for (const h of area_map_links(name))
			if ((state.control || {})[h] === side)
				return true
		for (const l of area_links(name)) {
			const other = l.from.type === "area" ? l.from.name :
				l.to.type === "area" ? l.to.name : null
			if (other && (state.areas || {})[other] === side)
				return true
		}
		return false
	}
	return area_connected(state, name)
}

/* 18.52 / 10.8：交战 District 被围港口的 Siege Supply。
 * 默认只供 1 个 cadre 级单位；Naval Supremacy 可 1 个任意 cv；
 * Naval+Air（仅盟军有空中优势）可不限数量。 */
function area_siege_supply_ids(state, side) {
	const out = new Set()
	for (const name in OFF_MAP_AREAS) {
		const def = OFF_MAP_AREAS[name]
		if (def.sizeType !== "small" || !def.port)
			continue
		if ((state.areas || {})[name] !== side ||
			(state.area_original || {})[name] !== side)
			continue
		if (!area_engaged(state, name))
			continue
		const units = area_units(state, name, side)
		if (!units.length)
			continue
		const sup = naval_supremacy(state) === side
		const air = sup && allied_air_supremacy(state)
		let n
		if (air)
			n = units.length
		else if (sup)
			n = 1
		else
			n = units.some(us => (us.level || 0) <= 1) ? 1 : 0
		for (const us of units.slice(0, n))
			out.add(us.id)
	}
	return out
}

/* 18.37：每个 Route 的交战上限为 2 个单位（本阶段、每方）。 */
function area_route_engage_check(state, side, fromGrid, areaName) {
	if (!area_engaged(state, areaName))
		return
	const fromArea = area_of_grid(fromGrid)
	const key = (fromArea ? "A:" + fromArea : "H:" + fromGrid) + ">" + areaName +
		"|" + (state.turn || 0) + "|" + state.phase
	state.route_engage = state.route_engage || {}
	if ((state.route_engage[key] || 0) >= 2)
		throw new Error("18.37：同一 Route 每阶段最多 2 个单位进入交战 Area")
	state.route_engage[key] = (state.route_engage[key] || 0) + 1
}

function area_overstack_units(state, name, side) {
	const units = area_units(state, name, side)
	const limit = area_stack_limit(name)
	if (units.length <= limit)
		return []
	return units.slice().sort((a, b) => (b.level || 0) - (a.level || 0)).slice(limit)
}

function area_apply_hits(state, name, side, hits) {
	let n = hits
	while (n > 0) {
		const list = area_units(state, name, side)
		if (!list.length)
			break
		list.sort((a, b) => (b.level || 0) - (a.level || 0))
		reduce_unit_level(state, list[0])
		n--
	}
}

/* 18.4：一个 Area 战斗轮——防守方先开火，随后进攻方开火。
 * Area 无地形修正，火力取算子基础值；命中按最强单位依次承受。 */
function resolve_area_combat(state, name, atkSide) {
	const defSide = enemies_of(atkSide)
		.find(s => area_units(state, name, s).length)
	if (!defSide)
		return null
	/* 18.23：Area 空袭——先投送空袭命中，再进入正常战斗轮 */
	const airMk = state.area_air && state.area_air[name]
	if (airMk && airMk.side === atkSide) {
		const targetNation = defSide === "SU" ? "SU" : (defSide === "AX" ? "AX" : "AP")
		const fp = grand_air_firepower(state, atkSide, airMk.front || "WF", targetNation)
		const rolls = []
		for (let i = 0; i < (airMk.level || 0); i++)
			rolls.push(rng_d6(state))
		rolls.sort((a, b) => b - a)
		const airHits = fire_hits(fp, rolls)
		state.log.push(">" + name + " 空袭(" + fp + ")：" + rolls.join("/") +
			" 命中 " + airHits)
		if (airHits > 0)
			area_apply_hits(state, name, defSide, airHits)
		delete state.area_air[name]
		if (!area_units(state, name, defSide).length) {
			area_claim(state, name, atkSide)
			state.log.push(">空袭后守军已被消灭")
			return { atkHits: 0, defHits: 0, airHits,
				aLeft: area_units(state, name, atkSide).length, dLeft: 0 }
		}
	}
	const rollSide = (side, atk) => {
		let hits = 0
		for (const us of area_units(state, name, side)) {
			const u = UNITS_BY_ID[us.id]
			let fp = fire_power_for(u, atk)
			fp = soviet_upgrade_fire(state, u, atk, fp)
			if (is_ss_unit(u))
				fp = bump_fire(fp)
			if (fp === "无")
				continue
			const rolls = []
			for (let i = 0; i < (us.level || 0); i++)
				rolls.push(rng_d6(state))
			const h = fire_hits(fp, rolls)
			hits += h
			state.log.push(">" + u.name + "(" + fp + ")：" + rolls.join("/"))
		}
		return hits
	}
	state.log.push("", "Area 战斗：" + name)
	const defHits = rollSide(defSide, false)
	const atkHits = rollSide(atkSide, true)
	state.log.push(">防守方命中 " + defHits + "，进攻方命中 " + atkHits)
	/* 18.4：Area 地形防御——冻原/山地守方双倍防御（半命中） */
	const defTerrain = (OFF_MAP_AREAS[name] || {}).terrain
	const defDouble = [ "forest", "marsh", "mountain", "tundra" ].includes(defTerrain)
	const defTaken = defDouble ? Math.ceil(atkHits / 2) : atkHits
	area_apply_hits(state, name, atkSide, defHits)
	area_apply_hits(state, name, defSide, defTaken)
	const aLeft = area_units(state, name, atkSide).length
	const dLeft = area_units(state, name, defSide).length
	if (aLeft && !dLeft)
		area_claim(state, name, atkSide)
	if (dLeft && !aLeft)
		state.areas[name] = defSide
	state.log.push(">Area 剩余：进攻方 " + aLeft + "，防守方 " + dLeft)
	return { atkHits, defHits, aLeft, dLeft }
}

/* 13.23 空袭火力表（S39…W44） */
const GRAND_AIR = {
	AX_EF: [ "TF", "TF", "TF", "TF", "TF", "DF", "DF", "DF", "DF", "SF", "SF", "无" ],
	AX_WF: [ "TF", "TF", "TF", "DF", "DF", "DF", "DF", "SF", "SF", "SF", "无", "无" ],
	AP: [ "SF", "SF", "SF", "SF", "SF", "DF", "DF", "DF", "TF", "TF", "TF", "TF" ],
	SU: [ "SF", "SF", "SF", "SF", "SF", "SF", "SF", "DF", "DF", "DF", "TF", "TF" ],
}

function grand_air_firepower(state, side, front, targetNation) {
	const idx = grand_season_index(state)
	let fp
	if (side === "AX")
		fp = (targetNation === "SU" ? GRAND_AIR.AX_EF : GRAND_AIR.AX_WF)[idx]
	else if (side === "AP")
		fp = GRAND_AIR.AP[idx]
	else
		fp = GRAND_AIR.SU[idx]
	/* # 轴心在 MF/NF 的火力最高为 DF */
	if (side === "AX" && (front === "MF" || front === "NF") && fp === "TF")
		fp = "DF"
	return fp
}

function grand_season_index(state) {
	const ds = date_base(state)
	const idx = state.date_idx || 0
	const m0 = (ds.month - 1) + Math.floor(idx / 2)
	const year = ds.year + Math.floor(m0 / 12)
	const month = m0 % 12 + 1
	let s
	if (month >= 6 && month <= 11)
		s = (year - 1939) * 2
	else if (month === 12)
		s = (year - 1939) * 2 + 1
	else
		s = (year - 1 - 1939) * 2 + 1
	return Math.max(0, Math.min(11, s))
}

function grand_front_of_hex(h) {
	const f = ((data.geography.cells || {})[h] || {}).front
	if (f === "东线")
		return "EF"
	if (f === "地中海战线")
		return "MF"
	if (f === "北线西部")
		return "NF"
	return "WF"
}

/* 各战线月收入（规则书 11.2/11.3/11.5）：
 * - Basic Production 只进本土战线（AX/AP=WF，SU=EF）；
 * - 城市/资源 PP 按格所在战线；MF/NF 的城市 PP 归本土（WF）；
 * - Allocation 从本土战线扣、加到目标战线（当前默认 0）。 */
/* 11.32：城市/资源生产需要 Rail/Sea Supply。
 * 英国/法国本土的铁路网在数据里不完整，按“同国首都已在网内”视为连通。 */
function pp_supply_ok(state, side, h, net) {
	if (net.has(h))
		return true
	const c = (data.geography.cells || {})[h]
	if (!c || !c.nation)
		return false
	if (side === "AP" &&
		[ "英国", "法国北部", "法国南部" ].indexOf(c.nation) !== -1) {
		for (const [ , cap ] of CAPITAL_HEX_OF_NATION) {
			const cc = (data.geography.cells || {})[cap]
			if (cc && cc.nation === c.nation && net.has(cap))
				return true
		}
	}
	if (is_port_hex(h) && side === "AP" &&
		sea_reachable(state, "1013", h, "AP"))
		return true
	return false
}

function grand_front_income(state, side) {
	const out = { WF: 0, EF: 0, MF: 0, NF: 0 }
	const home = side === "SU" ? "EF" : "WF"
	out[home] += GRAND_BASIC[side][grand_season_index(state)]
	const ctrl = state.control || {}
	/* 11.32/11.33：城市与资源必须处于 Rail/Sea Supply 才能生产 */
	const net = grand_rail_network(state, side)
	for (const h in PP_SRC) {
		if (ctrl[h] !== side)
			continue
		const _c = (data.geography.cells || {})[h]
		if (_c && _c.nation) {
			const _n = (data.nations || []).find(n =>
				(NATION_REGIONS[n.name] || [ n.name ]).indexOf(_c.nation) !== -1)
			if (_n && nation_is_isolated(state, _n.name))
				continue
		}
		if (!pp_supply_ok(state, side, h, net))
			continue
		/* 11.71 Secure：被海运拦截的港口不算安全生产来源 */
		if (side === "AP" && sea_supply_blocked(state, h))
			continue
		const v = PP_SRC[h]
		const amt = v.city + v.resource * (side === "AX" ? 2 : 1)
		const f = grand_front_of_hex(h)
		/* 20.19：EF 未激活时，轴心 EF 来源的 PP 归 WF；激活后才单独进 EF。 */
		if (side === "AX" && f === "EF" &&
			!(state.front_active && state.front_active.EF))
			out.WF += amt
		else if (side !== "SU" && (f === "MF" || f === "NF"))
			out[home] += amt
		else if (side === "SU")
			out.EF += amt
		else
			out[f] += amt
	}
	/* 20.921：伊拉克/波斯的产值已割让给盟军（即便控制权仍为中立也要计入）。
	 * 已由盟军实际控制时上面的主循环已计过，这里跳过避免重复；
	 * 被轴心占领则不再给盟军。 */
	if (side === "AP") {
		for (const h in PP_SRC) {
			const c = (data.geography.cells || {})[h]
			if (!c || MANDATE_TRANSIT_REGIONS.indexOf(c.nation) === -1)
				continue
			const ch = (state.control || {})[h]
			if (ch !== "中立")
				continue
			/* 20.921：产值已割让，不再要求该格在盟军补给网内 */
			const v = PP_SRC[h]
			out[home] += v.city + v.resource * (side === "AX" ? 2 : 1)
		}
	}
	/* 16.2 Cooperation：合作国把战时生产交给该阵营 */
	for (const nation in (state.cooperating || {})) {
		if (state.cooperating[nation] === side)
			out[home] += nation_prod_pp(nation)
	}
	/* 18.61：Area PP 与 hex 同规则，必须有 Rail/Sea Supply 才能生产 */
	for (const name in OFF_MAP_AREAS) {
		if ((state.areas || {})[name] === side && area_supply_ok(state, name, side))
			out[home] += OFF_MAP_AREAS[name].pp + (OFF_MAP_AREAS[name].resourcePp || 0)
	}
	/* 1939 名义产值校正（用户 2026-11-08 核对）：
	 *  - AX 名义 68：耶利瓦勒矿石 2 PP 已按 Area 计入，但不计入轴心名义值；
	 *  - SU 名义 79 已由地图 + Area 得到（满战时 55 + Basic 24）。
	 * 2026-11-11 用户裁定：盟军不再额外 +12（GRAND_BASIC 季节基数已统一修正）。 */
	if (side === "AX" && (state.areas || {})["耶利瓦勒"] === "AX" &&
		area_supply_ok(state, "耶利瓦勒", "AX"))
		out[home] -= 2
	/* 16.3：AB/EB/TB/RS —— 「前置成立期间」的效果，每月按前置重算（用户 11-07 Q3） */
	if (side === "AP") {
		if (state.flags && state.flags.atlantic_barrage && ab_active(state))
			out[home] += 5
		if (state.flags && state.flags.effective_blockade && eb_active(state))
			out[home] += 5
		if (rs_active(state))
			out[home] -= 10
	}
	/* 17.2 轴心铁矿：失去瑞典铁矿 LoC → -10；Ore SeaRoute 断 → -5 */
	if (side === "AX") {
		const sg = strategic_state(state)
		if (!sg.axisOre || (state.flags && state.flags.sweden_ore_lost))
			out.WF -= 10
		else if (!sg.axisOreSea)
			out.WF -= 5
		/* TB Total Blockade：轴心 −5 PP */
		if (state.flags && state.flags.total_blockade && tb_active(state))
			out.WF -= 5
	}
	/* JI：苏联基础产能永久 −10 */
	if (is_grand(state) && side === "SU" && state.flags && state.flags.soviet_ji)
		out.EF -= 10
	/* 17.8/20.591：巴库油路若须经哈萨克斯坦，SU Basic Production -5 */
	if (is_grand(state) && side === "SU" && strategic_state(state).sovietOilViaKazakhstan)
		out.EF -= 5
	const alloc = (state.alloc && state.alloc[side]) || {}
	/* 21.46：NF 无独立战线 PP，不参与 Allocation（其花费记入 WF/EF） */
	for (const target of [ "EF", "MF" ]) {
		const amt = +alloc[target] || 0
		if (!amt)
			continue
		out[home] -= amt
		out[target] += amt
	}
	/* 20.51：苏联平时生产为满战时产能的 1/3；参战后恢复满值（20.521）。 */
	if (side === "SU" && !soviet_belligerent(state))
		out.EF = Math.floor(Math.max(0, out.EF) / 3)
	for (const f in out)
		out[f] = Math.max(0, out[f])
	return out
}

/* 17.0 战略目标（简化：只看控制/存在，不做完整 LoC） */
function strategic_state(state) {
	const ctrl = state.control || {}
	const region_any = (nation, side) => {
		for (const h in data.geography.cells) {
			const c = data.geography.cells[h]
			if (c.nation === nation && ctrl[h] === side)
				return true
		}
		return false
	}
	const region_all_axis = nation => {
		let any = false
		for (const h in data.geography.cells) {
			const c = data.geography.cells[h]
			if (c.nation !== nation || !c.nation)
				continue
			any = true
			if (ctrl[h] !== "AX")
				return false
		}
		return any
	}
	const oilSources = [ "2229", "2647", "3645" ] // Ploesti / Baku / Abadan
	const axisOil = oilSources.some(h => ctrl[h] !== "AP" && ctrl[h] !== "SU")
	const axisOre = ctrl["0425"] !== "AP" && ctrl["0425"] !== "SU" // Stockholm
	let norwayEnemy = false
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (c.nation === "挪威" && is_port_hex(h) &&
			(ctrl[h] === "AP" || ctrl[h] === "SU")) {
			norwayEnemy = true
			break
		}
	}
	let axisOreSea = axisOre && !norwayEnemy
	if (axisOreSea && [ "挪威海", "北角海", "挪威水道" ]
		.some(s => sea_control_now(state, s) === "AP"))
		axisOreSea = false
	const balkans = [ "希腊", "阿尔巴尼亚", "匈牙利", "罗马尼亚", "保加利亚", "南斯拉夫" ]
		.every(n => region_all_axis(n))
	const mareNostro = ctrl["2804"] === "AX" || ctrl["3119"] === "AX" || ctrl["3635"] === "AX"
	let sovietOil = ctrl["2647"] === "SU"
	let sovietOilViaKazakhstan = false
	if (is_grand(state) && sovietOil) {
		sovietOil = rail_network(state, "SU").has("2647")
		sovietOilViaKazakhstan = !sovietOil
	}
	return { axisOil, axisOre, axisOreSea, balkansPacified: balkans, mareNostro,
		sovietOil, sovietOilViaKazakhstan }
}

/* 17.1 / 17.8：HQ 成本修正（每 step +5，cadre 翻倍） */
function hq_cost_extra(state, side, u, cadre) {
	if ([ "HQ", "SHQ", "THQ" ].indexOf(u.type) === -1)
		return 0
	const s = strategic_state(state)
	let extra = 0
	/* 红军改革（20.53）：1939 起 20/40，S1 后 15/30，S2 后 10/20 */
	if (side === "SU") {
		const lv = (state.flags && state.flags.red_army_reforms) || 0
		const base = cadre ? [ 40, 30, 20 ][lv] : [ 20, 15, 10 ][lv]
		const std = cadre ? 20 : 10
		extra += base - std
	}
	if (side === "AX" && !s.axisOil)
		extra += cadre ? 10 : 5
	if (side === "SU" && !s.sovietOil)
		extra += cadre ? 10 : 5
	return extra
}

/* 11.9 / 21.3：MF/NF Extreme Costs（×1.5；MF 未激活前 ×2） */
/* 21.462：NF 单位按 Extreme Cost（约 +50%）；Scandinavian 单位免（正常价）。 */
function extreme_mult(state, grid, u) {
	if (!grid)
		return 1
	const f = grand_front_of_hex(grid)
	if (f !== "MF" && f !== "NF")
		return 1
	if (u && NF_RESIDENT_NATIONS.indexOf(u.nation) !== -1)
		return 1
	if (f === "MF" && !(state.front_active && state.front_active.MF))
		return 2
	return 1.5
}

function major_port_near(state, grid) {
	const check = h => {
		const c = (data.geography.cells || {})[h]
		return !!(c && (c.terrain || []).includes("大港口"))
	}
	if (check(grid))
		return true
	return (hex_neighbors(grid) || []).some(check)
}

/* 11.73 HQ Costs：只用于「HQ 加价」的补给来源判定，不改动补给本身。
 * 用户 2026-11-02 口径：
 *  - Road/BH 用正文 +10/step（cadre +20），不再叠加 Sea 的 +5；
 *  - BH 中的 HQ 按 11.733 +10（合计 20），不再乘 11.71 的 ×2；
 *  - 英美大陆 HQ 的 +5 与 11.731 Sea +5 是同一条，只加一次；
 *  - 判定顺序从加价最少者开始：rail(0) → sea(+5) → road(+10) → bh(+10)；
 *    但 BH 格的实际补给源就是 BH，故 BH 在 rail 之后、sea 之前判定（Q2 的 20）。 */
function rail_origin_sources_for_cost(state, side) {
	const ctrl = state.control || {}
	const out = new Set()
	if (side === "AX" && ctrl["1321"] === "AX")
		out.add("1321")
	if (side === "AP" && ctrl["1013"] === "AP")
		out.add("1013")
	if (side === "SU")
		for (const h of ULTIMATE_SUPPLY.SU || [])
			if (ctrl[h] === side)
				out.add(h)
	for (const name in OFF_MAP_AREAS) {
		if ((state.areas || {})[name] !== side || !area_connected(state, name))
			continue
		for (const h of area_map_links(name))
			if (ctrl[h] === side)
				out.add(h)
	}
	return out
}

function sea_port_source(state, side, h, railNet) {
	if (!is_port_hex(h) || (state.control || {})[h] !== side)
		return false
	if (railNet.has(h) || sea_supply_blocked(state, h))
		return false
	return true
}

/* 11.731 豁免：位于/相邻友方大港口（或 MF 小港口）且为 secure sea supply。 */
function secure_major_port_near(state, side, grid) {
	const check = h => {
		const c = (data.geography.cells || {})[h]
		if (!c || (state.control || {})[h] !== side)
			return false
		if (!(c.terrain || []).includes("大港口"))
			return false
		return !sea_supply_blocked(state, h)
	}
	if (check(grid))
		return true
	if ((hex_neighbors(grid) || []).some(check))
		return true
	return grand_front_of_hex(grid) === "MF" && is_port_hex(grid) &&
		(state.control || {})[grid] === side
}

function supply_cost_kind(state, side, grid, u) {
	if (!grid || !on_map(grid))
		return "rail"
	const roadNet = () => grand_road_network(state, side)
	/* 10.4：补给线最长 2 格。2026-11-13：判定只沿陆地边（不能跨「海洋/湖泊」）。 */
	const landEdge = (a, b) => !edge_has(a, b, "海洋/湖泊")
	const within2 = test => {
		if (test(grid))
			return true
		for (const n of hex_neighbors(grid) || []) {
			if (!landEdge(grid, n))
				continue
			if (test(n))
				return true
			for (const m of hex_neighbors(n) || []) {
				if (!landEdge(n, m))
					continue
				if (test(m))
					return true
			}
		}
		return false
	}
	const railNet = grand_rail_network_from(state, side,
		rail_origin_sources_for_cost(state, side))
	/* 加价最少者优先：rail(0) → sea(+5) → BH/road(+10) */
	if (within2(h => railNet.has(h)))
		return "rail"
	/* 11.81 侧栏：法国 HQ 在 1939 由巴黎内陆补给（不是海路），不按 Sea 加价；
	 * 只有转成自由法国（FF，按伦敦补给）后才适用 Sea。20.492 的转化单位
	 * 按英美军处理，故不享此例外。 */
	if (u && u.nation === "FR" && !is_ffc(state, u) &&
		(state.control || {})["1514"] === "AP") {
		const frNet = grand_rail_network_from(state, "AP", new Set([ "1514" ]))
		if (within2(h => frNet.has(h)))
			return "rail"
	}
	/* 11.731 Sea：11.81 侧栏的英美大陆 HQ，或 2 格内有海供港口 */
	if (u && side === "AP" && [ "BR", "US" ].indexOf(u.nation) !== -1 &&
		[ "WF", "MF", "NF" ].indexOf(grand_front_of_hex(grid)) !== -1 &&
		((data.geography.cells || {})[grid] || {}).nation !== "英国")
		return "sea"
	/* 20.492/20.494：转化出的自由法国 HQ 按英美军付 11.731 海外补给 +5 */
	if (u && side === "AP" && is_ffc(state, u) &&
		[ "WF", "MF", "NF" ].indexOf(grand_front_of_hex(grid)) !== -1 &&
		((data.geography.cells || {})[grid] || {}).nation !== "英国")
		return "sea"
	if (within2(h => sea_port_source(state, side, h, railNet)))
		return "sea"
	/* 11.733 BH（与 11.732 同为 +10） */
	if (within2(h => bh_at(state, h, side)))
		return "bh"
	/* 11.732 Road */
	if (within2(h => roadNet().has(h)))
		return "road"
	return "rail"
}

function unit_cost_total(state, side, u, grid, cadre) {
	let base = cadre ? rebuild_cost_of(u, side, state) : restore_cost_of(u, side, state)
	if (base == null)
		return null
	/* 14.6：Grounded 伞兵的重建/恢复成本减半 */
	if (u.type === "伞兵" && para_is_grounded(state, u))
		base = Math.ceil(base / 2)
	let extra = hq_cost_extra(state, side, u, cadre)
	/* 13.31 战略轰炸：W'43 起轴心西线 HQ 成本 +5/step（cadre +10） */
	if (side === "AX" && grid && grand_front_of_hex(grid) === "WF" &&
		at_least_ym(grand_year_month(state), 1943, 12))
		extra += cadre ? 10 : 5
	/* 12.45 第一次 EF 冬季：Axis EF HQ 15 PP/step（cadre 30） */
	if (side === "AX" && grid && grand_front_of_hex(grid) === "EF" &&
		first_ef_winter(state) && (u.type === "HQ" || u.type === "SHQ"))
		extra += cadre ? 10 : 5
	/* 11.731/11.732/11.733：HQ 按补给来源加价（Q1：Road/BH=+10，不再叠 Sea）
	 * 只在 1939 全战役启用；巴巴罗萨等旧剧本沿用原成本表。 */
	if (is_grand(state) && (u.type === "HQ" || u.type === "SHQ") && grid) {
		const kind = supply_cost_kind(state, side, grid, u)
		if (kind === "sea") {
			if (!secure_major_port_near(state, side, grid))
				extra += cadre ? 10 : 5
		} else if (kind === "road" || kind === "bh") {
			extra += cadre ? 20 : 10
		}
	}
	/* 11.7 + 11.71（用户 2026-11-04 口径）：盟军在尚未激活的 MF 内**补充兵力**时，
	 * 在「已经是 Extreme 的 MF 价」之上再翻一倍。
	 * （MF 未激活的 Extreme ×2 由 extreme_mult 给出，故补充兵合计 ×4。） */
	const mf_pre = !cadre && side === "AP" && !!grid &&
		grand_front_of_hex(grid) === "MF" &&
		!(state.front_active && state.front_active.MF)
	const areaCostName = area_of_grid(grid)
	const engagedArea = !!areaCostName && area_engaged(state, areaCostName)
	/* 11.71：BH Supply 的补充兵成本加倍；11.733 的 HQ 已按 +10 计入 extra，
	 * 不再乘 2（Q2：合计 20）。 */
	const bh = !!grid && bh_at(state, grid, side)
	const bhDouble = bh && !(is_grand(state) && (u.type === "HQ" || u.type === "SHQ"))
	/* 2026-11-04 第二条口径：BH / 交战 Area 的 ×2 与 Extreme 叠乘，不再取其一。 */
	const mult = extreme_mult(state, grid, u) * (mf_pre ? 2 : 1) *
		((engagedArea || bhDouble) ? 2 : 1)
	return Math.ceil((base + extra) * mult)
}

function grand_monthly_pp(state, side) {
	const inc = grand_front_income(state, side)
	return inc.WF + inc.EF + inc.MF + inc.NF
}

/* 11.5 Allocation：EF 以 10 PP、MF 以 5 PP 为块；初始上限 EF40 / MF15。
 * 只允许把 PP 从本土 WF 拨给已激活的战线；SU 不做 Allocation。 */
function alloc_step_of(target) {
	return target === "EF" ? 10 : 5
}

function alloc_cap_of(state, side, target) {
	return target === "EF" ? 40 : 15
}

function alloc_args(state, side) {
	if (side === "SU")
		return []
	const out = []
	const fp = state.front_pp && state.front_pp[side]
	const al = state.alloc && state.alloc[side]
	if (!fp || !al)
		return out
	for (const target of [ "EF", "MF" ]) {
		if (!(state.front_active && state.front_active[target]))
			continue
		const step = alloc_step_of(target)
		const cur = al[target] || 0
		if (cur + step <= alloc_cap_of(state, side, target) && (fp.WF || 0) >= step)
			out.push(target + "+" + step)
		if (cur >= step && (fp[target] || 0) >= step)
			out.push(target + "-" + step)
	}
	return out
}

/* 11.6 Transfer：每次从 WF/MF 向 EF 转移 10 PP，下个月到达 5 PP。
 * AP 的到达量另有海运损失骰（1d6，最多 5）。 */
function soviet_transfer_route(state) {
	/* 11.62：盟军经 Arctic（Murmansk）或 Persia（Teheran）向苏联转移 PP。 */
	if ((state.areas || {})["摩尔曼斯克"] === "AP" &&
		((state.areas || {})["西伯利亚"] === "SU" ||
			(state.control || {})["1013"] === "AP"))
		return "arctic"
	if ((state.control || {})["3047"] === "AP")
		return "persia"
	return null
}

function transfer_args(state, side) {
	if (side === "SU" || !state.front_pp || !state.front_pp[side])
		return []
	const out = []
	const fp = state.front_pp[side]
	/* 21.46：NF 没有独立战线 PP，不作为 Transfer 的来源或目标 */
	const fronts = [ "WF", "EF", "MF" ]
	for (const from of fronts) {
		if (!(state.front_active && state.front_active[from]) || (fp[from] || 0) < 10)
			continue
		/* 11.61：每个前线每生产阶段只能发起一次 Transfer */
		if ((state.transfers || []).some(t => t.side === side && t.from === from))
			continue
		for (const to of fronts) {
			if (to === from || !(state.front_active && state.front_active[to]))
				continue
			out.push(from + ">" + to)
		}
		if (side === "AP" && from === "WF" && soviet_transfer_route(state))
			out.push("WF>SU")
	}
	return out
}

function process_transfers(state) {
	if (state.engine !== "grand" || !state.transfers)
		return
	const keep = []
	for (const tr of state.transfers) {
		if (tr.due > state.date_idx) {
			keep.push(tr)
			continue
		}
		let amt = tr.amount
		if (amt == null)
			amt = Math.min(5, rng_d6(state))
		if (tr.to === "SU") {
			state.front_pp = state.front_pp || {}
			state.front_pp.SU = state.front_pp.SU || { WF: 0, EF: 0, MF: 0, NF: 0 }
			state.front_pp.SU.EF = (state.front_pp.SU.EF || 0) + amt
			state.pp.SU = (state.pp.SU || 0) + amt
		} else {
			const fp = state.front_pp && state.front_pp[tr.side]
			if (fp)
				fp[tr.to] = (fp[tr.to] || 0) + amt
		}
		state.log.push(">" + side_label(tr.side) + " 的 " + tr.from + "→" +
			tr.to + (tr.via ? "（" + tr.via + "）" : "") + " 转移到达 " + amt + " PP")
	}
	state.transfers = keep
}

/* 11.84 自愿解散的候选（2026-11-11 用户口径：不再一次性铺满「解散」按钮，
 * 改为先点选单位、再出现单个按钮）。 */
const DISBAND_EXEMPT_NATIONS = [ "PL", "RO", "HU", "BU", "YU", "GR", "BE", "HO", "DK", "NW", "SW", "FI" ]
function disband_candidates(state, side) {
	return state.units.filter(us => {
		const u = UNITS_BY_ID[us.id]
		if (!u || !on_map(us.grid) || side_of_unit(u) !== side)
			return false
		/* 2026-11-15：HQ/SHQ/THQ 不能「自愿解散」；生产阶段点它们应是补充兵力 */
		if ([ "HQ", "SHQ", "THQ" ].indexOf(u.type) !== -1)
			return false
		return DISBAND_EXEMPT_NATIONS.indexOf(u.nation) === -1
	}).map(us => us.id)
}

/* 21.372 / 21.442：Desert / Arctic Maintenance。
 * 简化：MF/NF 的 Alien 每月各 5 PP，从该战线 PP 扣除；不足则解散该单位。 */
/* 21.442：Arctic Maintenance 只对「NF Alien」征收；北欧本国单位免。
 * 数据里挪威的国籍代码是 NW（不是 NO），此前写成 NO 导致挪威卫戍被扣维护费。 */
const NF_RESIDENT_NATIONS = [ "FI", "SW", "NW", "DK" ]

function apply_maintenance(state) {
	if (state.engine !== "grand")
		return
	const fp = state.front_pp
	if (!fp)
		return
	for (const side of [ "AX", "AP", "SU" ]) {
		if (!fp[side])
			continue
		for (const us of state.units) {
			if (!on_map(us.grid))
				continue
			const u = UNITS_BY_ID[us.id]
			if (!u || side_of_unit(u) !== side)
				continue
			const front = grand_front_of_hex(us.grid)
			if (front !== "MF" && front !== "NF")
				continue
			if (!(state.front_active && state.front_active[front]))
				continue
			if (front === "MF" && mf_desert_control(state, side))
				continue
			if (front === "MF" && mf_maintenance_exempt(state, u))
				continue
			if (front === "NF" && NF_RESIDENT_NATIONS.indexOf(u.nation) !== -1)
				continue
			const pool = fp[side]
			if ((pool[front] || 0) >= 5) {
				pool[front] -= 5
				state.log.push(">" + u.name + " 维护费 -5 " + front + " PP")
				continue
			}
			/* 该战线 PP 不足时先从本土 WF 垫付，仍不足才解散 */
			if ((pool.WF || 0) >= 5) {
				pool.WF -= 5
				state.log.push(">" + u.name + " 维护费 -5 WF PP（" + front + " 不足）")
				continue
			}
			eliminate_unit(state, us)
			if (on_map(us.grid)) {
				const pan = data.panel_cells_by_name["AP阵亡格1"]
				if (pan)
					us.grid = String(pan.id)
			}
			state.log.push(">" + u.name + " 无法支付 " + front + " 维护费，解散")
		}
	}
}

/* ---- 胜利判定（19.0 简化版）---- */
function grand_year_month(state) {
	const ds = date_base(state)
	const idx = state.date_idx || 0
	const m0 = (ds.month - 1) + Math.floor(idx / 2)
	return { year: ds.year + Math.floor(m0 / 12), month: m0 % 12 + 1 }
}

function ym_key(ym) {
	return ym.year + "-" + (ym.month < 10 ? "0" : "") + ym.month
}

function current_ym_key(state) {
	return ym_key(grand_year_month(state))
}

function before_year_month(ym, y, m) {
	return ym.year < y || (ym.year === y && ym.month <= m)
}

function end_grand_game(state, result, message) {
	if (state.phase === "game_over")
		return state
	state.phase = "game_over"
	state.active = null
	state.turn_side = null
	state.result = result
	state.victory = message
	state.log.push("", message)
	return state
}

/* ---- 政治阶段（16.7 简化版）----
 * 战败：首都敌控 + 该国已无在场单位。
 * 征服：战败国全部领土转归征服方（16.92 简化，不做逐格延迟）。 */
function surrender_nation(state, nation, sideCode, reason, opts) {
	if (state.defeated && state.defeated[nation])
		return
	const code = CODE_BY_NATION[nation]
	if (!code)
		return
	state.defeated = state.defeated || {}
	state.defeated[nation] = true
	state.nation_status[nation] = "defeated"
	if (nation === "意大利") {
		state.flags = state.flags || {}
		state.flags.italy_defeated = true
	}
	/* 被轴心击败的国家进入 exploited 候选，满一个完整冬季后才真正 exploited */
	if (sideCode === "AX" && [ "法国", "南斯拉夫", "希腊", "挪威" ].indexOf(nation) !== -1) {
		const ym = grand_year_month(state)
		state.exploited_pending = state.exploited_pending || {}
		state.exploited_pending[nation] = ym.year * 12 + (ym.month - 1)
	}
	for (const r of (NATION_REGIONS[nation] || [ nation ]))
		state.nation_status[r] = "defeated"
	/* 20.492/20.49：停战被拒 → 存活法军全部转「自由法国（转化）」，留在场上。
	 * 这类单位之后被消灭不得重建（20.492/20.495），且不再享有法国特例。 */
	if (opts && opts.convertFF && code === "FR") {
		state.ffc_ids = state.ffc_ids || {}
		for (const us of state.units) {
			if (!on_map(us.grid))
				continue
			if ((UNITS_BY_ID[us.id] || {}).nation !== code || us.volunteer)
				continue
			us.ff = "conv"
			state.ffc_ids[String(us.id)] = true
		}
		state.log.push(">20.492：存活法军全部转为自由法国（转化）")
	} else
	/* 16.84 Defection：先判定 1 个单位倒戈（换成 1 cv 志愿军），其余再消灭。
	 * 停战（16.72）不是 16.84 投降，调用方以 opts.defection=false 关闭倒戈。 */
	if (!opts || opts.defection !== false)
		defection_volunteer(state, nation, code, sideCode)
	/* 投降国残余部队全部送阵亡区（16.84 倒戈的志愿军算子除外）；
	 * 20.492 转化路径不动这些单位（它们已留在场上）。 */
	for (const us of (opts && opts.convertFF) ? [] : state.units)
		if (on_map(us.grid) && (UNITS_BY_ID[us.id] || {}).nation === code &&
			!us.volunteer) {
			eliminate_unit(state, us)
			/* AP 小国没有阵亡区规则：统一送入 AP 阵亡格1 */
			if (on_map(us.grid)) {
				const pan = data.panel_cells_by_name["AP阵亡格1"]
				if (pan) {
					us.grid = String(pan.id)
					if (state.revealed && state.revealed[us.id])
						delete state.revealed[us.id]
				}
			}
		}
	/* 16.84：投降时「领土控制权不变」，直到后续政治阶段的 Conquest（16.92）
	 * 才转归征服者；停战（16.72，如 FA/VF 事件）仍立即移交。 */
	if (opts && opts.deferConquest) {
		state.conquest_pending = state.conquest_pending || {}
		state.conquest_pending[nation] = { side: sideCode, turn: state.turn || 0 }
		state.log.push(">" + nation + (reason || " 投降") + "；领土控制权暂不变更")
		return
	}
	for (const h of nation_hexes(nation))
		if ((state.control || {})[h] !== sideCode)
			state.control[h] = sideCode
	state.log.push(">" + nation + (reason || " 投降") + "；" +
		side_label(sideCode) + " 接管其领土")
}

/* 16.721 Withdrawal：接受停战后，提议方留在停战国境内的部队必须立即撤出
 * （撤到相邻的、停战国境外的友方控制空格）；无法撤离者被消灭。 */
function armistice_withdraw(state, nation, offererSide) {
	const hexes = nation_hexes(nation)
	for (const us of state.units.slice()) {
		if (!on_map(us.grid) || hexes.indexOf(us.grid) === -1)
			continue
		if (side_of_unit(UNITS_BY_ID[us.id]) !== offererSide)
			continue
		const dest = hex_neighbors(us.grid).find(n =>
			hexes.indexOf(n) === -1 && playable_has(state, n) &&
			(state.control || {})[n] === offererSide &&
			!state.units.some(x => x.grid === n))
		const u = UNITS_BY_ID[us.id]
		if (dest) {
			us.grid = dest
			us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
			state.log.push(">" + u.name + " 撤出" + nation + "（16.721）")
			continue
		}
		state.log.push(">" + u.name + " 无法撤出" + nation + "，被消灭（16.721）")
		eliminate_unit(state, us)
	}
}

/* 16.92 Conquest：战败之后的政治阶段，只要征服者在 conquered 国有部队、
 * 且对方阵营在该国无部队，该国全部本土 hex 即转归征服者。
 * 本函数只在每次政治阶段开始时调用，因此此前的投降必定是「更早的政治阶段」。 */
function process_conquest(state) {
	const pend = state.conquest_pending || {}
	state.conquered = state.conquered || {}
	for (const nation in pend) {
		if (state.conquered[nation])
			continue
		const p = pend[nation]
		/* 战败的同一个回合内不能被征服：必须在此后的政治阶段才结算 */
		if (!((state.turn || 0) > (p.turn || 0)))
			continue
		const hexes = nation_hexes(nation)
		const inNation = us => on_map(us.grid) && hexes.indexOf(us.grid) !== -1
		const mine = state.units.some(us => inNation(us) &&
			side_of_unit(UNITS_BY_ID[us.id]) === p.side)
		if (!mine)
			continue
		const enemies = enemies_of(p.side)
		const theirs = state.units.some(us => inNation(us) &&
			enemies.indexOf(side_of_unit(UNITS_BY_ID[us.id])) !== -1)
		if (theirs)
			continue
		for (const h of hexes)
			state.control[h] = p.side
		state.conquered[nation] = true
		state.log.push(">" + nation + " 被" + side_label(p.side) + "征服")
	}
}

/* 16.71：只有下列国家会进入「士气崩溃」状态。波兰等盟军小国不在其中，
 * 它们只会按 16.8/16.9 的普通投降/战败规则处理。 */
const DEMORALIZABLE_NATIONS = new Set([
	"法国", "挪威", "意大利", "维希", "西班牙", "葡萄牙",
	"芬兰", "罗马尼亚", "匈牙利", "保加利亚",
])

/* 士气崩溃（16.71）：意大利在失去利比亚/西西里/撒丁/阿尔巴尼亚或罗马时崩溃；
 * 维希在盟军控制利比亚或第二战场后崩溃；轴心卫星国首都失守即崩溃。 */
function is_demoralized(state, nation, enemySide) {
	if (!DEMORALIZABLE_NATIONS.has(nation))
		return false
	const ctrl = state.control || {}
	const anyEnemy = regions => regions.some(r => {
		for (const h in data.geography.cells) {
			const c = data.geography.cells[h]
			if (c.nation === r && (ctrl[h] === enemySide || ctrl[h] === "SU"))
				return true
		}
		return false
	})
	if (nation === "意大利") {
		if (anyEnemy([ "利比亚", "西西里岛", "撒丁岛", "阿尔巴尼亚" ]))
			return true
		for (const h in data.geography.cells) {
			const c = data.geography.cells[h]
			if (c.nation !== "意大利" || !c.city)
				continue
			if (c.city.some(x => x.size === "大城市") &&
				(ctrl[h] === enemySide || ctrl[h] === "SU"))
				return true
		}
		return false
	}
	if (nation === "法国") {
		/* 20.44：波兰已战败，且轴心控制法国/比利时大城市或马奇诺要塞 hex */
		if (!(state.defeated && state.defeated["波兰"]))
			return false
		for (const h in data.geography.cells) {
			const c = data.geography.cells[h]
			if (ctrl[h] !== "AX")
				continue
			const frRegions = NATION_REGIONS["法国"] || [ "法国" ]
			if ((frRegions.indexOf(c.nation) !== -1 || c.nation === "比利时") &&
				(is_big_city_hex(h) || is_fortress_hex(h)))
				return true
		}
		return false
	}
	if (nation === "维希")
		return !!state.flags.second_front || anyEnemy([ "利比亚" ])
	/* 20.74/20.75：西班牙/葡萄牙由 DE 2F 导致士气崩溃。 */
	if (nation === "西班牙" || nation === "葡萄牙")
		return !!(state.flags && state.flags.second_front)
	if (nation === "挪威")
		return !!(state.flags && state.flags.norway_np)
	const cap = CAPITAL_HEX_OF_NATION.get(nation)
	return !!cap && ctrl[cap] === enemySide
}

/* 20.45 Allied Solidarity：BEF Commitment = 在法国/比利时境内的英军单位数；
 * 位于比利时或轴心控制的法国 hex（或与之相邻）者计双倍。 */
function bef_commitment(state) {
	const inArea = h => {
		const c = data.geography.cells[h]
		return !!c && (c.nation === "法国" || c.nation === "比利时")
	}
	let n = 0
	for (const us of state.units) {
		const u = UNITS_BY_ID[us.id]
		if (!u || u.nation !== "BR" || !on_map(us.grid) || !inArea(us.grid))
			continue
		if ([ "HQ", "SHQ", "THQ" ].indexOf(u.type) !== -1)
			continue
		const c = data.geography.cells[us.grid]
		const ctrl = state.control || {}
		let w = 1
		if (c.nation === "比利时" || (c.nation === "法国" && ctrl[us.grid] === "AX"))
			w = 2
		else if (hex_neighbors(us.grid).some(h => inArea(h) &&
			(((data.geography.cells[h] || {}).nation === "比利时") || ctrl[h] === "AX")))
			w = 2
		n += w
	}
	return n
}

/* 20.45：法国士气崩溃后，同盟政治阶段掷骰；掷点 >= BEF Commitment 即失败。
 * 第 1 次失败 → 贝当政权；第 2 次失败 → 下次同盟政治必须提议法国停战。 */
function check_solidarity(state) {
	if (!state.demoralized || !state.demoralized["法国"])
		return
	if (state.defeated && state.defeated["法国"])
		return
	const fl = state.flags = state.flags || {}
	fl.solidarity_fails = fl.solidarity_fails || 0
	const commit = bef_commitment(state)
	const roll = rng_d6(state)
	state.log.push(">同盟 Solidarity 判定：掷 " + roll + " / BEF Commitment " + commit)
	if (roll < commit)
		return
	fl.solidarity_fails++
	if (fl.solidarity_fails === 1) {
		fl.petain = true
		state.log.push(">Solidarity 失败（第 1 次）：贝当政权接管法国")
	} else {
		fl.armistice_forced = true
		state.log.push(">Solidarity 失败（第 2 次）：同盟下次政治必须提议法国停战")
	}
}

/* 16.73 Exploitation：被轴心击败后满一个完整冬季（12 月–次年 5 月）才算。 */
function update_exploitation(state) {
	const pend = state.exploited_pending || {}
	if (!Object.keys(pend).length)
		return
	const ym = grand_year_month(state)
	const mi = ym.year * 12 + (ym.month - 1)
	state.exploited = state.exploited || {}
	for (const nation in pend) {
		if (state.exploited[nation])
			continue
		const d = pend[nation]
		/* 击败之后的第一个 12 月（击败当月为 12 月时取次年） */
		const decYear = (d % 12) >= 11 ? Math.floor(d / 12) + 1 : Math.floor(d / 12)
		const winterEnd = decYear * 12 + 16
		if (mi > winterEnd) {
			state.exploited[nation] = true
			state.log.push(">" + nation + " 被轴心击败满一个冬季（Exploited）")
		}
	}
}

function war_weariness(state, nation) {
	const code = CODE_BY_NATION[nation]
	/* 16.81 海上卫星国（意大利/西班牙/维希/挪威）：敌方控制的港口，
	 * 大港口按 2 计；16.82 陆上卫星国：敌方控制的 national hex 数。 */
	const MARITIME = [ "意大利", "西班牙", "维希", "挪威" ].indexOf(nation) !== -1
	const regions = (nation === "意大利")
		? [ "意大利", "利比亚", "西西里岛", "撒丁岛", "阿尔巴尼亚" ]
		: (NATION_REGIONS[nation] || [ nation ])
	let ww = 0
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (!c.nation || regions.indexOf(c.nation) === -1)
			continue
		const st = (state.control || {})[h]
		if (st !== "AP" && st !== "SU")
			continue
		if (MARITIME) {
			if (!is_port_hex(h))
				continue
			ww += (c.terrain || []).indexOf("大港口") !== -1 ? 2 : 1
		} else
			ww += 1
	}
	/* 已消灭的单位 */
	for (const us of state.units)
		if (!on_map(us.grid) && (UNITS_BY_ID[us.id] || {}).nation === code)
			ww++
	/* 断补单位（11.71：无 Secure Supply 即视为断补） */
	for (const us of state.units)
		if (on_map(us.grid) && (UNITS_BY_ID[us.id] || {}).nation === code &&
			is_out_of_supply(state, us))
			ww++
	return Math.min(6, ww)
}

/* 16.73 起义：被轴心击败的国家，在盟军/苏军控制其本土 hex 时出现抵抗军
 * （1 cv、不补给；16.732：Tito 只能出现在南斯拉夫山地格，第二战场后 2 cv）。
 * 抵抗军只限本土活动（us.volunteer.home = true）。 */
function place_volunteer(state, nation, id) {
	const u = UNITS_BY_ID[id]
	if (!u)
		return false
	state.revolted = state.revolted || {}
	let us = state.units.find(x => x.id === id)
	if (us && on_map(us.grid))
		return false
	if (!us) {
		us = { id, grid: "", level: 1, entry: 0 }
		state.units.push(us)
	}
	const regions = NATION_REGIONS[nation] || [ nation ]
	const mountain = id === "267" /* 16.732：Tito 只能出现在南斯拉夫山地格 */
	/* 16.731 注：Maqui 可出现在被占领的法国，不能出现在维希 */
	const vichyRegions = (nation === "法国" && state.flags && state.flags.vichy_created)
		? (NATION_REGIONS["维希"] || []) : []
	const zoc = zoc_of(state, "AX")
	let hex = null
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (!c.nation || regions.indexOf(c.nation) === -1)
			continue
		if (vichyRegions.indexOf(c.nation) !== -1)
			continue
		if (mountain && (c.terrain || []).indexOf("山地") === -1)
			continue
		if ((state.control || {})[h] === "AX" || zoc.has(h))
			continue
		if (state.units.some(x => x.grid === h &&
			side_of_unit(UNITS_BY_ID[x.id]) === "AX"))
			continue
		hex = h
		break
	}
	if (!hex) {
		if (!us.grid)
			state.units = state.units.filter(x => x !== us)
		return false
	}
	us.grid = hex
	us.level = id === "267" && state.second_front ? 2 : 1
	us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
	us.volunteer = { nation, home: true }
	state.revolted[nation] = true
	state.log.push(">" + nation + " 起义：" + UNITS_BY_ID[id].name + " 在 " +
		hex_name(hex) + " 出现（1 cv，不补给）")
	return true
}

/* 16.84 Defection：投降国 1 个单位（不在德/外国轴心单位或 ZOC 格）被 1 cv
 * 志愿军取代；其余本国单位照常消灭。返回是否已有单位倒戈。 */
function defection_volunteer(state, nation, code, sideCode) {
	const vid = VOLUNTEER_OF_NATION[nation]
	if (!vid)
		return false
	const delay = VOLUNTEER_DELAYED[nation]
	if (delay) {
		state.volunteer_pending = state.volunteer_pending || {}
		if (!state.volunteer_pending[nation]) {
			state.volunteer_pending[nation] = { id: delay.id, hex: delay.hex }
			state.log.push(">16.84：" + nation + " 志愿军 " +
				UNITS_BY_ID[delay.id].name + " 将在下次生产阶段到达 " +
				hex_name(delay.hex))
		}
		return true
	}
	const zoc = zoc_of(state, "AX")
	const cands = state.units.filter(us => {
		if (!on_map(us.grid))
			return false
		const u = UNITS_BY_ID[us.id] || {}
		if (u.nation !== code)
			return false
		if (zoc.has(us.grid))
			return false
		return !state.units.some(x => x !== us && x.grid === us.grid &&
			(UNITS_BY_ID[x.id] || {}).nation !== code &&
			side_of_unit(UNITS_BY_ID[x.id]) === "AX")
	})
	if (!cands.length) {
		/* 16.84 注：没有单位可倒戈时，志愿军可在下次生产于首都建造 */
		state.volunteer_build = state.volunteer_build || {}
		state.volunteer_build[nation] = vid
		state.log.push(">16.84：" + nation +
			" 无单位可倒戈，志愿军可在下次生产于首都建造")
		return false
	}
	cands.sort((a, b) => (b.level || 0) - (a.level || 0) || (a.entry || 0) - (b.entry || 0))
	const cand = cands[0]
	const hex = cand.grid
	state.units = state.units.filter(x => x !== cand)
	const u = UNITS_BY_ID[vid]
	const entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
	/* 志愿军算子可能已在阵亡区/待部署区（同一 id 只允许一条记录） */
	const existing = state.units.find(x => x.id === vid)
	if (existing) {
		existing.grid = hex
		existing.level = 1
		existing.entry = entry
		existing.volunteer = { nation, home: "adjacent" }
		delete existing.eliminated
	} else
		state.units.push({
			id: vid, grid: hex, level: 1, entry,
			volunteer: { nation, home: "adjacent" },
		})
	state.log.push(">16.84 倒戈：" + u.name + " 在 " + hex_name(hex) +
		" 出现（1 cv，限本土及相邻格）")
	return true
}

/* 16.84 注：志愿军在下次生产阶段到达指定格（维希 → 阿尔及尔）。 */
function arrive_pending_volunteers(state) {
	const pend = state.volunteer_pending || {}
	state.volunteer_pending = pend
	for (const nation in pend) {
		const p = pend[nation]
		if (!p || p.done)
			continue
		const u = UNITS_BY_ID[p.id]
		if (!u)
			continue
		const existing = state.units.find(x => x.id === p.id)
		if (existing && on_map(existing.grid)) {
			p.done = true
			continue
		}
		const blocked = h => state.units.some(x => x.grid === h &&
			side_of_unit(UNITS_BY_ID[x.id]) === "AX")
		let hex = p.hex
		if (!hex || blocked(hex))
			hex = nation_hexes(nation).find(h => !blocked(h) &&
				!state.units.some(x => x.grid === h)) || ""
		if (!hex)
			continue
		if (existing)
			existing.grid = hex
		else
			state.units.push({ id: p.id, grid: hex, level: 1, entry: 0 })
		const us = state.units.find(x => x.id === p.id)
		us.level = 1
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
		us.volunteer = { nation, home: "adjacent" }
		p.done = true
		state.log.push(">16.84：" + u.name + " 在 " + hex_name(hex) + " 到达（志愿军）")
	}
}

/* 16.84 注：投降时没有单位可倒戈 → 志愿军可在「今后任一生产阶段」于该国
 * 首都建造（2026-10-31 用户定义：按既有重建价格 = cadre 价）。 */
function volunteer_build_targets(state, side) {
	const out = []
	const vb = state.volunteer_build || {}
	for (const nation in vb) {
		const id = vb[nation]
		const u = UNITS_BY_ID[id]
		if (!u || side_of_unit(u) !== side)
			continue
		if (state.units.some(us => us.id === id && on_map(us.grid)))
			continue
		const cap = CAPITAL_HEX_OF_NATION.get(nation)
		if (!cap)
			continue
		if ((state.control || {})[cap] !== side)
			continue
		if (is_engagement_hex(state, cap))
			continue
		if (!pp_supply_ok(state, side, cap, rail_network(state, side)))
			continue
		if (rebuild_slot_left(state, cap) <= 0)
			continue
		const cost = unit_cost_total(state, side, u, cap, true)
		if (cost == null || cost > unit_pp_available(state, side, u))
			continue
		out.push(id)
	}
	return out
}

/* 16.84/16.73：志愿军只能在「本国本土（+ 相邻格）」活动。 */
function volunteer_may_enter(state, us, h) {
	const v = us && us.volunteer
	if (!v)
		return true
	const regions = NATION_REGIONS[v.nation] || [ v.nation ]
	const cell = (data.geography.cells || {})[h]
	if (cell && cell.nation && regions.indexOf(cell.nation) !== -1)
		return true
	if (v.home === "adjacent")
		for (const n of hex_neighbors(h)) {
			const c2 = (data.geography.cells || {})[n]
			if (c2 && c2.nation && regions.indexOf(c2.nation) !== -1)
				return true
		}
	return false
}

/* ---- 16.732 铁托（Tito）----
 * "Tito functions as an Allied mountain unit, subject to all normal rules,
 *  except for the following special abilities within Yugoslavia only"。 */
const TITO_ID = "267"
/* NATION_REGIONS 在本文件后段定义，这里用取值函数避免 TDZ */
function yu_regions() {
	return NATION_REGIONS["南斯拉夫"] || [ "南斯拉夫" ]
}

function tito_in_yugoslavia(h) {
	const c = (data.geography.cells || {})[h]
	return /^\d{4}$/.test(String(h)) && !!c && !!c.nation &&
		yu_regions().indexOf(c.nation) !== -1
}

/* • 免疫断补损耗（断补时仍无 ZOC、仍不能建造——这两点由既有规则保证：ZOC
 *   只由有补给的单位投射；重建要求目标格在补给网内）。 */
function tito_attrition_exempt(state, us) {
	return String(us.id) === TITO_ID && tito_in_yugoslavia(us.grid)
}

/* • 可退入「南斯拉夫境内、无单位、山地」的格，无视轴心 ZOC。 */
function tito_mountain_retreat(state, us, h) {
	if (String(us.id) !== TITO_ID)
		return false
	if (!tito_in_yugoslavia(h))
		return false
	const c = data.geography.cells[h]
	if (((c || {}).terrain || []).indexOf("山地") === -1)
		return false
	return !state.units.some(x => x.grid === h)
}

/* • 自愿解散（11.84）后，在「开始时间比解散晚 3 个月以上」的季节复出。
 *   季节 = 夏季（6–11 月）/ 冬季（12–5 月），开始月为 6 月与 12 月。 */
function tito_return_month(state) {
	const ym = grand_year_month(state)
	const cur = ym.year * 12 + (ym.month - 1)
	let m = ym.year * 12 + (ym.month <= 6 ? 5 : 11)
	if (m <= cur)
		m += 6
	while (m < cur + 3)
		m += 6
	return m
}

function tito_month_label(m) {
	const year = Math.floor(m / 12)
	const month = m % 12 + 1
	return year + "年" + month + "月"
}

function maybe_return_tito(state) {
	const t = state.tito_return
	if (!t)
		return
	const ym = grand_year_month(state)
	const cur = ym.year * 12 + (ym.month - 1)
	if (cur !== t.due)
		return
	state.tito_return = null
	if (place_volunteer(state, "南斯拉夫", TITO_ID))
		state.log.push(">16.732：铁托在 " + tito_month_label(t.due) + " 季节复出")
}

/* 16.731：掷骰分母 = 己控「国家 hex 数（或 Area 数）」 */
function revolt_control_count(state, nation) {
	const regions = NATION_REGIONS[nation] || [ nation ]
	let n = 0
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (c.nation && regions.indexOf(c.nation) !== -1 &&
			((state.control || {})[h] === "AP" || (state.control || {})[h] === "SU"))
			n++
	}
	const code = CODE_BY_NATION[nation]
	for (const name in OFF_MAP_AREAS) {
		if ((OFF_MAP_AREAS[name].nation || "") !== code)
			continue
		const s = (state.areas || {})[name]
		if (s === "AP" || s === "SU")
			n++
	}
	return n
}

function try_revolts(state, sideCode) {
	if (sideCode !== "AP" && sideCode !== "SU")
		return
	const ex = state.exploited || {}
	state.revolted = state.revolted || {}
	/* 16.731 注：轴心背叛维希后，法国可随时起义（不需 Exploited，也不需己控 hex） */
	if (state.flags && state.flags.vichy_betrayed && !state.revolted["法国"] &&
		place_volunteer(state, "法国", "268"))
		state.log.push(">16.731：轴心背叛维希，法国立即起义")
	if (ex["南斯拉夫"] && !state.revolted["南斯拉夫"]) {
		place_volunteer(state, "南斯拉夫", TITO_ID)
	}
	for (const [ nation, id ] of [ [ "法国", "268" ], [ "希腊", "269" ] ]) {
		if (!ex[nation] || state.revolted[nation])
			continue
		const n = revolt_control_count(state, nation)
		if (!n)
			continue
		const roll = rng_d6(state)
		state.log.push(">" + nation + " 起义判定：掷 " + roll + " / 需 < " + n)
		if (roll < n)
			place_volunteer(state, nation, id)
	}
}

function run_politics(state, side) {
	if (state.engine !== "grand")
		return
	const sideCode = SIDE_OF_ROLE[side] || side
	/* 16.92：先处理上一阶段遗留的 Conquest（投降≠征服，须后续政治阶段） */
	process_conquest(state)
	update_exploitation(state)
	/* 16.6 VF：法国战败后逐月记录「曾被轴心占据」的法国格（Count 底账） */
	de_track_fr_ax(state)
	const DEFER = { deferConquest: true }
	const enemies = enemies_of(sideCode)
	/* 卫星国/法国：首都失守即停战/投降（16.72/16.8 简化），不要求全灭 */
	const SURRENDER_ON_CAPITAL = new Set([
		"维希", "芬兰", "罗马尼亚", "匈牙利", "保加利亚",
	])
	/* 20.76/20.77/20.81：瑞士、南斯拉夫、挪威按大国规则战败 */
	const MAJOR_RULE_NATIONS = new Set([
		"德国", "法国", "英国", "意大利", "苏联", "美国",
		"挪威", "南斯拉夫", "瑞士",
	])
	state.demoralized = state.demoralized || {}
	for (const [ nation, cap ] of CAPITAL_HEX_OF_NATION) {
		const st = nation_side(state, nation)
		if (!st || enemies.indexOf(st) === -1)
			continue
		if (state.defeated && state.defeated[nation])
			continue
		/* 2026-11-12：政治中立的中东委任地（伊拉克/叙利亚/巴勒斯坦/波斯）在图上
		 * 本就没有常备军，不参与「首都失守/全军覆没」判定。
		 * 2026-11-15：三个基地格归英后 is_neutral_nation 不再可靠，改为按
		 * 「是否已入阵营（nation_status）/ 是否已记入 me_done」判断。 */
		const _mnd0 = mandate_of_region(nation)
		if (_mnd0 && _mnd0 !== "巴勒斯坦" &&
			!(state.nation_status && state.nation_status[_mnd0]) &&
			!mandate_me_done(state, _mnd0))
			continue
		/* 士气崩溃 + 投降骰（16.61/16.8 简化） */
		if (!state.demoralized[nation] && is_demoralized(state, nation, sideCode)) {
			state.demoralized[nation] = true
			state.log.push(">" + nation + " 士气崩溃（Demoralized）")
		}
		if (state.demoralized[nation]) {
			/* 16.8：战意投降只适用于轴心卫星国（被评估国须为 AX 一方），
			 * 盟军/苏联国家不会因战意向轴心投降。 */
			const ww = st === "AX" ? war_weariness(state, nation) : 0
			const capitalLost = (state.control || {})[cap] === sideCode
			if (ww > 0 && !capitalLost) {
				const roll = rng_d6(state)
				state.log.push(">" + nation + " 投降判定：掷 " + roll + " / 战意 " + ww)
				if (roll <= ww) {
					surrender_nation(state, nation, sideCode, " 投降（战意崩溃）")
					continue
				}
			}
		}
		const capLost = (state.control || {})[cap] === sideCode
		/* 旧东线/巴巴罗萨剧本：保持 1939 大战役之前的投降/战败判定 */
		if (!is_grand(state)) {
			if (!capLost)
				continue
			const codeOld = CODE_BY_NATION[nation]
			if (!codeOld)
				continue
			const remainingOld = state.units.some(us => on_map(us.grid) &&
				(UNITS_BY_ID[us.id] || {}).nation === codeOld)
			if (remainingOld && !SURRENDER_ON_CAPITAL.has(nation))
				continue
			surrender_nation(state, nation, sideCode, " 战败/投降：首都失守")
			continue
		}
		if (nation === "意大利") {
			/* 20.25：士气崩溃后，盟军控制意大利本土任一港口才投降 */
			let portHeld = false
			if (state.demoralized && state.demoralized["意大利"]) {
				for (const h in data.geography.cells) {
					const c = data.geography.cells[h]
					if (c.nation === "意大利" && is_port_hex(h) &&
						(state.control || {})[h] === "AP") {
						portHeld = true
						break
					}
				}
			}
			if (portHeld)
				surrender_nation(state, nation, "AP", " 投降：盟军控制意大利港口", DEFER)
			continue
		}
		if (SURRENDER_ON_CAPITAL.has(nation)) {
			if (capLost)
				surrender_nation(state, nation, sideCode, " 战败/投降：首都失守", DEFER)
			continue
		}
		const code = CODE_BY_NATION[nation]
		if (!code)
			continue
		const remaining = state.units.some(us => on_map(us.grid) &&
			(UNITS_BY_ID[us.id] || {}).nation === code)
		/* 大国：首都失守且全军覆没；小国：首都失守或全军覆没 */
		if (MAJOR_RULE_NATIONS.has(nation)) {
			if (capLost && !remaining)
				surrender_nation(state, nation, sideCode, " 战败：首都失守且全军覆没", DEFER)
		} else if (capLost || !remaining) {
			surrender_nation(state, nation, sideCode, " 战败：首都失守或全军覆没", DEFER)
		}
	}
	/* 20.44：轴心政治阶段判定法国士气崩溃（波兰战败 + 轴心控制法/比大城市或马奇诺格） */
	if (sideCode === "AX" && state.demoralized && !state.demoralized["法国"] &&
		!(state.defeated && state.defeated["法国"]) && fr_demoralized(state)) {
		state.demoralized["法国"] = true
		state.log.push(">20.44：法国士气崩溃（轴心控制法国/比利时大城市或马奇诺格）")
	}
	try_revolts(state, sideCode)
	/* 20.45：法国士气崩溃后，同盟政治阶段做 Solidarity 判定 */
	if (sideCode === "AP")
		check_solidarity(state)
}

/* ---- 外交阶段（16.6 简化）----
 * 每月生产后：盟军先尝试 1 个 DE，然后轴心 1 个；也可以跳过。
 * 目前只实现 1939–43 的少数关键 DE，更多牌表后续补。 */
function at_least_ym(ym, y, m) {
	return ym.year > y || (ym.year === y && ym.month >= m)
}

/* 20.56 SA/SB 前置：全部苏军在场、HQ 满编、100+ PP；SB 需隔一个完整季节。 */
function soviet_sa_ready(state) {
	const fl = state.flags || {}
	if (!soviet_belligerent(state) || fl.soviet_sa_pending ||
		(fl.soviet_buildup || 0) >= 2)
		return false
	if ((fl.soviet_reserved_pp || 0) < 100)
		return false
	for (const us of state.units) {
		const u = UNITS_BY_ID[us.id]
		if (!u || side_of_unit(u) !== "SU")
			continue
		if (!on_map(us.grid) && !area_of_grid(us.grid))
			return false
		if ([ "HQ", "SHQ", "THQ" ].indexOf(u.type) !== -1 &&
			us.level < u.level_max)
			return false
	}
	return true
}

function soviet_sb_ready(state) {
	const fl = state.flags || {}
	if (!fl.soviet_sa_pending)
		return false
	const sa = fl.soviet_sa_season
	return sa != null && grand_season_index(state) > sa
}

/* ME/MR 需要「指定委任地」：候选写法为 "ME:叙利亚" / "MR:巴勒斯坦" */
function de_base_id(id) {
	const s = String(id)
	const i = s.indexOf(":")
	return i === -1 ? s : s.slice(0, i)
}

function de_mandate_of(id) {
	const s = String(id)
	const i = s.indexOf(":")
	return i === -1 ? null : s.slice(i + 1)
}

function de_options(state, side) {
	/* 表驱动（16.6 p.88–91）：候选 = 本方 DE 且前置成立、且未成功过。
	 * 2026-11-07 裁定：成功过的 DE 不再出现（once:false 的 ME/MR 除外；
	 * ME 按委任地记 me_done，MR 不限次）。 */
	const out = []
	for (const id in DE_META) {
		const m = DE_META[id]
		if (m.faction !== side)
			continue
		if (m.once !== false && state.de_fired && state.de_fired[id])
			continue
		if (m.pre && !m.pre(state))
			continue
		if (id === "ME" || id === "MR") {
			const list = id === "ME" ? me_mandate_options(state) : mr_mandate_options(state)
			for (const mand of list)
				out.push(id + ":" + mand)
			continue
		}
		out.push(id)
	}
	return out
}

function axis_in_soviet_territory(state) {
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		if (side_of_unit(UNITS_BY_ID[us.id]) !== "AX")
			continue
		const c = (data.geography.cells || {})[us.grid]
		if (c && (c.nation === "苏联" || c.nation === "芬兰" || c.nation === "土耳其"))
			return true
	}
	return false
}

/* 附表：轴心单位是否已进入「母俄罗斯」（= 苏联本国格） */
function axis_in_mother_russia(state) {
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		if (side_of_unit(UNITS_BY_ID[us.id]) !== "AX")
			continue
		const c = (data.geography.cells || {})[us.grid]
		if (c && c.nation === "苏联")
			return true
	}
	return false
}

/* 16.6 外交事件表骨架（2026-11-04，Q9 第一阶段）。
 * 本轮只建「事件元数据 + 统一掷骰入口」，前置条件与完整效果待下一轮按
 * p.89–91 原表转录后补全；现有事件的效果保持原行为不变。
 * roll: "always" = 无需掷骰（Always 类事件不受 16.41 背叛 +1 影响）；
 *       [min, max] = 掷 1d6 加修正后须落在区间内。 */
/* ---- 16.6 / 16.61 DE 表（p.88–91 原表逐条转录；2026-11-07 C7-A 批）----
 * faction：掷骰方；pre：候选前置（false 则本月不出现）；
 * roll：骰段 —— "always" / [lo, hi] / { lt: fn } / { le: fn }（Count 型）；
 * rows：表内多档骰段 [{ pre, roll }]，取「最后一条满足的」（前置更具体者胜出，
 *       理由见 辅助文件/规则16.6_Q2_Q5_实现口径稿_20261106.md §5.1）；
 * mod：骰值修正；ok：自定义判定（优先于 roll 区间）；once：成功后永不再出现。
 * 2026-11-07 用户裁定：DE 一旦成功不得再次发生（ME 每委任地 1 次，MR 不限次）。 */
const DE_META = {
	/* ---------- 苏联 / 盟军 ---------- */
	PP: { name: "苏联兼并东波兰与波罗的海", faction: "AP", roll: "always",
		pre: s => !s.flags.polish_partition },
	CL: { name: "苏联占领寇松线", faction: "AP", roll: "always",
		pre: s => !!s.flags.polish_partition && !s.flags.curzon_line },
	WW: { name: "冬季战争", faction: "AP", roll: "always",
		pre: s => !s.flags.winter_war && at_least_ym(grand_year_month(s), 1939, 12) },
	S1: { name: "苏联第一次红军改革", faction: "AP", roll: [ 1, 2 ],
		/* 原表前置：芬兰停战/战败过一整季 或 WW 或 SE */
		pre: s => {
			const fl = s.flags || {}
			if (fl.red_army_reforms)
				return false
			if (fl.finnish_armistice_season != null &&
				grand_season_index(s) > fl.finnish_armistice_season)
				return true
			return !!(fl.winter_war || fl.soviet_emergency)
		},
		mod: s => -((s.flags && s.flags.soviet_s1_fail) || 0),
		ok: v => v <= 2 },
	S2: { name: "苏联第二次红军改革", faction: "AP", roll: [ 1, 2 ],
		pre: s => (s.flags.red_army_reforms === 1) &&
			s.flags.red_army_s1_season != null &&
			grand_season_index(s) > s.flags.red_army_s1_season,
		mod: s => -((s.flags && s.flags.soviet_s2_fail) || 0),
		ok: v => v <= 2 },
	SG: { name: "苏联宣布伟大卫国战争", faction: "AP", roll: [ 1, 1 ],
		/* 原表：SE，W'41 或更晚 */
		pre: s => !!s.flags.soviet_emergency && !s.flags.great_patriotic_war &&
			at_least_ym(grand_year_month(s), 1941, 12) },
	SA: { name: "苏联军工建设开始", faction: "AP", roll: "always",
		pre: s => soviet_sa_ready(s) },
	SB: { name: "苏联军工建设完成", faction: "AP", roll: [ 1, 3 ],
		pre: s => soviet_sb_ready(s),
		/* 原表：Reduce dieroll result by 1 per prior failure —— 失败次数「降低骰值」，
		 * 因此只判上界，不设下界。 */
		mod: s => -((s.flags && s.flags.soviet_sb_fail) || 0),
		ok: v => v <= 3 },
	SR: { name: "苏联重部署战略预备队", faction: "AP",
		pre: s => !!s.flags.curzon_line && !soviet_reserve_present(s, "207"),
		/* Less than Count；法国战败则 1–3 */
		rows: [
			{ pre: s => !!(s.defeated && s.defeated["法国"]), roll: [ 1, 3 ] },
			{ pre: () => true, roll: { lt: de_sr_count } } ] },
	SM: { name: "苏联动员", faction: "AP",
		pre: s => !!s.flags.curzon_line && !soviet_belligerent(s),
		/* ≤ Count；另有 1–3（南/罗入盟）、1–4（BX 或轴心对共和西班牙宣战）两档 */
		rows: [
			{ pre: () => true, roll: { le: de_sm_count } },
			{ pre: s => nation_side(s, "南斯拉夫") === "AP" ||
				nation_side(s, "罗马尼亚") === "AP", roll: [ 1, 3 ] },
			{ pre: s => !!s.flags.bulgaria_axis || !!s.flags.axis_dow_republican_spain,
				roll: [ 1, 4 ] } ] },
	SE: { name: "苏联紧急状态", faction: "AP",
		pre: s => !s.flags.soviet_emergency && axis_in_soviet_territory(s),
		/* 德军进入苏联/芬兰/土耳其/中东 → 1；进入母俄罗斯 → 1–2 */
		rows: [
			{ pre: () => true, roll: [ 1, 1 ] },
			{ pre: s => axis_in_mother_russia(s), roll: [ 1, 2 ] } ] },
	NO: { name: "挪威加入盟军", faction: "AP",
		pre: s => is_neutral_nation(s, "挪威") &&
			at_least_ym(grand_year_month(s), 1940, 4) &&
			(!!(s.flags.denmark_axis || (s.defeated && s.defeated["丹麦"])) ||
				nation_side(s, "丹麦") === "AP" || nation_side(s, "瑞典") === "AP"),
		rows: [
			{ pre: s => !!(s.flags.denmark_axis || (s.defeated && s.defeated["丹麦"])),
				roll: [ 1, 2 ] },
			{ pre: s => nation_side(s, "丹麦") === "AP" || nation_side(s, "瑞典") === "AP",
				roll: [ 1, 4 ] } ] },
	FR: { name: "芬兰救济远征提议", faction: "AP", roll: "always",
		pre: s => !!s.flags.winter_war && !s.flags.finnish_relief },
	NP: { name: "挪威-芬兰远征提议", faction: "AP", roll: "always",
		pre: s => !!s.flags.finnish_relief && !s.flags.norway_np },
	NX: { name: "挪威远征批准", faction: "AP", roll: [ 1, 4 ],
		pre: s => !!s.flags.norway_np && !s.flags.norway_expedition },
	AB: { name: "大西洋雷障", faction: "AP", roll: [ 1, 3 ],
		pre: s => !s.flags.atlantic_barrage && naval_supremacy(s) === "AP" &&
			ap_nordic_base(s) },
	EB: { name: "有效封锁", faction: "AP", roll: [ 1, 1 ],
		pre: s => !s.flags.effective_blockade && eb_active(s) },
	/* ---- B 批：只依赖现有 flag 的 8 个新事件（p.89–91）---- */
	TB: { name: "全面封锁", faction: "AP", roll: [ 1, 1 ],
		pre: s => !s.flags.total_blockade && !!s.flags.effective_blockade && tb_active(s) },
	SC: { name: "瑞典与盟军合作", faction: "AP", roll: [ 1, 4 ],
		pre: s => !s.flags.sweden_cooperates && !!s.flags.second_front &&
			is_neutral_nation(s, "瑞典") &&
			((s.control || {})["0320"] === "AP" || (s.control || {})["0317"] === "AP") },
	SW: { name: "瑞典加入盟军", faction: "AP", roll: [ 1, 2 ],
		pre: s => !!s.flags.sweden_cooperates && is_neutral_nation(s, "瑞典") &&
			nation_side(s, "挪威") === "AP" },
	FI: { name: "芬兰加入盟军", faction: "AP", roll: [ 1, 2 ],
		pre: s => !s.flags.finland_axis && !s.flags.finland_allied &&
			is_neutral_nation(s, "芬兰") &&
			(nation_side(s, "瑞典") === "AP" ||
				(!!s.flags.second_front && !axis_in_soviet_territory(s))) },
	RE: { name: "共和西班牙加入盟军", faction: "AP",
		pre: s => !s.flags.republican_spain_allied &&
			is_neutral_nation(s, "西班牙") && nation_side(s, "意大利") === "AX" &&
			!!s.flags.soviet_mobilized && nation_side(s, "葡萄牙") === "AP" &&
			(!!s.flags.spain_republican || spain_regime(s) === "republican"),
		rows: [
			{ pre: () => true, roll: [ 1, 2 ] },
			{ pre: s => !!s.flags.second_front, roll: [ 1, 4 ] } ] },
	GR: { name: "希腊加入盟军", faction: "AP",
		pre: s => nation_side(s, "意大利") === "AX" &&
			(!!(s.defeated && s.defeated["法国"]) ||
				nation_side(s, "罗马尼亚") === "AX" || nation_side(s, "匈牙利") === "AX" ||
				nation_side(s, "南斯拉夫") === "AX" || nation_side(s, "保加利亚") === "AX"),
		rows: [
			{ pre: s => !!(s.defeated && s.defeated["法国"]), roll: [ 1, 1 ] },
			{ pre: s => nation_side(s, "罗马尼亚") === "AX" ||
				nation_side(s, "匈牙利") === "AX", roll: [ 1, 3 ] },
			{ pre: s => nation_side(s, "南斯拉夫") === "AX" ||
				nation_side(s, "保加利亚") === "AX", roll: [ 1, 5 ] } ] },
	YU: { name: "南斯拉夫加入盟军", faction: "AP",
		pre: s => nation_side(s, "希腊") === "AP" &&
			(nation_side(s, "罗马尼亚") === "AX" ||
				nation_side(s, "罗马尼亚") === "AP" || !!s.flags.soviet_mobilized),
		rows: [
			{ pre: s => nation_side(s, "罗马尼亚") === "AX" &&
				nation_side(s, "保加利亚") === "AX", roll: [ 1, 1 ] },
			{ pre: s => nation_side(s, "罗马尼亚") === "AP" || !!s.flags.soviet_mobilized,
				roll: [ 1, 2 ] },
			{ pre: s => nation_side(s, "罗马尼亚") === "AP" && !!s.flags.soviet_mobilized,
				roll: [ 1, 4 ] } ] },
	RU: { name: "罗马尼亚加入盟军", faction: "AP", roll: [ 1, 3 ],
		pre: s => !!(s.defeated && s.defeated["法国"]) &&
			nation_side(s, "南斯拉夫") === "AP" },
	VF: { name: "维希加入盟军（自由法国）", faction: "AP",
		/* 原表：Soviets belligerent. France exploited. Count Allied hexes in
		 * Occupied France (ports count double). Less than Count. */
		pre: s => !!s.flags.soviet_mobilized && !!s.flags.vichy_established &&
			is_neutral_nation(s, "维希") && !!(s.exploited && s.exploited["法国"]),
		roll: { lt: de_vf_count } },
	"2F": { name: "第二战场", faction: "AP",
		/* 原表：Soviets belligerent. S'42/later. Count Allied BHs Prep/Ready
		 * [Ready counts double]. Less than or equal to Count. */
		pre: s => !s.flags.second_front && !!s.flags.soviet_mobilized &&
			at_least_ym(grand_year_month(s), 1942, 6),
		roll: { le: de_2f_count } },
	/* ---------- 轴心 ---------- */
	PW: { name: "假战（但泽与西波兰并入）", faction: "AX", roll: "always",
		pre: s => !s.flags.phony_war && !!(s.defeated && s.defeated["波兰"]) },
	DS: { name: "丹麦投降", faction: "AX", roll: "always",
		pre: s => at_least_ym(grand_year_month(s), 1940, 3) && is_neutral_nation(s, "丹麦") },
	FL: { name: "芬兰有限战争", faction: "AX",
		pre: s => at_least_ym(grand_year_month(s), 1941, 6) &&
			is_neutral_nation(s, "芬兰") && !!s.flags.finnish_armistice,
		rows: [
			{ pre: s => s.flags.finnish_armistice_season != null &&
				grand_season_index(s) > s.flags.finnish_armistice_season, roll: [ 1, 5 ] },
			{ pre: () => true, roll: { le: de_fl_count } } ] },
	RX: { name: "罗马尼亚加入轴心", faction: "AX",
		pre: s => is_neutral_nation(s, "罗马尼亚") &&
			!!(s.flags.rumania_ceded || s.flags.vienna_award),
		rows: [
			{ pre: () => true, roll: [ 1, 2 ] },
			{ pre: s => soviet_units_in_bulgaria(s), roll: "always" } ],
		mod: s => -((s.flags && s.flags.rumania_rx_fail) || 0),
		ok: v => v <= 2 },
	HX: { name: "匈牙利加入轴心", faction: "AX",
		pre: s => is_neutral_nation(s, "匈牙利"),
		rows: [
			{ pre: s => !!s.flags.vienna_award, roll: "always" },
			{ pre: s => nation_side(s, "南斯拉夫") === "AP" ||
				nation_side(s, "罗马尼亚") === "AP", roll: [ 1, 3 ] },
			{ pre: s => !!s.flags.soviet_mobilized, roll: "always" } ] },
	BX: { name: "保加利亚加入轴心", faction: "AX",
		pre: s => is_neutral_nation(s, "保加利亚") &&
			(nation_side(s, "罗马尼亚") === "AX" ||
				nation_side(s, "希腊") === "AP" || !!s.flags.balkan_pact),
		rows: [
			{ pre: s => nation_side(s, "罗马尼亚") === "AX", roll: [ 1, 1 ] },
			{ pre: s => !!s.flags.balkan_pact || nation_side(s, "希腊") === "AP",
				roll: [ 1, 3 ] } ] },
	"3R": { name: "罗马尼亚第3集团军解禁", faction: "AX", roll: [ 1, 4 ],
		pre: s => strategic_state(s).balkansPacified &&
			(s.control || {})[ODESSA_HEX] === "AX" },
	XR: { name: "轴心卫星国解禁", faction: "AX", roll: [ 1, 3 ],
		pre: s => strategic_state(s).balkansPacified &&
			(s.control || {})[SEVASTOPOL_HEX] === "AX" &&
			nation_side(s, "希腊") === "AX" },
	IU: { name: "意大利解禁", faction: "AX", roll: [ 1, 4 ],
		pre: s => nation_side(s, "意大利") === "AX" && !s.flags.italy_iu_released &&
			(soviet_sm(s) || !!s.flags.anglo_french_union ||
				!!s.flags.axis_desert_victory) },
	IX: { name: "意大利加入轴心", faction: "AX",
		pre: s => nation_side(s, "意大利") !== "AX" && de_ix_count(s) > 0,
		rows: [
			{ pre: () => true, roll: { lt: de_ix_count } },
			{ pre: s => french_border_vs_italy_undefended(s), roll: [ 1, 4 ] } ] },
	/* 20.92：ME 每委任地 1 次（once:false + me_done）；MR 可反复（mr_done 计数） */
	SJ: { name: "瑞典加入轴心", faction: "AX", roll: [ 1, 2 ],
		pre: s => is_neutral_nation(s, "瑞典") &&
			(!!s.flags.finnish_armistice_rejected || !!s.flags.axis_dow_finland ||
				(!!s.flags.axis_entered_norway && !s.flags.second_front)) },
	/* ---- 剩余 6 个事件（p.90–92）---- */
	RB: { name: "罗马尼亚割让比萨拉比亚", faction: "AX", roll: "always",
		pre: s => !s.flags.rumania_ceded &&
			!!(s.defeated && s.defeated["法国"]) &&
			!!(s.defeated && s.defeated["波兰"]) &&
			(is_neutral_nation(s, "罗马尼亚") ||
				!!(s.cooperating && s.cooperating["罗马尼亚"] === "AX")) },
	RG: { name: "轴心保障罗马尼亚", faction: "AX",
		pre: s => !s.flags.vienna_award && soviet_sm(s) &&
			is_neutral_nation(s, "罗马尼亚"),
		rows: [
			{ pre: () => true, roll: [ 1, 5 ] },
			{ pre: s => !!(s.defeated && s.defeated["法国"]), roll: "always" } ] },
	YX: { name: "南斯拉夫加入轴心", faction: "AX",
		pre: s => is_neutral_nation(s, "南斯拉夫") &&
			nation_side(s, "罗马尼亚") === "AX" &&
			(nation_side(s, "匈牙利") === "AX" ||
				!!(s.cooperating && s.cooperating["匈牙利"] === "AX")),
		rows: [
			{ pre: () => true, roll: [ 1, 1 ] },
			{ pre: s => nation_side(s, "保加利亚") === "AX", roll: [ 1, 2 ] },
			{ pre: s => !!s.flags.balkan_pact_done, roll: [ 1, 4 ] } ] },
	FX: { name: "芬兰加入轴心", faction: "AX",
		pre: s => !s.flags.finland_axis &&
			(!!s.flags.finland_limited_war || is_neutral_nation(s, "芬兰")),
		rows: [
			{ pre: s => (s.control || {})["0532"] === "AX", roll: [ 1, 3 ] },
			{ pre: s => !!s.flags.soviet_mobilized && !!s.flags.winter_war &&
				!s.flags.finnish_armistice, roll: "always" } ] },
	SX: { name: "国民西班牙加入轴心", faction: "AX",
		pre: s => is_neutral_nation(s, "西班牙") &&
			spain_regime(s) === "nationalist" && axis_north_africa_victory(s) &&
			all_of_france_axis(s),
		rows: [
			{ pre: () => true, roll: [ 1, 3 ] },
			{ pre: s => !!s.flags.second_front, roll: [ 1, 2 ] },
			{ pre: s => allied_units_in_regions(s, [ "葡萄牙" ]), roll: [ 1, 5 ] } ] },
	VX: { name: "维希加入轴心", faction: "AX", roll: [ 1, 5 ],
		pre: s => !!s.flags.vichy_established && is_neutral_nation(s, "维希") &&
			!s.flags.axis_dow_spain &&
			allied_units_in_regions(s, [ "西班牙", "西属摩洛哥" ]) },
	BP: { name: "巴尔干协约", faction: "AX", roll: [ 1, 4 ],
		pre: s => !s.flags.balkan_pact_done &&
			(soviet_sm(s) || !!s.flags.soviet_dow_rumania) &&
			(is_neutral_nation(s, "保加利亚") || is_neutral_nation(s, "南斯拉夫")) },
	AC: { name: "反共产国际协定激活", faction: "AX", roll: [ 1, 3 ],
		pre: s => !s.flags.anti_comintern &&
			(soviet_sm(s) || !!s.flags.soviet_dow_rumania) },
	JI: { name: "日本介入远东", faction: "AX", roll: [ 1, 3 ],
		pre: s => !s.flags.soviet_ji && soviet_sm(s) &&
			!at_least_ym(grand_year_month(s), 1941, 12) },
	ME: { name: "中东起义", faction: "AX", once: false,
		pre: s => strategic_state(s).balkansPacified &&
			nation_side(s, "保加利亚") === "AX" && nation_side(s, "希腊") === "AX" &&
			me_mandate_options(s).length > 0,
		rows: [
			{ pre: () => true, roll: { le: de_me_count } },
			{ pre: s => nation_side(s, "土耳其") === "AX", roll: [ 1, 4 ] } ] },
	MR: { name: "中东叛乱", faction: "AX", once: false, roll: [ 1, 2 ],
		pre: s => mr_mandate_options(s).length > 0 },
	TC: { name: "土耳其与轴心合作", faction: "AX",
		pre: s => strategic_state(s).balkansPacified &&
			nation_side(s, "保加利亚") === "AX" && nation_side(s, "希腊") === "AX" &&
			((s.control || {})["3419"] === "AX" || (s.control || {})["3524"] === "AX"),
		roll: { le: de_tc_count } },
	TX: { name: "土耳其加入轴心", faction: "AX",
		pre: s => is_neutral_nation(s, "土耳其") &&
			((!!s.flags.soviet_mobilized && strategic_state(s).balkansPacified) ||
				axis_in_soviet_territory(s)),
		rows: [
			{ pre: () => true, roll: { lt: de_tx_count } },
			{ pre: s => !!s.betrayed_me, roll: [ 1, 1 ] },
			{ pre: s => (s.control || {})["2647"] === "AX" ||
				(s.control || {})["3442"] === "AX", roll: [ 1, 2 ] } ] },
	/* 2026-11-06 裁定（Q1）：法国停战不属于事件表 —— 走 20.44/20.46 自动流程
	 * （`fr_demoralized()` + `offer_armistice("法国")` + `armistice_accept/reject`）。 */
}

/* ---- Count 型前置（16.6；口径见实现口径稿 §1）---- */
const GREATER_GERMANY_REGIONS = [ "德国", "捷克斯洛伐克" ]
const GREATER_GERMANY_HEXES = [ "1124" ]          /* 但泽自由市 */
const FRENCH_REGIONS = [ "法国北部", "法国南部", "科西嘉岛" ]

/* 表内「战争年」：S/W '39 = 1、S/W '40 = 2…；1–5 月归上一年（冬季） */
function de_war_year(state) {
	const ym = grand_year_month(state)
	return ym.month >= 6 ? ym.year : ym.year - 1
}

/* SR：Count = (轴心东线单位数 − 轴心东线前线格数) / 2，向下取整 */
function de_sr_count(state) {
	const ctrl = state.control || {}
	let U = 0
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		if (side_of_unit(UNITS_BY_ID[us.id]) !== "AX")
			continue
		if (grand_front_of_hex(us.grid) !== "EF")
			continue
		U++
	}
	let L = 0
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (c.front !== "东线" || ctrl[h] !== "AX")
			continue
		if (hex_neighbors(h).some(n => ctrl[n] === "SU"))
			L++
	}
	return Math.max(0, Math.floor((U - L) / 2))
}

/* SM：Count = 战争年 + 盟/苏控制的大德国格数 */
function de_sm_count(state) {
	const ctrl = state.control || {}
	let g = 0
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (!c.nation)
			continue
		const ggm = GREATER_GERMANY_REGIONS.indexOf(c.nation) !== -1 ||
			GREATER_GERMANY_HEXES.indexOf(h) !== -1
		if (ggm && (ctrl[h] === "AP" || ctrl[h] === "SU"))
			g++
	}
	return (de_war_year(state) - 1938) + g
}

/* 法国战败后（含被征服）逐月记录「曾被轴心占据」的法国格（VF 的 Count 底账） */
function de_track_fr_ax(state) {
	if (!(state.defeated && state.defeated["法国"]))
		return
	state.fr_ax_occ = state.fr_ax_occ || {}
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (!c.nation || FRENCH_REGIONS.indexOf(c.nation) === -1)
			continue
		if ((state.control || {})[h] === "AX")
			state.fr_ax_occ[h] = 1
	}
}

/* VF：Count = 曾被轴心占据、现由盟军控制的法国格（港口格按 2 计） */
function de_vf_count(state) {
	const ctrl = state.control || {}
	let n = 0
	for (const h in (state.fr_ax_occ || {}))
		if (ctrl[h] === "AP")
			n += is_port_hex(h) ? 2 : 1
	return n
}

/* 2F：Count = 盟军 BH 的 Prep×1 + Ready×2 */
function de_2f_count(state) {
	return ((state.bh_prep && state.bh_prep.AP) || 0) +
		2 * ((state.bh_ready && state.bh_ready.AP) || 0)
}

/* ---- 16.6 / 20.51 苏联预备队（2026-11-08 按 OB 卡修正）----
 * RESERVE ARMIES（208–218）：苏联参战时立即到场，卡面列明城市；
 * STRATEGIC RESERVE（203–207）：经 DE SR 单个到场，或 SE/SG 后下个生产到场。
 * 「a/b」中 a = 到场时的兵力，b = 最大兵力。 */
const SOVIET_RESERVE_ARMIES = [
	{ id: "208", arrive: 1, city: { type: "hex", id: "1237" } },	/* Tula */
	{ id: "209", arrive: 1, city: { type: "hex", id: "0838" } },	/* Yaroslavl */
	{ id: "210", arrive: 1, city: { type: "area", name: "摩尔曼斯克" } },
	{ id: "211", arrive: 1, city: { type: "hex", id: "2039" } },	/* Rostov */
	{ id: "212", arrive: 1, city: { type: "hex", id: "1736" } },	/* Kharkov */
	{ id: "213", arrive: 1, city: { type: "hex", id: "1935" } },	/* Dneprop. */
	{ id: "214", arrive: 1, city: { type: "hex", id: "1334" } },	/* Bryansk */
	{ id: "215", arrive: 1, city: { type: "hex", id: "0836" } },	/* Kalinin */
	{ id: "216", arrive: 1, city: { type: "hex", id: "2435" } },	/* Sevastopol */
	{ id: "217", arrive: 1, city: { type: "area", name: "大天使" } },
	{ id: "218", arrive: 1, city: { type: "hex", id: "1937" } },	/* Stalino */
]
const SOVIET_STRAT_RESERVE = [
	{ id: "203", arrive: 4, city: { type: "hex", id: "1833" } },	/* Cherkassy */
	{ id: "204", arrive: 4, city: { type: "hex", id: "1037" } },	/* Moscow */
	{ id: "205", arrive: 4, city: { type: "hex", id: "1032" } },	/* Vitebsk */
	{ id: "206", arrive: 3, city: { type: "hex", id: "1632" } },	/* Kiev */
	{ id: "207", arrive: 2, city: { type: "hex", id: "1632" } },	/* 6 Mech，历史基辅 */
]

function soviet_reserve_present(state, id) {
	return state.units.some(us => String(us.id) === String(id))
}

function reserve_city_grid(city) {
	if (!city)
		return null
	if (city.type === "area")
		return area_grid(city.name)
	return city.id ? String(city.id) : null
}

/* 到场：pending=false 直接放到卡面城市/Area；pending=true 进「待部署增援格」，
 * 由下一个生产阶段部署（= 表内 "arrive next Production"）。 */
function deploy_reserve_unit(state, spec, pending) {
	if (soviet_reserve_present(state, spec.id))
		return false
	const u = UNITS_BY_ID[spec.id]
	if (!u)
		return false
	const seq = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
	/* Reserve Armies 直接放到卡面城市/Area，即使暂时超堆叠；
	 * Strategic Reserve 的 pending 到场仍进待部署区。 */
	const cityGrid = pending ? null : reserve_city_grid(spec.city)
	const target = cityGrid || (pending ? null : (reinf_deploy_targets(state, "SU", u) || [])[0])
	const grid = target || DEPLOY_HEXES.SU
	state.units.push({
		id: spec.id, grid, level: spec.arrive, entry: seq,
		arrived_ym: current_ym_key(state),
	})
	state.log.push(">" + u.name + " 到场（" + spec.arrive + " cv）：" +
		(target ? hex_name(target) : "待部署区（下次生产）"))
	return true
}

function soviet_reserves_arrive(state, which, pending, max) {
	let n = 0
	const list = which === "armies" ? SOVIET_RESERVE_ARMIES :
		which === "strat" ? SOVIET_STRAT_RESERVE :
			SOVIET_RESERVE_ARMIES.concat(SOVIET_STRAT_RESERVE)
	for (const spec of list) {
		if (max != null && n >= max)
			break
		if (deploy_reserve_unit(state, spec, pending))
			n++
	}
	return n
}

/* ---- 20.5 苏联参战（2026-11-08）----
 * 20.52：只能由轴心宣战或 DE SM；20.521 的效果统一走 apply_soviet_belligerence。
 * 注意区分「已参战」与「由 SM 参战」：JI/RG/AC/BP/IU 只在 SM 后才可能。 */
function soviet_belligerent(state) {
	const f = (state && state.flags) || {}
	return !!(f.soviet_belligerent || f.soviet_mobilized)
}

function soviet_sm(state) {
	const f = (state && state.flags) || {}
	if (typeof f.soviet_sm === "boolean")
		return f.soviet_sm
	/* 兼容旧存档：旧引擎只有 soviet_mobilized，且没有 soviet_dow。 */
	return !!(f.soviet_mobilized && !f.soviet_dow)
}

/* 20.56：GPW 时苏联此前保存的 PP 减半。 */
function halve_soviet_reserved_pp(state) {
	const f = state.flags = state.flags || {}
	if (typeof f.soviet_reserved_pp !== "number")
		return 0
	const before = f.soviet_reserved_pp
	f.soviet_reserved_pp = Math.floor(before / 2)
	if (before !== f.soviet_reserved_pp)
		state.log.push(">20.56：苏联已保存 PP 减半（" +
			before + "→" + f.soviet_reserved_pp + "）")
	return before - f.soviet_reserved_pp
}

function apply_soviet_belligerence(state, cause) {
	const f = state.flags = state.flags || {}
	const was = soviet_belligerent(state)
	f.soviet_belligerent = true
	f.soviet_mobilized = true
	if (cause === "SM") {
		f.soviet_sm = true
		f.soviet_dow = false
	} else if (cause === "AX_DOW") {
		f.soviet_dow = true
		f.soviet_sm = false
	}
	if (cause === "AX_DOW" || cause === "SG")
		f.great_patriotic_war = true
	state.nation_status = state.nation_status || {}
	state.nation_status["苏联"] = "SU"
	if (state.front_active)
		state.front_active.EF = true
	note_ef_open(state)
	/* GPW：保存 PP 减半；SM 不触发 GPW，不减半。 */
	if (cause === "AX_DOW" || cause === "SG")
		halve_soviet_reserved_pp(state)
	/* Reserve Armies 立即到场；Strategic Reserve 仅轴心宣战/SG 在下个生产到场。 */
	const arrived = soviet_reserves_arrive(state, "armies")
	state.soviet_reserve_pending = arrived > 0
	if (cause === "AX_DOW" || cause === "SG")
		soviet_reserves_arrive(state, "strat", true)
	const label = cause === "AX_DOW" ? "轴心宣战"
		: cause === "SM" ? "DE SM 动员" : "DE SG 伟大卫国战争"
	state.log.push(">20.52：苏联参战（" + label + "）；东线激活")
	if (cause === "AX_DOW" || cause === "SG")
		state.log.push(">20.521/20.56：GPW；Reserve Armies 立即到场" +
			(cause === "AX_DOW" ? "，Strategic Reserve 下个生产到场" : ""))
	return !was
}

/* Axis DoW 需要轴心地面部队与苏联领土相邻；苏联已参战或 EF 已激活则不可。 */
function soviet_dow_allowed(state) {
	if (!is_grand(state) || soviet_belligerent(state))
		return false
	if (state.front_active && state.front_active.EF)
		return false
	const ctrl = state.control || {}
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		const u = UNITS_BY_ID[us.id]
		if (!u || side_of_unit(u) !== "AX")
			continue
		for (const n of hex_neighbors(us.grid))
			if (ctrl[n] === "SU")
				return true
	}
	return false
}

function declare_war_on_soviet(state, side) {
	if (side !== "AX")
		throw new Error("只有轴心可以对苏联宣战")
	if (soviet_belligerent(state))
		throw new Error("苏联已经参战")
	const f = state.flags = state.flags || {}
	const noSurprise = !!(state.betrayed && state.betrayed.AX) ||
		!!f.axis_dow_republican_spain
	state.log.push(">16.4：轴心对苏联宣战")
	apply_soviet_belligerence(state, "AX_DOW")
	if (!noSurprise) {
		state.surprised = state.surprised || {}
		state.surprised["苏联"] = state.turn || 0
		state.log.push(">20.16：苏联被突袭（本半月），苏联 HQ 指挥瘫痪")
	}
	state.log.push(">20.521：苏联加入盟军，莫洛托夫条约取消")
	state.sel = null
	start_soviet_reserve_deploy(state, null)
	return state
}

/* ---- 20.521 Reserve Armies 到场调整 ----
 * 先按卡面城市到场（允许暂时超堆叠），再由苏联玩家在本国领土内调整；
 * 确认时所有格/Area 必须已不超堆叠，之后恢复原阶段继续。 */
function soviet_reserve_unit_ids(state) {
	return SOVIET_RESERVE_ARMIES
		.map(spec => String(spec.id))
		.filter(id => state.units.some(us => String(us.id) === id))
}

function soviet_reserve_overstack(state) {
	const ids = new Set(SOVIET_RESERVE_ARMIES.map(spec => String(spec.id)))
	const grids = new Set(state.units
		.filter(us => ids.has(String(us.id)))
		.map(us => us.grid))
	const out = []
	for (const h of grids) {
		const count = state.units.filter(us => us.grid === h).length
		const area = area_of_grid(h)
		const cap = area ? (area_stack_limit(area) || 3)
			: stack_limit_for(h, "SU", state)
		if (count > cap)
			out.push({ hex: h, count, cap })
	}
	return out
}

function soviet_reserve_targets(state, us) {
	if (!us)
		return []
	/* 20.521：合法格只限该单位对应城市周围一格（城市本身 + 相邻六角；
	 * Area 城市则为其 Area 本身与相邻地图入口），不能扩大到全苏联。 */
	const spec = SOVIET_RESERVE_ARMIES.find(x =>
		String(x.id) === String(us.id))
	if (!spec || !spec.city)
		return []
	const base = []
	if (spec.city.type === "area") {
		const area = area_grid(spec.city.name)
		if (area)
			base.push(area)
		for (const h of (area_map_links(spec.city.name) || []))
			base.push(h)
	} else {
		const city = String(spec.city.id)
		base.push(city)
		for (const h of hex_neighbors(city))
			base.push(h)
	}
	return base.filter(h => h !== us.grid &&
		(h.indexOf("AREA:") === 0 || (
			on_map(h) &&
			(state.control || {})[h] === "SU" &&
			playable_has(state, h) &&
			!is_engagement_hex(state, h))))
}

function soviet_reserve_move(state, id, to) {
	if (state.phase !== "soviet_reserve_deploy")
		throw new Error("当前不是预备队调整阶段")
	const sd = state.soviet_reserve_deploy
	if (!sd)
		throw new Error("当前没有待调整的苏联预备队")
	const us = state.units.find(x => String(x.id) === String(id))
	if (!us || soviet_reserve_unit_ids(state).indexOf(String(us.id)) === -1)
		throw new Error("只能调整本次到场的苏联预备队")
	const dest = String(to)
	if (us.grid === dest)
		return state
	if (soviet_reserve_targets(state, us).indexOf(dest) === -1)
		throw new Error("预备队只能调整到苏联本土的合法格")
	us.grid = dest
	us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
	state.log.push(">20.521：苏联预备队调整至 " + hex_name(dest))
	return state
}

function start_soviet_reserve_deploy(state, resume) {
	if (!state.soviet_reserve_pending)
		return false
	state.soviet_reserve_pending = false
	state.soviet_reserve_deploy = {
		prevActive: state.active,
		prevPhase: state.phase,
		resume: resume || null,
	}
	state.phase = "soviet_reserve_deploy"
	state.active = "Soviet Union"
	state.sel = null
	state.log.push(">20.521：Reserve Armies 已到场，请苏联玩家调整超堆叠后确认")
	return true
}

function finish_soviet_reserve_deploy(state) {
	if (state.phase !== "soviet_reserve_deploy")
		throw new Error("当前不是预备队调整阶段")
	const sd = state.soviet_reserve_deploy
	if (!sd)
		throw new Error("当前没有待调整的苏联预备队")
	const over = soviet_reserve_overstack(state)
	if (over.length)
		throw new Error("仍有超堆叠：" + over.map(x =>
			hex_name(x.hex) + " " + x.count + "/" + x.cap).join("、"))
	const resume = sd.resume
	state.soviet_reserve_deploy = null
	state.phase = sd.prevPhase || "command"
	state.active = sd.prevActive || "Axis Powers"
	state.sel = null
	state.log.push(">20.521：苏联预备队调整完成")
	if (resume === "advance_de" && state.phase === "diplomacy")
		advance_de(state)
	return state
}

/* FL：Count = 芬兰边境上无人防守的苏联 Area 数（18.x Area 参与计数） */
const FL_BORDER_AREAS = [ "索罗卡", "彼得罗扎沃茨克", "摩尔曼斯克" ]
function de_fl_count(state) {
	let n = 0
	for (const name of FL_BORDER_AREAS) {
		if (!OFF_MAP_AREAS[name])
			continue
		const g = area_grid(name)
		const held = state.units.some(us => us.grid === g && on_map(us.grid) &&
			side_of_unit(UNITS_BY_ID[us.id]) === "SU")
		if (!held)
			n++
	}
	return n
}

/* IX 的 Count：轴心控制的法国格数 + 已被消灭的法国单位数 */
function de_ix_count(state) {
	const ctrl = state.control || {}
	let n = 0
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (c.nation !== "法国北部" && c.nation !== "法国南部" &&
			c.nation !== "科西嘉岛")
			continue
		if (ctrl[h] === "AX")
			n++
	}
	for (const us of state.units) {
		const u = UNITS_BY_ID[us.id]
		/* 20.492：转化单位已不算法军（IX 的「被歼法军数」不计入） */
		if (u && u.nation === "FR" && !on_map(us.grid) && !is_ffc(state, us))
			n++
	}
	return n
}

/* IX 的替代档：与意大利接壤的法国边境格全部无人防守 */
function french_border_vs_italy_undefended(state) {
	let any = false
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (c.nation !== "法国北部" && c.nation !== "法国南部")
			continue
		if (!hex_neighbors(h).some(n => (data.geography.cells[n] || {}).nation === "意大利"))
			continue
		any = true
		const held = state.units.some(us => us.grid === h && on_map(us.grid) &&
			side_of_unit(UNITS_BY_ID[us.id]) === "AP")
		if (held)
			return false
	}
	return any
}

/* 原 AB 前置里的「挪威/丹麦的盟军控制港口」 */
function ap_nordic_base(state) {
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if ((state.control || {})[h] === "AP" && is_port_hex(h) &&
			(c.nation === "挪威" || c.nation === "丹麦"))
			return true
	}
	return false
}

/* RX 的「苏军进入保加利亚」替代档 */
function soviet_units_in_bulgaria(state) {
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		if (side_of_unit(UNITS_BY_ID[us.id]) !== "SU")
			continue
		const c = data.geography.cells[us.grid]
		if (c && c.nation === "保加利亚")
			return true
	}
	return false
}

/* 16.6 / 16.41：唯一掷骰入口。背叛方所有 DE 骰 +1（Always 类不受影响）。
 * 骰段支持：具体区间 / Count 型（Less than Count、≤ Count）/ 多档（rows）。 */
/* 某档骰段的「最高可成功骰值」：区间取上界，Less than Count 取 count−1，
 * ≤ Count 取 count，always 视为必成功。 */
function de_row_cap(state, roll) {
	if (roll === "always")
		return Infinity
	if (Array.isArray(roll))
		return roll[1]
	const n = roll.lt ? roll.lt(state) : roll.le(state)
	return roll.lt ? n - 1 : n
}

function de_spec(state, id) {
	const m = DE_META[de_base_id(id)]
	if (!Array.isArray(m.rows))
		return m.roll
	/* 多档骰段（2026-11-07 用户裁定）：在各条**前置成立**的档中，
	 * 取「算出来的可成功数值最大」的那一档（对玩家最有利的一档）。 */
	let best = null, bestCap = -Infinity
	for (const r of m.rows) {
		if (r.pre && !r.pre(state))
			continue
		const cap = de_row_cap(state, r.roll)
		if (cap > bestCap) {
			bestCap = cap
			best = r.roll
		}
	}
	return best === null ? m.rows[m.rows.length - 1].roll : best
}

function de_roll(state, side, id) {
	const meta = DE_META[de_base_id(id)]
	if (!meta || !meta.roll && !meta.rows)
		return { ok: true, value: null }
	const spec = de_spec(state, id)
	if (spec === "always")
		return { ok: true, value: null }
	let mod = (state.betrayed && state.betrayed[side]) ? 1 : 0
	if (typeof meta.mod === "function")
		mod += meta.mod(state)
	const raw = rng_d6(state)
	const value = raw + mod
	let ok, need
	if (Array.isArray(spec)) {
		need = spec[0] + "-" + spec[1]
		ok = typeof meta.ok === "function" ? meta.ok(value) :
			(value >= spec[0] && value <= spec[1])
	} else {
		/* Count 型：{ lt: fn } = Less than Count；{ le: fn } = ≤ Count */
		const n = spec.lt ? spec.lt(state) : spec.le(state)
		need = (spec.lt ? "< " : "≤ ") + n
		ok = spec.lt ? value < n : value <= n
		if (typeof meta.ok === "function")
			ok = meta.ok(value)
	}
	state.log.push(">DE " + id + "：掷 " + raw +
		(mod ? "（修正 " + mod + " → " + value + "）" : "") +
		" / 需要 " + need + (ok ? "，成功" : "，失败"))
	return { ok, value }
}

/* ---- 20.44 法国士气崩溃（2026-11-07，FA 归入自动流程）----
 * 波兰战败 + 轴心控制法国/比利时的大城市或马奇诺防线格。 */
function fr_demoralized(state) {
	if (!(state.defeated && state.defeated["波兰"]))
		return false
	const ctrl = state.control || {}
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (ctrl[h] !== "AX")
			continue
		if (c.nation === "比利时") {
			if ((c.city || []).some(x => x.size === "大城市"))
				return true
			continue
		}
		if (c.nation !== "法国北部" && c.nation !== "法国南部")
			continue
		if ((c.city || []).some(x => x.size === "大城市"))
			return true
		if (is_fortress_hex(h))
			return true
	}
	return false
}

/* 20.46 接受停战：法国战败 + 成立维希（南法/科西嘉/法属北非转中立） */
function establish_vichy(state) {
	state.flags = state.flags || {}
	state.flags.vichy_established = true
	state.flags.vichy_created = true
	const vichy = [ "法国南部", "科西嘉岛", "摩洛哥", "阿尔及利亚", "突尼斯" ]
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (c.nation && vichy.indexOf(c.nation) !== -1)
			state.control[h] = "中立"
	}
	for (const r of vichy)
		state.nation_status[r] = "中立"
	/* 20.482：维希自停战起即与轴心合作 */
	state.flags.vichy_cooperates = true
	state.cooperating = state.cooperating || {}
	state.cooperating["维希"] = "AX"
	state.log.push(">维希法国成立：法国南部与法属北非转为中立；20.482 与轴心合作")
}

function apply_de(state, side, id) {
	state.recent_joins = []
	const base = de_base_id(id)
	const mandate = de_mandate_of(id)
	const r = de_roll(state, side, id)
	if (!r.ok) {
		/* 「Reduce dieroll result by 1 per prior failure」：失败次数降低下次骰值 */
		if (id === "SB")
			state.flags.soviet_sb_fail = (state.flags.soviet_sb_fail || 0) + 1
		if (id === "S1")
			state.flags.soviet_s1_fail = (state.flags.soviet_s1_fail || 0) + 1
		if (id === "S2")
			state.flags.soviet_s2_fail = (state.flags.soviet_s2_fail || 0) + 1
		if (id === "RX")
			state.flags.rumania_rx_fail = (state.flags.rumania_rx_fail || 0) + 1
		/* p.90：YX 失败 → 「Allied YU automatically occurs now」 */
		if (base === "YX") {
			state.flags.yugoslavia_allied = true
			state.de_fired = state.de_fired || {}
			state.de_fired.YU = 1
			join_nation_side(state, "南斯拉夫", "AP", "DE YX 失败自动 YU")
			state.log.push(">DE YX 失败：南斯拉夫自动加入盟军（YU）")
		}
		state.log.push(">DE " + id + " 未发生")
		return
	}
	/* 2026-11-07 裁定：DE 一旦成功不再发生（ME 每委任地 1 次、MR 不限次 → once:false） */
	const meta = DE_META[base]
	if (meta && meta.once !== false) {
		state.de_fired = state.de_fired || {}
		state.de_fired[base] = 1
	}
	if (id === "S1")
		state.flags.red_army_s1_season = grand_season_index(state)
	if (id === "S2")
		state.flags.red_army_s2_season = grand_season_index(state)
	if (id === "XR") {
		state.flags.italy_xr_released = true
		state.log.push(">DE XR：意大利受限单位解禁（XR）")
		return
	}
	if (id === "IU") {
		state.flags.italy_iu_released = true
		state.log.push(">DE IU：意大利受限单位解禁（IU）")
		return
	}
	if (id === "PP") {
		state.flags.polish_partition = true
		for (const h in data.geography.cells) {
			const c = data.geography.cells[h]
			if (c.nation === "波兰东部" || c.nation === "波罗的海国家")
				state.control[h] = "SU"
		}
		state.log.push(">DE PP：苏联吞并东波兰与波罗的海三国")
	} else if (id === "CL") {
		state.flags.curzon_line = true
		state.log.push(">DE CL：苏联占领寇松线（获得 6 次免费铁路移动）")
	} else if (id === "SM") {
		apply_soviet_belligerence(state, "SM")
		state.log.push(">DE SM：苏联动员，加入盟军，东线激活")
	} else if (id === "SE") {
		state.flags.soviet_emergency = true
		/* 「Remaining Strategic Reserve units arrive next Production」 */
		soviet_reserves_arrive(state, "strat", true)
		state.log.push(">DE SE：苏联紧急状态，预备队开始抵达")
	} else if (id === "SG") {
		apply_soviet_belligerence(state, "SG")
		state.log.push(">DE SG：伟大卫国战争，苏联使用战时成本")
	} else if (id === "SR") {
		/* 「Deploy 1 Strategic Reserve unit in any valid Soviet arrival location」 */
		if (!soviet_reserves_arrive(state, "strat", false, 1))
			state.log.push(">DE SR：无剩余战略预备队可部署")
		state.log.push(">DE SR：苏联重部署战略预备队")
	} else if (base === "IX") {
		state.flags.italy_axis = true
		join_nation_side(state, "意大利", "AX", "DE IX 意大利加入轴心")
		deploy_italian_setup(state)
		if (state.front_active)
			state.front_active.MF = true
		state.log.push(">DE IX：意大利加入轴心，地中海战线激活（21.32）")
	} else if (base === "RB") {
		state.flags.rumania_ceded = true
		for (const h in data.geography.cells)
			if (data.geography.cells[h].nation === "比萨拉比亚")
				state.control[h] = "SU"
		state.log.push(">DE RB：苏联兼并比萨拉比亚（20.58），采用 1941 年苏罗边界")
	} else if (base === "RG") {
		state.flags.vienna_award = true
		for (const h in data.geography.cells)
			if (data.geography.cells[h].nation === "北特兰西瓦尼亚")
				state.control[h] = "AX"
		grant_pp(state, "AX", 5)
		state.cooperating = state.cooperating || {}
		state.cooperating["罗马尼亚"] = "AX"
		if (is_neutral_nation(state, "匈牙利"))
			join_nation_side(state, "匈牙利", "AX", "DE RG 维也纳裁决")
		state.log.push(">DE RG：维也纳裁决 —— 匈牙利获特兰西瓦尼亚并入轴（+5 PP）；罗马尼亚与轴心合作（+9 PP/月）")
	} else if (base === "YX") {
		state.flags.yugoslavia_axis = true
		join_nation_side(state, "南斯拉夫", "AX", "DE YX 亲轴南斯拉夫")
	} else if (base === "FX") {
		state.flags.finland_axis = true
		state.flags.winter_war = false
		state.flags.finnish_armistice = true
		state.cooperating = state.cooperating || {}
		state.cooperating["芬兰"] = "AX"
		grant_pp(state, "AX", 3)
		state.log.push(">DE FX：芬兰加入轴心（芬兰产能转轴心 +3 PP；冬季战争结束；外军可在芬兰全境）")
	} else if (id === "FL") {
		/* 20.64：芬兰成为「孤立的亲轴小国」——100% 战时（Peacetime）生产、
		 * 外军仅可进入 奥卢 / 佩萨莫 区域 */
		state.flags.finland_limited_war = true
		state.flags.finland_isolated = true
		state.flags.finnish_armistice = true
		state.cooperating = state.cooperating || {}
		state.cooperating["芬兰"] = "AX"
		join_nation_side(state, "芬兰", "AX", "DE FL 有限战争")
		if (state.front_active)
			state.front_active.NF = true
		state.log.push(">DE FL：芬兰有限战争开始（孤立亲轴小国；德军仅可入奥卢/佩萨莫）")
	} else if (base === "SX") {
		state.flags.spain_nationalist_axis = true
		join_nation_side(state, "西班牙", "AX", "DE SX 国民西班牙加入轴心")
	} else if (base === "VX") {
		state.flags.vichy_axis = true
		join_nation_side(state, "维希", "AX", "DE VX 维希加入轴心")
	} else if (base === "TB") {
		state.flags.total_blockade = true
		state.log.push(">DE TB：全面封锁（前置成立期间轴心 −5 PP/月）")
	} else if (base === "SC") {
		state.flags.sweden_cooperates = true
		state.flags.swedish_compliance = false
		state.flags.sweden_ore_lost = true
		grant_pp(state, "AP", 4)
		state.log.push(">DE SC：瑞典与盟军合作（盟军 +4 PP；瑞典顺从结束，轴心铁矿断绝）")
	} else if (base === "SW") {
		join_nation_side(state, "瑞典", "AP", "DE SW")
	} else if (base === "FI") {
		state.flags.finland_allied = true
		join_nation_side(state, "芬兰", "AP", "DE FI")
	} else if (base === "RE") {
		state.flags.republican_spain_allied = true
		join_nation_side(state, "西班牙", "AP", "DE RE 共和派")
		deploy_spanish_republicans(state)
	} else if (base === "SJ") {
		join_nation_side(state, "瑞典", "AX", "DE SJ")
		grant_pp(state, "AX", 6 + (state.flags.swedish_compliance ? 4 : 0))
		state.log.push(">DE SJ：瑞典加入轴心（+6 PP" +
			(state.flags.swedish_compliance ? "，另 +4 PP 顺从" : "") + "）")
	} else if (base === "BP") {
		state.flags.balkan_pact_done = true
		state.cooperating = state.cooperating || {}
		const ok2 = []
		for (const n of [ "保加利亚", "南斯拉夫" ])
			if (is_neutral_nation(state, n)) {
				state.cooperating[n] = "AX"
				ok2.push(n)
			}
		state.log.push(">DE BP：巴尔干协约 —— " +
			(ok2.length ? ok2.join("、") + " 与轴心合作" : "无新增合作国"))
	} else if (base === "AC") {
		state.flags.anti_comintern = true
		state.cooperating = state.cooperating || {}
		for (const n of [ "意大利", "西班牙" ])
			if (is_neutral_nation(state, n))
				state.cooperating[n] = "AX"
		state.log.push(">DE AC：反共产国际协定 —— 意大利与国民西班牙与轴心合作")
	} else if (base === "JI") {
		state.flags.soviet_ji = true
		state.log.push(">DE JI：日本介入远东（苏联基础产能永久 −10 PP；第 3/4 突击集团军不到达）")
	} else if (base === "ME") {
		apply_me(state, mandate)
	} else if (base === "MR") {
		apply_mr(state, mandate)
	} else if (base === "TC") {
		grant_pp(state, "AX", 5)
		state.flags.turkey_transit_ax = true
		state.log.push(">DE TC：土耳其与轴心合作（+5 PP；轴心获土耳其铁路通行权，但不得驻留）")
	} else if (base === "TX") {
		join_nation_side(state, "土耳其", "AX", "DE TX")
		if (state.front_active) {
			state.front_active.EF = true
			note_ef_open(state)
		}
		/* 表内：[Axis +5 PPs if no TC] */
		if (!(state.de_fired && state.de_fired.TC))
			grant_pp(state, "AX", 5)
		state.log.push(">DE TX：土耳其加入轴心，外军可入，东线激活")
	} else if (id === "SA") {
		state.flags.soviet_sa_pending = true
		state.flags.soviet_sa_season = grand_season_index(state)
		state.flags.soviet_sb_fail = 0
		state.log.push(">DE SA：苏联军工建设开始")
	} else if (id === "SB") {
		state.flags.soviet_sa_pending = false
		state.flags.soviet_sb_fail = 0
		state.flags.soviet_buildup = (state.flags.soviet_buildup || 0) + 1
		state.log.push(">DE SB：苏联军工建设完成（第 " +
			state.flags.soviet_buildup + " 次升级）")
	} else if (id === "S1" || id === "S2") {
		state.flags.red_army_reforms = id === "S1" ? 1 : 2
		state.log.push(">DE " + id + "：红军改革达成")
	} else if (id === "FA") {
		/* 已废弃：FL 20.44/20.46 自动流程接管（保留分支以兼容旧存档日志） */
		state.flags.armistice_france = true
		surrender_nation(state, "法国", "AX", " 停战（法国战役结束）",
			{ defection: false })
		establish_vichy(state)
	} else if (id === "VF") {
		/* p.89：VICHY Joins alliedS [becomes Free France] —— 20.49 */
		state.flags.free_france = true
		state.flags.vichy_cooperates = false
		if (state.cooperating)
			delete state.cooperating["维希"]
		state.nation_status["维希"] = "AP"
		state.nation_side = state.nation_side || {}
		state.nation_side["VF"] = "AP"
		for (const h of nation_hexes("维希"))
			if ((state.control || {})[h] === "中立")
				state.control[h] = "AP"
		/* 表内：Allied 2F automatically occurs NOW */
		state.flags.second_front = true
		state.second_front = true
		state.log.push(">DE VF：维希转为自由法国（20.49），前维希部队归盟军")
		state.log.push(">DE VF：第二战场（2F）立即自动出现")
	} else if (id === "RX") {
		join_nation_side(state, "罗马尼亚", "AX", "DE RX 维也纳裁决")
		state.flags.rumania_axis = true
	} else if (id === "HX") {
		join_nation_side(state, "匈牙利", "AX", "DE HX")
		state.flags.hungary_axis = true
	} else if (id === "BX") {
		join_nation_side(state, "保加利亚", "AX", "DE BX")
		state.flags.bulgaria_axis = true
	} else if (id === "3R") {
		state.flags.rumanian_3r_released = true
		state.log.push(">DE 3R：罗马尼亚第3集团军解禁")
	} else if (id === "WW") {
		state.flags.winter_war = true
		state.flags.winter_war_ym = grand_year_month(state)
		state.log.push(">DE WW：苏联发动冬季战争（双方仍中立）")
	} else if (id === "PW") {
		state.flags.phony_war = true
		state.log.push(">DE PW：假战生效；但泽与西波兰并入德国本土（20.1）")
	} else if (id === "FR") {
		state.flags.finnish_relief = true
		state.log.push(">DE FR：芬兰救济远征提议")
	} else if (id === "NP") {
		state.flags.norway_np = true
		state.demoralized = state.demoralized || {}
		state.demoralized["挪威"] = true
		state.log.push(">DE NP：挪威-芬兰远征提议，挪威士气崩溃")
	} else if (id === "NX") {
		state.flags.norway_expedition = true
		state.log.push(">DE NX：挪威远征批准，盟军可对挪威宣战")
	} else if (id === "AB") {
		state.flags.atlantic_barrage = true
		state.log.push(">DE AB：大西洋雷障，盟军 +5 PP/月")
	} else if (id === "EB") {
		state.flags.effective_blockade = true
		state.log.push(">DE EB：有效封锁，盟军 +5 PP/月")
	} else if (id === "NO") {
		join_nation_side(state, "挪威", "AP", "DE NO")
		state.flags.norway_allied = true
	} else if (id === "GR") {
		join_nation_side(state, "希腊", "AP", "DE GR")
		state.flags.greece_allied = true
	} else if (id === "YU") {
		join_nation_side(state, "南斯拉夫", "AP", "DE YU")
		state.flags.yugoslavia_allied = true
	} else if (id === "RU") {
		join_nation_side(state, "罗马尼亚", "AP", "DE RU")
		state.flags.rumania_allied = true
	} else if (id === "2F") {
		state.flags.second_front = true
		state.second_front = true
		state.log.push(">DE 2F：第二战场出现，盟军获得先手")
	} else if (id === "DS") {
		join_nation_side(state, "丹麦", "AX", "DE DS 威悉河演习")
		if (state.front_active)
			state.front_active.NF = true
	}
}

function enter_diplomacy_phase(state) {
	state.phase = "diplomacy"
	state.sel = null
	state.de_done = { AP: false, AX: false }
	state.de_side = "AP"
	state.active = "Allied Powers"
	state.log.push("", "外交阶段", ">盟军可执行 1 个外交事件")
}

/* 16.6：Allies/Soviets 需共同同意盟军 DE；AP 选择后由 SU 批准/否决。 */
function resolve_pending_de(state, approve) {
	const p = state.de_pending
	if (!p)
		return state
	if (approve) {
		apply_de(state, "AP", p.id)
		state.log.push(">苏联同意盟军外交事件 " + p.id)
		state.de_pending = null
		/* SM 后先让苏联调整到场的 Reserve Armies，再继续外交流程。 */
		if (start_soviet_reserve_deploy(state, "advance_de"))
			return state
		/* DE 参战也进入同一套新参战国生产交互；确认后再继续外交流程。 */
		if (start_recent_joins_phase(state, "advance_de"))
			return state
	} else {
		state.log.push(">苏联否决盟军外交事件 " + p.id)
	}
	state.de_done = state.de_done || {}
	state.de_done.AP = true
	state.de_pending = null
	state.de_side = "AX"
	state.active = "Axis Powers"
	state.log.push(">轴心可执行 1 个外交事件")
	return state
}

function advance_de(state) {
	state.de_done[state.de_side] = true
	if (state.de_side === "AP") {
		state.de_side = "AX"
		state.active = "Axis Powers"
		state.log.push(">轴心可执行 1 个外交事件")
		return state
	}
	state.log.push("外交阶段结束")
	enter_weather_phase(state)
	enter_command_phase(state, weather_first_role(state))
	return state
}

/* 19.5：21 个 Victory Cities（Berlin 计 2，权重合计 22）。
 * 2026-11-11 用户裁定：哥本哈根 0920、华沙 1426 是 VC；
 * 奥斯陆 0320、克拉科夫 1625 不是 VC（地图 `关键城市` 标记未参与任何规则，
 * 与判定不一致的地方按本表为准：1625 多标、1426 漏标）。 */
const VICTORY_CITIES = {
	"1321": { name: "柏林", weight: 2 },
	"0920": { name: "哥本哈根", weight: 1 },
	"2329": { name: "布加勒斯特", weight: 1 },
	"2527": { name: "索非亚", weight: 1 },
	"2225": { name: "贝尔格莱德", weight: 1 },
	"1924": { name: "布达佩斯", weight: 1 },
	"1126": { name: "柯尼斯堡", weight: 1 },
	"1426": { name: "华沙", weight: 1 },
	"1823": { name: "维也纳", weight: 1 },
	"1521": { name: "布拉格", weight: 1 },
	"2419": { name: "罗马", weight: 1 },
	"2018": { name: "米兰", weight: 1 },
	"1514": { name: "巴黎", weight: 1 },
	"3027": { name: "雅典", weight: 1 },
	"1116": { name: "阿姆斯特丹", weight: 1 },
	"1218": { name: "鲁尔", weight: 1 },
	"1019": { name: "汉堡", weight: 1 },
	"1719": { name: "慕尼黑", weight: 1 },
	"2730": { name: "伊斯坦布尔", weight: 1 },
	"2306": { name: "马德里", weight: 1 },
	"0425": { name: "斯德哥尔摩", weight: 1 },
}

/* 19.5：胜利城市必须处于 Rail/Sea Supply 才计入（9.3 铁路补给 + 15.4 海运补给）。
 * 先判铁路；非铁路时按「港口 → 己方铁路网港口」的 Sea Lane 判海运，
 * 已被 15.73 拦截切断的港口（`state.sea_supply_block`）不计。
 * 2026-11-11：原实现只看 `rail_network`（纯铁路），与 19.5 原文的
 * 「Victory Cities must be in Rail/Sea Supply」不符，现补海运一途。 */
function victory_city_in_supply(state, side, h, net) {
	const n = net || rail_network(state, side)
	if (n.has(h))
		return true
	if (!is_port_hex(h))
		return false
	if (state && state.sea_supply_block && state.sea_supply_block.has(h))
		return false
	return !!sea_lane_to_rail(state, side, h, n)
}

function victory_city_counts(state) {
	const out = { AX: 0, AP: 0, SU: 0, neutral: 0 }
	for (const side of [ "AX", "AP", "SU" ]) {
		const net = rail_network(state, side)
		for (const h in VICTORY_CITIES) {
			if ((state.control || {})[h] !== side)
				continue
			if (!victory_city_in_supply(state, side, h, net))
				continue
			out[side] += VICTORY_CITIES[h].weight
		}
	}
	for (const h in VICTORY_CITIES) {
		const c = (state.control || {})[h]
		if (c === "中立" || c === undefined)
			out.neutral += VICTORY_CITIES[h].weight
	}
	return out
}

function check_victory(state) {
	if (state.engine !== "grand" || state.phase === "game_over")
		return false
	const ym = grand_year_month(state)
	const ppAX = grand_monthly_pp(state, "AX")
	const ppAl = grand_monthly_pp(state, "AP") + grand_monthly_pp(state, "SU")
	/* 轴心决定性胜利：任一生产时点，轴心产能 ≥ 盟苏合计 2 倍 */
	if (ppAX >= ppAl * 2 && ppAl > 0) {
		end_grand_game(state, "axis", "轴心国决定性胜利：产能达到盟军+苏联的两倍。")
		return true
	}
	/* 柏林陷落 */
	const berlin = (state.control || {})["1321"]
	if (berlin === "AP" || berlin === "SU") {
		let msg = "盟军/苏军攻占柏林——"
		if (before_year_month(ym, 1944, 5))
			msg += "盟军决定性胜利。"
		else if (before_year_month(ym, 1944, 11))
			msg += "盟军重大胜利。"
		else if (before_year_month(ym, 1945, 5))
			msg += "盟军次要胜利。"
		else
			msg += "战争结束。"
		end_grand_game(state, berlin === "SU" ? "soviet" : "allied", msg)
		return true
	}
	/* 19.5：1944 剧本的 Victory Cities 判定 */
	if (state.victory_mode === "cities" &&
		(ym.year > 1945 || (ym.year === 1945 && ym.month >= 5))) {
		const vc = victory_city_counts(state)
		const axScore = vc.AX * 2
		const alliedScore = vc.AP + vc.SU
		let result = "draw", msg = "1945年5月 Victory Cities：平局。"
		if (axScore > alliedScore) {
			result = "axis"
			msg = "1945年5月 Victory Cities：轴心胜利（" + axScore + " : " + alliedScore + "）。"
		} else if (alliedScore > axScore) {
			result = "allied"
			msg = "1945年5月 Victory Cities：盟军胜利（" + alliedScore + " : " + axScore + "）。"
		}
		end_grand_game(state, result, msg)
		return true
	}
	/* 1945 年 5 月终局：按产能比 */
	if (ym.year > 1945 || (ym.year === 1945 && ym.month >= 5)) {
		let result = "draw", msg = "1945年5月终局：平局。"
		if (ppAX > ppAl) {
			result = "axis"
			msg = "1945年5月终局：轴心国重大胜利。"
		} else if (ppAX >= ppAl * 0.75) {
			result = "axis"
			msg = "1945年5月终局：轴心国次要胜利。"
		} else if (ppAX >= ppAl * 2 / 3) {
			result = "axis"
			msg = "1945年5月终局：轴心国边际胜利。"
		} else if (ppAl >= ppAX * 3) {
			result = "allied"
			msg = "1945年5月终局：盟军边际胜利。"
		}
		end_grand_game(state, result, msg)
		return true
	}
	return false
}

function theoretical_pp(state, side) {
	/* 全战役：按月收入计算（Basic Production + 控制城市/资源） */
	if (state.engine === "grand")
		return grand_monthly_pp(state, side)
	/* 基础 PP 按剧本（state.base_pp 由 setup 写入），东线值兼作缺省 */
	const bp = (state.base_pp && typeof state.base_pp[side] === "number")
		? state.base_pp[side] : (BASE_PP[side] || 0)
	let total = bp
	const net = rail_network(state, side)
	for (const h in PP_SRC) {
		if (!net.has(h))
			continue
		const v = PP_SRC[h]
		total += v.city + v.resource * (side === "AX" ? 2 : 1)
	}
	return total
}

function refresh_pp(state) {
	/* 全战役剧本暂不重算 PP：战线经济尚未接入，先保留剧本初始 PP。
	 * 东线两剧本维持原行为。 */
	if (state.engine === "grand")
		return
	state.pp = {
		AX: theoretical_pp(state, "AX"),
		SU: theoretical_pp(state, "SU"),
	}
}

/* 11.34 / 20.64：有 National Supply、但无 Rail/Sea Supply 的孤立小国，
 * 其国家 PP 单独记账、单独消费，不进入阵营 PP 池。 */
function nation_is_isolated(state, nation) {
	const meta = (data.nations || []).find(n => n.name === nation)
	if (!meta || meta.type !== "小国")
		return false
	const side = nation_side(state, nation)
	if ([ "AX", "AP", "SU" ].indexOf(side) === -1)
		return false
	if (state.flags && state.flags.finland_isolated && meta.code === "FI")
		return true
	const cap = CAPITAL_HEX_OF_NATION.get(nation)
	if (!cap || (state.control || {})[cap] !== side)
		return false
	const base = grand_base_supply_sources(state, side)
	const net = grand_rail_network_from(state, side, base)
	return !net.has(cap)
}

function isolated_nation_income(state, nation) {
	const side = nation_side(state, nation)
	const regions = NATION_REGIONS[nation] || [ nation ]
	let pp = 0
	for (const h in PP_SRC) {
		if ((state.control || {})[h] !== side)
			continue
		const c = (data.geography.cells || {})[h]
		if (!c || regions.indexOf(c.nation) === -1)
			continue
		const v = PP_SRC[h]
		pp += v.city + v.resource * (side === "AX" ? 2 : 1)
	}
	return pp
}

function collect_national_pp(state) {
	if (!is_grand(state))
		return
	state.national_pp = state.national_pp || {}
	for (const meta of (data.nations || [])) {
		if (meta.type !== "小国")
			continue
		if (!nation_is_isolated(state, meta.name))
			continue
		const inc = isolated_nation_income(state, meta.name)
		state.national_pp[meta.name] = (state.national_pp[meta.name] || 0) + inc
		if (inc)
			state.log.push(">" + meta.name + " 国家 PP +" + inc +
				"（现有 " + state.national_pp[meta.name] + "）")
	}
}

function unit_pp_available(state, side, u) {
	const meta = (data.nations_by_code || {})[u.nation]
	if (meta && nation_is_isolated(state, meta.name))
		return state.national_pp ? (state.national_pp[meta.name] || 0) : 0
	return current_pp(state, side)
}

function spend_unit_pp(state, side, u, front, cost) {
	const meta = (data.nations_by_code || {})[u.nation]
	if (meta && nation_is_isolated(state, meta.name)) {
		const have = state.national_pp ? (state.national_pp[meta.name] || 0) : 0
		if (have < cost)
			throw new Error(meta.name + " 国家 PP 不足")
		state.national_pp[meta.name] = have - cost
		return
	}
	spend_pp(state, side, front, cost)
}

function current_pp(state, side) {
	const v = state.pp && state.pp[side]
	if (typeof v === "number")
		return v
	const ip = state.initial_pp && state.initial_pp[side]
	return (typeof ip === "number") ? ip : INITIAL_PP[side]
}

/* 从指定战线扣 PP；该战线不足时从同阵营其他战线补足（暂不阻止，便于
 * 现有生产交互先跑通；接入 Allocation 限制后再收紧）。 */
function spend_pp(state, side, front, cost) {
	/* 21.46：NF 没有自己的战线 PP——在 NF 花费按 WF（盟军/轴心）或 EF（苏联）记账 */
	if (front === "NF")
		front = side === "SU" ? "EF" : "WF"
	const cur = current_pp(state, side)
	if (cur < cost)
		throw new Error("PP 不足")
	state.pp[side] = cur - cost
	const fp = state.front_pp && state.front_pp[side]
	if (!fp || typeof fp[front] !== "number")
		return
	let need = cost
	const take = f => {
		const t = Math.min(fp[f] || 0, need)
		fp[f] = (fp[f] || 0) - t
		need -= t
	}
	take(front)
	if (need > 0)
		for (const f of [ "WF", "EF", "MF", "NF" ])
			if (need > 0 && f !== front)
				take(f)
}

/* ---- 定时历史事件（2026-10-21 第六轮）----
 * 1939–41 的历史日程先以「脚本事件」落地；完整 DE/联盟反应链后续替换。
 * 每个事件只执行一次（state.events_done）。 */
function deploy_nation_units(state, code, side, regions, levels, keep) {
	const have = new Set(state.units.map(us => us.id))
	const zone = []
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (!c.nation)
			continue
		if (regions && regions.length && regions.indexOf(c.nation) === -1)
			continue
		if (state.control[h] !== side)
			continue
		if (is_engagement_hex(state, h))
			continue
		zone.push(h)
	}
	if (!zone.length) {
		for (const h in data.geography.cells)
			if (state.control[h] === side && data.geography.cells[h].nation)
				zone.push(h)
	}
	const stack = {}
	for (const us of state.units)
		stack[us.grid] = (stack[us.grid] || 0) + 1
	let seq = state.units.reduce((m, us) => Math.max(m, us.entry || 0), 0)
	const added = []
	for (const u of data.units) {
		if (u.nation !== code || have.has(u.id))
			continue
		/* 20.77：南斯拉夫经 DE/AR 只到一侧（克罗地亚 / 塞尔维亚） */
		if (keep && !keep.test(u.name || ""))
			continue
		const h = zone.find(x => (stack[x] || 0) < 3)
		if (!h)
			break
		/* 单位数据里的 level=0 是合法初设（如罗马尼亚卫戍 0/2），不能强行抬到 1。 */
		const baseLv = (u.level != null) ? u.level
			: (u.level_min != null ? u.level_min : 1)
		const minLv = (u.level_min != null) ? u.level_min : 1
		const lv = (levels && levels[u.id] != null) ? levels[u.id]
			: Math.max(minLv, baseLv)
		state.units.push({ id: u.id, grid: h, level: lv, entry: ++seq })
		stack[h] = (stack[h] || 0) + 1
		added.push(u.name)
	}
	if (added.length)
		state.log.push(">" + side_label(side) + " 部署 " + code + " 部队：" + added.join("、"))
}

/* 20.22：意大利参战部署。3 个 MF Residents 各占一个利比亚港口；
 * 1EA 在埃塞俄比亚（地图无该区，暂置阿尔巴尼亚）；20 Mech 下一生产到的黎波里。 */
function deploy_italian_setup(state) {
	const place = (id, h) => {
		const us = state.units.find(x => x.id === id)
		if (us)
			us.grid = h
	}
	place("1", "2419")
	place("49", "3419")
	place("53", "3524")
	place("54", "3428")
	place("51", "AREA:埃塞俄比亚")
	place("55", "")
	state.italy_mech_pending = true
	const homes = [ "2017", "2018", "2021", "2116", "2419", "2621", "2625" ]
	const used = {}
	let hi = 0
	for (const us of state.units) {
		if (!UNITS_BY_ID[us.id] || UNITS_BY_ID[us.id].nation !== "IT")
			continue
		if ([ "1", "48", "49", "51", "53", "54", "55" ].includes(String(us.id)))
			continue
		const h = homes[hi % homes.length]
		hi++
		us.grid = h
		used[h] = true
	}
	state.log.push(">意大利参战部署：3 个利比亚港口各 1 个 MF Resident，20 摩托化军下一生产到的黎波里")
}

function apply_timed_events(state, opts) {
	if (state.engine !== "grand")
		return false
	const defer = !!(opts && opts.deferProduction)
	if (defer)
		state.recent_joins = []
	const label = date_month_label(state, state.date_idx)
	state.events_done = state.events_done || {}
	for (const ev of grand1939.events || []) {
		if (ev.date !== label || state.events_done[ev.id])
			continue
		state.events_done[ev.id] = true

		if (ev.type === "annex" && ev.regions) {
			for (const h in data.geography.cells) {
				const c = data.geography.cells[h]
				if (c.nation && ev.regions.indexOf(c.nation) !== -1)
					state.control[h] = ev.side
			}
		}
		if (ev.type === "flag") {
			state.flags[ev.flag] = (ev.value === undefined) ? true : ev.value
			if (ev.flag === "winter_war" && state.flags.winter_war)
				state.flags.winter_war_ym = grand_year_month(state)
		}

		if (ev.type === "join_war") {
			if (ev.nation)
				state.nation_status[ev.nation] = ev.side
			if (ev.regions)
				for (const h in data.geography.cells) {
					const c = data.geography.cells[h]
					if (c.nation && ev.regions.indexOf(c.nation) !== -1)
						state.control[h] = ev.side
				}
			if (ev.front && state.front_active) {
				state.front_active[ev.front] = true
				if (ev.front === "EF")
					note_ef_open(state)
			}
			if (ev.nation === "美国") {
				state.flags = state.flags || {}
				state.flags.us_belligerent = true
				state.log.push(">20.32：美国参战，美军按英军规则运作")
			}
			if (ev.deploy) {
				const levels = (defer || !ev.nation) ? null
					: peacetime_levels(state, ev.deploy, ev.nation, ev.side)
				deploy_nation_units(state, ev.deploy, ev.side,
					ev.deploy_regions || ev.regions, levels)
				if (ev.nation === "意大利")
					deploy_italian_setup(state)
				if (defer && ev.nation &&
					peacetime_pp(state, ev.nation) > 0)
					state.recent_joins.push({
						nation: ev.nation,
						side: ev.side,
						reason: "定时参战",
					})
			}
		}
		if (ev.front && state.front_active) {
			state.front_active[ev.front] = true
			if (ev.front === "EF")
				note_ef_open(state)
		}
		if (ev.log)
			state.log.push(">" + ev.log)
	}
	return defer && !!(state.recent_joins && state.recent_joins.length)
}

/* ---- 宣战（16.4 简化版）----
 * 目标中立国立即加入对方阵营，控制权转为该阵营，并按 OB 池部署其部队。
 * 联盟反应链尚未接入；先提供可操作的 DoW 入口。 */
const CODE_BY_NATION = (() => {
	const m = {}
	for (const n of data.nations || [])
		m[n.name] = n.code
	/* 政治名与数据名不一致：政治流程用「维希」，国家表用「维希法国」（VF）。
	 * 此前缺少该别名，导致 surrender_nation(state,"维希") 直接 return，
	 * 维希永远不会投降/战败。 */
	m["维希"] = "VF"
	return m
})()

/* nation_hexes 只依赖静态地图数据：按国家名缓存，避免每次全表扫描
 * （sea_control_now → is_neutral_nation 会高频调用，1544 格全扫曾使单次
 *  view 耗时近 10 秒）。 */
const NATION_HEXES_CACHE = new Map()
function nation_hexes(nation) {
	if (NATION_HEXES_CACHE.has(nation))
		return NATION_HEXES_CACHE.get(nation)
	const regions = NATION_REGIONS[nation] || [ nation ]
	const out = []
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (c.nation && regions.indexOf(c.nation) !== -1)
			out.push(h)
	}
	NATION_HEXES_CACHE.set(nation, out)
	return out
}

/* 首都数据按政治国家命名（波兰/法国），地图按地区命名（波兰西部/法国北部）。 */
const NATION_REGIONS = {
	"波兰": [ "波兰西部", "波兰东部" ],
	"法国": [ "法国北部", "法国南部", "科西嘉岛" ],
	"德国": [ "德国" ],
	"意大利": [ "意大利" ],
	"英国": [ "英国" ],
	"维希": [ "法国南部", "科西嘉岛", "摩洛哥", "阿尔及利亚", "突尼斯" ],
	/* 1939 开局比萨拉比亚属罗马尼亚；DE RB 后才转归苏联。 */
	"罗马尼亚": [ "罗马尼亚", "比萨拉比亚" ],
	"芬兰": [ "芬兰" ],
	/* 20.92：波斯是政治国家，地图按南北两个地区拆分 */
	"波斯": [ "波斯南部", "波斯北部" ],
}

/* ---- 2.36 / 16.73 / 16.84 志愿军（Volunteer）----
 * 16.84：投降时本国 1 个单位（不在德/外国轴心单位及其 ZOC 格）被 1 cv
 * 志愿军取代；其余本国单位全部消灭。
 * 16.73：起义时放 1 cv 抵抗军（Maqui/Edes/Tito/挪威卫戍），只在本土活动。
 * 侧栏：盟军志愿军按伦敦（AP 网络）补给；苏军志愿军按苏方网络补给，
 * 因此这些算子的国籍代码取 AP/SU 一侧（FF/BR/SU），无需另建补给模型。 */
const VOLUNTEER_OF_NATION = {
	"法国": "268",
	"希腊": "269",
	"南斯拉夫": "267",
	"挪威": "135",
	"意大利": "266",
	"维希": "409",
	"罗马尼亚": "219",
	"保加利亚": "220",
	"匈牙利": "221",
}
/* 侧栏 * 注：维希 2 Mtn Cps（本项目按 1 个 FF2 山地军）在下次生产阶段
 * 到达 Algiers/Tunis。 */
const VOLUNTEER_DELAYED = { "维希": { id: "409", hex: "3010" } }

function nation_side(state, nation) {
	const regions = NATION_REGIONS[nation] || [ nation ]
	for (const r of regions) {
		const st = state.nation_status && state.nation_status[r]
		if (st)
			return st
	}
	return null
}

function is_neutral_nation(state, nation) {
	const st = state.nation_status && state.nation_status[nation]
	if (st && st !== "中立")
		return false
	return nation_hexes(nation).some(h => (state.control || {})[h] === "中立")
}

function neutral_targets(state, side) {
	const out = new Set()
	const seen = new Set()
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		if (side_of_unit(UNITS_BY_ID[us.id]) !== side)
			continue
		for (const n of hex_neighbors(us.grid)) {
			const c = data.geography.cells[n]
			if (!c || !c.nation || seen.has(c.nation))
				continue
			if (!is_neutral_nation(state, c.nation))
				continue
			/* 只对拥有国家代码的政治实体宣战（排除「波罗的海国家」等地理区域） */
			if (!CODE_BY_NATION[c.nation])
				continue
			seen.add(c.nation)
			out.add(c.nation)
		}
	}
	return [ ...out ].sort()
}

/* 16.5 联盟反应（简化表，仅收录会影响 1939–41 的关键联动）。
 * dr = [法国未战败, 法国已战败] 的触发骰上限；side 为加入方。 */
/* 16.5 联盟反应表：2026-11-04 按规则书 p.88 原表逐格转录，用户已核对 32 格。
 * 每格：{ n 被检查国, dr [法国未败, 法国已败]（null = 该阶段不反应）,
 *         tag "AX"/"AP" = 总是加入该方（原表 * / †）；省略 = 加入「新参战国」所在方,
 *         cond 额外前提：spain_republican / spain_nationalist / norway_axis }
 * 行序 = 原表行序；16.52 要求先检查表中最上方的 New Belligerent。 */
const REACTION_ROW_ORDER = [
	"意大利", "匈牙利", "南斯拉夫", "罗马尼亚", "保加利亚", "希腊",
	"比利时", "荷兰", "西班牙", "葡萄牙", "丹麦", "挪威", "瑞典", "芬兰",
]

const REACTION_TABLE = {
	"意大利": [
		{ n: "匈牙利", dr: [ 1, 1 ], tag: "AX" },
		/* 3R / —：仅在西班牙为共和派时 DR≤3 加入盟军；法国战败后不反应 */
		{ n: "西班牙", dr: [ 3, null ], tag: "AP", cond: "spain_republican" },
	],
	"匈牙利": [
		{ n: "意大利", dr: [ 2, 2 ] },
		{ n: "南斯拉夫", dr: [ 1, 1 ], tag: "AP" },
		{ n: "罗马尼亚", dr: [ 1, 1 ] },
	],
	"南斯拉夫": [
		{ n: "意大利", dr: [ 1, 1 ], tag: "AX" },
		{ n: "匈牙利", dr: [ 1, 2 ], tag: "AX" },
		{ n: "罗马尼亚", dr: [ 3, 2 ] },
		{ n: "保加利亚", dr: [ 1, 2 ], tag: "AX" },
		{ n: "希腊", dr: [ 2, 3 ], tag: "AP" },
	],
	"罗马尼亚": [
		{ n: "匈牙利", dr: [ 5, 5 ], tag: "AX" },
		{ n: "南斯拉夫", dr: [ 3, 2 ] },
		{ n: "保加利亚", dr: [ 3, 4 ], tag: "AX" },
		{ n: "希腊", dr: [ 1, 2 ], tag: "AP" },
	],
	"保加利亚": [
		{ n: "意大利", dr: [ 1, 1 ] },
		{ n: "希腊", dr: [ 2, null ], tag: "AP" },
	],
	"希腊": [
		{ n: "意大利", dr: [ 1, 1 ], tag: "AX" },
		{ n: "南斯拉夫", dr: [ 2, 2 ] },
		{ n: "罗马尼亚", dr: [ 1, null ] },
		{ n: "保加利亚", dr: [ 2, 2 ], tag: "AX" },
	],
	"比利时": [ { n: "荷兰", dr: [ 5, 1 ] } ],
	"荷兰": [ { n: "比利时", dr: [ 6, 1 ] } ],
	"西班牙": [
		{ n: "意大利", dr: [ 2, 2 ] },
		{ n: "葡萄牙", dr: [ 1, 1 ], tag: "AP" },
	],
	/* 3N / 5N：仅在西班牙为国民派时反应，加入轴心 */
	"葡萄牙": [ { n: "西班牙", dr: [ 3, 5 ], tag: "AX", cond: "spain_nationalist" } ],
	"丹麦": [ { n: "挪威", dr: [ 2, 2 ] } ],
	"挪威": [
		{ n: "丹麦", dr: [ 6, 6 ] },
		/* — / 1X：法国战败后 DR≤1，且仅当挪威属轴心时瑞典加入轴心 */
		{ n: "瑞典", dr: [ null, 1 ], tag: "AX", cond: "norway_axis" },
	],
	"瑞典": [
		{ n: "丹麦", dr: [ 4, 4 ] },
		{ n: "挪威", dr: [ 2, 2 ] },
		{ n: "芬兰", dr: [ 1, 1 ] },
	],
	"芬兰": [ { n: "瑞典", dr: [ 1, 1 ] } ],
}

/* 17.x 西班牙政权：默认国民派（历史结果），可由 flags 覆盖。
 * 表内 R = 仅当共和派（加入盟军）；N = 仅当国民派（加入轴心）。 */
function spain_regime(state) {
	if (state && state.flags) {
		if (state.flags.spain_republican)
			return "republican"
		if (state.flags.spain_nationalist)
			return "nationalist"
	}
	return "nationalist"
}

function alliance_cond_ok(state, cond) {
	if (!cond)
		return true
	if (cond === "spain_republican")
		return spain_regime(state) === "republican"
	if (cond === "spain_nationalist")
		return spain_regime(state) === "nationalist"
	if (cond === "norway_axis")
		return nation_side(state, "挪威") === "AX"
	return true
}

/* 16.32 Peacetime Production：中立国参战前以 1/4 战时产能积累，
 * 参战时把这些 PP 用于提升算子等级。 */
/* 1939 名义产值更正（用户 2026-11-08 核对）：
 * 丹麦 2、芬兰 2、瑞典 4；这些国家的城市/资源 PP 与 OB 卡名义值不一致。
 * 德国/苏联/AW 是阵营名义总值，见 grand_front_income 的阵营校正。 */
const NATION_NOMINAL_PP = {
	"丹麦": 2,
	"芬兰": 2,
	"瑞典": 4,
}

function nation_prod_pp(nation) {
	if (NATION_NOMINAL_PP[nation] != null)
		return NATION_NOMINAL_PP[nation]
	const regions = NATION_REGIONS[nation] || [ nation ]
	let pp = 0
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (!c.nation || regions.indexOf(c.nation) === -1)
			continue
		pp += ((c.pp && c.pp.city) || 0) + ((c.pp && c.pp.resource) || 0)
	}
	return pp
}

/* 16.32：某国累计的平时产能 = floor(月数 × 名义产能 / 4)。
 * 特例：
 *  - 挪威、丹麦、波罗的海国家没有平时生产；
 *  - 芬兰在冬季战争开始后，每月按名义产值全额累计（战前月份仍按 1/4）。 */
function peacetime_pp(state, nation) {
	const ym = grand_year_month(state)
	const months = Math.max(0, (ym.year - 1939) * 12 + (ym.month - 9))
	if (nation === "挪威" || nation === "丹麦" || nation === "波罗的海国家")
		return 0
	const nominal = nation_prod_pp(nation)
	if (nation === "芬兰" && state.flags && state.flags.winter_war) {
		const start = state.flags.winter_war_ym
			? Math.max(0, (state.flags.winter_war_ym.year - 1939) * 12 +
				(state.flags.winter_war_ym.month - 9))
			: 3 /* 1939-12 */
		const pre = Math.min(months, start)
		const full = Math.max(0, months - start)
		return Math.floor(pre * nominal / 4) + full * nominal
	}
	return Math.floor(months * nominal / 4)
}

/* 16.32：把某一国账户里的 PP 用于提升**该国**单位等级（按单位表顺序），
 * 返回 { levels, left, spent }。余数由调用方决定作废与否（16.52 子阶段作废）。
 * 与旧 `peacetime_levels` 的差别：若单位已在场且等级更高（例如合作单位），
 * 从当前等级起算，不会把等级降回去。 */
function peacetime_spend(state, code, nation, side, budget) {
	let left = Math.max(0, budget || 0)
	const levels = {}
	if (!left)
		return { levels, left: 0, spent: 0 }
	for (const u of data.units) {
		if (u.nation !== code)
			continue
		const us = state.units && state.units.find(x => x.id === u.id)
		const base = Math.max(1, u.level || 1)
		const cur = Math.max(base, us ? (us.level || 1) : 1)
		let lv = cur
		const max = Math.max(lv, u.level_max || lv)
		while (lv < max) {
			const cost = restore_cost_of(u, side, state)
			if (cost == null || cost > left)
				break
			left -= cost
			lv++
		}
		if (lv > cur)
			levels[u.id] = lv
	}
	return { levels, left, spent: Math.max(0, budget || 0) - left }
}

function peacetime_levels(state, code, nation, side, budget) {
	return peacetime_spend(state, code, nation, side,
		budget == null ? peacetime_pp(state, nation) : budget).levels
}

function join_nation_side(state, nation, side, reason, opts) {
	const targetSide = side
	state.nation_status[nation] = targetSide
	for (const h of nation_hexes(nation))
		if ((state.control || {})[h] === "中立")
			state.control[h] = targetSide
	const code = CODE_BY_NATION[nation]
	/* 16.52：联盟反应期间只记「已加入」，部署统一留到所有检查之后 */
	const deferDeploy = !!(opts && opts.deferDeploy)
	if (code && !deferDeploy) {
		state.nation_side = state.nation_side || {}
		state.nation_side[code] = targetSide
		RUNTIME_STATE = state
		/* 20.77：南斯拉夫分裂军队 —— DE/AR 只部署一侧；被宣战则 8 个全部防御 */
		let keep = null
		if (code === "YU") {
			if (reason === "被宣战") {
				state.yu_join = "all"
			} else {
				state.yu_join = targetSide
				keep = targetSide === "AX" ? /\(克\)/ : /\(塞\)/
			}
		}
		/* 16.32：先按基础等级部署；平时生产由玩家在 alliance_deploy 中花。 */
		deploy_nation_units(state, code, targetSide, [ nation ], null, keep)
		state.recent_joins = state.recent_joins || []
		state.recent_joins.push({ nation, side: targetSide, reason })
	} else if (code) {
		state.nation_side = state.nation_side || {}
		state.nation_side[code] = targetSide
		/* 20.77：被宣战的南斯拉夫 8 个军全部防御；部署留给 alliance_deploy。 */
		if (code === "YU" && reason === "被宣战")
			state.yu_join = "all"
	}
	if (nation === "苏联" && state.front_active) {
		state.front_active.EF = true
		note_ef_open(state)
	}
	/* 20.83 / DE DS：瑞典铁矿在瑞典顺从或加入一方后才归该方（开局为中立的
	 * 特殊处理见 setup 里的 AREA_START_NEUTRAL）。 */
	if (nation === "瑞典") {
		state.areas = state.areas || {}
		for (const n of [ "耶利瓦勒", "厄斯特松德" ])
			if (OFF_MAP_AREAS[n])
				state.areas[n] = targetSide
	}
	if ((nation === "意大利" || nation === "利比亚") && state.front_active)
		state.front_active.MF = true
	if ((nation === "挪威" || nation === "丹麦" || nation === "瑞典") && state.front_active)
		state.front_active.NF = true
	state.log.push(">" + nation + " 加入" + side_label(targetSide) +
		(reason ? "（" + reason + "）" : ""))
}

/* ---- 16.52 子阶段：新参战国部署调整 + 和平生产 ----
 * 规则要点：
 *  - 新参战国单位可**在本国领土内**自由调整（不得进交战格、堆叠 ≤ 3）；
 *  - 双方各自对新参战国套用 **Peacetime Production**（逐国结算，余数作废）；
 *  - **主动方完成并确认后，才轮到被动方**；双方都确认才回到指挥阶段。
 * 状态：alliance_last.prod = { nation: { pp, done } }，phase="alliance_deploy"。 */
function alliance_nations_of(state, side) {
	const al = state.alliance_last
	if (!al)
		return []
	return al.joined.filter(x => x.side === side).map(x => x.nation)
}

/* 16.52：部署顺序以**主动方**（发起宣战的一方）为先；`startSide` 是被宣战
 * 一方（新参战国加入的阵营），二者可能不同，不能混用。 */
function side_seat_of(side) {
	return side === "AX" ? "Axis Powers" : side === "AP" ? "Allied Powers" : "Soviet Union"
}

function alliance_deploy_side(state) {
	const al = state.alliance_last
	if (!al)
		return null
	/* 主动方先；主动方确认后才轮到被动方。没有新参战国的阵营直接跳过。 */
	const first = al.activeSide || al.startSide
	const order = first === "AP" ? [ "AP", "AX" ] : [ "AX", "AP" ]
	for (const side of order) {
		if (al.done[side])
			continue
		if (!alliance_nations_of(state, side).length)
			continue
		return side
	}
	return null
}

function alliance_unit_ok(state, us) {
	const al = state.alliance_last
	if (!al)
		return false
	const u = UNITS_BY_ID[us.id]
	if (!u)
		return false
	const n = nation_name_of_code(u.nation)
	const side = alliance_deploy_side(state)
	return !!side && alliance_nations_of(state, side).indexOf(n) !== -1
}

function alliance_move(state, id, to) {
	if (state.phase !== "alliance_deploy")
		throw new Error("当前不是新参战国部署阶段")
	if (!state.alliance_last)
		throw new Error("当前没有待调整的新参战国部署")
	const side = alliance_deploy_side(state)
	if (!side)
		throw new Error("双方都已完成部署确认")
	const us = state.units.find(x => x.id === String(id))
	if (!us || !alliance_unit_ok(state, us))
		throw new Error("只能调整本方本次新参战国的部队")
	const n = nation_name_of_code(UNITS_BY_ID[us.id].nation)
	const dest = String(to)
	if (us.grid === dest) {
		/* 点到自己所在格：等同取消点选 */
		state.sel = null
		return state
	}
	/* 同一国籍的地图外 Area 也是合法部署目标（16.52 + 18.x） */
	const areaName = dest.startsWith("AREA:") ? dest.slice(5) : null
	if (areaName) {
		const ad = OFF_MAP_AREAS[areaName]
		if (!ad || ad.nation !== UNITS_BY_ID[us.id].nation)
			throw new Error("只能在本国领土内调整部署")
		const capA = area_stack_limit(areaName)
		const occA = state.units.filter(x => area_of_grid(x.grid) === areaName).length
		if (occA >= capA)
			throw new Error("该区域堆叠已满（上限 " + capA + "）")
		us.grid = "AREA:" + areaName
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
		state.log.push(">16.52：" + n + " 部队调整至区域 " + areaName)
		/* 调整一次即结束该单位的点选（无需再点一次取消） */
		state.sel = null
		return state
	}
	if (nation_hexes(n).indexOf(dest) === -1)
		throw new Error("只能在本国领土内调整部署")
	if (is_engagement_hex(state, dest))
		throw new Error("不能部署到交战格")
	/* 堆叠上限沿用通用规则（1.45）：`stack_limit_for` 会给马耳他/直布罗陀
	 * 返 2（第二战场后盟军 4），其余为常规上限；此处不再硬编码 3。 */
	const capTo = stack_limit_for(dest, side, state)
	const occTo = state.units.filter(x => x.grid === dest).length
	if (occTo >= capTo)
		throw new Error("该格堆叠已满（上限 " + capTo + "）")
	us.grid = dest
	us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
	state.log.push(">16.52：" + n + " 部队调整至 " + hex_name(dest))
	/* 调整一次即结束该单位的点选（无需再点一次取消） */
	state.sel = null
	return state
}

/* 16.32：列出当前方可花**本国籍**和平生产 PP 提升的部队。
 * 平时生产 PP 只属于刚参战的该国，不能用于同阵营其他国家。 */
function alliance_restorable_units(state) {
	const al = state.alliance_last
	const side = alliance_deploy_side(state)
	if (!al || !side)
		return []
	const out = []
	for (const us of state.units) {
		if (!alliance_unit_ok(state, us))
			continue
		const u = UNITS_BY_ID[us.id]
		if (!u)
			continue
		const n = nation_name_of_code(u.nation)
		const rec = al.prod && al.prod[n]
		if (!rec || rec.done)
			continue
		const left = Math.max(0, rec.pp || 0)
		if (left <= 0)
			continue
		const areaName = area_of_grid(us.grid)
		if (areaName) {
			/* 16.32 Note：只有在有补给的本国 Area 才能投入平时生产。 */
			if ((state.areas || {})[areaName] !== side ||
				!area_connected(state, areaName) ||
				area_engaged(state, areaName))
				continue
		} else if (!on_map(us.grid)) {
			continue
		}
		const cur = typeof us.level === "number" ? us.level : 1
		const max = typeof u.level_max === "number" ? u.level_max : cur
		if (cur >= max)
			continue
		if (!areaName && is_engagement_hex(state, us.grid))
			continue
		const cost = unit_cost_total(state, side, u, us.grid, false)
		if (cost == null || cost <= 0 || cost > left)
			continue
		out.push({ id: us.id, cost })
	}
	return out
}

/* 16.32：由阵营玩家自己选择花哪一国、哪个单位的和平生产 PP；
 * 每点一次提升该单位 1 级，直到该国账户耗尽或单位满级。 */
function alliance_restore_unit(state, id) {
	const al = state.alliance_last
	if (!al)
		throw new Error("当前没有待结算的新参战国和平生产")
	if (state.phase !== "alliance_deploy")
		throw new Error("当前不是新参战国部署阶段")
	const side = alliance_deploy_side(state)
	if (!side)
		throw new Error("双方都已完成部署确认")
	const us = state.units.find(x => x.id === String(id))
	const u = us && UNITS_BY_ID[us.id]
	if (!us || !u || !alliance_unit_ok(state, us))
		throw new Error("只能提升本方本次新参战国的部队")
	const n = nation_name_of_code(u.nation)
	const rec = al.prod && al.prod[n]
	if (!rec)
		throw new Error(n + " 没有平时生产账户")
	if (rec.done)
		throw new Error(n + " 已完成和平生产结算")
	const areaName = area_of_grid(us.grid)
	if (areaName) {
		if ((state.areas || {})[areaName] !== side)
			throw new Error("只能在本方控制的 Area 内提升兵力")
		if (!area_connected(state, areaName))
			throw new Error("断补的 Area 不能投入平时生产")
		if (area_engaged(state, areaName))
			throw new Error("交战 Area 不能提升兵力")
	} else {
		if (!on_map(us.grid))
			throw new Error("只能提升地图上的新参战国部队")
		if (is_engagement_hex(state, us.grid))
			throw new Error("交战格不能提升兵力")
	}
	const cur = typeof us.level === "number" ? us.level : 1
	const max = typeof u.level_max === "number" ? u.level_max : cur
	if (cur >= max)
		throw new Error("该单位兵力已满")
	const cost = unit_cost_total(state, side, u, us.grid, false)
	if (cost == null)
		throw new Error("该单位不能提升兵力")
	if (cost > Math.max(0, rec.pp || 0))
		throw new Error(n + " 和平生产 PP 不足（剩余 " +
			Math.max(0, rec.pp || 0) + "）")
	rec.pp = Math.max(0, rec.pp || 0) - cost
	us.level = (us.level || 0) + 1
	al.raised = al.raised || {}
	const prev = al.raised[us.id]
	al.raised[us.id] = {
		base: prev ? prev.base : (us.level - 1),
		costs: (prev ? prev.costs : []).concat(cost),
	}
	state.log.push(">16.52：" + u.name + " 平时生产提升至 " + us.level +
		"（花费 " + cost + " PP，余 " + rec.pp + "）")
	return state
}

/* 16.52：撤回本阶段对该单位投入的平时生产（按最后一步退还 PP）。 */
function alliance_reduce_unit(state, id) {
	const al = state.alliance_last
	if (!al)
		throw new Error("当前没有待结算的新参战国和平生产")
	if (state.phase !== "alliance_deploy")
		throw new Error("当前不是新参战国部署阶段")
	const side = alliance_deploy_side(state)
	if (!side)
		throw new Error("双方都已完成部署确认")
	const us = state.units.find(x => x.id === String(id))
	const u = us && UNITS_BY_ID[us.id]
	if (!us || !u || !alliance_unit_ok(state, us))
		throw new Error("只能调整本方本次新参战国的部队")
	const n = nation_name_of_code(u.nation)
	const rec = al.prod && al.prod[n]
	if (!rec)
		throw new Error(n + " 没有平时生产账户")
	if (rec.done)
		throw new Error(n + " 已完成和平生产结算")
	const raised = al.raised && al.raised[us.id]
	if (!raised || !raised.costs.length)
		throw new Error("该单位没有可撤回的平时生产投入（不能低于刚部署时的兵力）")
	if (us.level <= raised.base)
		throw new Error("该单位兵力已回到参战时的水平")
	const refund = raised.costs[raised.costs.length - 1]
	raised.costs.pop()
	if (!raised.costs.length)
		delete al.raised[us.id]
	us.level = us.level - 1
	rec.pp = Math.max(0, rec.pp || 0) + refund
	state.log.push(">16.52：" + u.name + " 撤回平时生产，降至 " + us.level +
		"（退回 " + refund + " PP，余 " + rec.pp + "）")
	return state
}

/* 16.52 / 16.32：按**单个国家**结算平时生产。每个新参战国在
 * `alliance_last.prod[nation]` 有自己的 PP 账户；玩家通过
 * `alliance_restore` 自行决定怎么花，结算只把余数作废
 * （不能转到同阵营其他国家的账户，也不并入阵营 PP）。 */
function alliance_prod(state, nation) {
	const al = state.alliance_last
	if (!al)
		throw new Error("当前没有待结算的新参战国和平生产")
	if (state.phase !== "alliance_deploy")
		throw new Error("当前不是新参战国部署阶段")
	const joined = al.joined.find(x => x.nation === nation)
	if (!joined)
		throw new Error("该国不是本次联盟反应的新参战国")
	const side = joined.side
	if (alliance_deploy_side(state) !== side)
		throw new Error("还没轮到" + side_label(side) + "结算")
	const rec = al.prod && al.prod[nation]
	if (!rec)
		throw new Error("该国没有平时生产账户")
	if (rec.done)
		throw new Error(nation + " 已完成和平生产结算")
	/* 余数作废：账户清零，不并入阵营 PP；单位升级已由玩家选择并结算。 */
	const lost = Math.max(0, rec.pp || 0)
	rec.pp = 0
	rec.done = true
	state.log.push(">16.52：" + nation + " 和平生产结算，余 " +
		lost + " PP 作废")
	return { lost }
}

function alliance_confirm(state, side) {
	const al = state.alliance_last
	if (!al)
		throw new Error("当前没有待确认的新参战国部署")
	if (state.phase !== "alliance_deploy")
		throw new Error("当前不是新参战国部署阶段")
	if (alliance_deploy_side(state) !== side)
		throw new Error("还没轮到" + side_label(side) + "确认")
	/* 16.32：平时生产在部署前结算；所有新参战国都必须先结算完毕。 */
	const pending = alliance_nations_of(state, side).filter(n => {
		const rec = al.prod && al.prod[n]
		return rec && !rec.done
	})
	if (pending.length)
		throw new Error("请先结算以下新参战国的和平生产：" + pending.join("、"))
	al.done[side] = true
	state.log.push(">16.52：" + side_label(side) + " 完成新参战国部署并确认")
	const next = alliance_deploy_side(state)
	if (next) {
		state.active = side_seat_of(next)
		state.sel = null
		state.log.push(">16.52：轮到" + side_label(next) + "部署新参战国部队")
	} else {
		const prevPhase = al.prevPhase || "command"
		const prevActive = al.prevActive || side_seat_of(al.activeSide || al.startSide)
		const resume = al.resume
		state.alliance_last = null
		state.phase = prevPhase
		state.active = prevActive
		state.sel = null
		state.log.push(">16.52：双方均已确认，结束新参战国部署")
		/* DE 参战：回到外交阶段后继续原本的 advance_de 流程。 */
		if (resume === "advance_de" && state.phase === "diplomacy")
			advance_de(state)
		/* 定时参战：确认后继续本回合的增援/生产流程。 */
		else if (resume === "begin_turn")
			continue_grand_turn(state)
	}
	return al.done
}

/* 16.52：所有 New Belligerent 检查完毕后统一部署——主动方先、被动方后。
 * 注意：主动方 = 发起宣战、引发联盟反应的一方（可能是轴心），不一定盟军。
 * 16.32：这里只放基础等级；平时生产由 alliance_prod 按国逐国结算。 */
function deploy_new_belligerents(state, list, activeSide) {
	RUNTIME_STATE = state
	const order = list.filter(x => x.side === activeSide)
		.concat(list.filter(x => x.side !== activeSide))
	const firstSide = list.some(x => x.side === activeSide) ? activeSide
		: (activeSide === "AX" ? "AP" : "AX")
	state.log.push(">16.52：联盟反应检查完毕，由" + side_label(firstSide) +
		"先部署新参战国部队")
	for (const nb of order) {
		const code = CODE_BY_NATION[nb.nation]
		if (!code)
			continue
		let keep = null
		if (code === "YU") {
			/* 20.77：被宣战 → 8 个军全部防御；联盟反应/DE → 只到一侧。 */
			if (nb.reason === "被宣战") {
				state.yu_join = "all"
			} else {
				state.yu_join = nb.side
				keep = nb.side === "AX" ? /\(克\)/ : /\(塞\)/
			}
		}
		deploy_nation_units(state, code, nb.side, [ nb.nation ], null, keep)
	}
}

/* 16.32：为一组刚参战国建立分国平时生产账户（已合作单位不再获得）。 */
function peacetime_accounts(state, list) {
	const prod = {}
	for (const nb of list) {
		const code = CODE_BY_NATION[nb.nation]
		if (!code)
			continue
		const coop = !!(state.cooperating && state.cooperating[nb.nation])
		const pp = coop ? 0 : peacetime_pp(state, nb.nation)
		prod[nb.nation] = { pp, done: pp <= 0 }
	}
	return prod
}

/* 16.52：进入「新参战国部署 + 和平生产」子阶段。
 * 单位须已由调用方部署（联盟反应/被宣战在检查后统一部署；DE 参战在
 * join_nation_side 中即时部署到基础等级）。 */
function start_new_belligerent_phase(state, list, opts) {
	if (!list.length)
		return null
	const activeSide = (opts && opts.activeSide) || list[0].side
	const startSide = (opts && opts.startSide) || list[0].side
	const prod = peacetime_accounts(state, list)
	const has = side => list.some(x => x.side === side)
	state.alliance_last = {
		startSide,
		activeSide,
		prevActive: state.active,
		prevPhase: state.phase,
		resume: (opts && opts.resume) || null,
		joined: list.map(x => ({ ...x })),
		done: { AP: !has("AP"), AX: !has("AX") },
		prod,
		raised: {},
		ym: current_ym_key(state),
	}
	const firstSide = alliance_deploy_side(state)
	if (!firstSide)
		return null
	state.phase = "alliance_deploy"
	state.active = side_seat_of(firstSide)
	state.sel = null
	state.log.push(">16.52：进入新参战国部署阶段，由" +
		side_label(firstSide) + "先调整部署并结算平时生产")
	return firstSide
}

/* DE 参战：apply_de 期间 join_nation_side 记入 recent_joins；
 * 外交动作结束后统一进入同一套 alliance_deploy 生产交互。 */
function start_recent_joins_phase(state, resume) {
	const list = state.recent_joins || []
	state.recent_joins = []
	if (!list.length)
		return false
	return !!start_new_belligerent_phase(state, list, {
		activeSide: list[0].side,
		startSide: list[0].side,
		resume,
	})
}

/* 16.5 / 16.52：联盟反应连锁（2026-11-04 用户裁定）。
 * - 检查顺序按原表行序（REACTION_ROW_ORDER），先查表中最上方的 New Belligerent；
 * - 无 * / † 标记的格子加入「新参战国」所在方（正文 Yugo→Rumania 示例为据）；
 * - 16.41：背叛方只作废「有利于该方」的反应，倒向对方的照常发生；
 * - 不建模「新参战国待检查」状态（引擎顺序结算），只写日志。 */
function alliance_checks(state, startNation, startSide, activeSide, opts) {
	activeSide = activeSide || startSide
	const frDef = !!(state.defeated && state.defeated["法国"])
	const pending = new Map()
	pending.set(startNation, startSide)
	const checked = new Set()
	/* 16.52：被宣战国本体也是 New Belligerent；宣战路径把它一并放进
	 * alliance_deploy（直接调用 _alliance_checks 的测试默认不纳入）。 */
	const joined = (opts && opts.startNew)
		? [ { nation: startNation, side: startSide, reason: "被宣战" } ]
		: []
	for (;;) {
		const cur = REACTION_ROW_ORDER.find(n => pending.has(n) && !checked.has(n))
		if (!cur)
			break
		checked.add(cur)
		const curSide = pending.get(cur)
		for (const link of REACTION_TABLE[cur] || []) {
			if (!alliance_cond_ok(state, link.cond))
				continue
			if (!is_neutral_nation(state, link.n))
				continue
			const cap = frDef ? link.dr[1] : link.dr[0]
			if (!cap)
				continue
			const side = link.tag || curSide
			/* 16.41：只作废「有利于背叛方」的那部分反应 */
			if (state.betrayed && state.betrayed[side]) {
				state.log.push(">16.41：" + link.n + " 的联盟反应作废（本将加入" +
					side_label(side) + "）")
				continue
			}
			const roll = rng_d6(state)
			state.log.push(">联盟反应：" + link.n + " 掷 " + roll + " / 需要 ≤" + cap +
				"（加入" + side_label(side) + "）")
			if (roll <= cap) {
				/* 16.52：只记「加入」，部署留到全部检查之后 */
				join_nation_side(state, link.n, side, "联盟反应",
					{ deferDeploy: true })
				joined.push({ nation: link.n, side })
				pending.set(link.n, side)
			}
		}
	}
	/* 16.52：所有 New Belligerent 检查完毕，统一部署（主动方先、被动方后） */
	if (joined.length) {
		deploy_new_belligerents(state, joined, activeSide)
		start_new_belligerent_phase(state, joined, {
			activeSide,
			startSide,
		})
	}
}

/* ---- 20.92 中东委任地（2026-11-07 用户裁定，C 批）----
 * 4 个委任地：叙利亚(大马士革 3337)、伊拉克(巴格达 3442)、
 * 巴勒斯坦(耶路撒冷 3436)、波斯(首都 = 地图外 Area「德黑兰」)。
 * 亲轴兵力：巴勒斯坦 111（0→1 卫戍）、伊拉克 106（1→2）、
 *           叙利亚 109/110（1→3）、波斯 107/108（1→2）。
 * ME：每委任地最多成功 1 次 → state.me_done[地]；MR：可反复 → state.mr_done[地] 计数。
 * 21.396 背叛豁免逐地：只有「已在 me_done」或「已由轴心控制」的委任地豁免。 */
const ME_MANDATE_INFO = {
	叙利亚: { capital: "3337", code: "SY", units: [ "109", "110" ], me: true },
	伊拉克: { capital: "3442", code: "IR", units: [ "106" ], me: true },
	巴勒斯坦: { capital: "3436", code: "PL", units: [ "111" ], me: false },
	波斯: { capital: "德黑兰", code: "PE", units: [ "107", "108" ], me: true, area: true },
}
const ME_MANDATE_NAMES = Object.keys(ME_MANDATE_INFO)
/* 波斯入轴时一并转归轴心的地图外 Area（东北区） */
const ME_PERSIA_AREAS = [ "德黑兰", "库姆", "马什哈德", "克尔曼" ]
/* 委任地在地图上的地区名（波斯拆成南北两片） */
const ME_MANDATES = [ "叙利亚", "伊拉克", "巴勒斯坦", "波斯南部", "波斯北部" ]

function mandate_of_region(nation) {
	if (!nation)
		return null
	if (nation === "波斯南部" || nation === "波斯北部")
		return "波斯"
	return ME_MANDATE_INFO[nation] ? nation : null
}

function mandate_hexes(mandate) {
	return nation_hexes(mandate)
}

function mandate_me_done(state, mandate) {
	return !!(state.me_done && state.me_done[mandate])
}

function mandate_capital_side(state, mandate) {
	const d = ME_MANDATE_INFO[mandate]
	if (!d)
		return null
	if (d.area) {
		/* 波斯的 Area 在数据里默认归 PE（轴心侧），未入轴前不能算「轴心控制的首都」；
		 * 只有波斯入轴、或轴心部队真的占着该 Area 时才算。 */
		if (nation_side(state, "波斯") !== "AX" && !mandate_me_done(state, "波斯")) {
			const g = "AREA:" + d.capital
			const occupied = state.units.some(us => us.grid === g &&
				side_of_unit(UNITS_BY_ID[us.id]) === "AX")
			return occupied ? "AX" : null
		}
		return (state.areas || {})[d.capital] || null
	}
	return (state.control || {})[d.capital] || null
}

/* 委任地当前是否由盟军控制（无轴心控制格，且至少一格归 AP/SU） */
function mandate_allied_held(state, mandate) {
	const hs = mandate_hexes(mandate)
	if (!hs.length)
		return false
	const ctrl = state.control || {}
	if (hs.some(h => ctrl[h] === "AX"))
		return false
	return hs.some(h => ctrl[h] === "AP" || ctrl[h] === "SU")
}

/* 境内（含基地格）是否有盟军/苏军单位 —— MR 的前置 */
function mandate_has_allied_unit(state, mandate) {
	const hs = new Set(mandate_hexes(mandate))
	for (const us of state.units) {
		if (!on_map(us.grid) || !hs.has(us.grid))
			continue
		const s = side_of_unit(UNITS_BY_ID[us.id])
		if (s === "AP" || s === "SU")
			return true
	}
	return false
}

/* 曾入轴、现已被盟军征服的委任地 → MR 可再次发生（用户 11-07 口径） */
function mandate_reconquered(state, mandate) {
	if (!mandate_me_done(state, mandate) && !(state.mr_done && state.mr_done[mandate]))
		return false
	if (!mandate_allied_held(state, mandate))
		return false
	const hs = new Set(mandate_hexes(mandate))
	return !state.units.some(us => on_map(us.grid) && hs.has(us.grid) &&
		side_of_unit(UNITS_BY_ID[us.id]) === "AX")
}

/* ME 的可指定清单：未成功过；波斯另需「另一地已成功 + 苏联已参战」 */
function me_mandate_options(state) {
	const out = []
	for (const m of ME_MANDATE_NAMES) {
		const d = ME_MANDATE_INFO[m]
		if (!d.me || mandate_me_done(state, m))
			continue
		if (m === "波斯") {
			const other = Object.keys(state.me_done || {}).length > 0
			if (!other || !state.flags.soviet_mobilized)
				continue
		}
		out.push(m)
	}
	return out
}

/* MR 的可指定清单：巴勒斯坦（殖民地）或「曾入轴又被征服」的委任地 */
function mr_mandate_options(state) {
	const out = []
	for (const m of ME_MANDATE_NAMES) {
		if (!mandate_allied_held(state, m))
			continue
		if (mandate_has_allied_unit(state, m))
			continue
		if (m === "巴勒斯坦" || mandate_reconquered(state, m))
			out.push(m)
	}
	return out
}

/* ME 的 Count：轴心控制的利比亚/埃及大港口数 */
const AX_MANDATE_MAJOR_PORTS = [ "3419", "3524", "3532", "3635" ]
function de_me_count(state) {
	const ctrl = state.control || {}
	return AX_MANDATE_MAJOR_PORTS.filter(h => ctrl[h] === "AX").length
}

/* TC 的 Count：轴心控制的委任地首都数 */
function de_tc_count(state) {
	return ME_MANDATE_NAMES.filter(m => mandate_capital_side(state, m) === "AX").length
}

/* TX 的 Count：土耳其边境上无人防守的苏联城市数（巴统/列宁纳坎/埃里温/纳希切万） */
const TURKEY_BORDER_SU_CITIES = [ "2641", "2742", "2843", "2943" ]
function de_tx_count(state) {
	const ctrl = state.control || {}
	let n = 0
	for (const h of TURKEY_BORDER_SU_CITIES) {
		if (ctrl[h] !== "SU")
			continue
		const held = state.units.some(us => us.grid === h &&
			side_of_unit(UNITS_BY_ID[us.id]) === "SU")
		if (!held)
			n++
	}
	return n
}

/* 一次性 PP 奖励（TC = +5、TX 无 TC 时 +5）：直接进本土战线并同步总数 */
function grant_pp(state, side, n) {
	state.pp = state.pp || {}
	const fp = state.front_pp && state.front_pp[side]
	if (!fp) {
		state.pp[side] = (state.pp[side] || 0) + n
		return
	}
	const home = side === "SU" ? "EF" : "WF"
	fp[home] = (fp[home] || 0) + n
	state.pp[side] = fp.WF + fp.EF + fp.MF + fp.NF
	state.pp_start = state.pp_start || {}
	state.pp_start[side] = state.pp[side]
}

/* ---- 16.6 B 批：盟军/轴心新增外交事件的前置判定 ---- */

/* 某国全部港口是否都由盟军控制（EB 的「挪威或丹麦全部海军基地」） */
function all_ports_allied(state, nation) {
	let any = false
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (c.nation !== nation || !is_port_hex(h))
			continue
		any = true
		if ((state.control || {})[h] !== "AP")
			return false
	}
	return any
}

/* 16.3 AB：盟军海权 + 挪威/丹麦的盟军港口 */
function ab_active(state) {
	return naval_supremacy(state) === "AP" && ap_nordic_base(state)
}

/* EB：苏联参战 + 苏伊士 + 直布罗陀 + 挪威或丹麦全部海军基地归盟军 */
function eb_active(state) {
	if (!(state.flags && state.flags.soviet_mobilized))
		return false
	const c = state.control || {}
	if (c["3635"] !== "AP" || c["2804"] !== "AP")
		return false
	return all_ports_allied(state, "挪威") || all_ports_allied(state, "丹麦")
}

/* TB：EB 成立 + 盟军海权 + 轴心在大西洋沿岸没有铁路补给内的港口 */
function tb_active(state) {
	if (!eb_active(state) || naval_supremacy(state) !== "AP")
		return false
	const net = grand_rail_network(state, "AX")
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (!is_port_hex(h) || (state.control || {})[h] !== "AX")
			continue
		const basins = (c.seas || []).map(sea_basin)
		if (basins.indexOf("大西洋海盆") === -1)
			continue
		if (net.has(h))
			return false
	}
	return true
}

/* RS：S'42 之后、巴尔干绥靖、无 JI、印度无盟军单位 → 盟军 −10 PP */
const INDIA_AREAS = [ "卡拉奇", "旁遮普", "俾路支斯坦" ]
function rs_active(state) {
	if (!(state.flags && state.flags.rising_sun))
		return false
	if (state.flags.soviet_ji)
		return false
	if (!strategic_state(state).balkansPacified)
		return false
	const ym = grand_year_month(state)
	if (!at_least_ym(ym, 1942, 6))
		return false
	for (const a of INDIA_AREAS) {
		const g = area_grid(a)
		if (state.units.some(us => us.grid === g &&
			side_of_unit(UNITS_BY_ID[us.id]) === "AP"))
			return false
	}
	return true
}

/* ---- 16.6 剩余 6 个事件（RB/RG/YX/FX/SX/VX）的前置判定 ---- */

/* 指定地区内是否有盟军/苏军单位 */
function allied_units_in_regions(state, regions) {
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		const c = data.geography.cells[us.grid]
		if (!c || !c.nation || regions.indexOf(c.nation) === -1)
			continue
		const s = side_of_unit(UNITS_BY_ID[us.id])
		if (s === "AP" || s === "SU")
			return true
	}
	return false
}

/* 「全部法国由轴心控制」：法国北部 + 法国南部的每一格都是 AX */
function all_of_france_axis(state) {
	const ctrl = state.control || {}
	for (const h in data.geography.cells) {
		const n0 = data.geography.cells[h].nation
		if (n0 !== "法国北部" && n0 !== "法国南部")
			continue
		if (ctrl[h] !== "AX")
			return false
	}
	return true
}

/* 「轴心北非胜利」：利比亚/埃及与法属北非的 6 个大港全归轴心（17.61） */
function axis_north_africa_victory(state) {
	if (state.flags && state.flags.axis_north_africa_victory)
		return true
	const ctrl = state.control || {}
	return NA_PORTS.every(h => ctrl[h] === "AX")
}

function deploy_spanish_republicans(state) {
	const zone = []
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (c.nation === "西班牙" && (state.control || {})[h] === "AP" &&
			!is_engagement_hex(state, h))
			zone.push(h)
	}
	const order = [ ...SPANISH_RED_MAJOR ].concat(zone.sort())
	let seq = Math.max(0, ...state.units.map(x => x.entry || 0))
	const added = []
	for (const id of SPANISH_REP_IDS) {
		if (state.units.some(us => us.id === id))
			continue
		const u = UNITS_BY_ID[id]
		const h = order.find(x => zone.indexOf(x) !== -1 &&
			state.units.filter(us => us.grid === x).length < 3)
		if (!h)
			break
		state.units.push({ id, grid: h, level: Math.max(1, +(u.level_min || 1)),
			entry: ++seq, volunteer: { nation: "西班牙", home: "adjacent" } })
		added.push(u.name)
	}
	if (added.length)
		state.log.push(">20.74：西班牙共和部队部署：" + added.join("、"))
}


function apply_me(state, mandate) {
	const d = ME_MANDATE_INFO[mandate]
	if (!d) {
		state.log.push(">DE ME：未指定有效委任地")
		return
	}
	join_nation_side(state, mandate, "AX", "DE ME 中东起义")
	if (d.area) {
		state.areas = state.areas || {}
		for (const a of ME_PERSIA_AREAS)
			state.areas[a] = "AX"
	}
	state.me_done = state.me_done || {}
	state.me_done[mandate] = state.turn || 1
	state.mandate_join_at = state.mandate_join_at || {}
	state.mandate_join_at[mandate] = state.turn || 1
	state.flags.me_uprising = true
	state.log.push(">DE ME：" + mandate + " 起义加入轴心（此后盟军对其宣战不算背叛）")
}

/* MR 成功：指定委任地叛乱，首都放 1 个 cadre 级本国单位（可反复） */
function apply_mr(state, mandate) {
	const d = ME_MANDATE_INFO[mandate]
	if (!d) {
		state.log.push(">DE MR：未指定有效委任地")
		return
	}
	state.mr_done = state.mr_done || {}
	state.mr_done[mandate] = (state.mr_done[mandate] || 0) + 1
	const grid = d.area ? "AREA:" + d.capital : d.capital
	const id = (d.units || []).find(uid => !state.units.some(us => us.id === uid))
	const u = id ? UNITS_BY_ID[id] : null
	if (u) {
		state.units.push({
			id, grid, level: Math.max(0, +(u.level_min || 0)),
			entry: Math.max(0, ...state.units.map(x => x.entry || 0)) + 1,
			rebel: true,
		})
		state.log.push(">DE MR：" + mandate + " 叛乱，" + u.name + " 在 " +
			(hex_name(grid) || d.capital) + " 出现（骨干强度）")
	} else {
		state.log.push(">DE MR：" + mandate + " 叛乱（本国部队已用尽，仅记叛乱）")
	}
	state.flags.mideast_uprising = true
}

/* 16.41（用户 2026-11-07 确认，共 14 国）：1939 剧本的「亲轴心小国」名单。
 * 轴心对其中任一国宣战 = Betrayal，即使它此刻仍是中立。
 * 注：经 DE SJ（瑞典入轴）/ BP（保加利亚·南斯拉夫合作）/ AC（意大利·国民西班牙合作）
 * 已站到轴心一侧的国家，本来就会走 `nation_side === "AX"` 或 `state.cooperating === "AX"`
 * 两条分支判定为背叛，这里只是把「尚未表态但亲轴」的国家补齐。 */
const PRO_AXIS_MINORS = new Set([
	"意大利", "芬兰", "维希法国", "维希", "匈牙利", "保加利亚", "葡萄牙",
	"西班牙", "瑞典", "土耳其", "伊拉克", "波斯", "巴勒斯坦", "叙利亚",
	"罗马尼亚",
])

function declare_war_on(state, side, nation) {
	/* 20.52：轴心对苏联宣战走专用路径，不套用普通中立国并入 AP 的逻辑。 */
	if (nation === "苏联") {
		declare_war_on_soviet(state, side)
		return
	}
	const targetSide = side === "AX" ? "AP" : "AX"
	/* 16.41 Betrayal：轴心攻击维希/亲轴中立，或盟军攻击中立（除 2F/挪威/ME） */
	if (!state.betrayed)
		state.betrayed = {}
	/* 20.521 侧栏：轴心对共和西班牙宣战会取消对苏联的 Surprise。 */
	if (side === "AX" && nation === "西班牙" &&
		spain_regime(state) === "republican")
		state.flags.axis_dow_republican_spain = true
	const st = nation_side(state, nation)
	const wasNeutral = state.nation_status[nation] === "中立"
	/* 宣战前的中立判定（join_nation_side 会先改控制权，须提前取） */
	const neutralAtStart = is_neutral_nation(state, nation)
	/* 16.41：轴心对亲轴/合作中立或其他轴心国宣战 = Betrayal */
	/* 16.41：轴心对「亲轴/合作中立」或「已是轴心国」宣战 = Betrayal。
	 * 用户 2026-11-07 补正：只有**直接**宣战亲轴小国或与轴心合作的小国才算；
	 * 因联盟反应被拉进对立阵营的国家（已不是中立）不算背叛，
	 * 故名单分支要求 neutralAtStart。 */
	const wasAxis = is_grand(state) &&
		(st === "AX" || (state.cooperating && state.cooperating[nation] === "AX") ||
			(PRO_AXIS_MINORS.has(nation) && neutralAtStart))
	if (side === "AX" && wasAxis)
		state.betrayed.AX = true	/* 16.731：轴心背叛维希（对维希宣战）→ 16.41 Betrayal，且法国可随时起义 */
	if (side === "AX" && nation === "维希" && state.flags &&
		(state.flags.vichy_created || state.flags.vichy_established)) {
		state.betrayed.AX = true
		state.flags.vichy_betrayed = true
		state.log.push(">16.731：轴心背叛维希，法国可随时起义")
	}
	/* 16.41 盟军背叛的例外（用户 2026-11-04 裁定）：DE NX 下的挪威、DE ME 下的
	 * 中东委任地、2F 之后对「与轴心合作的小国」宣战，均不构成背叛。 */
	const apExempt =
		(nation === "挪威" && !!(state.flags && state.flags.norway_expedition)) ||
		/* 21.396（2026-11-07 逐地裁定）：只有已入轴 / 已记入 me_done 的委任地豁免 */
		(() => {
			const m = mandate_of_region(nation)
			if (!m)
				return false
			if (mandate_me_done(state, m))
				return true
			return nation_side(state, m) === "AX"
		})() ||
		(!!(state.flags && state.flags.second_front) &&
			!!(state.cooperating && state.cooperating[nation] === "AX"))
	if ((wasNeutral || neutralAtStart) && side === "AP" && !apExempt)
		state.betrayed.AP = true
	if (state.betrayed[side])
		state.log.push(">" + side_label(side) + " 背叛，未来联盟反应/DE 受罚")
	join_nation_side(state, nation, targetSide, "被宣战", { deferDeploy: true })
	/* 20.16 Axis Surprise：轴心对中立国宣战 → 该国本半月被突袭。
	 * 20.17：轴心已背叛则不再有突袭（只影响之后的宣战）。 */
	if (side === "AX" && !state.betrayed.AX && (wasNeutral || neutralAtStart)) {
		state.surprised = state.surprised || {}
		state.surprised[nation] = state.turn || 0
		state.log.push(">20.16：" + nation + " 被突袭（本半月）")
	}
	/* 被宣战的轴心国领土转为对方控制 */
	if (wasAxis)
		for (const h of nation_hexes(nation))
			state.control[h] = targetSide
	state.log.push(">" + side_label(side) + " 对 " + nation + " 宣战；" +
		side_label(targetSide) + " 接管其防务")
	alliance_checks(state, nation, targetSide, side, { startNew: true })
}

/* 20.16：某国本半月是否处于 Axis Surprise 状态 */
function is_surprised(state, nation) {
	return !!(state && state.surprised &&
		state.surprised[nation] === (state.turn || 0))
}

/* 20.16：某格是否属于「本半月被突袭的国家」的领土。
 * 按字面口径判定（不对 1416 之类做特判）：法国驻军若处在他国领土，
 * 该领土的国家被突袭时同样受 20.16 约束（20.41/20.72 Sedan 即此情形）。 */
/* 1.44：Fortified Ports（六边形锚标）只在 NF 的 5 个港口：
 * Trondheim（Area）、Oslo 0320、Göteborg 0721、Karlskrona 0823、Stockholm 0425。
 * 免疫 Surprise——守军被突袭时仍可击退海上登陆。 */
const FORTIFIED_PORT_HEXES = new Set([ "0320", "0721", "0823", "0425" ])
const FORTIFIED_PORT_AREAS = new Set([ "特隆赫姆" ])

function is_fortified_port(state, h) {
	const area = area_of_grid(h)
	if (area)
		return FORTIFIED_PORT_AREAS.has(area)
	return FORTIFIED_PORT_HEXES.has(String(h))
}

function surprised_territory(state, hex) {
	const c = (data.geography.cells || {})[hex]
	if (!c || !c.nation)
		return false
	/* 1.44：要塞港不被 Surprise */
	if (is_fortified_port(state, hex))
		return false
	for (const nation of Object.keys(state.surprised || {})) {
		if (!is_surprised(state, nation))
			continue
		const regions = NATION_REGIONS[nation] || [ nation ]
		if (regions.indexOf(c.nation) !== -1)
			return true
	}
	return false
}

function cost_side_for(side, state) {
	/* 11.7：苏军在 GPW 前使用 Allied 成本，GPW 后切换 Soviet 成本 */
	if (is_grand(state) && side === "SU" && state &&
		!(state.flags && state.flags.great_patriotic_war))
		return "AP"
	return side
}

function restore_cost_of(u, side, state) {
	const rc = stats.restore_cost && stats.restore_cost[u.type]
	return rc ? rc[cost_side_for(side, state)] : null
}

function rebuild_cost_of(u, side, state) {
	const rc = stats.rebuild_cost && stats.rebuild_cost[u.type]
	return rc ? rc[cost_side_for(side, state)] : null
}

function rebuildable_units(state, side) {
	const out = []
	for (const us of state.units) {
		const u = UNITS_BY_ID[us.id]
		/* 待部署增援格（0924/0925/0815）的单位不是阵亡区单位：只能通过
		 * 部署（deploy_reinforce，不花PP）放入地图，不能作为重建候选。 */
		if (on_map(us.grid) || DEPLOY_HEX_SET.has(us.grid) ||
			side_of_unit(u) !== side)
			continue
		/* 20.51：苏联平时不能重建骑兵 cadre；20.521 参战后解除。 */
		if (side === "SU" && !soviet_belligerent(state) &&
			u.type === "骑兵")
			continue
		if (area_of_grid(us.grid))
			continue
		if (state.v_eliminated && state.v_eliminated[us.id])
			continue
		/* 20.492/20.495：转化出来的自由法国单位被消灭后不得重建 */
		if (is_ffc(state, us))
			continue
		if (state.disbanded && state.disbanded[us.id])
			continue
		const base = rebuild_cost_of(u, side, state)
		if (base == null)
			continue
		const cost = unit_cost_total(state, side, u, null, true)
		if (cost > unit_pp_available(state, side, u))
			continue
		const tgts = rebuild_targets(state, side, u)
		if (tgts.length === 0)
			continue
		/* 11.7：每条战线每月只能造 1 个 SS step——只要还有一条合法到达战线的
		 * 名额未用，该 SS 单位就仍应在候选里（旧实现用全局 ss_restored 过滤，
		 * 会把其他尚未用掉名额的战线的 SS 单位一起挡掉）。 */
		if (is_ss_unit(u) && !tgts.some(h =>
				((state.ss_front || {})[grand_front_of_hex(h)] || 0) < 1))
			continue
		out.push(us.id)
	}
	return out
}

function hex_in_regions(regions, h) {
	const n = (data.geography.cells[h] || {}).nation
	return !!n && regions.includes(n)
}

const CAPITAL_HEX_OF_NATION = (() => {
	const m = new Map()
	for (const id in data.geography.cities) {
		for (const c of data.geography.cities[id]) {
			const cap = c.capitalOf
			if (!cap || m.has(cap))
				continue
			m.set(cap, id)
		}
	}
	/* 大国首都未标 capitalOf，按地图补入 */
	const extra = { "法国": "1514", "意大利": "2419", "德国": "1321", "英国": "1013", "苏联": "1037", "芬兰": "0429", "挪威": "0320",
		"西班牙": "2306", "瑞士": "1817", "葡萄牙": "2301", "荷兰": "1116", "比利时": "1216",
		"土耳其": "2933", "伊拉克": "3442", "瑞典": "0425", "丹麦": "0920" }
	for (const n in extra)
		if (!m.has(n))
			m.set(n, extra[n])
	return m
})()

function is_city_hex(h) {
	const cities = ((data.geography && data.geography.cities) || {})[h]
	return !!(cities && cities.some(c => c.size === "大城市" || c.size === "小城市"))
}

function is_key_city_hex(h) {
	const t = ((data.geography && data.geography.cells) || {})[h].terrain || []
	return t.includes("关键城市")
}

function rebuild_count_at(state, h) {
	return (state.rebuilt_at && state.rebuilt_at[h]) || 0
}
function rebuild_slot_left(state, h) {
	const limit = is_big_city_hex(h) ? 2 : 1
	return limit - rebuild_count_at(state, h)
}

function rebuild_targets(state, side, u) {
	const ctrl = state.control || {}
	const net = rail_network(state, side)
	const ok = h => {
		if (ctrl[h] !== side)
			return false
		if (is_engagement_hex(state, h))
			return false
		/* 2026-11-15：巴巴罗萨/蓝色方案等旧剧本的可玩区只覆盖东线，
		 * 德国本土（柏林/汉堡）不在铁路网内，pp_supply_ok 永远为假；
		 * 这些剧本按「己方控制 + 非交战」即可作为入场/重建格。 */
		if (is_grand(state) ? !pp_supply_ok(state, side, h, net)
			: false)
			return false
		if (rebuild_slot_left(state, h) <= 0)
			return false
		return true
	}
	const nation = u.nation
	const out = []
	if (nation === "GE") {
		for (const h in data.geography.cities) {
			if (!is_city_hex(h))
				continue
			if (hex_in_regions(german_homeland(state), h)) {
				if (ok(h))
					out.push(h)
			} else if (VICTORY_CITIES[h] && ok(h)) {

				out.push(h)
			}
		}
		for (const h of ULTIMATE_SUPPLY.AX)
			if (ok(h) && !out.includes(h))
				out.push(h)
	} else if (nation === "SU") {
		for (const h in data.geography.cities) {
			if (is_city_hex(h) && hex_in_regions(REBUILD_HOMELAND.SU, h) && ok(h))
				out.push(h)
		}
		for (const h of ULTIMATE_SUPPLY.SU)
			if (ok(h) && !out.includes(h))
				out.push(h)
	} else if (side === "AP") {
		/* 盟军到达地点（11.75 简化）：
		 * 英/美：友方主要港口或英国本土城市；法国：法国本土城市；其他：本国首都。 */
		if (nation === "BR" || nation === "US") {
			for (const h in data.geography.cities) {
				if (!is_city_hex(h) || !ok(h))
					continue
				const c = data.geography.cells[h]
				const major = (c.terrain || []).indexOf("大港口") !== -1
				if (major || c.nation === "英国")
					out.push(h)
			}
		} else if (nation === "FR") {
			for (const h in data.geography.cities) {
				if (!is_big_city_hex(h) || !ok(h))
					continue
				const nat = (data.geography.cells[h] || {}).nation
				if (nat === "法国北部" || nat === "法国南部")
					out.push(h)
			}
		} else {
			const nm = (data.nations_by_code[nation] || {}).name
			const cap = nm && CAPITAL_HEX_OF_NATION.get(nm)
			if (cap && ok(cap))
				out.push(cap)
		}
	} else if (nation === "RO" || nation === "HU" || nation === "BU") {

		const cap = CAPITAL_HEX_OF_NATION.get({ RO: "罗马尼亚", HU: "匈牙利", BU: "保加利亚" }[nation])
		if (cap && ok(cap))
			out.push(cap)
	} else if (nation === "IT") {
		/* 意大利：本国大城市 */
		for (const h in data.geography.cities) {
			if (!is_big_city_hex(h) || !ok(h))
				continue
			if ((data.geography.cells[h] || {}).nation === "意大利")
				out.push(h)
		}
	} else if (nation === "FI") {
		const cap = CAPITAL_HEX_OF_NATION.get("芬兰")
		if (cap && ok(cap))
			out.push(cap)
	} else if (side === "AX") {
		/* 轴心小国：本国首都（意大利/芬兰/维希等） */
		const nm = (data.nations_by_code[nation] || {}).name
		const cap = nm && CAPITAL_HEX_OF_NATION.get(nm)
		if (cap && ok(cap))
			out.push(cap)
	}

	/* 18.63：Area 到达地点（Area 由己方控制且 Route 连通） */
	for (const name in OFF_MAP_AREAS) {
		const areaDef = OFF_MAP_AREAS[name]
		if (areaDef.nation !== u.nation)
			continue
		/* 18.63：盟军单位到达友方主要港口 Area */
		if (side === "AP" && !(areaDef.port && areaDef.majorPort))
			continue
		if ((state.areas || {})[name] !== side || !area_connected(state, name))
			continue
		if (area_units(state, name, side).length >= area_stack_limit(name))
			continue
		const g = area_grid(name)
		if (!out.includes(g))
			out.push(g)
	}

	return out
}

/* 21.462：NF 单位 = 北线身份或北欧国籍（FI/SW/NO/DK）。 */
function is_nf_unit(u) {
	if (!u)
		return false
	if (NF_RESIDENT_NATIONS.indexOf(u.nation) !== -1)
		return true
	return /北线/.test(u.special || "")
}

/* 21.462 NF Unit Arrival：轴心 NF 单位到达 Oslo（Victory City）；
 * 瑞典属轴心时也可到达 Stockholm。 */
function axis_nf_arrival_targets(state, side) {
	const out = []
	const ok = h => (state.control || {})[h] === side &&
		!is_engagement_hex(state, h) && rebuild_slot_left(state, h) > 0
	for (const h of [ "0320", "0425" ]) {
		if (h === "0425" && nation_side(state, "瑞典") !== "AX")
			continue
		if (ok(h))
			out.push(h)
	}
	return out
}

function reinf_deploy_targets(state, side, u) {
	const treated = String(u.id) === IT8_ID ? Object.assign({}, u, { nation: "GE" }) : u
	/* 21.462：轴心 NF 增援只能到达 Oslo（或属轴心的 Stockholm） */
	if (side === "AX" && is_nf_unit(treated))
		return axis_nf_arrival_targets(state, side)
	return rebuild_targets(state, side, treated)
}

/* 增援部署交互（2026-10-11 用户定义修正）：仅在生产阶段（己方生产）与
 * 初设阶段开放——生产阶段的注入见 view 生产分支（未选中时 reinf_deploy/
 * select_reinforce，选中后 reinf_deploy_move/deploy_reinforce/select_reinforce）；
 * 初设阶段经 select_unit/move 的待部署格判定注入。其余阶段不注入任何部署键，
 * 待部署格单位既不可选中也不可放置（select_unit/move 的 on_map 守卫亦兜底）。 */

function restorable_units(state, side) {
	const out = []
	for (const us of state.units) {
		const u = UNITS_BY_ID[us.id]
		if (us.arrived_ym && us.arrived_ym === current_ym_key(state))
			continue
		/* 20.51：苏联平时骑兵不能扩建（最高 1cv）；20.521 参战后解除。 */
		if (side === "SU" && !soviet_belligerent(state) &&
			u.type === "骑兵" && (us.level || 0) >= 1)
			continue
		const areaName = area_of_grid(us.grid)
		if (areaName) {
			if ((state.areas || {})[areaName] === side &&
				area_connected(state, areaName) && us.level < u.level_max)
				out.push(us.id)
			continue
		}
		if (!on_map(us.grid) || side_of_unit(u) !== side)
			continue
		if (us.level >= u.level_max)
			continue
		if (!secure_supply_ok(state, us))
			continue

		if (is_engagement_hex(state, us.grid))
			continue
		const base = restore_cost_of(u, side, state)
		if (base == null)
			continue
		const cost = unit_cost_total(state, side, u, us.grid, false)
		if (cost > unit_pp_available(state, side, u))
			continue
		if (state.restored && state.restored[us.id])
			continue

		if (is_ss_unit(u) &&
			((state.ss_front || {})[grand_front_of_hex(us.grid)] || 0) >= 1)
			continue
		out.push(us.id)
	}
	return out
}

function in_combat_phase(state) {
	return state.phase === "combat" || state.phase === "blitz_battle"
}

function unreveal_if_no_engagement(state, hex) {
	if (is_engagement_hex(state, hex))
		return
	for (const us of state.units)
		if (us.grid === hex && state.revealed && state.revealed[us.id])
			delete state.revealed[us.id]
}

function resolve_pursuit(state) {
	const pairs = state.retreat_pairs || {}
	const from_hexes = Object.keys(state.retreats || {}).sort()
	if (!from_hexes.length)
		return state
	const label = us => UNITS_BY_ID[us.id].name

	const side = SIDE_OF_ROLE[state.active] === "AX" ? "ax" : "su"
	for (const from of from_hexes) {

		const ret_id = Object.keys(pairs).find(id => pairs[id] === from)
		const ret = ret_id && state.units.find(x => x.id === ret_id)
		if (!ret)
			continue
		if (state.log.length && state.log[state.log.length - 1] !== "")
			state.log.push("")

		state.log.push("#" + side + " " + "@hex:" + from + "@" + hex_name(from))
		const ret_u = UNITS_BY_ID[ret.id]

		const ret_side = side_of_unit(ret_u)

		const adv = pursuit_defense_advantage(state, from, ret_side)
		const pursuers = state.units.filter(x =>
			x.grid === from && x.id !== ret.id &&
			side_of_unit(UNITS_BY_ID[x.id]) !== ret_side)
		state.log.push("撤退单位" + (adv === "double" ? "（双倍防御）"
			: adv === "triple" ? "（三倍防御）" : "") + "：")
		state.log.push(">" + label(ret) + "(" + ret.level + ")")
		state.log.push("追击单位：")
		for (const p of pursuers)
			state.log.push(">" + label(p) + "(" + p.level + ")")
		state.log.push("追击方开火：")
		const ret_mp = weather_mp(state, ret, move_points_for(ret_u))
		let total = 0
		for (const p of pursuers) {

			const p_u = UNITS_BY_ID[p.id]
			if (!p.level || fire_power_for(p_u, true) === "无")
				continue

			const p_mp = weather_mp(state, p, move_points_for(p_u))
			const fp = p_mp > ret_mp ? "DF" : (p_mp === ret_mp ? "SF" : "无")
			if (fp === "无")
				continue
			const rolls = []
			for (let i = 0; i < p.level; i++)
				rolls.push(rng_d6(state))
			rolls.sort((a, b) => b - a)
			const hits = fire_hits(fp, rolls)
			total += hits
			state.log.push(">" + label(p) + "(" + fp + ")：" + rolls.join("/"))
		}

		/* 16.732：铁托免疫追击火力 */
		if (String(ret.id) === TITO_ID && tito_in_yugoslavia(from)) {
			state.log.push(">16.732：铁托免疫追击火力（本次追击伤害作废）")
			total = 0
		}
		const conv = convert_def_loss(adv, total, 0)
		state.log.push(">共造成了" + total + "点伤害")

		state.log.push("撤退单位受损：")
		const floor = (ret_u.level_min || 0)
		for (let i = 0; i < conv.loss; i++) {
			if (ret.level > floor) {
				ret.level = +ret.level - 1
				state.log.push(">" + label(ret) + "   -1兵力")
			} else if (ret.level === 0) {
				// 0兵力（HQ/卫戍）再受1点：送阵亡区
				state.log.push(">" + label(ret) + "   0兵力单位被消灭")
				eliminate_unit(state, ret)
				break
			} else {
				state.log.push(">" + label(ret) + "   兵力已达最低，剩余伤害作废")
				break
			}
		}

		delete state.retreats[from]
		ret.retreat = false
		delete pairs[ret.id]

		unreveal_if_no_engagement(state, from)

		state.log.push("")
	}
	return state
}

function write_hq_log(state, us, kind, lv, grid) {
	const u = UNITS_BY_ID[us.id]
	state.log.push(">" + "@" + us.id + ":" + grid + "@" + u.name + "(" +
		(kind === "blitz" ? "闪击" : "") + lv + ")")
}

/* ---- 5.7x / 21.431 战线指挥模型（2026-10-31）----
 * 21.4：挪威与瑞典的**地图内外**都属于西部 NF；芬兰**只有地图外区域**属于
 * 东部 NF，地图内格属于 EF。因此 NFW/NFE 只在「格/Area」层面判定。 */
function nf_part_of_hex(h) {
	const c = (data.geography.cells || {})[h]
	const n = c && c.nation
	if (n === "挪威" || n === "瑞典")
		return "NFW"
	return null            // 芬兰地图内格属 EF，不是 NFE
}

function nf_part_of_area(name) {
	const d = OFF_MAP_AREAS[name]
	if (!d)
		return null
	if (d.nation === "FI")
		return "NFE"
	if (d.nation === "NW" || d.nation === "SW")
		return "NFW"
	return null
}

/* 指挥用的战线名：WF/EF/MF/NFW/NFE */
function command_front_of_grid(grid) {
	const area = area_of_grid(grid)
	if (area) {
		const p = nf_part_of_area(area)
		if (p)
			return p
	}
	const p = nf_part_of_hex(grid)
	return p || grand_front_of_hex(grid)
}

/* 5.72 / 5.721 / 5.722 / 5.723 / 21.431：HQ 档案。
 * home = 所在战线；cross = 可半效指挥的战线；thq = THQ 限定战线；
 * any = 任意战线全效（STAVKA）。 */
const HQ_COMMAND_PROFILE = {
	"25": { home: "WF", cross: [ "MF", "NFW" ] },   // OKW
	"26": { home: "EF", cross: [ "WF", "NFE" ] },   // OKH
	"21": { home: "WF", cross: [ "MF", "NFW", "NFE" ] },  // SHAEF（5.721 可跨 MF/NF）
	"17": { home: "WF", cross: [ "MF", "NFW", "NFE" ] },  // AF（5.721 可跨 MF/NF）
	"8": { any: true },                              // STAVKA
	"14": { home: "WF", cross: [] },                 // 法国最高司令部
	"18": { thq: [ "MF" ] },                         // 中东司令部 THQ
	"27": { thq: [ "NFW", "NFE" ] },                 // 迪特尔司令部 THQ
	"2": { thq: [ "NFE", "EF" ] },                   // 曼纳海姆 THQ（芬兰）
	"1": { thq: [ "MF" ] },                          // 意大利最高统帅部 THQ
	"3": { thq: [ "WF" ] },                          // 西班牙 THQ
	"5": { thq: [ "NFW" ] },                         // 瑞典 THQ
	"6": { thq: [ "MF", "EF" ] },                    // 土耳其 SHQ
}

const FLEX_LOCATIONS = {
	"1321": [ "WF", "EF" ], "1426": [ "WF", "EF" ],
	"2804": [ "WF", "MF" ], "3119": [ "WF", "MF" ],
	"0920": [ "WF", "NFW" ], "0511": [ "WF", "NFW" ],
	"0532": [ "EF", "NFE" ],   // 21.431：列宁格勒（仅 OKH）
}

function ef_front_active(state) {
	return !!(state && state.front_active && state.front_active.EF)
}

function flex_pair_for(state, hq) {
	const f = FLEX_LOCATIONS[hq.grid]
	if (!f)
		return null
	/* 5.723：Berlin（EF 未激活）/ Warsaw（EF 激活）二选一 */
	if (hq.grid === "1321" && ef_front_active(state))
		return null
	if (hq.grid === "1426" && !ef_front_active(state))
		return null
	/* 21.431：列宁格勒只对 OKH 生效 */
	if (hq.grid === "0532" && String(hq.id) !== "26")
		return null
	return f
}

function allied_shq_can_command_unit(state, hq, us) {
	if (side_of_unit(UNITS_BY_ID[hq.id]) !== "AP")
		return true
	const hu = UNITS_BY_ID[hq.id], tu = UNITS_BY_ID[us.id]
	const same = hu.nation === tu.nation ||
		((hu.nation === "BR" || hu.nation === "US") &&
			(tu.nation === "BR" || tu.nation === "US"))
	const tm = (data.nations_by_code || {})[tu.nation]
	return same || !!(tm && tm.type === "小国")
}

function shq_can_command_front(state, hq, front) {
	const flex = flex_pair_for(state, hq)
	if (flex && flex.indexOf(front) !== -1)
		return true
	const prof = HQ_COMMAND_PROFILE[String(hq.id)]
	if (!prof)
		return false
	if (prof.any)
		return true
	if (prof.thq)
		return prof.thq.indexOf(front) !== -1
	if (command_front_of_grid(hq.grid) === front)
		return true
	return (prof.cross || []).indexOf(front) !== -1
}

/* 5.721/5.722/21.431 的半效倍数：2 = 半效（2 倍指挥点），1 = 全效。
 * 21.431：STAVKA 在 NF 全效，优先级最高，不受 5.721 影响。 */
function half_mul(state, hq, us) {
	const hf = command_front_of_grid(hq.grid)
	const uf = command_front_of_grid(us.grid)
	if (!uf || hf === uf)
		return 1
	if (String(hq.id) === "8" && (uf === "NFW" || uf === "NFE"))
		return 1
	const flex = flex_pair_for(state, hq)
	if (flex && flex.indexOf(uf) !== -1) {
		const primary = (state.shq_flex && state.shq_flex[hq.id]) || hf
		return uf === primary ? 1 : 2
	}
	return 2
}

function shq_move_cost(state, us) {
	if (!state.shq_advance)
		return 1
	const hq = state.units.find(x => x.id === state.shq_advance.shq)
	if (!hq)
		return 1
	if (side_of_unit(UNITS_BY_ID[hq.id]) === "AP" &&
		!allied_shq_can_command_unit(state, hq, us))
		return 99
	if (!shq_can_command_front(state, hq, command_front_of_grid(us.grid)))
		return 99
	return half_mul(state, hq, us)
}

function spend_shq_cmd(state) {
	return spend_shq_cmd_n(state, 1)
}

function spend_shq_cmd_n(state, n) {
	if (!state.shq_advance)
		return false
	const shq = state.units.find(us => us.id === state.shq_advance.shq)
	state.shq_advance.unit = null
	if (!shq)
		return false
	shq.shq_cmd_left = Math.max(0, shq_cmd_of(state, shq) - n)
	return shq.shq_cmd_left <= 0
}

/* 15.3：海运是战略移动，必须由已激活的 SHQ/THQ 下令；15.31 每次 Sea Move
 * 耗 1 点 Supreme Move。规则未规定下令 HQ 必须就近，故取剩余点最多者。 */
function supreme_hq_for_sea(state, side, need) {
	const n = need || 1
	return state.units
		.filter(us => on_map(us.grid) &&
			side_of_unit(UNITS_BY_ID[us.id]) === side &&
			is_supreme_hq(state, us) && shq_cmd_of(state, us) >= n)
		.sort((a, b) => shq_cmd_of(state, b) - shq_cmd_of(state, a))[0] || null
}

function is_advance_target(state, us) {
	if (!state.shq_advance)
		return false
	if (shq_move_cost(state, us) >= 99)
		return false
	const u = UNITS_BY_ID[us.id]
	/* 18.x：地图外 Area 单位（AREA:<name>）也属于可被高级指挥的单位 */
	const inArea = !!area_of_grid(us.grid)
	return (on_map(us.grid) || inArea) && side_of_unit(u) === action_side(state) &&
		!is_active_hq(state, us) && !us.moved
}

const ULTIMATE_SUPPLY = {
	AX: [ "1124", "1324", "1524", "1924", "2124", "2324" ],
	SU: [ "0545", "0646", "0746", "1047", "1346", "1546", "1847", "2647" ],
}

const NO_OFFMAP_RAIL = new Set([ "2647" ])

function is_garrison(us) {
	const u = UNITS_BY_ID[us.id]
	return !!u && u.type === "卫戍"
}

function ultimate_supply_sources(state, side) {
	const out = new Set()
	for (const h of ULTIMATE_SUPPLY[side] || []) {
		if ((state.control || {})[h] === side)
			out.add(h)
	}
	return out
}

function sea_supply_blocked(state, h) {
	const b = state && state.sea_supply_block
	if (!b)
		return false
	if (typeof b.has === "function")
		return b.has(h)
	return !!b[h]
}

/* 15.73：从港口 h 找一条通往「己方铁路网港口」的海上航线（Sea Lane）。
 * 敌控海区允许穿越（风险由拦截结算），但敌控海峡与 15.11 限制仍然生效。 */
function sea_lane_to_rail(state, side, h, net) {
	const start = port_seas(h)
	if (!start.length)
		return null
	const goal = new Set()
	for (const g in data.geography.cells) {
		if (!net.has(g) || (state.control || {})[g] !== side || !is_port_hex(g))
			continue
		for (const s of port_seas(g))
			goal.add(s)
	}
	if (!goal.size)
		return null
	const prev = new Map()
	const q = []
	for (const s of start) {
		if (prev.has(s))
			continue
		prev.set(s, null)
		q.push(s)
	}
	while (q.length) {
		const cur = q.shift()
		if (goal.has(cur)) {
			const path = []
			let x = cur
			while (x) {
				path.unshift(x)
				x = prev.get(x)
			}
			return path
		}
		for (const n of (SEA_AREAS[cur].next || [])) {
			if (prev.has(n) || !sea_side_allowed(state, side, n))
				continue
			if (strait_blocked(state, cur, n, side))
				continue
			prev.set(n, cur)
			q.push(n)
		}
	}
	return null
}

/* 15.73 海运补给拦截：逐港口/BH 检查 Sea Lane；主动方按沿途敌控海区的
 * 拦截值掷骰，任一 Repulse 即该航线本补给阶段不可用（BH 视为翻转）。 */
function compute_sea_supply(state) {
	if (state.engine !== "grand")
		return
	const blocked = new Set()
	for (const side of [ "AP", "AX", "SU" ]) {
		const net = rail_network(state, side)
		const check = h => {
			const lane = sea_lane_to_rail(state, side, h, net)
			if (!lane)
				return
			const itc = sea_interdict_result(state, lane, side, false)
			if (itc.repulse) {
				blocked.add(h)
				state.log.push(">海运补给拦截 " + hex_name(h) + "：Sea Lane 被切断")
			}
		}
		for (const h in data.geography.cells) {
			if ((state.control || {})[h] !== side || !is_port_hex(h) || net.has(h))
				continue
			check(h)
		}
		for (const b of (state.beachheads || [])) {
			if (b.side !== side)
				continue
			check(b.hex)
		}
	}
	state.sea_supply_block = blocked
	for (const b of (state.beachheads || [])) {
		if (blocked.has(b.hex))
			b.supply_cut = true
	}
}

/* 10.2：阵营 Supply Origin 与港口/滩头/Area 构成基础补给源。 */
/* 20.12：柏林只有在能经铁路/海运连到「另一座友方胜利城市」时，才是轴心补给起点
 * （Ber.in Axis Supply Origin）。柏林本身不是港口，海运一途由铁路网的港口端点覆盖，
 * 故按铁路网判定。 */
function berlin_origin_ok(state) {
	const net = grand_rail_network_from(state, "AX", [ "1321" ])
	for (const h in VICTORY_CITIES) {
		if (h === "1321")
			continue
		if ((state.control || {})[h] !== "AX")
			continue
		if (net.has(h))
			return true
	}
	return false
}

function grand_base_supply_sources(state, side) {
	const ctrl = state.control || {}
	const out = new Set()
	if (side === "AX") {
		if (ctrl["1321"] === "AX" && berlin_origin_ok(state))
			out.add("1321")
		for (const h in data.geography.cells) {
			const c = data.geography.cells[h]
			if (ctrl[h] === "AX" && is_port_hex(h))
				out.add(h)
		}
	} else if (side === "AP") {
		const london = "1013"
		if (ctrl[london] === "AP")
			out.add(london)
		const airAtl = allied_air_supremacy(state) && naval_supremacy(state) === "AP"
		for (const h in data.geography.cells) {
			const c = data.geography.cells[h]
			if (ctrl[h] !== "AP" || !is_port_hex(h))
				continue
			const atlantic = (c.seas || []).some(s => sea_basin(s) === "大西洋海盆")
			if ((h === london || sea_reachable(state, london, h, "AP") ||
				(airAtl && atlantic)) &&
				!sea_supply_blocked(state, h))
				out.add(h)
		}
	} else if (side === "SU") {
		for (const h of ULTIMATE_SUPPLY.SU || [])
			if (ctrl[h] === "SU")
				out.add(h)
	}
	/* Area Route 端点 */
	for (const name in OFF_MAP_AREAS) {
		if ((state.areas || {})[name] !== side || !area_connected(state, name))
			continue
		for (const h of area_map_links(name))
			if ((state.control || {})[h] === side)
				out.add(h)
	}
	/* 滩头 */
	for (const b of (state.beachheads || [])) {
		if (b.side !== side)
			continue
		/* 15.67：苏军 BH 只补给自身/相邻格，不作为普通补给源（不形成 2 格线） */
		if (side === "SU")
			continue
		const seas = ((data.geography.cells || {})[b.hex] || {}).seas || []
		if (!seas.some(s => sea_in_storm(state, s)))
			out.add(b.hex)
	}
	return out
}

function grand_rail_network_from(state, side, sources, exclude) {
	const ctrl = state.control || {}
	const reach = new Set()
	const queue = []
	for (const s of sources) {
		reach.add(s)
		if (!is_engagement_hex(state, s))
			queue.push(s)
	}
	while (queue.length) {
		const cur = queue.shift()
		for (const n of hex_neighbors(cur)) {
			if (reach.has(n))
				continue
			/* 20.73：可排除指定领土（如希腊补给不得经土耳其） */
			if (exclude && exclude.has(n))
				continue
			if (!on_map(n) || !playable_has(state, n))
				continue
			if (!edge_has(cur, n, "铁路"))
				continue
			if (ctrl[n] !== side && !cooperating_hex(state, side, n))
				continue
			reach.add(n)
			if (!is_engagement_hex(state, n))
				queue.push(n)
		}
	}
	return reach
}

/* 10.33：Road Supply——与 Rail/Sea Supply 相连的道路网可作为补给源。
 * 只沿道路边扩展；敌对/中立格不能通过，交战友方格可进入但不能继续。 */
function grand_road_network_from(state, side, sources) {
	const ctrl = state.control || {}
	const reach = new Set()
	const queue = []
	for (const s of sources) {
		reach.add(s)
		if (!is_engagement_hex(state, s))
			queue.push(s)
	}
	while (queue.length) {
		const cur = queue.shift()
		for (const n of hex_neighbors(cur)) {
			if (reach.has(n))
				continue
			if (!on_map(n) || !playable_has(state, n))
				continue
			if (!edge_has(cur, n, "道路"))
				continue
			if (ctrl[n] !== side && !cooperating_hex(state, side, n))
				continue
			reach.add(n)
			if (!is_engagement_hex(state, n))
				queue.push(n)
		}
	}
	return reach
}

function grand_road_network(state, side) {
	return grand_road_network_from(state, side, grand_supply_sources(state, side))
}

/* 21.352：MF 道路战略移动。
 * 「道路存在于 MF 图示处，并沿所有铁路线」——地图数据没有单独的「道路」
 * 格边，故铁路格边同样视为道路。 */
function mf_road_edge(a, b) {
	return edge_has(a, b, "道路") || edge_has(a, b, "铁路")
}

function mf_road_friendly(state, side, h) {
	return (state.control || {})[h] === side || cooperating_hex(state, side, h)
}

/* #4：道路战略移动无视地形与天气修正，双倍距离按单位基础移动力计算。 */
function mf_road_mp(state, us) {
	const u = UNITS_BY_ID[us.id]
	return Math.max(1, move_points_for(u) * 2)
}

/* 取消战略道路移动时，把双倍移动力收回为「常规移动力 - 已走步数」，
 * 常规移动力按起始格所在战线的天气计算（#1）。 */
function mf_road_cancel_reset(state, us) {
	if (!us.mf_road_move)
		return
	us.mf_road_move = false
	const u = UNITS_BY_ID[us.id]
	const mp = weather_mp(state, us, move_points_for(u), move_start_hex(us))
	us.moves_left = Math.max(0, mp - (us.moved_steps || 0))
	if (us.moves_left <= 0)
		us.moved = true
}

/* 10.21：小国单位必须经本国首都，再沿 LOC 连到阵营 Origin。
 * 波兰/罗马尼亚在 1939 可经中立罗马尼亚与海路连伦敦（20.63 例外）。 */
function grand_national_connected(state, nation, side, baseNet) {
	const cap = CAPITAL_HEX_OF_NATION.get(nation)
	if (!cap || (state.control || {})[cap] !== side)
		return false
	/* 20.73：苏军参战时，希腊国民补给不得经土耳其（排除土耳其重算铁路网） */
	if (nation === "希腊" && side_is_belligerent(state, "SU")) {
		const tr = new Set()
		for (const h in data.geography.cells)
			if (data.geography.cells[h].nation === "土耳其")
				tr.add(h)
		const net = grand_rail_network_from(state, side,
			grand_base_supply_sources(state, side), tr)
		return net.has(cap)
	}
	/* 20.74 Fortress Spain：首都→本国任一友方港口；20.76 Fortress Switzerland：首都→要塞格 */
	if (nation === "西班牙" || nation === "瑞士") {
		const wantFort = nation === "瑞士"
		const regions = NATION_REGIONS[nation] || [ nation ]
		for (const h in data.geography.cells) {
			const c = data.geography.cells[h]
			if (!c.nation || regions.indexOf(c.nation) === -1)
				continue
			if ((state.control || {})[h] !== side)
				continue
			const t = c.terrain || []
			if (wantFort
				? (t.indexOf("要塞") !== -1 || t.indexOf("小型要塞") !== -1)
				: is_port_hex(h))
				return true
		}
	}
	if (baseNet.has(cap))
		return true
	/* 20.24：意大利单位先连罗马，再由罗马连柏林 */
	if (nation === "意大利")
		return baseNet.has("2419")

	if (side === "AP" && (nation === "波兰" || nation === "罗马尼亚"))
		return true
	return false
}

function grand_supply_sources(state, side) {
	const ctrl = state.control || {}
	const base = grand_base_supply_sources(state, side)
	const baseNet = grand_rail_network_from(state, side, base)
	const out = new Set(base)
	/* 只有连到 Origin 的首都才作为国家补给源；被围首都仍可向内供补给 */
	for (const [ nation, h ] of CAPITAL_HEX_OF_NATION) {
		if (!h || ctrl[h] !== side)
			continue
		if (grand_national_connected(state, nation, side, baseNet))
			out.add(h)
	}
	return out
}

function grand_rail_network(state, side) {
	return grand_rail_network_from(state, side, grand_supply_sources(state, side))
}

function offmap_rail_links(state, side) {	const srcs = [ ...ultimate_supply_sources(state, side) ]
		.filter(h => !NO_OFFMAP_RAIL.has(h))
	const links = []
	for (let i = 0; i < srcs.length; i++) {
		for (let j = i + 1; j < srcs.length; j++) {
			const a = srcs[i], b = srcs[j]
			const w = Math.abs(parseInt(a.slice(0, 2), 10) - parseInt(b.slice(0, 2), 10)) * 2
			if (w > 0)
				links.push({ a, b, w })
		}
	}
	return links
}

function rail_network(state, side) {
	/* 单次 action/view 内的缓存：状态不变，结果不变（2026-11-12 性能） */
	const cached = state && state._rail_net_cache && state._rail_net_cache[side]
	if (cached instanceof Set)
		return cached
	if (state.engine === "grand") {
		const net = grand_rail_network(state, side)
		if (state._rail_net_cache)
			state._rail_net_cache[side] = net
		return net
	}
	const ctrl = state.control || {}
	const reach = new Set()
	const sources = ultimate_supply_sources(state, side)
	const queue = []
	for (const s of sources) {
		reach.add(s)
		if (!is_engagement_hex(state, s))
			queue.push(s)
	}
	while (queue.length) {
		const cur = queue.shift()
		for (const n of hex_neighbors(cur)) {
			if (reach.has(n))
				continue
			if (!on_map(n) || !EAST_UNION.has(n))
				continue
			if (!edge_has(cur, n, "铁路"))
				continue
			if (ctrl[n] !== side)
				continue
			reach.add(n)

			if (!is_engagement_hex(state, n))
				queue.push(n)
		}
	}
	return reach
}

/* 18.32：当前这一步是否按铁路运输处理（SHQ/THQ 高级指挥铁路模式，
 * 或单位本身是已激活的 SHQ/THQ）。 */
function is_rail_move_now(state, us) {
	if (state.shq_advance && state.shq_advance.mode === "rail")
		return true
	const u = us && UNITS_BY_ID[us.id]
	return !!(u && (u.type === "SHQ" || u.type === "THQ") &&
		state.hq_orders && state.hq_orders[us.id])
}

/* 18.331：Area Route 按长度分 March（Short 2）/ DoubleMarch（Long 5）。
 * 返回 { ok, cost, rail }：rail = 按铁路运输处理（只置 rail_loaded，可连续），
 * cost = 需要消耗的 Supreme Move 次数（普通 HQ 指挥的 March 为 0）。 */
function area_step_for(state, us, link, cmdKind) {
	if (!link)
		return { ok: false, cost: 0, rail: false }
	if (link.type === "rail" && is_rail_move_now(state, us))
		return { ok: true, cost: 1, rail: true }
	if (link.type === "sea")
		return { ok: cmdKind !== "hq", cost: cmdKind === "hq" ? 0 : 1, rail: false }
	if (cmdKind === "hq" && link.distance >= 5)
		return { ok: false, cost: 0, rail: false }
	const cost = cmdKind === "hq" ? 0 : (link.distance >= 5 ? 2 : 1)
	return { ok: true, cost, rail: false }
}

/* 18.32：铁路运输直达地图外 Area（一次点击，沿合并铁路网结算）。 */
function rail_move_to_area(state, side, us, name) {
	const target = "AREA:" + name
	const detail = rail_moves_detail(state, side, us.grid, state.rail_steps || 0)
	const info = detail.get(target)
	if (!info)
		throw new Error("铁路到不了该 Area")
	if ((state.areas || {})[name] !== side)
		throw new Error("铁路运输只能进入己方控制的 Area")
	if (area_units(state, name, side).length >= area_stack_limit(name))
		throw new Error("目标 Area 堆叠已满")
	const shq = state.shq_advance && state.units.find(x => x.id === state.shq_advance.shq)
	const left = shq ? shq_cmd_of(state, shq) : 0
	if (info.moves > left)
		throw new Error("高级指挥数不足（需 " + info.moves + " 点，剩余 " + left + " 点）")
	area_route_engage_check(state, side, us.grid, name)
	state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
	us.grid = area_grid(name)
	us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
	us.moves_left = 0
	us.moved_steps = (us.moved_steps || 0) + 1
	us.moved = true
	us.rail_loaded = true
	state.sel = null
	state.rail_steps = 0
	state.log.push(">" + UNITS_BY_ID[us.id].name + " 铁路运输至 " + name)
	if (spend_shq_cmd_n(state, info.moves))
		state.shq_advance = null
	return true
}

/* 18.331：Area 单位的指挥来源
 * advance = SHQ/THQ 以高级指挥下令；self = 单位本身是已激活的 SHQ/THQ；
 * hq = 普通 HQ 的指挥范围覆盖该 Area。 */
function area_command_kind(state, us) {
	const u = UNITS_BY_ID[us.id]
	if (!u)
		return null
	/* 高级指挥会话中，当前选中的单位即视为由该 SHQ/THQ 下令
	 * （每次移动花掉 1 次 Supreme Move 后仍可继续链接下一步）。 */
	if (state.shq_advance &&
		(state.shq_advance.unit === us.id || state.sel === us.id))
		return "advance"
	if ((u.type === "SHQ" || u.type === "THQ") &&
		state.hq_orders && state.hq_orders[us.id])
		return "self"
	const area = area_of_grid(us.grid)
	if (area && area_command_set(state, side_of_unit(u)).has(area))
		return "hq"
	return null
}

function rail_distances(state, side, from) {
	const ctrl = state.control || {}
	const net = rail_network(state, side)
	const dist = new Map()
	if (!net.has(from))
		return dist

	const can_extend = h => h === from || !is_engagement_hex(state, h)
	const links = offmap_rail_links(state, side)
	dist.set(from, 0)

	const visited = new Set()
	while (true) {
		let cur = null, best = Infinity
		for (const [h, d] of dist) {
			if (!visited.has(h) && d < best) { best = d; cur = h }
		}
		if (cur === null)
			break
		visited.add(cur)
		if (!can_extend(cur))
			continue

		for (const n of hex_neighbors(cur)) {
			if (!net.has(n) || ctrl[n] !== side)
				continue
			if (!edge_has(cur, n, "铁路"))
				continue
			const nd = best + 1
			if (!dist.has(n) || nd < dist.get(n))
				dist.set(n, nd)
		}

		for (const { a, b, w } of links) {
			const other = a === cur ? b : (b === cur ? a : null)
			if (!other || !net.has(other))
				continue
			const nd = best + w
			if (!dist.has(other) || nd < dist.get(other))
				dist.set(other, nd)
		}
	}
	return dist
}

/* 9.11 铁路轮渡：一次跨轮渡 = 3 次 Rail Move（停轮渡格 → 过海峡 → 继续），
 * 每次 Rail Move 最多 10 格。轮渡那一步自成一程，因此不能与前后段合并。
 * 返回 Map(hex → { moves, ferries })：moves = 需要消耗的 Supreme Move 次数，
 * ferries = 该路线跨过的轮渡数（用于 UI 提示「含轮渡，需 N 次」）。
 * init_steps：本次移动已走过的格数（铁路脱战后继续时用，与 rail_steps 一致）。 */
/* 21.431 / 5.721 / 6.72：一次铁路运输的计费档。
 * - 半效档（halfMode）：单位自「非全效战线」起步（地图外 Area 的伪格同样参与
 *   战线判定），而该战线仍在本 HQ 可指挥范围内 → 全程 2 点 / 10 格；此时不再
 *   叠加 6.72 的 5 格上限，否则 2 点只走 5 格 = 1/4 效果，与规则本意不符。
 * - 全效档：1 点 / 10 格；单位自全效战线起步、跨入非全效战线后，
 *   之后每一段（仍按 1 点档）最多 5 格（6.72 原文）。
 * - 不在可指挥范围内的战线：1 点档且 5 格上限。
 * - 21.431：STAVKA 在 NF 全效，优先级最高，不受 5.721/5.723 影响。 */
function rail_ctx(state, from) {
	const hqId = state.shq_advance && state.shq_advance.shq
	const hq = hqId ? state.units.find(us => us.id === hqId) : null
	if (!hq)
		return { halfMode: false, mul: 1, capOf: () => 10 }
	const primary = (state.shq_flex && state.shq_flex[hq.id]) ||
		command_front_of_grid(hq.grid)
	const stavka = String(hq.id) === "8"
	const isFull = n => {
		const f = command_front_of_grid(n)
		return f === primary || (stavka && (f === "NFW" || f === "NFE"))
	}
	const cmdable = n => shq_can_command_front(state, hq, command_front_of_grid(n))
	const halfMode = !isFull(from) && cmdable(from)
	return {
		halfMode,
		mul: halfMode ? 2 : 1,
		capOf: n => (halfMode || isFull(n)) ? 10 : 5,
	}
}

function rail_moves_detail(state, side, from, init_steps) {
	const net = rail_network(state, side)
	const ctrl = state.control || {}
	const areas = state.areas || {}
	const out = new Map()
	const start = String(from)
	const isAreaNode = n => typeof n === "string" && n.startsWith("AREA:")
	const nameOf = n => isAreaNode(n) ? n.slice(5) : null
	if (isAreaNode(start)) {
		if (!OFF_MAP_AREAS[nameOf(start)])
			return out
	} else if (!net.has(start))
		return out
	const can_extend = n => {
		if (n === start)
			return true
		if (isAreaNode(n))
			return !area_engaged(state, nameOf(n))
		return !is_engagement_hex(state, n)
	}
	const linkOther = (a, l) => l.from.type === "area" && l.from.name !== a
		? l.from.name
		: (l.to.type === "area" && l.to.name !== a ? l.to.name : null)
	const hexEnd = l => l.from.type === "hex" ? l.from.hex :
		(l.to.type === "hex" ? l.to.hex : null)
	/* 18.32：铁路网节点 = 地图铁路格 + 地图外 Area 的 Rail Route */
	const neighbors = n => {
		const res = []
		if (isAreaNode(n)) {
			const a = nameOf(n)
			for (const l of area_links(a)) {
				if (l.type !== "rail")
					continue
				const other = linkOther(a, l)
				if (other) {
					if (areas[other] !== side)
						continue
					/* 18.35：交战 District 不能铁路进入；交战 Region 仅 Original Defender */
					if (area_engaged(state, other)) {
						const od = OFF_MAP_AREAS[other] || {}
						if (od.sizeType === "small" ||
							(state.area_original || {})[other] !== side)
							continue
					}
					res.push({ node: "AREA:" + other, w: l.distance || 2 })
				} else {
					const h = hexEnd(l)
					if (!h || !net.has(h) || ctrl[h] !== side)
						continue
					res.push({ node: h, w: l.distance || 2 })
				}
			}
			return res
		}
		for (const nb of hex_neighbors(n)) {
			if (!net.has(nb) || ctrl[nb] !== side)
				continue
			const ferry = edge_has(n, nb, "铁路渡运海峡")
			if (!ferry && !edge_has(n, nb, "铁路"))
				continue
			res.push({ node: nb, w: 1, ferry })
		}
		for (const name in OFF_MAP_AREAS) {
			if (areas[name] !== side)
				continue
			for (const l of area_links(name)) {
				if (l.type !== "rail" || hexEnd(l) !== n)
					continue
				/* 18.35：交战 District 不能铁路进入；交战 Region 仅 Original Defender */
				if (area_engaged(state, name)) {
					const od = OFF_MAP_AREAS[name] || {}
					if (od.sizeType === "small" ||
						(state.area_original || {})[name] !== side)
						continue
				}
				res.push({ node: "AREA:" + name, w: l.distance || 2 })
			}
		}
		return res
	}
	const init = Math.max(0, Math.min(10, init_steps || 0))
	/* 6.72 / 5.721 / 21.431：两档计费见 rail_ctx。
	 * cap5 = 当前这一段是否受「1 点档的 5 格上限」约束。 */
	const ctx = rail_ctx(state, start)
	const best = new Map()
	const buckets = []
	const push = (node, seg, cost, ferries, steps, cap5) => {
		const k = node + "|" + seg + "|" + (cap5 ? 1 : 0)
		const old = best.get(k)
		if (old && (old.cost < cost ||
			(old.cost === cost && (old.ferries < ferries ||
				(old.ferries === ferries && old.steps <= steps)))))
			return
		best.set(k, { cost, ferries, steps })
		if (!buckets[cost])
			buckets[cost] = []
		buckets[cost].push([ node, seg, ferries, steps, cap5 ])
	}
	/* init_steps > 0：当前这一段已经付过 1 次 Supreme Move（半效档为 2 点） */
	push(start, init, init > 0 ? ctx.mul : 0, 0, init, ctx.capOf(start) === 5)
	for (let cost = 0; cost < buckets.length; cost++) {
		const bucket = buckets[cost]
		if (!bucket)
			continue
		for (const [ node, seg, ferries, steps, cap5 ] of bucket) {
			const st = best.get(node + "|" + seg + "|" + (cap5 ? 1 : 0))
			if (!st || st.cost !== cost || st.ferries !== ferries || st.steps !== steps)
				continue
			const cur = out.get(node)
			if (cur === undefined || cost < cur.moves ||
				(cost === cur.moves && (ferries < cur.ferries ||
					(ferries === cur.ferries && steps < cur.steps))))
				out.set(node, { moves: cost, ferries, steps })
			if (!can_extend(node))
				continue
			for (const e of neighbors(node)) {
				if (e.ferry) {
					/* 过轮渡本身占一整次 Rail Move，到达对岸后重新计一程 */
					push(e.node, 0, cost + ctx.mul, ferries + 1, steps + 1,
						ctx.capOf(e.node) === 5)
					continue
				}
				const w = Math.max(1, e.w | 0)
				const cap = cap5 ? 5 : 10
				if (seg > 0 && seg + w <= cap) {
					push(e.node, seg + w, cost, ferries, steps + w, cap5)
				} else {
					const c = ctx.capOf(e.node)
					const add = Math.max(1, Math.ceil(w / c)) * ctx.mul
					push(e.node, (w % c) || c, cost + add, ferries, steps + w,
						c === 5)
				}
			}
		}
	}
	return out
}

function rail_moves_map(state, side, from, init_steps) {
	const m = new Map()
	for (const [ h, v ] of rail_moves_detail(state, side, from, init_steps))
		m.set(h, v.moves)
	return m
}

function rail_cost(steps) {
	if (steps <= 0)
		return 0
	return Math.ceil(steps / 10)
}

/* 13.32：盟军空中优势下，Axis WF 每次 Rail Move 降为 5 格。 */
function rail_max_steps(state, us) {
	const u = us && UNITS_BY_ID[us.id]
	let base = 10
	if (state.engine === "grand" && u && side_of_unit(u) === "AX" &&
		allied_air_supremacy(state) && grand_front_of_hex(us.grid) === "WF")
		base = 5
	return base + shq_cmd_of(state, us) * 10
}

/* 18.32：Area 之间的 Rail Route 目标（目标 Area 须为己方控制） */
function area_rail_targets(state, side, area) {
	const out = []
	for (const l of area_links(area)) {
		if (l.type !== "rail")
			continue
		const other = l.from.type === "area" && l.from.name !== area
			? l.from.name
			: (l.to.type === "area" && l.to.name !== area ? l.to.name : null)
		if (!other || out.indexOf(other) !== -1)
			continue
		if ((state.areas || {})[other] !== side)
			continue
		/* 18.35：交战 District 不能铁路进入；交战 Region 仅 Original Defender */
		if (area_engaged(state, other)) {
			const od = OFF_MAP_AREAS[other] || {}
			if (od.sizeType === "small" ||
				(state.area_original || {})[other] !== side)
				continue
		}
		out.push(other)
	}
	return out
}

function is_rail_target(state, side, us) {
	if (!state.shq_advance || state.shq_advance.mode !== "rail")
		return false
	if (us.moved)
		return false
	if (is_active_hq(state, us))
		return false

	if (is_retreat_unit(state, us))
		return false
	const area = area_of_grid(us.grid)
	if (area) {
		const net = rail_network(state, side)
		for (const l of area_links(area)) {
			if (l.type !== "rail")
				continue
			const other = l.from.type === "area" && l.from.name !== area
				? l.from.name
				: (l.to.type === "area" && l.to.name !== area ? l.to.name : null)
			if (other) {
				if ((state.areas || {})[other] === side)
					return true
			} else {
				const h = l.from.type === "hex" ? l.from.hex : l.to.hex
				if (h && net.has(h) && (state.control || {})[h] === side)
					return true
			}
		}
		return false
	}
	return rail_network(state, side).has(us.grid)
}

function hq_move_rail(state, current, arg) {
	if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
		throw new Error("还没轮到" + side_label(action_side(state)) + "移动 HQ/SHQ")
	const sess = state.hq_rail
	if (!sess || !sess.unit)
		throw new Error("当前不是铁路运输模式")
	if (state.sel !== sess.unit)
		throw new Error("请先选中要铁路运输的 HQ")
	const us = state.units.find(x => x.id === sess.unit)
	const u = us && UNITS_BY_ID[us.id]
	if (!us || !u || !on_map(us.grid))
		throw new Error("Invalid action: 找不到选中的单位")
	if (side_of_unit(u) !== action_side(state))
		throw new Error("Invalid action: 只能运输己方单位")
	if (u.type !== "SHQ" && u.type !== "THQ")
		throw new Error("Invalid action: 只有 SHQ/THQ 可以铁路运输")
	if (!is_active_hq(state, us))
		throw new Error("Invalid action: 本环节只能移动活跃的 HQ/SHQ")
	if (!hq_can_move_in_hq_phase(state, us))
		throw new Error("Invalid action: 闪击激活的 HQ 在本环节不能移动")
	if (us.moved)
		throw new Error("该 SHQ 本环节已移动过")
	const target = String(arg)
	if (target === us.grid)
		throw new Error("Invalid action: 目标格就是当前格")
	const dist = rail_distances(state, action_side(state), us.grid)
	if (!dist.has(target))
		throw new Error("Invalid action: 目标格不在己方铁路网中或不可达")
	const steps = dist.get(target)

	const max_steps = rail_max_steps(state, us)
	if (steps > max_steps)
		throw new Error("Invalid action: SHQ 铁路运输上限为 " + max_steps +
			" 格（该目标需 " + steps + " 格）")
	/* 9.11：轮渡要额外消耗 Rail Move；HQ 自身的战略移动额度 = 1 + 指挥点 次 */
	const rail_moves = rail_moves_map(state, action_side(state), us.grid, 0)
	const need_moves = rail_moves.get(target)
	const allowed_moves = 1 + shq_cmd_of(state, us)
	if (need_moves === undefined || need_moves > allowed_moves)
		throw new Error("Invalid action: 铁路运输次数不足（需 " + need_moves +
			" 次，最多 " + allowed_moves + " 次）")
	if (rail_target_has_enemy(state, target))
		throw new Error("Invalid action: 铁路运输不能接战（目标格含敌方单位）")
	if (is_retreat_locked(state, target))
		throw new Error("Invalid action: 该格已有撤退标记，本移动阶段不能移入")
	us.grid = target
	us.moves_left = 0
	us.moved_steps = (us.moved_steps || 0) + 1
	us.moved = true
	us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
	state.sel = null
	state.hq_rail = null

	end_hq_activation(state, us)
	return state
}

/* 5.8 / #3：HQ 自身在 MF 沿道路战略移动。
 * 距离按「道路/铁路格边 + 全程 MF + 友方领土 + 无敌军」的四邻 BFS 计算。 */
function hq_road_distances(state, us) {
	const u = UNITS_BY_ID[us.id]
	const side = u ? side_of_unit(u) : null
	const dist = new Map()
	if (!side || grand_front_of_hex(us.grid) !== "MF")
		return dist
	dist.set(us.grid, 0)
	const queue = [ us.grid ]
	while (queue.length) {
		const cur = queue.shift()
		const d = dist.get(cur)
		for (const n of hex_neighbors(cur)) {
			if (dist.has(n))
				continue
			if (!on_map(n) || !playable_has(state, n))
				continue
			if (grand_front_of_hex(n) !== "MF")
				continue
			if (!mf_road_edge(cur, n))
				continue
			if (!mf_road_friendly(state, side, n))
				continue
			if (state.units.some(x => x.grid === n &&
				side_of_unit(UNITS_BY_ID[x.id]) !== side))
				continue
			dist.set(n, d + 1)
			queue.push(n)
		}
	}
	return dist
}

/* #3：上限 10 + 剩余指挥点×10 格；前 10 格为 HQ 自身战略移动额度，
 * 此后每 10 格耗 1 次 Supreme Move。 */
function hq_road_cost(steps) {
	return Math.max(0, Math.ceil(steps / 10) - 1)
}

function hq_road_move(state, current, arg) {
	if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
		throw new Error("还没轮到" + side_label(action_side(state)) + "移动 HQ/SHQ")
	const sess = state.hq_rail
	if (!sess || !sess.unit || sess.mode !== "road")
		throw new Error("当前不是道路战略移动模式")
	if (state.sel !== sess.unit)
		throw new Error("请先选中要沿道路战略移动的 HQ")
	const us = state.units.find(x => x.id === sess.unit)
	const u = us && UNITS_BY_ID[us.id]
	if (!us || !u || !on_map(us.grid))
		throw new Error("Invalid action: 找不到选中的单位")
	if (side_of_unit(u) !== action_side(state))
		throw new Error("Invalid action: 只能移动己方单位")
	if (u.type !== "SHQ" && u.type !== "THQ")
		throw new Error("Invalid action: 只有 SHQ/THQ 可以在 MF 沿道路战略移动")
	if (!is_active_hq(state, us))
		throw new Error("Invalid action: 本环节只能移动活跃的 HQ/SHQ")
	if (!hq_can_move_in_hq_phase(state, us))
		throw new Error("Invalid action: 闪击激活的 HQ 在本环节不能移动")
	if (us.moved)
		throw new Error("该 HQ 本环节已移动过")
	if ((us.moves_left || 0) <= 0)
		throw new Error("该 HQ 没有剩余移动力")
	const target = String(arg)
	if (target === us.grid)
		throw new Error("Invalid action: 目标格就是当前格")
	const dist = hq_road_distances(state, us)
	if (!dist.has(target))
		throw new Error("Invalid action: 目标格不在 MF 道路上或不可达")
	const steps = dist.get(target)
	const max_steps = rail_max_steps(state, us)
	if (steps > max_steps)
		throw new Error("Invalid action: HQ 道路战略移动上限为 " + max_steps +
			" 格（该目标需 " + steps + " 格）")
	const cost = hq_road_cost(steps)
	const left = shq_cmd_of(state, us)
	if (cost > left)
		throw new Error("Invalid action: Supreme Move 不足（需 " + cost +
			" 次，剩余 " + left + " 次）")
	us.grid = target
	us.moves_left = 0
	us.moved_steps = (us.moved_steps || 0) + 1
	us.moved = true
	us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
	state.sel = null
	state.hq_rail = null
	state.log.push(">" + u.name + " 沿 MF 道路战略移动 " + steps + " 格至 " +
		hex_name(target) + (cost ? "（耗 " + cost + " 次 Supreme Move）" : ""))
	/* 与铁路战略移动（`hq_move_rail`）一致：移动后停止激活。 */
	end_hq_activation(state, us)
	return state
}

/* 7.62 / 14.41 / 14.42：突击战的击退骰区间。
 * - 空降突击（含与河流/海上突击组合，14.42）：只有掷 1 才击退（SR）；
 * - 空降突击要塞（14.41）：1-3，且对 Fort 单位无效（见 air_assault_spares_forts）；
 * - 泥泞影响区的普通突击：1-3（2026-10-11 用户定义）；
 * - 其他突击：1-2。 */
function assault_push_range(state, hex) {
	if ((state.battles || {})[hex] !== "assault")
		return 0
	/* 20.16：被突袭国领土内的突击不可击退（ignore Repulse results）；
	 * 1.44 堡垒港例外暂未建模，见规则书缺口审计。 */
	if (surprised_territory(state, hex))
		return 0
	const hasPara = state.units.some(x => x.grid === hex && x.airdrop_unit)
	if (hasPara)
		return is_fortress_hex(hex) ? 3 : 1
	return hex_weather(state, hex) === "泥泞" ? 3 : 2
}

function is_retreat_unit(state, us) {
	const side = action_side(state)
	if (side_of_unit(UNITS_BY_ID[us.id]) !== side)
		return false
	if (!is_engagement_hex(state, us.grid))
		return false
	return !state.units.some(x => x.id !== us.id && x.grid === us.grid &&
		side_of_unit(UNITS_BY_ID[x.id]) === side)
}

function rail_disengage_pending(state, us) {
	return engagements_at_start(state).has(us.phase_start) &&
		us.grid === us.phase_start
}

function rail_target_has_enemy(state, h) {
	const side = action_side(state)
	return state.units.some(us => us.grid === h &&
		side_of_unit(UNITS_BY_ID[us.id]) !== side)
}

function is_retreat_locked(state, h) {
	return !!((state.retreats || {})[h])
}

function is_fortress_hex(h) {
	const cities = ((data.geography && data.geography.cities) || {})[h]
	return !!(cities && cities.some(c => c.fortress === true))
}

function terrain_double_hex(h) {
	const t = (data.geography && data.geography.cells[h] || {}).terrain || []
	return t.includes("森林") || t.includes("丘陵") ||
		t.includes("沼泽") || t.includes("山地") || is_big_city_hex(h)
}

function is_big_city_hex(h) {
	const cities = ((data.geography && data.geography.cities) || {})[h]
	return !!(cities && cities.some(c => c.size === "大城市"))
}

function has_combat_support(state, hex) {
	const atkSide = action_side(state)
	const orders = state.hq_orders || {}
	for (const id in orders) {
		const ord = orders[id]
		const us = state.units.find(x => x.id === id)
		if (!us || !on_map(us.grid))
			continue
		if (side_of_unit(UNITS_BY_ID[us.id]) !== atkSide)
			continue
		/* 15.511：Invasion HQ 只支援海/沿海范围内的可登陆海岸 */
		if (is_invasion_order(ord)) {
			if (is_invadable_hex(hex) &&
				invasion_support_hexes(state, us, ord.lv || 0).has(hex))
				return true
			continue
		}
		if (!order_projects_range(ord))
			continue
		/* 指挥范围以激活等级（含指挥瘫痪降级）投射 */
		if (command_range_hexes(state, us.grid, ord.lv || 0).includes(hex))
			return true
	}
	return false
}

function defense_advantage(state, hex) {
	/* 2026-10-11 用户定义：泥泞影响区战斗中防守方最低双倍防御；
	 * 无战斗支援再升三级；原始守方的要塞三倍防御正常覆盖。 */
	let level = (terrain_double_hex(hex) || hex_weather(state, hex) === "泥泞")
		? "double" : "none"
	if (is_fortress_hex(hex)) {
		const eng = hex_engagement(state, hex)
		const defSide = defender_side_at(state, hex, action_side(state))
		if (eng && eng.defender === defSide)
			level = "triple"
	}
	if (!has_combat_support(state, hex))
		level = level === "none" ? "double" : level === "double" ? "triple" : "immune"
	return level
}

function convert_def_loss(adv, damage, carry) {
	if (adv === "immune")
		return { loss: 0, carry: 0 }
	const div = adv === "triple" ? 3 : adv === "double" ? 2 : 1
	const total = damage + carry
	return { loss: Math.floor(total / div), carry: total % div }
}

function pursuit_defense_advantage(state, from, ret_side) {
	if (is_fortress_hex(from) && (state.retreat_eng || {})[from] === ret_side)
		return "triple"
	if (terrain_double_hex(from))
		return "double"
	/* 2026-10-11 用户定义：泥泞影响区的追击战，撤退方最低双倍防御，
	 * 攻击方无战斗支援时升级为三倍防御。 */
	if (hex_weather(state, from) === "泥泞")
		return has_combat_support(state, from) ? "double" : "triple"
	return "none"
}

function active_hq_units(state) {
	const list = []
	for (const us of state.units) {
		const ord = state.hq_orders && state.hq_orders[us.id]
		if (ord && (on_map(us.grid) || area_of_grid(us.grid)))
			list.push({ us, ord })
	}
	return list
}

function air_range_hexes(state, h, x) {
	const reach = new Set()
	let frontier = [ h ]
	for (let d = 0; d < x; d++) {
		const next = []
		for (const f of frontier)
			for (const n of hex_neighbors(f)) {
				/* 1939 全战役的可玩区是整张地图（含海洋格），旧东线小剧本
				 * 才用 EAST_UNION 限制。空袭可以越过海洋/不可通过地形，
				 * 只有中立国领土不能穿越（下一行过滤）。 */
				const inRange = is_grand(state) ? on_map(n) : playable_has(state, n)
				if (!inRange || reach.has(n))
					continue
				const c = (data.geography.cells || {})[n]
				if (!c)
					continue
				/* 13.2：Air Range 不能进入中立国领土 */
				if ((state.control || {})[n] === "中立")
					continue
				reach.add(n)
				next.push(n)
			}
		frontier = next
	}
	return [ ...reach ]
}

function air_target_hexes(state, mk) {
	const battles = state.battles || {}
	const occupied = new Set((state.air_marks || []).map(m => m.hex))
	const fromMF = grand_front_of_hex(mk.hex) === "MF"
	return air_range_hexes(state, mk.hex, mk.range || mk.level)
		.filter(h => battles[h] && !occupied.has(h) &&
			/* 21.34：只有 MF 内的 HQ 才能空袭 MF */
			(!fromMF && grand_front_of_hex(h) === "MF" ? false : true))
}

function init_air_marks(state) {
	const marks = []
	for (const { us, ord } of active_hq_units(state)) {
		const u = UNITS_BY_ID[us.id]
		const side = SIDE_OF_ROLE[state.active]
		let range = u.type === "SHQ" ? ord.lv * 2 : ord.lv
		/* 13.31 盟军 Extended Air Range（W'43 起）：SHQ 为 cv 的 3 倍 */
		if (side === "AP" && extended_air_range(state))
			range = u.type === "SHQ" ? ord.lv * 3 : ord.lv * 2
		if (on_map(us.grid)) {
			marks.push({
				id: "air-" + us.id,
				hex: us.grid,
				level: ord.lv,
				range,
				side,
				moved: false,
			})
			continue
		}
		/* 18.2：Area 内 HQ 的 Air Range 从地图端点出发，扣除 Route 距离。 */
		const areaName = area_of_grid(us.grid)
		if (!areaName)
			continue
		for (const h of area_map_links(areaName)) {
			const link = area_links(areaName).find(l =>
				(l.from.type === "hex" && l.from.hex === h) ||
				(l.to.type === "hex" && l.to.hex === h))
			const rr = range - (link ? link.distance : 0)
			if (rr < 0)
				continue
			marks.push({
				id: "air-" + us.id + "-" + h,
				hex: h,
				level: ord.lv,
				range: rr,
				side,
				moved: false,
			})
		}
	}
	state.air_marks = marks
	state.air_sel = null
}

const SIDE_OF_ROLE = {
	"Axis Powers": "AX",
	"Allied Powers": "AP",
	"Soviet Union": "SU",
}

function action_side(state) {
	return SIDE_OF_ROLE[state.active]
}

function atk_side(state) {
	return SIDE_OF_ROLE[state.turn_side || state.active]
}

function opposite_side(side) {
	return side === "AX" ? "SU" : "AX"
}

/* 2026-10-21 三席：某阵营的敌方集合。AP 与 SU 互不为敌。 */
function enemies_of(side) {
	if (side === "AX")
		return [ "AP", "SU" ]
	return [ "AX" ]
}

/* 2026-10-21 三席战斗：守方不再假定为 opposite_side(攻方)。
 * AX 的对手可能是 AP 或 SU（AP 与 SU 互不为敌），因此从交战格内实际
 * 存在的非攻方单位推导守方；空场时才回退到旧二元映射。 */
function prune_battle_originals(state) {
	for (const hex in (state.battle_defender || {})) {
		if (!is_engagement_hex(state, hex)) {
			delete state.battle_defender[hex]
			if (state.battle_start)
				delete state.battle_start[hex]
		}
	}
}

function set_battle_original(state, hex) {
	state.battle_defender = state.battle_defender || {}
	state.battle_start = state.battle_start || {}
	if (state.battle_defender[hex]) {
		const orig = state.battle_defender[hex]
		const has = state.units.some(us => us.grid === hex && on_map(us.grid) &&
			side_of_unit(UNITS_BY_ID[us.id]) === orig)
		/* 6.5：只有同一半月内原守方全部撤离后，新接战才重判 Original Defender。 */
		if (has || state.date_idx !== state.battle_start[hex])
			return
	}
	const eng = hex_engagement(state, hex)
	if (eng) {
		state.battle_defender[hex] = eng.defender
		if (state.battle_start[hex] == null)
			state.battle_start[hex] = state.date_idx
	}
}

function defender_side_at(state, hex, atkSide) {
	/* 承损结算开始后固定守方：即使守军已全部被消灭，也不再从空场
	 * 回退到二元映射，避免把损失错派给中立的第三方。 */
	if (state.resolve && state.resolve.hex === hex && state.resolve.defender)
		return state.resolve.defender
	const stored = state.battle_defender && state.battle_defender[hex]
	const sides = new Set()
	for (const us of state.units) {
		if (us.grid !== hex || !on_map(us.grid))
			continue
		const s = side_of_unit(UNITS_BY_ID[us.id])
		if (s && s !== atkSide)
			sides.add(s)
	}
	if (stored) {
		if (sides.has(stored))
			return stored
		/* 6.5 / 承受损失：原守方单位已全部被消灭、格内已无其他守方时，
		 * 仍按原守方结算剩余损失与确认，不能回退到二元映射（AX→SU），
		 * 否则会在 AP 守军全灭后错误要求中立的苏联玩家承损。 */
		if (!sides.size)
			return stored
	}
	if (sides.size === 1)
		return [ ...sides ][0]
	if (sides.size > 1)
		return "争议"
	return opposite_side(atkSide)
}

function side_name_of_seat(seat) {
	return SIDE_OF_ROLE[seat] || seat
}

function side_label(side) {
	return side === "AX" ? "轴心国" : side === "SU" ? "苏联"
		: side === "AP" ? "盟军" : String(side)
}

function is_top_half(idx) {
	return idx % 2 === 0
}
/* 1939 全战役开局第一回合（1939年9月上半月）：跳过生产与外交，
 * 因此指挥阶段也不提供宣战选项。 */
function grand_opening_half(state) {
	return is_grand(state) && is_grand_scenario(state.scenario) &&
		(state.date_idx || 0) === (state.date_first_idx || 0)
}
function date_half_of(idx) {
	return is_top_half(idx) ? "上半月" : "下半月"
}

function date_label(state, idx) {
	const ds = date_base(state)
	const m0 = (ds.month - 1) + Math.floor(idx / 2)
	const month = m0 % 12 + 1
	const year = ds.year + Math.floor(m0 / 12)
	return year + "年" + month + "月" + date_half_of(idx)
}

/* 月粒度标签（2026-10-10 用户定义）：增援月份不分上/下半月——"1942年6月"、
 * "1943年2月" 等。由 date_label 去掉「上半月/下半月」得到当前月份标签。 */
function date_month_label(state, idx) {
	return date_label(state, idx).replace(/[上下]半月$/, "")
}

/* 提示栏日期前缀（2026-10-11 用户定义）：界面上方提示栏文字统一前置年月——
 * 生产阶段只到月份（仅上半月有生产），其余阶段含上/下半月，即"XX年XX月上半
 * 月：" 或 "XX年XX月："。初设阶段（date_idx 尚未开始）不加前缀。 */
function prompt_date_pfx(state) {
	if (state.date_idx === undefined)
		return ""
	const p = state.phase === "production"
		? date_month_label(state, state.date_idx)
		: date_label(state, state.date_idx)
	return p + "："
}

const IT8_ID = "48"

/* 待部署增援格中的单位判定：蓝色方案用东线增援表（另含 IT8 的既有特例），
 * 巴巴罗萨用其自身增援表。 */
const EAST_REINF_IDS = new Set((east.delayed || []).map(e => String(e.id)))

EAST_REINF_IDS.add(IT8_ID)

const BARBAROSSA_REINF_IDS = new Set((barbarossa.delayed || []).map(e => String(e.id)))

/* 1939 全战役增援：模块按 {date, side, entries[]} 分组，规则层展平为
 * spawn_month_reinf 需要的 {id,date,level}。 */
const GRAND_DELAYED = []
for (const r of (grand1939.reinforcements || []))
	for (const e of r.entries || [])
		GRAND_DELAYED.push({ id: String(e.id), date: r.date, level: e.level })
const GRAND_REINF_IDS = new Set(GRAND_DELAYED.map(e => e.id))

function reinf_ids(state) {
	if (state && is_grand_scenario(state.scenario))
		return GRAND_REINF_IDS
	return state && state.scenario === BARBAROSSA_SCENARIO
		? BARBAROSSA_REINF_IDS : EAST_REINF_IDS
}

const SETUP_REINF_IDS = new Set([ "315", "201" ])
function is_setup_reinf(state, us) {
	return !!us && state.scenario === EAST_SCENARIO && state.turn === 1 &&
		SETUP_REINF_IDS.has(String(us.id))
}

function scenario_delayed(state) {
	if (state && is_grand_scenario(state.scenario))
		return GRAND_DELAYED
	return state && state.scenario === BARBAROSSA_SCENARIO
		? barbarossa.delayed || [] : east.delayed || []
}

function pending_reinforcements(state, side) {
	/* 2026-10-10 用户定义：增援统一位于该侧的待部署增援格
	 * （DEPLOY_HEXES[side]）。初设/生产阶段的增援部署交互（select_unit/move、
	 * select_reinforce/deploy_reinforce）全部以本函数为核心判定，自动随迁。 */
	const hex = DEPLOY_HEXES[side]
	if (!hex)
		return []
	return state.units
		.filter(us => us.grid === hex && reinf_ids(state).has(us.id) &&
			side_of_unit(UNITS_BY_ID[us.id]) === side)
		.map(us => us.id)
}

const EAST_SCENARIO = "蓝色方案（1942年6月）"
/* 更名前的旧存档（创建于仍叫“东线”时）继续识别原名 */
const EAST_SCENARIO_LEGACY = "东线（1942年6月）"
const BARBAROSSA_SCENARIO = "巴巴罗萨教学剧本"

/* 剧本月度数据调整（2026-10-12 用户定义）：每月开始时（生产阶段之前）
 * 调整基础 PP（state.base_pp，永久调整）与空袭火力（state.air_power）。
 * 键为月标签（date_month_label），条目按顺序执行：["ax_air"|"su_air",
 * 目标火力] 或 ["ax_pp"|"su_pp", 增量]。 */
const COMMON_MONTH_TWEAKS = {
	"1942年12月": [ [ "su_air", "DF" ], [ "su_pp", 8 ] ],
	"1943年6月": [ [ "ax_pp", 10 ] ],
	"1943年12月": [ [ "ax_air", "SF" ] ],
}
const MONTH_TWEAKS = {
	[BARBAROSSA_SCENARIO]: Object.assign({
		"1941年12月": [ [ "ax_air", "DF" ], [ "su_pp", 6 ] ],
		"1942年6月": [ [ "ax_pp", 10 ], [ "su_pp", 6 ] ],
	}, COMMON_MONTH_TWEAKS),
	[EAST_SCENARIO]: COMMON_MONTH_TWEAKS,
	[EAST_SCENARIO_LEGACY]: COMMON_MONTH_TWEAKS,
}

function apply_month_tweaks(state) {
	const tbl = MONTH_TWEAKS[state.scenario]
	if (!tbl)
		return
	const idx = state.date_idx || 0
	const month = date_month_label(state, idx)
	/* 月份切换后的首个序号才触发（同月第二序号不重复调整） */
	if (month === date_month_label(state, idx - 1))
		return
	const step = tbl[month]
	if (!step)
		return
	/* 拷贝后调整，避免改写剧本配置共享对象 */
	state.base_pp = Object.assign({}, state.base_pp || {})
	state.air_power = Object.assign({}, state.air_power || {})
	const lines = []
	for (const [ key, val ] of step) {
		if (key === "ax_air") {
			lines.push("AX空袭火力：" + state.air_power.AX + "→" + val)
			state.air_power.AX = val
		} else if (key === "su_air") {
			lines.push("SU空袭火力：" + state.air_power.SU + "→" + val)
			state.air_power.SU = val
		} else if (key === "ax_pp") {
			lines.push("AX基础PP：+" + val)
			state.base_pp.AX = (state.base_pp.AX || 0) + val
		} else if (key === "su_pp") {
			lines.push("SU基础PP：+" + val)
			state.base_pp.SU = (state.base_pp.SU || 0) + val
		}
	}
	if (lines.length) {
		if (state.log.length && state.log[state.log.length - 1] !== "")
			state.log.push("")
		for (const l of lines)
			state.log.push(l)
	}
}

/* 东线系剧本（2026-10-11）：东线教学剧本与巴巴罗萨教学剧本共用的玩法动作
 * （指挥/移动/战斗/生产/天气等）。其余剧本（波兰战役等）走通用分支。 */
function is_east_family(sc) {
	return sc === EAST_SCENARIO || sc === EAST_SCENARIO_LEGACY || sc === BARBAROSSA_SCENARIO
}

/* 剧本能力判断（2026-10-21）：动作守卫不再写死「东线系」。
 * 全战役剧本在 setup 时写入 state.engine = "grand"；东线两剧本无此字段，
 * 继续按 is_east_family 放行。这样 49 处动作守卫可以共用同一入口。 */
function scenario_playable(state) {
	return state.engine === "grand" || is_east_family(state.scenario)
}

/* 剧本配置（2026-10-11 分层：rules.js 通用机制，各剧本 config 覆盖基础信息） */
function scenario_config(scenario) {
	if (is_grand_scenario(scenario))
		return grand1939.config || {}
	if (scenario === BARBAROSSA_SCENARIO)
		return barbarossa.config || {}
	return east.config || {}
}

const _ranges = (data.geography && data.geography.controlRanges) || {}
const _rangeKeys = (east.config && east.config.controlRanges) || {}
const AX_RANGE = new Set(_ranges[_rangeKeys.AX || "小剧本轴心控制范围"] || [])
const SU_RANGE = new Set(_ranges[_rangeKeys.SU || "小剧本苏联控制范围"] || [])

const PURE_SEA_RANGE = new Set(_ranges[_rangeKeys.sea || "小剧本会使用到的纯海洋格"] || [])
const EAST_UNION = new Set([ ...AX_RANGE, ...SU_RANGE, ...PURE_SEA_RANGE ])

function is_pure_sea_hex(id) {
	const t = (data.geography && data.geography.cells[id] || {}).terrain || []
	return t.includes("纯海洋格")
}
const RANGE_OF_SIDE = { AX: AX_RANGE, SU: SU_RANGE, AP: null }

let RUNTIME_STATE = null

/* 20.492：停战被拒后转化的「自由法国（转化）」单位。
 * 单设类别 FFC：既不当 FR（失去 20.41 炮兵等法国特例），也不当原生 FF
 * （不可重建、按英美军补给）。唯一真相是 `state.ffc_ids`（id → true），
 * 以便只拿得到单位定义（def）的函数也能判定；实例上另打 `us.ff = "conv"`
 * 仅供序列化后辨认。 */
function is_ffc(state, x) {
	const id = (x && typeof x === "object") ? x.id : x
	return !!(id != null && state && state.ffc_ids && state.ffc_ids[String(id)])
}

function side_of_unit(u, state) {
	/* 17.7：西班牙共和卫戍属于盟军，尽管其民族代码是 SP（国民派） */
	if (u && SPANISH_REP_IDS.has(String(u.id)))
		return "AP"
	/* 17.7 反向：西班牙国民卫戍属于轴心 */
	if (u && SPANISH_NAT_IDS.has(String(u.id)))
		return "AX"
	const st = state || RUNTIME_STATE
	/* 20.77：南斯拉夫经 DE/AR 加入时，克罗地亚部队归轴心、塞尔维亚归盟军 */
	if (u && u.nation === "YU" && st && st.yu_join && st.yu_join !== "all")
		return /\(克\)/.test(u.name || "") ? "AX" : "AP"
	if (is_grand(st) && st.nation_side && u && u.nation && st.nation_side[u.nation])
		return st.nation_side[u.nation]
	return (data.nations_by_code[u.nation] || {}).side
}

const ON_MAP = /^\d{4}$/
/* 21.315 / 1939 特殊：但泽（1124）为非军事化自由市。初设不得放任何单位；
 * 之后轴心或盟军（波兰）可进入，不构成宣战。 */
const DANZIG_HEX = "1124"
/* 但泽自由市与东普鲁士（1125）之间的走廊：地图格边标为水域，但 1939
 * 战役中该走廊允许轴心/盟军通过（否则 AGN 无法经但泽指挥东普鲁士）。 */
function danzig_corridor(a, b, state) {
	return !!state && is_grand(state) && is_grand_scenario(state.scenario) &&
		((a === DANZIG_HEX && b === "1125") ||
			(a === "1125" && b === DANZIG_HEX))
}
/* 待部署增援格（2026-10-10 用户定义）：AX/SU/AP 各自的待部署增援格
 * （0924/0925/0815）。这些格只是借用了六角格网络格的位置（三格均为纯海洋格），
 * 本质是地图外的标记格——其中的增援单位不参与指挥/移动/战斗/补给等任何地图
 * 流程（单位保持在待部署格等待部署），直到玩家将其部署到主地图。on_map 对它们
 * 返回 false，全部地图流程判定（on_map 是唯一入口）自动排除。 */
const DEPLOY_HEXES = { AX: "0924", SU: "0925", AP: "0815" }
const DEPLOY_HEX_SET = new Set(Object.values(DEPLOY_HEXES))
function is_reinf_deploy_hex(grid) {
	return DEPLOY_HEX_SET.has(grid)
}
function on_map(grid) {
	return ON_MAP.test(grid) && !is_reinf_deploy_hex(grid)
}

/* 可玩区判断（2026-10-21）：全战役剧本用 state.playable，东线两剧本沿用
 * EAST_UNION。全图 1172 格，array.includes 足够快；不把 Set 放进 state。 */
function playable_has(state, h) {
	if (state && state.playable && state.playable.length)
		return state.playable.includes(h)
	return EAST_UNION.has(h)
}

/* 中立/未参战限制（2026-10-21）：1939 剧本里大量国家中立，不能仅凭
 * 「无敌军」就进入。EF 未激活时轴心不得进入苏联、苏联不得离开本土。 */
/* 16.2：合作国允许该阵营铁路/移动通过，但不能驻留（这里先允许通行）。 */
function cooperating_hex(state, side, h) {
	const cell = (data.geography.cells || {})[h]
	if (!cell || !cell.nation)
		return false
	for (const nation in (state.cooperating || {})) {
		if (state.cooperating[nation] !== side)
			continue
		const regions = NATION_REGIONS[nation] || [ nation ]
		if (regions.indexOf(cell.nation) !== -1)
			return true
	}
	return false
}

/* 20.11：Afrika HQ 到达前，德军不得进入埃及。 */
function afrika_hq_on_map(state) {
	return state.units.some(us => us.id === "32" && on_map(us.grid))
}

function coop_stay_error(state) {
	if (!is_grand(state))
		return null
	const side = action_side(state)
	const stay = state.units.filter(us => on_map(us.grid) &&
		side_of_unit(UNITS_BY_ID[us.id]) === side &&
		cooperating_hex(state, side, us.grid))
	if (!stay.length)
		return null
	return "合作国领土不能驻留，请先把 " +
		stay.map(us => UNITS_BY_ID[us.id].name).join("、") + " 移出"
}

/* 20.92：4 个中东委任地（地图地区名）。轴心进入这些地区**不需要宣战**。 */
const ME_MANDATE_MAP_REGIONS = [
	"叙利亚", "伊拉克", "巴勒斯坦", "波斯南部", "波斯北部",
]

/* 20.921：盟军对伊拉克/波斯享有通行权（这两地控制权仍保持中立） */
const MANDATE_TRANSIT_REGIONS = [ "伊拉克", "波斯南部", "波斯北部" ]

function may_enter_hex(state, side, h) {
	const ctrl = (state.control || {})[h]
	if (ctrl === undefined)
		return false
	if (ctrl === "中立") {
		if (h === DANZIG_HEX && (side === "AX" || side === "AP"))
			return true
		const c = (data.geography.cells || {})[h]
		/* 20.92：轴心进入中东委任地无需宣战（21.396） */
		if (side === "AX" && c && ME_MANDATE_MAP_REGIONS.indexOf(c.nation) !== -1)
			return true
		/* 20.921：盟军可经/驻 委任地基地（不得在基地外驻留由移动结束的检查约束） */
		if (side === "AP" && c && MANDATE_TRANSIT_REGIONS.indexOf(c.nation) !== -1)
			return true
		return cooperating_hex(state, side, h)
	}
	/* 巴巴罗萨/东线没有 front_active，EF 从开局即交战 */
	const efActive = state.front_active ?
		!!state.front_active.EF : is_east_family(state.scenario)
	if (side === "AX") {
		if (ctrl === "SU" && !efActive)
			return false
		return true
	}
	if (side === "SU") {
		if (!efActive && ctrl !== "SU")
			return false
		return true
	}
	return true
}

/* 16.42 Axis-Soviet Border Disputes：苏联中立（莫洛托夫条约）期间，
 * 东波兰/波罗的海/比萨拉比亚的无人防守边境格可被对方 1 格推进并兼并。 */
const BORDER_DISPUTE_REGIONS = [ "波兰东部", "波罗的海国家", "比萨拉比亚" ]

function border_dispute_enabled(state) {
	return is_grand(state) && is_grand_scenario(state.scenario) &&
		!!(state.flags && state.flags.polish_partition) &&
		!(state.front_active && state.front_active.EF)
}

function border_dispute_targets(state, side, us) {
	if (!border_dispute_enabled(state))
		return []
	const enemy = side === "AX" ? "SU" : "AX"
	const ctrl = state.control || {}
	const out = []
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (!c || BORDER_DISPUTE_REGIONS.indexOf(c.nation) === -1)
			continue
		if (ctrl[h] !== enemy)
			continue
		if (state.units.some(us => us.grid === h &&
			side_of_unit(UNITS_BY_ID[us.id]) === enemy))
			continue
		const fd = (hex_neighbors(h) || []).find(n => ctrl[n] === side &&
			(us ? us.grid === n : state.units.some(x => x.grid === n &&
				side_of_unit(UNITS_BY_ID[x.id]) === side)))
		if (fd)
			out.push(h)
	}
	return out
}

function resolve_border_dispute(state, side, target) {
	const unit = state.sel && state.units.find(us => us.id === state.sel)
	const u = unit && UNITS_BY_ID[unit.id]
	if (!unit || !u || side_of_unit(u) !== side)
		throw new Error("请先选中一个相邻的己方单位")
	if (!border_dispute_targets(state, side, unit).includes(target))
		throw new Error("该格不是该单位可推进的无人防守边境格")
	const enemy = side === "AX" ? "SU" : "AX"
	unit.grid = target
	unit.moved = true
	if (state.revealed && state.revealed[unit.id])
		delete state.revealed[unit.id]
	state.control[target] = side
	state.log.push(">" + UNITS_BY_ID[unit.id].name + " 边境争议推进至 " +
		hex_name(target) + "，兼并该格（无需宣战）")
	state.log.push(">原控制方 " + side_label(enemy) + " 未防守该边境格")
	return state
}

const HOMELAND_REGIONS = {
	RO: [ "罗马尼亚", "北特兰西瓦尼亚", "比萨拉比亚" ],
	HU: [ "匈牙利", "北特兰西瓦尼亚" ],
	BU: [ "保加利亚" ],
	GE: [ "德国" ],
	SU: [ "苏联", "波兰东部", "波罗的海国家", "比萨拉比亚" ],
}

const REBUILD_HOMELAND = {
	GE: HOMELAND_REGIONS.GE,
	RO: HOMELAND_REGIONS.RO,
	HU: HOMELAND_REGIONS.HU,
	BU: HOMELAND_REGIONS.BU,
	SU: HOMELAND_REGIONS.SU,
}

/* 20.1：但泽（1124）与西波兰在 DE PW（假战）之后才并入德国本土。
 * 之前虽由轴心控制，但不作为家乡到达/重建点。 */
function german_homeland(state) {
	const out = [ "德国" ]
	if (state && state.flags && state.flags.phony_war)
		out.push("波兰西部")
	return out
}

const CELLS_BY_REGION = (() => {
	const m = new Map()
	const geo = (data.geography && data.geography.cells) || {}
	for (const id in geo) {
		const n = geo[id].nation
		if (!n)
			continue
		if (!m.has(n))
			m.set(n, new Set())
		m.get(n).add(id)
	}
	return m
})()

const CELL_BY_RC = (() => {
	const m = new Map()
	for (const id in data.cells) {
		const c = data.cells[id]
		m.set(c.row + ":" + c.col, id)
	}
	return m
})()

function hex_neighbors(id) {
	const c = data.cells[id]
	if (!c)
		return []
	const odd = (c.row % 2) === 1

	const dirs = odd
		? [ [ -1, 1 ], [ -1, 0 ], [ 0, 1 ], [ 0, -1 ], [ 1, 1 ], [ 1, 0 ] ]
		: [ [ -1, 0 ], [ -1, -1 ], [ 0, 1 ], [ 0, -1 ], [ 1, 0 ], [ 1, -1 ] ]
	const out = []
	for (const [ dr, dc ] of dirs) {
		const nid = CELL_BY_RC.get((c.row + dr) + ":" + (c.col + dc))
		if (nid)
			out.push(nid)
	}
	return out
}

const HOMELANDS = {}
const HOME_ADJ = {}
for (const code in HOMELAND_REGIONS) {
	const home = new Set()
	for (const region of HOMELAND_REGIONS[code])
		for (const id of (CELLS_BY_REGION.get(region) || []))
			home.add(id)
	HOMELANDS[code] = home
	const adj = new Set(home)
	for (const id of home)
		for (const nid of hex_neighbors(id))
			adj.add(nid)
	HOME_ADJ[code] = adj
}
const SU_TERRITORY = HOMELANDS.SU

const ODESSA_HEX = "2132"
const SEVASTOPOL_HEX = "2435"

const RELEASE_BY_CITY = {
	"40": ODESSA_HEX,
	"41": SEVASTOPOL_HEX,
	"64": SEVASTOPOL_HEX,
}

function mark_perm_restricted(state, us) {
	if (!RELEASE_BY_CITY[us.id])
		return
	if (!state.perm_restricted)
		state.perm_restricted = {}
	state.perm_restricted[us.id] = true
}

function unit_perm_restricted(state, u) {
	return !!(state.perm_restricted && state.perm_restricted[u.id])
}

/* 17.3：控制敖德萨(2132) 或 塞瓦斯托波尔(2435)（and/or）即满足卫星国解禁的地利；
 * 具体解禁哪些部队由 DE 3R / SR(XR) 的卡面描述决定。两城都失去后重新受限。 */
function satellite_release_held(state) {
	const c = state.control || {}
	return c["2435"] === "AX" || c["2132"] === "AX"
}

function unit_restriction_released(state, u) {
	if (unit_perm_restricted(state, u))
		return false
	/* 20.23：DE XR/IU 解除意大利 Greater Italy 限制 */
	if (u.nation === "IT" && state.flags &&
		(state.flags.italy_xr_released || state.flags.italy_iu_released))
		return true
	/* 17.3 / DE 3R：罗马尼亚第3集团军解禁（须仍控制塞瓦斯托波尔+敖德萨） */
	if (u.nation === "RO" && /第3集团军/.test(u.name || "") &&
		state.flags && state.flags.rumanian_3r_released)
		return satellite_release_held(state)
	const city = RELEASE_BY_CITY[u.id]
	if (!city)
		return false
	return (state.control || {})[city] === "AX"
}

/* 21.316 / 21.462：SS、骑兵、攻城炮、要塞单位不能进入 MF/NF。 */
/* 20.132：轴心小国境内最多 4 个外国轴心单位；敌军进入后解除。
 * 意大利本土同样限 4，除非意大利已士气崩溃。 */
const OCCUPATION_MINOR = {
	"罗马尼亚": "罗马尼亚", "匈牙利": "匈牙利", "保加利亚": "保加利亚",
	"芬兰": "芬兰",
	"法国南部": "维希", "科西嘉岛": "维希", "摩洛哥": "维希",
	"阿尔及利亚": "维希", "突尼斯": "维希",
	"意大利": "意大利", "西西里岛": "意大利", "撒丁岛": "意大利",
}

function occupation_blocked(state, u, hex) {
	if (!is_grand(state))
		return false
	if (side_of_unit(u) !== "AX")
		return false
	const cell = (data.geography.cells || {})[hex]
	const mn = cell && OCCUPATION_MINOR[cell.nation]
	if (!mn)
		return false
	if (mn === "意大利" && state.demoralized && state.demoralized["意大利"])
		return false
	const home = CODE_BY_NATION[mn]
	if (home && u.nation === home)
		return false
	const regions = NATION_REGIONS[mn] || [ mn ]
	const inRegion = h => {
		const c = (data.geography.cells || {})[h]
		return !!c && regions.indexOf(c.nation) !== -1
	}
	const enemyIn = state.units.some(us => on_map(us.grid) && inRegion(us.grid) &&
		[ "AP", "SU" ].indexOf(side_of_unit(UNITS_BY_ID[us.id])) !== -1)
	if (enemyIn)
		return false
	const foreign = state.units.filter(us => on_map(us.grid) && inRegion(us.grid) &&
		side_of_unit(UNITS_BY_ID[us.id]) === "AX" &&
		(!home || UNITS_BY_ID[us.id].nation !== home)).length
	const alreadyInside = inRegion(u.grid)
	return foreign >= 4 && !alreadyInside
}

/* 20.132：达到 Occupation Limit 的轴心小国，可作为 Axis DoW 目标。 */
function occupation_minors_at_limit(state) {
	const out = []
	if (!is_grand(state))
		return out
	const seen = new Set()
	for (const cellNation in OCCUPATION_MINOR) {
		const mn = OCCUPATION_MINOR[cellNation]
		if (seen.has(mn))
			continue
		seen.add(mn)
		if (nation_side(state, mn) !== "AX")
			continue
		if (mn === "意大利" && state.demoralized && state.demoralized["意大利"])
			continue
		const regions = NATION_REGIONS[mn] || [ mn ]
		const home = CODE_BY_NATION[mn]
		const inRegion = h => {
			const c = (data.geography.cells || {})[h]
			return !!c && regions.indexOf(c.nation) !== -1
		}
		const enemyIn = state.units.some(us => on_map(us.grid) && inRegion(us.grid) &&
			[ "AP", "SU" ].indexOf(side_of_unit(UNITS_BY_ID[us.id])) !== -1)
		if (enemyIn)
			continue
		const foreign = state.units.filter(us => on_map(us.grid) && inRegion(us.grid) &&
			side_of_unit(UNITS_BY_ID[us.id]) === "AX" &&
			(!home || UNITS_BY_ID[us.id].nation !== home)).length
		if (foreign >= 4)
			out.push(mn)
	}
	return out
}

function front_prohibited(u, front) {
	if (front !== "MF" && front !== "NF")
		return false
	if (u.type === "骑兵" || u.type === "要塞")
		return true
	if (is_ss_unit(u))
		return true
	if ((u.name || "").includes("第54步兵军"))
		return true
	return false
}

/* 21.311：MF Residents——永久限制在地中海战线。
 * 仅列入能确定的算子；Veteran/Expedition 仍按普通单位处理。 */
const MF_RESIDENT_IDS = new Set([
	"49", "51", "52", "53", "54", "55",       // 意大利 10A/Lib/1eA/20 Corps
	"253", "254", "255", "256", "261",        // 英国 WDF/HabF/PalF/Ind/ANZ
	"235", "236", "237", "238", "239",        // 法国 N Af / static
	"95", "96", "97", "98", "99", "100", "101", "102", "103", "104", "105",
	"106", "107", "108", "109", "110",        // 土耳其/伊拉克/波斯/叙利亚
])
/* 1939 初设特例（用户 2026-11-08 指定）：
 *  - 英国中东单位 18/253 只能在埃及的 3 个港口格（亚历山大/塞得港/苏伊士）；
 *  - 法国北非单位 235–239 只能在法属北非港口或其相邻格，且三类殖民地
 *    （摩洛哥/阿尔及利亚/突尼斯）各至少 1 个单位。 */
const BR_EGYPT_SETUP_IDS = new Set([ "18", "253" ])
const BR_EGYPT_SETUP_PORTS = [ "3532", "3534", "3635" ]
const FR_NA_COLONIES = [ "摩洛哥", "阿尔及利亚", "突尼斯" ]
const FR_NA_SETUP_IDS = new Set([ "235", "236", "237", "238", "239" ])
const BR_EGYPT_INIT = { "18": "3532", "253": "3534" }
/* 1939 波兰 Forward Defense 初始布置：覆盖所有非东普鲁士方向的前线格，
 * 两个 4cv 集团军分别放在但泽西南与克拉科夫。 */
const PO_SETUP_INIT = {
	"7": "1325",
	"140": "1323", "141": "1625", "142": "1324", "143": "1424",
	"144": "1326", "145": "1626", "146": "1325", "147": "1327",
	"148": "1326", "149": "1524", "150": "1726", "151": "1325",
}
/* 1939 波兰 Forward Defense：
 *  - 与轴心相邻的波兰前线格（东普鲁士相邻格除外）必须占用；
 *  - 4cv 波兰集团军必须位于西部边境（波美拉尼亚/西里西亚/捷克斯洛伐克相邻）。
 * 东普鲁士按德国北部格（row<=12, col>=26）识别，避免把但泽/波兰格误算。 */
const POLISH_EAST_PRUSSIA_CELLS = new Set()
for (const h in data.geography.cells) {
	const c = data.geography.cells[h]
	if (c.nation === "德国" && c.row <= 12 && c.col >= 26)
		POLISH_EAST_PRUSSIA_CELLS.add(h)
}
/* 1225（但泽东南）是连接东普鲁士的德国格；与它相邻的 1224/1324
 * 按用户口径视为“邻东普鲁士”，不列入必占前线。 */
POLISH_EAST_PRUSSIA_CELLS.add("1225")
/* 4cv 集团军的西部边境四格（波美拉尼亚/西里西亚/捷克斯洛伐克方向）。 */
const POLISH_WEST_FRONTIER = new Set([ "1323", "1424", "1524", "1625" ])

function polish_frontline_hexes(state) {
	const out = new Set()
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (!c.nation || !/波兰/.test(c.nation) ||
			(state.control || {})[h] !== "AP" || h === "1124")
			continue
		let hasAxis = false
		let hasEP = false
		for (const n of hex_neighbors(h)) {
			const nc = data.geography.cells[n]
			if (!nc || (nc.nation !== "德国" && nc.nation !== "捷克斯洛伐克"))
				continue
			if (POLISH_EAST_PRUSSIA_CELLS.has(n)) {
				/* 只要相邻东普鲁士，该前线格就不在必占范围。 */
				hasEP = true
				break
			}
			hasAxis = true
		}
		if (hasAxis && !hasEP)
			out.add(h)
	}
	return out
}

function polish_setup_targets(state, u) {
	if (u.level === 4)
		return [ ...POLISH_WEST_FRONTIER ]
	return nation_hexes("波兰").filter(h =>
		(state.control || {})[h] === "AP" && h !== "1124")
}

/* 21.312：MF Veterans——不受 Desert Maintenance，但不限制在 MF。 */
const MF_VETERAN_IDS = new Set([
	"20", "242", "245", "249",             // 英国 21 AG / 30 / 13 / 10 Corps
	"32", "342", "356",                    // 德国 Afr HQ / DAK / LtAfr
	"233",                                 // 法国第2山地军（FF 2 Mtn）
	"6", "95", "96", "97", "98", "99", "100", "101", "102", "103", "104", "105",
])

/* 21.313：MF Expeditions——不限制在 MF；有 Morocco / Tunis-Istanbul Basing 时免维护。 */
const MF_EXPEDITION_IDS = new Set([
	"17", "19", "248", "262",          // 英国 AF SHQ / 15 AG / 5 Corps / 2 Para
	"21", "270", "271",                // 美国 SHAEF / 两栖军
	"37", "377", "351",                // 德国 G HQ / Sth Armor / 90 Inf
	"48",                              // 意大利第8集团军
])

/* 1939 初设固定格（21.315 / 用户指定）：初设不可调整；其中马耳他/直布罗陀
 * 守军在游戏中也不可移动。 */
const SETUP_FIXED_HEX = {
	"251": "2804", // 直布罗陀卫戍
	"252": "3119", // 马耳他卫戍
	"254": "3441", // 哈巴尼亚守军
	"255": "3436", // 巴勒斯坦守军
	"256": "AREA:卡拉奇", // 印度守军（卡拉奇区域格）
}
const GAME_IMMOBILE_IDS = new Set([ "251", "252" ])

/* 1939 初设规则（用户指定） */
const FRENCH_FORT_IDS = [ "224", "226", "229" ]
const FRENCH_FORT_HEXES = [ "1516", "1617", "1716" ]
const GERMAN_WEST_IDS = new Set([
	"25", "307", "308", "309", "310", "311", "312", "313", "314", "315", "316",
])
/* 德国西线：对法/比/荷边境，或德国西线港口。 */
const GERMAN_WEST_HEXES = [
	"1018", "1118", "1218", "1317", "1418", "1517", "1618", "1717",
	"1019", "1020", "1121",
]
const GERMAN_SETUP_GROUPS = {
	"288": [ "1225", "1226", "1227", "1125", "1126", "1127", "1026", "1027" ],
	"289": [ "1225", "1226", "1227", "1125", "1126", "1127", "1026", "1027" ],
	"290": [ "1225", "1226", "1227", "1125", "1126", "1127", "1026", "1027" ],
	"28": [ "1123", "1223", "1322" ],
	"291": [ "1123", "1223", "1322" ],
	"292": [ "1123", "1223", "1322" ],
	"293": [ "1123", "1223", "1322" ],
	"294": [ "1123", "1223", "1322" ],
	"26": [ "1423", "1523" ],
	"295": [ "1423", "1523" ],
	"296": [ "1423", "1523" ],
	"297": [ "1423", "1523" ],
	"30": [ "1521", "1522", "1621", "1622", "1623", "1624", "1721", "1722", "1723" ],
	"298": [ "1521", "1522", "1621", "1622", "1623", "1624", "1721", "1722", "1723" ],
	"299": [ "1521", "1522", "1621", "1622", "1623", "1624", "1721", "1722", "1723" ],
	"300": [ "1521", "1522", "1621", "1622", "1623", "1624", "1721", "1722", "1723" ],
	"301": [ "1521", "1522", "1621", "1622", "1623", "1624", "1721", "1722", "1723" ],
	"302": [ "1724", "1725", "1824", "1825", "1826" ],
	"303": [ "1724", "1725", "1824", "1825", "1826" ],
	"304": [ "1724", "1725", "1824", "1825", "1826" ],
	"305": [ "1724", "1725", "1824", "1825", "1826" ],
	"306": [ "1724", "1725", "1824", "1825", "1826" ],
}

const GERMAN_SETUP_INIT = {
	"288": "1225", "289": "1226", "290": "1227",
	"28": "1123", "291": "1223", "292": "1322", "293": "1123", "294": "1322",
	"26": "1423", "295": "1523", "296": "1423", "297": "1523",
	"30": "1521", "298": "1522", "299": "1621", "300": "1622", "301": "1623",
	"302": "1724", "303": "1725", "304": "1824", "305": "1825", "306": "1826",
	"25": "1218", "307": "1118", "308": "1218", "309": "1517",
	"310": "1317", "311": "1019", "312": "1018", "313": "1121",
	"314": "1618", "315": "1717", "316": "1418",
}
/* 1939 苏联各军区初设：按用户 2026-10-26 指示。
 * Northern MD 按 OB 卡布置在北极区地图外 Area：芬兰边境与北极本土。
 * 大天使不与芬兰接壤，不作为北方 MD 合法初设格。 */
const SU_NORTHERN_AREAS = [ "索罗卡", "彼得罗扎沃茨克", "摩尔曼斯克" ]
const SU_SETUP_INIT = {
	"13": "AREA:索罗卡", "171": "AREA:彼得罗扎沃茨克",
	"172": "AREA:摩尔曼斯克", "173": "AREA:索罗卡",
	"407": "0532", "152": "0432", "153": "0533", "154": "0531",
	"9": "1231", "155": "1131", "156": "1031", "157": "1330", "158": "1431", "159": "1531",
	"10": "1631", "160": "1730", "161": "1830", "162": "1631", "163": "1730", "164": "1830",
	"11": "2132", "165": "2032", "166": "1931", "167": "1831",
	"8": "1037", "12": "0937", "168": "0936", "169": "1038", "170": "1036",
	"174": "2641", "175": "2642", "176": "2742", "177": "2843",
}
const SU_SETUP_GROUPS = {
	"Northern": [ "13", "171", "172", "173" ],
	"Leningrad": [ "407", "152", "153", "154" ],
	"Western": [ "9", "155", "156", "157", "158", "159" ],
	"Ukrainian": [ "10", "160", "161", "162", "163", "164" ],
	"Southern": [ "11", "165", "166", "167" ],
	"Moscow": [ "8", "12", "168", "169", "170" ],
	"Caucasus": [ "174", "175", "176", "177" ],
}
const SU_POLISH_BORDER_NORTH = [ "1031", "1131", "1231", "1330", "1431", "1531" ]
const SU_POLISH_BORDER_SOUTH = [ "1631", "1730", "1830" ]
const SU_ROMANIAN_BORDER = [ "1831", "1931", "2032", "2132" ]
const SU_TURKISH_BORDER = [ "2641", "2642", "2742", "2843", "2943" ]

const FRENCH_FORT_INIT = { "224": "1516", "226": "1617", "229": "1716" }
const FRENCH_SETUP_INIT = {
	"225": "1616", // 南希（大城市）
	"231": "1914", // 里昂（大城市）
	"232": "2016", // 与意大利相邻
	"233": "2115", // 与意大利相邻
	"234": "2214", // 马赛（大城市）
}

function french_na_setup_targets(state) {
	const out = new Set()
	const ports = []
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (FR_NA_COLONIES.includes(c.nation) && is_port_hex(h) &&
			(state.control || {})[h] === "AP")
			ports.push(h)
	}
	for (const p of ports) {
		out.add(p)
		for (const n of hex_neighbors(p)) {
			const c = data.geography.cells[n]
			if (!c || (state.control || {})[n] !== "AP")
				continue
			if ((c.terrain || []).includes("纯海洋格") || !playable_has(state, n))
				continue
			out.add(n)
		}
	}
	return [ ...out ]
}

function polish_setup_issues(state) {
	const issues = []
	const front = polish_frontline_hexes(state)
	for (const h of front) {
		const held = state.units.some(us => {
			const u = UNITS_BY_ID[us.id]
			return u && u.nation === "PO" && us.grid === h
		})
		if (!held) {
			const c = data.geography.cells[h]
			issues.push("波兰前线格 " + ((c && c.name) || h) +
				"（" + h + "）没有波兰单位")
		}
	}
	for (const us of state.units) {
		const u = UNITS_BY_ID[us.id]
		if (!u || u.nation !== "PO" || (us.level || 0) < 4)
			continue
		if (!POLISH_WEST_FRONTIER.has(us.grid))
			issues.push("波兰 4cv 集团军 " + u.name + " 必须布置在西部边境")
	}
	return issues
}

function france_setup_issues(state) {
	const issues = []
	const fr = state.units.filter(us => {
		const u = UNITS_BY_ID[us.id]
		return u && u.nation === "FR" && on_map(us.grid)
	})
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (!c.nation || !/^法国/.test(c.nation) || !c.city)
			continue
		const big = c.city.find(x => x.size === "大城市")
		if (big && !fr.some(us => us.grid === h))
			issues.push("法国大城市 " + big.name + "（" + h + "）没有单位")
	}
	const border = new Set()
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (!c.nation || !/^法国/.test(c.nation))
			continue
		for (const n of hex_neighbors(h)) {
			const nc = data.geography.cells[n]
			if (nc && (nc.nation === "德国" || nc.nation === "意大利")) {
				border.add(h)
				break
			}
		}
	}
	for (const h of border) {
		if (!fr.some(us => us.grid === h)) {
			const c = data.geography.cells[h]
			issues.push("与德国/意大利相邻的 " + (c && c.name || h) + "（" + h + "）没有单位")
		}
	}
	const fortAt = []
	for (const id of FRENCH_FORT_IDS) {
		const us = state.units.find(x => x.id === id)
		if (!us)
			continue
		fortAt.push(us.grid)
		if (!FRENCH_FORT_HEXES.includes(us.grid))
			issues.push("法国要塞 " + UNITS_BY_ID[id].name + " 必须在 1516/1617/1716")
	}
	if (new Set(fortAt).size !== fortAt.length)
		issues.push("法国三个要塞必须各占一格")
	const belg = fr.filter(us => us.grid === "1416").length
	if (belg > 1)
		issues.push("1416 格至多一个法国单位")
	/* 法属北非：每个殖民地至少 1 个单位。 */
	for (const colony of FR_NA_COLONIES) {
		const has = fr.some(us => {
			const c = data.geography.cells[us.grid]
			return c && c.nation === colony
		})
		if (!has)
			issues.push("法属北非 " + colony + " 至少需要 1 个法国单位")
	}
	/* 英国中东 18/253：只能初设在埃及 3 个港口格。 */
	for (const id of BR_EGYPT_SETUP_IDS) {
		const us = state.units.find(x => x.id === id)
		if (us && !BR_EGYPT_SETUP_PORTS.includes(us.grid))
			issues.push("英国中东单位 " + UNITS_BY_ID[id].name +
				" 必须初设在埃及港口（亚历山大/塞得港/苏伊士）")
	}
	return issues
}

function german_setup_issues(state) {
	const issues = []
	for (const id in GERMAN_SETUP_GROUPS) {
		const us = state.units.find(x => x.id === id)
		if (!us || !on_map(us.grid))
			continue
		if (!GERMAN_SETUP_GROUPS[id].includes(us.grid))
			issues.push(UNITS_BY_ID[id].name + " 必须在初设指定格（" +
				GERMAN_SETUP_GROUPS[id].join("/") + "）")
	}
	for (const id of GERMAN_WEST_IDS) {
		const us = state.units.find(x => x.id === id)
		if (!us || !on_map(us.grid))
			continue
		if (!GERMAN_WEST_HEXES.includes(us.grid))
			issues.push(UNITS_BY_ID[id].name + " 必须在法国/比利时/荷兰边境或德国西线港口")
	}
	/* 所有德军都必须落在其 setup_grids_for 目标内 */
	for (const us of state.units) {
		const u = UNITS_BY_ID[us.id]
		if (!u || u.nation !== "GE" || !on_map(us.grid))
			continue
		const targets = setup_grids_for(state, u)
		if (targets.length && !targets.includes(us.grid))
			issues.push(u.name + " 不在合法初设格（" + us.grid + "）")
	}
	return issues
}

/* 初设自检：把不合法/不在目标格的德军移回其固定初设格。
 * 只在新开局或进入 AX 初设时执行一次，避免覆盖玩家合法调整。 */
function normalize_german_setup(state) {
	if (!is_grand(state) || !is_grand_scenario(state.scenario))
		return []
	const changed = []
	const count = {}
	for (const us of state.units) {
		const u = UNITS_BY_ID[us.id]
		if (u && u.nation === "GE")
			count[us.grid] = (count[us.grid] || 0) + 1
	}
	for (const us of state.units) {
		const u = UNITS_BY_ID[us.id]
		if (!u || u.nation !== "GE" || !on_map(us.grid))
			continue
		const targets = setup_grids_for(state, u)
		if (!targets.length || targets.includes(us.grid))
			continue
		let to = GERMAN_SETUP_INIT[us.id]
		if (!to || !targets.includes(to)) {
			to = targets
				.filter(h => (count[h] || 0) < stack_limit_for(h, "AX", state))
				.sort((a, b) => (count[a] || 0) - (count[b] || 0))[0]
		}
		if (!to)
			continue
		count[us.grid] = Math.max(0, (count[us.grid] || 1) - 1)
		us.grid = to
		count[to] = (count[to] || 0) + 1
		changed.push(u.name + "→" + to)
	}
	if (changed.length)
		state.log.push(">德军初设纠正：" + changed.join("、"))
	return changed
}

function su_within(h, center, n) {
	if (h === center)
		return true
	let frontier = [ center ], seen = new Set([ center ])
	for (let d = 0; d < n; d++) {
		const next = []
		for (const x of frontier)
			for (const y of hex_neighbors(x)) {
				if (seen.has(y))
					continue
				seen.add(y)
				next.push(y)
			}
		frontier = next
	}
	return seen.has(h)
}

function su_leninrad_ok(h) {
	if (su_within(h, "0532", 1))
		return true
	return (hex_neighbors(h) || []).some(n => {
		const nat = (data.geography.cells[n] || {}).nation
		return nat === "卡累利阿" || nat === "波罗的海国家"
	})
}

function su_allowed_for(id, h) {
	if (SU_SETUP_GROUPS.Northern.includes(id)) {
		/* 北方 MD：北极区、芬兰边境——初设可在地图外北极 Area 内调整。 */
		const areaName = area_of_grid(h)
		return !!areaName && SU_NORTHERN_AREAS.includes(areaName)
	}
	if (SU_SETUP_GROUPS.Leningrad.includes(id))
		return su_leninrad_ok(h)
	if (SU_SETUP_GROUPS.Western.includes(id))
		return SU_POLISH_BORDER_NORTH.includes(h)
	if (SU_SETUP_GROUPS.Ukrainian.includes(id))
		return SU_POLISH_BORDER_SOUTH.includes(h)
	if (SU_SETUP_GROUPS.Southern.includes(id))
		return SU_ROMANIAN_BORDER.includes(h)
	if (SU_SETUP_GROUPS.Moscow.includes(id))
		return su_within(h, "1037", 2)
	if (SU_SETUP_GROUPS.Caucasus.includes(id))
		return SU_TURKISH_BORDER.includes(h)
	return false
}

function soviet_setup_issues(state) {
	const issues = []
	/* 1939 苏联：所有与波兰、罗马尼亚相邻的苏联边境格必须有单位。 */
	const mustHold = new Set([ ...SU_POLISH_BORDER_NORTH,
		...SU_POLISH_BORDER_SOUTH, ...SU_ROMANIAN_BORDER ])
	for (const h of mustHold) {
		const held = state.units.some(us => us.grid === h &&
			(UNITS_BY_ID[us.id] || {}).nation === "SU")
		if (!held) {
			const c = (data.geography.cells || {})[h]
			issues.push("与波兰/罗马尼亚相邻的 " + ((c && c.name) || h) + "（" + h + "）没有单位")
		}
	}
	const all = new Set()
	for (const key in SU_SETUP_GROUPS)
		for (const id of SU_SETUP_GROUPS[key])
			all.add(id)
	for (const us of state.units) {
		const u = UNITS_BY_ID[us.id]
		if (!u || u.nation !== "SU" || (!on_map(us.grid) && !area_of_grid(us.grid)))
			continue
		if (!all.has(String(us.id))) {
			issues.push(u.name + " 不是 1939 苏联初设编制内单位")
			continue
		}
		if (!su_allowed_for(String(us.id), us.grid))
			issues.push(u.name + " 不在其军区合法初设格（" + us.grid + "）")
	}
	for (const id of all) {
		const us = state.units.find(x => x.id === id)
		if (!us)
			issues.push("缺少 1939 苏联初设单位 " + id)
	}
	return issues
}

/* 旧存档迁移：把 1939 苏联旧编制替换为新编制（不增减单位数）。 */
const SU_OB_SWAP = { "207": "159", "188": "166", "181": "167", "203": "169" }
function migrate_soviet_ob(state) {
	if (!is_grand(state) || !is_grand_scenario(state.scenario))
		return []
	const changed = []
	for (const oldId in SU_OB_SWAP) {
		const newId = SU_OB_SWAP[oldId]
		const oldUs = state.units.find(x => x.id === oldId)
		const newUs = state.units.find(x => x.id === newId)
		if (oldUs && newUs) {
			state.units = state.units.filter(x => x !== oldUs)
			changed.push(oldId + "→" + newId + "（去重）")
			continue
		}
		if (oldUs) {
			const u = UNITS_BY_ID[newId]
			oldUs.id = newId
			oldUs.grid = SU_SETUP_INIT[newId] || oldUs.grid
			oldUs.level = u ? +u.level : oldUs.level
			changed.push(oldId + "→" + newId)
		}
	}
	if (changed.length)
		state.log.push(">苏联旧编制迁移：" + changed.join("、"))
	return changed
}

/* 把苏联不合法初设移回固定格。 */
/* 1939 AW 初设自检：法国单位优先满足
 *  - 每个法国大城市至少 1 个单位；
 *  - 每个与德国/意大利相邻的法国边境格至少 1 个单位。
 * 只移动非要塞、非北非法属单位；优先移动非 HQ 单位。 */
function normalize_french_setup(state) {
	if (!is_grand(state) || !is_grand_scenario(state.scenario))
		return []
	const required = new Set()
	for (const h in data.geography.cells) {
		const c = data.geography.cells[h]
		if (!c.nation || !/^法国/.test(c.nation))
			continue
		if (c.city && c.city.some(x => x.size === "大城市"))
			required.add(h)
		for (const n of hex_neighbors(h)) {
			const nc = data.geography.cells[n]
			if (nc && (nc.nation === "德国" || nc.nation === "意大利")) {
				required.add(h)
				break
			}
		}
	}
	const changed = []
	const fr = () => state.units.filter(us => {
		const u = UNITS_BY_ID[us.id]
		return u && u.nation === "FR" && on_map(us.grid)
	})
	for (const target of required) {
		if ((state.control || {})[target] !== "AP")
			continue
		if (fr().some(us => us.grid === target))
			continue
		const candidates = fr().filter(us => {
			if (FRENCH_FORT_IDS.includes(String(us.id)))
				return false
			if (required.has(us.grid))
				return false
			const c = data.geography.cells[us.grid]
			return c && (/^法国/.test(c.nation || "") || c.nation === "科西嘉岛")
		}).sort((a, b) => {
			const ua = UNITS_BY_ID[a.id], ub = UNITS_BY_ID[b.id]
			const ha = (ua.type === "HQ" || ua.type === "SHQ") ? 1 : 0
			const hb = (ub.type === "HQ" || ub.type === "SHQ") ? 1 : 0
			return ha - hb || (a.level || 0) - (b.level || 0)
		})
		const pick = candidates[0]
		if (!pick)
			continue
		const from = pick.grid
		pick.grid = target
		changed.push((UNITS_BY_ID[pick.id].name || pick.id) + "：" + from + "→" + target)
	}
	if (changed.length)
		state.log.push(">AW 初设优先补位：" + changed.join("、"))
	return changed
}

function normalize_soviet_setup(state) {
	migrate_soviet_ob(state)
	const changed = []
	for (const id in SU_SETUP_INIT) {
		const us = state.units.find(x => x.id === id)
		if (!us)
			continue
		if (su_allowed_for(id, us.grid))
			continue
		us.grid = SU_SETUP_INIT[id]
		changed.push((UNITS_BY_ID[id] || {}).name + "→" + us.grid)
	}
	if (changed.length)
		state.log.push(">苏军初设纠正：" + changed.join("、"))
	return changed
}

function danzig_setup_issues(state) {
	const at = state.units.filter(us => us.grid === DANZIG_HEX)
	if (!at.length)
		return []
	return [ "但泽（1124）为非军事化自由市，初设不能放置任何单位" ]
}

function setup_rule_issues(state, side) {
	if (!is_grand(state) || !is_grand_scenario(state.scenario))
		return []
	const common = danzig_setup_issues(state)
	if (side === "AP")
		return common.concat(france_setup_issues(state),
			polish_setup_issues(state))
	if (side === "AX")
		return common.concat(german_setup_issues(state))
	if (side === "SU")
		return common.concat(soviet_setup_issues(state))
	return common
}

function mf_basing_exempt(state, u) {
	if (side_of_unit(u) === "AP")
		return (state.control || {})["3001"] === "AP" ||
			(state.control || {})["2803"] === "AP"
	if (side_of_unit(u) === "AX")
		return (state.control || {})["2916"] === "AX" ||
			(state.control || {})["2730"] === "AX"
	return false
}

function mf_maintenance_exempt(state, u) {
	if (MF_RESIDENT_IDS.has(String(u.id)) || MF_VETERAN_IDS.has(String(u.id)))
		return true
	/* 20.493 + 21.313：转化的自由法国单位按 MF Expedition 处理，
	 * 只有在 Morocco / Tunis/Istanbul 基地时才免沙漠维护。 */
	if (is_ffc(state, u) && mf_basing_exempt(state, u))
		return true
	if (MF_EXPEDITION_IDS.has(String(u.id)) && mf_basing_exempt(state, u))
		return true
	return false
}

function mf_region_set(state, u) {
	const out = new Set()
	for (const h of state.playable || []) {
		if (grand_front_of_hex(h) === "MF")
			out.add(h)
		else if (u && (data.geography.cells[h] || {}).nation ===
			(data.nations_by_code[u.nation] || {}).name)
			out.add(h)
	}
	return out
}

const ITALY_HOME_REGIONS = [
	"意大利", "西西里岛", "撒丁岛", "阿尔巴尼亚", "南斯拉夫", "希腊",
]
function italy_restricted_hexes(state) {
	const out = new Set()
	for (const h of state.playable || []) {
		const c = (data.geography.cells || {})[h]
		if (!c)
			continue
		if (ITALY_HOME_REGIONS.indexOf(c.nation) !== -1 ||
			grand_front_of_hex(h) === "MF")
			out.add(h)
	}
	return out
}

/* 20.63/FL：芬兰「有限战争」期间，轴心（非芬兰）单位只能进入
 * 奥卢与佩萨莫两个区域；FX 之后解禁（"Foreign Axis units allowed anywhere"）。 */
function german_finland_restricted_hexes(state) {
	const allowed = new Set()
	for (const a of [ "奥卢", "佩萨莫" ])
		for (const h of area_map_links(a))
			allowed.add(h)
	const out = new Set()
	for (const h of (state.playable || [])) {
		const c = (data.geography.cells || {})[h]
		if (c && c.nation === "芬兰" && !allowed.has(h))
			continue
		out.add(h)
	}
	return out
}

/* 20.7x/SX：西班牙军受限在本土、西属摩洛哥与相邻国家/殖民地 */
const SPAIN_HOME_REGIONS = [ "西班牙", "西属摩洛哥", "葡萄牙", "法国南部", "摩洛哥" ]
function spain_restricted_hexes(state) {
	const out = new Set()
	for (const h of (state.playable || [])) {
		const c = (data.geography.cells || {})[h]
		if (c && SPAIN_HOME_REGIONS.indexOf(c.nation) !== -1)
			out.add(h)
	}
	return out
}

function unit_move_range(state, u, us) {
	if (MF_RESIDENT_IDS.has(String(u.id)))
		return mf_region_set(state, u)
	if (u.nation === "IT" && String(u.id) !== "48" &&
		!unit_restriction_released(state, u))
		return italy_restricted_hexes(state)
	/* FL：芬兰有限战争期间德军仅限奥卢/佩萨莫 */
	if (u.nation === "GE" && state.flags && state.flags.finland_limited_war &&
		!state.flags.finland_axis)
		return german_finland_restricted_hexes(state)
	/* SX/RE：西班牙军受限在本土与相邻国家/殖民地 */
	if (u.nation === "SP" && state.flags &&
		(state.flags.spain_nationalist_axis || state.flags.republican_spain_allied))
		return spain_restricted_hexes(state)
	if (u.nation !== "RO" && u.nation !== "HU" && u.nation !== "BU")
		return null
	const base = HOME_ADJ[u.nation]
	const range = unit_restriction_released(state, u)
		? new Set([ ...base, ...SU_TERRITORY ])
		: base
	return range.has(us.grid) ? range : null
}

function restricted_outside_range(state, u, us) {
	if (MF_RESIDENT_IDS.has(String(u.id))) {
		if (grand_front_of_hex(us.grid) === "MF")
			return false
		const cell = (data.geography.cells || {})[us.grid]
		const home = (data.nations_by_code[u.nation] || {}).name
		return !(cell && cell.nation === home)
	}
	if (u.nation !== "RO" && u.nation !== "HU" && u.nation !== "BU")
		return false
	if (unit_restriction_released(state, u))
		return false
	return !HOME_ADJ[u.nation].has(us.grid)
}

function is_special_ro3(u) {
	return u.nation === "RO" && /第3集团军/.test(u.name)
}

function ax_unit_may_place(u, h) {
	switch (u.nation) {
	case "GE":
		return true
	case "RO":
		return HOME_ADJ.RO.has(h) || (is_special_ro3(u) && SU_TERRITORY.has(h))
	case "HU":
		return HOME_ADJ.HU.has(h)
	case "BU":
		return HOME_ADJ.BU.has(h)
	default:
		return false
	}
}

function is_sea_edge(a, b) {
	const key = a < b ? a + "_" + b : b + "_" + a
	return (data.geography && data.geography.seaEdges || []).includes(key)
}
/* 前线格 = 己方控制区（或可玩分区）边缘、与对方区域相邻且非海岸边的格。
 * 东线剧本沿用传统 AX_RANGE/SU_RANGE 分区；巴巴罗萨剧本按各自初始控制范围
 * 动态计算（两剧本的控制范围不同）。 */
function frontline_hexes(own, theirs) {
	return [ ...own ].filter(h => {
		const tn = hex_neighbors(h).filter(n => theirs.has(n))
		return tn.length && tn.some(n => !is_sea_edge(h, n))
	})
}
const AX_FRONTLINE = new Set(frontline_hexes(AX_RANGE, SU_RANGE))

const SU_FRONTLINE_BASE = new Set(frontline_hexes(SU_RANGE, AX_RANGE))
const SU_FRONTLINE_EXCLUDE = [ "0434", "0534" ]
const SU_FRONTLINE_EXTRA = [ "0533" ]
const SU_FRONTLINE = new Set([ ...SU_FRONTLINE_BASE ]
	.filter(h => !SU_FRONTLINE_EXCLUDE.includes(h))
	.concat(SU_FRONTLINE_EXTRA))

function is_out_of_supply(state, us) {
	return (state.out_of_supply && state.out_of_supply[us.id]) === true
}

function edge_has(a, b, name) {
	const t = (data.geography && data.geography.edgeTerrains) || {}
	const names = t.names || []
	const key = a < b ? a + "_" + b : b + "_" + a
	return ((t.edges || {})[key] || []).some(i => names[i - 1] === name)
}

const OPENING_ENGAGEMENTS = { "0533": { attacker: "SU", defender: "AX" } }

function hex_engagement(state, h) {
	const entries = new Map()
	for (const us of state.units) {
		if (us.grid !== h)
			continue
		const side = side_of_unit(UNITS_BY_ID[us.id])
		if (side !== "AX" && side !== "AP" && side !== "SU")
			continue
		const e = us.entry || 0
		if (!entries.has(side) || e < entries.get(side))
			entries.set(side, e)
	}
	/* 2026-10-21 三席：AX 与 AP、AX 与 SU 为敌对；AP 与 SU 为友军，
	 * 因此只有含 AX 且另有一方的格才是交战格。 */
	const others = [ ...entries.keys() ].filter(s => s !== "AX")
	if (!entries.has("AX") || !others.length)
		return null
	/* 多方同格时取最早进入的非轴心方作为本场对手 */
	others.sort((a, b) => entries.get(a) - entries.get(b))
	const other = others[0]
	const stored = state.battle_defender && state.battle_defender[h]
	if (stored && entries.has(stored) && stored !== "AX")
		return { attacker: "AX", defender: stored }
	const axE = entries.get("AX")
	const oE = entries.get(other)
	if (axE === oE)
		return { attacker: "AX", defender: other }

	const opening = OPENING_ENGAGEMENTS[h]
	if (opening && other === "SU")
		return { attacker: opening.attacker, defender: opening.defender }

	return axE < oE
		? { attacker: other, defender: "AX" }
		: { attacker: "AX", defender: other }
}

function is_engagement_hex(state, h) {
	return !!hex_engagement(state, h)
}

function engagements_at_start(state) {
	return new Set(state.phase_start_engagements || [])
}

function edge_key(a, b) {
	return a < b ? a + "_" + b : b + "_" + a
}

function edge_engage_limit(a, b, state) {
	/* 6.33 / 12.32：Mud 时所有地形 Hexside Limit 为 1 */
	if (state && (hex_weather(state, a) === "泥泞" || hex_weather(state, b) === "泥泞"))
		return 1
	if (edge_has(a, b, "河流") || edge_has(a, b, "海峡") ||
		edge_has(a, b, "复杂地形格边"))
		return 1
	return 2
}

function edge_engage_full(state, a, b) {
	const used = (state.edge_crossings || {})[edge_key(a, b)] || 0
	return used >= edge_engage_limit(a, b, state)
}

function zoc_hexes(state, h) {
	const out = new Set()
	if (is_engagement_hex(state, h))
		return out
	const occupied = new Set(
		state.units.filter(us => on_map(us.grid) && !us.airdrop_unit).map(us => us.grid))
	for (const us of state.units) {
		if (us.grid !== h)
			continue

		/* 空降/登陆散布单位不投射 ZOC */
		if (us.airdrop_unit || us.invasion_unit)
			continue

		if (is_out_of_supply(state, us))
			continue
		for (const n of hex_neighbors(h)) {
			if (occupied.has(n))
				continue
			if (!data.geography.isLand(n))
				continue
			/* 2026-10-21：ZOC 不进入外国中立领土（全战役剧本） */
			if (state.control_default === "中立" && (state.control || {})[n] === "中立")
				continue
			if (edge_has(h, n, "河流") || edge_has(h, n, "海洋/湖泊") ||
				edge_has(h, n, "不可通过格边"))
				continue
			out.add(n)
		}
	}
	return out
}

/* 16.1：中立国不投射 ZOC。1939 全战役中苏联在 EF 激活/冬季战争/动员前
 * 仍属中立，不能把 ZOC 投进已被轴心征服的波兰等外国领土。 */
function side_is_belligerent(state, side) {
	if (!is_grand(state))
		return true
	if (side === "SU")
		return !!(state.front_active && state.front_active.EF) ||
			!!(state.flags && (state.flags.winter_war || state.flags.soviet_mobilized))
	return true
}

function zoc_of(state, side) {
	const out = new Set()
	if (!side_is_belligerent(state, side))
		return out
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		if (side_of_unit(UNITS_BY_ID[us.id]) !== side)
			continue
		for (const n of zoc_hexes(state, us.grid))
			out.add(n)
	}
	return out
}

function update_control(state) {
	const prev_control = state.control || {}
	const prev_record = state.control_prev || {}
	const control = {}
	const control_prev = {}

	const sides_in = new Map()
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		/* 空降单位不参与控制权判定：不占领所在格（该格若另有其他己方
		 * 单位，则控制权由那个单位提供） */
		if (us.airdrop_unit || us.invasion_unit)
			continue
		const s = side_of_unit(UNITS_BY_ID[us.id])
		if (s !== "AX" && s !== "AP" && s !== "SU")
			continue
		if (!sides_in.has(us.grid))
			sides_in.set(us.grid, new Set())
		sides_in.get(us.grid).add(s)
	}
	/* 2026-10-21：全图/三席泛化——ZOC 按实际出现的三个阵营计算；
	 * 东线两席仍只有 AX/SU，结果与旧实现一致。 */
	const zocBySide = new Map()
	for (const s of [ "AX", "AP", "SU" ])
		zocBySide.set(s, zoc_of(state, s))
	const area = (state.playable && state.playable.length) ? state.playable : EAST_UNION
	const control_default = state.control_default || "AX"
	for (const hex of area) {

		if (is_pure_sea_hex(hex))
			continue
		const sides = sides_in.get(hex)
		if (sides && sides.size) {
			if (sides.size === 1) {
				control[hex] = [ ...sides ][0]
			} else {
				const eng = hex_engagement(state, hex)
				control[hex] = eng ? eng.defender : "争议"
			}
			continue
		}
		const zocSides = [ "AX", "AP", "SU" ].filter(s => zocBySide.get(s).has(hex))
		if (zocSides.length === 1) {
			control[hex] = zocSides[0]
			continue
		}
		if (zocSides.length > 1) {

			const cur = prev_control[hex]
			if (cur && cur !== "争议")
				control_prev[hex] = cur
			else if (cur === "争议" && prev_record[hex] !== undefined)
				control_prev[hex] = prev_record[hex]
			control[hex] = "争议"
			continue
		}

		const cur = prev_control[hex]
		if (cur === "争议")
			control[hex] = prev_record[hex] || control_default
		else if (cur && cur !== "争议")
			control[hex] = cur
		else
			control[hex] = control_default
	}
	/* 20.921：盟军单位停在伊拉克/波斯（含基地）**不改变委任地控制权**，
	 * 只要该委任地尚未入轴（DE ME / 被轴心占领后除外）。
	 * 2026-11-15：三个基地格（哈巴尼亚/巴士拉/阿巴丹）视为英国控制，不参与归中立。 */
	for (const h in control) {
		if (control[h] !== "AP")
			continue
		if (ME_BASE_HEXES.indexOf(h) !== -1)
			continue
		const c = (data.geography.cells || {})[h]
		if (!c || MANDATE_TRANSIT_REGIONS.indexOf(c.nation) === -1)
			continue
		const mandate = c.nation === "伊拉克" ? "伊拉克" : "波斯"
		const joinedAxis = mandate_me_done(state, mandate) ||
			nation_side(state, mandate) === "AX"
		if (!joinedAxis)
			control[h] = "中立"
	}
	/* 旧存档迁移（2026-11-12）：叙利亚开局为中立委任地。若某格仍记 AP
	 * 但既没有 AP 单位驻守、也未入轴，则改回中立（修复改版前创建的存档）。 */
	for (const h of nation_hexes("叙利亚")) {
		if (control[h] !== "AP")
			continue
		const hasAp = state.units.some(us => us.grid === h &&
			side_of_unit(UNITS_BY_ID[us.id]) === "AP")
		if (hasAp)
			continue
		if (mandate_me_done(state, "叙利亚") || nation_side(state, "叙利亚") === "AX")
			continue
		control[h] = "中立"
	}

	/* 2026-11-15：不在可玩区内的格保留原控制权——巴巴罗萨等旧剧本的可玩区
	 * 只覆盖东线，德国本土（柏林/汉堡等）不在 area 内，重算时不能被删掉，
	 * 否则德国增援会没有合法入场格。 */
	for (const h in prev_control) {
		if (control[h] === undefined)
			control[h] = prev_control[h]
	}

	state.control = control
	state.control_prev = control_prev

	refresh_pp(state)

	if (!state.it8_activated && control[SEVASTOPOL_HEX] === "AX") {
		state.it8_activated = true
		const it8 = state.units.find(x => x.id === IT8_ID)
		if (it8 && !on_map(it8.grid)) {
			/* 2026-10-10 用户定义：IT第8集团军随塞瓦斯托波尔
			 * 陷落转为增援时，生成到 AX 待部署增援格（玩家从该格部署）。 */
			it8.grid = DEPLOY_HEXES.AX
			state.log.push(">塞瓦斯托波尔被轴心国占领，IT第8集团军移至待部署增援格")
		}
	}
	return control
}

function extend_range_hexes(state, from, radius, side) {
	const control = state.control || {}
	/* AP 与 SU 共享对轴心的作战空间，彼此可通行；AX 只认己方。 */
	const friendly = side === "AX" ? [ "AX" ] : [ "AP", "SU" ]
	const hostile = enemies_of(side)
	const range = new Set(from)
	if (radius <= 0)
		return range
	let frontier = new Set(from)
	for (let lv = 0; lv < radius; lv++) {
		if (!frontier.size)
			break
		const next = new Set()
		for (const h of frontier) {
			for (const n of hex_neighbors(h)) {
				if (range.has(n))
					continue
				if (!danzig_corridor(h, n, state) &&
					(edge_has(h, n, "海洋/湖泊") || edge_has(h, n, "不可通过格边")))
					continue
				const st = control[n]
				/* 21.315：但泽为自由市，1939 开局不阻断轴心/盟军的指挥范围，
				 * 否则 AGN 无法通过但泽指挥东普鲁士部队。 */
				const danzigPass = st === "中立" && n === DANZIG_HEX &&
					(side === "AX" || side === "AP")
				/* 20.921：盟军对伊拉克/波斯的通行权同样适用于指挥范围与补给线 */
				const _mc = (data.geography.cells || {})[n]
				const mandatePass = st === "中立" && side === "AP" && _mc &&
					MANDATE_TRANSIT_REGIONS.indexOf(_mc.nation) !== -1
				if (friendly.indexOf(st) !== -1 || st === "争议" || danzigPass ||
					mandatePass) {
					range.add(n)
					next.add(n)
				} else if (hostile.indexOf(st) !== -1) {
					range.add(n)
				}

			}
		}
		frontier = next
	}
	return range
}

function command_range_hexes(state, hq_hex, radius, side) {
	return [ ...extend_range_hexes(state, [ hq_hex ], radius,
		side || action_side(state)) ]
}

/* 15.511 / 15.52：沿海格 = 有海域列表的格（海格与沿海陆格都算）。
 * 全陆地格没有 seas，不能作为海路追踪的节点。 */
function is_coastal_hex(h) {
	const c = (data.geography.cells || {})[h]
	return !!(c && c.seas && c.seas.length)
}

function is_sea_hex(h) {
	const t = ((data.geography.cells || {})[h] || {}).terrain || []
	return t.includes("纯海洋格")
}

/* 21.471：凡「进/出 NF」的海上登陆与登陆突击，必须自 WF/EF 港口出发、只能登陆
 * NF 港口；NF 港口之间禁止。返回错误文案，合法时返回 null。
 * 21.472（NF 空降需与同格登陆组合）依赖 21.392 组合突击，本轮暂缓，仍整体禁止。 */
function nf_invasion_error(state, from, to) {
	if (!is_grand(state))
		return null
	const of = grand_front_of_hex(from)
	const tf = grand_front_of_hex(to)
	if (of !== "NF" && tf !== "NF")
		return null
	if (tf !== "NF")
		return "21.471：自 NF 出航的登陆只能登陆 NF 港口"
	if (of !== "WF" && of !== "EF")
		return of === "NF" ? "21.471：NF 港口之间不允许登陆" : "21.471：进出 NF 的登陆必须自 WF/EF 港口出发"
	return null
}

/* 15.52：可登陆海岸 = 沿海、非山地/沼泽/浅滩；MF/NF 只能登陆港口格。 */
function is_invadable_hex(h) {
	const c = (data.geography.cells || {})[h]
	if (!c)
		return false
	const t = c.terrain || []
	if (t.includes("纯海洋格") || !(c.seas && c.seas.length))
		return false
	if ([ "山地", "沼泽", "浅滩" ].some(x => t.includes(x)))
		return false
	const f = grand_front_of_hex(h)
	if ((f === "MF" || f === "NF") && !is_port_hex(h))
		return false
	return true
}

/* 15.511：敌控海峡（按格对判定）。 */
function strait_enemy_controlled(state, s, side) {
	const enemies = enemies_of(side)
	return (s.hexes || []).some(h => enemies.indexOf((state.control || {})[h]) !== -1)
}

function hex_seas(h) {
	const c = (data.geography.cells || {})[h]
	return (c && c.seas) || []
}

function shared_seas(a, b) {
	const sb = hex_seas(b)
	return hex_seas(a).filter(s => sb.includes(s))
}

/* 15.511 换乘：在多海区格 h 上从 fromSea 转到 toSea 是否允许。
 * 用户 2026-11-02 补充：部分多海区格两侧并不连通（NO_TRANSFER_HEXES）；
 * 汉堡 1019 的北海与另两个海区不能互转；换乘格本身是海峡格时，
 * 敌控海峡不能绕行。 */
function transfer_allowed(state, h, fromSea, toSea, side) {
	if (fromSea === toSea)
		return true
	if (NO_TRANSFER_HEXES.has(h))
		return false
	if (h === "1019" && (fromSea === "北海" || toSea === "北海"))
		return false
	const st = STRAIT_BY_PAIR.get(fromSea + "|" + toSea)
	if (st && (st.hexes || []).includes(h) && strait_enemy_controlled(state, st, side))
		return false
	return true
}

/* 15.511：
 * - 只允许「共享同一海区」的相邻格步进（沿海↔沿海、海↔沿海、海↔海）；
 * - 多海区沿海格可作换乘点（进出可走不同海区），但受 NO_TRANSFER_HEXES /
 *   汉堡特例 / 海峡封锁约束；
 * - 全陆地格（无 seas）不能进入，因此陆↔陆一律禁止；指定的全陆格边另禁；
 * - 敌控海峡的格对不能通过。 */
function invasion_trace_step(state, a, b, side) {
	if (!shared_seas(a, b).length)
		return false
	if (ALL_LAND_EDGES.has(a + "|" + b))
		return false
	if (edge_has(a, b, "不可通过格边"))
		return false
	const st = STRAIT_BY_HEXPAIR.get(a + "|" + b)
	if (st && strait_enemy_controlled(state, st, side))
		return false
	return true
}

/* 15.511：Invasion HQ 的战斗支援范围——只经海/沿海格延伸，Naval Supremacy 时加倍。
 * BFS 以 (格, 进入海区) 为状态，换乘时按 transfer_allowed 判定。 */
function invasion_support_hexes(state, us, lv) {
	const out = new Set()
	const side = side_of_unit(UNITS_BY_ID[us.id])
	let radius = lv || 0
	if (radius <= 0 || !is_coastal_hex(us.grid))
		return out
	if (naval_supremacy(state) === side)
		radius *= 2
	out.add(us.grid)
	const seen = new Set([ us.grid + "|" ])
	let frontier = [ { hex: us.grid, via: null } ]
	for (let d = 0; d < radius; d++) {
		const next = []
		for (const st of frontier) {
			for (const n of hex_neighbors(st.hex)) {
				if (!is_coastal_hex(n))
					continue
				if (!invasion_trace_step(state, st.hex, n, side))
					continue
				for (const s of shared_seas(st.hex, n)) {
					if (st.via && st.via !== s &&
						!transfer_allowed(state, st.hex, st.via, s, side))
						continue
					const key = n + "|" + s
					if (seen.has(key))
						continue
					seen.add(key)
					out.add(n)
					next.push({ hex: n, via: s })
				}
			}
		}
		frontier = next
	}
	return out
}

function is_invasion_order(ord) {
	return !!ord && (ord.kind === "invasion" || ord.kind === "invasion_blitz")
}

/* 18.22：指挥范围逐格距离（与 extend_range_hexes 同规则，但保留距离值） */
function command_distances(state, hq_hex, radius, side) {
	const control = state.control || {}
	const friendly = side === "AX" ? [ "AX" ] : [ "AP", "SU" ]
	const hostile = enemies_of(side)
	const dist = new Map([[ hq_hex, 0 ]])
	let frontier = [ hq_hex ]
	for (let lv = 0; lv < radius; lv++) {
		const next = []
		for (const h of frontier) {
			for (const n of hex_neighbors(h)) {
				if (dist.has(n))
					continue
				if (!danzig_corridor(h, n, state) &&
					(edge_has(h, n, "海洋/湖泊") || edge_has(h, n, "不可通过格边")))
					continue
				const st = control[n]
				const danzigPass = st === "中立" && n === DANZIG_HEX &&
					(side === "AX" || side === "AP")
				if (friendly.indexOf(st) !== -1 || st === "争议" || danzigPass) {
					dist.set(n, lv + 1)
					next.push(n)
				} else if (hostile.indexOf(st) !== -1) {
					dist.set(n, lv + 1)
				}
			}
		}
		frontier = next
	}
	return dist
}

/* 18.22 / 18.331：普通 HQ 的指挥范围可沿 Route 延伸进地图外 Area。
 * Short Route 记 2 格、Long Route 记 5 格，加上 HQ 到 Route 地图端点的格数，
 * 不超过 HQ 的指挥值即为在指挥范围内。 */
function area_command_set(state, side) {
	const out = new Set()
	const orders = state.hq_orders || {}
	for (const id in orders) {
		const ord = orders[id]
		if (!order_projects_range(ord))
			continue
		const hq = state.units.find(x => x.id === id)
		if (!hq || !on_map(hq.grid))
			continue
		if (side_of_unit(UNITS_BY_ID[hq.id]) !== side)
			continue
		const cv = ord.lv || 0
		if (cv <= 0)
			continue
		const dist = command_distances(state, hq.grid, cv, side)
		const areaDist = new Map()
		for (const name in OFF_MAP_AREAS) {
			for (const l of area_links(name)) {
				const ends = []
				if (l.from.type === "hex")
					ends.push(l.from.hex)
				if (l.to.type === "hex")
					ends.push(l.to.hex)
				for (const h of ends) {
					if (!dist.has(h))
						continue
					const d = dist.get(h) + (l.distance || 1)
					if (d <= cv && (!areaDist.has(name) || d < areaDist.get(name)))
						areaDist.set(name, d)
				}
			}
		}
		let changed = true
		while (changed) {
			changed = false
			for (const name in OFF_MAP_AREAS) {
				const d0 = areaDist.get(name)
				if (d0 === undefined)
					continue
				for (const l of area_links(name)) {
					const other = l.from.type === "area" && l.from.name !== name
						? l.from.name
						: (l.to.type === "area" && l.to.name !== name ? l.to.name : null)
					if (!other)
						continue
					const d = d0 + (l.distance || 1)
					if (d <= cv && (!areaDist.has(other) || d < areaDist.get(other))) {
						areaDist.set(other, d)
						changed = true
					}
				}
			}
		}
		for (const n of areaDist.keys())
			out.add(n)
	}
	return out
}

function supply_coverage(state, side, radius) {
	const sources = new Set(rail_network(state, side))
	/* 10.33 Road Supply 只在全战役启用，旧东线/巴巴罗萨保持原铁路补给 */
	if (state.engine === "grand")
		for (const h of grand_road_network(state, side))
			sources.add(h)
	return extend_range_hexes(state, sources, radius == null ? 2 : radius, side)
}

function detect_unrestorable(state) {
	const un = {}
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		const side = side_of_unit(UNITS_BY_ID[us.id])
		if (!supply_coverage(state, side).has(us.grid))
			un[us.id] = true
	}
	state.unrestorable = un
	return un
}

/* 10.4 要塞/基地补给：每个要塞或基地格可无线路供养 1 个守军（取最大 cv）。 */
function grand_fortress_supplied_ids(state, side) {
	const byHex = {}
	const cnt = {}
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		if (side_of_unit(UNITS_BY_ID[us.id]) !== side)
			continue
		const c = (data.geography.cells || {})[us.grid]
		if (!c)
			continue
		const t = c.terrain || []
		if (t.indexOf("要塞") === -1 && t.indexOf("小型要塞") === -1 &&
			t.indexOf("补给基地") === -1)
			continue
		cnt[us.grid] = (cnt[us.grid] || 0) + 1
		if (!byHex[us.grid] || us.level > byHex[us.grid].level)
			byHex[us.grid] = us
	}
	const out = []
	for (const h in byHex) {
		const t = (data.geography.cells[h].terrain || [])
		/* 10.71：Base Supply 若该格有 2 个以上守军，则无人获得补给 */
		if (t.indexOf("补给基地") !== -1 && t.indexOf("要塞") === -1 &&
			(cnt[h] || 0) > 1)
			continue
		out.push(byHex[h].id)
	}
	return new Set(out)
}

/* 15.41 围城补给：被围港口在海军霸权下可养 1 个单位（任意 cv）；
 * 海军+空中霸权（盟军）可养任意数量；无霸权只能养 1 个 cadre。 */
function grand_siege_supply_ids(state, side) {
	const out = new Set()
	const sup = naval_supremacy(state) === side
	const airSup = side === "AP" && allied_air_supremacy(state)
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		if (side_of_unit(UNITS_BY_ID[us.id]) !== side)
			continue
		if (!is_port_hex(us.grid) || !is_engagement_hex(state, us.grid))
			continue
		const inHex = state.units.filter(x => x.grid === us.grid &&
			side_of_unit(UNITS_BY_ID[x.id]) === side)
		if (airSup) {
			for (const x of inHex)
				out.add(x.id)
			continue
		}
		if (sup) {
			const top = inHex.reduce((a, b) => (b.level > a.level ? b : a))
			out.add(top.id)
		} else {
			const cadre = inHex.find(x => x.level <= 1)
			if (cadre)
				out.add(cadre.id)
		}
	}
	return out
}

/* 11.71 Secure Supply：Rail/Sea 可达且不是围城/要塞/滩头补给。
 * Interdictable Sea Supply（航线穿过敌控海区）不算 Secure。 */
function secure_supply_ok(state, us) {
	if (!us || !on_map(us.grid))
		return false
	const u = UNITS_BY_ID[us.id]
	if (!u)
		return false
	const side = side_of_unit(u)
	const h = us.grid

	/* 围城/滩头补给不是 Secure Supply */
	if (grand_siege_supply_ids(state, side).has(us.id))
		return false
	if (bh_at(state, h, side))
		return false

	/* 铁路网可达：Secure */
	const net = grand_rail_network(state, side)
	if (net.has(h) ||
		(state.engine === "grand" && grand_road_network(state, side).has(h)))
		return true

	/* 无铁路时才考虑要塞补给；要塞 Supply 不是 Secure */
	if (grand_fortress_supplied_ids(state, side).has(us.id))
		return false

	/* 海运：港口且航线全程无敌方海区才算 Secure */
	if (!is_port_hex(h) || sea_supply_blocked(state, h))
		return false
	const enemies = enemies_of(side)
	const origins = [ ...grand_base_supply_sources(state, side) ]
		.filter(x => x !== h && is_port_hex(x))
	for (const origin of origins) {
		const path = sea_path_raw(state, origin, h, side, true)
		if (!path)
			continue
		if (path.some(s => enemies.indexOf(sea_control_now(state, s)) !== -1))
			continue
		return true
	}
	return false
}

/* 20.921：中东委任地基地格 —— 哈巴尼亚 3441 / 巴士拉 3744 / 阿巴丹 3645。
 * 基地格上 1 个盟军单位自动补给（不需要 2 格补给线）。 */
const ME_BASE_HEXES = [ "3441", "3744", "3645" ]

function me_base_supplied_ids(state, side) {
	const out = new Set()
	if (side !== "AP")
		return out
	const byHex = {}
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		if (ME_BASE_HEXES.indexOf(us.grid) === -1)
			continue
		if (side_of_unit(UNITS_BY_ID[us.id]) !== "AP")
			continue
		const cur = byHex[us.grid]
		if (!cur || (us.level || 0) > (cur.level || 0))
			byHex[us.grid] = us
	}
	for (const h in byHex)
		out.add(byHex[h].id)
	return out
}

/* 20.921：地图格属于哪个委任地（波斯按南北两片合并） */
function mandate_of_hex(h) {
	const c = (data.geography.cells || {})[h]
	if (!c || !c.nation)
		return null
	if (c.nation === "波斯南部" || c.nation === "波斯北部")
		return "波斯"
	return ME_MANDATE_INFO[c.nation] ? c.nation : null
}

/* 20.921：盟军在委任地「基地外」驻留的违规单位（移动结束时检查）。
 * 只针对 20.921 的两处英国保保护国（伊拉克、波斯）：巴勒斯坦是英国殖民地、
 * 叙利亚是亲轴中立国，都不适用「不得驻留」这条。 */
const MANDATE_RESIDENCY_REGIONS = [ "伊拉克", "波斯南部", "波斯北部" ]

function mandate_residency_offenders(state) {
	const out = []
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		if (side_of_unit(UNITS_BY_ID[us.id]) !== "AP")
			continue
		const c = (data.geography.cells || {})[us.grid]
		if (!c || MANDATE_RESIDENCY_REGIONS.indexOf(c.nation) === -1)
			continue
		if (ME_BASE_HEXES.indexOf(us.grid) !== -1)
			continue
		out.push(us)
	}
	return out
}

function resolve_supply(state) {
	const turnRole = state.turn_side || state.active
	/* 全战役：按 10.0 做敌方补给检查。补给源/铁路网由 grand_supply_sources
	 * 与 grand_rail_network 提供；补给线 2 格。AP/SU 同属反轴心一方，
	 * 但各自检查、各自承损。 */
	if (state.engine === "grand") {
		const turnSide = SIDE_OF_ROLE[turnRole]
		const enemies = enemies_of(turnSide)
		const oos = state.out_of_supply || {}
		const hit = state.supply_hit || {}
		for (const side of enemies) {
			const cover = supply_coverage(state, side)
			const coverMF = supply_coverage(state, side, 1)
			const fort = grand_fortress_supplied_ids(state, side)
			const siege = grand_siege_supply_ids(state, side)
			const areaSiege = area_siege_supply_ids(state, side)
			/* 15.67：苏军 BH 只补给自身/相邻格 */
			const suBh = side === "SU" ? soviet_bh_supplied_ids(state) : new Set()
			/* 20.921：委任地基地格自动补给（每基地 1 个盟军单位） */
			const meBase = me_base_supplied_ids(state, side)
			for (const us of state.units) {
				if (side_of_unit(UNITS_BY_ID[us.id]) !== side)
					continue
				/* 14.5 NOTE：散布伞兵只做 Linkup 检查，断补不额外惩罚 */
				if (us.airdrop_unit)
					continue
				const areaName = area_of_grid(us.grid)
				if (areaName) {
					const areaSide = (state.areas || {})[areaName] ||
						area_nation_side(areaName)
					if (areaSide === side &&
						(area_supply_ok(state, areaName, side) ||
							areaSiege.has(us.id))) {
						delete oos[us.id]
					} else {
						oos[us.id] = true
						if (!hit[us.id]) {
							if (!tito_attrition_exempt(state, us))
								reduce_unit_level(state, us)
							hit[us.id] = true
						}
					}
					/* 18.12/6.22：超堆叠的多余单位断补并掉 1 cv */
					if (area_overstack_units(state, areaName, side).includes(us)) {
						oos[us.id] = true
						if (!hit[us.id]) {
							if (!tito_attrition_exempt(state, us))
								reduce_unit_level(state, us)
							hit[us.id] = true
						}
					}
					continue
				}
				/* 兼容旧存档：3306 的印度守军按海外海路补给。 */
				if (side === "AP" && String(us.grid) === "3306") {
					delete oos[us.id]
					continue
				}
				if (!on_map(us.grid))
					continue
				/* 20.921：委任地基地格（哈巴尼亚/巴士拉/阿巴丹）上 1 个盟军单位
				 * 自动补给，不需要 2 格补给线。 */
				if (meBase.has(us.id)) {
					delete oos[us.id]
					continue
				}
				/* 要塞/基地/围城补给：无线路也可供养指定守军 */
				if (fort.has(us.id) || siege.has(us.id)) {
					delete oos[us.id]
					continue
				}
				if (suBh.has(us.id)) {
					delete oos[us.id]
					continue
				}
				/* 17.3：受限卫星国部队在允许领土之外 → 断补 */
				if (restricted_outside_range(state, UNITS_BY_ID[us.id], us)) {
					oos[us.id] = true
					if (!hit[us.id]) {
						reduce_unit_level(state, us)
						hit[us.id] = true
					}
					continue
				}
				/* 10.4：MF 沙漠区补给线最长 1 格 */
				const cov = grand_front_of_hex(us.grid) === "MF" ? coverMF : cover
				if (cov.has(us.grid)) {
					delete oos[us.id]
					continue
				}
				oos[us.id] = true
				/* 同一半月内不得在盟军与苏军两个补给阶段各掉一次（10.5） */
				if (!hit[us.id]) {
					if (!tito_attrition_exempt(state, us))
						reduce_unit_level(state, us)
					hit[us.id] = true
				}
			}
		}
		state.out_of_supply = oos
		state.supply_hit = hit
		state.supply_choice = null
		return { side: enemies[0], choice: 0 }
	}
	const side = opposite_side(SIDE_OF_ROLE[turnRole])
	const cover = supply_coverage(state, side)
	const { groups, singles } = fortress_choice_groups(state, side, cover)

	const deferred = new Set()
	for (const g of groups)
		for (const id of g.ids)
			deferred.add(id)
	const oos = state.out_of_supply || {}
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		if (side_of_unit(UNITS_BY_ID[us.id]) !== side)
			continue
		/* 14.5 NOTE：散布伞兵只做 Linkup 检查，断补不额外惩罚 */
		if (us.airdrop_unit)
			continue

		if (restricted_outside_range(state, UNITS_BY_ID[us.id], us)) {
			oos[us.id] = true
			reduce_unit_level(state, us)
			continue
		}

		if (us.id === IT8_ID && (state.control || {})[SEVASTOPOL_HEX] === "SU") {
			oos[us.id] = true
			reduce_unit_level(state, us)
			continue
		}
		if (deferred.has(us.id))
			continue
		if (singles.has(us.id)) {

			delete oos[us.id]
			continue
		}
		const has = cover.has(us.grid)
		const was = oos[us.id] === true
		if (has && !was)
			continue
		if (has && was) {
			delete oos[us.id]
			continue
		}
		oos[us.id] = true
		if (!tito_attrition_exempt(state, us))
			reduce_unit_level(state, us)
	}
	state.out_of_supply = oos
	if (groups.length)
		state.supply_choice = { side, groups, chosen: [], done: false }
	else
		state.supply_choice = null
	return { side, choice: groups.length }
}

function fortress_choice_groups(state, side, cover) {

	const original_side_of = h => {
		for (const s of [ "AX", "SU" ])
			if (RANGE_OF_SIDE[s] && RANGE_OF_SIDE[s].has(h))
				return s
		return null
	}
	const byHex = new Map()
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		if (side_of_unit(UNITS_BY_ID[us.id]) !== side)
			continue
		if (cover.has(us.grid))
			continue
		if (!is_fortress_hex(us.grid))
			continue

		if (original_side_of(us.grid) !== side)
			continue
		if (!byHex.has(us.grid))
			byHex.set(us.grid, [])
		byHex.get(us.grid).push(us.id)
	}
	const groups = []
	const singles = new Set()
	for (const [ hex, ids ] of byHex) {
		if (ids.length <= 1) {
			for (const id of ids)
				singles.add(id)
			continue
		}
		groups.push({ hex, ids })
	}

	groups.sort((a, b) => (a.hex < b.hex ? -1 : a.hex > b.hex ? 1 : 0))
	return { groups, singles }
}

/* 5.72：SHQ 的指挥范围**不是半径**，而是它所在（以及可跨线指挥）的整个战线，
 * 与格子控制权无关（中立/敌控格同样在范围内）。 */
function shq_command_hexes(state, us) {
	const out = new Set()
	const area = (state.playable && state.playable.length) ? state.playable : EAST_UNION
	for (const h of area) {
		const f = command_front_of_grid(h)
		if (!f)
			continue
		if (shq_can_command_front(state, us, f))
			out.add(h)
	}
	return out
}

function command_range_set(state) {
	const out = new Set()
	const orders = state.hq_orders || {}
	for (const id in orders) {
		const ord = orders[id]
		if (!order_projects_range(ord))
			continue
		const us = state.units.find(x => x.id === id)
		if (!us || !on_map(us.grid))
			continue
		const side = side_of_unit(UNITS_BY_ID[us.id])
		const ud = UNITS_BY_ID[us.id] || {}
		const hexes = (is_grand(state) && ud.type === "SHQ")
			? shq_command_hexes(state, us)
			: command_range_hexes(state, us.grid, ord.lv || 0, side)
		for (const h of hexes) {
			/* 21.34：意大利 CS / 盟军 ME THQ 的指挥范围只能覆盖 MF。 */
			if (is_grand(state) && (String(id) === "1" || String(id) === "18") &&
				grand_front_of_hex(h) !== "MF")
				continue
			out.add(h)
		}
	}
	return out
}

/* 5.72：单位是否处于「已激活 HQ」的指挥之下。
 * - SHQ：整条可指挥战线，但 AP 的 SHQ 只能指挥同国籍/英美/小国单位
 *   （5.72「national units」+ allied_shq_can_command_unit）；
 * - 普通 HQ/THQ：原有半径范围。 */
function unit_in_command(state, us) {
	const orders = state.hq_orders || {}
	for (const id in orders) {
		const ord = orders[id]
		const hq0 = state.units.find(x => x.id === id)
		const ud0 = hq0 && UNITS_BY_ID[hq0.id]
		/* SHQ 的激活指令（ord.shq）不投影六角半径，但覆盖整条战线 */
		if (!order_projects_range(ord) && !(ud0 && ud0.type === "SHQ"))
			continue
		const hq = hq0
		if (!hq || !on_map(hq.grid))
			continue
		const side = side_of_unit(UNITS_BY_ID[hq.id])
		const ud = UNITS_BY_ID[hq.id] || {}
		if (us.grid === hq.grid)
			return true
		if (is_grand(state) && ud.type === "SHQ") {
			if (!shq_can_command_front(state, hq, command_front_of_grid(us.grid)))
				continue
			if (!allied_shq_can_command_unit(state, hq, us))
				continue
			return true
		}
		if (command_range_hexes(state, hq.grid, ord.lv || 0, side).includes(us.grid))
			return true
	}
	return false
}

exports.hex_engagement = hex_engagement
exports._defender_side_at = defender_side_at
exports._shq_move_cost = shq_move_cost
exports._shq_can_command_front = shq_can_command_front
exports._command_front_of_grid = command_front_of_grid
exports._command_range_set = command_range_set
exports._shq_command_hexes = shq_command_hexes
exports._flex_pair_for = flex_pair_for
exports._shq_move_cost = shq_move_cost
exports._rail_moves_detail = rail_moves_detail
exports.is_engagement_hex = is_engagement_hex
exports.zoc_hexes = zoc_hexes
exports.zoc_of = zoc_of
exports.edge_has = edge_has
exports.is_out_of_supply = is_out_of_supply
exports.update_control = update_control
exports.command_range_hexes = command_range_hexes
exports.rail_network = rail_network
exports.theoretical_pp = theoretical_pp
exports.refresh_pp = refresh_pp
exports.has_combat_support = has_combat_support
exports.defense_advantage = defense_advantage
exports.convert_def_loss = convert_def_loss
exports.pursuit_defense_advantage = pursuit_defense_advantage
exports.resolve_pursuit = resolve_pursuit
exports.unreveal_if_no_engagement = unreveal_if_no_engagement
exports.attack_fire_at = attack_fire_at
exports.defense_fire_at = defense_fire_at
exports.fortress_fire_boost_unit = fortress_fire_boost_unit
exports.siege_gun_fire = siege_gun_fire
exports.command_range_set = command_range_set
exports._area_command_set = area_command_set
exports._area_command_kind = area_command_kind
exports.hex_name = hex_name

/* 测试用内部接口（2026-10-21 三席骨架）：不参与服务器调用 */
exports._fortnight_turn_order = fortnight_turn_order
exports._finish_supply = finish_supply
exports._rail_network = rail_network
exports._grand_rail_network_from = grand_rail_network_from
exports._rail_origin_sources_for_cost = rail_origin_sources_for_cost
exports._supply_coverage = supply_coverage
exports._resolve_supply = resolve_supply
exports._me_base_supplied_ids = me_base_supplied_ids
exports._ME_BASE_HEXES = ME_BASE_HEXES
exports._process_transfers = process_transfers
exports._transfer_args = transfer_args
exports._apply_timed_events = apply_timed_events
exports._begin_grand_turn = begin_grand_turn
exports._deploy_italian_setup = deploy_italian_setup
exports._start_recent_joins_phase = start_recent_joins_phase
exports._may_enter_hex = may_enter_hex
exports._check_victory = check_victory
exports._sea_reachable = sea_reachable
exports._sea_areas = SEA_AREAS
exports._sea_control_now = sea_control_now
/* 15.1 地图外海区与港口判定（测试用） */
exports._sea_areas = SEA_AREAS
exports._is_port_hex = is_port_hex
exports._area_sea_entries = area_sea_entries
exports._area_port_seas = area_port_seas
exports._area_sea_targets = area_sea_targets
exports._hex_sea_targets = hex_sea_targets
exports._sea_dist = sea_dist
exports._off_map_areas = OFF_MAP_AREAS
exports._spend_pp = spend_pp
exports._nf_invasion_error = nf_invasion_error
exports._strait_blocked = strait_blocked
exports._sea_path_raw = sea_path_raw
exports._sea_side_allowed = sea_side_allowed
exports._cape_passage_blocked = cape_passage_blocked
exports._sea_interdict_value = sea_interdict_value
exports._sea_interdict_result = sea_interdict_result
exports._resolve_pending_interdict = resolve_pending_interdict
exports._naval_supremacy = naval_supremacy
exports._seaway_count = seaway_count
exports._sea_basin = sea_basin
exports._sea_in_storm = sea_in_storm
exports._allied_air_supremacy = allied_air_supremacy
exports._extended_air_range = extended_air_range
exports._air_range_hexes = air_range_hexes
exports._hq_paralyzed = hq_paralyzed
exports._current_ym_key = current_ym_key
exports._restorable_units = restorable_units
exports._rebuildable_units = rebuildable_units
exports._soviet_belligerent = soviet_belligerent
exports._soviet_sm = soviet_sm
exports._soviet_dow_allowed = soviet_dow_allowed
exports._declare_war_on_soviet = declare_war_on_soviet
exports._soviet_reserve_unit_ids = soviet_reserve_unit_ids
exports._soviet_reserve_overstack = soviet_reserve_overstack
exports._finish_soviet_reserve_deploy = finish_soviet_reserve_deploy
exports._secure_supply_ok = secure_supply_ok
exports._normalize_german_setup = normalize_german_setup
exports._normalize_french_setup = normalize_french_setup
exports._grand_road_network = grand_road_network
exports._mf_road_edge = mf_road_edge
exports._mf_road_friendly = mf_road_friendly
exports._mf_road_mp = mf_road_mp
exports._hq_road_cost = hq_road_cost
exports._para_is_grounded = para_is_grounded
exports._war_weariness = war_weariness
exports._is_demoralized = is_demoralized
exports._bef_commitment = bef_commitment
exports._check_solidarity = check_solidarity
exports._update_exploitation = update_exploitation
exports._process_conquest = process_conquest
exports._hq_can_move_in_hq_phase = hq_can_move_in_hq_phase
exports._assault_push_range = assault_push_range
exports._cross_river_assault_suppressed = cross_river_assault_suppressed
exports._air_assault_spares_forts = air_assault_spares_forts
exports._airdrop_targets = airdrop_targets
exports._airdrop_meetup_check = airdrop_meetup_check
exports._hq_road_distances = hq_road_distances
exports._rail_max_steps_of = rail_max_steps
exports._rail_moves_of = rail_moves_map
exports._terrain_stops_unit = terrain_stops_unit
exports._is_supreme_hq = is_supreme_hq
exports._supreme_cmd_per_cv = supreme_cmd_per_cv
exports._nation_is_isolated = nation_is_isolated
exports._collect_national_pp = collect_national_pp
exports._unit_pp_available = unit_pp_available
exports._spend_unit_pp = spend_unit_pp
exports._border_dispute_targets = border_dispute_targets
exports._soviet_setup_issues = soviet_setup_issues
exports._migrate_soviet_ob = migrate_soviet_ob
exports._normalize_soviet_setup = normalize_soviet_setup
exports._su_allowed_for = su_allowed_for
exports._grand_air_firepower = grand_air_firepower
exports._port_capacity = port_capacity
exports._port_capacity_left = port_capacity_left
exports._update_control = update_control
exports._compute_sea_supply = compute_sea_supply
exports._sea_lane_to_rail = sea_lane_to_rail
exports._grand_fortress_supplied_ids = grand_fortress_supplied_ids
exports._grand_siege_supply_ids = grand_siege_supply_ids
exports._apply_maintenance = apply_maintenance
exports._first_ef_winter = first_ef_winter
exports._weather_mp = weather_mp
exports._eliminate_unit = eliminate_unit
exports._france_setup_issues = france_setup_issues
exports._polish_setup_issues = polish_setup_issues
exports._german_setup_issues = german_setup_issues
exports._stack_limit = stack_limit
exports._stack_limit_for = stack_limit_for
exports._movement_overflow = movement_overflow
exports._rail_ctx = rail_ctx
exports._half_mul = half_mul
exports._german_homeland = german_homeland
exports._berlin_origin_ok = berlin_origin_ok
exports._reaction_table = REACTION_TABLE
exports._reaction_row_order = REACTION_ROW_ORDER
exports._alliance_checks = alliance_checks
exports._alliance_deploy_side = alliance_deploy_side
exports._alliance_move = alliance_move
exports._alliance_prod = alliance_prod
exports._alliance_confirm = alliance_confirm
exports._alliance_nations_of = alliance_nations_of
exports._peacetime_pp = peacetime_pp
exports._peacetime_levels = peacetime_levels
exports._pro_axis_minors = PRO_AXIS_MINORS
exports._alliance_cond_ok = alliance_cond_ok
exports._spain_regime = spain_regime
exports._declare_war_on = declare_war_on
exports._de_meta = DE_META
exports._de_roll = de_roll
exports._de_spec = de_spec
exports._de_options = de_options
exports._de_sr_count = de_sr_count
exports._de_sm_count = de_sm_count
exports._de_vf_count = de_vf_count
exports._de_2f_count = de_2f_count
exports._de_track_fr_ax = de_track_fr_ax
exports._de_base_id = de_base_id
exports._de_me_count = de_me_count
exports._de_tc_count = de_tc_count
exports._de_tx_count = de_tx_count
exports._de_ix_count = de_ix_count
exports._de_fl_count = de_fl_count
exports._airdrop_targets = airdrop_targets
exports._combined_drop_ok = combined_drop_ok
exports._sea_invasion_side = sea_invasion_side
exports._assault_push_range = assault_push_range
exports._enter_combat_phase = enter_combat_phase
exports._french_border_vs_italy_undefended = french_border_vs_italy_undefended
exports._fr_demoralized = fr_demoralized
exports._axis_in_mother_russia = axis_in_mother_russia
exports._me_mandate_options = me_mandate_options
exports._mr_mandate_options = mr_mandate_options
exports._apply_me = apply_me
exports._apply_mr = apply_mr
exports._mandate_allied_held = mandate_allied_held
exports._mandate_of_region = mandate_of_region
exports._attack_fire_at = attack_fire_at
exports._attacker_firepower = attacker_firepower
exports._defense_fire_at = defense_fire_at
exports._maybe_acclimatize = maybe_acclimatize
exports._sea_interdict_result = sea_interdict_result
exports._unit_restriction_released = unit_restriction_released
exports._grand_supply_sources = grand_supply_sources
exports._resolve_area_combat = resolve_area_combat
exports._area_engaged = area_engaged
exports._area_units = area_units
exports._area_stack_limit = area_stack_limit
exports._sea_evac_targets = sea_evac_targets
exports._area_links = area_links
exports._off_map_areas = OFF_MAP_AREAS
exports._area_command_ok = area_command_ok
exports._area_supply_ok = area_supply_ok
exports._hex_neighbors = hex_neighbors
exports._area_siege_supply_ids = area_siege_supply_ids
exports._area_route_engage_check = area_route_engage_check
exports._area_rail_targets = area_rail_targets
exports._area_overstack_units = area_overstack_units
exports._init_air_marks = init_air_marks
exports._air_target_hexes = air_target_hexes
exports._area_map_links = area_map_links
exports._coop_stay_error = coop_stay_error
exports._de_options = de_options
exports._side_of_unit = side_of_unit
exports._join_nation_side = join_nation_side
exports._victory_city_counts = victory_city_counts
exports._victory_city_in_supply = victory_city_in_supply
exports._victory_cities = VICTORY_CITIES
exports._rebuild_targets = rebuild_targets
exports._grand_base_supply_sources = grand_base_supply_sources
exports._grand_national_connected = grand_national_connected
exports._unit_move_range = unit_move_range
exports._restricted_outside_range = restricted_outside_range
exports._mf_maintenance_exempt = mf_maintenance_exempt
exports._rail_max_steps = rail_max_steps
exports._run_politics = run_politics
/* 7.7 / 16.711 Ambivalence 测试钩子 */
exports._is_ambivalent = is_ambivalent
exports._capitulation_range = capitulation_range
exports._capitulation_check = capitulation_check
exports._vichy_repulse_capitulation = vichy_repulse_capitulation
exports._eliminate_nation_in_battle = eliminate_nation_in_battle
exports._repulse_range_for = repulse_range_for
exports._nation_name_of_code = nation_name_of_code
/* 2.36 / 16.73 / 16.84 志愿军测试钩子 */
exports._surrender_nation = surrender_nation
exports._is_ffc = is_ffc
exports._defection_volunteer = defection_volunteer
exports._arrive_pending_volunteers = arrive_pending_volunteers
exports._place_volunteer = place_volunteer
exports._volunteer_may_enter = volunteer_may_enter
/* 16.732 铁托测试钩子 */
exports._tito_attrition_exempt = tito_attrition_exempt
exports._tito_mountain_retreat = tito_mountain_retreat
exports._tito_return_month = tito_return_month
exports._maybe_return_tito = maybe_return_tito
/* 16.731 起义掷骰分母（hex + Area） */
exports._revolt_control_count = revolt_control_count
exports._volunteer_build_targets = volunteer_build_targets
exports._strategic_state = strategic_state
exports._hq_cost_extra = hq_cost_extra
exports._supply_cost_kind = supply_cost_kind
exports._secure_major_port_near = secure_major_port_near
exports._unit_cost_total = unit_cost_total
exports._unit_cost_total = unit_cost_total
exports._extreme_mult = extreme_mult
exports._reinf_deploy_targets = reinf_deploy_targets
exports._is_nf_unit = is_nf_unit
exports._bh_init_counters = bh_init_counters
exports._spawn_month_reinf = spawn_month_reinf
exports._sync_bh_counts = sync_bh_counts
exports._soviet_bh_supplied_ids = soviet_bh_supplied_ids
exports._satellite_release_held = satellite_release_held
exports._is_surprised = is_surprised
exports._surprised_territory = surprised_territory
exports._is_fortified_port = is_fortified_port
exports._sea_suppressed_by_surprise = sea_suppressed_by_surprise
exports._is_coastal_hex = is_coastal_hex
exports._is_sea_hex = is_sea_hex
exports._is_invadable_hex = is_invadable_hex
exports._invasion_support_hexes = invasion_support_hexes
exports._invasion_trace_step = invasion_trace_step
exports._transfer_allowed = transfer_allowed
exports._shared_seas = shared_seas
exports._strait_enemy_controlled = strait_enemy_controlled
exports._is_invasion_order = is_invasion_order
exports._has_combat_support = has_combat_support
exports._order_projects_range = order_projects_range
exports._nation_prod_pp = nation_prod_pp
exports._rebuild_targets = rebuild_targets
exports._declare_war_on = declare_war_on
exports._apply_de = apply_de
exports._afrika_hq_on_map = afrika_hq_on_map
exports._occupation_blocked = occupation_blocked
exports._setup_grids_for = setup_grids_for
exports._grand_front_of_hex = grand_front_of_hex
exports._occupation_minors_at_limit = occupation_minors_at_limit
exports._soviet_upgrade_fire = soviet_upgrade_fire
exports._enter_combat_phase = enter_combat_phase
exports._grand_front_income = grand_front_income
exports._nation_side = nation_side
exports._capitals = CAPITAL_HEX_OF_NATION

function is_hq_unit(u) {
	return u.type === "HQ" || u.type === "SHQ"
}

function stack_limit(id, state) {
	/* 18.12：地图外 Area 的堆叠上限由 Area 地形决定。 */
	const areaName = area_of_grid(id)
	if (areaName)
		return area_stack_limit(areaName)
	const t = (data.geography.cells[id] || {}).terrain || []
	/* 21.354/21.314：MF 沙漠区全地形 3（山地 2）；MF Clear/Hill 3 */
	if (state && state.engine === "grand" && grand_front_of_hex(id) === "MF") {
		if (t.includes("山地"))
			return 2
		return 3
	}
	if (t.includes("山地") || t.includes("冻原"))
		return 2
	if (t.includes("沼泽"))
		return 3
	if (t.includes("沙漠"))
		return 3
	return 4
}

/* 1.45：马耳他岛（3119）与直布罗陀（2804）每方最多 2 个；第二次战场（2F，
 * 16.6）之后仅盟军（AP）放宽到 4。苏军不享受放宽——规则原文只写「the Allies」。 */
const HALF_STACK_FORTRESS = new Set([ "2804", "3119" ])

function stack_limit_for(id, side, state) {
	if (HALF_STACK_FORTRESS.has(id)) {
		if (side === "AP" && state && state.flags && state.flags.second_front)
			return 4
		return 2
	}
	return stack_limit(id, state)
}

/* 「列宁格勒（0532）对 SU 限 1 个」为蓝色方案专属限制；巴巴罗萨剧本
 * 按其初设表格执行，不适用该限制。 */
function setup_stack_limit(state, side, g) {
	const base = stack_limit_for(g, side, state)
	if (state && state.scenario !== BARBAROSSA_SCENARIO && side === "SU" && g === "0532")
		return Math.min(base, 1)
	return base
}

function setup_frontline(state, side) {
	if (state.scenario === BARBAROSSA_SCENARIO) {
		const own = side === "AX" ? new Set(barbarossa.controlAX) : new Set(barbarossa.controlSU)
		const other = side === "AX" ? new Set(barbarossa.controlSU) : new Set(barbarossa.controlAX)
		return new Set(frontline_hexes(own, other))
	}
	return side === "AX" ? AX_FRONTLINE : SU_FRONTLINE
}

function setup_status(state, side) {
	const frontline = setup_frontline(state, side)
	const per = new Map()
	for (const us of state.units) {
		if (!on_map(us.grid) && !area_of_grid(us.grid))
			continue
		if (side_of_unit(UNITS_BY_ID[us.id]) !== side)
			continue
		per.set(us.grid, (per.get(us.grid) || 0) + 1)
	}
	const overflow = [ ...per ]
		.filter(([ g, n ]) => n > setup_stack_limit(state, side, g))
		.map(([ g ]) => g)
	const pool_used = setup_pool_used(state, side)

	/* 1939 全战役：OB 已在地图上，初设只检查堆叠与兵力池，不要求填前线。 */
	if (state.engine === "grand" && is_grand_scenario(state.scenario)) {
		const ruleIssues = setup_rule_issues(state, side)
		let reason = "符合初设限制"
		if (overflow.length)
			reason = "有格子超出堆叠限制"
		else if (pool_used)
			reason = "有可用兵力"
		else if (ruleIssues.length)
			reason = ruleIssues[0]
		return { ok: reason === "符合初设限制", reason, overflow, pool_used,
			rule_issues: ruleIssues }
	}

	/* 2026-10-11 用户定义：待部署增援格（0924/0925/0815）的单位不阻止完成
	 * 初设——可留在待部署格，玩家在之后的任意己方阶段（含后续生产阶段）
	 * 随时再部署；未部署的增援不构成完成初设的条件。 */
	let reason = "符合初设限制"
	if ([ ...frontline ].some(h => !per.has(h)))
		reason = "前线未填满单位"
	else if (overflow.length)
		reason = "有格子超出堆叠限制"
	else if (pool_used)
		reason = "有可用兵力"
	return { ok: reason === "符合初设限制", reason, overflow, pool_used }
}

function movement_overflow(state) {
	const per = new Map()
	for (const us of state.units) {
		if (!on_map(us.grid))
			continue
		if (side_of_unit(UNITS_BY_ID[us.id]) !== action_side(state))
			continue
		per.set(us.grid, (per.get(us.grid) || 0) + 1)
	}
	return [ ...per ]
		.filter(([ g, n ]) => n > stack_limit_for(g, action_side(state), state))
		.map(([ g ]) => g)
}

function movement_blocking_overflow(state) {
	if (state.phase === "blitz_move" || state.phase === "blitz_hq_move") {
		const exempt = new Set(state.blitz_start_overflow || [])
		return movement_overflow(state).filter(g => !exempt.has(g))
	}
	const exempt = new Set(state.command_start_overflow || [])
	return movement_overflow(state).filter(g => !exempt.has(g))
}

const SU_SETUP_EXTRA = [ "0533" ]

function unit_pool(us) {
	return us && us.pool ? us.pool : null
}

function pool_label(name) {
	return name.replace(/兵力$/, "")
}

function setup_pool_read(state, side) {
	return (state.setup_pool && state.setup_pool[side]) || {}
}
function setup_pool_of(state, side) {
	if (!state.setup_pool)
		state.setup_pool = {}
	if (!state.setup_pool[side])
		state.setup_pool[side] = {}
	return state.setup_pool[side]
}

function setup_pool_used(state, side) {
	const pool = setup_pool_read(state, side)
	return Object.keys(pool).some(k => pool[k] > 0)
}

const SETUP_POOL_ORDER = [
	"HQ兵力", "步兵兵力", "机步兵力", "装甲兵力", "突击兵力", "骑兵兵力",
	"仆从国步兵", "仆从国卫戍",
]

function setup_pool_text(state, side) {
	const pool = setup_pool_read(state, side)
	const parts = []
	for (const g of SETUP_POOL_ORDER)
		if (pool[g] > 0)
			parts.push(pool_label(g) + pool[g])
	for (const g of Object.keys(pool))
		if (pool[g] > 0 && !SETUP_POOL_ORDER.includes(g))
			parts.push(pool_label(g) + pool[g])
	return parts.join("，")
}

function su_setup_targets(state, u) {
	const id = String(u.id)
	if (![].concat(...Object.values(SU_SETUP_GROUPS)).includes(id))
		return []
	const out = []
	/* 北方 MD：北极区地图外 Area 可作为初设落点（18.3 伪格）。 */
	if (SU_SETUP_GROUPS.Northern.includes(id))
		for (const name of SU_NORTHERN_AREAS)
			out.push(area_grid(name))
	for (const h of (state.playable || [])) {
		if ((state.control || {})[h] !== "SU")
			continue
		const c = (data.geography.cells || {})[h]
		if (!c || c.nation !== "苏联")
			continue
		if (su_allowed_for(id, h))
			out.push(h)
	}
	return out
}

function setup_grids_for(state, u) {
	const side = side_of_unit(u)
	if (state.scenario === BARBAROSSA_SCENARIO) {
		/* 巴巴罗萨初设：可放置格 = 己方初始控制范围（前线格仍不可放 HQ） */
		const own = side === "AX" ? barbarossa.controlAX : barbarossa.controlSU
		const front = setup_frontline(state, side)
		return [ ...own ].filter(h => !(is_hq_unit(u) && front.has(h)))
	}
	if (side === "AX") {
		/* 1939：德军在德国本土（含波希米亚-摩拉维亚保护国）内调整部署，
		 * 不再沿用巴巴罗萨的 AX_RANGE（那会把苏联/波兰当成可部署格）。 */
		if (is_grand(state) && is_grand_scenario(state.scenario)) {
			if (GERMAN_SETUP_GROUPS[u.id])
				return GERMAN_SETUP_GROUPS[u.id].filter(h =>
					(state.control || {})[h] === "AX")
			if (GERMAN_WEST_IDS.has(String(u.id)))
				return GERMAN_WEST_HEXES.filter(h => (state.control || {})[h] === "AX")
			return (state.playable || []).filter(h => {
				if ((state.control || {})[h] !== "AX")
					return false
				const c = (data.geography.cells || {})[h]
				return c && (c.nation === "德国" || c.nation === "捷克斯洛伐克")
			})
		}
		return [ ...AX_RANGE ].filter(h => !SU_RANGE.has(h) && ax_unit_may_place(u, h)
			&& !(is_hq_unit(u) && AX_FRONTLINE.has(h)))
	}
	if (side === "SU") {
		if (is_grand(state) && is_grand_scenario(state.scenario))
			return su_setup_targets(state, u)
		return [ ...SU_RANGE ].concat(SU_SETUP_EXTRA)
			.filter(h => !(is_hq_unit(u) && SU_FRONTLINE.has(h)))
	}
	/* 1939 AP 初设：己方控制的可玩格；MF 本土单位只能留在 MF；
	 * 固定初设格单位不提供落点。 */
	if (side === "AP" && state.engine === "grand") {
		if (SETUP_FIXED_HEX[u.id])
			return []
		if (u.nation === "FR" && FRENCH_FORT_IDS.includes(String(u.id))) {
			/* 21.315：三座马奇诺要塞军固定在 1516/1617/1716 三格，
			 * 初设时允许在这三格之间互换位置（先同格再换回空出的格）。 */
			return FRENCH_FORT_HEXES.slice()
		}
		/* 英国中东 18/253：只能放在埃及 3 个港口格。 */
		if (BR_EGYPT_SETUP_IDS.has(String(u.id)))
			return BR_EGYPT_SETUP_PORTS.filter(h =>
				(state.control || {})[h] === "AP")
		/* 法国北非 235–239：港口或港口相邻格，三类殖民地各至少 1 个。 */
		if (FR_NA_SETUP_IDS.has(String(u.id)))
			return french_na_setup_targets(state)
		/* 1939 波兰 Forward Defense：普通单位在波兰境内；4cv 集团军限西部边境。 */
		if (u.nation === "PO")
			return polish_setup_targets(state, u)
		const out = []
		const mfOnly = MF_RESIDENT_IDS.has(String(u.id)) ||
			/地中海驻守单位/.test(u.special || "")
		for (const h of state.playable || []) {
			if ((state.control || {})[h] !== "AP")
				continue
			if (mfOnly && grand_front_of_hex(h) !== "MF")
				continue
			/* 1939 初设：没有特殊限定的英/法单位只能在本国西线本土格；
			 * 二者都不能初设到波兰。特殊单位（固定格、MF 驻守、法国要塞）
			 * 已在上面分流，不受此限。 */
			if (!mfOnly && (u.nation === "BR" || u.nation === "FR")) {
				const c = (data.geography.cells || {})[h]
				if (!c || grand_front_of_hex(h) !== "WF")
					continue
				if (u.nation === "BR" && c.nation !== "英国")
					continue
				if (u.nation === "FR" &&
					!(/^法国/.test(c.nation || "") || c.nation === "科西嘉岛"))
					continue
			}
			out.push(h)
		}
		/* 20.72 Sedan Appendix：法军可在 1416（比利时色当）放 1 个单位；
		 * 这是特殊初设例外，不属于普通法国本土限制。 */
		if (u.nation === "FR" && !mfOnly) {
			const at = state.units.filter(us => us.grid === "1416" &&
				UNITS_BY_ID[us.id].nation === "FR").length
			if (at === 0 || (at === 1 && state.sel === u.id))
				out.push("1416")
		}
		return out
	}
	return []
}

/* 剧本列表用纯字符串（与其它模组一致）：描述文案由 create.html 的
 * SCENARIO_INFO 表按剧本名提供，旧版创建页（option 直接输出名称）亦兼容。 */
const SCENARIOS = [
	/* 2026-11-15 用户指定顺序：1939 双人 / solo / 三人 / 巴巴罗萨 / 蓝色方案 */
	GRAND_2P_SCENARIO,
	GRAND_SOLO_SCENARIO,
	GRAND_3P_SCENARIO,
	"巴巴罗萨教学剧本",
	"蓝色方案（1942年6月）",
	"法国战役（1940年5月）",
	"命运的枢纽（1942年6月）",
	"收紧包围圈（1943年7月）",
	"胜利的铁站（1944年6月）",
]

exports.roles ??= ROLES

function scenario_roles(scenario) {
	const mode = grand_mode(scenario)
	if (mode === "3p")
		return grand1939.roles || ROLES
	if (mode === "2p")
		return [ "Axis Powers", "Allied Powers" ]
	if (mode === "solo")
		return [ GRAND_SOLO_ROLE ]
	if (scenario === "蓝色方案（1942年6月）" || scenario === EAST_SCENARIO_LEGACY || scenario === "巴巴罗萨教学剧本")
		return [ "Axis Powers", "Soviet Union" ]
	return data.roles
}

exports.roles = scenario_roles
exports.scenarios ??= SCENARIOS

/* 供服务器写入 games.active / 发送回合通知时使用：把内部行动席位
 * 转换成该席位对应的玩家角色（1939 双人/SOLO 模式需要）。 */
exports.active_role = function (state, active) {
	const seat = active === undefined ? state.active : active
	if (!state || !is_grand_scenario(state.scenario))
		return seat
	return grand_controller_of_seat(state.scenario, seat)
}

function initial_log(scenario) {
	const mode = grand_mode(scenario)
	if (mode) {
		return [ ".h1 " + scenario, "",
			".h1 1939年9月上半月", "",
			">模式：" + (mode === "2p" ? "双人：轴心 vs 盟军（盟军玩家兼管苏联）" :
				mode === "solo" ? "单人SOLO：一人控制三个阵营" : "标准三人局"), "" ]
	}
	if (scenario === EAST_SCENARIO)
		return [ ".h1 蓝色方案", "", ".h1 初设阶段", "" ]
	if (scenario === BARBAROSSA_SCENARIO)
		return [ ".h1 巴巴罗萨", "" ]
	return [ "《欧洲前线》剧本启动。" ]
}

exports.setup = function (seed, scenario, options) {
	const cfg = scenario_config(scenario)
	const roles = scenario_roles(scenario)

	let units = []
	let grand_built = null
	if (is_grand_scenario(scenario)) {
		grand_built = grand1939.buildControl(data)
		units = grand1939.buildForces(data, grand_built.control)
	} else if (is_east_family(scenario)) {
		const deploy_list = scenario === BARBAROSSA_SCENARIO
			? barbarossa.deploy || [] : east.deploy

		for (const e of deploy_list) {
			if (scenario !== BARBAROSSA_SCENARIO && !EAST_UNION.has(e.grid)) {
				console.warn(`[规则] 东线初设 ${e.id} 落点 ${e.grid} 超出可玩区域，已忽略`)
				continue
			}
			units.push({ id: e.id, grid: e.grid, level: +e.level, pool: e.pool })
		}

		/* 巴巴罗萨的阵亡区/开局单位由「巴巴罗萨剧本初设」表格给出（含
		 * 初设在阵亡区的单位），不走东线的 startDead 默认分布。 */
		if (scenario !== BARBAROSSA_SCENARIO) {
			for (const e of east.startDead) {
				const u = UNITS_BY_ID[e.id]
				const res = data.eliminated.findFor(u,
					n => (data.nations_by_code[n] || {}).side)
				const pan = res && data.panel_cells_by_name[res.cell]
				if (pan)
					units.push({ id: e.id, grid: String(pan.id), level: +e.level })
			}
		}

		/* 2026-10-11 用户定义（补充）：开局当月即到期的增援单位（蓝色方案为
		 * AX 315 / SU 201）初设在各自侧的待部署增援格：初设阶段即可选中部署
		 * 到主地图，也可保留在待部署格（不阻止完成初设，见 setup_status），
		 * 后续任意回合再部署。其余 delayed 单位按增援月份由 spawn_month_reinf
		 * 在当月第一回合生成到待部署增援格，此前不存在于任何位置。 */
		const delayed_list = scenario === BARBAROSSA_SCENARIO
			? barbarossa.delayed || [] : east.delayed || []
		const start_label = date_month_label({ date_start: cfg.startDate }, 0)
		for (const e of delayed_list) {
			if (e.date !== start_label)
				continue
			const u = UNITS_BY_ID[e.id]
			const hex = u && DEPLOY_HEXES[side_of_unit(u)]
			if (hex)
				units.push({ id: e.id, grid: hex, level: +e.level })
		}
	} else {
		for (const u of data.units)
			if (u.start)
				units.push({ id: u.id, grid: String(u.start).trim(), level: +u.level })
	}

	/* 1939：按「盟军先布置、轴心后布置」决定 entry 顺序，hex_engagement 用
	 * entry 判断原始攻守（后进入者为攻方）。 */
	if (grand_built) {
		const rank = { AP: 0, SU: 1, AX: 2 }
		units.sort((a, b) => {
			const sa = data.nations_by_code[(UNITS_BY_ID[a.id] || {}).nation] || {}
			const sb = data.nations_by_code[(UNITS_BY_ID[b.id] || {}).nation] || {}
			return (rank[sa.side] || 0) - (rank[sb.side] || 0)
		})
	}

	let entry_seq = 0
	for (const us of units)
		us.entry = ++entry_seq

	const control = {}
	if (grand_built) {
		Object.assign(control, grand_built.control)
	} else if (scenario === BARBAROSSA_SCENARIO) {
		for (const h of barbarossa.controlAX)
			control[h] = "AX"
		for (const h of barbarossa.controlSU)
			control[h] = "SU"
		/* 2026-11-15：巴巴罗萨的 controlAX/controlSU 只列了前线与东线占领区，
		 * 德国本土/苏联纵深未列出（control undefined）→ 柏林等城市不被视为
		 * 己方控制，导致德国增援没有合法入场格。这里把未列出的本土格补上。 */
		for (const h in (data.geography.cells || {})) {
			if (control[h] !== undefined)
				continue
			const c = data.geography.cells[h]
			if (!c || !c.nation)
				continue
			if (c.nation === "德国")
				control[h] = "AX"
			else if (c.nation === "苏联")
				control[h] = "SU"
		}
	} else {
		for (const h of AX_RANGE)
			control[h] = "AX"
		for (const h of SU_RANGE)
			control[h] = "SU"
	}
	const init_state = {
		seed,

		/* 确定性随机状态（2026-10-21）：由 seed 派生，之后所有骰点只改这个整数 */
		rng: seed_of(seed),

		log: initial_log(scenario),
		undo: [],
		units,
		active: roles[0],
		scenario,
		turn: 1,

		turn_side: roles[0],
		sel: null,

		push_sel: null,

		phase: "setup",

		hq_orders: {},

		shq_advance: null,
		shq_flex: {},

		sea_transport: null,
		sea_invasion: null,
		beachheads: [],

		hq_rail: null,

		revealed: {},

		control,
		control_prev: {},

		out_of_supply: {},

		pp: (() => {
			const p = {
				AX: (cfg.initialPP && typeof cfg.initialPP.AX === "number") ? cfg.initialPP.AX : INITIAL_PP.AX,
				SU: (cfg.initialPP && typeof cfg.initialPP.SU === "number") ? cfg.initialPP.SU : INITIAL_PP.SU,
			}
			if (cfg.initialPP && typeof cfg.initialPP.AP === "number")
				p.AP = cfg.initialPP.AP
			return p
		})(),
		date_start: cfg.startDate,
		date_first_idx: cfg.startIdx || 0,
		base_pp: cfg.basePP,
		initial_pp: cfg.initialPP,

		weather_east: "干燥",
		weather_west: "干燥",

		air_power: cfg.airPower || (east.config && east.config.airPower) || { AX: "DF", SU: "SF" },

		unrestorable: {},

		monthly_acted: [],

		restored: {},

		rebuilt_at: {},
		rebuild_sel: null,

		v_elim: false,
		v_eliminated: {},

		siege_lost: {},

		ss_restored: 0,

		supply_choice: null,

		battles: {},

		auto_battles: {},

		air_marks: [],
		air_sel: null,

		phase_start_engagements: [],

		edge_crossings: {},

		rail_steps: 0,

		retreats: {},
		retreat_pairs: {},
		battle_defender: {},
		battle_start: {},
		rearguard: {},

		retreat_eng: {},

		command_start_overflow: [],

		blitz_start_overflow: [],

		setup_pool: {},
	}

	/* 2026-10-11 用户定义（功能性更新）：巴巴罗萨的初设固定、不可调整——
	 * 开局跳过初设阶段，直接进入 1941年6月下半月首回合（turn=2 使
	 * assert_setup_phase / view 的初设分流自动失效）。 */
	if (scenario === BARBAROSSA_SCENARIO) {
		init_state.turn = 2
		init_state.date_idx = init_state.date_first_idx || 0
		begin_grand_turn(init_state)
	}
	/* 1939 全战役：初设固定、自动布置（约束性历史初设），开局即进入
	 * 1939年9月上半月的 AX 指挥阶段。turn=2 使 setup 分支失效。 */
	if (grand_built) {
		init_state.engine = "grand"
		init_state.playable = grand_built.playable
		init_state.control_default = "中立"
		init_state.control_freeze = true
		init_state.turn = 1
		init_state.date_idx = init_state.date_first_idx || 0
		/* 初始 PP 全在本土战线：AX/AP=WF，SU=EF；Allocation 初始为 0 */
		init_state.front_pp = {
			AX: { WF: init_state.pp.AX || 0, EF: 0, MF: 0, NF: 0 },
			AP: { WF: init_state.pp.AP || 0, EF: 0, MF: 0, NF: 0 },
			SU: { WF: 0, EF: init_state.pp.SU || 0, MF: 0, NF: 0 },
		}
		init_state.alloc = {
			AX: { EF: 0, MF: 0, NF: 0 },
			AP: { EF: 0, MF: 0, NF: 0 },
			SU: { EF: 0, MF: 0, NF: 0 },
		}
		/* 1939：只有 WF 激活；EF 待苏联参战、MF 待意大利参战 */
		init_state.front_active = { WF: true, EF: false, MF: false, NF: false }
		init_state.transfers = []
		init_state.events_done = {}
		init_state.flags = {}
		init_state.defeated = {}
		init_state.exploited = {}
		init_state.revolted = {}
		init_state.areas = {}
		init_state.area_original = {}
		/* 2026-11-11 用户裁定：瑞典铁矿（耶利瓦勒/厄斯特松德）**开局不属于轴心**，
		 * 须经 DE DS 与 20.83 瑞典顺从/加入后才计入（见 join_nation_side 的同步）。 */
		const AREA_START_NEUTRAL = new Set([ "耶利瓦勒", "厄斯特松德" ])
		for (const name in OFF_MAP_AREAS) {
			init_state.areas[name] = AREA_START_NEUTRAL.has(name)
				? "中立" : area_nation_side(name)
			init_state.area_original[name] = init_state.areas[name]
		}
		/* 15.61：盟军/苏军初始 BH 算子（Ready 可登陆，Prep 可在生产升级） */
		init_state.bh_counters = bh_init_counters()
		sync_bh_counts(init_state)
		init_state.nation_status = {}
		for (const h in init_state.control) {
			const c = (data.geography.cells || {})[h]
			if (!c || !c.nation)
				continue
			/* 2026-11-15：中东委任地不因「基地格视为英国控制」而变成参战国，
			 * 政治状态仍为中立（只有 DE ME / 被宣战才入阵营）。 */
			const _mnd = mandate_of_region(c.nation)
			if (_mnd && _mnd !== "巴勒斯坦")
				continue
			const st = init_state.control[h]
			if (st === "AX" || st === "AP" || st === "SU")
				init_state.nation_status[c.nation] = st
		}
		init_state.date_idx = init_state.date_first_idx || 0
		/* 剧本固定兵力（1939 波兰 OB 等） */
		for (const id in (grand1939.fixedLevels || {})) {
			const us = init_state.units.find(x => x.id === id)
			if (us)
				us.level = grand1939.fixedLevels[id]
		}
		/* 1939 固定初设格（21.315 / 用户指定） */
		for (const id in SETUP_FIXED_HEX) {
			const us = init_state.units.find(x => x.id === id)
			if (us)
				us.grid = SETUP_FIXED_HEX[id]
		}
		for (const id in BR_EGYPT_INIT) {
			const us = init_state.units.find(x => x.id === id)
			if (us)
				us.grid = BR_EGYPT_INIT[id]
		}
		for (const id in PO_SETUP_INIT) {
			const us = init_state.units.find(x => x.id === id)
			if (us)
				us.grid = PO_SETUP_INIT[id]
		}
		for (const id in FRENCH_FORT_INIT) {
			const us = init_state.units.find(x => x.id === id)
			if (us)
				us.grid = FRENCH_FORT_INIT[id]
		}
		for (const id in FRENCH_SETUP_INIT) {
			const us = init_state.units.find(x => x.id === id)
			if (us)
				us.grid = FRENCH_SETUP_INIT[id]
		}
		for (const id in GERMAN_SETUP_INIT) {
			const us = init_state.units.find(x => x.id === id)
			if (us)
				us.grid = GERMAN_SETUP_INIT[id]
		}
		for (const id in SU_SETUP_INIT) {
			const us = init_state.units.find(x => x.id === id)
			if (us)
				us.grid = SU_SETUP_INIT[id]
		}
		/* 1939：先进入初设阶段（盟军先初设），完成后再开始第一回合。 */
		init_state.phase = "setup"
		init_state.active = "Allied Powers"
		init_state.turn_side = null
		init_state.sel = null
		init_state.log.push("", ".h1 初设阶段", ">盟军先初设")
	}
	return init_state
}

exports.static_view = function (game) {
	return {}
}

exports.finish = function (state, result, message) {
	state.phase = "game_over"
	state.active = null
	state.turn_side = null
	state.sel = null
	state.push_sel = null
	state.rebuild_sel = null
	state.reinf_sel = null
	state.air_sel = null
	state.supply_choice = null
	state.resolve = null
	state.v_elim = false
	state.undo = []
	state.result = result
	state.victory = message
	state.log = (state.log || []).concat([ "", message ])
	return state
}

function assert_setup_phase(state, current) {
	if (!scenario_playable(state))
		throw new Error("Invalid action: 该剧本不支持此动作")
	if (state.turn !== 1)
		throw new Error("初设阶段已结束，不能再调动单位")
	if (state.active !== current)
		throw new Error("还没轮到 " + current + " 布置")
}

function hq_priority_over_garrison(cands) {
	// 0兵力同层并列时：卫戍必须排在 0兵力的HQ（含SHQ、THQ）之后承受损失
	if (cands.some(us => +us.level === 0 &&
		(UNITS_BY_ID[us.id].type === "HQ" || UNITS_BY_ID[us.id].type === "SHQ" ||
			UNITS_BY_ID[us.id].type === "THQ")))
		return cands.filter(us => !(+us.level === 0 && UNITS_BY_ID[us.id].type === "卫戍"))
	return cands
}

function loss_target_ids(state, rs) {

	if (rs.loser === "atk" && state.attack && state.attack.step === "push_done")
		return assault_loss_cands(state, rs).map(us => us.id)
	const loserSide = rs.loser === "def"
		? defender_side_at(state, rs.hex, atk_side(state)) : atk_side(state)
	let cands = state.units.filter(us => us.grid === rs.hex &&
		side_of_unit(UNITS_BY_ID[us.id]) === loserSide)
	if (air_assault_spares_forts(state, rs))
		cands = cands.filter(us => UNITS_BY_ID[us.id].type !== "要塞")
	if (!cands.length)
		return []
	const maxLevel = Math.max(...cands.map(us => us.level))
	return hq_priority_over_garrison(cands.filter(us => +us.level === maxLevel)).map(us => us.id)
}

/* 14.41：空降突击要塞时「对 Fort 单位无效」——要塞单位不承受该次
 * 空降突击造成的损失。 */
function air_assault_spares_forts(state, rs) {
	if (!rs || rs.loser !== "def")
		return false
	if ((state.battles || {})[rs.hex] !== "assault")
		return false
	if (!is_fortress_hex(rs.hex))
		return false
	return state.units.some(x => x.grid === rs.hex && x.airdrop_unit)
}

function loss_can_confirm(state, rs) {
	return rs.taken >= rs.total || loss_target_ids(state, rs).length === 0
}

function push_cands(state, rs) {
	const atkSide = atk_side(state)
	const pus = state.units.filter(us => us.grid === rs.hex &&
		side_of_unit(UNITS_BY_ID[us.id]) === atkSide)
	if (!pus.length)
		return []
	const minLevel = Math.min(...pus.map(us => us.level))
	return pus.filter(us => +us.level === minLevel)
}

function assault_loss_cands(state, rs) {
	const atkSide = atk_side(state)
	const inHex = state.units.filter(us => us.grid === rs.hex &&
		side_of_unit(UNITS_BY_ID[us.id]) === atkSide)
	if (inHex.length) {
		const maxLevel = Math.max(...inHex.map(us => us.level))
		return hq_priority_over_garrison(inHex.filter(us => +us.level === maxLevel))
	}
	const pushed = state.units.filter(us => (rs.push.ids || []).includes(us.id) &&
		on_map(us.grid))
	if (!pushed.length)
		return []
	const maxLevel = Math.max(...pushed.map(us => us.level))
	return hq_priority_over_garrison(pushed.filter(us => us.level === maxLevel))
}

exports.action = function (state, current, action, arg) {
	RUNTIME_STATE = state
	/* 每次行动重新计算铁路网（缓存只在单次 action/view 内有效） */
	state._rail_net_cache = {}

	/* 1939 双人/单人模式：把玩家角色映射成当前行动席位，后续所有
	 * 「state.active === current」与 SIDE_OF_ROLE[current] 判断保持原样。 */
	current = grand_current_seat(state, current)

	if (action === "select_unit") {
		const us = state.units.find(x => x.id === String(arg))
		const u = us && UNITS_BY_ID[us.id]
		/* 增援部署与其他选中互斥（2026-10-10）：选中普通单位即取消待部署选中 */
		if (state.reinf_sel)
			state.reinf_sel = null
		if (state.phase === "setup") {
			assert_setup_phase(state, current)

			const reinf = pending_reinforcements(state, SIDE_OF_ROLE[current])
			if (!us || !u || (!on_map(us.grid) && !area_of_grid(us.grid) && !reinf.includes(us.id)))
				throw new Error("Invalid action: 不能选中该单位")
			if (side_of_unit(u) !== SIDE_OF_ROLE[current])
				throw new Error("Invalid action: 只能选中己方单位")

			const was_same = state.sel === us.id
			if (was_same) {

				state.sel = null
				return state
			}

			state.sel = null
			state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
			state.sel = us.id
			return state
		}
		if (state.phase === "command") {

			if (!scenario_playable(state))
				throw new Error("Invalid action: 该剧本不支持此动作")
			if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
				throw new Error("还没轮到" + side_label(action_side(state)))
			throw new Error("Invalid action: 请点击 HQ 弹出命令菜单")
		}
		if (state.phase === "movement" || state.phase === "blitz_move") {
			if (!scenario_playable(state))
				throw new Error("Invalid action: 该剧本不支持此动作")
			if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
				throw new Error("还没轮到" + side_label(action_side(state)) + "移动单位")
			if (!us || !u || (!on_map(us.grid) && !area_of_grid(us.grid)))
				throw new Error("Invalid action: 不能选中该单位")
			if (side_of_unit(u) !== action_side(state))
				throw new Error("Invalid action: 只能选中己方单位")

			/* 非 HQ 单位：再点一次已选中的单位 = 取消选中 */
			if (state.sel === us.id && u.type !== "HQ" && u.type !== "SHQ") {
				state.sel = null
				if (state.shq_advance && state.shq_advance.unit === us.id)
					state.shq_advance.unit = null
				return state
			}

			/* 9.2：战略运输（铁路/海运）与普通移动不能混用 */
			if (us.rail_loaded)
				throw new Error("9.2：铁路运输单位本回合不能再进行普通移动")

			if (state.shq_advance) {
				const rail_mode = state.shq_advance.mode === "rail"
				const road_mode = state.shq_advance.mode === "road"
				if (road_mode) {
					if (grand_front_of_hex(us.grid) !== "MF")
						throw new Error("21.352：战略道路移动只能由 MF 内的单位执行")
					if (us.mf_road_used)
						throw new Error("21.352：该单位本回合已进行过一次战略道路移动")
					if (!is_advance_target(state, us))
						throw new Error("Invalid action: 该单位不能移动（不可用高级指挥移动）")
				} else {
					const ok_target = rail_mode
						? is_rail_target(state, action_side(state), us)
						: is_advance_target(state, us)
					if (!ok_target)
						throw new Error(rail_mode
							? "Invalid action: 该单位不能铁路运输（不在铁路网中或已移动）"
							: "Invalid action: 该单位不能移动（不可用高级指挥移动）")
					/* 5.72：盟军 SHQ 不能指挥非同国籍的大国单位（如英军 SHQ 指挥法军） */
					const advHq = state.units.find(x => x.id === state.shq_advance.shq)
					if (advHq && !allied_shq_can_command_unit(state, advHq, us))
						throw new Error("5.72：该 SHQ 不能指挥此国部队")
				}

				if (state.sel === us.id) {
					state.sel = null
					state.shq_advance.unit = null
					return state
				}
				state.sel = null
				state.shq_advance.unit = null
				state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
				state.sel = us.id
				state.shq_advance.unit = us.id
				/* 21.352：一次 Supreme Move 使单位沿道路双倍移动（无视天气）。 */
				if (road_mode && !us.mf_road_move) {
					us.mf_road_move = true
					us.moves_left = mf_road_mp(state, us)
				}

				if (state.shq_advance.mode === "rail")
					state.rail_steps = 0
				return state
			}
			/* 2026-10-11 空降模式：只能点选与空降 HQ 同格的未移动伞兵；
			 * 再点一次已选中的伞兵则退出空降模式（取消）。空降移动不依赖
			 * 指挥范围，故跳过常规移动的各项前提。 */
			if (state.airdrop_mode) {
				const am = state.airdrop_mode
				if (us.grid !== am.src || u.type !== "伞兵" ||
					side_of_unit(u) !== action_side(state) ||
					us.moved || (us.moves_left || 0) <= 0)
					throw new Error("空降模式下只能点选与空降HQ同格的未移动伞兵")
				if (state.sel === us.id) {
					state.sel = null
					state.airdrop_mode = null
					return state
				}
				state.sel = null
				state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
				state.sel = us.id
				return state
			}
			const selArea = area_of_grid(us.grid)
			if (!unit_in_command(state, us) &&
				!(selArea && area_command_set(state, action_side(state)).has(selArea)))
				throw new Error("Invalid action: 该单位不在指挥范围内")

			/* 卫戍单位不能普通移动，但可以通过高级指挥（含海上运输模式）移动 */
			if (is_garrison(us) && !state.shq_advance && !state.sea_cmd)
				throw new Error("卫戍单位只能通过高级指挥移动")

			if (is_active_hq(state, us))
				throw new Error("活跃HQ不能移动")
			if (us.moved)
				throw new Error("该单位本移动阶段已移动过")
			if ((us.moves_left || 0) <= 0)
				throw new Error("该单位没有剩余移动力")

			if (state.sel === us.id) {
				state.sel = null
				return state
			}
			state.sel = null
			state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
			state.sel = us.id
			return state
		}

		if (state.phase === "hq_move" || state.phase === "blitz_hq_move") {
			if (!scenario_playable(state))
				throw new Error("Invalid action: 该剧本不支持此动作")
			if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
				throw new Error("还没轮到" + side_label(action_side(state)) + "移动 HQ/SHQ")
			if (!us || !u || !on_map(us.grid))
				throw new Error("Invalid action: 不能选中该单位")
			if (side_of_unit(u) !== action_side(state))
				throw new Error("Invalid action: 只能选中己方单位")
			if (!is_active_hq(state, us))
				throw new Error("Invalid action: 本环节只能移动活跃的 HQ/SHQ")
			if (!hq_can_move_in_active_hq_phase(state, us))
				throw new Error(state.phase === "blitz_hq_move"
					? "Invalid action: 常规激活的 HQ 在本环节不能移动"
					: "Invalid action: 闪击激活的 HQ 在本环节不能移动")
			if (us.moved)
				throw new Error("该 HQ/SHQ 本环节已移动过")
			if ((us.moves_left || 0) <= 0)
				throw new Error("该 HQ/SHQ 没有剩余移动力")
			if (state.sel === us.id) {
				state.sel = null
				state.hq_rail = null
				return state
			}
			state.sel = null
			state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
			state.sel = us.id
			return state
		}
		if (state.phase === "alliance_deploy") {
			if (state.active !== current ||
				SIDE_OF_ROLE[current] !== action_side(state))
				throw new Error("还没轮到" +
					side_label(action_side(state)) + "调整新参战国部署")
			if (!us || !alliance_unit_ok(state, us))
				throw new Error("只能选中本方本次新参战国的部队")
			state.sel = state.sel === us.id ? null : us.id
			return state
		}
		if (state.phase === "soviet_reserve_deploy") {
			if (state.active !== current || action_side(state) !== "SU")
				throw new Error("还没轮到苏联玩家调整预备队")
			if (!us || soviet_reserve_unit_ids(state)
				.indexOf(String(us.id)) === -1)
				throw new Error("只能选中本次到场的苏联预备队")
			state.sel = state.sel === us.id ? null : us.id
			return state
		}
		/* 11.84：生产阶段先点选单位（随后出现单个「解散」按钮） */
		if (state.phase === "production") {
			if (!us || disband_candidates(state, action_side(state))
				.indexOf(String(us.id)) === -1)
				throw new Error("只能选中在场的己方单位进行自愿解散")
			state.sel = state.sel === us.id ? null : us.id
			return state
		}
		throw new Error("Invalid action: 当前阶段不能选中单位")
	}

	if (action === "move") {
		const grid = String(arg)
		const us = state.sel && state.units.find(x => x.id === state.sel)
		const u = us && UNITS_BY_ID[us.id]
		/* 兼容旧客户端：16.52 子阶段的目标点击可能仍发 "move"。 */
		if (state.phase === "alliance_deploy") {
			if (state.active !== current ||
				SIDE_OF_ROLE[current] !== action_side(state))
				throw new Error("还没轮到" +
					side_label(action_side(state)) + "调整新参战国部署")
			if (!us)
				throw new Error("请先选中要调整的新参战国部队")
			alliance_move(state, us.id, grid)
			return state
		}
		if (state.phase === "soviet_reserve_deploy") {
			if (state.active !== current || action_side(state) !== "SU")
				throw new Error("还没轮到苏联玩家调整预备队")
			if (!us)
				throw new Error("请先选中要调整的苏联预备队")
			soviet_reserve_move(state, us.id, grid)
			return state
		}
		if (state.phase === "setup") {
			assert_setup_phase(state, current)
			if (!us || !u)
				throw new Error("Invalid action: 未选中可移动的单位")
			if (grid === DANZIG_HEX)
				throw new Error("但泽（1124）为非军事化自由市，初设不能进入")
			const pending = pending_reinforcements(state, SIDE_OF_ROLE[current])
			const isReinf = is_setup_reinf(state, us) || pending.includes(us.id)
			if (!on_map(us.grid) && !area_of_grid(us.grid) && !isReinf)
				throw new Error("Invalid action: 未选中可移动的单位")
			const targets = isReinf ? reinf_deploy_targets(state, SIDE_OF_ROLE[current], u) : setup_grids_for(state, u)
			if (!targets.includes(grid))
				throw new Error("Invalid action: 该单位不能放置到目标格")
			if (grid === us.grid)
				throw new Error("Invalid action: 单位已在该格")

			us.grid = grid
			state.sel = null
			return state
		}
		if (state.phase === "command") {

			if (!scenario_playable(state))
				throw new Error("Invalid action: 该剧本不支持此动作")
			if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
				throw new Error("还没轮到" + side_label(action_side(state)))
			if (!us || !u || !on_map(us.grid))
				throw new Error("Invalid action: 未选中可移动的单位")
			if (side_of_unit(u) !== action_side(state))
				throw new Error("Invalid action: 只能移动己方单位")
			if (u.type !== "HQ" && u.type !== "SHQ")
				throw new Error("Invalid action: 只有活跃HQ可在指挥阶段移动")
			if (!state.hq_orders[us.id])
				throw new Error("Invalid action: 该 HQ 尚未下达命令")
			if (us.cmd_moved)
				throw new Error("该 HQ 本指挥阶段已部署过")
			if (!hex_neighbors(us.grid).includes(grid))
				throw new Error("Invalid action: 目标格不相邻")
			if (edge_has(us.grid, grid, "不可通过格边") ||
				(!danzig_corridor(us.grid, grid, state) &&
					edge_has(us.grid, grid, "海洋/湖泊") && !edge_is_strait(us.grid, grid)))
				throw new Error("Invalid action: 不能越过该格边")
			if (!playable_has(state, grid))
				throw new Error("Invalid action: 目标格超出可玩区域")
				if (!may_enter_hex(state, action_side(state), grid))
					throw new Error("Invalid action: 不能进入中立或未参战国家领土")

			if (state.units.some(x => x.grid === grid &&
				side_of_unit(UNITS_BY_ID[x.id]) !== action_side(state)))
				throw new Error("Invalid action: HQ/SHQ 不能进入有敌方单位的格子")

			const _ctrl = (state.control || {})[grid]
			if (_ctrl !== action_side(state))
				throw new Error("Invalid action: 只能部署到己方控制的格子（当前：" +
					(_ctrl || "无") + "）")

			const _cmd_start_engaged = is_engagement_hex(state, us.grid)
			const _cmd_target_engaged = is_engagement_hex(state, grid)
			const _cmd_disengage = _cmd_start_engaged && !_cmd_target_engaged
			const _cmd_from = us.grid
			const _cmd_friends = state.units.filter(x => x.grid === _cmd_from &&
				side_of_unit(UNITS_BY_ID[x.id]) === action_side(state)).length
			const _cmd_is_hq = u.type === "HQ" || u.type === "SHQ"
			const _cmd_retreat = _cmd_disengage && !_cmd_is_hq && _cmd_friends === 1
			const _cmd_retreat_eng = _cmd_retreat ? hex_engagement(state, _cmd_from) : null

			if (_cmd_retreat) {
				state.retreats = { ...(state.retreats || {}), [_cmd_from]: true }
				state.retreat_pairs = { ...(state.retreat_pairs || {}), [us.id]: _cmd_from }
				state.retreat_eng = {
					...(state.retreat_eng || {}),
					[_cmd_from]: _cmd_retreat_eng ? _cmd_retreat_eng.defender : null,
				}
				us.retreat = true
				/* 6.51/6.52：后卫先承受追击，再完成撤离移动 */
				resolve_pursuit(state)
				if (!on_map(us.grid)) {
					state.sel = null
					return state
				}
			}

			us.grid = grid
			us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
			us.cmd_moved = true
			if (_cmd_retreat)
				us.retreat = false
			const ord = state.hq_orders[us.id]
			write_hq_log(state, us, ord.kind, ord.lv, us.grid)
			state.sel = null
			return state
		}
		if (state.phase === "movement" || state.phase === "blitz_move") {
			if (!scenario_playable(state))
				throw new Error("Invalid action: 该剧本不支持此动作")
			if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
				throw new Error("还没轮到" + side_label(action_side(state)) + "移动单位")

			if (state.shq_advance && state.shq_advance.mode === "rail")
				throw new Error("Invalid action: 铁路运输模式下请点击铁路网目标格")
			if (!us || !u || !on_map(us.grid))
				throw new Error("Invalid action: 未选中可移动的单位")
			if (side_of_unit(u) !== action_side(state))
				throw new Error("Invalid action: 只能移动己方单位")
			/* 16.84/16.73：志愿军只能在国土（16.84 可含相邻格）内活动 */
			if (!volunteer_may_enter(state, us, grid))
				throw new Error("16.84/16.73：志愿军只能在国土（及相邻格）内活动")
			if (is_grand(state) && GAME_IMMOBILE_IDS.has(String(us.id)))
				throw new Error("21.315：该卫戍单位在游戏中不可移动")

			/* 21.353：MF 内离开道路移动——速度 −1；静态单位（卫戍）
			 * 不得离开道路。道路 = 道路格边或铁路格边（21.352）。 */
			const mf_start = grand_front_of_hex(us.grid) === "MF"
			const mf_on_road = mf_road_edge(us.grid, grid)
			if (mf_start && !us.mf_road_move && !mf_on_road && u.type === "卫戍")
				throw new Error("21.353：静态单位在 MF 不能离开道路")

			/* 9.2：战略运输（铁路/海运）与普通移动不能混用 */
			if (us.rail_loaded)
				throw new Error("9.2：铁路运输单位本回合不能再进行普通移动")

			/* 21.315/21.353：卫戍（静态）单位只能通过高级指挥移动；MF 内
			 * 还须沿道路移动（见下方 21.353）。 */
			if (is_garrison(us) &&
				!(state.shq_advance && state.shq_advance.unit === us.id))
				throw new Error("Invalid action: 卫戍单位只能通过高级指挥移动")
			/* 14.3：散布中的伞兵不能移动（含闪击阶段） */
			if (us.airdrop_unit)
				throw new Error("14.3：散布中的伞兵不能移动")
			/* 15.56：散布中的登陆部队在闪击阶段不能移动 */
			if (us.invasion_unit && state.phase === "blitz_move")
				throw new Error("15.56：散布中的登陆部队在闪击阶段不能移动")

			if (!hex_neighbors(us.grid).includes(grid))
				throw new Error("Invalid action: 目标格不相邻")
			const _strait = edge_is_strait(us.grid, grid)
			const _danzig = danzig_corridor(us.grid, grid, state)
			if ((!_strait && !_danzig && edge_has(us.grid, grid, "海洋/湖泊")) ||
				edge_has(us.grid, grid, "不可通过格边"))
				throw new Error("Invalid action: 不能越过该格边")
			if (!playable_has(state, grid))
				throw new Error("Invalid action: 目标格超出可玩区域")
				if (!may_enter_hex(state, action_side(state), grid))
					throw new Error("Invalid action: 不能进入中立或未参战国家领土")

			const _restr = unit_move_range(state, u, us)
			if (_restr && !_restr.has(grid))
				throw new Error("Invalid action: 目标格超出该国单位的限制范围")
			if (front_prohibited(u, grand_front_of_hex(grid)))
				throw new Error("该兵种不能进入 MF/NF")
			if (u.nation === "GE" && (data.geography.cells[grid] || {}).nation === "埃及" &&
				!afrika_hq_on_map(state))
				throw new Error("Afrika HQ 到达前，德军不能进入埃及")
			if (occupation_blocked(state, u, grid))
				throw new Error("Occupation Limit：该国已有 4 个外国轴心单位")
			if (_strait && (us.moved_steps || 0) > 0)
				throw new Error("Invalid action: 只能在移动的第一步跨过海峡")

			const target_enemy = state.units.some(x => x.grid === grid &&
				side_of_unit(UNITS_BY_ID[x.id]) !== action_side(state))
			if ((u.type === "HQ" || u.type === "SHQ") && target_enemy)
				throw new Error("Invalid action: HQ/SHQ 不能进入有敌方单位的格子")
			/* 21.352：战略道路移动——只能沿道路、全程友好领土、不能接战。 */
			if (us.mf_road_move) {
				if (!mf_road_edge(us.grid, grid))
					throw new Error("21.352：战略道路移动只能沿道路（含铁路线）移动")
				if (!mf_road_friendly(state, action_side(state), grid))
					throw new Error("21.352：战略道路移动全程必须在友好领土内")
				if (target_enemy)
					throw new Error("21.352：战略道路移动不能接战")
			}

			const was_first_step = (us.moved_steps || 0) === 0
			const start_engaged = engagements_at_start(state).has(us.phase_start)
			const is_engage = target_enemy
			const is_disengage = was_first_step && start_engaged &&
				us.grid === us.phase_start && !target_enemy

			if (is_retreat_locked(state, grid))
				throw new Error("Invalid action: 该格已有撤退标记，本移动阶段不能移入")
			if (start_engaged && is_engage)
				throw new Error("Invalid action: 起始于交战格的单位不能向有敌方单位的格子移动")

			if (is_disengage) {
				/* 16.732：铁托可退入南斯拉夫境内无单位山地格，无视轴心 ZOC */
				const tito_retreat = tito_mountain_retreat(state, us, grid)
				if (!tito_retreat && (state.control || {})[grid] !== action_side(state))
					throw new Error("Invalid action: 脱战第一步只能移向己方控制的格子（当前：" +
						(((state.control || {})[grid]) || "无") + "）")
				if (is_engagement_hex(state, grid))
					throw new Error("Invalid action: 脱战第一步不能移向交战格")
			}

			const step_is_edgecross = is_engage || is_disengage
			if (step_is_edgecross && edge_engage_full(state, us.grid, grid))
				throw new Error("Invalid action: 该格边本阶段的接战/脱战额度已用尽")

			const retreat_from = us.grid
			const friends_here = state.units.filter(x => x.grid === retreat_from &&
				side_of_unit(UNITS_BY_ID[x.id]) === action_side(state)).length
			/* 6.51：不预先指定后卫；离开战斗格的最后一个单位即后卫。 */
			const is_retreat = is_disengage && friends_here === 1
			const retreat_eng = is_retreat ? hex_engagement(state, retreat_from) : null
			/* 21.352：战略道路移动不能撤退（可用于脱战）。 */
			if (us.mf_road_move && is_retreat)
				throw new Error("21.352：战略道路移动不能撤退")

			if (is_retreat) {
				state.retreats = { ...(state.retreats || {}), [retreat_from]: true }
				state.retreat_pairs = { ...(state.retreat_pairs || {}), [us.id]: retreat_from }
				state.retreat_eng = {
					...(state.retreat_eng || {}),
					[retreat_from]: retreat_eng ? retreat_eng.defender : null,
				}
				us.retreat = true
				resolve_pursuit(state)
				if (!on_map(us.grid)) {
					state.sel = null
					return state
				}
			}

			const crossed_strait = edge_is_strait(us.grid, grid)
			const crossed_from = us.grid
			us.moves_left = (us.moves_left || 0) - 1
			us.moved_steps = (us.moved_steps || 0) + 1
			/* 21.353：本次移动只要有一段离开道路，速度 −1（每次移动仅一次） */
			if (mf_start && !us.mf_road_move && !mf_on_road && !us.mf_offroad_penalty) {
				us.mf_offroad_penalty = true
				us.moves_left = Math.max(0, (us.moves_left || 0) - 1)
			}
			us.grid = grid
			maybe_acclimatize(state, us, crossed_from, grid)
			us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
			if (is_retreat)
				us.retreat = false

			if (is_disengage && state.revealed && state.revealed[us.id])
				delete state.revealed[us.id]

			if (step_is_edgecross)
				state.edge_crossings = {
					...(state.edge_crossings || {}),
					[edge_key(crossed_from, grid)]:
						((state.edge_crossings || {})[edge_key(crossed_from, grid)] || 0) + 1,
				}

			/* #4（仅 MF）：沿道路移动与道路战略移动均无视地形修正 */
			const road_ignores_terrain = mf_start && (us.mf_road_move || mf_on_road)
			if (!road_ignores_terrain && terrain_stops_unit(state, us, grid))
				us.moves_left = 0
			if (crossed_strait && was_first_step)
				us.moves_left = 0
			const entered_enemy = state.units.some(x => x.grid === grid &&
				side_of_unit(UNITS_BY_ID[x.id]) !== action_side(state))

			if (entered_enemy)
				us.engage_from = crossed_from

			if (entered_enemy && is_engagement_hex(state, grid) &&
				!engagements_at_start(state).has(grid)) {
				const via_river_or_strait = edge_has(crossed_from, grid, "河流") ||
					edge_is_strait(crossed_from, grid)
				const prev_type = (state.battles || {})[grid]
				/* 2026-10-11 用户定义：跨河突击被压制（目标格降雪 / 巴巴罗萨
				 * 第1回合AX移动阶段）时，本应放置的突击标记改放战斗标记 */
				const new_type = (!via_river_or_strait ||
					cross_river_assault_suppressed(state, grid))
					? "battle" : "assault"

				const placed_type = prev_type === "battle" ? "battle" : new_type
				state.battles = {
					...(state.battles || {}),
					[grid]: placed_type,
				}
				set_battle_original(state, grid)
				state.auto_battles = { ...(state.auto_battles || {}), [grid]: true }
			}
			if (us.moves_left <= 0 || entered_enemy) {

				const was_advance = state.shq_advance && state.shq_advance.unit === us.id
				if (us.mf_road_move) {
					us.mf_road_move = false
					us.mf_road_used = true
				}
				us.moved = true
				state.sel = null
				if (was_advance && spend_shq_cmd_n(state, shq_move_cost(state, us)))
					state.shq_advance = null
				else if (was_advance && state.shq_advance &&
					state.shq_advance.mode === "road")
					state.shq_advance.mode = "move"
			}
			return state
		}

		if (state.phase === "hq_move" || state.phase === "blitz_hq_move") {
			if (!scenario_playable(state))
				throw new Error("Invalid action: 该剧本不支持此动作")
			if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
				throw new Error("还没轮到" + side_label(action_side(state)) + "移动 HQ/SHQ")
			const hq_rail = state.hq_rail && state.hq_rail.unit === us.id
			if (hq_rail)
				throw new Error("Invalid action: 铁路运输模式下请点击铁路网目标格")
			if (!us || !u || !on_map(us.grid))
				throw new Error("Invalid action: 未选中可移动的单位")
			if (side_of_unit(u) !== action_side(state))
				throw new Error("Invalid action: 只能移动己方单位")

			if (!is_active_hq(state, us))
				throw new Error("Invalid action: 本环节只能移动活跃的 HQ/SHQ")
			if (!hq_can_move_in_active_hq_phase(state, us))
				throw new Error(state.phase === "blitz_hq_move"
					? "Invalid action: 常规激活的 HQ 在本环节不能移动"
					: "Invalid action: 闪击激活的 HQ 在本环节不能移动")
			if (us.moved)
				throw new Error("该 HQ/SHQ 本环节已移动过")
			if ((us.moves_left || 0) <= 0)
				throw new Error("该 HQ/SHQ 没有剩余移动力")
			if (!hex_neighbors(us.grid).includes(grid))
				throw new Error("Invalid action: 目标格不相邻")
			const _st = edge_is_strait(us.grid, grid)
			if ((!_st && !danzig_corridor(us.grid, grid, state) &&
				edge_has(us.grid, grid, "海洋/湖泊")) ||
				edge_has(us.grid, grid, "不可通过格边"))
				throw new Error("Invalid action: 不能越过该格边")
			if (!playable_has(state, grid))
				throw new Error("Invalid action: 目标格超出可玩区域")
				if (!may_enter_hex(state, action_side(state), grid))
					throw new Error("Invalid action: 不能进入中立或未参战国家领土")
			if (_st && (us.moved_steps || 0) > 0)
				throw new Error("Invalid action: 只能在移动的第一步跨过海峡")

			if (is_retreat_locked(state, grid))
				throw new Error("Invalid action: 该格已有撤退标记，本移动阶段不能移入")

			const hq_enemy = state.units.some(x => x.grid === grid &&
				side_of_unit(UNITS_BY_ID[x.id]) !== action_side(state))
			if (hq_enemy)
				throw new Error("Invalid action: HQ/SHQ 不能进入有敌方单位的格子")

			const hq_first_step = (us.moved_steps || 0) === 0
			const hq_start_engaged = engagements_at_start(state).has(us.phase_start)
			const hq_is_disengage = hq_first_step && hq_start_engaged &&
				us.grid === us.phase_start
			if (hq_is_disengage) {
				if ((state.control || {})[grid] !== action_side(state))
					throw new Error("Invalid action: 脱战第一步只能移向己方控制的格子（当前：" +
						(((state.control || {})[grid]) || "无") + "）")
				if (is_engagement_hex(state, grid))
					throw new Error("Invalid action: 脱战第一步不能移向交战格")
				if (edge_engage_full(state, us.grid, grid))
					throw new Error("Invalid action: 该格边本阶段的接战/脱战额度已用尽")
			}
			const hq_is_retreat = hq_is_disengage && !state.units.some(x =>
				x.id !== us.id && x.grid === us.grid &&
				side_of_unit(UNITS_BY_ID[x.id]) === action_side(state))
			const hq_retreat_from = hq_is_retreat ? us.grid : null
			const hq_strait = edge_is_strait(us.grid, grid)
			const hq_crossed_from = us.grid
			us.moves_left = (us.moves_left || 0) - 1
			us.moved_steps = (us.moved_steps || 0) + 1
			/* 21.353：MF 内 HQ/SHQ 离开道路移动同样速度 −1（每次移动仅一次） */
			if (grand_front_of_hex(hq_crossed_from) === "MF" &&
				!mf_road_edge(hq_crossed_from, grid) && !us.mf_offroad_penalty) {
				us.mf_offroad_penalty = true
				us.moves_left = Math.max(0, (us.moves_left || 0) - 1)
			}
			us.grid = grid
			us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1

			if (hq_is_disengage)
				state.edge_crossings = {
					...(state.edge_crossings || {}),
					[edge_key(hq_crossed_from, grid)]:
						((state.edge_crossings || {})[edge_key(hq_crossed_from, grid)] || 0) + 1,
				}

			if (hq_is_retreat) {
				state.retreats = { ...(state.retreats || {}), [hq_retreat_from]: true }
				state.retreat_pairs = {
					...(state.retreat_pairs || {}),
					[us.id]: hq_retreat_from,
				}
				us.retreat = true
			}

			if (terrain_stops_unit(state, us, grid))
				us.moves_left = 0
			if (hq_strait && us.moved_steps === 1)
				us.moves_left = 0
			if ((us.moves_left || 0) <= 0) {
				us.moved = true
				state.sel = null

				end_hq_activation(state, us)
			}
			return state
		}
		throw new Error("Invalid action: 当前阶段不能移动单位")
	}

	if (action === "reduce_level") {
		if (state.phase === "alliance_deploy") {
			if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
				throw new Error("还没轮到" + side_label(action_side(state)) +
					"调整新参战国部署")
			if (!state.sel)
				throw new Error("请先选中要调整的新参战国部队")
			alliance_reduce_unit(state, state.sel)
			return state
		}
		if (state.phase !== "setup")
			throw new Error("Invalid action: 当前不是初设阶段")
		assert_setup_phase(state, current)
		const us = state.sel && state.units.find(x => x.id === state.sel)
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u || !on_map(us.grid))
			throw new Error("Invalid action: 请先选中一个己方单位")
		if (side_of_unit(u) !== SIDE_OF_ROLE[current])
			throw new Error("Invalid action: 只能调整己方单位兵力")
		if (is_grand(state) && SETUP_FIXED_HEX[us.id])
			throw new Error("该单位初设格固定，不能调整")
		if (state.engine === "grand" && is_grand_scenario(state.scenario))
			throw new Error("1939 初设兵力按 OB 固定，不能调整")
		if (!unit_pool(us))
			throw new Error("Invalid action: 该单位没有兵力池")
		if (us.level <= u.level_min)
			throw new Error("该单位兵力已为最低")

		us.level = +us.level - 1
		const pool = setup_pool_of(state, SIDE_OF_ROLE[current])
		const g = unit_pool(us)
		pool[g] = (pool[g] || 0) + 1
		return state
	}

	if (action === "increase_level") {
		if (state.phase === "alliance_deploy") {
			if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
				throw new Error("还没轮到" + side_label(action_side(state)) +
					"调整新参战国部署")
			if (!state.sel)
				throw new Error("请先选中要调整的新参战国部队")
			alliance_restore_unit(state, state.sel)
			return state
		}
		if (state.phase !== "setup")
			throw new Error("Invalid action: 当前不是初设阶段")
		assert_setup_phase(state, current)
		const us = state.sel && state.units.find(x => x.id === state.sel)
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u || !on_map(us.grid))
			throw new Error("Invalid action: 请先选中一个己方单位")
		if (side_of_unit(u) !== SIDE_OF_ROLE[current])
			throw new Error("Invalid action: 只能调整己方单位兵力")
		if (is_grand(state) && SETUP_FIXED_HEX[us.id])
			throw new Error("该单位初设格固定，不能调整")
		if (state.engine === "grand" && is_grand_scenario(state.scenario))
			throw new Error("1939 初设兵力按 OB 固定，不能调整")
		if (!unit_pool(us))
			throw new Error("Invalid action: 该单位没有兵力池")
		if (us.level >= u.level_max)
			throw new Error("该单位兵力已满")
		const pool = setup_pool_of(state, SIDE_OF_ROLE[current])
		const g = unit_pool(us)
		if (!(pool[g] > 0))
			throw new Error("没有可用的" + pool_label(g))

		us.level = +us.level + 1
		pool[g] -= 1
		if (pool[g] <= 0)
			delete pool[g]
		return state
	}

	if (action === "end_setup") {
		assert_setup_phase(state, current)
		const st = setup_status(state, SIDE_OF_ROLE[current])
		if (!st.ok) {
			const issues = st.rule_issues || []
			if (issues.length)
				throw new Error("初设不符合规则：\n- " + issues.join("\n- ") +
					"\n请确认后继续调整部署，直至满足要求。")
			throw new Error("初设尚未完成：" + st.reason)
		}
		const issues = setup_rule_issues(state, SIDE_OF_ROLE[current])
		if (issues.length)
			throw new Error("初设不符合规则：\n- " + issues.join("\n- ") +
				"\n请确认后继续调整部署，直至满足要求。")

		if (SIDE_OF_ROLE[current] === "SU")
			for (const us of state.units)
				if (us.grid === "0533" && side_of_unit(UNITS_BY_ID[us.id]) === "SU")
					state.revealed[us.id] = true
		const roles = state.engine === "grand" ?
			[ "Allied Powers", "Axis Powers", "Soviet Union" ] :
			scenario_roles(state.scenario)
		const i = roles.indexOf(current)

		state.log.push(side_label(SIDE_OF_ROLE[current]) + "完成初设")
		state.active = roles[(i + 1) % roles.length]
		state.sel = null
		state.undo = []
		if (i === roles.length - 1) {
			state.turn++

			state.date_idx = state.date_first_idx || 0
			begin_grand_turn(state)
		}
		return state
	}

	/* 16.72 Armistice：每局一次，盟军可提议法国停战、轴心可提议芬兰停战；
	 * 对方必须立即接受或拒绝（16.721：接受后提议方在停战国境内的部队撤出，
	 * 无法撤离者被消灭）。 */
	if (action === "offer_armistice") {
		if (state.phase !== "diplomacy")
			throw new Error("当前不是外交/政治阶段")
		if (state.active !== current)
			throw new Error("还没轮到" + current + "提议停战")
		const side = SIDE_OF_ROLE[current]
		const nation = String(arg)
		const expect = nation === "法国" ? "AP" : nation === "芬兰" ? "AX" : null
		if (!expect)
			throw new Error("Invalid action: 只能提议法国或芬兰停战")
		if (side !== expect)
			throw new Error(side === "AP" ? "只有盟军可以提议法国停战" : "只有轴心可以提议芬兰停战")
		if (state.defeated && state.defeated[nation])
			throw new Error("该国已战败")
		/* 20.44/20.46：法国停战只能在法国士气崩溃后（或 Solidarity 强制）提出 */
		if (nation === "法国" &&
			!(state.demoralized && state.demoralized["法国"]) &&
			!(state.flags && state.flags.armistice_forced))
			throw new Error("20.44：法国尚未士气崩溃，不能提议停战")
		state.armistice_used = state.armistice_used || {}
		if (state.armistice_used[nation])
			throw new Error("16.72：停战提议每局只能使用一次")
		if (state.armistice && state.armistice.status === "pending")
			throw new Error("已有待答复的停战提议")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		state.armistice_used[nation] = true
		if (state.flags && state.flags.armistice_forced)
			state.flags.armistice_forced = false
		state.armistice = {
			nation, offerer: side,
			responder: nation === "法国" ? "AX" : "SU",
			status: "pending",
		}
		/* 交给对方立即答复（同 16.6 外交确认流程） */
		state.armistice_return = current
		state.active = nation === "法国" ? "Axis Powers" : "Soviet Union"
		state.log.push(">" + side_label(side) + " 提议" + nation + "停战（16.72），等待答复")
		return state
	}

	if (action === "armistice_accept" || action === "armistice_reject") {
		const am = state.armistice
		if (!am || am.status !== "pending")
			throw new Error("当前没有待答复的停战提议")
		if (SIDE_OF_ROLE[current] !== am.responder)
			throw new Error("只有" + side_label(am.responder) + "可以答复停战提议")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		if (action === "armistice_reject") {
			am.status = "rejected"
			state.log.push(">" + side_label(am.responder) + " 拒绝" + am.nation + "停战")
			/* 20.46 拒绝：法国同样战败，成立自由法国（英法合并） */
			if (am.nation === "法国" && !(state.defeated && state.defeated["法国"])) {
				state.flags = state.flags || {}
				state.flags.free_france = true
				state.flags.anglo_french_union = true
				surrender_nation(state, "法国", "AP",
					" 停战被拒：法国战败，自由法国成立（20.46/20.49）",
					{ deferConquest: true, defection: false, convertFF: true })
			}
			state.active = state.armistice_return || state.active
			state.armistice = null
			return state
		}
		am.status = "accepted"
		/* 20.46 接受：法国战败、其残余部队消灭；占领区待 Conquest（16.92） */
		const winner = am.nation === "法国" ? "AX" : "SU"
		armistice_withdraw(state, am.nation, am.offerer)
		if (am.nation === "法国") {
			state.flags = state.flags || {}
			/* 20.46：接受停战 → 维希成立（20.48/20.482） */
			surrender_nation(state, am.nation, winner, " 停战（20.46）",
				{ deferConquest: true, defection: false })
			establish_vichy(state)
			state.active = state.armistice_return || state.active
			state.armistice = null
			return state
		}
		surrender_nation(state, am.nation, winner, " 停战（16.72）",
			{ deferConquest: true, defection: false })
		state.active = state.armistice_return || state.active
		state.armistice = null
		return state
	}

	if (action === "de_event") {
		if (state.phase !== "diplomacy")
			throw new Error("当前不是外交阶段")
		if (state.active !== current)
			throw new Error("还没轮到" + current + "执行外交事件")
		const side = SIDE_OF_ROLE[current]
		const id = String(arg)
		if (de_options(state, side).indexOf(id) === -1)
			throw new Error("该外交事件当前不可执行")
		/* 16.6：盟军 DE 不能单方面执行，先交给苏联确认 */
		if (side === "AP") {
			state.de_pending = { id }
			state.de_side = "SU"
			state.active = "Soviet Union"
			state.log.push(">盟军提议外交事件 " + id + "，等待苏联确认")
			return state
		}
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		apply_de(state, side, id)
		/* SM：先调整到场的 Reserve Armies，再继续外交流程。 */
		if (start_soviet_reserve_deploy(state, "advance_de"))
			return state
		/* DE 参战：先完成同一套平时生产交互，再继续外交阶段推进。 */
		if (start_recent_joins_phase(state, "advance_de"))
			return state
		advance_de(state)
		return state
	}

	if (action === "approve_de" || action === "reject_de") {
		if (state.phase !== "diplomacy" || !state.de_pending)
			throw new Error("当前没有待确认的盟军外交事件")
		if (state.active !== current || SIDE_OF_ROLE[current] !== "SU")
			throw new Error("只有苏联可以确认盟军外交事件")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		resolve_pending_de(state, action === "approve_de")
		return state
	}

	if (action === "skip_de") {
		if (state.phase !== "diplomacy")
			throw new Error("当前不是外交阶段")
		if (state.active !== current)
			throw new Error("还没轮到" + current + "执行外交事件")
		if (state.de_pending) {
			resolve_pending_de(state, false)
			return state
		}
		state.log.push(">" + side_label(SIDE_OF_ROLE[current]) + " 跳过外交事件")
		advance_de(state)
		return state
	}

	if (action === "choose_flex") {
		if (state.phase !== "command" && state.phase !== "movement")
			throw new Error("只能在指挥/移动阶段选择 Flex 主战线")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)))
		const parts = String(arg).split(":")
		const hq = state.units.find(x => x.id === parts[0])
		const front = parts[1]
		const pair = hq && flex_pair_for(state, hq)
		if (!hq || !pair || pair.indexOf(front) === -1)
			throw new Error("该 HQ 不在此 Flex Location 或战线无效")
		const ord = state.hq_orders && state.hq_orders[hq.id]
		if (!ord || (hq.shq_cmd_left || 0) !== (ord.lv || 0) * 2)
			throw new Error("只能在尚未消耗战略移动前选择 Flex 主战线")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		state.shq_flex = state.shq_flex || {}
		state.shq_flex[hq.id] = front
		state.log.push(">" + UNITS_BY_ID[hq.id].name + " Flex 主战线：" + front)
		return state
	}

	if (action === "border_dispute") {
		if (state.phase !== "command")
			throw new Error("边境争议只能在指挥阶段推进")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)))
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		resolve_border_dispute(state, action_side(state), String(arg))
		return state
	}

	if (action === "declare_war") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "command")
			throw new Error("宣战只能在指挥阶段开始时进行")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "宣战")
		const nation = String(arg)
		const side = action_side(state)
		/* 20.52：苏联在参战前不能主动宣战（只能由轴心宣战或 DE SM 触发） */
		if (side === "SU" && !soviet_belligerent(state))
			throw new Error("20.52：苏联参战前不能主动宣战")
		/* 16.4 Chamberlain Rule：W39 前或假战期间盟军不能宣战；
		 * DE NX 允许盟军对挪威宣战，且不构成背叛。 */
		const nxNorway = nation === "挪威" && state.flags && state.flags.norway_expedition
		if (side === "AP" && !nxNorway) {
			const ym = grand_year_month(state)
			if (!at_least_ym(ym, 1939, 12) || (state.flags && state.flags.phony_war))
				throw new Error("张伯伦规则：W39 前或假战期间盟军不能宣战")
		}
		if (grand_opening_half(state))
			throw new Error("1939 开局第一回合跳过外交环节，不能宣战")
		const axisMinor = is_grand(state) && side === "AX" &&
			occupation_minors_at_limit(state).indexOf(nation) !== -1
		/* 20.52：苏联不是普通中立国，轴心宣战走专用判定。 */
		const sovietTarget = is_grand(state) && side === "AX" && nation === "苏联"
		if (sovietTarget) {
			if (!soviet_dow_allowed(state))
				throw new Error("不能对苏联宣战（苏联已参战或轴心部队不在苏联边境）")
		} else if (!axisMinor && neutral_targets(state, side).indexOf(nation) === -1)
			throw new Error("不能对该国宣战（非中立、未超 Occupation Limit，或不在相邻范围）")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		declare_war_on(state, side, nation)
		return state
	}

	/* ---- 16.52 子阶段动作接线 ---- */
	if (action === "alliance_move" || action === "alliance_prod" ||
		action === "alliance_confirm") {
		if (state.phase !== "alliance_deploy")
			throw new Error("当前不是新参战国部署阶段")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) +
				"调整新参战国部署")
		if (action === "alliance_move") {
			if (!state.sel)
				throw new Error("请先选中要调整的新参战国部队")
			alliance_move(state, state.sel, String(arg))
		} else if (action === "alliance_prod") {
			alliance_prod(state, String(arg))
		} else {
			alliance_confirm(state, action_side(state))
		}
		return state
	}

	/* ---- 20.521 苏联 Reserve Armies 到场调整 ---- */
	if (action === "confirm_reserve_deploy") {
		if (state.phase !== "soviet_reserve_deploy")
			throw new Error("当前不是苏联预备队调整阶段")
		if (state.active !== current || action_side(state) !== "SU")
			throw new Error("还没轮到苏联玩家确认预备队调整")
		finish_soviet_reserve_deploy(state)
		return state
	}

	if (action === "activate_hq" || action === "blitz_hq") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "command")
			throw new Error("当前不是指挥阶段，不能下达命令")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "下达指挥命令")
		const us = state.units.find(x => x.id === String(arg))
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u)
			throw new Error("Invalid action: 找不到该单位")

		if (u.type !== "HQ" && u.type !== "SHQ")
			throw new Error("Invalid action: 只能对 HQ / SHQ 下达命令")
		if (!on_map(us.grid) && !area_of_grid(us.grid))
			throw new Error("Invalid action: 该 HQ 不在地图或 Area 中")
		if (side_of_unit(u) !== action_side(state))
			throw new Error("Invalid action: 只能命令己方 HQ")
		if (state.hq_orders[us.id])
			throw new Error("该 HQ 已下达过命令")

		if (action === "blitz_hq" && u.type === "SHQ")
			throw new Error("SHQ 没有闪击选项，只能激活")
		const causes = hq_paralyzed(state, us)
		if (action === "blitz_hq") {
			/* 20.72 Gamelin：比利时被突袭时，驻法国的盟军 HQ 不能闪击 */
			const _cellN = ((data.geography.cells || {})[us.grid] || {}).nation
			if (side_of_unit(u) === "AP" && is_surprised(state, "比利时") &&
				[ "法国北部", "法国南部" ].includes(_cellN))
				throw new Error("20.72 Gamelin：比利时被突袭时，法国的盟军 HQ 不能闪击")
			/* 2026-10-11 用户定义：扣除全部指挥瘫痪后仍有至少 1 级兵力
			 * 才可以闪击激活。 */
			if (us.level - causes.length < 1)
				throw new Error("兵力等级为 " + us.level + " 的 HQ 不能宣战闪击（指挥瘫痪）")
		}
		/* 2026-10-11 用户定义：扣除全部指挥瘫痪后仍有至少 0 级兵力才可以
		 * （常规）激活。 */
		if (us.level - causes.length < 0)
			throw new Error("兵力等级为 " + us.level + " 的 HQ 不能激活（指挥瘫痪）")

		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		/* 指挥瘫痪：每层瘫痪使激活等级 -1（0 级瘫痪只产生 0 级激活效果） */
		const lv = Math.max(Math.min(us.level, 3) - causes.length, 0)
		const kind = action === "activate_hq" ? "activate" : "blitz"
		state.hq_orders[us.id] = { kind, lv, shq: u.type === "SHQ" }
		state.shq_flex = state.shq_flex || {}
		if (flex_pair_for(state, us))
			state.shq_flex[us.id] = grand_front_of_hex(us.grid)
		state.revealed[us.id] = true
		if (causes.length)
			/* 2026-10-11 用户定义：瘫痪日志统一为「单位名(激活等级)(原因…)]，
			 * 多层瘫痪按原因逐一列出。 */
			state.log.push("    " + u.name + "(" + lv + ")" +
				causes.map(c => "(" + c + ")").join(""))

		us.cmd_moved = false
		us.moves_left = 1
		state.sel = us.id
		if (hex_weather(state, us.grid) === "泥泞") {
			/* 2026-10-11 用户定义：位于泥泞影响区的 HQ/SHQ（含闪击
			 * 激活）跳过部署步骤，就地立即激活。 */
			us.cmd_moved = true
			us.moves_left = 0
			state.sel = null
			state.log.push(">" + u.name + " 位于泥泞区，跳过部署，就地激活")
		}
		return state
	}

	if (action === "airdrop_hq" || action === "airdrop_hq_blitz") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "command")
			throw new Error("当前不是指挥阶段，不能下达空降命令")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "下达指挥命令")
		/* 14.21：闪击空降 HQ 可在移动/闪击两个阶段各空降一次 */
		const blitzDrop = action === "airdrop_hq_blitz"
		const us = state.units.find(x => x.id === String(arg))
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u)
			throw new Error("Invalid action: 找不到该单位")
		if (u.type !== "HQ" && u.type !== "SHQ")
			throw new Error("Invalid action: 只能对 HQ / SHQ 下达空降命令")
		if (!on_map(us.grid))
			throw new Error("Invalid action: 该 HQ 不在地图上")
		if (side_of_unit(u) !== action_side(state))
			throw new Error("Invalid action: 只能命令己方 HQ")
		if (state.hq_orders[us.id])
			throw new Error("该 HQ 已下达过命令")
		/* 14.6：Grounded 的伞兵不能再空降（含德国伞兵在盟军空中优势时） */
		const myParas = state.units.filter(x => on_map(x.grid) && x.grid === us.grid &&
			side_of_unit(UNITS_BY_ID[x.id]) === action_side(state) &&
			(UNITS_BY_ID[x.id] || {}).type === "伞兵")
		if (myParas.length && myParas.every(x => para_is_grounded(state, UNITS_BY_ID[x.id])))
			throw new Error("14.6：伞兵已 Grounded，不能空降")
		/* 2026-10-11 用户定义：空降前提是扣除全部指挥瘫痪后仍有至少 1 级
		 * 兵力（同闪击激活），且与 HQ 同格有己方伞兵单位。 */
		const causes = hq_paralyzed(state, us)
		if (us.level - causes.length < 1)
			throw new Error("兵力等级为 " + us.level + " 的 HQ 不能空降（指挥瘫痪）")
		const paras = state.units.filter(x => on_map(x.grid) && x.grid === us.grid &&
			side_of_unit(UNITS_BY_ID[x.id]) === action_side(state) &&
			(UNITS_BY_ID[x.id] || {}).type === "伞兵")
		if (!paras.length)
			throw new Error("该 HQ 所在格没有己方伞兵单位，不能下达空降命令")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		const lv = Math.max(Math.min(us.level, 3) - causes.length, 0)
		state.hq_orders[us.id] = {
			kind: "airdrop", lv, shq: u.type === "SHQ",
			blitz: blitzDrop || undefined,
		}
		state.revealed[us.id] = true
		if (causes.length)
			/* 瘫痪日志统一为「单位名(激活等级)(原因)」 */
			state.log.push("    " + u.name + "(" + lv + ")" +
				causes.map(c => "(" + c + ")").join(""))
		/* 空降命令不投射指挥范围，也没有部署步骤 */
		us.cmd_moved = true
		us.moves_left = 0
		state.airdrop_hq = us.id
		state.sel = null
		state.log.push(">" + u.name + " 空降指挥（等级 " + lv + "）")
		return state
	}

	if (action === "invasion_hq" || action === "invasion_hq_blitz") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "command")
			throw new Error("当前不是指挥阶段，不能下达登陆指挥命令")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "下达指挥命令")
		const blitzInv = action === "invasion_hq_blitz"
		const us = state.units.find(x => x.id === String(arg))
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u)
			throw new Error("Invalid action: 找不到该单位")
		/* 5.9/15.51：只有 HQ/SHQ 可任 Invasion HQ（THQ 不可）；SHQ 无闪击登陆 */
		if (u.type !== "HQ" && u.type !== "SHQ")
			throw new Error("5.9：只有 HQ / SHQ 可担任 Invasion HQ（THQ 不可）")
		if (blitzInv && u.type !== "HQ")
			throw new Error("15.51：SHQ 没有闪击登陆能力")
		if (!on_map(us.grid) || !is_port_hex(us.grid))
			throw new Error("15.51：Invasion HQ 必须位于港口")
		if (state.hq_orders[us.id])
			throw new Error("该 HQ 已下达过命令")
		if (us.cmd_moved)
			throw new Error("15.51：Invasion HQ 不能部署，必须在回合开始时已在港口")
		/* 15.51 NOTE：可以只作战斗支援激活，不要求在港口与登陆单位同格；
		 * 实际发起登陆时 `sea_invade` 仍要求 HQ 与登陆单位同格。 */
		const causes = hq_paralyzed(state, us)
		if (us.level - causes.length < 0)
			throw new Error("兵力等级为 " + us.level + " 的 HQ 不能担任 Invasion HQ（指挥瘫痪）")
		if (blitzInv && us.level - causes.length < 1)
			throw new Error("兵力等级为 " + us.level + " 的 HQ 不能闪击登陆（指挥瘫痪）")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		const lv = Math.max(Math.min(us.level, 3) - causes.length, 0)
		state.hq_orders[us.id] = {
			kind: blitzInv ? "invasion_blitz" : "invasion",
			lv, shq: u.type === "SHQ",
		}
		state.revealed[us.id] = true
		/* 5.9：耗尽全部移动指挥能力；不能部署 */
		us.cmd_moved = true
		us.moves_left = 0
		us.shq_cmd_left = 0
		state.sel = null
		if (causes.length)
			state.log.push("    " + u.name + "(" + lv + ")" +
				causes.map(c => "(" + c + ")").join(""))
		state.log.push(">" + u.name + " Invasion HQ 指挥（等级 " + lv +
			(blitzInv ? "，闪击登陆" : "") + "）")
		return state
	}

	if (action === "airdrop") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "movement" && state.phase !== "blitz_move")
			throw new Error("当前不是移动阶段，不能进入空降模式")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "空降")
		const us = state.units.find(x => x.id === String(arg))
		const ord = us && state.hq_orders && state.hq_orders[us.id]
		if (!us || !ord || ord.kind !== "airdrop")
			throw new Error("该 HQ 没有空降命令")
		/* 14.21：普通空降 HQ 全回合 1 次；闪击空降 HQ 每阶段 1 次，共 2 次 */
		const drops = (state.airdrop_drops || {})[us.id] || 0
		if (state.phase === "blitz_move") {
			if (!ord.blitz)
				throw new Error("该 HQ 没有闪击空降命令，闪击阶段不能再空降")
			if (drops !== 1)
				throw new Error("闪击空降：闪击阶段只能空降 1 次")
		} else if (drops !== 0)
			throw new Error("该 HQ 的空降命令已使用过")
		if (state.airdrop_hq !== us.id)
			throw new Error("该 HQ 的空降命令已使用过")
		/* 只能空降与 HQ 同格的未移动伞兵 */
		const ok = state.units.some(x => on_map(x.grid) && x.grid === us.grid &&
			side_of_unit(UNITS_BY_ID[x.id]) === action_side(state) &&
			(UNITS_BY_ID[x.id] || {}).type === "伞兵" &&
			!x.moved && (x.moves_left || 0) > 0)
		if (!ok)
			throw new Error("该 HQ 所在格没有可空降的伞兵单位")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		state.airdrop_mode = { hq: us.id, src: us.grid }
		state.sel = null
		if (state.log.length && state.log[state.log.length - 1] !== "")
			state.log.push("")
		state.log.push(">空降模式：请点选与 HQ 同格的伞兵单位")
		return state
	}

	if (action === "confirm_command") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "command")
			throw new Error("当前不是指挥阶段，不能确认")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "确认")

		const pending = state.units.find(us =>
			state.hq_orders && state.hq_orders[us.id] && !us.cmd_moved)
		if (pending) {
			const pu = UNITS_BY_ID[pending.id]
			throw new Error("请先完成 " + (pu ? pu.name : pending.id) +
				" 的部署（移动一格或点「不部署」）")
		}

		const cmd_retreat = !!(state.retreats && Object.keys(state.retreats).length)
		if (cmd_retreat)
			resolve_pursuit(state)

		if (cmd_retreat) {
			state.phase = "movement"
			state.undo = []
		} else {
			state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
			state.phase = "movement"
		}
		state.sel = null

		state.shq_advance = null

		state.hq_rail = null
		/* 指挥阶段结束：本行动回合后续按 ZOC 正常重算控制权 */
		state.control_freeze = false
		for (const us of state.units) {
			const ord = state.hq_orders && state.hq_orders[us.id]
			const uu = UNITS_BY_ID[us.id]
			/* 空降命令不提供高级指挥次数。
			 * 5.8：Supreme Move 次数 = 战力 × 2（SHQ）/ × 1（THQ）。 */
			if (ord && (ord.shq || uu.type === "THQ") &&
				ord.kind !== "airdrop")
				us.shq_cmd_left = (ord.lv || 0) * supreme_cmd_per_cv(uu)
			else
				us.shq_cmd_left = 0
		}

		for (const us of state.units) {
			const u = UNITS_BY_ID[us.id]
			if (side_of_unit(u) === action_side(state) &&
				(on_map(us.grid) || area_of_grid(us.grid))) {
				us.moves_left = weather_mp(state, us, move_points_for(u))
				us.moved_steps = 0
				us.moved = false
				us.phase_start = us.grid

				us.rail_loaded = false
				us.retreat = false
				us.mf_road_move = false
				us.mf_road_used = false
				us.mf_offroad_penalty = false
			}
		}

		state.phase_start_engagements = state.units
			.filter(us => on_map(us.grid))
			.map(us => us.grid)
			.filter((h, i, a) => a.indexOf(h) === i && is_engagement_hex(state, h))

		state.edge_crossings = {}

		state.battles = {}
		state.auto_battles = {}

		state.retreats = {}
		state.retreat_pairs = {}
		state.rearguard = {}

		update_control(state)
		state.log.push("移动阶段")

		if (!active_hq_units(state).length) {
			state.log.push(">无活跃HQ")
			state.log.push(">" + action_side(state) + "玩家移动了0个单位")
			state.undo = []
			enter_combat_phase(state)
			return state
		}

		if (cmd_retreat)
			state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		return state
	}

	if (action === "stop") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase === "command") {

			if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
				throw new Error("还没轮到" + side_label(action_side(state)))
			if (!state.sel)
				throw new Error("当前没有选中单位，请点击 HQ 激活或「结束指挥阶段」")
			const us = state.units.find(x => x.id === state.sel)
			if (us && state.hq_orders[us.id] && !us.cmd_moved) {
				us.cmd_moved = true
				const ord = state.hq_orders[us.id]
				write_hq_log(state, us, ord.kind, ord.lv, us.grid)
			}
			state.sel = null
			return state
		}

		if (state.phase === "hq_move" || state.phase === "blitz_hq_move") {
			if (!scenario_playable(state))
				throw new Error("Invalid action: 该剧本不支持此动作")
			if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
				throw new Error("还没轮到" + side_label(action_side(state)) + "停止")
			if (!state.sel)
				throw new Error("当前没有选中单位，用「结束移动阶段」结束移动阶段")
			const hus = state.units.find(x => x.id === state.sel)
			if (hus && hus.moved_steps > 0) {
				hus.moved = true

				end_hq_activation(state, hus)
			}
			state.hq_rail = null
			state.sel = null
			return state
		}
		if (state.phase !== "movement" && state.phase !== "blitz_move")
			throw new Error("当前不是移动阶段，不能停止")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "停止")
		if (!state.sel)
			throw new Error("当前没有选中单位，用「结束移动阶段」结束整个移动阶段")

		const us = state.units.find(x => x.id === state.sel)

		const was_advance = state.shq_advance && us && state.shq_advance.unit === us.id
		const rail_mode = state.shq_advance && state.shq_advance.mode === "rail"

		if (rail_mode && (state.rail_steps || 0) > 0) {
			const cross = shq_move_cost(state, us)
			const cost = rail_cost(state.rail_steps) * (cross === 2 ? 2 : 1)
			if (spend_shq_cmd_n(state, cost))
				state.shq_advance = null
			else if (state.shq_advance)
				state.shq_advance.unit = null
			if (us)
				us.moved = true
			state.rail_steps = 0
			state.sel = null
			return state
		}
		if (us && us.moved_steps > 0)
			us.moved = true
		if (was_advance) {

			if (us.moved_steps > 0 &&
				spend_shq_cmd_n(state, Math.max(1, shq_move_cost(state, us))))
				state.shq_advance = null
			else if (state.shq_advance)
				state.shq_advance.unit = null
		}
		state.sel = null
		return state
	}

	if (action === "shq_advance") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "movement")
			throw new Error("当前不是移动阶段，不能使用高级指挥")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "移动单位")
		if (state.sel)
			throw new Error("请先结束当前选中单位的移动")
		if (state.shq_advance)
			throw new Error("高级指挥模式已开启")
		const us = state.units.find(x => x.id === String(arg))
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u || !on_map(us.grid))
			throw new Error("Invalid action: 找不到该 SHQ")
		if (side_of_unit(u) !== action_side(state))
			throw new Error("Invalid action: 只能指挥己方 SHQ/THQ")
		if (!is_supreme_hq(state, us))
			throw new Error("Invalid action: 该 HQ 尚未激活或不能提供 Supreme Move")
		if (shq_cmd_of(state, us) <= 0)
			throw new Error("该 HQ 的高级指挥数已用尽")
		state.shq_advance = { shq: us.id, unit: null, mode: "move" }
		state.sel = null
		return state
	}

	if (action === "hq_rail") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "hq_move")
			throw new Error("当前不是 HQ/SHQ 移动环节")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "移动 HQ/SHQ")
		const us = state.units.find(x => x.id === String(arg))
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u || !on_map(us.grid))
			throw new Error("Invalid action: 找不到该单位")
		if (side_of_unit(u) !== action_side(state))
			throw new Error("Invalid action: 只能移动己方单位")
		if (!is_active_hq(state, us))
			throw new Error("Invalid action: 本环节只能移动活跃的 HQ/SHQ")
		if (!hq_can_move_in_hq_phase(state, us))
			throw new Error("Invalid action: 闪击激活的 HQ 在本环节不能移动")
		if (u.type !== "SHQ" && u.type !== "THQ")
			throw new Error("Invalid action: 只有 SHQ/THQ 可以铁路运输")
		if (us.moved)
			throw new Error("该 HQ 本环节已移动过")
		if ((us.moves_left || 0) <= 0)
			throw new Error("该 HQ 没有剩余移动力")
		state.sel = null
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		state.sel = us.id
		state.hq_rail = { unit: us.id }
		return state
	}

	/* 5.8：HQ 自身在 MF 沿道路战略移动（上限 10 + 剩余指挥点×10 格） */
	if (action === "hq_road") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "hq_move")
			throw new Error("当前不是 HQ/SHQ 移动环节")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "移动 HQ/SHQ")
		const us = state.units.find(x => x.id === String(arg))
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u || !on_map(us.grid))
			throw new Error("Invalid action: 找不到该单位")
		if (side_of_unit(u) !== action_side(state))
			throw new Error("Invalid action: 只能移动己方单位")
		if (!is_active_hq(state, us))
			throw new Error("Invalid action: 本环节只能移动活跃的 HQ/SHQ")
		if (!hq_can_move_in_hq_phase(state, us))
			throw new Error("Invalid action: 闪击激活的 HQ 在本环节不能移动")
		if (u.type !== "SHQ" && u.type !== "THQ")
			throw new Error("Invalid action: 只有 SHQ/THQ 可以在 MF 沿道路战略移动")
		if (us.moved)
			throw new Error("该 HQ 本环节已移动过")
		if ((us.moves_left || 0) <= 0)
			throw new Error("该 HQ 没有剩余移动力")
		if (grand_front_of_hex(us.grid) !== "MF")
			throw new Error("21.352/5.8：HQ 沿道路战略移动只在 MF 有效")
		if (hq_road_distances(state, us).size <= 1)
			throw new Error("21.352：该 HQ 附近没有可用的 MF 道路")
		state.sel = null
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		state.sel = us.id
		state.hq_rail = { unit: us.id, mode: "road" }
		return state
	}

	/* 5.8/5.73：HQ 自身海运（2026-11-15）。消耗 ≤ 剩余指挥点 + 1。 */
	if (action === "hq_sea") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "hq_move")
			throw new Error("当前不是 HQ/SHQ 移动环节")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "移动 HQ/SHQ")
		const us = state.units.find(x => x.id === String(arg))
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u || !on_map(us.grid))
			throw new Error("Invalid action: 找不到该单位")
		if (side_of_unit(u) !== action_side(state))
			throw new Error("Invalid action: 只能移动己方单位")
		if (!is_active_hq(state, us))
			throw new Error("Invalid action: 本环节只能移动活跃的 HQ/SHQ")
		if (!hq_can_move_in_hq_phase(state, us))
			throw new Error("Invalid action: 闪击激活的 HQ 在本环节不能移动")
		if (us.moved)
			throw new Error("该 HQ 本环节已移动过")
		if ((us.moves_left || 0) <= 0)
			throw new Error("该 HQ 没有剩余移动力")
		const area = area_of_grid(us.grid)
		if (!is_port_hex(us.grid) && !area)
			throw new Error("5.8：HQ 海运必须从港口或 Area 港口出发")
		const limit = shq_cmd_of(state, us) + 1
		const tmap = area
			? area_sea_targets(state, area, action_side(state), limit)
			: hex_sea_targets(state, action_side(state), us.grid, limit)
		if (!tmap.size)
			throw new Error("5.8：没有可到达的友方港口")
		state.sel = us.id
		state.hq_sea = { unit: us.id }
		return state
	}

	if (action === "hq_sea_move") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "hq_move")
			throw new Error("当前不是 HQ/SHQ 移动环节")
		const sess = state.hq_sea
		const uid = (sess && sess.unit) || state.sel
		if (!uid)
			throw new Error("当前不是 HQ 海运模式")
		const us = state.units.find(x => x.id === uid)
		if (!us)
			throw new Error("找不到该 HQ")
		const side = action_side(state)
		const target = String(arg)
		const limit = shq_cmd_of(state, us) + 1
		const area = area_of_grid(us.grid)
		let cost
		if (area) {
			cost = area_sea_targets(state, area, side, limit).get(target)
		} else if (target.startsWith("AREA:")) {
			cost = hex_sea_targets(state, side, us.grid, limit).get(target)
		} else {
			const p = sea_path_raw(state, us.grid, target, side, true)
			cost = p ? p.length : undefined
		}
		if (!cost)
			throw new Error("5.8：目标港口不可达")
		if (cost > limit)
			throw new Error("5.73：海运消耗超过「剩余指挥点 + 1」上限")
		if (!target.startsWith("AREA:") &&
			port_capacity_left(state, target, side) < 1)
			throw new Error("15.32：目标港口本回合容量已满")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		us.shq_cmd_left = Math.max(0, shq_cmd_of(state, us) - cost)
		if (!target.startsWith("AREA:"))
			use_port(state, target, 1)
		us.grid = target
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
		us.moved = true
		us.moves_left = 0
		state.hq_sea = null
		state.sel = null
		state.log.push(">" + UNITS_BY_ID[us.id].name + " 海运至 " + hex_name(target) +
			"（" + cost + " 次 Sea Move）")
		return state
	}

	function area_strategic_hq(state, side) {
	for (const us of state.units) {
		const u = UNITS_BY_ID[us.id]
		if (!u || side_of_unit(u) !== side)
			continue
		if (u.type !== "SHQ" && u.type !== "THQ")
			continue
		const ord = state.hq_orders && state.hq_orders[us.id]
		if (!ord)
			continue
		if ((us.shq_cmd_left || 0) >= 20)
			return us
	}
	return null
}

	if (action === "area_move") {
		if (!is_grand(state))
			throw new Error("Invalid action: 该剧本不支持 Area")
		if (state.phase !== "movement" && state.phase !== "blitz_move")
			throw new Error("当前不是移动阶段，不能移动 Area 单位")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side))
		const us = state.sel && state.units.find(x => x.id === state.sel)
		const from = us && area_of_grid(us.grid)
		const to = String(arg)
		if (!us || !from || !OFF_MAP_AREAS[to])
			throw new Error("请先选中 Area 内的单位")
		if (us.moved && !us.rail_loaded)
			throw new Error("该单位本回合已经移动")
		/* 18.32：铁路模式下 Area 目标按合并铁路网一次点击直达 */
		if (state.shq_advance && state.shq_advance.mode === "rail") {
			rail_move_to_area(state, side, us, to)
			return state
		}
		const link = area_links(from).find(l => {
			/* 只比「另一端」的 Area（area↔hex 的 Route 走 area_enter/exit） */
			const other = l.from.type === "area" && l.from.name !== from
				? l.from.name
				: (l.to.type === "area" && l.to.name !== from ? l.to.name : null)
			return other === to
		})
		if (!link)
			throw new Error("该 Area 与目标没有 Route")
		/* 18.331：普通移动穿越 Area Route 一律视为 March / DoubleMarch */
		const cmdKind = area_command_kind(state, us)
		if (!cmdKind)
			throw new Error("18.331：该 Area 单位不在任何 HQ 的指挥范围内")
		const step = area_step_for(state, us, link, cmdKind)
		if (!step.ok)
			throw new Error(link.type === "sea"
				? "18.34：Area 海运需要 SHQ/THQ 下令"
				: "18.331：Long Route 只能由 SHQ/THQ 以 DoubleMarch 移动")
		let strategic = null
		if (link.distance >= 20) {
			strategic = area_strategic_hq(state, side)
			if (!strategic)
				throw new Error("20 格铁路只能由具备战略移动点的 SHQ/THQ 下令")
		}
		if (area_units(state, to, side).length >= area_stack_limit(to))
			throw new Error("目标 Area 堆叠已满")
		const enemyThere = enemies_of(side).some(s => area_units(state, to, s).length)
		if (us.rail_loaded && link.type !== "rail")
			throw new Error("18.32：铁路运输不能中途改为普通移动")
		if (link.type === "road" && us.rail_loaded)
			throw new Error("18.33：Road Route 只能 March，不能使用铁路运输")
		if (link.type === "sea" && (!OFF_MAP_AREAS[from] || !OFF_MAP_AREAS[from].port ||
			!OFF_MAP_AREAS[to].port))
			throw new Error("18.34：Sea Move 两端必须都是港口 Area")
		if (strategic)
			strategic.shq_cmd_left -= link.distance
		if (enemyThere && us.rail_loaded)
			throw new Error("18.35：进入敌方 Area 只能 March，不能使用铁路运输")
		area_route_engage_check(state, side, us.grid, to)
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		us.grid = area_grid(to)
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
		if (step.rail) {
			us.rail_loaded = true
			us.moved = false
		} else {
			/* 18.331：March/DoubleMarch 不按移动力计算，每回合一次 */
			us.moved = true
		}
		state.log.push(">" + UNITS_BY_ID[us.id].name + (enemyThere ? " March " : " 沿 ") + link.type +
			" Route 从 " + from + " 进入 " + to + "（" + link.distance + " 格）")
		const enemyHere = enemies_of(side).some(s => area_units(state, to, s).length)
		if (enemyHere)
			resolve_area_combat(state, to, side)
		else
			area_claim(state, to, side)
		/* 6.6：高级指挥下令的 Area 移动消耗 Supreme Move 并结束该单位激活；
		 * 18.331：March 1 次，DoubleMarch 2 次。 */
		if (state.shq_advance && state.shq_advance.unit === us.id && step.cost > 0) {
			if (spend_shq_cmd_n(state, step.cost))
				state.shq_advance = null
			else if (state.shq_advance)
				state.shq_advance.unit = null
		}
		state.sel = us.moved ? null : us.id
		return state
	}

	if (action === "area_enter" || action === "area_exit") {
		if (!is_grand(state))
			throw new Error("Invalid action: 该剧本不支持 Area")
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "movement" && state.phase !== "blitz_move")
			throw new Error("当前不是移动阶段，不能进入/离开 Area")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side))
		const name = String(arg)
		const def = OFF_MAP_AREAS[name]
		if (!def)
			throw new Error("未知 Area")
		/* 18.32：高级铁路运输可直接进入经 Area 铁路链连通的 Area
		 * （不要求该 Area 与地图格直接相连），必须先于地图连接检查处理。 */
		if (action === "area_enter" && state.shq_advance &&
			state.shq_advance.mode === "rail") {
			const us = state.sel && state.units.find(x => x.id === state.sel)
			if (!us)
				throw new Error("请先选中单位")
			rail_move_to_area(state, side, us, name)
			return state
		}
		const routeLinks = area_map_links(name)
		if (!routeLinks.length)
			throw new Error("该 Area 没有地图连接")
		if (!area_route_open(state, name, side))
			throw new Error("Area 未连通，或端点不在己方控制")
		if (action === "area_enter") {
			const cnt = area_units(state, name, side).length
			if (cnt >= area_stack_limit(name))
				throw new Error("Area 堆叠已满")
			let route = null, us = null, routeLink = null
			/* 18.x 点选式：优先使用当前选中的、站在 Route 端点上的单位 */
			const selUs = state.sel && state.units.find(x => x.id === state.sel)
			const railChain = !!(state.shq_advance && state.shq_advance.mode === "rail")
			if (selUs && routeLinks.includes(selUs.grid) &&
				(state.control || {})[selUs.grid] === side &&
				side_of_unit(UNITS_BY_ID[selUs.id]) === side &&
				(!selUs.moved || (railChain && selUs.rail_loaded)) &&
				((selUs.moves_left || 0) > 0 || railChain)) {
				route = selUs.grid
				us = selUs
			}
			if (!us)
				for (const h of routeLinks) {
					if ((state.control || {})[h] !== side)
						continue
					const cand = state.units.find(x => x.grid === h &&
						side_of_unit(UNITS_BY_ID[x.id]) === side &&
						!x.moved && (x.moves_left || 0) > 0)
					if (cand) {
						route = h
						us = cand
						break
					}
				}
			/* 18.32：高级铁路运输可直接以 Area 为目标——先沿地图铁路网
			 * 走到该 Area 的 Route 入口，再进入（一次点击完成）。 */
			let railApproach = 0
			if (!us && railChain && selUs && on_map(selUs.grid) &&
				side_of_unit(UNITS_BY_ID[selUs.id]) === side) {
				const detail = rail_moves_detail(state, side, selUs.grid, 0)
				let best = null
				for (const h of routeLinks) {
					const info = detail.get(h)
					if (info && (!best || info.moves < best.info.moves))
						best = { h, info }
				}
				if (!best)
					throw new Error("铁路到不了该 Area 的地图入口")
				route = best.h
				us = selUs
				railApproach = best.info.moves
			}
			if (us) {
				routeLink = area_links(name).find(l =>
					(l.from.type === "hex" && l.from.hex === route) ||
					(l.to.type === "hex" && l.to.hex === route))
			}
			if (!us)
				throw new Error("Route 端点没有可进入 Area 的部队")
			/* 18.331：进入 Area 的普通移动 = March / DoubleMarch。
			 * 无指挥来源时按普通 HQ 指挥处理（兼容旧接口；UI 只在指挥范围内给出目标）。 */
			let cmdKind = null
			if (state.shq_advance &&
				(state.shq_advance.unit === us.id || state.sel === us.id))
				cmdKind = "advance"
			else if ((UNITS_BY_ID[us.id].type === "SHQ" ||
				UNITS_BY_ID[us.id].type === "THQ") &&
				state.hq_orders && state.hq_orders[us.id])
				cmdKind = "self"
			else if (area_command_set(state, side).has(name))
				cmdKind = "hq"
			if (!cmdKind)
				cmdKind = "hq"
			const step = area_step_for(state, us, routeLink, cmdKind)
			if (!step.ok)
				throw new Error("18.331：该 Route 不能以 March 进入（Long Route 需 SHQ/THQ）")
			const totalCost = (cmdKind === "advance" ? step.cost : 0) + railApproach
			if (railApproach > 0) {
				const shq = state.shq_advance &&
					state.units.find(x => x.id === state.shq_advance.shq)
				const left = shq ? shq_cmd_of(state, shq) : 0
				if (totalCost > left)
					throw new Error("高级指挥数不足（需 " + totalCost +
						" 点，剩余 " + left + " 点）")
			}
			area_route_engage_check(state, side, us.grid, name)
			state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
			us.grid = area_grid(name)
			us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
			if (step.rail) {
				/* 18.32：铁路运输与地图铁路网贯通，不因进出 Area 中断 */
				us.rail_loaded = true
				us.moved = false
			} else {
				us.moved = true
			}
			state.sel = us.moved ? null : us.id
			if (cmdKind === "advance" && totalCost > 0) {
				if (spend_shq_cmd_n(state, totalCost))
					state.shq_advance = null
				else if (state.shq_advance)
					state.shq_advance.unit = null
			}
			state.log.push(">" + UNITS_BY_ID[us.id].name + " 从 " + hex_name(route) + " 进入 " + name)
			const enemyHere = enemies_of(side).some(s => area_units(state, name, s).length)
			if (enemyHere)
				resolve_area_combat(state, name, side)
			else
				area_claim(state, name, side)
			return state
		}
		if (area_engaged(state, name))
			throw new Error("Area 交战中，不能直接离开")
		const us = state.units.find(x => x.grid === area_grid(name) &&
			side_of_unit(UNITS_BY_ID[x.id]) === side)
		if (!us)
			throw new Error("Area 内没有己方部队")
		let route = null, exitLink = null
		for (const h of routeLinks) {
			if ((state.control || {})[h] !== side)
				continue
			if (is_port_hex(h) && port_capacity_left(state, h, side) < 1)
				continue
			route = h
			exitLink = area_links(name).find(l =>
				(l.from.type === "hex" && l.from.hex === h) ||
				(l.to.type === "hex" && l.to.hex === h))
			break
		}
		if (!route)
			throw new Error("没有可用的 Area 出口")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		if (is_port_hex(route))
			use_port(state, route, 1)
		us.grid = route
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
		us.moved = true
		if (exitLink && exitLink.type === "rail")
			us.rail_loaded = true
		us.moves_left = 0
		delete us.area_sel
		state.log.push(">" + UNITS_BY_ID[us.id].name + " 离开 " + name + "，到达 " + hex_name(route))
		return state
	}

	if (action === "area_exit_to") {
		if (!is_grand(state))
			throw new Error("Invalid action: 该剧本不支持 Area")
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "movement" && state.phase !== "blitz_move")
			throw new Error("当前不是移动阶段，不能离开 Area")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side))
		const target = String(arg)
		const us = state.sel && state.units.find(x => x.id === state.sel)
		const name = us && area_of_grid(us.grid)
		if (!us || !name)
			throw new Error("请先选中 Area 内的单位")
		if (side_of_unit(UNITS_BY_ID[us.id]) !== side)
			throw new Error("只能移动己方单位")
		if (area_engaged(state, name))
			throw new Error("Area 交战中，不能直接离开")
		const routeLinks = area_map_links(name)
		const railMode = !!(state.shq_advance && state.shq_advance.mode === "rail")
		const direct = routeLinks.includes(target)
		let exitLink = null
		let approachCost = 0
		if (direct) {
			if ((state.control || {})[target] !== side)
				throw new Error("出口格不在己方控制下")
			if (state.units.some(x => x.grid === target &&
				side_of_unit(UNITS_BY_ID[x.id]) !== side))
				throw new Error("出口格有敌方单位")
			if (is_port_hex(target) && port_capacity_left(state, target, side) < 1)
				throw new Error("出口港口本回合容量已满")
			exitLink = area_links(name).find(l =>
				(l.from.type === "hex" && l.from.hex === target) ||
				(l.to.type === "hex" && l.to.hex === target))
		} else if (railMode) {
			/* 18.32：Area 经 Rail Route 出到地图后继续沿铁路网运输 */
			let best = null
			for (const h of routeLinks) {
				if ((state.control || {})[h] !== side)
					continue
				if (state.units.some(x => x.grid === h &&
					side_of_unit(UNITS_BY_ID[x.id]) !== side))
					continue
				const l = area_links(name).find(x =>
					(x.from.type === "hex" && x.from.hex === h) ||
					(x.to.type === "hex" && x.to.hex === h))
				if (!l || l.type !== "rail")
					continue
				const detail = rail_moves_detail(state, side, h, 0)
				const info = detail.get(target)
				if (!info)
					continue
				const cost = 1 + info.moves
				if (!best || cost < best.cost)
					best = { h, cost, link: l }
			}
			if (!best)
				throw new Error("铁路走不到该格")
			exitLink = best.link
			approachCost = best.cost
			if ((state.control || {})[target] !== side)
				throw new Error("目标格不在己方控制下")
			if (state.units.some(x => x.grid === target &&
				side_of_unit(UNITS_BY_ID[x.id]) !== side))
				throw new Error("目标格有敌方单位")
		} else {
			throw new Error("该格不是本 Area 的地图出口")
		}
		/* 18.331：离开 Area 的普通移动 = March / DoubleMarch */
		let cmdKind = area_command_kind(state, us)
		if (!cmdKind)
			cmdKind = "hq"
		const step = area_step_for(state, us, exitLink, cmdKind)
		if (!step.ok)
			throw new Error("18.331：该 Route 不能以 March 离开（Long Route 需 SHQ/THQ）")
		const totalCost = (cmdKind === "advance" ? step.cost : 0) + approachCost
		if (totalCost > 0) {
			const shq = state.shq_advance &&
				state.units.find(x => x.id === state.shq_advance.shq)
			const left = shq ? shq_cmd_of(state, shq) : 0
			if (totalCost > left)
				throw new Error("高级指挥数不足（需 " + totalCost +
					" 点，剩余 " + left + " 点）")
		}
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		if (direct && is_port_hex(target))
			use_port(state, target, 1)
		us.grid = target
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
		if (step.rail) {
			/* 18.32：铁路运输与地图铁路网贯通，不因进出 Area 中断 */
			us.rail_loaded = true
			us.moved = false
		} else {
			us.moved = true
		}
		if (cmdKind === "advance" && totalCost > 0) {
			if (spend_shq_cmd_n(state, totalCost))
				state.shq_advance = null
			else if (state.shq_advance)
				state.shq_advance.unit = null
		}
		delete us.area_sel
		state.sel = us.moved ? null : us.id
		state.log.push(">" + UNITS_BY_ID[us.id].name + " 离开 " + name + "，到达 " +
			hex_name(target))
		return state
	}

	if (action === "area_air") {
		if (!is_grand(state))
			throw new Error("Invalid action: 该剧本不支持 Area")
		const side = action_side(state)
		if ([ "movement", "blitz_move", "combat" ].indexOf(state.phase) === -1)
			throw new Error("当前不是可空袭 Area 的阶段")
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side))
		const name = String(arg)
		if (!OFF_MAP_AREAS[name])
			throw new Error("未知 Area")
		const t = area_air_targets(state, side).find(x => x.name === name)
		if (!t)
			throw new Error("18.23：该 Area 不在任何活跃 HQ 的 Route 空袭范围内")
		state.area_air = state.area_air || {}
		if (state.area_air[name])
			throw new Error("该 Area 本阶段已经空袭过")
		const hqUs = state.units.find(x => x.id === t.hq)
		const hqArea = hqUs && area_of_grid(hqUs.grid)
		let front = "WF"
		if (hqArea) {
			const l = area_links(hqArea).find(x =>
				x.from.type === "hex" || x.to.type === "hex")
			const h = l && (l.from.type === "hex" ? l.from.hex : l.to.hex)
			front = h ? grand_front_of_hex(h) : "WF"
		} else if (hqUs) {
			front = grand_front_of_hex(hqUs.grid) || "WF"
		}
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		state.area_air[name] = { hq: t.hq, level: t.level, front, side }
		state.log.push(">" + UNITS_BY_ID[t.hq].name + " 空袭 Area " + name)
		return state
	}

	if (action === "area_combat") {
		if (!is_grand(state))
			throw new Error("Invalid action: 该剧本不支持 Area")
		const side = action_side(state)
		if (state.phase !== "movement" && state.phase !== "blitz_move" &&
			state.phase !== "combat")
			throw new Error("当前不是可进行 Area 战斗的阶段")
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side))
		const name = String(arg)
		if (!OFF_MAP_AREAS[name])
			throw new Error("未知 Area")
		if (!area_engaged(state, name))
			throw new Error("该 Area 没有交战")
		if (!area_units(state, name, side).length)
			throw new Error("Area 内没有己方部队")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		resolve_area_combat(state, name, side)
		return state
	}

	if (action === "sea_evacuate") {
		if (!is_grand(state))
			throw new Error("Invalid action: 该剧本不支持海上撤离")
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "movement" && state.phase !== "blitz_move")
			throw new Error("当前不是移动阶段，不能撤离")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)))
		const us = state.units.find(x => x.id === String(arg))
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u || !on_map(us.grid))
			throw new Error("撤离部队无效")
		if (side_of_unit(u) !== action_side(state))
			throw new Error("只能撤离己方部队")
		const c = (data.geography.cells || {})[us.grid]
		if (!c || !(c.seas && c.seas.length))
			throw new Error("该部队不在海岸格")
		if (us.moved || (us.moves_left || 0) <= 0)
			throw new Error("该部队本阶段已移动")
		/* 15.55：可从交战格撤离（每交战格每阶段限 1 个，且后卫要承受追击火力） */
		if (is_engagement_hex(state, us.grid)) {
			state.evac_battle_used = state.evac_battle_used || {}
			if (state.evac_battle_used[us.grid + "|" + state.phase])
				throw new Error("15.55：每个交战格每阶段只能撤离 1 个单位")
		}
		if (!sea_evac_targets(state, us).length)
			throw new Error("没有可撤离的友方港口（目标港口需有 Invasion HQ 且名额未满）")
		/* 15.55：由目标港口的 Invasion HQ 指挥，不消耗 Supreme Move */
		state.sea_evacuation = { unit: us.id, from: us.grid }
		state.sel = null
		state.log.push(">" + u.name + "：准备撤离，请选择友方港口")
		return state
	}

	if (action === "sea_evac_to") {
		if (!is_grand(state))
			throw new Error("Invalid action: 该剧本不支持海上撤离")
		const sess = state.sea_evacuation
		/* 15.55 新交互：先点选单位、再点目标格（不再依赖按钮式会话） */
		const uid = (sess && sess.unit) || state.sel
		if (!uid)
			throw new Error("当前不是撤离模式")
		const us = state.units.find(x => x.id === uid)
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u)
			throw new Error("撤离部队无效")
		const target = String(arg)
		if (!is_port_hex(target))
			throw new Error("目标不是港口")
		if ((state.control || {})[target] !== action_side(state))
			throw new Error("目标港口不在己方控制下")
		if (state.units.some(x => x.grid === target &&
			side_of_unit(UNITS_BY_ID[x.id]) !== action_side(state)))
			throw new Error("目标港口有敌方单位")
		/* 15.55：目标港口必须有一个仍有名额的 Invasion HQ */
		if (!invasion_hq_at(state, target, action_side(state)) ||
			!invasion_wave_left(state, invasion_hq_at(state, target, action_side(state))))
			throw new Error("撤离需要目标港口有 Invasion HQ（且名额未满）")
		if (!sea_reachable(state, us.grid, target, action_side(state)))
			throw new Error("海上航线不可达")
		const path = sea_path_raw(state, us.grid, target, action_side(state),
			naval_supremacy(state) === action_side(state))
		if (path && path.some(s => sea_in_storm(state, s)))
			throw new Error("风暴海盆，不能撤离")
		const itc = sea_interdict_result(state, path, action_side(state), false)
		if (itc.repulse) {
			state.sea_evacuation = null
			return state
		}
		if (port_capacity_left(state, target, action_side(state)) < 1)
			throw new Error("目标港口本回合容量已满")
		/* 15.55：消耗目标港口 Invasion HQ 的一次撤离名额（闪击 2 次） */
		const evacHq = invasion_hq_at(state, target, action_side(state))
		if (!evacHq || !invasion_wave_left(state, evacHq))
			throw new Error("15.55：目标港口没有可用的 Invasion HQ（名额已满）")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		state.invasion_waves = state.invasion_waves || {}
		state.invasion_waves[evacHq.id] = (state.invasion_waves[evacHq.id] || 0) + 1
		for (let i = 0; i < itc.hits && on_map(us.grid); i++)
			reduce_unit_level(state, us)
		/* 15.55：后卫（最后离开交战格）撤离前承受追击火力 */
		const _evacFrom = us.grid
		if (is_engagement_hex(state, _evacFrom)) {
			state.evac_battle_used = state.evac_battle_used || {}
			state.evac_battle_used[_evacFrom + "|" + state.phase] = true
			const _friends = state.units.filter(x => x.grid === _evacFrom &&
				x.id !== us.id &&
				side_of_unit(UNITS_BY_ID[x.id]) === action_side(state)).length
			if (_friends === 0) {
				state.log.push(">" + u.name + " 作为后卫撤离，承受追击火力")
				sea_evac_pursuit(state, us)
				if (!on_map(us.grid)) {
					state.sea_evacuation = null
					state.sel = null
					return state
				}
			}
		}
		const from = us.grid
		us.grid = target
		maybe_acclimatize(state, us, from, target)
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
		us.moved = true
		us.moves_left = 0
		use_port(state, target, 1)
		state.sea_evacuation = null
		state.sel = null
		state.log.push(">" + u.name + " 撤离至 " + hex_name(target))
		return state
	}

	if (action === "sea_invade") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "movement" && state.phase !== "blitz_move")
			throw new Error("当前不是移动阶段，不能登陆")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)))
		const us = state.units.find(x => x.id === String(arg))
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u || !on_map(us.grid) || !is_port_hex(us.grid))
			throw new Error("登陆部队必须位于港口")
		if (side_of_unit(u) !== action_side(state))
			throw new Error("只能指挥己方部队")
		if (us.moved || (us.moves_left || 0) <= 0)
			throw new Error("该部队本阶段已移动")
		/* 15.52：两栖/步兵/机步/装甲/山地/伞兵/HQ 可登陆（HQ 不能突击，见 15.53） */
		if (![ "步兵", "机步", "装甲", "山地步兵", "两栖步兵", "伞兵", "HQ" ].includes(u.type))
			throw new Error("该兵种不能登陆")
		/* 5.9/15.51：必须是同格的 Invasion HQ（THQ 不可；SHQ 无闪击登陆） */
		const hq = state.units.find(x => x.id !== us.id && x.grid === us.grid &&
			state.hq_orders && is_invasion_order(state.hq_orders[x.id]) &&
			side_of_unit(UNITS_BY_ID[x.id]) === action_side(state))
		if (!hq)
			throw new Error("5.9/15.51：需要与该部队同格、以 Invasion HQ 命令激活的 HQ")
		const ord = state.hq_orders[hq.id]
		state.invasion_waves = state.invasion_waves || {}
		const waves = state.invasion_waves[hq.id] || 0
		const pending = state.sea_invasion && state.sea_invasion.hq === hq.id ? 1 : 0
		const maxWaves = ord.kind === "invasion_blitz" ? 2 : 1
		if (waves + pending >= maxWaves)
			throw new Error("该 Invasion HQ 本回合的登陆波次已用完")
		const side = action_side(state)
		/* 15.62：只有两栖单位登陆才关联 BH；其他兵种无需 BH 也可登陆 */
		if (state.engine === "grand" && u.type === "两栖步兵" &&
			((state.bh_ready || {})[side] || 0) <= 0)
			throw new Error("没有 Ready BeachHead，不能登陆")
		state.sea_invasion = { unit: us.id, from: us.grid, hq: hq.id, bh: true }
		state.sel = null
		state.log.push(">" + u.name + "：准备登陆，请选择目标海岸")
		return state
	}

	if (action === "sea_assault") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		const sess = state.sea_invasion
		if (!sess || !sess.unit)
			throw new Error("当前不是登陆模式")
		const us = state.units.find(x => x.id === sess.unit)
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u || state.active !== current)
			throw new Error("登陆部队无效或未轮到")
		const target = String(arg)
		const c = (data.geography.cells || {})[target]
		if (!c || !c.nation)
			throw new Error("目标不是陆地格")
		if (!is_port_hex(target) && !(c.seas && c.seas.length))
			throw new Error("目标不是海岸格")
		const tf = grand_front_of_hex(target)
		/* 21.391：进出 MF 的登陆必须「从大港口出发，并登陆不同战线的港口」 */
		if (tf === "MF" || grand_front_of_hex(us.grid) === "MF") {
			if (port_capacity(us.grid) < 2)
				throw new Error("21.391：进出地中海战线的登陆必须从大港口出发")
			if (grand_front_of_hex(us.grid) === tf)
				throw new Error("21.391：进出地中海战线的登陆必须登陆不同战线的港口")
		}
		/* 21.471：进出 NF 的登陆限制（须自 WF/EF 港口出发、只能登陆 NF 港口） */
		const nfErr = nf_invasion_error(state, us.grid, target)
		if (nfErr)
			throw new Error(nfErr)
		if ((tf === "MF" || tf === "NF") && !is_port_hex(target))
			throw new Error("MF/NF 只能登陆港口格")
		if (u.nation === "GE" && c.nation === "埃及" &&
			!afrika_hq_on_map(state))
			throw new Error("Afrika HQ 到达前，德军不能进入埃及")
		if (occupation_blocked(state, u, target))
			throw new Error("Occupation Limit：该国已有 4 个外国轴心单位")
		const terr = c.terrain || []
		if (terr.includes("山地") || terr.includes("沼泽") || terr.includes("浅滩"))
			throw new Error("15.52：不能登陆山地/沼泽/浅滩格")
		if (hex_weather(state, target) === "降雪") {
			const enemyThere = state.units.some(x => x.grid === target &&
				side_of_unit(UNITS_BY_ID[x.id]) !== action_side(state))
			if (action_side(state) !== "SU" || enemyThere)
				throw new Error("Snow 天气：只有苏军可登陆，且不能发动登陆突击")
		}
		if ((state.control || {})[target] === action_side(state))
			throw new Error("目标已是己方控制")
		/* 15.53：装甲/HQ 可登陆无防守格，但不能发动登陆突击（进入有敌军格） */
		const defended = state.units.some(x => x.grid === target &&
			side_of_unit(UNITS_BY_ID[x.id]) !== action_side(state))
		if (defended &&
			![ "两栖步兵", "步兵", "山地步兵", "机步", "伞兵" ].includes(u.type))
			throw new Error("15.53：装甲/HQ 不能发动登陆突击（只能登陆无防守格）")
		/* 15.521：每个有防守的格，每阶段只能有 1 个单位登陆 */
		if (defended) {
			state.invasion_hex_used = state.invasion_hex_used || {}
			if (state.invasion_hex_used[target + "|" + state.phase])
				throw new Error("15.521：该有防守格本阶段已有 1 个单位登陆")
			/* 15.541：闪击第二波必须落在上一移动阶段登陆过的格 */
			if (state.phase === "blitz_move" &&
				(state.invasion_hex_targets || {})[target] !== "movement")
				throw new Error("15.541：第二波登陆必须落在上一移动阶段登陆过的格")
		}
		if (!sea_reachable(state, us.grid, target, action_side(state)))
			throw new Error("海上航线不可达")
		const path = sea_path_raw(state, us.grid, target, action_side(state),
			naval_supremacy(state) === action_side(state))
		if (path && path.some(s => sea_in_storm(state, s)))
			throw new Error("风暴海盆，不能登陆")
		const itc = sea_interdict_result(state, path, action_side(state), true)
		if (itc.repulse) {
			state.sea_invasion = null
			return state
		}
		if (port_capacity_left(state, us.grid, action_side(state)) < 1)
			throw new Error("出发港口本回合容量已满")
		/* 15.52/15.542：普通登陆 1 海区（霸权 2）；两栖长程登陆只在
		 * 闪击阶段 + Invasion Blitz HQ，2 海区（霸权 4） */
		const sessOrd = sess.hq && state.hq_orders && state.hq_orders[sess.hq]
		const blitzInv = !!sessOrd && sessOrd.kind === "invasion_blitz"
		const supNow = naval_supremacy(state) === action_side(state)
		const maxDist = (blitzInv && state.phase === "blitz_move" && u.type === "两栖步兵")
			? (supNow ? 4 : 2)
			: (supNow ? 2 : 1)
		if (path && path.length > maxDist)
			throw new Error("超出登陆航程（普通 " + (supNow ? 2 : 1) +
				" 海区；两栖长程 " + (supNow ? 4 : 2) + " 海区，且限闪击阶段）")
		use_port(state, us.grid, 1)
		state.invasion_waves = state.invasion_waves || {}
		if (sess.hq)
			state.invasion_waves[sess.hq] = (state.invasion_waves[sess.hq] || 0) + 1
		/* 15.62：BH 在补给阶段才安放，登陆时只校验存在 Ready 算子 */
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		for (let i = 0; i < itc.hits && on_map(us.grid); i++)
			reduce_unit_level(state, us)
		const _inv_from = us.grid
		us.grid = target
		maybe_acclimatize(state, us, _inv_from, target)
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
		us.moved = true
		us.moves_left = 0
		us.invasion_unit = true
		/* 7.63 / 15.531：登陆突击被击退 → 返回登陆港 */
		us.engage_from = _inv_from
		/* 7.65：与同格空降组成的组合突击 */
		const cd = state.combined_drop
		if (cd && cd.hex === target && cd.side === action_side(state) &&
			cd.phase === state.phase) {
			state.combined_drop = null
			state.log.push(">7.65：组合突击（空降 + 登陆）于 " + hex_name(target))
		}
		state.sea_invasion = null
		state.sel = null
		if (defended) {
			state.invasion_hex_used = state.invasion_hex_used || {}
			state.invasion_hex_used[target + "|" + state.phase] = true
			state.invasion_hex_targets = state.invasion_hex_targets || {}
			state.invasion_hex_targets[target] = state.phase
			state.battles = { ...(state.battles || {}), [target]: "assault" }
			state.auto_battles = { ...(state.auto_battles || {}), [target]: true }
		}
		state.log.push(">" + u.name + " 登陆 " + hex_name(target))
		return state
	}

	if (action === "sea_transport" || action === "sea_hq") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "movement" && state.phase !== "blitz_move")
			throw new Error("当前不是移动阶段，不能海运")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "移动")
		const us = state.units.find(x => x.id === String(arg))
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u || !on_map(us.grid))
			throw new Error("找不到该单位")
		if (side_of_unit(u) !== action_side(state))
			throw new Error("只能海运己方单位")
		/* 5.8/5.9：SHQ 菜单里的「海上运输」是**激活指令**，用于指挥其他港口单位，
		 * 不是把 SHQ 自己装船（SHQ 自身移动在 HQ 移动环节）。 */
		if ([ "HQ", "SHQ", "THQ" ].indexOf(u.type) !== -1) {
			if (!is_active_hq(state, us))
				throw new Error("5.8：HQ 需要先激活才能下令海上运输")
			if (shq_cmd_of(state, us) < 1)
				throw new Error("5.8：该 HQ 已无高级指挥点")
			state.sea_cmd = { hq: us.id }
			state.sel = null
			state.log.push(">" + u.name + "：海上运输——请选择港口单位（每经 1 个海区消耗 1 点高级指挥）")
			return state
		}
		/* 15.3：海路移动是战略移动，只有「移动前已在港口、本阶段尚未移动」的单位才能上船 */
		if (!is_port_hex(us.grid))
			throw new Error("15.3：只有港口中的单位才能海运")
		if (us.moved || (us.moved_steps || 0) > 0)
			throw new Error("15.3：只能是移动前已在港口、本阶段尚未移动的单位")
		if (!unit_in_command(state, us))
			throw new Error("5.72：该单位不在已激活 HQ 的指挥范围内")
		/* 15.3：必须由已激活的 SHQ/THQ 下令（消耗其 Supreme Move）。
		 * 若已通过 SHQ 菜单进入「海上运输」模式，优先由该 HQ 支付。 */
		const scHq = state.sea_cmd
			? state.units.find(x => x.id === state.sea_cmd.hq) : null
		const hq = (scHq && shq_cmd_of(state, scHq) >= 1) ? scHq
			: supreme_hq_for_sea(state, action_side(state), 1)
		if (!hq)
			throw new Error("15.3：没有已激活且尚有高级指挥点的 SHQ/THQ 可下令海运")
		state.sea_transport = { unit: us.id, from: us.grid, hq: hq.id }
		state.sel = null
		state.log.push(">" + u.name + "：海运（由" + UNITS_BY_ID[hq.id].name +
			"下令），请选择友方港口")
		return state
	}

	if (action === "sea_cancel") {
		state.sea_transport = null
		state.sea_invasion = null
		state.sea_cmd = null
		return state
	}

	if (action === "sea_move") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "movement" && state.phase !== "blitz_move")
			throw new Error("当前不是移动阶段，不能海运")
		const sess = state.sea_transport
		/* 2026-11-13：海上运输指挥模式下，单位由「已选中的港口单位」确定，
		 * 目标港口在选中后直接高亮，点击即出发（无需先点「海运」按钮）。 */
		const uid = (sess && sess.unit) || (state.sea_cmd && state.sel)
		if (!uid)
			throw new Error("当前不是海运模式")
		const us = state.units.find(x => x.id === uid)
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u)
			throw new Error("找不到海运单位")
		if (is_grand(state) && GAME_IMMOBILE_IDS.has(String(us.id)))
			throw new Error("21.315：该卫戍单位在游戏中不可移动")
		if (side_of_unit(u) !== action_side(state) || state.active !== current)
			throw new Error("还没轮到" + side_label(action_side(state)))
		const target = String(arg)
		if (target === us.grid)
			throw new Error("目标港口就是当前港口")
		const side = action_side(state)
		const isAreaTarget = target.startsWith("AREA:")
		if (!isAreaTarget && !is_port_hex(target) && !bh_at(state, target, side))
			throw new Error("15.3：海运目标必须是友方港口")
		if (!isAreaTarget &&
			(state.control || {})[target] !== side && !bh_at(state, target, side))
			throw new Error("目标港口不在己方控制下")
		if (!isAreaTarget && state.units.some(x => x.grid === target &&
			side_of_unit(UNITS_BY_ID[x.id]) !== side))
			throw new Error("目标港口有敌方单位")
		/* 15.3：Area 港口格与普通港口格可互相海运；费用 = 途经海区数 */
		const fromArea = area_of_grid(us.grid)
		const tmap = fromArea
			? area_sea_targets(state, fromArea, side, 999)
			: hex_sea_targets(state, side, us.grid, 999)
		const path = (!fromArea && !isAreaTarget)
			? sea_path_raw(state, us.grid, target, side, true)
			: (sea_route(
				fromArea ? area_port_seas(fromArea)
					: (((data.geography.cells || {})[us.grid] || {}).seas || []),
				isAreaTarget ? area_port_seas(target.slice(5))
					: (((data.geography.cells || {})[target] || {}).seas || [])) || [])
		if (!isAreaTarget && !fromArea && !path)
			throw new Error("海上航线不可达（海区不连通）")
		if (!tmap.has(target))
			throw new Error("海上航线不可达（目标港口与当前港不连通）")
		/* 15.31：每个海区 1 次 Sea Move，每次 1 点 Supreme Move；
		 * 5.721/21.431：半效战线下的海运同样 ×2（每海区 2 点）。 */
		const areas = tmap.get(target)
		const need_of = x => areas * half_mul(state, x, us)
		const prefHqId = (sess && sess.hq) || (state.sea_cmd && state.sea_cmd.hq)
		const hq = state.units.find(x => x.id === prefHqId && is_supreme_hq(state, x) &&
				shq_cmd_of(state, x) >= need_of(x)) ||
			state.units
				.filter(x => is_supreme_hq(state, x) &&
					side_of_unit(UNITS_BY_ID[x.id]) === side &&
					shq_cmd_of(state, x) >= need_of(x))
				.sort((a, b) => shq_cmd_of(state, b) - shq_cmd_of(state, a))[0]
		if (!hq)
			throw new Error("15.31：高级指挥点不足（需 " + areas + " 次 Sea Move）")
		const need = need_of(hq)
		/* 15.32：进出港都占容量，且「尝试即计数」——先扣容量再结算拦截 */
		if (port_capacity_left(state, us.grid, side) < 1)
			throw new Error("15.32：出发港口本玩家回合容量已满")
		if (port_capacity_left(state, target, side) < 1)
			throw new Error("15.32：目标港口本玩家回合容量已满")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		use_port(state, us.grid, 1)
		use_port(state, target, 1)
		hq.shq_cmd_left = Math.max(0, shq_cmd_of(state, hq) - need)
		/* 15.72：拦截不在移动时立即结算，等本方向移动全部结束后统一处理 */
		state.pending_interdict = state.pending_interdict || []
		state.pending_interdict.push({
			unit: us.id, from: us.grid, to: target, path, side,
		})
		us.grid = target
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
		/* 15.3：海运后本阶段不能再普通移动，也不能与铁路混用 */
		us.moves_left = 0
		us.moved_steps = (us.moved_steps || 0) + 1
		us.moved = true
		us.sea_loaded = true
		state.sea_transport = null
		state.sel = null
		state.log.push(">" + u.name + " 海运至 " + hex_name(target) +
			"（" + need + " 次 Sea Move，" + need + " 点高级指挥）")
		return state
	}

	if (action === "rail_transport") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "movement")
			throw new Error("当前不是移动阶段，不能使用高级指挥")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "移动单位")
		if (state.sel)
			throw new Error("请先结束当前选中单位的移动")
		if (state.shq_advance)
			throw new Error("高级指挥模式已开启")
		const us = state.units.find(x => x.id === String(arg))
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u || !on_map(us.grid))
			throw new Error("Invalid action: 找不到该 SHQ")
		if (side_of_unit(u) !== action_side(state))
			throw new Error("Invalid action: 只能指挥己方 SHQ/THQ")
		if (!is_supreme_hq(state, us))
			throw new Error("Invalid action: 该 HQ 尚未激活或不能提供 Supreme Move")
		if (shq_cmd_of(state, us) <= 0)
			throw new Error("该 HQ 的高级指挥数已用尽")
		state.shq_advance = { shq: us.id, unit: null, mode: "rail" }
		state.sel = null
		return state
	}

	if (action === "mf_road_advance") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "movement")
			throw new Error("当前不是移动阶段，不能使用高级指挥")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "移动单位")
		if (state.sel)
			throw new Error("请先结束当前选中单位的移动")
		if (state.shq_advance)
			throw new Error("高级指挥模式已开启")
		const us = state.units.find(x => x.id === String(arg))
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u || !on_map(us.grid))
			throw new Error("Invalid action: 找不到该 HQ")
		if (side_of_unit(u) !== action_side(state))
			throw new Error("Invalid action: 只能指挥己方 HQ")
		if (u.type !== "SHQ" && u.type !== "THQ")
			throw new Error("Invalid action: 只有 SHQ/THQ 可以下令战略道路移动")
		if (!state.hq_orders || !state.hq_orders[us.id])
			throw new Error("Invalid action: 该 HQ 尚未激活")
		if (shq_cmd_of(state, us) <= 0)
			throw new Error("该 HQ 的高级指挥数已用尽")
		state.shq_advance = { shq: us.id, unit: null, mode: "road" }
		state.sel = null
		return state
	}

	if (action === "shq_cancel") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "movement")
			throw new Error("当前不是移动阶段")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "移动单位")
		if (state.sel)
			throw new Error("请先结束当前选中单位的移动")
		if (!state.shq_advance)
			throw new Error("当前没有进行中的高级指挥")
		for (const us of state.units)
			mf_road_cancel_reset(state, us)
		state.shq_advance = null
		return state
	}

	if (action === "rail_move") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")

		if (state.phase === "hq_move")
			return state.hq_rail && state.hq_rail.mode === "road"
				? hq_road_move(state, current, arg)
				: hq_move_rail(state, current, arg)
		if (state.phase !== "movement")
			throw new Error("当前不是移动阶段，不能进行铁路运输")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "移动单位")
		if (!state.shq_advance || state.shq_advance.mode !== "rail")
			throw new Error("当前不是铁路运输模式")
		if (!state.sel)
			throw new Error("请先选中要铁路运输的单位")
		const us = state.units.find(x => x.id === state.sel)
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u || (!on_map(us.grid) && !area_of_grid(us.grid)))
			throw new Error("Invalid action: 找不到选中的单位")
		if (is_grand(state) && GAME_IMMOBILE_IDS.has(String(us.id)))
			throw new Error("21.315：该卫戍单位在游戏中不可移动")
		if (side_of_unit(u) !== action_side(state))
			throw new Error("Invalid action: 只能运输己方单位")
		if (us.moved)
			throw new Error("该单位本移动阶段已移动过，不能铁路运输")
		if (!is_rail_target(state, action_side(state), us))
			throw new Error("该单位不在己方可用的铁路网中，不能铁路运输")
		const target = String(arg)
		if (target === us.grid)
			throw new Error("Invalid action: 目标格就是当前格")
		const shq = state.units.find(x => x.id === state.shq_advance.shq)
		const left = shq_cmd_of(state, shq)

		if (rail_disengage_pending(state, us)) {
			if (!hex_neighbors(us.grid).includes(target))
				throw new Error("Invalid action: 脱战时第一步只能运输到相邻格")
			if (!edge_has(us.grid, target, "铁路"))
				throw new Error("Invalid action: 脱战第一步必须沿铁路格边")
			if (!rail_network(state, action_side(state)).has(target))
				throw new Error("Invalid action: 目标格不在己方铁路网中")

			{
				const rng = unit_move_range(state, u, us)
				if (rng && !rng.has(target))
					throw new Error("Invalid action: 目标格超出该国单位的限制范围")
			}

			if ((state.control || {})[target] !== action_side(state))
				throw new Error("Invalid action: 脱战第一步只能移向己方控制的格子（当前：" +
					(((state.control || {})[target]) || "无") + "）")
			if (is_engagement_hex(state, target))
				throw new Error("Invalid action: 脱战第一步不能移向交战格")
			if (rail_target_has_enemy(state, target))
				throw new Error("Invalid action: 铁路运输不能接战（目标格含敌方单位）")
			if (is_retreat_locked(state, target))
				throw new Error("Invalid action: 该格已有撤退标记，本移动阶段不能移入")
			if (edge_engage_full(state, us.grid, target))
				throw new Error("Invalid action: 该格边本阶段的接战/脱战额度已用尽")

			const crossed_from = us.grid
			us.grid = target
			us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
			us.rail_loaded = true
			state.rail_steps = (state.rail_steps || 0) + 1
			state.edge_crossings = {
				...(state.edge_crossings || {}),
				[edge_key(crossed_from, target)]:
					((state.edge_crossings || {})[edge_key(crossed_from, target)] || 0) + 1,
			}

			if (state.revealed && state.revealed[us.id])
				delete state.revealed[us.id]
			return state
		}

		/* 9.11 / 18.32：铁路网含地图铁路与 Area Rail Route，一次点击到目标 */
		const detail = rail_moves_detail(state, action_side(state), us.grid,
			state.rail_steps || 0)
		const info = detail.get(target)
		if (!info)
			throw new Error("Invalid action: 目标不在己方铁路网中或不可达")
		const cost = info.moves
		if (cost > left)
			throw new Error("Invalid action: 高级指挥数不足（需 " + cost +
				" 点，剩余 " + left + " 点）")
		if (target.startsWith("AREA:")) {
			const name = target.slice(5)
			if (!OFF_MAP_AREAS[name])
				throw new Error("Invalid action: 未知 Area")
			if ((state.areas || {})[name] !== action_side(state))
				throw new Error("铁路运输只能进入己方控制的 Area")
			if (area_units(state, name, action_side(state)).length >= area_stack_limit(name))
				throw new Error("目标 Area 堆叠已满")
			us.grid = area_grid(name)
			us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
			us.moves_left = 0
			us.moved_steps = (us.moved_steps || 0) + 1
			us.moved = true
			us.rail_loaded = true
			state.sel = null
			state.rail_steps = 0
			state.log.push(">" + u.name + " 铁路运输至 " + name)
			if (spend_shq_cmd_n(state, cost))
				state.shq_advance = null
			return state
		}
		{
			const rng = unit_move_range(state, u, us)
			if (rng && !rng.has(target))
				throw new Error("Invalid action: 目标格超出该国单位的限制范围")
		}
		if (rail_target_has_enemy(state, target))
			throw new Error("Invalid action: 铁路运输不能接战（目标格含敌方单位）")
		if (is_retreat_locked(state, target))
			throw new Error("Invalid action: 该格已有撤退标记，本移动阶段不能移入")
		us.grid = target
		us.moves_left = 0
		us.moved_steps = (us.moved_steps || 0) + 1
		/* 9.2：铁路运输后本回合不能再普通移动，也不能再次铁路运输 */
		us.moved = true
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1

		us.rail_loaded = true
		state.sel = null
		state.rail_steps = 0

		if (spend_shq_cmd_n(state, cost))
			state.shq_advance = null
		return state
	}

	if (action === "airdrop_move") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "movement" && state.phase !== "blitz_move")
			throw new Error("当前不是移动阶段，不能空降")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "空降")
		const am = state.airdrop_mode
		if (!am)
			throw new Error("当前不在空降模式")
		const us = state.sel && state.units.find(x => x.id === state.sel)
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u || u.type !== "伞兵")
			throw new Error("请先点选与空降HQ同格的伞兵单位")
		if (para_is_grounded(state, u))
			throw new Error("14.6：该伞兵已 Grounded，不能空降")
		if (us.grid !== am.src)
			throw new Error("该伞兵不在空降 HQ 所在格")
		if (us.moved || (us.moved_steps || 0) > 0)
			throw new Error("该伞兵本移动阶段已移动过")
		const ord = state.hq_orders && state.hq_orders[am.hq]
		if (!ord || ord.kind !== "airdrop" || state.airdrop_hq !== am.hq)
			throw new Error("空降命令已失效")
		/* 14.21：闪击空降 HQ 每阶段各 1 次（移动阶段第 1 次、闪击阶段第 2 次） */
		const drops = (state.airdrop_drops || {})[am.hq] || 0
		if (state.phase === "blitz_move") {
			if (!ord.blitz || drops !== 1)
				throw new Error("闪击空降：闪击阶段只能空降 1 次")
		} else if (drops !== 0)
			throw new Error("该 HQ 的空降命令已使用过")
		const grid = String(arg)
		const radius = (ord.lv || 0) * (ord.shq ? 2 : 1)
		if (!airdrop_targets(state, am.src, radius).includes(grid))
			throw new Error("目标格超出空降范围或不合法（纯海洋格与山地格除外）")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))

		const from = us.grid
		us.moves_left = 0
		us.moved_steps = (us.moved_steps || 0) + 1
		us.grid = grid
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
		us.moved = true
		/* 空降单位加盖「空降单位.png」图层；空降移动的接战/脱战不占用
		 * 任何格边限制，故不记录 edge_crossings */
		us.airdrop_unit = true
		us.airdrop_from = am.src
		/* 21.392/21.472：落点在 MF/NF ⇒ 必须是与同格海上登陆的组合（7.65/14.42） */
		const dropFront = grand_front_of_hex(grid)
		if (dropFront === "MF" || dropFront === "NF") {
			state.combined_drop = {
				hex: grid, paras: us.id, side: action_side(state), phase: state.phase,
			}
			state.log.push(">21.392/21.472：伞兵空降 " + hex_name(grid) +
				"，与海上登陆组成组合突击（7.65：Repulse 骰取最低值 1）")
		}

		/* 20.72 Eben Emael：敌伞兵在列日(1316)接战 → 列日要塞失去要塞能力（变步兵） */
		if (grid === "1316") {
			const fort = state.units.find(x => x.id === "128" && x.grid === "1316")
			if (fort && !fort.fort_broken) {
				fort.fort_broken = true
				state.log.push(">20.72 列日要塞被空降突击，失去要塞能力")
			}
		}

		const entered_enemy = state.units.some(x => x.grid === grid &&
			side_of_unit(UNITS_BY_ID[x.id]) !== action_side(state))
		if (entered_enemy) {
			us.engage_from = from
			/* 空降接战：首次接战（该格在本阶段开始前未交战）时放置突击
			 * 标记；既有 battle 标记不替换、既有突击标记不被动。 */
			if (is_engagement_hex(state, grid) && !engagements_at_start(state).has(grid)) {
				const prev_type = (state.battles || {})[grid]
				const placed_type = prev_type === "battle" ? "battle" : "assault"
				state.battles = { ...(state.battles || {}), [grid]: placed_type }
				state.auto_battles = { ...(state.auto_battles || {}), [grid]: true }
			}
		}
		/* 14.21：普通空降 HQ 只服务一次；闪击空降 HQ 保留到闪击阶段 */
		state.airdrop_drops = { ...(state.airdrop_drops || {}), [am.hq]: drops + 1 }
		state.airdrop_mode = null
		if (!(ord.blitz && drops + 1 < 2))
			state.airdrop_hq = null
		state.sel = null
		state.log.push(">" + u.name + " 空降至 " + hex_name(grid))
		return state
	}

	if (action === "finish_unit_move") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "movement" && state.phase !== "blitz_move")
			throw new Error("当前不是单位移动环节，不能完成单位移动")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "完成单位移动")
		if (state.sel)
			throw new Error("请先用「停止」结束当前选中单位的移动")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))

		const moved = state.units.filter(us => {
			const u = UNITS_BY_ID[us.id]
			return side_of_unit(u) === action_side(state) && on_map(us.grid) &&
				us.moved_steps > 0 && us.grid !== us.phase_start
		}).length

		state.log.push(">" + action_side(state) + "玩家移动了" + moved + "个单位")
		state.sel = null

		/* 20.921：盟军不得在委任地基地外驻留——移动结束时若有违规单位，
		 * 先挂起等待玩家选择「撤回」或「宣战（背叛）」。 */
		if (action_side(state) === "AP") {
			const off = mandate_residency_offenders(state)
			if (off.length) {
				state.pending_mandate = {
					units: off.map(us => us.id),
					mandates: [ ...new Set(off.map(us => mandate_of_hex(us.grid))
						.filter(Boolean)) ],
				}
				state.log.push(">20.921：盟军单位在委任地基地外驻留，需选择撤回或宣战")
				return state
			}
			state.pending_mandate = null
		}
		return finish_unit_move_tail(state)
	}

	if (action === "mandate_resolve") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "movement" && state.phase !== "blitz_move")
			throw new Error("当前不是单位移动环节")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "完成单位移动")
		const pm = state.pending_mandate
		if (!pm)
			throw new Error("当前没有待处理的委任地驻留")
		const choice = String(arg || "")
		if (choice === "withdraw") {
			/* 用户 2026-11-12 口径：对话框里的「撤回」= 工具栏「撤回」(undo)，
			 * 即撤销本次「完成单位移动」，回到移动阶段由玩家自己把单位移出基地外。 */
			if (!state.undo.length)
				throw new Error("没有可撤回的指令")
			const remaining = state.undo
			const snap = remaining.pop()
			for (const k in state)
				delete state[k]
			Object.assign(state, snap)
			state.undo = remaining
			state.log.push(">20.921：撤回（撤销「完成单位移动」；" +
				"请把基地外的单位移走或对其宣战）")
			return state
		} else if (choice.indexOf("dow:") === 0) {
			const nation = choice.slice(4)
			if (pm.mandates.indexOf(nation) === -1)
				throw new Error("该委任地不在待处理清单中")
			declare_war_on(state, "AP", nation)
			/* 16.41：盟军对委任地宣战即构成背叛（即便该地当前由盟军控制，
			 * declare_war_on 不会自行判为背叛，这里显式记录）。 */
			state.betrayed = state.betrayed || {}
			state.betrayed.AP = true
			state.log.push(">16.41：盟军背叛（对" + nation + "宣战），后续联盟反应与 DE 骰受罚")
			state.log.push(">20.921：盟军对" + nation + "宣战，构成背叛")
		} else {
			throw new Error("Invalid action: 未知的委任地处理选项")
		}
		state.pending_mandate = null
		return finish_unit_move_tail(state)
	}

/* 16.52 之后的移动收尾（原 finish_unit_move 尾部，抽出来给
 * finish_unit_move / mandate_resolve 共用）。 */
function finish_unit_move_tail(state) {
	{
		/* 15.72：本方向移动全部结束后，统一结算海运拦截 */
		resolve_pending_interdict(state)

		state.edge_crossings = {}

		state.shq_advance = null
		state.hq_rail = null

		/* 移动阶段结束：清空空降模式/空降命令状态（空降命令只在该移动
		 * 阶段内有效，未使用则作废）。14.21：闪击空降 HQ 已空降 1 次时
		 * 保留到闪击阶段。 */
		state.airdrop_mode = null
		const pendingBlitzDrop = state.units.some(us => {
			const ord = state.hq_orders && state.hq_orders[us.id]
			return ord && ord.kind === "airdrop" && ord.blitz &&
				((state.airdrop_drops || {})[us.id] || 0) < 2
		})
		if (!pendingBlitzDrop)
			state.airdrop_hq = null

		for (const us of state.units) {
			if (on_map(us.grid) && is_active_hq(state, us)) {
				us.moves_left = weather_mp(state, us, 2)
				us.moved_steps = 0
				us.moved = false
				us.phase_start = us.grid
			}
		}

		state.phase_start_engagements = state.units
			.filter(us => on_map(us.grid))
			.map(us => us.grid)
			.filter((h, i, a) => a.indexOf(h) === i && is_engagement_hex(state, h))

		state.phase = state.phase === "blitz_move" ? "blitz_hq_move" : "hq_move"
		return state
	}
}

	if (action === "end_move") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "hq_move")
			throw new Error("当前不是 HQ/SHQ 移动环节，不能结束移动阶段")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "结束移动阶段")
		if (state.sel)
			throw new Error("请先用「停止」结束当前选中单位的移动")
		const _coopErr = coop_stay_error(state)
		if (_coopErr)
			throw new Error(_coopErr)

		if (movement_blocking_overflow(state).length)
			throw new Error("有格子超出堆叠限制，请先撤回")

		const pursuit_occurred = !!(state.retreats && Object.keys(state.retreats).length)

		if (!pursuit_occurred)
			state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))

		resolve_pursuit(state)

		update_control(state)

		enter_combat_phase(state)

		if (pursuit_occurred)
			state.undo = []
		return state
	}

	if (action === "end_blitz_move") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "blitz_hq_move")
			throw new Error("当前不是闪击 HQ/SHQ 移动环节，不能结束闪击移动阶段")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "结束闪击移动阶段")
		if (state.sel)
			throw new Error("请先用「停止」结束当前选中单位的移动")
		const _coopErrB = coop_stay_error(state)
		if (_coopErrB)
			throw new Error(_coopErrB)

		if (movement_blocking_overflow(state).length)
			throw new Error("有格子超出堆叠限制，请先撤回")

		const pursuit_occurred = !!(state.retreats && Object.keys(state.retreats).length)
		if (pursuit_occurred)
			resolve_pursuit(state)

		update_control(state)
		if (state.log.length && state.log[state.log.length - 1] !== "")
			state.log.push("")
		state.log.push("闪击战斗阶段")

		const seen = new Set()
		const engagements = []
		for (const us of state.units) {
			if (!on_map(us.grid) || seen.has(us.grid))
				continue
			seen.add(us.grid)
			if (is_engagement_hex(state, us.grid))
				engagements.push(us.grid)
		}
		state.combat_hexes = engagements
		state.sel = null

		state.edge_crossings = {}

		state.shq_advance = null
		state.hq_rail = null

		clear_rail_loaded(state, action_side(state))
		if (engagements.length) {

			const all_marked = engagements.every(h => state.battles[h])
			if (!all_marked)
				state.combat_stage = "declare"
			else if (active_hq_units(state).length) {

				state.combat_stage = "air"
				init_air_marks(state)
			} else
				state.combat_stage = "settle"
			state.phase = "blitz_battle"
		} else {
			state.log.push(">无交战格，跳过闪击战斗阶段")

			end_blitz_phase(state)
		}

		if (pursuit_occurred)
			state.undo = []
		return state
	}

	if (action === "declare_battle") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (!in_combat_phase(state) || state.combat_stage !== "declare")
			throw new Error("当前不是宣告战斗阶段，不能放置战斗标记")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "宣告战斗")
		const hex = String(arg)
		if (!(state.combat_hexes || []).includes(hex))
			throw new Error("该格不是交战格，不能放置战斗标记")
		if (state.battles[hex])
			throw new Error("该格已放置战斗标记")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))

		state.battles[hex] = "battle"
		set_battle_original(state, hex)
		return state
	}

	if (action === "select_air") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (!in_combat_phase(state) || state.combat_stage !== "air")
			throw new Error("当前不是分配空袭阶段，不能选中空袭标记")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "分配空袭")
		const id = String(arg)
		const mk = (state.air_marks || []).find(m => m.id === id)
		if (!mk)
			throw new Error("该空袭标记不存在")
		if (mk.moved)
			throw new Error("该空袭标记已移动，不能再选中")
		if (state.reinf_sel)
			state.reinf_sel = null	// 增援部署与其他选中互斥（2026-10-10）
		state.air_sel = state.air_sel === id ? null : id
		return state
	}

	if (action === "air_move") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (!in_combat_phase(state) || state.combat_stage !== "air")
			throw new Error("当前不是分配空袭阶段，不能移动空袭标记")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "分配空袭")
		const target = String(arg)
		const mk = state.air_sel && (state.air_marks || []).find(m => m.id === state.air_sel)
		if (!mk)
			throw new Error("请先选中一个空袭标记")
		if (mk.moved)
			throw new Error("该空袭标记已移动，不能再移动")
		if (target === mk.hex)
			throw new Error("目标格就是空袭标记当前所在格")
		if (!air_target_hexes(state, mk).includes(target))
			throw new Error("目标格不在该空袭标记的投送范围内或不符合投送条件")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		mk.hex = target
		mk.moved = true
		state.air_sel = null
		return state
	}

	if (action === "cancel_air") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (!in_combat_phase(state) || state.combat_stage !== "air")
			throw new Error("当前不是分配空袭阶段，不能放弃空袭")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "放弃空袭")
		const id = state.air_sel
		const mk = id && (state.air_marks || []).find(m => m.id === id)
		if (!mk)
			throw new Error("请先选中一个空袭标记")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		state.air_marks = (state.air_marks || []).filter(m => m.id !== id)
		state.air_sel = null
		return state
	}

	if (action === "confirm_air") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (!in_combat_phase(state) || state.combat_stage !== "air")
			throw new Error("当前不是分配空袭阶段，不能确认空袭")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "确认空袭")
		if (state.air_sel)
			throw new Error("已选中空袭标记，请先移动它或取消选中")
		state.combat_stage = "settle"

		if (state.air_marks)
			state.air_marks = state.air_marks.filter(
				m => (state.battles || {})[m.hex])
		return state
	}

	if (action === "end_combat") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (!in_combat_phase(state) || state.combat_stage !== "declare")
			throw new Error("当前不是宣告战斗阶段，不能结束战斗阶段")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "结束战斗阶段")
		if (Object.keys(state.battles).length)
			throw new Error("已宣告战斗，请先确认战斗或撤回战斗标记")

		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		state.log.push("没有宣告任何战斗")

		if (state.phase === "blitz_battle")
			end_blitz_phase(state)
		else
			end_combat_phase(state)
		return state
	}

	if (action === "ground_paras") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前不是生产阶段，不能 Ground 伞兵")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side) + "生产")
		if (state.paras_grounded && state.paras_grounded[side])
			throw new Error("该方伞兵已经 Grounded")
		if (!state.units.some(us => on_map(us.grid) &&
			(UNITS_BY_ID[us.id] || {}).type === "伞兵" &&
			side_of_unit(UNITS_BY_ID[us.id]) === side))
			throw new Error("该方没有伞兵单位")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		ground_paras(state, side)
		return state
	}

	if (action === "remove_bh") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "supply")
			throw new Error("15.62：只能在补给阶段移除 BH")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side))
		const hex = String(arg)
		const b = (state.beachheads || []).find(x => x.hex === hex && x.side === side)
		if (!b)
			throw new Error("该格没有己方 BH")
		if (is_engagement_hex(state, hex))
			throw new Error("15.62：交战中的 BH 不能移除")
		sync_bh_counts(state)
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		const c = b.bh && (state.bh_counters || []).find(x => x.id === b.bh)
		if (c) {
			c.status = "prep"
			c.hex = ""
		}
		state.beachheads = (state.beachheads || []).filter(x => x !== b)
		sync_bh_counts(state)
		state.log.push(">移除滩头 " + hex_name(hex) + "（BH 回到 Prep，不花 PP）")
		return state
	}

	if (action === "build_bh") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前不是生产阶段，不能建造 BeachHead")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side) + "生产")
		if (side !== "AP" && side !== "SU")
			throw new Error("只有盟军/苏军有 BeachHead")
		if (current_pp(state, side) < 20)
			throw new Error("建造 BeachHead 需要 20 PP")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		spend_pp(state, side, side === "SU" ? "EF" : "WF", 20)
		const up = bh_counter_of(state, side, "prep")
		if (!up)
			throw new Error("没有 Prep BH 可升级；可先用重建 BH 补充 Prep")
		up.status = "ready"
		sync_bh_counts(state)
		state.log.push(">" + side_label(side) + " 将 1 个 BH 升级为 Ready（20 PP）")
		return state
	}

	if (action === "rebuild_bh") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前不是生产阶段，不能重建 BeachHead")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side) + "生产")
		if (side !== "AP" && side !== "SU")
			throw new Error("只有盟军/苏军有 BeachHead")
		if (!(state.bh_lost && state.bh_lost[side] > 0))
			throw new Error("没有已消灭的 BH 可重建")
		if (current_pp(state, side) < 20)
			throw new Error("重建 BeachHead 需要 20 PP")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		spend_pp(state, side, side === "SU" ? "EF" : "WF", 20)
		const back = bh_counter_of(state, side, "lost")
		if (!back)
			throw new Error("没有已消灭的 BH 可重建")
		back.status = "prep"
		sync_bh_counts(state)
		state.log.push(">" + side_label(side) + " 重建 1 个 BH 至 Prep（20 PP）")
		return state
	}

	if (action === "advance_reinf") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前不是生产阶段，不能提前增援")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side) + "生产")
		const id = String(arg)
		if (advance_reinf_args(state, side).indexOf(id) === -1)
			throw new Error("该增援当前不能提前到达")
		const u = UNITS_BY_ID[id]
		const entry = (scenario_delayed(state) || []).find(e => String(e.id) === id)
		const cost = rebuild_cost_of(u, side, state)
		if (cost == null || current_pp(state, side) < cost)
			throw new Error("PP 不足，无法提前增援")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		spend_pp(state, side, side === "SU" ? "EF" : "WF", cost)
		const hex = DEPLOY_HEXES[side]
		let seq = state.units.reduce((m, us) => Math.max(m, us.entry || 0), 0)
		state.units.push({
			id, grid: hex, level: +(entry ? entry.level : u.level) || 1,
			entry: ++seq, arrived_ym: current_ym_key(state),
		})
		state.advanced_reinf_done = true
		state.log.push(">" + u.name + " 提前到达（支付 cadre " + cost + " PP）")
		return state
	}

	if (action === "disband_unit") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前不是生产阶段，不能解散")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side) + "生产")
		const us = state.units.find(x => x.id === String(arg))
		const u = us && UNITS_BY_ID[us.id]
		if (!us || !u || !on_map(us.grid))
			throw new Error("只能解散地图上的单位")
		if (side_of_unit(u) !== side)
			throw new Error("只能解散己方单位")
		if (DISBAND_EXEMPT_NATIONS.includes(u.nation))
			throw new Error("Minor Power 单位不能自愿解散")
		if (state.disbanded && state.disbanded[us.id])
			throw new Error("该单位本生产阶段已解散")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		eliminate_unit(state, us)
		if (on_map(us.grid)) {
			const pan = data.panel_cells_by_name["AP阵亡格1"]
			if (pan)
				us.grid = String(pan.id)
		}
		state.sel = null
		state.disbanded = state.disbanded || {}
		state.disbanded[us.id] = true
		/* 16.732：铁托自愿解散（非被消灭）→ 3 个月后开始的季节复出 */
		if (String(us.id) === TITO_ID) {
			const due = tito_return_month(state)
			state.tito_return = { due }
			state.log.push(">16.732：铁托自愿解散，将在 " +
				tito_month_label(due) + " 开始的季节复出")
		}
		state.log.push(">" + u.name + " 自愿解散（本阶段不能重建）")
		return state
	}

	if (action === "restore_unit") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前不是生产阶段，不能恢复兵力")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side) + "恢复兵力")
		if (state.v_elim)
			throw new Error("自愿消灭模式中不能恢复兵力，请先撤回退出")
		if (!restorable_units(state, side).includes(arg))
			throw new Error("该单位当前不能恢复兵力（兵力已满/PP不足/交战格/本阶段已恢复过）")
		const us = state.units.find(x => x.id === arg)
		const u = UNITS_BY_ID[us.id]
		/* 11.8：到达/重建当月不能 build up。 */
		if (us.arrived_ym && us.arrived_ym === current_ym_key(state))
			throw new Error("11.8：该单位在到达/重建当月不能增加兵力")
		if (is_ss_unit(u) &&
			(state.ss_front && state.ss_front[grand_front_of_hex(us.grid)]) >= 1)
			throw new Error("每条战线每月只能建造 1 个 SS step")
		const cost = unit_cost_total(state, side, u, us.grid, false)

		state.undo.push(JSON.parse(JSON.stringify({
			...state, undo: undefined, rebuild_sel: null
		})))
		us.level = +us.level + 1
		const spendFront = area_of_grid(us.grid)
			? (side === "SU" ? "EF" : "WF")
			: grand_front_of_hex(us.grid)
		spend_unit_pp(state, side, u, spendFront, cost)
		state.restored[us.id] = true

		if (is_ss_unit(u)) {
			state.ss_restored = (state.ss_restored || 0) + 1
			const f = grand_front_of_hex(us.grid)
			state.ss_front = state.ss_front || {}
			state.ss_front[f] = (state.ss_front[f] || 0) + 1
		}

		return state
	}

	if (action === "select_rebuild") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前不是生产阶段，不能重建单位")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side) + "重建单位")
		if (state.v_elim)
			throw new Error("自愿消灭模式中不能重建，请先撤回退出")
		const id = String(arg)
		if (!rebuildable_units(state, side).includes(id))
			throw new Error("该单位当前不能重建（不在阵亡区/PP不足/无合法重建位置）")
		if (state.reinf_sel)
			state.reinf_sel = null
		state.rebuild_sel = state.rebuild_sel === id ? null : id
		return state
	}

	if (action === "rebuild_unit") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前不是生产阶段，不能重建单位")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side) + "重建单位")
		if (state.v_elim)
			throw new Error("自愿消灭模式中不能重建，请先撤回退出")
		const id = state.rebuild_sel
		if (!id)
			throw new Error("请先选中一个待重建的阵亡区单位")
		const us = state.units.find(x => x.id === id)
		if (!us)
			throw new Error("待重建的单位不存在")
		const u = UNITS_BY_ID[us.id]
		const target = String(arg)
		if (!rebuild_targets(state, side, u).includes(target))
			throw new Error("目标格不是该单位的合法重建位置（控制/交战/铁路网/数量上限）")
		if (is_ss_unit(u) &&
			(state.ss_front && state.ss_front[grand_front_of_hex(target)]) >= 1)
			throw new Error("每条战线每月只能建造 1 个 SS step")
		const cost = unit_cost_total(state, side, u, target, true)

		state.undo.push(JSON.parse(JSON.stringify({
			...state, undo: undefined, rebuild_sel: null
		})))
		us.grid = target
		us.level = +u.level_min
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
		us.arrived_ym = current_ym_key(state)
		const spendFront = area_of_grid(target)
			? (side === "SU" ? "EF" : "WF")
			: grand_front_of_hex(target)
		spend_unit_pp(state, side, u, spendFront, cost)
		state.rebuilt_at[target] = (state.rebuilt_at[target] || 0) + 1
		state.restored[us.id] = true

		if (is_ss_unit(u)) {
			state.ss_restored = (state.ss_restored || 0) + 1
			const f = grand_front_of_hex(target)
			state.ss_front = state.ss_front || {}
			state.ss_front[f] = (state.ss_front[f] || 0) + 1
		}

		state.rebuild_sel = null

		return state
	}

	if (action === "build_volunteer") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前不是生产阶段，不能建造志愿军")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side) + "生产")
		if (state.v_elim)
			throw new Error("自愿消灭模式中不能建造，请先撤回退出")
		const id = String(arg)
		if (!volunteer_build_targets(state, side).includes(id))
			throw new Error("该志愿军当前不能在首都建造（控制/补给/PP/名额）")
		const vb = state.volunteer_build || {}
		const nation = Object.keys(vb).find(n => vb[n] === id)
		const u = UNITS_BY_ID[id]
		const target = CAPITAL_HEX_OF_NATION.get(nation)
		const cost = unit_cost_total(state, side, u, target, true)
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		let us = state.units.find(x => x.id === id)
		if (!us) {
			us = { id, grid: target, level: +u.level_min, entry: 0 }
			state.units.push(us)
		}
		us.grid = target
		us.level = +u.level_min
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
		us.arrived_ym = current_ym_key(state)
		us.volunteer = { nation, home: "adjacent" }
		spend_unit_pp(state, side, u, grand_front_of_hex(target), cost)
		state.rebuilt_at[target] = (state.rebuilt_at[target] || 0) + 1
		state.restored[id] = true
		delete state.volunteer_build[nation]
		state.log.push(">16.84：" + u.name + " 在 " + hex_name(target) +
			" 建造（志愿军，" + cost + " PP）")
		return state
	}

	if (action === "build_republican") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前不是生产阶段，不能组建共和卫戍")
		const side = action_side(state)
		if (side !== "AP")
			throw new Error("17.7 只有盟军可以组建西班牙共和卫戍")
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side) + "生产")
		if (state.v_elim)
			throw new Error("自愿消灭模式中不能建造，请先撤回退出")
		const hex = String(arg)
		if (!SPANISH_RED_CITIES.has(hex))
			throw new Error("17.7 只能在红色（共和派）城市组建共和卫戍")
		/* 17.7：只能在「轴心/国民派西班牙」的红色城市举事 */
		if (spain_side(state) === "AP")
			throw new Error("17.7 西班牙已属盟军，不能组建共和卫戍")
		if ((state.control || {})[hex] !== "AP")
			throw new Error("17.7 该城市必须由盟军控制")
		if (is_engagement_hex(state, hex))
			throw new Error("17.7 交战中不能组建")
		const limit = SPANISH_RED_MAJOR.has(hex) ? 2 : 1
		const have = state.units.filter(us => us.grid === hex &&
			SPANISH_REP_IDS.has(String(us.id))).length
		if (have >= limit)
			throw new Error("17.7 该城已达上限（大城市 2 / 小城市 1）")
		const freeId = [ ...SPANISH_REP_IDS ].find(id => {
			const us = state.units.find(x => x.id === id)
			return !us || !on_map(us.grid)
		})
		if (!freeId)
			throw new Error("17.7 没有可用的共和卫戍算子")
		const u = UNITS_BY_ID[freeId]
		const cost = unit_cost_total(state, "AP", u, hex, true)
		if (current_pp(state, "AP") < cost)
			throw new Error("PP 不足（需要 " + cost + " PP）")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		let us = state.units.find(x => x.id === freeId)
		if (!us) {
			us = { id: freeId, grid: hex, level: +u.level_min, entry: 0 }
			state.units.push(us)
		}
		us.grid = hex
		us.level = +u.level_min
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
		us.arrived_ym = current_ym_key(state)
		/* 17.7：限定在大西班牙及相邻格活动，按伦敦补给 */
		us.volunteer = { nation: "西班牙", home: "adjacent" }
		us.spanish_rep = true
		spend_unit_pp(state, "AP", u, grand_front_of_hex(hex), cost)
		state.restored[freeId] = true
		state.log.push(">17.7：西班牙共和卫戍在 " + hex_name(hex) +
			" 组建（" + cost + " PP）")
		return state
	}

	if (action === "build_nationalist") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前不是生产阶段，不能组建国民卫戍")
		const side = action_side(state)
		if (side !== "AX")
			throw new Error("17.7 反向：只有轴心可以组建西班牙国民卫戍")
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side) + "生产")
		if (state.v_elim)
			throw new Error("自愿消灭模式中不能建造，请先撤回退出")
		const hex = String(arg)
		if (!SPANISH_BLACK_CITIES.has(hex))
			throw new Error("17.7 只能在黑色（国民派）城市组建国民卫戍")
		/* 17.7：只能在「共和派/盟军西班牙」的黑色城市举事 */
		if (spain_side(state) === "AX")
			throw new Error("17.7 西班牙已属轴心，不能组建国民卫戍")
		if ((state.control || {})[hex] !== "AX")
			throw new Error("17.7 该城市必须由轴心控制")
		if (is_engagement_hex(state, hex))
			throw new Error("17.7 交战中不能组建")
		const have = state.units.filter(us => us.grid === hex &&
			SPANISH_NAT_IDS.has(String(us.id))).length
		if (have >= 1)
			throw new Error("17.7 该城已达上限（黑色小城市 1）")
		const freeId = [ ...SPANISH_NAT_IDS ].find(id => {
			const us = state.units.find(x => x.id === id)
			return !us || !on_map(us.grid)
		})
		if (!freeId)
			throw new Error("17.7 没有可用的国民卫戍算子")
		const u = UNITS_BY_ID[freeId]
		const cost = unit_cost_total(state, "AX", u, hex, true)
		if (current_pp(state, "AX") < cost)
			throw new Error("PP 不足（需要 " + cost + " PP）")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		let us = state.units.find(x => x.id === freeId)
		if (!us) {
			us = { id: freeId, grid: hex, level: +u.level_min, entry: 0 }
			state.units.push(us)
		}
		us.grid = hex
		us.level = +u.level_min
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
		us.arrived_ym = current_ym_key(state)
		us.volunteer = { nation: "西班牙", home: "adjacent" }
		us.spanish_nat = true
		spend_unit_pp(state, "AX", u, grand_front_of_hex(hex), cost)
		state.restored[freeId] = true
		state.log.push(">17.7：西班牙国民卫戍在 " + hex_name(hex) +
			" 组建（" + cost + " PP）")
		return state
	}

	if (action === "select_reinforce") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		/* 2026-10-11 用户定义修正：仅生产阶段（己方生产时）开放部署交互；
		 * 初设阶段经 select_unit/move 的待部署格判定，不经过本动作。 */
		if (state.phase !== "production")
			throw new Error("当前阶段不能部署增援")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side) + "部署增援")
		if (state.v_elim)
			throw new Error("自愿消灭模式中不能部署增援，请先撤回退出")
		const id = String(arg)
		if (!pending_reinforcements(state, side).includes(id))
			throw new Error("该单位当前不能部署（不在待部署增援格内）")
		/* 增援部署与其他「选中会话」互斥：选中增援即取消先前选中的单位/击退
		 * 单位/待重建单位/空袭标记，避免两套黄框并存。 */
		if (state.sel)
			state.sel = null
		if (state.push_sel)
			state.push_sel = null
		if (state.rebuild_sel)
			state.rebuild_sel = null
		if (state.air_sel)
			state.air_sel = null
		state.reinf_sel = state.reinf_sel === id ? null : id
		return state
	}

	if (action === "deploy_reinforce") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前阶段不能部署增援")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side) + "部署增援")
		if (state.v_elim)
			throw new Error("自愿消灭模式中不能部署增援，请先撤回退出")
		const id = state.reinf_sel
		if (!id)
			throw new Error("请先选中一个待部署的增援单位")
		const us = state.units.find(x => x.id === id)
		if (!us)
			throw new Error("待部署的增援单位不存在")
		const u = UNITS_BY_ID[us.id]
		const target = String(arg)
		if (!reinf_deploy_targets(state, side, u).includes(target))
			throw new Error("目标格不是该单位的合法部署位置（控制/交战/铁路网/数量上限）")

		state.undo.push(JSON.parse(JSON.stringify({
			...state, undo: undefined, rebuild_sel: null, reinf_sel: null
		})))
		us.grid = target
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
		state.rebuilt_at[target] = (state.rebuilt_at[target] || 0) + 1
		state.restored[us.id] = true
		state.reinf_sel = null

		return state
	}

	if (action === "v_elim") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前不是生产阶段，不能进入自愿消灭模式")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side) + "进入自愿消灭模式")
		if (state.rebuild_sel || state.reinf_sel)
			throw new Error("已选中待重建/增援单位，不能进入自愿消灭模式")
		if (state.v_elim)
			throw new Error("已在自愿消灭模式中")

		state.undo.push(JSON.parse(JSON.stringify({
			...state, undo: undefined, rebuild_sel: null
		})))
		state.v_elim = true
		return state
	}

	if (action === "eliminate_unit") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前不是生产阶段，不能自愿消灭")
		const side = action_side(state)
		if (state.active !== current || SIDE_OF_ROLE[current] !== side)
			throw new Error("还没轮到" + side_label(side) + "自愿消灭")
		if (!state.v_elim)
			throw new Error("当前不在自愿消灭模式中")
		const id = String(arg)
		const us = state.units.find(x => x.id === id)
		if (!us || !on_map(us.grid) || side_of_unit(UNITS_BY_ID[us.id]) !== side)
			throw new Error("该单位不能自愿消灭（不在地图上或不是己方单位）")
		const u = UNITS_BY_ID[us.id]

		state.undo.push(JSON.parse(JSON.stringify({
			...state, undo: undefined, rebuild_sel: null
		})))
		const res = data.eliminated.findFor(u,
			n => (data.nations_by_code[n] || {}).side)
		const pan = res && data.panel_cells_by_name[res.cell]
		if (!pan)
			throw new Error("该单位没有对应的阵亡区域格")
		us.grid = String(pan.id)
		if (state.revealed && state.revealed[id])
			delete state.revealed[id]
		state.v_eliminated[id] = true

		mark_siege_gun_lost(state, us)

		mark_perm_restricted(state, us)
		state.v_elim = false

		return state
	}

	if (action === "allocate_pp") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前不是生产阶段，不能调整分配")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "调整分配")
		const side = action_side(state)
		if (side === "SU")
			throw new Error("苏联不做 PP 分配")
		const m = /^(EF|MF)([+-])(\d+)$/.exec(String(arg))
		if (!m)
			throw new Error("Invalid action: 分配参数格式应为 EF+10 / EF-10 / MF+5 / MF-5")
		const target = m[1]
		const sign = m[2]
		const amt = +m[3]
		if (!(state.front_active && state.front_active[target]))
			throw new Error(target + " 战线尚未激活，不能分配")
		if (amt !== alloc_step_of(target))
			throw new Error(target + " 的分配步长必须是 " + alloc_step_of(target) + " PP")
		const fp = state.front_pp[side]
		const al = state.alloc[side]
		const cur = al[target] || 0
		if (sign === "+") {
			if (cur + amt > alloc_cap_of(state, side, target))
				throw new Error(target + " 分配上限为 " + alloc_cap_of(state, side, target) + " PP")
			if ((fp.WF || 0) < amt)
				throw new Error("WF 可用 PP 不足 " + amt)
			state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
			fp.WF -= amt
			fp[target] = (fp[target] || 0) + amt
			al[target] = cur + amt
			state.log.push(">" + side_label(side) + " 将 " + amt + " PP 从 WF 分配到 " + target +
				"（" + target + "=" + al[target] + "）")
		} else {
			if (cur < amt)
				throw new Error(target + " 当前分配不足 " + amt + " PP")
			if ((fp[target] || 0) < amt)
				throw new Error(target + " 可用 PP 不足 " + amt)
			state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
			fp[target] -= amt
			fp.WF = (fp.WF || 0) + amt
			al[target] = cur - amt
			state.log.push(">" + side_label(side) + " 将 " + amt + " PP 从 " + target + " 撤回 WF" +
				"（" + target + "=" + al[target] + "）")
		}
		state.pp[side] = fp.WF + fp.EF + fp.MF + fp.NF
		return state
	}

	if (action === "transfer_pp") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前不是生产阶段，不能转移 PP")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "转移 PP")
		const side = action_side(state)
		const raw = String(arg)
		const parts = raw.indexOf(">") === -1 ? [ "WF", raw ] : raw.split(">")
		const from = parts[0], target = parts[1]
		if (transfer_args(state, side).indexOf(raw) === -1 &&
			transfer_args(state, side).indexOf(from + ">" + target) === -1)
			throw new Error("不能从 " + from + " 向 " + target + " 转移 PP")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		const fp = state.front_pp[side]
		fp[from] -= 10
		state.transfers = state.transfers || []
		/* 11.62：进入 MF 的 Transfer 受 Shipping Losses；
		 * 盟军 WF→Soviet 经 Arctic Convoy，Axis 控制 Narvik 时受损失。 */
		const narvik = (state.control || {})["0317"] === "AX"
		const via = target === "SU" ? soviet_transfer_route(state) : null
		const lossy = target === "MF" ||
			(side === "AP" && from === "WF" && target === "EF" && narvik) ||
			(target === "SU" && via === "arctic" && narvik)
		state.transfers.push({
			side, from, to: target, via,
			due: (state.date_idx || 0) + 2,
			amount: lossy ? null : 5,
		})
		state.pp[side] = fp.WF + fp.EF + fp.MF + fp.NF
		state.log.push(">" + side_label(side) + " 从 " + from + " 向 " + target +
			" 转移 10 PP（下月到达" + (lossy ? "，受 Shipping Losses" : "") + "）")
		return state
	}

	if (action === "finish_production") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "production")
			throw new Error("当前不是生产阶段，不能完成生产")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "完成生产")
		if (state.v_elim)
			throw new Error("自愿消灭模式中不能完成生产，请先撤回退出")
		const side = action_side(state)

		/* 未部署的增援保留在待部署增援格（2026-10-10 用户定义：不跨月迁移、
		 * 各月增援固定驻留在待部署格），玩家可在后续生产/初设阶段随时部署。 */

		let used
		if (state.engine === "grand") {
			/* 11.4：全部花掉，或全部存下；有支出则余额作废。 */
			const start = (state.pp_start && typeof state.pp_start[side] === "number")
				? state.pp_start[side] : current_pp(state, side)
			used = start - current_pp(state, side)
			if (side === "SU")
				state.flags.soviet_reserved_pp = current_pp(state, "SU")
			state.pp[side] = used === 0 ? current_pp(state, side) : 0
			/* 有支出则各战线余额一并作废（11.4） */
			if (used !== 0 && state.front_pp && state.front_pp[side])
				state.front_pp[side] = { WF: 0, EF: 0, MF: 0, NF: 0 }
		} else {
			used = theoretical_pp(state, side) - current_pp(state, side)
			state.pp[side] = theoretical_pp(state, side)
		}
		state.log.push(">" + side_name_of_seat(state.active) + "使用了" + used + "点PP")
		/* 2026-10-21：生产按剧本席位顺序（AX→AP→SU）依次进行，末席结束后
		 * 才清理无法补员标签并进入天气/指挥。东线两席行为不变。 */
		const prod_seats = scenario_seats(state.scenario)
		const pi = prod_seats.indexOf(state.active)
		if (pi >= 0 && pi < prod_seats.length - 1) {
			state.active = prod_seats[pi + 1]
			state.sel = null
			state.undo = []
			state.rebuild_sel = null
			state.reinf_sel = null
		} else {
			state.unrestorable = {}
			if (state.engine === "grand") {
				enter_diplomacy_phase(state)
			} else {
				enter_weather_phase(state)
				enter_command_phase(state, weather_first_role(state))
			}
		}
		return state
	}

	if (action === "confirm_battle") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (!in_combat_phase(state) || state.combat_stage !== "declare")
			throw new Error("当前不是宣告战斗阶段，不能确认战斗")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "确认战斗")
		if (!Object.keys(state.battles).length)
			throw new Error("尚未宣告任何战斗，不能确认战斗")

		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))

		if (active_hq_units(state).length) {
			state.combat_stage = "air"
			init_air_marks(state)
		} else {
			state.combat_stage = "settle"
		}
		return state
	}

	function advance_battle(state) {
		const atk = state.attack
		if (atk.step === "def_fire") {
			if (atk.def_total > 0) {
				state.resolve = { hex: atk.hex, total: atk.def_total, taken: 0, loser: "atk" }
				return
			}
			atk.step = "atk_fire"
		}

		const atkSide = SIDE_OF_ROLE[state.active]
		const atkUnits = state.units.filter(us => us.grid === atk.hex &&
			side_of_unit(UNITS_BY_ID[us.id]) === atkSide)
		const shooters = atkUnits.filter(us =>
			attack_fire_at(state, us) !== "无")
		if (!shooters.length) {

			finish_battle(state)
			return
		}
		state.log.push("攻击方开火：")
		let total = 0
		for (const us of shooters) {

			const fp = attacker_firepower(state, us, atkSide, atk.hex)
			const rolls = []
			for (let i = 0; i < us.level; i++)
				rolls.push(rng_d6(state))
			rolls.sort((a, b) => b - a)
			/* 7.7：盟军（英/美）掷出投降区间 → 该战斗内该国全部单位消灭 */
			capitulation_check(state, atk.hex, (UNITS_BY_ID[us.id] || {}).nation, rolls)
			total += fire_hits(fp, rolls)
			state.log.push(">" + UNITS_BY_ID[us.id].name + "(" + fp + ")：" + rolls.join("/"))
		}

		const conv = convert_def_loss(atk.adv, total, atk.carry || 0)
		atk.carry = 0
		if (conv.loss > 0) {
			state.resolve = { hex: atk.hex, total: conv.loss, taken: 0, loser: "def" }

			enter_def_loss(state)
			auto_zero_def_loss(state)
		} else {

			finish_battle(state)
		}
	}

	function defender_fire(state) {
		const atk = state.attack
		const atkSide = SIDE_OF_ROLE[state.active]
		const defSide = defender_side_at(state, atk.hex, atkSide)
		atk.step = "def_fire"
		state.log.push("防御方开火：")
		let def_total = 0

		const is_assault = (state.battles || {})[atk.hex] === "assault"
		const push_range = assault_push_range(state, atk.hex)
		let push_total = 0

		const boostId = fortress_fire_boost_unit(state, atk.hex, defSide)
		const defUnits = state.units.filter(us => us.grid === atk.hex &&
			side_of_unit(UNITS_BY_ID[us.id]) === defSide)
		for (const us of defUnits) {
			const fp = us.id === boostId ? "TF" : defense_fire_at(state, us)
			if (fp === "无")
				continue
			/* 7.7：Ambivalent 单位对盟军突击只在掷 1 时击退 */
			const pr = repulse_range_for(state, us, atkSide, push_range)
			const rolls = []
			for (let i = 0; i < us.level; i++) {
				const r = rng_d6(state)
				rolls.push(r)
				if (is_assault && r <= pr)
					push_total += 1
			}
			rolls.sort((a, b) => b - a)
			/* 20.486 侧栏：盟军以 DR 1 击退维希突击 → 维希单位投降（7.7） */
			vichy_repulse_capitulation(state, atk.hex, defSide, rolls)
			def_total += fire_hits(fp, rolls)
			state.log.push(">" + UNITS_BY_ID[us.id].name + "(" + fp + ")：" + rolls.join("/"))
		}
		/* 20.486：维希单位全部投降后，进攻方已不存在 → 战斗立即结束 */
		if (!state.units.some(us => us.grid === atk.hex &&
			side_of_unit(UNITS_BY_ID[us.id]) === atkSide)) {
			state.log.push(">进攻方因投降全灭，战斗结束")
			finish_battle(state)
			return state
		}
		atk.def_total = def_total
		if (is_assault && push_total > 0) {

			state.resolve = {
				hex: atk.hex, total: def_total, taken: 0, loser: "atk",
				push: { total: push_total, taken: 0, ids: [] },
			}
			atk.step = "push"
			return state
		}
		advance_battle(state)
	}

	function enter_def_loss(state) {
		/* 三席：承损方由交战格内实际守方决定（AX 的对手可能是 AP 或 SU） */
		const defSide = defender_side_at(state, state.attack.hex, atk_side(state))
		state.resolve.defender = defSide
		state.active = Object.keys(SIDE_OF_ROLE)
			.find(k => SIDE_OF_ROLE[k] === defSide) || state.turn_side
	}

	/* 防御方已无任何单位可承受损失时，未承受的损失直接归零并继续战斗，
	 * 不再要求防御方玩家逐点确认。 */
	function auto_zero_def_loss(state) {
		const rs = state.resolve
		if (!rs || rs.loser !== "def" || rs.taken >= rs.total)
			return false
		if (loss_target_ids(state, rs).length)
			return false
		state.log.push(">防御方已无单位可承受损失，剩余 " +
			(rs.total - rs.taken) + " 点损失归零")
		rs.taken = rs.total
		delete state.resolve
		state.active = state.turn_side
		if (state.attack.step === "air")
			defender_fire(state)
		else
			finish_battle(state)
		return true
	}

	function finish_battle(state) {
		const hex = state.attack.hex

		state.log.push("总结：")
		state.log.push(">攻击方损失" + (state.attack.atk_loss || 0) + "兵力")
		state.log.push(">防御方损失" + (state.attack.def_loss || 0) + "兵力")

		if (state.battles[hex] === "assault") {
			const atkSide = atk_side(state)
			const still = state.units.some(us => us.grid === hex &&
				side_of_unit(UNITS_BY_ID[us.id]) === atkSide)
			state.log.push(still ? ">突击成功！" : ">突击失败！")
		}
		state.log.push("")

		state.air_marks = (state.air_marks || []).filter(m => m.hex !== hex)

		const eng = hex_engagement(state, hex)
		if (eng)
			for (const us of state.units)
				if (us.grid === hex && side_of_unit(UNITS_BY_ID[us.id]) === eng.defender)
					delete state.revealed[us.id]

		unreveal_if_no_engagement(state, hex)
		delete state.battles[hex]
		delete state.resolve
		delete state.attack
		state.undo = []

		state.push_sel = null

		if (!Object.keys(state.battles).length) {
			if (state.phase === "blitz_battle")
				end_blitz_phase(state)
			else
				end_combat_phase(state)
		}
	}

	if (action === "resolve_battle") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (!in_combat_phase(state) || state.combat_stage !== "settle")
			throw new Error("当前不是结算战斗阶段，不能结算战斗")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "结算战斗")
		if (state.resolve || state.attack)
			throw new Error("已有一场战斗正在结算，先完成它")
		const hex = String(arg)
		if (typeof hex !== "string" || !state.battles[hex])
			throw new Error("该格没有战斗标记，不能结算战斗")
		const eng = hex_engagement(state, hex)
		if (!eng)
			throw new Error("该格已不是交战格，不能结算战斗")

		state.undo = []

		const units = state.units.filter(us => us.grid === hex)
		for (const us of units)
			state.revealed[us.id] = true

		const atkSide = SIDE_OF_ROLE[state.active]
		const defSide = defender_side_at(state, hex, atkSide)
		const atk = []
		const def = []
		for (const us of units) {
			if (side_of_unit(UNITS_BY_ID[us.id]) === atkSide)
				atk.push(us)
			else if (side_of_unit(UNITS_BY_ID[us.id]) === defSide)
				def.push(us)
		}

		const label = us => UNITS_BY_ID[us.id].name

		if (state.log.length && state.log[state.log.length - 1] !== "")
			state.log.push("")
		const box = "#" + atkSide.toLowerCase()
		state.log.push(box + " " + "@hex:" + hex + "@" + hex_name(hex))

		const support = has_combat_support(state, hex)
		const adv = defense_advantage(state, hex)
		state.log.push("攻击单位" + (support ? "" : "（无战斗支援）") + "：")
		for (const us of atk) state.log.push(">" + label(us) + "(" + us.level + ")")
		state.log.push("防御单位" + (adv === "double" ? "（双倍防御）"
			: adv === "triple" ? "（三倍防御）"
				: adv === "immune" ? "（免疫伤害）" : "") + "：")
		for (const us of def) state.log.push(">" + label(us) + "(" + us.level + ")")

		state.attack = { hex, step: "def_fire", adv, carry: 0, atk_loss: 0, def_loss: 0 }

		const air_mk = (state.air_marks || []).find(m => m.hex === hex)
		if (air_mk) {
			state.attack.step = "air"
			state.log.push("攻击方空袭：")
			let fp
			if (state.engine === "grand") {
				const targets = state.units.filter(us => us.grid === hex)
				const targetNation = targets.some(us =>
					side_of_unit(UNITS_BY_ID[us.id]) === "SU") ? "SU" : "AP"
				fp = grand_air_firepower(state, air_mk.side,
					grand_front_of_hex(hex), targetNation)
			} else {
				const airPower = (state.air_power || { AX: "DF", SU: "SF" })
				fp = airPower[air_mk.side] || "DF"
			}
			const rolls = []
			for (let i = 0; i < air_mk.level; i++)
				rolls.push(rng_d6(state))
			rolls.sort((a, b) => b - a)
			const air_total = fire_hits(fp, rolls)
			state.log.push(">" + air_mk.level + "级空袭(" + fp + ")：" + rolls.join("/"))

			const conv = convert_def_loss(adv, air_total, 0)
			state.attack.carry = conv.carry
			if (conv.loss > 0) {
				state.resolve = { hex, total: conv.loss, taken: 0, loser: "def" }

				enter_def_loss(state)
				auto_zero_def_loss(state)
				return state
			}
		}
		defender_fire(state)
		return state
	}

	if (action === "select_push") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (!in_combat_phase(state) || state.combat_stage !== "settle" || !state.resolve)
			throw new Error("当前没有正在承受击退的战斗")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "承受击退")
		const rs = state.resolve
		if (!rs.push || !state.attack || state.attack.step !== "push")
			throw new Error("当前不在攻击方承受击退环节")
		if (rs.push.taken >= rs.push.total)
			throw new Error("击退已承受完毕")
		const us = state.units.find(x => x.id === String(arg))
		if (!us || us.grid !== rs.hex)
			throw new Error("该单位不在本场战斗中")
		if (side_of_unit(UNITS_BY_ID[us.id]) !== action_side(state))
			throw new Error("只能选择攻击方单位承受击退")
		if (!push_cands(state, rs).some(x => x.id === us.id))
			throw new Error("只能选择当前兵力最小的单位承受击退")
		if (state.reinf_sel)
			state.reinf_sel = null	// 增援部署与其他选中互斥（2026-10-10）
		state.push_sel = state.push_sel === us.id ? null : us.id
		return state
	}

	if (action === "push_move") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (!in_combat_phase(state) || state.combat_stage !== "settle" || !state.resolve)
			throw new Error("当前没有正在承受击退的战斗")
		if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state))
			throw new Error("还没轮到" + side_label(action_side(state)) + "承受击退")
		const rs = state.resolve
		if (!rs.push || !state.attack || state.attack.step !== "push")
			throw new Error("当前不在攻击方承受击退环节")
		if (rs.push.taken >= rs.push.total)
			throw new Error("击退已承受完毕")
		if (!state.push_sel)
			throw new Error("请先选择承受击退的单位")
		const us = state.units.find(x => x.id === state.push_sel)
		if (!us)
			throw new Error("承受击退的单位不存在")
		const from = us.engage_from
		if (!from || String(arg) !== from)
			throw new Error("击退只能移回该单位接战进入前的来源格")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))

		us.grid = from
		us.entry = Math.max(0, ...state.units.map(x => x.entry || 0)) + 1
		/* 2026-10-11 用户定义：被击退的空降伞兵返回其空降出发格并降低
		 * 1 级兵力 */
		if (us.airdrop_unit) {
			const an = UNITS_BY_ID[us.id]
			reduce_unit_level(state, us)
			state.log.push(">" + an.name + " 空降伞兵被击退，返回出发格并降低1级兵力")
		}
		state.push_sel = null
		rs.push.taken += 1
		rs.push.ids.push(us.id)

		const still = state.units.some(x => x.grid === rs.hex &&
			side_of_unit(UNITS_BY_ID[x.id]) === action_side(state))
		if (rs.push.taken >= rs.push.total || !still) {
			if (rs.total > 0) {
				state.attack.step = "push_done"
			} else {
				delete state.resolve
				state.attack.step = "atk_fire"
				advance_battle(state)
			}
		}
		return state
	}

	if (action === "apply_loss") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (!in_combat_phase(state) || state.combat_stage !== "settle" || !state.resolve)
			throw new Error("当前没有正在承受损失的战斗")

		const rs = state.resolve
		const atkSide = atk_side(state)
		const loserSide = rs.loser === "def"
			? defender_side_at(state, rs.hex, atkSide) : atkSide
		if (SIDE_OF_ROLE[current] !== loserSide)
			throw new Error(rs.loser === "def"
				? "防御方受损由防御方（" + side_label(loserSide) + "）决定如何承受"
				: "还没轮到" + side_label(loserSide) + "承受损失")
		if (rs.taken >= rs.total)
			throw new Error("损失已承受完毕")
		const us = state.units.find(x => x.id === String(arg))

		const push_done = rs.loser === "atk" && state.attack &&
			state.attack.step === "push_done"
		if (!us || (us.grid !== rs.hex &&
			!(push_done && (rs.push.ids || []).includes(us.id) && on_map(us.grid))))
			throw new Error("该单位不在本场战斗中")
		const u = UNITS_BY_ID[us.id]
		if (side_of_unit(u) !== loserSide)
			throw new Error("只能点击" + (rs.loser === "def" ? "防御方" : "攻击方") + "单位承受损失")

		if (push_done) {
			if (!assault_loss_cands(state, rs).some(x => x.id === us.id))
				throw new Error("只能选择当前兵力最大的未击退单位承受损失")
		} else {
			let lossCands = state.units.filter(x => x.grid === rs.hex &&
				side_of_unit(UNITS_BY_ID[x.id]) === loserSide)
			if (air_assault_spares_forts(state, rs))
				lossCands = lossCands.filter(x => UNITS_BY_ID[x.id].type !== "要塞")
			const topCands = lossCands.filter(x => x.level === Math.max(...lossCands.map(x => x.level)))
			if (!hq_priority_over_garrison(topCands).some(x => x.id === us.id))
				throw new Error("只能选择当前兵力最大的单位承受损失")
		}
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))

		reduce_unit_level(state, us)
		rs.taken += 1

		if (rs.loser === "atk")
			state.attack.atk_loss = (state.attack.atk_loss || 0) + 1
		else
			state.attack.def_loss = (state.attack.def_loss || 0) + 1
		if (rs.loser === "def")
			auto_zero_def_loss(state)
		return state
	}

	if (action === "confirm_loss") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (!in_combat_phase(state) || state.combat_stage !== "settle" || !state.resolve)
			throw new Error("当前没有正在承受损失的战斗")

		const rs = state.resolve
		const atkSide = atk_side(state)
		const loserSide = rs.loser === "def"
			? defender_side_at(state, rs.hex, atkSide) : atkSide
		if (SIDE_OF_ROLE[current] !== loserSide)
			throw new Error(rs.loser === "def"
				? "防御方受损由防御方（" + side_label(loserSide) + "）决定如何承受"
				: "还没轮到" + side_label(loserSide) + "确认损失")

		if (!loss_can_confirm(state, rs))
			throw new Error("损失尚未承受完毕")
		delete state.resolve

		if (rs.loser === "def") {

			state.active = state.turn_side
			if (state.attack.step === "air")
				defender_fire(state)
			else
				finish_battle(state)
		} else {
			state.attack.step = "atk_fire"
			advance_battle(state)
		}
		return state
	}

	if (action === "supply_mark") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "supply" || !state.supply_choice)
			throw new Error("当前没有待选择的要塞格断补")
		const sc = state.supply_choice
		if (sc.done)
			throw new Error("要塞格断补已确认完毕")

		if (SIDE_OF_ROLE[current] !== sc.side)
			throw new Error("要塞格断补由" + (sc.side === "SU" ? "苏联" : "轴心国") +
				"玩家点选")
		const id = String(arg)
		const inGroup = sc.groups.some(g => g.ids.includes(id))
		if (!inGroup)
			throw new Error("该单位不在待选择的要塞格中")
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		const i = sc.chosen.indexOf(id)
		if (i >= 0)
			sc.chosen.splice(i, 1)
		else
			sc.chosen.push(id)
		return state
	}

	if (action === "confirm_supply") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")
		if (state.phase !== "supply" || !state.supply_choice)
			throw new Error("当前没有待选择的要塞格断补")
		const sc = state.supply_choice
		if (sc.done)
			throw new Error("要塞格断补已确认完毕")
		if (SIDE_OF_ROLE[current] !== sc.side)
			throw new Error("要塞格断补由" + (sc.side === "SU" ? "苏联" : "轴心国") +
				"玩家确认")
		for (const g of sc.groups) {
			const n = g.ids.filter(id => sc.chosen.includes(id)).length
			if (n < g.ids.length - 1)
				throw new Error("每个要塞格最多只能有 1 个单位不断补：" + g.hex +
					" 还需再点选 " + (g.ids.length - 1 - n) + " 个单位断补")
		}
		state.undo.push(JSON.parse(JSON.stringify({ ...state, undo: undefined })))
		const oos = state.out_of_supply || {}
		for (const g of sc.groups) {
			for (const id of g.ids) {
				const us = state.units.find(x => x.id === id)
				if (!us)
					continue
				const chosen = sc.chosen.includes(id)
				if (chosen) {

					oos[id] = true
					reduce_unit_level(state, us)
				} else if (oos[id] === true) {
					delete oos[id]
				}

			}
		}
		state.out_of_supply = oos
		sc.done = true

		const oosTotal = state.units.filter(us => on_map(us.grid) &&
			side_of_unit(UNITS_BY_ID[us.id]) === sc.side && oos[us.id] === true).length
		for (let i = state.log.length - 1; i >= 0; i--)
			if (/^>(AX|SU)共有\d+个断补单位$/.test(state.log[i])) {
				state.log[i] = ">" + sc.side + "共有" + oosTotal + "个断补单位"
				break
			}

		state.active = state.turn_side
		finish_supply(state)
		return state
	}

	if (action === "undo") {
		if (!scenario_playable(state))
			throw new Error("Invalid action: 该剧本不支持此动作")

		const undoable = state.phase === "setup" ||
			state.phase === "command" || state.phase === "movement" ||
			state.phase === "hq_move" ||
			(in_combat_phase(state) && state.combat_stage === "declare") ||
			(in_combat_phase(state) && state.combat_stage === "air") ||
			(in_combat_phase(state) && state.combat_stage === "settle") ||
			state.phase === "blitz_move" || state.phase === "blitz_hq_move" ||

			state.phase === "production" ||
			state.phase === "supply"
		if (!undoable)
			throw new Error("当前没有可撤回的指令")

		if (state.phase === "setup") {
			if (state.active !== current)
				throw new Error("还没轮到 " + current + " 布置")
		} else if (in_combat_phase(state) && state.combat_stage === "settle" && state.resolve) {

			const lossTurn = state.resolve.loser === "def"
				? defender_side_at(state, state.resolve.hex, atk_side(state)) : atk_side(state)
			if (SIDE_OF_ROLE[current] !== lossTurn)
				throw new Error(state.resolve.loser === "def" ?
					"防御方受损由防御方（" + side_label(lossTurn) + "）决定，不能撤回" :
					"还没轮到" + side_label(lossTurn) + "，不能撤回")
		} else if (state.phase === "supply" && state.supply_choice) {

			if (SIDE_OF_ROLE[current] !== state.supply_choice.side)
				throw new Error("要塞格断补由" +
					(state.supply_choice.side === "SU" ? "苏联" : "轴心国") +
					"玩家点选，不能撤回")
		} else if (state.phase === "supply") {

		} else if (state.active !== current || SIDE_OF_ROLE[current] !== action_side(state)) {
			throw new Error("还没轮到" + side_label(action_side(state)) + "，不能撤回")
		}

		const air_sel_cancel = in_combat_phase(state) &&
			state.combat_stage === "air" && !!state.air_sel
		const push_sel_cancel = in_combat_phase(state) &&
			state.combat_stage === "settle" && !!state.resolve && state.attack &&
			state.attack.step === "push" && !!state.push_sel
		const rebuild_sel_cancel = state.phase === "production" &&
			(!!state.rebuild_sel || !!state.reinf_sel)
		if (!state.undo.length && !air_sel_cancel && !push_sel_cancel &&
			!rebuild_sel_cancel)
			throw new Error("没有可撤回的指令")

		if (state.phase === "movement" || state.phase === "blitz_move") {
			const restore = snap => {
				const remaining = state.undo
				for (const k in state)
					delete state[k]
				Object.assign(state, snap)
				state.undo = remaining
			}
			if (state.sel) {

				restore(state.undo.pop())
				state.sel = null
				return state
			}
			const last = state.undo[state.undo.length - 1]

			const idle = !!last && last.phase === state.phase && !last.sel &&
				!last.units.some((x, i) => {
					const cu = state.units[i]
					return !cu || x.grid !== cu.grid || x.moves_left !== cu.moves_left ||
						x.moved_steps !== cu.moved_steps || x.moved !== cu.moved
				})
			if (!idle) {

				restore(state.undo.pop())
				state.sel = null
				return state
			}

			restore(state.undo.pop())
			state.sel = null
			return state
		}

		if (state.phase === "command") {
			const restore = snap => {
				const remaining = state.undo
				for (const k in state)
					delete state[k]
				Object.assign(state, snap)
				state.undo = remaining
			}
			restore(state.undo.pop())
			state.sel = null
			return state
		}

		if (state.phase === "production" && state.rebuild_sel) {
			state.rebuild_sel = null
			return state
		}

		if (state.phase === "production" && state.reinf_sel) {
			state.reinf_sel = null
			return state
		}

		if (in_combat_phase(state) && state.combat_stage === "air") {
			if (state.air_sel) {
				state.air_sel = null
				return state
			}
			const remaining = state.undo
			const snap = remaining.pop()
			for (const k in state)
				delete state[k]
			Object.assign(state, snap)
			state.undo = remaining
			state.air_sel = null
			return state
		}

		if (in_combat_phase(state) && state.combat_stage === "settle" &&
			state.resolve && state.attack && state.attack.step === "push" &&
			state.push_sel) {
			state.push_sel = null
			return state
		}

		if (in_combat_phase(state) && state.combat_stage === "settle" &&
			state.resolve && state.attack && state.attack.step === "push") {
			const top = state.undo[state.undo.length - 1]
			if (!top || !top.attack || !top.resolve || top.attack.step !== "push")
				throw new Error("攻击方承受击退只能撤回到本环节开始，不能撤回更早的操作")
		}

		if (in_combat_phase(state) && state.combat_stage === "settle" &&
			state.resolve && state.attack && state.attack.step === "push_done") {
			const top = state.undo[state.undo.length - 1]
			if (!top || !top.attack || !top.resolve || !top.resolve.push ||
				top.attack.step !== "push_done")
				throw new Error("攻击方承受损失只能撤回到本环节开始，不能撤回击退")
		}

		if (in_combat_phase(state) && state.combat_stage === "settle" &&
			state.resolve && state.resolve.loser === "def") {
			const top = state.undo[state.undo.length - 1]
			if (!top || !top.resolve || top.resolve.loser !== "def" || !top.attack)
				throw new Error("防御方受损只能撤回到本步骤开始，不能撤回更早的操作")
		}

		if (state.phase === "supply" && state.supply_choice) {
			const top = state.undo[state.undo.length - 1]
			if (!top || !top.supply_choice)
				throw new Error("要塞格断补只能撤回到本步骤开始，不能撤回更早的操作")
		}
		const remaining = state.undo
		const snap = remaining.pop()
		for (const k in state)
			delete state[k]
		Object.assign(state, snap)
		state.undo = remaining

		if (state.attack && state.attack.step === "push")
			state.push_sel = null
		return state
	}

	throw new Error("Invalid action: " + action)
}

exports.view = function (state, current) {
	RUNTIME_STATE = state
	/* 单次 view 内缓存铁路网：is_rail_target 等按单位循环时不再重复 BFS */
	state._rail_net_cache = {}

	const player_role = current
	current = grand_current_seat(state, current)

	const mySide = SIDE_OF_ROLE[current]
	const visible_sides = new Set(grand_controlled_sides(state.scenario, player_role))
	const active_role = is_grand_scenario(state.scenario)
		? grand_controller_of_seat(state.scenario, state.active)
		: state.active
	const out = {
		turn: state.turn,
		active: active_role,
		active_seat: state.active,
		your_seat: current,
		phase: state.phase,
		date_start: state.date_start || null,
		date_idx: state.date_idx || 0,
		scenario: state.scenario,
		engine: state.engine || null,
		combat_stage: state.combat_stage || null,
		log: state.log,
		prompt: "",
		actions: null,
		sel: state.sel || null,

		control: state.control || null,
		beachheads: state.beachheads || [],
		naval_supremacy: naval_supremacy(state),
		strategic: strategic_state(state),
		national_pp: state.national_pp || {},
		victory_cities: is_grand(state) ? victory_city_counts(state) : undefined,
		areas: (() => {
			const outAreas = {}
			if (!is_grand(state))
				return outAreas
			for (const name in OFF_MAP_AREAS) {
				const d = OFF_MAP_AREAS[name]
				outAreas[name] = {
					side: (state.areas || {})[name] || null,
					nation: d.nation,
					pp: d.pp,
					route: (area_map_links(name)[0] || null),
					x: d.x, y: d.y, w: d.w, h: d.h,
					links: area_links(name).length,
					mapLinks: area_map_links(name),
					terrain: d.terrain || "clear",
					connected: area_connected(state, name),
					engaged: area_engaged(state, name),
					units: state.units.filter(us => us.grid === area_grid(name)).map(us => us.id),
				}
			}
			return outAreas
		})(),

		engagements: (() => {
			const out = {}
			const grids = new Set(state.units.filter(us => on_map(us.grid)).map(us => us.grid))
			for (const h of grids) {
				const eng = hex_engagement(state, h)
				if (eng)
					out[h] = eng
			}
			return out
		})(),

		units: state.units.map(us => {
			const u = UNITS_BY_ID[us.id]
			const level = Math.max(u.level_min, Math.min(u.level_max, us.level))
			const revealed = !!(state.revealed && state.revealed[us.id])
			return {
				id: us.id,
				name: u.name,
				nation: u.nation,
				type: u.type,
				scale: u.scale,
				special: u.special,
				label: u.label,
				grid: us.grid,
				level,
				level_min: u.level_min,
				level_max: u.level_max,

				entry: us.entry,
				hidden: on_map(us.grid) && !revealed && (!mySide || !visible_sides.has(side_of_unit(u))),

				overlay: (state.hq_orders && state.hq_orders[us.id]) || null,

				shq_cmd_left: (typeof us.shq_cmd_left === "number") ? us.shq_cmd_left : null,

				rail_loaded: !!us.rail_loaded,

				airdrop_hq: !!(state.airdrop_hq && state.airdrop_hq === us.id),

				airdrop_unit: !!us.airdrop_unit,

				retreat: !!us.retreat,

				out_of_supply: is_out_of_supply(state, us),

				/* 20.492：转化出的自由法国单位（UI 用左上/左侧「FF」角标）*/
				ff: is_ffc(state, us),
			}
		}),

		pp: (() => {
			const p = { AX: current_pp(state, "AX"), SU: current_pp(state, "SU") }
			if (scenario_seats(state.scenario).indexOf("Allied Powers") !== -1)
				p.AP = current_pp(state, "AP")
			return p
		})(),
		front_pp: state.front_pp || null,
		alloc: state.alloc || null,
		weather_east: state.weather_east || "干燥",
		weather_west: state.weather_west || "干燥",
		air_power: (state.air_power || { AX: "DF", SU: "SF" }),
	}

	if (state.phase === "game_over") {
		out.prompt = prompt_date_pfx(state) + (state.victory || ("游戏结束，" + (state.result || "平局") + "。"))
		out.actions = {}
		out.game_over = true
		return out
	}
	if (state.active === current) {
		const setup = (is_east_family(state.scenario) || state.engine === "grand") && state.turn === 1
		if (setup) {
			const side = SIDE_OF_ROLE[current]
			if (side === "AX" && !state.setup_normalized) {
				normalize_german_setup(state)
				state.setup_normalized = true
			}
			if (side === "AP" && !state.ap_setup_normalized) {
				normalize_french_setup(state)
				state.ap_setup_normalized = true
			}
			if (side === "SU" && !state.su_setup_migrated) {
				migrate_soviet_ob(state)
				state.su_setup_migrated = true
			}
			if (side === "SU" && !state.su_setup_normalized) {
				normalize_soviet_setup(state)
				state.su_setup_normalized = true
			}

			const pending = pending_reinforcements(state, side)
			const selectable = state.units
				.filter(us => (on_map(us.grid) || !!area_of_grid(us.grid) || pending.includes(us.id)) &&
						side_of_unit(UNITS_BY_ID[us.id]) === side)
				.map(us => us.id)

			const st = setup_status(state, side)
			out.actions = {}
			const sel_us = state.sel && state.units.find(x => x.id === state.sel)
			const sel_u = sel_us && UNITS_BY_ID[sel_us.id]

			const sel_map = !!(sel_us && sel_u && (on_map(sel_us.grid) ||
				!!area_of_grid(sel_us.grid)) &&
				side_of_unit(sel_u) === side && !is_setup_reinf(state, sel_us))
			const sel_reinf = !!(sel_us && sel_u && side_of_unit(sel_u) === side &&
				(is_setup_reinf(state, sel_us) || pending.includes(sel_us.id)))
			const sel_ok = sel_map || sel_reinf
			if (sel_ok) {

				out.actions.undo = true
				if (sel_map && !(state.engine === "grand" && is_grand_scenario(state.scenario))) {
					out.actions.reduce_level = sel_us.level > sel_u.level_min
					const pool = setup_pool_read(state, side)
					out.actions.increase_level =
						sel_us.level < sel_u.level_max && pool[unit_pool(sel_us)] > 0
				}
			} else {
				out.actions.end_setup = st.ok

				out.confirm_end_setup = true

				out.actions.undo = state.undo.length > 0
			}
			if (st.overflow.length)
				out.overflow = st.overflow
			const pool_text = setup_pool_text(state, side)
			out.prompt = prompt_date_pfx(state) + side_label(side) + "初设阶段(" + st.reason + ")" +
				(st.pool_used ? "(可用兵力：" + pool_text + ")" : "")
			if (selectable.length)
				out.actions.select_unit = selectable

			if (sel_ok) {
				const targets = (sel_reinf ? reinf_deploy_targets(state, side, sel_u) : setup_grids_for(state, sel_u))
					.filter(h => h !== sel_us.grid)
				if (targets.length)
					out.actions.move = targets
			}
		} else if (state.active === current && state.phase === "command") {

			const hq_us = state.units.filter(us => {
				const u = UNITS_BY_ID[us.id]
				return (on_map(us.grid) || !!area_of_grid(us.grid)) &&
					side_of_unit(u) === action_side(state) &&
					(u.type === "HQ" || u.type === "SHQ")
			})
			const fresh = hq_us.filter(us => !state.hq_orders[us.id]).map(us => us.id)
			out.actions = {}
			const flexChoices = []
			for (const id in (state.hq_orders || {})) {
				const hq = state.units.find(x => x.id === id)
				if (!hq || side_of_unit(UNITS_BY_ID[hq.id]) !== action_side(state))
					continue
				const pair = flex_pair_for(state, hq)
				const ord = state.hq_orders[id]
				if (!pair || !ord || (hq.shq_cmd_left || 0) !== (ord.lv || 0) * 2)
					continue
				for (const f of pair)
					flexChoices.push(id + ":" + f)
			}
			if (flexChoices.length)
				out.actions.choose_flex = flexChoices
			const bdSel = state.sel && state.units.find(x => x.id === state.sel)
			const bdTargets = bdSel && side_of_unit(UNITS_BY_ID[bdSel.id]) === action_side(state)
				? border_dispute_targets(state, action_side(state), bdSel) : []
			if (bdTargets.length)
				out.actions.border_dispute = bdTargets

			out.prompt = prompt_date_pfx(state) + "指挥阶段：请激活HQ"

			out.actions.undo = state.undo.length > 0

			if (fresh.length)
				out.actions.command_hq = fresh
			const dowTargets = grand_opening_half(state) ? [] :
				neutral_targets(state, action_side(state))
			if (is_grand(state) && action_side(state) === "AX" && !grand_opening_half(state)) {
				for (const mn of occupation_minors_at_limit(state))
					if (!dowTargets.includes(mn))
						dowTargets.push(mn)
				/* 20.52：轴心对苏联宣战入口。 */
				if (soviet_dow_allowed(state) && !dowTargets.includes("苏联"))
					dowTargets.push("苏联")
			}
			if (dowTargets.length)
				out.actions.declare_war = dowTargets
			if (fresh.length) {
				/* 2026-10-11 用户定义：扣除全部指挥瘫痪层后仍有至少 0 级
				 * 兵力才可以（常规）激活；至少 1 级才可闪击激活。 */
				out.actions.activate_hq = fresh.filter(id => {
					const us = state.units.find(x => x.id === id)
					return us && (us.level || 0) - hq_paralyzed(state, us).length >= 0
				})

				out.actions.blitz_hq = fresh.filter(id => {
					const us = state.units.find(x => x.id === id)
					const u = UNITS_BY_ID[id]
					return u && u.type === "HQ" &&
						(us.level || 0) - hq_paralyzed(state, us).length >= 1
				})

				/* 2026-10-11 用户定义：空降是第三种 HQ/SHQ 命令——扣除
				 * 指挥瘫痪后仍有至少 1 级兵力，且与 HQ 同格有己方伞兵
				 * 单位方可下达（不满足则菜单项置灰）。 */
				out.actions.airdrop_hq = fresh.filter(id => {
					const us = state.units.find(x => x.id === id)
					if (!us)
						return false
					if ((us.level || 0) - hq_paralyzed(state, us).length < 1)
						return false
					return state.units.some(x => on_map(x.grid) && x.grid === us.grid &&
						side_of_unit(UNITS_BY_ID[x.id]) === action_side(state) &&
						(UNITS_BY_ID[x.id] || {}).type === "伞兵")
				})
				/* 14.21：闪击空降 HQ——移动/闪击两个阶段各空降一次 */
				if ((out.actions.airdrop_hq || []).length)
					out.actions.airdrop_hq_blitz = out.actions.airdrop_hq.slice()
				/* 5.9/15.51：Invasion HQ——HQ/SHQ（THQ 不可），须在港口；
				 * 15.51 NOTE：允许「仅战斗支援」激活，不要求同格有登陆单位。 */
				const invasionReady = fresh.filter(id => {
					const us = state.units.find(x => x.id === id)
					const u = UNITS_BY_ID[id]
					if (!us || !u || !on_map(us.grid) || !is_port_hex(us.grid))
						return false
					if (u.type !== "HQ" && u.type !== "SHQ")
						return false
					return (us.level || 0) - hq_paralyzed(state, us).length >= 0
				})
				if (invasionReady.length) {
					out.actions.invasion_hq = invasionReady
					const blitzInv = invasionReady.filter(id => {
						const us = state.units.find(x => x.id === id)
						return UNITS_BY_ID[id].type === "HQ" &&
							(us.level || 0) - hq_paralyzed(state, us).length >= 1
					})
					if (blitzInv.length)
						out.actions.invasion_hq_blitz = blitzInv
				}
			}

			const sel_us = state.sel && state.units.find(x => x.id === state.sel)
			const sel_u = sel_us && UNITS_BY_ID[sel_us.id]
			const sel_ok = !!(sel_us && sel_u &&
				(on_map(sel_us.grid) || area_of_grid(sel_us.grid)) &&
				side_of_unit(sel_u) === action_side(state) && state.hq_orders[sel_us.id] &&
				!sel_us.cmd_moved)
			if (state.sel && sel_ok) {

				/* 地图外 Area 内的 HQ 无法「部署一格」，只提供「不部署」 */
				if (on_map(sel_us.grid))
					out.actions.move = hex_neighbors(sel_us.grid).filter(n =>
						!edge_has(sel_us.grid, n, "不可通过格边") &&
						!(edge_has(sel_us.grid, n, "海洋/湖泊") &&
							!edge_is_strait(sel_us.grid, n) &&
							!danzig_corridor(sel_us.grid, n, state)) &&
						playable_has(state, n) &&
						may_enter_hex(state, action_side(state), n) &&
						(state.control || {})[n] === action_side(state) &&
						!state.units.some(x => x.grid === n &&
							side_of_unit(UNITS_BY_ID[x.id]) !== action_side(state)))
				out.actions.stop = "不部署"

			}

			const pending_deploy = state.units.some(us =>
				state.hq_orders && state.hq_orders[us.id] && !us.cmd_moved)
			out.actions.confirm_command = !pending_deploy

			/* 2026-11-15：闪击/空降/登陆激活同样算「已激活 HQ」，
			 * 只有完全没有 HQ 指令时才提示。 */
			out.confirm_zero_hq = !state.units.some(us => {
				const ord = state.hq_orders && state.hq_orders[us.id]
				return !!ord && !!ord.kind &&
					side_of_unit(UNITS_BY_ID[us.id]) === action_side(state)
			})
		} else if (state.phase === "alliance_deploy") {
			/* 16.52：新参战国部署子阶段——调整部署 + 分国平时生产 + 确认。 */
			const side = action_side(state)
			const al = state.alliance_last
			const nations = alliance_nations_of(state, side)
			out.actions = {}
			const ids = state.units.filter(us => alliance_unit_ok(state, us))
				.map(us => us.id)
			if (ids.length)
				out.actions.select_unit = ids
			const prod = []
			const prodPp = {}
			for (const n of nations) {
				const rec = al && al.prod && al.prod[n]
				if (!rec || rec.done)
					continue
				prod.push(n)
				prodPp[n] = Math.max(0, rec.pp || 0)
			}
			if (prod.length) {
				out.actions.alliance_prod = prod
				out.alliance_prod_pp = prodPp
			}
			/* 16.32：候选单位高亮；选中后由玩家决定增加/减少兵力。 */
			const builds = alliance_restorable_units(state)
			if (builds.length) {
				out.actions.alliance_candidates = builds.map(b => b.id)
				out.alliance_candidate_cost = {}
				for (const b of builds)
					out.alliance_candidate_cost[b.id] = b.cost
			}
			/* 只有在「轮到本阵营、且本阵营确实有新参战国要部署」时才给确认按钮；
			 * 没有新参战国的阵营视为自动确认（不显示按钮）。 */
			out.actions.alliance_confirm = nations.length > 0 && prod.length === 0
			out.pending_alliance_prod = prod
			out.alliance_deploy = {
				side,
				activeSide: al ? al.activeSide : null,
				startSide: al ? al.startSide : null,
				nations,
				prod: (al && al.prod) || {},
				done: (al && al.done) || {},
			}
			out.prompt = prompt_date_pfx(state) + "16.52 新参战国部署：" +
				side_label(side) + "可调整部队；点选高亮单位后用「增加兵力 / " +
				"减少兵力」花该国平时生产 PP" +
				(nations.length
					? "；平时生产：" + nations.map(n => {
						const rec = al && al.prod && al.prod[n]
						const pp = rec ? Math.max(0, rec.pp || 0) : 0
						return n + " " + (rec && !rec.done
							? "余 " + pp + " PP" : "0 PP（已结算）")
					}).join("、") +
					(prod.length ? "；结算后确认" : "；完成后确认")
					: "")
			const selUs = state.sel && state.units.find(x => x.id === state.sel)
			if (selUs && alliance_unit_ok(state, selUs)) {
				const n = nation_name_of_code(UNITS_BY_ID[selUs.id].nation)
				const targets = nation_hexes(n).filter(h => h !== selUs.grid &&
					!is_engagement_hex(state, h) &&
					state.units.filter(x => x.grid === h).length <
						stack_limit_for(h, side, state))
				if (targets.length)
					out.actions.move = targets
				/* 同一国籍的地图外 Area 也列入可选格（16.52 + 18.x） */
				const areaTargets = []
				const myCode = UNITS_BY_ID[selUs.id].nation
				for (const an in OFF_MAP_AREAS) {
					if (OFF_MAP_AREAS[an].nation !== myCode)
						continue
					if (selUs.grid === "AREA:" + an)
						continue
					const capA = area_stack_limit(an)
					const occA = state.units
						.filter(x => area_of_grid(x.grid) === an).length
					if (occA < capA)
						areaTargets.push("AREA:" + an)
				}
				if (areaTargets.length)
					out.actions.alliance_area = areaTargets
				/* 客户端 send_action 只发送 `view.actions[verb]` 里存在的目标，
				 * 所以把「格 + 同国籍 Area」合并成 alliance_move 的许可清单
				 * （渲染仍用 move / alliance_area）。 */
				const allMove = targets.concat(areaTargets)
				if (allMove.length)
					out.actions.alliance_move = allMove
				const cand = builds.find(b => b.id === selUs.id)
				out.actions.increase_level = !!cand
				const selRec = al && al.prod &&
					al.prod[nation_name_of_code(UNITS_BY_ID[selUs.id].nation)]
				out.actions.reduce_level = !!(selRec && !selRec.done &&
					al.raised && al.raised[selUs.id] &&
					al.raised[selUs.id].costs.length)
			} else if (state.sel) {
				state.sel = null
			}
			/* 只有正在部署的那个席位才拿到可执行动作；旁观席位只读，
			 * 避免出现「完成新参战国部署」等按不动的按钮。 */
			if (state.active !== current)
				out.actions = {}
		} else if (state.phase === "soviet_reserve_deploy") {
			/* 20.521：Reserve Armies 先到城市（可暂时超堆叠），苏联玩家调整后确认。 */
			out.actions = {}
			const ids = soviet_reserve_unit_ids(state)
			if (ids.length)
				out.actions.select_unit = ids
			const over = soviet_reserve_overstack(state)
			out.reserve_overstack = over
			out.actions.confirm_reserve_deploy = over.length === 0
			out.prompt = prompt_date_pfx(state) +
				"20.521 苏联预备队到场：请调整超堆叠后确认" +
				(over.length ? "；当前超堆叠：" + over.map(x =>
					hex_name(x.hex) + " " + x.count + "/" + x.cap).join("、")
					: "；已无超堆叠")
			const selUs = state.sel && state.units.find(x => x.id === state.sel)
			if (selUs && ids.indexOf(String(selUs.id)) !== -1) {
				const targets = soviet_reserve_targets(state, selUs)
				if (targets.length)
					out.actions.move = targets
			} else if (state.sel) {
				state.sel = null
			}
		} else if (state.active === current && state.phase === "movement") {

			out.actions = {}

			if (state.sea_invasion) {
				const sess = state.sea_invasion
				const us = state.units.find(x => x.id === sess.unit)
				const u = us && UNITS_BY_ID[us.id]
				out.prompt = prompt_date_pfx(state) + (u ? u.name : "部队") +
					"：登陆模式，请选择目标海岸"
				out.actions.sea_assault = state.playable.filter(h => {
					const c = (data.geography.cells || {})[h]
					if (!c || !c.nation)
						return false
					if (!is_port_hex(h) && !(c.seas && c.seas.length))
						return false
					const st = (state.control || {})[h]
					if (st === action_side(state))
						return false
					return sea_reachable(state, sess.from, h, action_side(state))
				})
				out.actions.sea_cancel = true
			} else if (state.sea_transport) {
				const sess = state.sea_transport
				const us = state.units.find(x => x.id === sess.unit)
				const u = us && UNITS_BY_ID[us.id]
				out.prompt = prompt_date_pfx(state) + (u ? u.name : "部队") +
					"：海上运输，请选择友方港口"
				out.actions.sea_move = state.playable.filter(h =>
					h !== sess.from && is_port_hex(h) &&
					(state.control || {})[h] === action_side(state) &&
					!state.units.some(x => x.grid === h &&
						side_of_unit(UNITS_BY_ID[x.id]) !== action_side(state)) &&
					!!sea_path_raw(state, sess.from, h, action_side(state), true))
				/* 15.31：每个海区 1 次 Sea Move，用于按钮上标注消耗 */
				out.sea_move_cost = {}
				for (const h of out.actions.sea_move) {
					const p = sea_path_raw(state, sess.from, h, action_side(state), true)
					if (p)
						out.sea_move_cost[h] = p.length
				}
				out.actions.sea_cancel = true
			} else if (state.airdrop_mode) {
				const am = state.airdrop_mode
				const ahq = state.units.find(x => x.id === am.hq)
				const ord = ahq && state.hq_orders && state.hq_orders[am.hq]
				out.prompt = prompt_date_pfx(state) + "空降模式：请点选与" +
					(ahq ? UNITS_BY_ID[ahq.id].name : "HQ") + "同格的伞兵单位" +
					"（再点一次已选中的伞兵可取消）"
				out.actions.select_unit = state.units
					.filter(us => {
						const u = UNITS_BY_ID[us.id]
						return on_map(us.grid) && us.grid === am.src &&
							side_of_unit(u) === action_side(state) &&
							u.type === "伞兵" && !us.moved && (us.moves_left || 0) > 0
					})
					.map(us => us.id)
				if (ahq) {
					out.actions.airdrop_ready = [ am.hq ]
					out.actions.airdrop = [ am.hq ]
				}
				const sel_us = state.sel && state.units.find(x => x.id === state.sel)
				const sel_u = sel_us && UNITS_BY_ID[sel_us.id]
				if (sel_us && sel_u && on_map(sel_us.grid) && sel_us.grid === am.src &&
					side_of_unit(sel_u) === action_side(state) && sel_u.type === "伞兵" &&
					!sel_us.moved && (sel_us.moves_left || 0) > 0 && ord) {
					const radius = (ord.lv || 0) * (ord.shq ? 2 : 1)
					out.actions.airdrop_move =
						airdrop_targets(state, am.src, radius)
				}
				out.airdrop_mode = true
				out.actions.undo = state.undo.length > 0
			} else {

				const overflow = movement_overflow(state)

				const blocking = movement_blocking_overflow(state)
				out.prompt = prompt_date_pfx(state) + "移动阶段：请移动指挥范围内的单位" +
					(blocking.length ? "（有格子超出堆叠限制）" : "")
				if (overflow.length)
					out.overflow = overflow
				const crange = command_range_set(state)
				const sel_us = state.sel && state.units.find(x => x.id === state.sel)
				const sel_u = sel_us && UNITS_BY_ID[sel_us.id]
				const _railNow = !!(state.shq_advance && state.shq_advance.mode === "rail")
				const sel_ok = !!(sel_us && sel_u &&
					(on_map(sel_us.grid) || (_railNow && area_of_grid(sel_us.grid))) &&
					side_of_unit(sel_u) === action_side(state))
				if (state.sel && sel_ok) {
					/* 2026-11-13：海上运输指挥模式下，选中港口单位即直接给出目标港
					 *（受现有指挥点限制），点击目标港即出发。 */
					if (state.sea_cmd &&
						(is_port_hex(sel_us.grid) || area_of_grid(sel_us.grid))) {
						const scHq = state.units.find(x => x.id === state.sea_cmd.hq)
						const scCmd = scHq ? shq_cmd_of(state, scHq) : 0
						out.prompt = prompt_date_pfx(state) +
							(scHq ? UNITS_BY_ID[scHq.id].name : "HQ") +
							"：海上运输——请选择目标港口（剩余指挥 " + scCmd + "）"
						const selArea = area_of_grid(sel_us.grid)
						const tmap = selArea
							? area_sea_targets(state, selArea, action_side(state), scCmd)
							: hex_sea_targets(state, action_side(state), sel_us.grid, scCmd)
						const cost = {}
						for (const [ k, v ] of tmap)
							cost[k] = v
						const selPorts = Object.keys(cost)
						if (selPorts.length) {
							out.actions.sea_move = selPorts
							out.sea_move_cost = cost
						}
						out.actions.sea_cancel = true
					}
					const rail_mode = state.shq_advance && state.shq_advance.mode === "rail"
					if (rail_mode && is_retreat_unit(state, sel_us)) {

						out.actions.stop = "停止"
					} else if (rail_mode) {
						const shq = state.units.find(x => x.id === state.shq_advance.shq)
						const left = shq_cmd_of(state, shq)

						const steps_map = {}
						if (rail_disengage_pending(state, sel_us)) {

							const move_restr = unit_move_range(state, sel_u, sel_us)
							out.actions.rail_move = hex_neighbors(sel_us.grid).filter(n => {
								if (!edge_has(sel_us.grid, n, "铁路")) return false
								if (!rail_network(state, action_side(state)).has(n)) return false
								if (move_restr && !move_restr.has(n)) return false
								if ((state.control || {})[n] !== action_side(state)) return false
								if (is_engagement_hex(state, n)) return false
								if (rail_target_has_enemy(state, n)) return false
								if (is_retreat_locked(state, n)) return false
								if (edge_engage_full(state, sel_us.grid, n)) return false
								steps_map[n] = (state.rail_steps || 0) + 1
								return true
							})
						} else {

							const base = state.rail_steps || 0
							const rail_info = rail_moves_detail(state, action_side(state), sel_us.grid, base)
							const rail_note = {}
							const hexTargets = []
							const areaTargets = []
							const move_restr = unit_move_range(state, sel_u, sel_us)
							for (const [ node, info ] of rail_info) {
								if (node === sel_us.grid || info.moves > left)
									continue
								if (node.startsWith("AREA:")) {
									areaTargets.push(node)
									continue
								}
								if (move_restr && !move_restr.has(node))
									continue
								if (rail_target_has_enemy(state, node) || is_retreat_locked(state, node))
									continue
								hexTargets.push(node)
								steps_map[node] = base + info.steps
								if (info.ferries > 0)
									rail_note[node] = "含轮渡，需 " + info.moves + " 次"
							}
							out.actions.rail_move = hexTargets
							if (areaTargets.length) {
								const names = areaTargets.map(n => n.slice(5))
								const costs = {}
								for (const n of names) {
									const info = rail_info.get("AREA:" + n)
									if (info)
										costs[n] = info.moves
								}
								if (Object.keys(costs).length)
									out.actions.area_target_cost = costs
								/* 铁路直达地图外 Area：沿用 Area 点选目标列表，
								 * 客户端无需额外渲染逻辑即可显示。 */
								if (area_of_grid(sel_us.grid))
									out.actions.area_move = names
								else
									out.actions.area_enter = names
							}
							if (Object.keys(rail_note).length)
								out.actions.rail_move_note = rail_note
						}
						if (Object.keys(steps_map).length)
							out.actions.rail_move_steps = steps_map
						out.actions.stop = "停止"
					} else if (!state.sea_cmd) {

						const is_hq_sel = sel_u.type === "HQ" || sel_u.type === "SHQ"
						const sel_first = (sel_us.moved_steps || 0) === 0
						const sel_start_engaged = engagements_at_start(state).has(sel_us.phase_start)

						const move_restr = unit_move_range(state, sel_u, sel_us)
						out.actions.move = hex_neighbors(sel_us.grid).filter(n => {

							if (move_restr && !move_restr.has(n)) return false
							const st = edge_is_strait(sel_us.grid, n)
							if (edge_has(sel_us.grid, n, "不可通过格边")) return false
							if (!st && !danzig_corridor(sel_us.grid, n, state) &&
								edge_has(sel_us.grid, n, "海洋/湖泊")) return false
							if (st && (sel_us.moved_steps || 0) > 0) return false
							if (!playable_has(state, n)) return false
							if (!may_enter_hex(state, action_side(state), n)) return false

							if (is_retreat_locked(state, n)) return false
							const n_enemy = state.units.some(x => x.grid === n &&
						side_of_unit(UNITS_BY_ID[x.id]) !== action_side(state))
							if (is_hq_sel && n_enemy) return false

							const n_is_engage = n_enemy
							const n_is_disengage = sel_first && sel_start_engaged &&
						sel_us.grid === sel_us.phase_start && !n_enemy
							if (sel_start_engaged && n_is_engage) return false
							if (n_is_disengage) {
								if ((state.control || {})[n] !== action_side(state)) return false
								if (is_engagement_hex(state, n)) return false
							}
							if ((n_is_engage || n_is_disengage) &&
						edge_engage_full(state, sel_us.grid, n)) return false
							return true
						})
						out.actions.stop = "停止"
					}
					/* 15.55：点选单位后直接给出撤离目标（点单位 → 点目标格） */
					if (sel_us && can_sea_evacuate(state, sel_us, action_side(state))) {
						const ports = sea_evac_targets(state, sel_us)
						if (ports.length)
							out.actions.sea_evac_to = ports
					}
				} else {
					if (state.sea_cmd) {
						const scHq = state.units.find(x => x.id === state.sea_cmd.hq)
						out.prompt = prompt_date_pfx(state) +
							(scHq ? UNITS_BY_ID[scHq.id].name : "HQ") +
							"：海上运输——请选择港口单位（每经过 1 个海区消耗 1 点高级指挥）"
					}
					if (state.shq_advance) {
						const adv_shq = state.shq_advance &&
						state.units.find(x => x.id === state.shq_advance.shq)
						const adv_u = adv_shq && UNITS_BY_ID[adv_shq.id]
						const rail_mode = state.shq_advance.mode === "rail"

						if (rail_mode) {
							out.actions.select_unit = state.units
								.filter(us => is_rail_target(state, action_side(state), us) &&
									(!adv_shq || allied_shq_can_command_unit(state, adv_shq, us)))
								.map(us => us.id)
							out.prompt = prompt_date_pfx(state) + (adv_u ? adv_u.name : "SHQ") +
							"：高级指挥-铁路运输，剩余次数：" + shq_cmd_of(state, adv_shq) +
							(blocking.length ? "（有格子超出堆叠限制）" : "")
							/* 18.32：Area 单位在铁路模式下只列 Rail Route 目标 */
							const areaSelRail = state.sel && area_of_grid(
								(state.units.find(x => x.id === state.sel) || {}).grid)
							if (areaSelRail) {
								const railTargets = area_rail_targets(state,
									action_side(state), areaSelRail)
								if (railTargets.length)
									out.actions.area_move = railTargets
								out.actions.stop = "停止"
							}
						} else {
							out.actions.select_unit = state.units
								.filter(us => is_advance_target(state, us))
								.map(us => us.id)
							out.prompt = prompt_date_pfx(state) + (adv_u ? adv_u.name : "SHQ") +
							"：高级指挥-常规移动，剩余次数：" + shq_cmd_of(state, adv_shq) +
							(blocking.length ? "（有格子超出堆叠限制）" : "")
							/* 18.x：高级指挥下选中地图外 Area 单位时给出 Area 移动目标 */
							const areaSelAdv = state.sel && area_of_grid(
								(state.units.find(x => x.id === state.sel) || {}).grid)
							if (areaSelAdv) {
								const areaMoveAdv = []
								for (const l of area_links(areaSelAdv)) {
									const other = l.from.type === "area" && l.from.name !== areaSelAdv
										? l.from.name
										: (l.to.type === "area" && l.to.name !== areaSelAdv
											? l.to.name : null)
									if (other && !areaMoveAdv.includes(other))
										areaMoveAdv.push(other)
								}
								if (areaMoveAdv.length)
									out.actions.area_move = areaMoveAdv
								out.actions.stop = "停止"
							}
						}
						out.actions.shq_cancel = true

					} else {

						/* 18.22/18.331：普通 HQ 的指挥范围可延伸进地图外 Area */
						const areaCmd = is_grand(state) ?
							area_command_set(state, action_side(state)) : new Set()
						out.actions.select_unit = state.units
							.filter(us => {
								const u = UNITS_BY_ID[us.id]
								const area = area_of_grid(us.grid)
								return (on_map(us.grid) || !!area) &&
								side_of_unit(u) === action_side(state) &&
								(area ? areaCmd.has(area) : unit_in_command(state, us)) &&
								!is_active_hq(state, us) && !us.rail_loaded &&
								!is_garrison(us) && !us.moved && (us.moves_left || 0) > 0
							})
							.map(us => us.id)

						/* 2026-11-13：海上运输指挥模式——直接高亮可到达的友方港口，
						 * 不再需要「海运：X」按钮；消耗不超过现有指挥点。 */
						if (state.sea_cmd) {
							const scHq = state.units.find(x => x.id === state.sea_cmd.hq)
							const scCmd = scHq ? shq_cmd_of(state, scHq) : 0
							out.actions.select_unit = state.units.filter(us => {
								const u = UNITS_BY_ID[us.id]
								if (!u || [ "HQ", "SHQ", "THQ" ].indexOf(u.type) !== -1)
									return false
								if (side_of_unit(u) !== action_side(state) || us.moved)
									return false
								const area = area_of_grid(us.grid)
								/* 18.x/15.3：地图外 Area 单位也可作为海运起点 */
								if (area)
									return area_sea_entries(state, area,
										action_side(state)).length > 0
								return on_map(us.grid) &&
									(us.moved_steps || 0) === 0 &&
									is_port_hex(us.grid) &&
									unit_in_command(state, us) &&
									(!scHq || allied_shq_can_command_unit(state, scHq, us))
							}).map(us => us.id)
							const su = state.sel && state.units.find(x => x.id === state.sel)
							const suArea = su && area_of_grid(su.grid)
							if (su && (is_port_hex(su.grid) || suArea)) {
								const tmap = suArea
									? area_sea_targets(state, suArea,
										action_side(state), scCmd)
									: hex_sea_targets(state, action_side(state),
										su.grid, scCmd)
								const cost = {}
								for (const [ k, v ] of tmap)
									cost[k] = v
								const ports = Object.keys(cost)
								if (ports.length) {
									out.actions.sea_move = ports
									out.sea_move_cost = cost
								}
								out.actions.sea_cancel = true
							}
						}

						/* 5.8/6.62：Supreme Move 由 SHQ/THQ 提供 */
						const shq_ready = state.units
							.filter(us => is_supreme_hq(state, us) && on_map(us.grid) &&
							shq_cmd_of(state, us) > 0)
							.map(us => us.id)
						if (shq_ready.length) {
							out.actions.shq_ready = shq_ready
							out.actions.shq_advance = shq_ready
							out.actions.rail_transport = shq_ready
						}
						/* 21.352：MF 内的活跃 SHQ/THQ 可下令战略道路移动。 */
						const mf_road_ready = state.units.filter(us => {
							const u = UNITS_BY_ID[us.id]
							return on_map(us.grid) && u &&
								side_of_unit(u) === action_side(state) &&
								(u.type === "SHQ" || u.type === "THQ") &&
								!!(state.hq_orders && state.hq_orders[us.id]) &&
								shq_cmd_of(state, us) > 0 &&
								grand_front_of_hex(us.grid) === "MF"
						}).map(us => us.id)
						if (mf_road_ready.length)
							out.actions.mf_road_advance = mf_road_ready
						const sea_ready = state.units
							.filter(us => {
								const u = UNITS_BY_ID[us.id]
								/* 5.8/5.9：HQ/SHQ/THQ 自身移动只能在 HQ 移动环节，
								 * 不能作为「单位海运」的对象（2026-11-13 用户裁定） */
								if ([ "HQ", "SHQ", "THQ" ].indexOf(u && u.type) !== -1)
									return false
								return on_map(us.grid) &&
									side_of_unit(u) === action_side(state) &&
									!us.moved && (us.moved_steps || 0) === 0 &&
									is_port_hex(us.grid) &&
									unit_in_command(state, us)
							})
							.map(us => us.id)
						/* 2026-11-13：SHQ 菜单的「海上运输」= 激活指令（指挥其他港口单位），
						 * 只要还有指挥点且有可指挥的港口单位就列出。 */
						const sea_hq_ready = state.units.filter(us => {
							const u = UNITS_BY_ID[us.id]
							return on_map(us.grid) && u &&
								side_of_unit(u) === action_side(state) &&
								(u.type === "SHQ" || u.type === "THQ") &&
								!!(state.hq_orders && state.hq_orders[us.id]) &&
								shq_cmd_of(state, us) > 0
						}).map(us => us.id)
						if (sea_hq_ready.length && sea_ready.length) {
							out.actions.sea_hq = sea_hq_ready
							out.actions.sea_transport = sea_ready
						} else if (sea_ready.length &&
							supreme_hq_for_sea(state, action_side(state), 1)) {
							out.actions.sea_transport = sea_ready
						}
						const invade_ready = state.units
							.filter(us => {
								const u = UNITS_BY_ID[us.id]
								if (!on_map(us.grid) ||
									side_of_unit(u) !== action_side(state) ||
									us.moved || (us.moves_left || 0) <= 0 ||
									!is_port_hex(us.grid) ||
									![ "步兵", "机步", "装甲", "山地步兵", "两栖步兵", "伞兵", "HQ" ].includes(u.type))
									return false
								const hq = state.units.find(x => x.id !== us.id && x.grid === us.grid &&
									state.hq_orders && is_invasion_order(state.hq_orders[x.id]) &&
									side_of_unit(UNITS_BY_ID[x.id]) === action_side(state))
								if (!hq)
									return false
								const ord = state.hq_orders[hq.id]
								const max = ord.kind === "invasion_blitz" ? 2 : 1
								return ((state.invasion_waves && state.invasion_waves[hq.id]) || 0) < max
							})
							.map(us => us.id)
						if (invade_ready.length)
							out.actions.sea_invade = invade_ready
						const evac_ready = (is_grand(state) ? state.units : [])
							.filter(us => can_sea_evacuate(state, us, action_side(state)) &&
								sea_evac_targets(state, us).length > 0)
							.map(us => us.id)
						if (evac_ready.length)
							out.actions.sea_evacuate = evac_ready
						const areaEnter = []
						const areaExit = []
						if (is_grand(state))
						for (const name in OFF_MAP_AREAS) {
							if (!area_route_open(state, name, action_side(state)))
								continue
							if (area_map_links(name).some(h => (state.control || {})[h] === action_side(state) &&
								state.units.some(us => us.grid === h &&
									side_of_unit(UNITS_BY_ID[us.id]) === action_side(state) &&
									!us.moved && (us.moves_left || 0) > 0)))
								areaEnter.push(name)
							if (!area_engaged(state, name) &&
								area_units(state, name, action_side(state)).length)
								areaExit.push(name)
						}
						if (areaEnter.length)
							out.actions.area_enter = areaEnter
						if (areaExit.length)
							out.actions.area_exit = areaExit
						const areaMove = []
						const areaSel = state.sel && area_of_grid((state.units.find(x => x.id === state.sel) || {}).grid)
						if (areaSel)
							for (const l of area_links(areaSel)) {
								/* 只取「另一端」的 Area；area↔hex 的 Route 走 area_exit */
								const other = l.from.type === "area" && l.from.name !== areaSel
									? l.from.name
									: (l.to.type === "area" && l.to.name !== areaSel
										? l.to.name : null)
								if (other && !areaMove.includes(other))
									areaMove.push(other)
							}
						if (areaMove.length)
							out.actions.area_move = areaMove
						const areaFight = []
						if (is_grand(state))
						for (const name in OFF_MAP_AREAS)
							if (area_engaged(state, name) &&
								area_units(state, name, action_side(state)).length)
								areaFight.push(name)
						if (areaFight.length)
							out.actions.area_combat = areaFight
						const areaAir = area_air_targets(state, action_side(state))
							.map(t => t.name)
							.filter(n => !(state.area_air || {})[n])
						if (areaAir.length)
							out.actions.area_air = areaAir
						if (state.sea_evacuation) {
							const evacUs = state.units.find(x =>
								x.id === state.sea_evacuation.unit)
							const ports = evacUs ? sea_evac_targets(state, evacUs) : []
							if (ports.length)
								out.actions.sea_evac_to = ports
						}

						const remaining = state.units.filter(us => {
							const u = UNITS_BY_ID[us.id]
							return on_map(us.grid) && side_of_unit(u) === action_side(state) &&
							crange.has(us.grid) && !is_active_hq(state, us) &&
							!is_garrison(us) && !us.moved && (us.moves_left || 0) > 0
						}).length
						out.actions.finish_unit_move = "完成单位移动"
						out.confirm_finish_move = remaining
					}

					/* 2026-10-11 空降命令：移动阶段该 HQ 绿色可选，点击弹出
				 * 单个「空降」菜单进入空降模式 */
					if (state.airdrop_hq) {
						const ahq = state.units.find(x => x.id === state.airdrop_hq)
						if (ahq) {
							out.actions.airdrop_ready = [ ahq.id ]
							out.actions.airdrop = [ ahq.id ]
						}
					}
				}
			}

			/* 18.x：Area 进入/离开/Area 间移动改为点选式（与地图内移动一致）。
			 * 铁路模式下由合并铁路网目标（rail_move / rail_area）统一处理。 */
			const railModeNow = !!(state.shq_advance && state.shq_advance.mode === "rail")
			if (state.sel && !railModeNow) {
				const pUs = state.units.find(x => x.id === state.sel)
				const pArea = pUs && area_of_grid(pUs.grid)
				const sideNow = action_side(state)
				const railMode = railModeNow
				if (pUs && pArea) {
					const areaMoves = []
					const cmdKind = area_command_kind(state, pUs)
					if (cmdKind)
						for (const l of area_links(pArea)) {
							if (railMode && l.type !== "rail")
								continue
							/* 18.331：March（Short 2）/ DoubleMarch（Long 5） */
							if (!area_step_for(state, pUs, l, cmdKind).ok)
								continue
							const other = l.from.type === "area" && l.from.name !== pArea
								? l.from.name
								: (l.to.type === "area" && l.to.name !== pArea ? l.to.name : null)
							if (other && areaMoves.indexOf(other) === -1)
								areaMoves.push(other)
						}
					if (areaMoves.length)
						out.actions.area_move = areaMoves
					else
						delete out.actions.area_move
					const exits = []
					if (cmdKind) {
						const advShq = state.shq_advance &&
							state.units.find(x => x.id === state.shq_advance.shq)
						const left = advShq ? shq_cmd_of(state, advShq) : 0
						for (const h of area_map_links(pArea)) {
							if ((state.control || {})[h] !== sideNow)
								continue
							if (state.units.some(x => x.grid === h &&
								side_of_unit(UNITS_BY_ID[x.id]) !== sideNow))
								continue
							if (is_port_hex(h) && port_capacity_left(state, h, sideNow) < 1)
								continue
							const l = area_links(pArea).find(x =>
								(x.from.type === "hex" && x.from.hex === h) ||
								(x.to.type === "hex" && x.to.hex === h))
							if (railMode && (!l || l.type !== "rail"))
								continue
							if (!area_step_for(state, pUs, l, cmdKind).ok)
								continue
							exits.push(h)
							/* 18.32：出 Area 后继续沿地图铁路网运输的目标 */
							if (railMode && l && l.type === "rail") {
								const detail = rail_moves_detail(state, sideNow, h, 0)
								for (const [ t, info ] of detail) {
									if (t === h)
										continue
									if (1 + info.moves > left)
										continue
									if (!exits.includes(t))
										exits.push(t)
								}
							}
						}
					}
					if (exits.length)
						out.actions.area_exit_to = exits
					else
						delete out.actions.area_exit_to
					delete out.actions.area_enter
					delete out.actions.area_exit
				} else if (pUs && on_map(pUs.grid)) {
					const enters = []
					const isAdv = !!(state.shq_advance &&
						(state.shq_advance.unit === pUs.id || state.sel === pUs.id))
					const uu = UNITS_BY_ID[pUs.id]
					const isSelf = !!(uu && (uu.type === "SHQ" || uu.type === "THQ") &&
						state.hq_orders && state.hq_orders[pUs.id])
					const cmdSet = area_command_set(state, sideNow)
					const advShq = state.shq_advance &&
						state.units.find(x => x.id === state.shq_advance.shq)
					const left = advShq ? shq_cmd_of(state, advShq) : 0
					const railDetail = railMode ?
						rail_moves_detail(state, sideNow, pUs.grid, 0) : null
					for (const name in OFF_MAP_AREAS) {
						if (!area_route_open(state, name, sideNow))
							continue
						if (area_units(state, name, sideNow).length >= area_stack_limit(name))
							continue
						const kind = isAdv ? "advance" :
							(isSelf ? "self" : (cmdSet.has(name) ? "hq" : null))
						if (!kind)
							continue
						const link = area_links(name).find(l =>
							(l.from.type === "hex" && l.from.hex === pUs.grid) ||
							(l.to.type === "hex" && l.to.hex === pUs.grid))
						if (link) {
							if (railMode && link.type !== "rail")
								continue
							if (!area_step_for(state, pUs, link, kind).ok)
								continue
							enters.push(name)
						} else if (railMode) {
							/* 18.32：铁路可直达 Area 入口，一次点击完成进出 */
							let best = null
							for (const h of area_map_links(name)) {
								const info = railDetail.get(h)
								if (info && (!best || info.moves < best.moves))
									best = info
							}
							if (!best || best.moves + 1 > left)
								continue
							enters.push(name)
						}
					}
					if (enters.length)
						out.actions.area_enter = enters
					else
						delete out.actions.area_enter
					delete out.actions.area_move
					delete out.actions.area_exit_to
					delete out.actions.area_exit
				}
			}

			/* 非 HQ 单位：再点一次已选中的单位可取消选中，
			 * 客户端需要该 id 仍出现在 select_unit 列表里。 */
			if (state.sel) {
				const _selUs = state.units.find(x => x.id === state.sel)
				const _selDef = _selUs && UNITS_BY_ID[_selUs.id]
				if (_selDef && _selDef.type !== "HQ" && _selDef.type !== "SHQ") {
					if (!Array.isArray(out.actions.select_unit))
						out.actions.select_unit = []
					if (!out.actions.select_unit.includes(state.sel))
						out.actions.select_unit.push(state.sel)
				}
			}

			out.actions.undo = state.undo.length > 0
		} else if (state.active === current && state.phase === "hq_move") {

			out.actions = {}
			const overflow = movement_overflow(state)
			const blocking = movement_blocking_overflow(state)
			out.prompt = prompt_date_pfx(state) + "移动阶段：可以移动活跃HQ，移动后停止激活" +
				(blocking.length ? "（有格子超出堆叠限制）" : "")
			if (overflow.length)
				out.overflow = overflow

			const movable_hq = us => {
				const u = UNITS_BY_ID[us.id]
				return on_map(us.grid) && side_of_unit(u) === action_side(state) &&
					is_active_hq(state, us) && hq_can_move_in_hq_phase(state, us) &&
					!us.moved && (us.moves_left || 0) > 0
			}
			const sel_us = state.sel && state.units.find(x => x.id === state.sel)
			const sel_u = sel_us && UNITS_BY_ID[sel_us.id]
			const sel_ok = !!(sel_us && sel_u && on_map(sel_us.grid) &&
				side_of_unit(sel_u) === action_side(state) && is_active_hq(state, sel_us) &&
				hq_can_move_in_hq_phase(state, sel_us))
			const hq_sess = state.sel && sel_ok && state.hq_rail &&
				state.hq_rail.unit === sel_us.id ? state.hq_rail : null
			/* 5.8/5.73：HQ 自身海运会话（2026-11-15） */
			const hq_sea_sess = state.sel && sel_ok && state.hq_sea &&
				state.hq_sea.unit === sel_us.id ? state.hq_sea : null
			if (state.sel && sel_ok) {
				if (hq_sea_sess) {
					const limit = shq_cmd_of(state, sel_us) + 1
					const hqArea = area_of_grid(sel_us.grid)
					const tmap = hqArea
						? area_sea_targets(state, hqArea, action_side(state), limit)
						: hex_sea_targets(state, action_side(state), sel_us.grid, limit)
					const cost = {}
					for (const [ k, v ] of tmap)
						cost[k] = v
					const hqPorts = Object.keys(cost)
					if (hqPorts.length) {
						out.actions.hq_sea_move = hqPorts
						out.sea_move_cost = cost
					}
					out.actions.stop = "停止"
					out.prompt = prompt_date_pfx(state) +
						UNITS_BY_ID[sel_us.id].name + "：海运——请选择目标港口（剩余指挥 " +
						shq_cmd_of(state, sel_us) + "，上限 +1）"
				} else if (hq_sess && hq_sess.mode === "road") {
					/* 5.8：HQ 自身在 MF 沿道路战略移动的落点 */
					const steps_map = {}
					const max_steps = rail_max_steps(state, sel_us)
					const dist = hq_road_distances(state, sel_us)
					out.actions.rail_move = [ ...dist.entries() ]
						.filter(([ h, d ]) => h !== sel_us.grid && d <= max_steps)
						.map(([ h, d ]) => {
							steps_map[h] = d
							return h
						})
					if (Object.keys(steps_map).length)
						out.actions.rail_move_steps = steps_map
					out.actions.stop = "停止"
				} else if ([ "SHQ", "THQ" ].includes(sel_u.type) && hq_sess) {

					const steps_map = {}
					const max_steps = rail_max_steps(state, sel_us)
					const dist = rail_distances(state, action_side(state), sel_us.grid)
					const rail_info = rail_moves_detail(state, action_side(state), sel_us.grid, 0)
					const rail_note = {}
					const allowed_moves = 1 + shq_cmd_of(state, sel_us)
					out.actions.rail_move = [ ...dist.entries() ]
						.filter(([ h, d ]) => h !== sel_us.grid && d <= max_steps &&
							(rail_info.get(h)?.moves ?? 99) <= allowed_moves &&
							!rail_target_has_enemy(state, h) &&
							!is_retreat_locked(state, h))
						.map(([ h, d ]) => {
							steps_map[h] = d
							const info = rail_info.get(h)
							if (info && info.ferries > 0)
								rail_note[h] = "含轮渡，需 " + info.moves + " 次"
							return h
						})
					if (Object.keys(rail_note).length)
						out.actions.rail_move_note = rail_note
					if (Object.keys(steps_map).length)
						out.actions.rail_move_steps = steps_map
					out.actions.stop = "停止"
				} else {

					const first_step = (sel_us.moved_steps || 0) === 0
					const sel_start_engaged = engagements_at_start(state).has(sel_us.phase_start)
					const sel_disengage = first_step && sel_start_engaged &&
						sel_us.grid === sel_us.phase_start
					out.actions.move = hex_neighbors(sel_us.grid).filter(n => {
						const st = edge_is_strait(sel_us.grid, n)
						if (edge_has(sel_us.grid, n, "不可通过格边")) return false
						if (!st && edge_has(sel_us.grid, n, "海洋/湖泊")) return false
						if (st && !first_step) return false
						if (!playable_has(state, n)) return false
							if (!may_enter_hex(state, action_side(state), n)) return false
						if (is_retreat_locked(state, n)) return false
						const n_enemy = state.units.some(x => x.grid === n &&
							side_of_unit(UNITS_BY_ID[x.id]) !== action_side(state))
						if (n_enemy) return false
						if (sel_disengage) {
							if ((state.control || {})[n] !== action_side(state)) return false
							if (is_engagement_hex(state, n)) return false
							if (edge_engage_full(state, sel_us.grid, n)) return false
						}
						return true
					})
					out.actions.stop = "停止"
				}
			} else {
				out.actions.select_unit = state.units.filter(movable_hq).map(us => us.id)

				/* 5.8：THQ 同样可以铁路战略移动 */
				out.actions.hq_rail = state.units
					.filter(us => movable_hq(us) &&
						[ "SHQ", "THQ" ].includes(UNITS_BY_ID[us.id].type))
					.map(us => us.id)
				/* 5.8：MF 内活跃 SHQ/THQ 可自身沿道路战略移动 */
				const hq_road_ready = state.units
					.filter(us => movable_hq(us) &&
						[ "SHQ", "THQ" ].includes(UNITS_BY_ID[us.id].type) &&
						grand_front_of_hex(us.grid) === "MF" &&
						hq_road_distances(state, us).size > 1)
					.map(us => us.id)
				if (hq_road_ready.length)
					out.actions.hq_road = hq_road_ready
				/* 5.8/5.73：HQ 自身海运（港口 / Area 港口出发，消耗 ≤ 剩余指挥+1） */
				const hq_sea_ready = state.units
					.filter(us => {
						if (!movable_hq(us))
							return false
						const area = area_of_grid(us.grid)
						if (!is_port_hex(us.grid) && !area)
							return false
						const limit = shq_cmd_of(state, us) + 1
						const tmap = area
							? area_sea_targets(state, area, action_side(state), limit)
							: hex_sea_targets(state, action_side(state), us.grid, limit)
						return tmap.size > 0
					})
					.map(us => us.id)
				if (hq_sea_ready.length)
					out.actions.hq_sea = hq_sea_ready

				out.actions.end_move = blocking.length === 0
			}

			/* 活跃 HQ：再点一次已选中的 HQ 取消选中 */
			if (state.sel) {
				if (!Array.isArray(out.actions.select_unit))
					out.actions.select_unit = []
				if (!out.actions.select_unit.includes(state.sel))
					out.actions.select_unit.push(state.sel)
			}

			out.actions.undo = state.undo.length > 0
		} else if (state.active === current && in_combat_phase(state)) {

			out.actions = {}
			const battles = state.battles || {}
			const marked = Object.keys(battles)
			if (state.combat_stage === "settle" && state.resolve) {

				const rs = state.resolve
				if (rs.loser === "def") {

					out.actions = {}
					out.prompt = prompt_date_pfx(state) + "战斗阶段：防御方承受损失（" + rs.taken + "/" + rs.total + "）"

					if (loss_can_confirm(state, rs)) {
						out.actions.confirm_loss = true
					} else {
						out.actions.apply_loss = loss_target_ids(state, rs)
					}

					const top = (state.undo || [])[state.undo.length - 1]
					out.actions.undo = !!(top && top.resolve &&
							top.resolve.loser === "def" && top.attack)
				} else if (state.attack && state.attack.step === "push") {

					out.prompt = prompt_date_pfx(state) + "战斗阶段：攻击方承受击退（" + rs.push.taken + "/" +
							rs.push.total + "），承受损失（" + rs.taken + "/" + rs.total + "）"
					if (rs.push.taken < rs.push.total) {
						const cands = push_cands(state, rs)
						if (cands.length)
							out.actions.select_push = cands.map(us => us.id)
						if (state.push_sel) {
							const sel = state.units.find(x => x.id === state.push_sel)
							if (sel && sel.engage_from)
								out.actions.push_move = [ sel.engage_from ]
						}
					}

					const top = (state.undo || [])[state.undo.length - 1]
					out.actions.undo = !!state.push_sel ||
							!!(top && top.attack && top.resolve && top.attack.step === "push")
					out.push_sel = state.push_sel
				} else {
					out.prompt = prompt_date_pfx(state) + "战斗阶段：攻击方承受损失（" + rs.taken + "/" + rs.total + "）"

					if (loss_can_confirm(state, rs)) {
						out.actions.confirm_loss = true
					} else {
						out.actions.apply_loss = loss_target_ids(state, rs)
					}

					if (state.attack && state.attack.step === "push_done") {
						const top2 = (state.undo || [])[state.undo.length - 1]
						out.actions.undo = !!(top2 && top2.attack && top2.resolve &&
								top2.resolve.push && top2.attack.step === "push_done")
					} else {
						out.actions.undo = state.undo.length > 0
					}
				}
			} else if (state.combat_stage === "air") {

				out.prompt = prompt_date_pfx(state) + "战斗阶段：请分配空袭"
				const marks = state.air_marks || []
				const sel_mk = state.air_sel && marks.find(m => m.id === state.air_sel)
				if (sel_mk && !sel_mk.moved) {
					out.actions.air_move = air_target_hexes(state, sel_mk)
					out.actions.cancel_air = true
					out.prompt = prompt_date_pfx(state) + "战斗阶段：空袭范围 " +
						(sel_mk.range || sel_mk.level) + " 格；可空袭战斗格 " +
						out.actions.air_move.length + " 个" +
						(out.actions.air_move.length ? "，请点选目标"
							: "（范围内没有战斗格，或已分配空袭）")
				} else {
					out.actions.select_air = marks.filter(m => !m.moved).map(m => m.id)
					out.actions.confirm_air = true
				}

				out.actions.undo = !!(state.air_sel || state.undo.length)
			} else if (state.combat_stage === "settle") {
				out.prompt = prompt_date_pfx(state) + "战斗阶段：请选择一场战斗进行结算"

				if (marked.length && !state.attack)
					out.actions.resolve_battle = marked

				out.actions.undo = state.undo.length > 0
			} else {
				out.prompt = prompt_date_pfx(state) + "战斗阶段：请宣告将要发起攻击的交战格"

				out.actions.declare_battle = (state.combat_hexes || [])
					.filter(h => !battles[h])
				if (marked.length) {
					out.actions.confirm_battle = true
				} else {
					out.actions.end_combat = true
				}

				out.actions.undo = state.undo.length > 0
			}
			if (is_grand(state) && state.combat_stage !== "air") {
				const areaFight = Object.keys(OFF_MAP_AREAS)
					.filter(name => area_engaged(state, name) &&
						area_units(state, name, action_side(state)).length)
				if (areaFight.length)
					out.actions.area_combat = areaFight
				const areaAir = area_air_targets(state, action_side(state))
					.map(t => t.name)
					.filter(n => !(state.area_air || {})[n])
				if (areaAir.length)
					out.actions.area_air = areaAir
			}
		} else if (state.active === current && state.phase === "blitz_move") {

			out.actions = {}
			const overflow = movement_overflow(state)

			const blocking = movement_blocking_overflow(state)
			out.prompt = prompt_date_pfx(state) + "闪击移动阶段：请移动指挥范围内的单位" +
				(blocking.length ? "（有格子超出堆叠限制）" : "")
			if (overflow.length)
				out.overflow = overflow
			const crange = command_range_set(state)
			const sel_us = state.sel && state.units.find(x => x.id === state.sel)
			const sel_u = sel_us && UNITS_BY_ID[sel_us.id]

			const sel_ok = !!(sel_us && sel_u && on_map(sel_us.grid) &&
				side_of_unit(sel_u) === action_side(state) && !sel_us.rail_loaded)
			if (state.sel && sel_ok) {

				const is_hq_sel = sel_u.type === "HQ" || sel_u.type === "SHQ"
				const sel_first = (sel_us.moved_steps || 0) === 0
				const sel_start_engaged = engagements_at_start(state).has(sel_us.phase_start)

				const move_restr = unit_move_range(state, sel_u, sel_us)
				out.actions.move = hex_neighbors(sel_us.grid).filter(n => {
					const st = edge_is_strait(sel_us.grid, n)
					if (edge_has(sel_us.grid, n, "不可通过格边")) return false
					if (!st && edge_has(sel_us.grid, n, "海洋/湖泊")) return false
					if (st && (sel_us.moved_steps || 0) > 0) return false
					if (!playable_has(state, n)) return false
							if (!may_enter_hex(state, action_side(state), n)) return false
					if (move_restr && !move_restr.has(n)) return false
					if (is_retreat_locked(state, n)) return false
					const n_enemy = state.units.some(x => x.grid === n &&
						side_of_unit(UNITS_BY_ID[x.id]) !== action_side(state))
					if (is_hq_sel && n_enemy) return false
					const n_is_engage = n_enemy
					const n_is_disengage = sel_first && sel_start_engaged &&
						sel_us.grid === sel_us.phase_start && !n_enemy
					if (sel_start_engaged && n_is_engage) return false
					if (n_is_disengage) {
						if ((state.control || {})[n] !== action_side(state)) return false
						if (is_engagement_hex(state, n)) return false
					}
					if ((n_is_engage || n_is_disengage) &&
						edge_engage_full(state, sel_us.grid, n)) return false
					return true
				})
				out.actions.stop = "停止"
			} else {

				out.actions.select_unit = state.units
					.filter(us => {
						const u = UNITS_BY_ID[us.id]
						return on_map(us.grid) && side_of_unit(u) === action_side(state) &&
							crange.has(us.grid) && !is_active_hq(state, us) &&
							!is_garrison(us) && !us.rail_loaded && !us.moved &&
							(us.moves_left || 0) > 0
					})
					.map(us => us.id)

				const remaining = state.units.filter(us => {
					const u = UNITS_BY_ID[us.id]
					return on_map(us.grid) && side_of_unit(u) === action_side(state) &&
						crange.has(us.grid) && !is_active_hq(state, us) &&
						!is_garrison(us) && !us.rail_loaded && !us.moved &&
						(us.moves_left || 0) > 0
				}).length
				out.actions.finish_unit_move = "完成单位移动"
				out.confirm_finish_move = remaining
			}

			/* 非 HQ 单位：再点一次已选中的单位取消选中 */
			if (state.sel) {
				const _b = state.units.find(x => x.id === state.sel)
				const _bd = _b && UNITS_BY_ID[_b.id]
				if (_bd && _bd.type !== "HQ" && _bd.type !== "SHQ") {
					if (!Array.isArray(out.actions.select_unit))
						out.actions.select_unit = []
					if (!out.actions.select_unit.includes(state.sel))
						out.actions.select_unit.push(state.sel)
				}
			}

			out.actions.undo = state.undo.length > 0
		} else if (state.active === current && state.phase === "blitz_hq_move") {

			out.actions = {}
			const overflow = movement_overflow(state)
			const blocking = movement_blocking_overflow(state)
			out.prompt = prompt_date_pfx(state) + "闪击移动阶段：可以移动活跃HQ，移动后停止激活" +
				(blocking.length ? "（有格子超出堆叠限制）" : "")
			if (overflow.length)
				out.overflow = overflow

			const movable_hq = us => {
				const u = UNITS_BY_ID[us.id]
				return on_map(us.grid) && side_of_unit(u) === action_side(state) &&
					is_active_hq(state, us) && hq_can_move_in_active_hq_phase(state, us) &&
					!us.moved && (us.moves_left || 0) > 0
			}
			const sel_us = state.sel && state.units.find(x => x.id === state.sel)
			const sel_u = sel_us && UNITS_BY_ID[sel_us.id]
			const sel_ok = !!(sel_us && sel_u && on_map(sel_us.grid) &&
				side_of_unit(sel_u) === action_side(state) && is_active_hq(state, sel_us) &&
				hq_can_move_in_active_hq_phase(state, sel_us))
			if (state.sel && sel_ok) {

				const first_step = (sel_us.moved_steps || 0) === 0
				const sel_start_engaged = engagements_at_start(state).has(sel_us.phase_start)
				const sel_disengage = first_step && sel_start_engaged &&
					sel_us.grid === sel_us.phase_start
				out.actions.move = hex_neighbors(sel_us.grid).filter(n => {
					const st = edge_is_strait(sel_us.grid, n)
					if (edge_has(sel_us.grid, n, "不可通过格边")) return false
					if (!st && edge_has(sel_us.grid, n, "海洋/湖泊")) return false
					if (st && !first_step) return false
					if (!playable_has(state, n)) return false
							if (!may_enter_hex(state, action_side(state), n)) return false
					if (is_retreat_locked(state, n)) return false
					const n_enemy = state.units.some(x => x.grid === n &&
						side_of_unit(UNITS_BY_ID[x.id]) !== action_side(state))
					if (n_enemy) return false
					if (sel_disengage) {
						if ((state.control || {})[n] !== action_side(state)) return false
						if (is_engagement_hex(state, n)) return false
						if (edge_engage_full(state, sel_us.grid, n)) return false
					}
					return true
				})
				out.actions.stop = "停止"
			} else {
				out.actions.select_unit = state.units.filter(movable_hq).map(us => us.id)

				out.actions.end_blitz_move = blocking.length === 0
			}

			/* 活跃 HQ：再点一次已选中的 HQ 取消选中 */
			if (state.sel) {
				if (!Array.isArray(out.actions.select_unit))
					out.actions.select_unit = []
				if (!out.actions.select_unit.includes(state.sel))
					out.actions.select_unit.push(state.sel)
			}

			out.actions.undo = state.undo.length > 0

		} else if (state.phase === "supply") {

			out.actions = {}
			const sc = state.supply_choice
			if (sc && !sc.done && SIDE_OF_ROLE[current] === sc.side) {
				out.prompt = prompt_date_pfx(state) + "补给阶段：请点选要塞格中断补的单位" +
					"（每个要塞格最多保留 1 个单位不断补）"
				out.actions.supply_mark = sc.groups.reduce(
					(a, g) => a.concat(g.ids), [])

				out.actions.confirm_supply =
					sc.groups.every(g => g.ids.filter(id => sc.chosen.includes(id)).length >=
						g.ids.length - 1)

				const top = (state.undo || [])[state.undo.length - 1]
				out.actions.undo = !!(top && top.supply_choice)
				out.supply_chosen = sc.chosen.slice()
			} else if (sc && !sc.done) {
				out.prompt = prompt_date_pfx(state) + "补给阶段：请等待" + (sc.side === "SU" ? "SU" : "AX") +
					"选择要塞格断补单位"
			} else {

				out.prompt = prompt_date_pfx(state) + "补给阶段：断补结算后自动进入下一阶段"
			}
		} else if (state.phase === "diplomacy") {
			const side = action_side(state)
			out.actions = {}
			if (state.armistice && state.armistice.status === "pending") {
				out.prompt = prompt_date_pfx(state) + "外交阶段：" +
					side_label(state.armistice.offerer) + "提议" +
					state.armistice.nation + "停战（16.72），请" +
					side_label(state.armistice.responder) + "答复"
				out.actions.armistice_accept = true
				out.actions.armistice_reject = true
			} else if (state.de_pending) {
				out.prompt = prompt_date_pfx(state) + "外交阶段：盟军提议 " +
					state.de_pending.id + "，请苏联确认"
				out.actions.approve_de = true
				out.actions.reject_de = true
				out.actions.skip_de = true
			} else {
				out.prompt = prompt_date_pfx(state) + "外交阶段：请选择外交事件或跳过"
				const opts = de_options(state, side)
				if (opts.length) {
					out.actions.de_event = opts
					/* 2026-11-07 用户口径：ME/MR 把所有符合条件的委任地**全部列出**，
					 * 每个候选一个按钮，标签写成「事件名（委任地）」。 */
					const labels = {}
					for (const o of opts) {
						const base = de_base_id(o)
						const mand = de_mandate_of(o)
						const nm = (DE_META[base] || {}).name || base
						labels[o] = mand ? nm + "（" + mand + "）" : nm + "（" + base + "）"
					}
					out.action_labels = labels
				}
				/* 16.72：停战提议（每局每国一次） */
				const arm = []
				const used = state.armistice_used || {}
				if (side === "AP" && !(state.defeated && state.defeated["法国"]) &&
					!used["法国"] &&
					((state.demoralized && state.demoralized["法国"]) ||
						(state.flags && state.flags.armistice_forced)))
					arm.push("法国")
				if (side === "AX" && !(state.defeated && state.defeated["芬兰"]) &&
					!used["芬兰"])
					arm.push("芬兰")
				if (arm.length)
					out.actions.offer_armistice = arm
				/* 20.45：Solidarity 两次失败后，同盟政治必须提议法国停战 */
				if (side === "AP" && state.flags && state.flags.armistice_forced &&
					!(state.defeated && state.defeated["法国"])) {
					out.actions.offer_armistice = [ "法国" ]
					out.prompt = prompt_date_pfx(state) +
						"外交阶段：同盟 Solidarity 已两次失败，必须提议法国停战"
				} else
					out.actions.skip_de = true
			}
		} else if (state.phase === "production") {

			const side = action_side(state)
			out.actions = {}
			out.prompt = date_month_label(state, state.date_idx) + "生产阶段：当前剩余" + current_pp(state, side) + "PP"
			const natPp = Object.entries(state.national_pp || {})
				.filter(([ , v ]) => v > 0)
				.map(([ n, v ]) => n + " " + v)
			if (natPp.length)
				out.prompt += "；国家 PP：" + natPp.join("、")
			if (state.rebuild_sel) {

				const selUs = state.units.find(x => x.id === state.rebuild_sel)
				if (selUs) {
					const selU = UNITS_BY_ID[selUs.id]
					out.rebuild_sel = state.rebuild_sel

					const rbTargets = rebuild_targets(state, side, selU)
					out.actions.rebuild_move = rbTargets
					out.actions.rebuild_unit = rbTargets
					out.actions.select_rebuild = [ state.rebuild_sel ]
				} else {
					state.rebuild_sel = null
				}
				out.actions.undo = true
			} else if (state.reinf_sel) {

				const selUs = state.units.find(x => x.id === state.reinf_sel)
				if (selUs) {
					const selU = UNITS_BY_ID[selUs.id]
					out.reinf_sel = state.reinf_sel

					const rdTargets = reinf_deploy_targets(state, side, selU)
					out.actions.reinf_deploy_move = rdTargets
					out.actions.deploy_reinforce = rdTargets
					out.actions.select_reinforce = [ state.reinf_sel ]
				} else {
					state.reinf_sel = null
				}
				out.actions.undo = true
			} else if (state.v_elim) {

				const vElimIds = state.units
					.filter(us => on_map(us.grid) &&
						side_of_unit(UNITS_BY_ID[us.id]) === side)
					.map(us => us.id)
				out.actions.v_elim_units = vElimIds
				out.actions.eliminate_unit = vElimIds
				out.actions.undo = state.undo.length > 0
			} else {
				out.actions.restore_unit = restorable_units(state, side)
				out.actions.advance_reinf = advance_reinf_args(state, side)
				/* 2026-11-15：解散流程已统一为「自愿消灭」（v_elim），
				 * 生产阶段不再输出解散候选/按钮。 */
				state.sel = null

				const rebuildIds = rebuildable_units(state, side)
				out.actions.rebuild_unit = rebuildIds
				out.actions.select_rebuild = rebuildIds

				/* 16.84 注：无单位可倒戈时，可在首都建造志愿军 */
				const volBuild = volunteer_build_targets(state, side)
				if (volBuild.length)
					out.actions.build_volunteer = volBuild
				/* 17.7：盟军可在控制的红色城市组建西班牙共和卫戍（限轴心/国民派西班牙） */
				if (side === "AP" && spain_side(state) !== "AP") {
					const repTargets = []
					for (const h of SPANISH_RED_CITIES) {
						if ((state.control || {})[h] !== "AP" ||
							is_engagement_hex(state, h))
							continue
						const lim = SPANISH_RED_MAJOR.has(h) ? 2 : 1
						const n = state.units.filter(us => us.grid === h &&
							SPANISH_REP_IDS.has(String(us.id))).length
						if (n < lim)
							repTargets.push(h)
					}
					if (repTargets.length)
						out.actions.build_republican = repTargets
				}
				/* 17.7 反向：轴心可在控制的黑色城市组建国民卫戍（限共和派/盟军西班牙） */
				if (side === "AX" && spain_side(state) !== "AX") {
					const natTargets = []
					for (const h of SPANISH_BLACK_CITIES) {
						if ((state.control || {})[h] !== "AX" ||
							is_engagement_hex(state, h))
							continue
						const n = state.units.filter(us => us.grid === h &&
							SPANISH_NAT_IDS.has(String(us.id))).length
						if (n < 1)
							natTargets.push(h)
					}
					if (natTargets.length)
						out.actions.build_nationalist = natTargets
				}

				const reinfIds = pending_reinforcements(state, side)
				out.actions.reinf_deploy = reinfIds
				out.actions.select_reinforce = reinfIds

				out.actions.finish_production = true
				/* 14.6：生产阶段可自愿将本方伞兵全部 Grounded */
				if (!(state.paras_grounded && state.paras_grounded[side]) &&
					state.units.some(us => on_map(us.grid) &&
						(UNITS_BY_ID[us.id] || {}).type === "伞兵" &&
						side_of_unit(UNITS_BY_ID[us.id]) === side))
					out.actions.ground_paras = true
				if ((side === "AP" || side === "SU") && current_pp(state, side) >= 20) {
					if ((state.bh_prep && state.bh_prep[side]) > 0)
						out.actions.build_bh = true
					if (state.bh_lost && state.bh_lost[side] > 0)
						out.actions.rebuild_bh = true
				}
				/* 15.62：未交战且不再有用的 BH 可在补给阶段免 PP 移除回 Prep */
				const removable = (state.beachheads || [])
					.filter(b => b.side === side && !is_engagement_hex(state, b.hex))
					.map(b => b.hex)
				if (state.phase === "supply" && removable.length)
					out.actions.remove_bh = removable
				out.actions.v_elim = true

				const allocs = alloc_args(state, side)
				if (allocs.length)
					out.actions.allocate_pp = allocs
				const trs = transfer_args(state, side)
				if (trs.length)
					out.actions.transfer_pp = trs

				const reinfPending = out.actions.reinf_deploy.length > 0
				out.confirm_finish_reinf = reinfPending
				out.confirm_finish_production =
					!reinfPending && restorable_units(state, side).length > 0

				out.actions.undo = !!(state.rebuild_sel || state.reinf_sel ||
					state.undo.length > 0)
			}
		} else {

			out.prompt = prompt_date_pfx(state) + "第 " + state.turn + " 回合 · " + current +
				" 行动（具体游戏内容待实现）"
		}
	} else {

		const setup = (is_east_family(state.scenario) || state.engine === "grand") && state.turn === 1
		if (setup) {
			out.prompt = prompt_date_pfx(state) + "等待" + side_name_of_seat(state.active) + "进行初始设置"
		} else if (state.phase === "command") {
			out.prompt = prompt_date_pfx(state) + "指挥阶段：请等待" + side_name_of_seat(state.active) + "激活HQ"
		} else if (state.phase === "alliance_deploy") {
			out.prompt = prompt_date_pfx(state) + "16.52 新参战国部署：请等待" +
				side_label(SIDE_OF_ROLE[state.active]) + "调整部署并确认"
		} else if (state.phase === "soviet_reserve_deploy") {
			out.prompt = prompt_date_pfx(state) + "20.521 苏联预备队调整：请等待苏联玩家调整并确认"
		} else if (state.phase === "production") {

			out.prompt = prompt_date_pfx(state) + "生产阶段：请等待" + side_name_of_seat(state.active) + "进行生产"
		} else if ((state.phase === "movement" || state.phase === "hq_move" ||
				state.phase === "blitz_move" || state.phase === "blitz_hq_move") &&
				SIDE_OF_ROLE[state.active] === action_side(state)) {

			out.prompt = prompt_date_pfx(state) + "移动阶段：请等待" + side_name_of_seat(state.active) + "移动单位"
		} else if (in_combat_phase(state) && SIDE_OF_ROLE[state.active] === action_side(state)) {

			if (state.combat_stage === "settle" && state.resolve) {
				const rs = state.resolve

				if (state.attack && state.attack.step === "push")
					out.prompt = prompt_date_pfx(state) + "战斗阶段：请等待攻击方承受击退"
				else
					out.prompt = prompt_date_pfx(state) + (rs.loser === "def"
						? "战斗阶段：请等待防御方承受损失"
						: "战斗阶段：请等待攻击方承受损失")
			} else {
				const actSide = side_name_of_seat(state.active)
				out.prompt = prompt_date_pfx(state) + (state.combat_stage === "settle"
					? "战斗阶段：请等待" + actSide + "结算战斗"
					: state.combat_stage === "air"
						? "战斗阶段：请等待" + actSide + "分配空袭"
						: "战斗阶段：请等待" + actSide + "宣告战斗")
			}
		} else if (state.phase === "supply") {

			const sc = state.supply_choice
			if (sc && !sc.done)
				out.prompt = prompt_date_pfx(state) + "补给阶段：请等待" + (sc.side === "SU" ? "SU" : "AX") +
					"选择要塞格断补单位"
			else {

				out.prompt = prompt_date_pfx(state) + "补给阶段：断补结算后自动进入下一阶段"
			}
		} else {
			out.prompt = prompt_date_pfx(state) + "等待 " + state.active + " 行动"
		}
	}

	const crange = command_range_set(state)
	if (crange.size)
		out.command_range = [ ...crange ]

	if (in_combat_phase(state) && state.combat_stage !== "air" &&
		state.combat_hexes && state.combat_hexes.length) {

		if (!(state.combat_stage === "settle" && (state.attack || state.resolve)))
			out.combat_hexes = state.combat_stage === "settle"
				? Object.keys(state.battles || {})
				: (state.combat_hexes || []).filter(h => !(state.battles || {})[h])
	}

	if (in_combat_phase(state) && state.combat_stage === "settle" &&
		(state.attack || state.resolve))
		out.battle_hex = (state.attack || state.resolve).hex

	if ((state.phase === "combat" || state.phase === "movement" ||
		state.phase === "hq_move" || state.phase === "blitz_move" ||
		state.phase === "blitz_hq_move" || state.phase === "blitz_battle") &&
		state.battles && Object.keys(state.battles).length) {
		out.battles = {}
		for (const h of Object.keys(state.battles))

			out.battles[h] = state.battles[h] === "assault" ? "assault" : "battle"
	}

	if ((state.phase === "movement" || state.phase === "hq_move" ||
		state.phase === "blitz_move" || state.phase === "blitz_hq_move" ||
		state.phase === "command") &&
		state.retreats && Object.keys(state.retreats).length)
		out.retreats = Object.keys(state.retreats)

	if (state.air_marks && state.air_marks.length)
		out.air_marks = state.air_marks.map(m =>
			({ id: m.id, hex: m.hex, level: m.level, side: m.side, moved: m.moved }))
	if (state.air_sel && in_combat_phase(state) && state.combat_stage === "air")
		out.air_sel = state.air_sel

	if (state.phase === "production" && state.rebuild_sel)
		out.rebuild_sel = state.rebuild_sel

	/* 待部署增援格的选中态由生产阶段分支输出（2026-10-11 用户定义修正：仅
	 * 生产阶段与初设阶段开放部署交互；初设阶段走 select_unit/move 待部署格
	 * 判定，不输出本键）。其余阶段不输出选中态，待部署格单位不可被交互。 */

	if (state.combat_stage === "settle" && state.resolve)
		out.resolve = { hex: state.resolve.hex, loser: state.resolve.loser }

	/* 20.921：委任地基地外驻留待决 —— 客户端弹对话框（撤回 / 宣战并背叛） */
	if (state.pending_mandate) {
		out.pending_mandate = {
			units: state.pending_mandate.units.slice(),
			mandates: (state.pending_mandate.mandates || []).slice(),
		}
		out.actions = out.actions || {}
		out.actions.mandate_resolve = [ "withdraw" ].concat(
			out.pending_mandate.mandates.map(m => "dow:" + m))
	}
	/* 缓存只在本次 view 内有效，避免外部直接操作 state 后读到旧网 */
	state._rail_net_cache = {}
	return out
}