"use strict"

const PIECE_SIZE = 90
const FACE_SIZE = 180

const PIECE_BOX = 101

const STACK_DX = 14
const STACK_DY = 14
const STACK_DX_MID = 11
const STACK_DY_MID = 11
const STACK_DX_TIGHT = 8
const STACK_DY_TIGHT = 8
const STACK_MID_AT = 5
const STACK_TIGHT_AT = 8

let piece_host = null
let dead_piece_host = null
const piece_elts = {}
const stacks = {}
/* 指挥阶段「宣战」两步式：先只显示一个按钮，点击后再展开目标列表 */
let declare_war_menu_open = false

function cell_of(grid) {
	if (!grid)
		return null
	const areaName = typeof grid === "string" && grid.startsWith("AREA:") ? grid.slice(5) : null
	if (areaName && typeof view !== "undefined" && view && view.areas && view.areas[areaName]) {
		const a = view.areas[areaName]
		return { x: a.x + a.w / 2, y: a.y + a.h / 2, w: 0, h: 0 }
	}
	const c = data.cells[grid]
	if (c)
		return c
	/* 3306：印度守军固定初设格。地图数据中没有该格的属性，
	 * 仅按行33/列6 的几何位置提供一个显示锚点，不改动格子属性。 */
	if (grid === "3306" && data.cells["3315"] &&
		typeof view !== "undefined" && view && /1939/.test(view.scenario || "")) {
		const ref = data.cells["3315"]
		return { x: ref.x - 9 * data.hex_w, y: ref.y, w: 0, h: 0 }
	}
	/* 2026-10-11 阵亡区迁移：阵亡格位于主地图内，x/y 即棋子定位中心
	 * （102×102 方格左上角 +51 换算），直接返回坐标 */
	const p = (data.panel_cells || window.panel_cells || {})[grid]
	if (p && p.area === "阵亡区域")
		return { x: p.x, y: p.y, w: 0, h: 0 }
	return p
}

function host_of(grid) {
	const pc = data.panel_cells || window.panel_cells || {}
	const cell = pc[grid]
	if (cell && cell.area !== "阵亡区域")
		return null
	if (cell && cell.area === "阵亡区域")
		return dead_piece_host || piece_host
	/* 阵亡区单位随主地图内容渲染在 #pieces 层 */
	return piece_host
}

function show_secondary_panel(name) {
	document.getElementById("info_menu").open = false
	for (const li of document.querySelectorAll("#info_menu menu li")) {

		if (li.dataset.panel)
			li.classList.toggle("checked", li.dataset.panel === name)
	}
	for (const el of document.querySelectorAll(".secondary-panel"))
		el.hidden = el.dataset.panel !== name
	const wrap = document.querySelector('.secondary-panel[data-panel="' + name + '"]')
	if (wrap)
		scroll_into_view(wrap)
}

const LAYER_DIR = {
	base: "第1层-底色",
	type: "第2层-兵种",
	scale: "第3层-规模",
	special: "第4层-特殊身份",
	label: "第5层-番号",
	level: "第6层-兵力数值",
}
const TYPE_ASSET = {
	步兵: "步兵", 机步: "机步", 山地步兵: "山地步兵",
	骑兵: "骑兵", 要塞: "要塞", 装甲: "装甲", 两栖步兵: "两栖步兵",
	突击: "突击", 伞兵: "伞兵", 坦克: "装甲",
	卫戍: null,
	HQ: null, THQ: null, SHQ: null,
}

const assets = {}
let assets_ready = false

const face_cache = {}

function on_init(scenario, options, static_view) {

	const map_el = document.getElementById("map")
	if (map_el)
		map_el.style.backgroundImage = scenario === "蓝色方案（1942年6月）"
			|| scenario === "东线（1942年6月）"
			|| scenario === "巴巴罗萨教学剧本"
			? 'url("East.webp")' : 'url("Map.webp")'
	piece_host = document.getElementById("pieces")
	dead_piece_host = document.getElementById("dead_pieces")
	observe_turn_panel()
	window.addEventListener("resize", fit_turn_panel)

	const pb = document.getElementById("piece_button")
	if (pb) {
		pb.title = PIECE_VIEW_TITLES[0]
		pb.addEventListener("click", toggle_piece_display)
	}

	if (map_el) {
		map_el.addEventListener("mousedown", evt => {
			if (evt.button === 0)
				blur_stack()
		})
	}
	load_assets().then(() => {
		assets_ready = true
		render_pieces()
		update_move_targets()
		update_overflow()
	})
}

function update_turn_info() {
	const el = document.getElementById("turn_info")
	if (!el)
		return
	const pp = view.pp || {}
	const air = view.air_power || { AX: "DF", SU: "SF" }
	const lines = [
		"AX :" + (typeof pp.AX === "number" ? pp.AX : "?") + " PP，空袭" + (air.AX || "?"),
	]
	if (typeof pp.AP === "number")
		lines.push("AP :" + pp.AP + " PP，空袭" + (air.AP || "?"))
	lines.push("SU :" + (typeof pp.SU === "number" ? pp.SU : "?") + " PP，空袭" + (air.SU || "?"))
	const mySide = player_side()
	const fp = mySide && view.front_pp && view.front_pp[mySide]
	if (fp)
		lines.push("战线 PP：WF" + (fp.WF || 0) + " EF" + (fp.EF || 0) +
			" MF" + (fp.MF || 0))
	lines.push("东线天气：" + (view.weather_east || "干燥"))
	lines.push("西线天气：" + (view.weather_west || "干燥"))
	if (view.naval_supremacy)
		lines.push("海军霸权：" + view.naval_supremacy)
	el.textContent = lines.join("\n")
}

/* 20.921：盟军在委任地基地外驻留时，移动结束会挂起，这里弹对话框让玩家
 * 二选一：撤回，或对委任地宣战（构成背叛）。 */
function maybe_show_mandate_dialog() {
	const exist = document.getElementById("mandate_dialog")
	if (!view || !view.pending_mandate) {
		if (exist)
			exist.remove()
		return
	}
	if (exist)
		return
	const pm = view.pending_mandate
	const names = (pm.mandates || []).join("、")
	const box = document.createElement("div")
	box.id = "mandate_dialog"
	box.innerHTML =
		'<div class="md_title">20.921 委任地驻留</div>' +
		'<div class="md_body">盟军不得在基地外驻留；如驻留需对委任地宣战（构成背叛）。</div>' +
		'<div class="md_mandate">驻留委任地：' + names + '</div>'
	const withdraw = document.createElement("button")
	/* 2026-11-12 用户口径：这里的「撤回」与工具栏「撤回」(undo) 同效——
	 * 撤销本次「完成单位移动」，由玩家自行把单位移出基地外。 */
	withdraw.textContent = "撤回（撤销本次完成移动）"
	withdraw.addEventListener("click", () => {
		box.remove()
		send_action("mandate_resolve", "withdraw")
	})
	box.appendChild(withdraw)
	for (const m of pm.mandates || []) {
		const b = document.createElement("button")
		b.textContent = "对" + m + "宣战（背叛）"
		b.addEventListener("click", () => {
			box.remove()
			send_action("mandate_resolve", "dow:" + m)
		})
		box.appendChild(b)
	}
	document.body.appendChild(box)
}

function on_update() {
	hide_hq_menu()
	if (assets_ready)
		render_pieces()
	render_area_boxes()
	update_move_targets()
	update_overflow()
	update_combat_hexes()
	update_command_range()
	update_turn_info()
	maybe_show_mandate_dialog()

	action_button_imp("end_setup", "完成初设", () => {
		if (view.confirm_end_setup && !confirm("你确定要完成初设吗？"))
			return
		send_action("end_setup")
	})

	action_button_imp("confirm_command", "结束指挥阶段", () => {
		if (view.confirm_zero_hq &&
			!confirm("你没有激活任意HQ！请问你确定要结束指挥阶段吗？"))
			return
		send_action("confirm_command")
	})

	action_button("stop")

	action_button_imp("finish_unit_move", "完成单位移动", () => {
		const n = view.confirm_finish_move || 0
		if (n > 0 &&
			!confirm("你还有" + n + "个单位可以移动！请问你确定要完成单位移动吗？"))
			return
		send_action("finish_unit_move")
	})

	action_button("end_move", "结束移动阶段")

	action_button("confirm_reserve_deploy", "完成预备队调整")

	action_button("end_blitz_move", "结束闪击移动阶段")

	confirm_action_button("end_combat", "结束战斗阶段",
		"你没有宣告任何战斗！请问你确定要结束战斗阶段吗？")

	action_button_imp("finish_production", "完成生产", () => {

		if (view.confirm_finish_reinf) {
			if (!confirm("你还有增援未部署。未部署的增援会留在待部署池，可延迟到后续任意回合再部署（次数不限）。是否确认完成生产？"))
				return
		} else if (view.confirm_finish_production &&
			!confirm("你还有可以恢复的单位！请问确定要完成生产吗？"))
			return
		send_action("finish_production")
	})

	action_button("v_elim", "自愿消灭")
	if (view.actions && view.actions.ground_paras)
		action_button_imp("ground_paras", "Grounded 本方伞兵", () => {
			if (!confirm("14.6：Grounded 后本方伞兵永久不能再空降（重建成本减半）。确定吗？"))
				return
			send_action("ground_paras")
		})
	if (view.actions && view.actions.build_bh)
		action_button("build_bh", "建造 BH（20 PP）")
	if (view.actions && view.actions.rebuild_bh)
		action_button("rebuild_bh", "重建 BH 至 Prep（20 PP）")
	if (view.actions && Array.isArray(view.actions.build_volunteer)) {
		for (const id of view.actions.build_volunteer) {
			const u = (view.units || []).find(x => x.id === id) ||
				(data.units || []).find(x => x.id === id)
			action_button_with_argument("build_volunteer", id,
				"建造志愿军：" + (u ? u.name : id))
		}
	}
	if (view.actions && Array.isArray(view.actions.build_republican)) {
		for (const hex of view.actions.build_republican) {
			const nm = (data.geography.cells[hex] || {}).name || hex
			action_button_with_argument("build_republican", hex,
				"组建共和卫戍：" + nm)
		}
	}
	if (view.actions && Array.isArray(view.actions.build_nationalist)) {
		for (const hex of view.actions.build_nationalist) {
			const nm = (data.geography.cells[hex] || {}).name || hex
			action_button_with_argument("build_nationalist", hex,
				"组建国民卫戍：" + nm)
		}
	}
	if (view.actions && Array.isArray(view.actions.advance_reinf)) {
		for (const id of view.actions.advance_reinf) {
			const u = (view.units || []).find(x => x.id === id)
			action_button_with_argument("advance_reinf", id,
				"提前增援：" + (u ? u.name : id))
		}
	}

	action_button("confirm_supply", "确定")

	action_button("confirm_battle", "确认战斗")

	action_button("confirm_loss", "确定")

	action_button("confirm_air", "确认空袭")

	action_button("cancel_air", "放弃空袭")

	action_button("reduce_level", "减少兵力")
	action_button("increase_level", "增加兵力")

	if (view.actions && Array.isArray(view.actions.allocate_pp)) {
		for (const arg of view.actions.allocate_pp) {
			const m = String(arg).match(/^(EF|MF)([+-])(\d+)$/)
			if (!m)
				continue
			action_button_with_argument("allocate_pp", arg,
				m[1] + " " + m[2] + m[3] + " PP")
		}
	}
	if (view.actions && Array.isArray(view.actions.choose_flex)) {
		for (const arg of view.actions.choose_flex) {
			const [ id, front ] = arg.split(":")
			action_button_with_argument("choose_flex", arg,
				"Flex " + front + " 主战线")
		}
	}
	if (view.actions && Array.isArray(view.actions.transfer_pp)) {
		for (const arg of view.actions.transfer_pp)
			action_button_with_argument("transfer_pp", arg,
				"Transfer " + arg.replace(">", "→") + "（10 PP）")
	}
	if (view.actions && Array.isArray(view.actions.de_event)) {
		const labels = view.action_labels || {}
		for (const id of view.actions.de_event)
			action_button_with_argument("de_event", id, labels[id] || ("外交：" + id))
	}
	if (view.actions && view.actions.approve_de)
		action_button("approve_de", "同意盟军外交事件")
	if (view.actions && view.actions.reject_de)
		action_button("reject_de", "否决盟军外交事件")
	if (view.actions && Array.isArray(view.actions.offer_armistice)) {
		for (const nation of view.actions.offer_armistice)
			action_button_with_argument("offer_armistice", nation, "提议" + nation + "停战")
	}
	if (view.actions && view.actions.armistice_accept)
		action_button("armistice_accept", "接受停战")
	if (view.actions && view.actions.armistice_reject)
		action_button("armistice_reject", "拒绝停战")
	action_button("skip_de", "跳过外交")
	if (view.actions && Array.isArray(view.actions.border_dispute)) {
		for (const h of view.actions.border_dispute) {
			const name = (data.hex_names && data.hex_names.names &&
				data.hex_names.names[h]) || h
			action_button_with_argument("border_dispute", h, "边境争议：" + name)
		}
	}
	const dowTargets = view.actions && Array.isArray(view.actions.declare_war)
		? view.actions.declare_war : []
	if (!dowTargets.length)
		declare_war_menu_open = false
	let dwBtn = document.getElementById("declare_war_menu_button")
	if (!dwBtn) {
		dwBtn = document.createElement("button")
		dwBtn.id = "declare_war_menu_button"
		dwBtn.addEventListener("click", () => {
			declare_war_menu_open = !declare_war_menu_open
			on_update()
		})
		document.getElementById("actions").prepend(dwBtn)
	}
	dwBtn.hidden = !dowTargets.length
	dwBtn.textContent = declare_war_menu_open ? "取消宣战" : "宣战"
	if (declare_war_menu_open) {
		for (const nation of dowTargets)
			action_button_with_argument("declare_war", nation,
				"宣战：" + nation)
	} else {
		/* 收起时隐藏已生成的目标按钮；再次展开时上面的循环会重新显示 */
		for (const b of document.querySelectorAll('button[id^="declare_war_"]'))
			if (b.id !== "declare_war_menu_button")
				b.hidden = true
	}
	/* 16.52：新参战国部署——点选高亮单位后用增加/减少兵力按钮，再分国结算。
	 * 先隐藏上一阶段残留的「结算和平生产」按钮，再按当前名单重建。 */
	for (const b of document.querySelectorAll('button[id^="alliance_prod_"]'))
		b.hidden = true
	if (view.actions && Array.isArray(view.actions.alliance_prod)) {
		for (const nation of view.actions.alliance_prod)
			action_button_with_argument("alliance_prod", nation,
				"结算和平生产：" + nation + "（余 PP 作废）")
	}
	/* 16.52：确认按钮要**无条件调用**，否则上一阶段的按钮会残留在工具栏
	 * （action_button 只在被调用时才按 view.actions 隐藏自己）。 */
	action_button("alliance_confirm", "完成新参战国部署")
	action_button("sea_cancel", "取消海运")
	/* 2026-11-13：SHQ「海上运输」是激活指令；选中港口单位后直接高亮目标港，
	 * 不再生成「海运：X」按钮。 */
	if (view.actions && Array.isArray(view.actions.sea_invade)) {
		for (const id of view.actions.sea_invade) {
			const u = (view.units || []).find(x => x.id === id)
			action_button_with_argument("sea_invade", id,
				"登陆：" + (u ? u.name : id))
		}
	}
	if (view.actions && Array.isArray(view.actions.sea_assault)) {
		for (const h of view.actions.sea_assault) {
			const name = (data.hex_names && data.hex_names.names &&
				data.hex_names.names[h]) || h
			action_button_with_argument("sea_assault", h, "登陆至 " + name)
		}
	}
	/* 2026-11-12：海上运输改为「目标格高亮 + 点击」（不再铺一栏按钮）。
	 * 目标列表仍在 view.actions.sea_move / sea_move_cost，由 update_move_targets 渲染。 */
	if (view.actions && Array.isArray(view.actions.area_combat)) {
		for (const name of view.actions.area_combat)
			action_button_with_argument("area_combat", name, "Area 继续战斗：" + name)
	}
	if (view.actions && Array.isArray(view.actions.area_air)) {
		for (const name of view.actions.area_air)
			action_button_with_argument("area_air", name, "Area 空袭：" + name)
	}

	action_button("shq_cancel", "结束高级指挥")

	action_button("undo", "撤回")

	if (control_layer_visible)
		render_control_layer()
}

const PIECE_VIEW_TITLES = [
	"正常显示（点击隐藏所有算子信息）",
	"隐藏所有算子信息（再次点击完全隐藏）",
	"完全隐藏所有算子（再次点击恢复正常）",
]
let piece_view_state = 0

function toggle_piece_display() {
	piece_view_state = (piece_view_state + 1) % 3
	document.body.classList.toggle("pieces_hidden", piece_view_state === 2)
	const btn = document.getElementById("piece_button")
	if (btn)
		btn.title = PIECE_VIEW_TITLES[piece_view_state]

	render_pieces()
}

let log_box_ax = 0
let log_box_su = 0
function on_log(text, ix) {
	const p = document.createElement("div")
	let s = String(text)

	if (ix < log_box_ax) log_box_ax = 0
	if (ix < log_box_su) log_box_su = 0
	if (s.startsWith(">")) {
		p.classList.add("i")
		s = s.substring(1)
	}
	if (s.startsWith("#ax ")) {
		s = s.substring(4)
		p.className = "h4"
		log_box_ax = ix
	} else if (s.startsWith("#su ")) {
		s = s.substring(4)
		p.className = "h4"
		log_box_su = ix
	} else if (s.startsWith(".h3 su ")) {

		p.className = "h3 su"
		s = s.substring(7)
	} else if (s.startsWith(".h3 ")) {
		p.className = "h3"
		s = s.substring(4)
	} else if (s.startsWith(".h1 ")) {
		p.className = "h1"
		s = s.substring(4)
	} else if (s === "") {
		log_box_ax = 0
		log_box_su = 0
	}
	if (log_box_ax) p.classList.add("group", "ax")
	if (log_box_su) p.classList.add("group", "su")

	const m = s.match(/^@([^@:]+):([^@]+)@(.*)$/)
if (m) {
			const span = document.createElement("span")
			span.className = "hextip"
			span.textContent = m[3]
			span.addEventListener("mouseenter", () => show_log_hex_highlight(m[2]))
			span.addEventListener("mouseleave", hide_log_hex_highlight)
			span.addEventListener("click", () => pan_to_log_hex(m[2]))
			p.appendChild(span)
		} else {

			const dm = String(s).match(/^(.+\((SF|DF|TF)\))：([1-6](?:\/[1-6])*)$/)
			if (dm) {
				const fp = dm[2]
				const side = s.includes("空袭") ? PLAYER_SIDE[view.active_seat || view.active] : log_side_of_line(s)
				const hit = d => fp === "SF" ? d === 6
					: fp === "DF" ? (d === 5 || d === 6)
					: d >= 4
				const cls = side === "AX" ? "die-ax" : side === "SU" ? "die-su" : null
				p.appendChild(document.createTextNode(dm[1]))
				dm[3].split("/").forEach((d, i) => {
					if (i > 0)
						p.appendChild(document.createTextNode("/"))
					if (cls && hit(Number(d))) {
						const sp = document.createElement("span")
						sp.className = "die " + cls
						sp.textContent = d
						p.appendChild(sp)
					} else {
						p.appendChild(document.createTextNode(d))
					}
				})
			} else {
				p.textContent = s
			}
		}
	return p
}

function log_hex_of(grid) {
	return (grid && data.cells[grid]) ? grid : null
}

function show_log_hex_highlight(grid) {
	const host = document.getElementById("loghex")
	if (!host)
		return
	host.textContent = ""
	const g = log_hex_of(grid)
	if (!g)
		return
	const segs = target_edges([ g ])
	if (segs.length)
		host.appendChild(build_targetlines_svg(segs, "#0f0"))
}
function hide_log_hex_highlight() {
	const host = document.getElementById("loghex")
	if (host)
		host.textContent = ""
}
function pan_to_log_hex(grid) {
	if (!log_hex_of(grid) || !data.cells[grid])
		return
	const c = data.cells[grid]

	const anchor = document.createElement("div")
	anchor.style.position = "absolute"
	anchor.style.width = "1px"
	anchor.style.height = "1px"
	anchor.style.left = c.x + "px"
	anchor.style.top = c.y + "px"
	document.getElementById("map").appendChild(anchor)
	try {
		scroll_into_view(anchor)
	} finally {
		setTimeout(() => anchor.remove(), 600)
	}
}

function load_assets() {
	const list = data.assets || []
	return Promise.all(list.map(a => new Promise(res => {
		const img = new Image()
		const done = () => {

			if (img.complete && img.naturalWidth > 0)
				assets[a.layer + "/" + a.file] = img
			res()
		}
		img.onload = done
		img.onerror = done
		img.src = "pieces/" + LAYER_DIR[a.layer] + "/" + a.file
	})))
}

function side_of(u) {
	const n = data.nations_by_code[u.nation]
	return n ? n.side : "AX"
}

function log_side_of_line(s) {
	const m = String(s).match(/^([A-Z]{2})\s/)
	return m ? side_of({ nation: m[1] }) : null
}

const PLAYER_SIDE = {
	"Axis Powers": "AX",
	"Allied Powers": "AP",
	"Soviet Union": "SU",
}

/* 1939 双人/单人模式中，玩家角色可能控制多个行动席位；view.your_seat
 * 由规则层给出当前应查看的席位（普通三人局等于玩家角色）。 */
function player_side() {
	return PLAYER_SIDE[(view && view.your_seat) || player]
}

function is_selectable(u) {
	if (player === "Observer" || !view || view.active !== player)
		return false
	if (view.sel && view.sel !== u.id)
		return false
	/* 16.52：新参战国可能倒向非默认阵营（如罗马尼亚加入盟军），
	 * 阵营归属以规则层给出的 select_unit 名单为准。 */
	if (view.phase !== "alliance_deploy" && player_side() !== side_of(u))
		return false

	const isArea = typeof u.grid === "string" && u.grid.startsWith("AREA:")
	if (!data.cells[u.grid] && !isArea && !(view.phase === "setup" &&
			view.actions && Array.isArray(view.actions.select_unit) &&
			view.actions.select_unit.includes(u.id)))
		return false
	const acts = view.actions
	return !!(acts && Array.isArray(acts.select_unit) && acts.select_unit.includes(u.id))
}

function is_evac_unit(u) {
	if (player === "Observer" || !view || view.active !== player)
		return false
	if (view.sel)
		return false
	if (player_side() !== side_of(u))
		return false
	const acts = view.actions
	return !!(acts && Array.isArray(acts.sea_evacuate) && acts.sea_evacuate.includes(u.id))
}

function is_restorable(u) {
	if (player === "Observer" || !view || view.active !== player)
		return false
	/* 16.52：新参战国可能倒向非默认阵营，候选以规则层名单为准。 */
	if (view.phase === "alliance_deploy") {
		const acts = view.actions
		return !!(acts && Array.isArray(acts.alliance_candidates) &&
			acts.alliance_candidates.includes(u.id))
	}
	if (player_side() !== side_of(u))
		return false
	const acts = view.actions
	return !!(acts && Array.isArray(acts.restore_unit) && acts.restore_unit.includes(u.id))
}

function is_rebuildable(u) {
	if (player === "Observer" || !view || view.active !== player)
		return false
	if (player_side() !== side_of(u))
		return false

	if (view.rebuild_sel)
		return view.rebuild_sel === u.id
	const acts = view.actions
	return !!(acts && Array.isArray(acts.rebuild_unit) && acts.rebuild_unit.includes(u.id))
}

function is_v_elim_unit(u) {
	if (player === "Observer" || !view || view.active !== player)
		return false
	if (player_side() !== side_of(u))
		return false
	const acts = view.actions
	return !!(acts && Array.isArray(acts.v_elim_units) && acts.v_elim_units.includes(u.id))
}

function is_reinf_deployable(u) {
	if (player === "Observer" || !view || view.active !== player)
		return false
	if (player_side() !== side_of(u))
		return false

	if (view.reinf_sel)
		return view.reinf_sel === u.id
	const acts = view.actions
	return !!(acts && Array.isArray(acts.reinf_deploy) && acts.reinf_deploy.includes(u.id))
}

function is_command_hq(u) {
	if (player === "Observer" || !view || view.active !== player)
		return false
	const acts = view.actions
	return !!(acts && Array.isArray(acts.command_hq) && acts.command_hq.includes(u.id))
}

function is_deploying_hq(u) {
	if (player === "Observer" || !view || view.active !== player)
		return false
	return view.phase === "command" && view.sel === u.id
}

function is_shq_ready(u) {
	if (player === "Observer" || !view || view.active !== player)
		return false
	const acts = view.actions

	if (view.phase === "movement")
		return !!(acts && Array.isArray(acts.shq_ready) && acts.shq_ready.includes(u.id))

	if (view.phase === "hq_move" && (u.type === "SHQ" || u.type === "THQ"))
		return !!(acts && Array.isArray(acts.select_unit) && acts.select_unit.includes(u.id))
	return false
}

function is_airdrop_hq_ready(u) {
	if (player === "Observer" || !view || view.active !== player)
		return false
	if (view.phase !== "movement")
		return false
	const acts = view.actions
	return !!(acts && Array.isArray(acts.airdrop_ready) && acts.airdrop_ready.includes(u.id))
}

function is_loss_unit(u) {
	if (player === "Observer" || !view)
		return false

	const in_combat = view.phase === "combat" || view.phase === "blitz_battle"
	const act_side = PLAYER_SIDE[view.active_seat || view.active]
	const def_loss_turn = in_combat && view.combat_stage === "settle" &&
		view.resolve && view.resolve.loser === "def" &&
		player_side() !== act_side && player_side() !== undefined
	if (view.active !== player && !def_loss_turn)
		return false
	const acts = view.actions
	return !!(acts && Array.isArray(acts.apply_loss) && acts.apply_loss.includes(u.id))
}

function is_push_unit(u) {
	if (player === "Observer" || !view || view.active !== player)
		return false
	if (view.push_sel && view.push_sel !== u.id)
		return false
	if (player_side() !== side_of(u))
		return false
	if (!data.cells[u.grid])
		return false
	const acts = view.actions
	return !!(acts && Array.isArray(acts.select_push) && acts.select_push.includes(u.id))
}

function is_supply_mark_unit(u) {
	if (player === "Observer" || !view)
		return false
	if (view.phase !== "supply")
		return false
	if (player_side() !== side_of(u))
		return false
	if (!data.cells[u.grid])
		return false
	const acts = view.actions
	return !!(acts && Array.isArray(acts.supply_mark) && acts.supply_mark.includes(u.id))
}

function is_supply_chosen(u) {
	if (player === "Observer" || !view || view.phase !== "supply")
		return false
	return !!(Array.isArray(view.supply_chosen) && view.supply_chosen.includes(u.id))
}

function hide_hq_menu() {
	const a = document.getElementById("hq_menu")
	if (a)
		a.hidden = true
	const b = document.getElementById("shq_menu")
	if (b)
		b.hidden = true
	const c = document.getElementById("airdrop_menu")
	if (c)
		c.hidden = true
}

function show_hq_menu(evt, menu_id, target_id, title) {
	const menu = document.getElementById(menu_id)
	if (!menu)
		return
	let shown = false
	for (const item of menu.querySelectorAll("li")) {
		const action = item.dataset.action
		if (!action)
			continue
		if (view && view.actions && view.actions[action] &&
			view.actions[action].includes(target_id)) {
			shown = true
			item.hidden = false
			item.style.display = ""
			item.classList.add("action")
			item.classList.remove("disabled")
			item.onclick = function (e) {
				e.stopPropagation()
				send_action(action, target_id)
				hide_hq_menu()
			}
		} else {
			/* 当前阶段不可用的选项直接隐藏：避免同名的「常规移动/铁路运输」
			 * 出现两遍，也避免 SHQ 显示不可用的闪击等选项。 */
			item.hidden = true
			item.style.display = "none"
			item.classList.remove("action")
			item.classList.add("disabled")
			item.onclick = null
		}
	}
	if (!title)
		title = ""
	const title_item = menu.querySelector("li.title")
	if (title_item) {
		title_item.textContent = title
		title_item.onclick = hide_hq_menu
	}
	if (shown) {
		menu.onmouseleave = hide_hq_menu
		menu.hidden = false
		const w = menu.clientWidth, h = menu.clientHeight
		const x = Math.max(5, Math.min(evt.clientX - w / 2, window.innerWidth - w - 5))
		const y = Math.max(5, Math.min(evt.clientY - 12, window.innerHeight - h - 40))
		menu.style.left = x + "px"
		menu.style.top = y + "px"
		evt.stopPropagation()
	} else {
		menu.hidden = true
	}
}

function show_hq_command_menu(evt, u) {
	hide_hq_menu()
	show_hq_menu(evt, "hq_menu", u.id, u.type + "(" + u.level + ")")
}

function show_shq_command_menu(evt, u) {
	hide_hq_menu()
	show_hq_menu(evt, "shq_menu", u.id,
		"剩余高级指挥：" + (u.shq_cmd_left != null ? u.shq_cmd_left : "?"))
}

function show_airdrop_command_menu(evt, u) {
	hide_hq_menu()
	show_hq_menu(evt, "airdrop_menu", u.id, u.type + "(" + u.level + ")")
}

function bevel_cls(nation) {
	const n = data.nations_by_code[nation]
	if (!n)
		return "ah"
	if (n.bevel === "AH/BE")
		return side_of({ nation }) === "AP" ? "be" : "ah"
	return String(n.bevel).toLowerCase()
}

function make_face(u, level, hidden) {
	const canvas = document.createElement("canvas")
	canvas.width = canvas.height = FACE_SIZE
	const g = canvas.getContext("2d")
	const draw = (layer, file) => {
		const im = assets[layer + "/" + file]

		if (im && im.complete && im.naturalWidth > 0)
			g.drawImage(im, 0, 0, FACE_SIZE, FACE_SIZE)
	}
	const side = side_of(u)

	if (hidden) {
		let base = side === "SU" ? "SU底色.png" : side + "-" + u.nation + "底色.png"
		if (!assets["base/" + base])
			base = u.nation + "底色.png"
		draw("base", base)
		return canvas.toDataURL()
	}

	let base = side + "-" + u.nation + "底色.png"
	if (!assets["base/" + base])
		base = u.nation + "底色.png"
	draw("base", base)

	const typeAsset = TYPE_ASSET[u.type]
	if (typeAsset) {
		let typeFile = typeAsset + "兵种.png"
		if (typeAsset === "机步" || typeAsset === "装甲") {
			const natFile = u.nation + typeAsset + "兵种.png"
			if (assets["type/" + natFile])
				typeFile = natFile
		}
		draw("type", typeFile)
	}

	if (u.scale && u.scale !== "无")
		draw("scale", u.scale + "规模.png")

	if (u.special && u.special !== "无" && u.special !== "和") {
		for (const sp of String(u.special).split(/[，,]/)) {
			const ident = sp.trim()
			if (ident)
				draw("special", ident + ".png")
		}
	}

	if (u.label && u.label !== "无") {
		let lname = "番号" + u.label + ".png"
		if (!assets["label/" + lname])
			lname = u.label + ".png"
		draw("label", lname)
	}

	draw("level", "兵力" + level + "-" + u.level_max + ".png")
	return canvas.toDataURL()
}

function get_face(u, level, hidden) {
	const lv = Math.max(u.level_min, Math.min(u.level_max, level))
	const key = lv + (hidden ? ":h" : "")
	let fc = face_cache[u.id]
	if (!fc)
		fc = face_cache[u.id] = {}
	if (!fc[key])
		fc[key] = make_face(u, lv, hidden)
	return fc[key]
}

function apply_face(el, u) {
	el.className = "piece bevel_" + bevel_cls(u.nation)
	el.style.backgroundImage = 'url("' + get_face(u, u.level, u.hidden || piece_view_state === 1) + '")'
	el.style.backgroundSize = PIECE_SIZE + "px " + PIECE_SIZE + "px"
	el.style.backgroundPosition = "0 0"
}

const AX_NATION_LAYER = {
	GE: 5, IT: 4, RO: 3, HU: 2, BU: 1,
}
const TYPE_LAYER = {
	SHQ: 13, THQ: 12, HQ: 11, 要塞: 10, 伞兵: 9, 装甲: 8, 机步: 7,
	骑兵: 6, 突击: 5, 山地步兵: 4, 两栖步兵: 3,
	步兵: 2, 卫戍: 1,
}

function label_layer(label) {
	if (!label || label === "无")
		return 0
	return /^\d+$/.test(label) ? 1 : 2
}

function engagement_order(elts) {
	const grid = elts.length && elts[0].u ? elts[0].u.grid : null
	if (grid && view.engagements && view.engagements[grid])
		return view.engagements[grid]
	let ax = Infinity, su = Infinity
	for (const el of elts) {
		const u = el.u
		if (u.entry === undefined)
			continue
		const s = side_of(u)
		if (s === "AX")
			ax = Math.min(ax, u.entry)
		else if (s === "SU")
			su = Math.min(su, u.entry)
	}
	if (ax === Infinity || su === Infinity)
		return null
	return ax < su
		? { attacker: "SU", defender: "AX" }
		: { attacker: "AX", defender: "SU" }
}

function compare_stack_units(a, b, eng) {
	const au = a.u, bu = b.u

	const am = !!au.marker, bm = !!bu.marker
	if (am || bm) {
		if (am !== bm)
			return am ? 1 : -1
		const ai = parseInt(au.marker_id !== undefined ? au.marker_id : au.id, 10)
		const bi = parseInt(bu.marker_id !== undefined ? bu.marker_id : bu.id, 10)
		return bi - ai
	}

	if (eng) {
		const as = side_of(au), bs = side_of(bu)
		if (as !== bs) {
			if (as === eng.attacker)
				return 1
			if (bs === eng.attacker)
				return -1
			return 0
		}
	}
	let d = (AX_NATION_LAYER[au.nation] || 0) - (AX_NATION_LAYER[bu.nation] || 0)
	if (d) return d
	d = (TYPE_LAYER[au.type] || 0) - (TYPE_LAYER[bu.type] || 0)
	if (d) return d
	d = au.level_max - bu.level_max
	if (d) return d
	d = label_layer(au.label) - label_layer(bu.label)
	if (d) return d
	if (label_layer(au.label) === 1 && label_layer(bu.label) === 1) {
		d = parseInt(au.label, 10) - parseInt(bu.label, 10)
		if (d) return -d
	}
	d = parseInt(au.id, 10) - parseInt(bu.id, 10)
	return -d
}

function render_area_boxes() {
	const map_el = document.getElementById("map")
	if (!map_el)
		return
	for (const el of map_el.querySelectorAll(".area_box"))
		el.remove()
	if (!view || !view.areas)
		return
	/* 18.0：Area 有部队 / 交战中 / 当前可移动目标时，画矩形边框
	 * （与六角格区分；pointer-events: none，不拦截操作）。 */
	const targets = new Set()
	const acts = view.actions || {}
	for (const k of [ "area_move", "area_enter" ])
		if (Array.isArray(acts[k]))
			for (const n of acts[k])
				targets.add(n)
	for (const name in view.areas) {
		const a = view.areas[name]
		if (!a || typeof a.x !== "number")
			continue
		const hasUnits = !!(a.units && a.units.length)
		if (!hasUnits && !a.engaged && !targets.has(name))
			continue
		const el = document.createElement("div")
		el.className = "area_box" + (a.engaged ? " engaged" : "")
		el.style.left = a.x + "px"
		el.style.top = a.y + "px"
		el.style.width = a.w + "px"
		el.style.height = a.h + "px"
		el.textContent = name
		el.title = name + " / " + (a.side || "-") + (a.pp ? " / PP " + a.pp : "")
		map_el.appendChild(el)
	}
}

function render_pieces() {
	const seen = new Set()
	for (const cell in stacks)
		stacks[cell].length = 0

	for (const u of view.units || []) {

		const want = host_of(u.grid)
		if (!want)
			continue
		let el = piece_elts[u.id]
		if (!el) {
			el = document.createElement("div")
			want.appendChild(el)
			bind_piece_click(el)
			piece_elts[u.id] = el
		} else {

			if (el.parentNode !== want)
				want.appendChild(el)
		}
		apply_face(el, u)

		el.u = u

el.classList.toggle("selectable", is_selectable(u) || is_command_hq(u) ||
			is_loss_unit(u) || is_shq_ready(u) || is_airdrop_hq_ready(u) ||
			is_push_unit(u) || is_evac_unit(u) ||
			is_supply_mark_unit(u) || is_restorable(u) || is_rebuildable(u) ||
			is_v_elim_unit(u) || is_reinf_deployable(u))
			el.classList.toggle("selected", view.sel === u.id || view.push_sel === u.id ||

				view.rebuild_sel === u.id ||

				view.reinf_sel === u.id ||

				is_supply_chosen(u))
		/* 16.52：平时生产候选单位用金色边框标出，选中后仍显示青色 */
		el.classList.toggle("alliance_candidate",
			view.phase === "alliance_deploy" && is_restorable(u))
		el.classList.toggle("moving", view.sel === u.id &&
			(view.phase === "movement" || view.phase === "hq_move" ||
				view.phase === "blitz_move" || view.phase === "blitz_hq_move" ||
				(view.phase === "command" && is_deploying_hq(u))))

		render_hq_order(el, u)

		render_airdrop_hq(el, u)

		render_rail_loaded(el, u)

		render_airdrop_unit(el, u)

		render_retreat(el, u)

		render_out_of_supply(el, u)

		/* 20.492：转化出的自由法国单位，左侧中央加「FF」角标 */
		render_ff_badge(el, u)

		if (!stacks[u.grid])
			stacks[u.grid] = []
		const stk = stacks[u.grid]
		el.stk = stk
		stk.push(el)
		seen.add(u.id)
	}

	for (const id in piece_elts) {
		if (!seen.has(id)) {
			piece_elts[id].remove()
			delete piece_elts[id]
		}
	}

	for (const cell in stacks) {
		const eng = engagement_order(stacks[cell])
		stacks[cell].sort((a, b) => compare_stack_units(a, b, eng))
	}

	update_battle_markers()

	update_retreat_markers()

	update_air_markers()


	layout_all()
	update_turn_marker()
}

/* 地图下方回合/生产面板：按 7826×1520 设计稿缩放到屏幕宽度，
 * 回合标记按 S39–S44 / W39–W44 每半月的格子移动。 */
const TURN_CELL_X = {
	S: [ 367, 502, 661, 796, 955, 1090, 1115, 1384, 1543, 1678, 1837, 1972 ],
	W: [ 2066, 2201, 2360, 2495, 2654, 2789, 2948, 3083, 3242, 3377, 3536, 3671 ],
}
const TURN_ROW_Y = [ 612, 771, 930, 1089, 1248, 1407 ]

let turn_panel_width = 0
let turn_panel_observer = null

function fit_turn_panel() {
	const panel = document.getElementById("turn_panel")
	const inner = document.getElementById("turn_panel_inner")
	if (!panel || !inner)
		return
	const width = panel.clientWidth
	/* 宽度没变时不做任何事。fit_turn_panel 自身会改变面板高度，
	 * 用宽度做去重可避免 ResizeObserver 反复回调。 */
	if (!width || width === turn_panel_width)
		return
	turn_panel_width = width
	const scale = width / 7826
	inner.style.transform = "scale(" + scale + ")"
	panel.style.height = (1520 * scale) + "px"
}

/* 地图缩放会改变 #pan_zoom_main 的布局宽度（从而改变面板宽度），
 * 单靠 window resize 监听不到，需要 ResizeObserver 同步面板缩放。
 * 监听包裹层而不是面板本身，避免回调里设置面板高度再次触发自身。 */
function observe_turn_panel() {
	turn_panel_width = 0
	fit_turn_panel()
	const target = document.getElementById("pan_zoom_main") || document.getElementById("turn_panel")
	if (!target || typeof ResizeObserver === "undefined")
		return
	if (turn_panel_observer)
		turn_panel_observer.disconnect()
	turn_panel_observer = new ResizeObserver(fit_turn_panel)
	turn_panel_observer.observe(target)
}

function update_turn_marker() {
	const el = document.getElementById("turn_marker")
	if (!el)
		return
	const ds = view && view.date_start
	if (!ds || typeof ds.year !== "number" || typeof ds.month !== "number") {
		el.replaceChildren()
		return
	}
	const idx = view.date_idx || 0
	const off = Math.floor(idx / 2)
	const month = ((ds.month - 1 + off) % 12) + 1
	const year = ds.year + Math.floor((ds.month - 1 + off) / 12)
	const half = idx % 2
	let rowYear, col, track
	if (month >= 6 && month <= 11) {
		track = "S"
		rowYear = year
		col = (year === 1939) ? (month - 9) * 2 + half : (month - 6) * 2 + half
	} else {
		track = "W"
		rowYear = month === 12 ? year : year - 1
		col = (month === 12 ? 0 : month) * 2 + half
	}
	const row = rowYear - 1939
	if (row < 0 || row > 5 || col < 0 || col > 11) {
		el.replaceChildren()
		return
	}
	const x = (year === 1939 && track === "S") ?
		[ 1115, 1249, 1408, 1543, 1702, 1837 ][col] :
		TURN_CELL_X[track][col]
	const y = TURN_ROW_Y[row]
	let img = el.querySelector("img")
	if (!img) {
		img = document.createElement("img")
		img.src = "counters/回合标记.png"
		img.alt = "回合标记"
		el.appendChild(img)
	}
	img.style.left = (x - 67.5) + "px"
	img.style.top = (y - 67.5) + "px"
	img.title = year + "年" + month + "月" + (half === 0 ? "上半月" : "下半月")
}

function render_hq_order(el, u) {
	let ov = el.querySelector(".hq_order")
	const hidden = piece_view_state === 1
	if (!u.overlay || hidden) {
		if (ov)
			ov.remove()
		return
	}
	const name = (u.overlay.kind === "blitz" ? "闪击" : "激活") + u.overlay.lv + ".png"
	if (!ov) {
		ov = document.createElement("img")
		ov.className = "hq_order"
		ov.alt = ""
		el.appendChild(ov)
	}
	ov.src = "counters/" + name
}

function render_rail_loaded(el, u) {
	let ov = el.querySelector(".rail_loaded")
	const hidden = piece_view_state === 1
	if (!u.rail_loaded || hidden || u.hidden) {
		if (ov)
			ov.remove()
		return
	}
	if (!ov) {
		ov = document.createElement("img")
		ov.className = "rail_loaded"
		ov.alt = ""
		el.appendChild(ov)
	}
	ov.src = "counters/战略运输.png"
}

function render_airdrop_hq(el, u) {
	let ov = el.querySelector(".airdrop_hq")
	const hidden = piece_view_state === 1
	if (!u.airdrop_hq || hidden || u.hidden) {
		if (ov)
			ov.remove()
		return
	}
	if (!ov) {
		ov = document.createElement("img")
		ov.className = "airdrop_hq"
		ov.alt = ""
		el.appendChild(ov)
	}
	ov.src = "counters/空降HQ.png"
}

function render_airdrop_unit(el, u) {
	let ov = el.querySelector(".airdrop_unit")
	const hidden = piece_view_state === 1
	if (!u.airdrop_unit || hidden || u.hidden) {
		if (ov)
			ov.remove()
		return
	}
	if (!ov) {
		ov = document.createElement("img")
		ov.className = "airdrop_unit"
		ov.alt = ""
		el.appendChild(ov)
	}
	ov.src = "counters/空降单位.png"
}

function render_retreat(el, u) {
	let ov = el.querySelector(".retreat")
	const hidden = piece_view_state === 1
	if (!u.retreat || hidden) {
		if (ov)
			ov.remove()
		return
	}
	if (!ov) {
		ov = document.createElement("img")
		ov.className = "retreat"
		ov.alt = ""
		el.appendChild(ov)
	}
	ov.src = "counters/撤退.png"
}

function render_out_of_supply(el, u) {
	let ov = el.querySelector(".out_of_supply")
	const hidden = piece_view_state === 1
	if (!u.out_of_supply || hidden) {
		if (ov)
			ov.remove()
		return
	}
	if (!ov) {
		ov = document.createElement("img")
		ov.className = "out_of_supply"
		ov.alt = ""
		el.appendChild(ov)
	}
	ov.src = "counters/断补.png"
}

function render_ff_badge(el, u) {
	/* 20.492：转化的自由法国单位——算子左侧中央「FF」小标，不遮类型标识 */
	let b = null
	for (const c of el.children)
		if (c.classList && c.classList.contains("ff_badge")) {
			b = c
			break
		}
	if (!u.ff) {
		if (b)
			b.remove()
		return
	}
	if (!b) {
		b = document.createElement("div")
		b.className = "ff_badge"
		b.textContent = "FF"
		el.appendChild(b)
	}
}

function layout_all() {

	if (focus_box) {
		focus_box.remove()
		focus_box = null
	}
	for (const cell in stacks) {
		const c = cell_of(cell)
		if (!c)
			continue

		const cx = c.w ? c.x + c.w / 2 : c.x
		const cy = c.h ? c.y + c.h / 2 : c.y
		layout_stack(stacks[cell], cx, cy)
	}
}

let stack_focus = null
let focus_box = null

const FOCUS_GAP = 10
const FOCUS_PAD = 14
const FOCUS_MINY = 50

function is_small_stack(stk) {
	return stk.length <= 1
}

function blur_stack() {
	stack_focus = null
	if (focus_box) {
		focus_box.remove()
		focus_box = null
	}
	layout_all()
}

function focus_stack(stk) {
	if (stack_focus !== stk) {
		stack_focus = stk
		layout_all()
		return is_small_stack(stk)
	}
	return true
}

function bind_piece_click(el) {
	el.addEventListener("mousedown", on_mouse_piece)
	el.addEventListener("click", on_piece_menu_click)
}

function piece_target_action(grid) {
	if (!view || !view.actions || !grid)
		return null
	const acts = view.actions
	const g = String(grid)
	const hit = (verb, list) => {
		if (!Array.isArray(list))
			return null
		if (list.includes(g))
			return { verb, arg: g }
		if (g.startsWith("AREA:") && list.includes(g.slice(5)))
			return { verb, arg: g.slice(5) }
		if (!g.startsWith("AREA:") && list.includes("AREA:" + g))
			return { verb, arg: "AREA:" + g }
		return null
	}
	if (view.air_sel)
		return hit("air_move", acts.air_move)
	if (view.push_sel)
		return hit("push_move", acts.push_move)
	if (view.rebuild_sel)
		return hit("rebuild_unit", acts.rebuild_move)
	if (view.reinf_sel)
		return hit("deploy_reinforce", acts.reinf_deploy_move)
	if (view.airdrop_mode && view.sel) {
		const h = hit("airdrop_move", acts.airdrop_move)
		if (h)
			return h
	}
	if (view.phase === "alliance_deploy")
		return hit("alliance_move", acts.alliance_area) ||
			hit("alliance_move", acts.move)
	if (!view.sel)
		return null
	return hit("sea_evac_to", acts.sea_evac_to) ||
		hit("hq_sea_move", acts.hq_sea_move) ||
		hit("sea_move", acts.sea_move) ||
		hit("rail_move", acts.rail_move) ||
		hit("rail_move", acts.rail_area) ||
		hit("area_move", acts.area_move) ||
		hit("area_enter", acts.area_enter) ||
		hit("area_exit_to", acts.area_exit_to) ||
		hit("move", acts.move)
}

function on_mouse_piece(evt) {
	if (evt.button !== 0)
		return
	evt.stopPropagation()
	const el = evt.currentTarget

	if (!focus_stack(el.stk) || !el.u) {

		if (menu_pending_piece === el)
			menu_pending_piece = null
		return
	}

	/* 战斗标记/损失标记优先于“目标格棋子”处理。 */
	if (el.u.marker && el.u.air_id) {
		if (view && view.actions && Array.isArray(view.actions.select_air) &&
			view.actions.select_air.includes(el.u.air_id))
			send_action("select_air", el.u.air_id)
		return
	}
	if (is_loss_unit(el.u)) {
		send_action("apply_loss", el.u.id)
		return
	}
	if (is_supply_mark_unit(el.u)) {
		send_action("supply_mark", el.u.id)
		return
	}
	if (is_push_unit(el.u)) {
		send_action("select_push", el.u.id)
		return
	}
	/* 目标格上已有单位时，点击棋子也应执行对应的点选动作
	 * （空袭/部署/移动/铁路/海运/Area 等），而不是被选中守卫拦掉。 */
	const targetAct = piece_target_action(el.u.grid)
	if (targetAct) {
		send_action(targetAct.verb, targetAct.arg)
		return
	}
	if (view && ((view.sel && view.sel !== el.u.id) ||
		(view.push_sel && view.push_sel !== el.u.id) ||
		(view.rebuild_sel && view.rebuild_sel !== el.u.id)))
		return
	/* 2026-11-15：生产阶段点 HQ 应该是「补充兵力」（restore_unit），
	 * 不要弹激活菜单、也不要进入解散选择。 */
	if (view && view.phase === "production") {
		if (is_restorable(el.u))
			send_action("restore_unit", el.u.id)
		else if (is_rebuildable(el.u))
			send_action("select_rebuild", el.u.id)
		else if (is_reinf_deployable(el.u))
			send_action("select_reinforce", el.u.id)
		else if (is_v_elim_unit(el.u))
			send_action("eliminate_unit", el.u.id)
		else if (is_selectable(el.u))
			send_action("select_unit", el.u.id)
		return
	}
	if (is_command_hq(el.u) || is_shq_ready(el.u) || is_airdrop_hq_ready(el.u))
		menu_pending_piece = el
	else if (is_restorable(el.u) && view.phase !== "alliance_deploy")
		send_action("restore_unit", el.u.id)
	else if (is_rebuildable(el.u))
		send_action("select_rebuild", el.u.id)
	else if (is_reinf_deployable(el.u))
		send_action("select_reinforce", el.u.id)
	else if (is_v_elim_unit(el.u))
		send_action("eliminate_unit", el.u.id)
	else if (is_selectable(el.u))
		send_action("select_unit", el.u.id)
	else if (is_evac_unit(el.u))
		send_action("sea_evacuate", el.u.id)
}

let menu_pending_piece = null

function on_piece_menu_click(evt) {
	if (evt.button !== 0)
		return
	evt.stopPropagation()
	const el = evt.currentTarget
	if (menu_pending_piece !== el || !el.u)
		return
	menu_pending_piece = null
	if (view && ((view.sel && view.sel !== el.u.id) ||
		(view.push_sel && view.push_sel !== el.u.id) ||
		(view.rebuild_sel && view.rebuild_sel !== el.u.id)))
		return
	if (is_command_hq(el.u))
		show_hq_command_menu(evt, el.u)
	else if (is_shq_ready(el.u))
		show_shq_command_menu(evt, el.u)
	else if (is_airdrop_hq_ready(el.u))
		show_airdrop_command_menu(evt, el.u)
}

function layout_stack(stack, cx, cy) {
	if (stack.length === 0)
		return

	const n = stack.length
	const tight = n > STACK_TIGHT_AT
	const mid = !tight && n > STACK_MID_AT
	const dx = tight ? STACK_DX_TIGHT : (mid ? STACK_DX_MID : STACK_DX)
	const dy = tight ? STACK_DY_TIGHT : (mid ? STACK_DY_MID : STACK_DY)
	const dz = tight ? 1 : 3

	if (stack === stack_focus && is_small_stack(stack))
		stack_focus = null

	if (stack === stack_focus) {
		if (focus_box) {
			focus_box.remove()
			focus_box = null
		}
		const step = PIECE_BOX + FOCUS_GAP
		let y = cy + PIECE_BOX / 2
		const h = (stack.length - 1) * step
		if (y - h < FOCUS_MINY)
			y = FOCUS_MINY + h
		let minx = cx - PIECE_BOX / 2, maxx = cx + PIECE_BOX / 2
		let miny = y - PIECE_BOX, maxy = y
		for (const elt of stack) {
			const ey = y - PIECE_BOX
			elt.style.left = Math.floor(cx - PIECE_BOX / 2) + "px"
			elt.style.top = Math.floor(ey) + "px"
			elt.style.zIndex = 101
			miny = Math.min(miny, ey)
			maxy = Math.max(maxy, y)
			y -= step
		}
		focus_box = document.createElement("div")
		focus_box.id = "focus"
		stack[0].parentNode.appendChild(focus_box)
		focus_box.style.left = (minx - FOCUS_PAD) + "px"
		focus_box.style.top = (miny - FOCUS_PAD) + "px"
		focus_box.style.width = (maxx - minx + FOCUS_PAD * 2) + "px"
		focus_box.style.height = (maxy - miny + FOCUS_PAD * 2) + "px"
		return
	}

	let z = 10
	let x = cx - PIECE_BOX / 2
	let y = cy - PIECE_BOX / 2
	for (const elt of stack) {
		elt.style.left = Math.floor(x) + "px"
		elt.style.top = Math.floor(y) + "px"
		elt.style.zIndex = z
		z += dz
		x += dx
		y -= dy
	}
}

function target_edges(targets) {
	const w = data.hex_w || 162.78
	const h = data.hex_h || 186.72
	const vx = [ 0, w / 2, w / 2, 0, -w / 2, -w / 2 ]
	const vy = [ -h / 2, -h / 4, h / 4, h / 2, h / 4, -h / 4 ]
	const seen = new Set()
	const segs = []
	for (const id of targets) {
		const c = data.cells[id]
		if (!c)
			continue
		for (let i = 0; i < 6; i++) {
			const x1 = c.x + vx[i], y1 = c.y + vy[i]
			const x2 = c.x + vx[(i + 1) % 6], y2 = c.y + vy[(i + 1) % 6]
			const key = [ Math.round(x1), Math.round(y1), Math.round(x2), Math.round(y2) ]
				.sort((a, b) => a - b).join(",")
			if (seen.has(key))
				continue
			seen.add(key)
			segs.push({ x1, y1, x2, y2 })
		}
	}
	return segs
}

function build_targetlines_svg(segs, inner_color = "#ffd700") {
	const NS = "http://www.w3.org/2000/svg"
	const svg = document.createElementNS(NS, "svg")
	svg.setAttribute("class", "targetlines")
	svg.setAttribute("width", data.map_width)
	svg.setAttribute("height", data.map_height)
	let d = ""
	for (const s of segs)
		d += "M" + s.x1.toFixed(1) + " " + s.y1.toFixed(1) + "L" + s.x2.toFixed(1) + " " + s.y2.toFixed(1)
	const mk = (stroke, width) => {
		const p = document.createElementNS(NS, "path")
		p.setAttribute("d", d)
		p.setAttribute("fill", "none")
		p.setAttribute("stroke", stroke)
		p.setAttribute("stroke-width", width)
		p.setAttribute("stroke-linecap", "round")
		p.setAttribute("stroke-linejoin", "round")
		return p
	}
	svg.appendChild(mk("#000000", 10))
	svg.appendChild(mk(inner_color, 6))
	return svg
}

function rail_tier_color(steps) {
	const tier = Math.max(1, Math.ceil((steps || 1) / 10))
	const colors = [ "#ffd700", "#f00", "#0f0" ]
	return colors[(tier - 1) % 3]
}

function update_move_targets() {

	const host = document.getElementById("movetargets")
	const click_host = document.getElementById("movetargets_click")
	if (!host || !click_host)
		return
	host.textContent = ""
	click_host.textContent = ""

	const air_sel = !!view.air_sel
	const push_sel = !!view.push_sel
	const rebuild_sel = !!view.rebuild_sel
	const reinf_sel = !!view.reinf_sel
	const airdrop_sel = !!view.airdrop_mode && !!view.sel
	const alliance_sel = view.phase === "alliance_deploy"
	const plain_sel = !air_sel && !push_sel && !rebuild_sel && !reinf_sel && !airdrop_sel
	/* 铁路运输模式下只显示铁路目标：海上撤离目标会盖在港口格上，
	 * 点港口就误触发「撤离」（2026-11-12 用户反馈）。 */
	const in_rail_modes = plain_sel && !!view.sel && view.actions && (
		Array.isArray(view.actions.rail_move) || Array.isArray(view.actions.rail_area))
	const evac_targets = plain_sel && !in_rail_modes && view.actions &&
		Array.isArray(view.actions.sea_evac_to) ? view.actions.sea_evac_to : null
	/* 18.x：Area 间移动 / 进入 / 离开 Area 也用点选式目标 */
	const areaMoveTargets = plain_sel && view.sel && view.actions &&
		Array.isArray(view.actions.area_move) ? view.actions.area_move : null
	const areaEnterTargets = plain_sel && view.sel && view.actions &&
		Array.isArray(view.actions.area_enter) ? view.actions.area_enter : null
	const areaExitTargets = plain_sel && view.sel && view.actions &&
		Array.isArray(view.actions.area_exit_to) ? view.actions.area_exit_to : null
	/* 15.3：海运目标（会话式：state.sel 已清空，不能依赖 view.sel） */
	const seaMoveTargets = plain_sel && view.actions &&
		Array.isArray(view.actions.sea_move) ? view.actions.sea_move : null
	/* 18.32：铁路运输可直达地图外 Area（"AREA:<name>"） */
	const railAreaTargets = plain_sel && view.sel && view.actions &&
		Array.isArray(view.actions.rail_area) ? view.actions.rail_area : null
	/* 5.8/5.73：HQ 自身海运目标（hq_move 环节） */
	const hqSeaTargets = plain_sel && view.sel && view.actions &&
		Array.isArray(view.actions.hq_sea_move) ? view.actions.hq_sea_move : null
	/* 2026-11-12：空袭/推退/重建/增援这些「点选标记」模式没有 view.sel，
	 * 旧守卫会直接 return，导致空袭阶段的战斗格不高亮、点不了目标。 */
	if (!view || !view.actions ||
		(!view.sel && !view.air_sel && !view.push_sel && !view.rebuild_sel &&
			!view.reinf_sel && !evac_targets && !seaMoveTargets && !hqSeaTargets))
		return

	const rail = plain_sel && !!view.sel && Array.isArray(view.actions.rail_move)
	/* 2026-11-13：海上运输目标存在时，只画港口目标，不再画陆地相邻格。 */
	const sea_only = !!(seaMoveTargets && seaMoveTargets.length)
	const targets = sea_only ? null
		: alliance_sel ? view.actions.move
		: airdrop_sel ? view.actions.airdrop_move
		: air_sel ? view.actions.air_move
		: push_sel ? view.actions.push_move
		: rebuild_sel ? view.actions.rebuild_move
		: reinf_sel ? view.actions.reinf_deploy_move
		: (rail ? view.actions.rail_move : view.actions.move)
	const verb = alliance_sel ? "alliance_move"
		: airdrop_sel ? "airdrop_move"
		: air_sel ? "air_move"
		: (push_sel ? "push_move"
			: (rebuild_sel ? "rebuild_unit"
				: (reinf_sel ? "deploy_reinforce"
					: (rail ? "rail_move" : "move"))))
	const steps_map = rail && view.actions.rail_move_steps ? view.actions.rail_move_steps : null
	const note_map = rail && view.actions.rail_move_note ? view.actions.rail_move_note : null
	if (Array.isArray(targets)) {
		if (steps_map) {

			const by_color = new Map()
			for (const hex of targets) {
				const color = rail_tier_color(steps_map[hex])
				if (!by_color.has(color))
					by_color.set(color, [])
				by_color.get(color).push(hex)
			}
			for (const [ color, hexes ] of by_color) {
				const segs = target_edges(hexes)
				if (segs.length)
					host.appendChild(build_targetlines_svg(segs, color))
			}
		} else {
			const segs = target_edges(targets)
			if (segs.length)
				host.appendChild(build_targetlines_svg(segs))
		}
	}
	const cw = data.hex_w || 162.78
	const ch = data.hex_h || 186.72
	/* 15.3：海上运输目标港口也要画高亮边框（按经过海区数着色），
	 * 否则只有隐形可点区、看起来"没高亮"（2026-11-13）。 */
	if (sea_only) {
		const seaCost = view.sea_move_cost || {}
		const by_color = new Map()
		for (const hex of seaMoveTargets) {
			const c = (typeof seaCost[hex] === "number" ? seaCost[hex] : 1) * 10
			const color = rail_tier_color(c)
			if (!by_color.has(color))
				by_color.set(color, [])
			by_color.get(color).push(hex)
		}
		for (const [ color, hexes ] of by_color) {
			const segs = target_edges(hexes)
			if (segs.length)
				host.appendChild(build_targetlines_svg(segs, color))
		}
	}
	/* 5.8/5.73：HQ 自身海运目标高亮 */
	if (hqSeaTargets && hqSeaTargets.length) {
		const hqCost = view.sea_move_cost || {}
		const by_color = new Map()
		for (const hex of hqSeaTargets) {
			if (typeof hex !== "string" || hex.startsWith("AREA:"))
				continue
			const c = (typeof hqCost[hex] === "number" ? hqCost[hex] : 1) * 10
			const color = rail_tier_color(c)
			if (!by_color.has(color))
				by_color.set(color, [])
			by_color.get(color).push(hex)
		}
		for (const [ color, hexes ] of by_color) {
			const segs = target_edges(hexes)
			if (segs.length)
				host.appendChild(build_targetlines_svg(segs, color))
		}
	}
	const add_targets = (list, act, extra) => {
		if (!Array.isArray(list))
			return
		for (const hex of list) {
			/* 18.3：地图外 Area 目标（"AREA:<name>"）没有六角格坐标，
			 * 直接叠在 Area 框上作为可点击目标。 */
			if (typeof hex === "string" && hex.startsWith("AREA:")) {
				const a = view.areas && view.areas[hex.slice(5)]
				if (!a || typeof a.x !== "number")
					continue
				const tile = document.createElement("div")
				tile.className = "target area_target"
				tile.style.left = a.x + "px"
				tile.style.top = a.y + "px"
				tile.style.width = a.w + "px"
				tile.style.height = a.h + "px"
				/* 与地图内铁路目标一致：按所需 Supreme Move 次数着色 */
				const _c = view.actions && view.actions.area_target_cost &&
					view.actions.area_target_cost[hex.slice(5)]
				if (typeof _c === "number")
					tile.style.borderColor = rail_tier_color(_c * 10)
				tile.title = hex.slice(5)
				tile.addEventListener("click", evt => {
					if (evt.button !== 0)
						return
					evt.stopPropagation()
					send_action(act, hex)
				})
				click_host.appendChild(tile)
				continue
			}
			/* Area 间移动 / 进入 Area：目标列表是 Area 名（不带 AREA: 前缀） */
			if (act === "area_move" || act === "area_enter") {
				const a = view.areas && view.areas[hex]
				if (!a || typeof a.x !== "number")
					continue
				const tile = document.createElement("div")
				tile.className = "target area_target"
				tile.style.left = a.x + "px"
				tile.style.top = a.y + "px"
				tile.style.width = a.w + "px"
				tile.style.height = a.h + "px"
				const _c2 = view.actions && view.actions.area_target_cost &&
					view.actions.area_target_cost[hex]
				if (typeof _c2 === "number")
					tile.style.borderColor = rail_tier_color(_c2 * 10)
				tile.title = hex
				tile.addEventListener("click", evt => {
					if (evt.button !== 0)
						return
					evt.stopPropagation()
					send_action(act, hex)
				})
				click_host.appendChild(tile)
				continue
			}
			const c = data.cells[hex]
			if (!c)
				continue
			const tile = document.createElement("div")
			tile.className = "target" + (extra ? " " + extra : "")
			tile.style.left = Math.floor(c.x - cw / 2) + "px"
			tile.style.top = Math.floor(c.y - ch / 2) + "px"
			tile.style.width = cw + "px"
			tile.style.height = ch + "px"
			if (note_map && note_map[hex])
				tile.title = note_map[hex]
			tile.addEventListener("click", evt => {
				if (evt.button !== 0)
					return
				evt.stopPropagation()
				send_action(act, hex)
			})
			click_host.appendChild(tile)
		}
	}
	add_targets(targets, verb, null)
	/* 16.52：同一国籍的地图外 Area 也作为部署目标（"AREA:<name>"） */
	if (alliance_sel && view.actions && Array.isArray(view.actions.alliance_area))
		add_targets(view.actions.alliance_area, "alliance_move", null)
	/* 15.55：海上撤离——点选单位后，目标港口直接作为可点击格 */
	add_targets(evac_targets, "sea_evac_to", "evac_target")
	/* 18.x：Area 目标（点选式，不再用按钮） */
	add_targets(areaMoveTargets, "area_move", null)
	add_targets(areaEnterTargets, "area_enter", null)
	add_targets(areaExitTargets, "area_exit_to", null)
	/* 18.32：铁路运输直达 Area */
	add_targets(railAreaTargets, "rail_move", null)
	/* 5.8/5.73：HQ 自身海运目标 */
	add_targets(hqSeaTargets, "hq_sea_move", null)
	/* 15.3：海上运输目标（点目标港口即 sea_move） */
	add_targets(seaMoveTargets, "sea_move", null)
}

function update_overflow() {
	const host = document.getElementById("overflow")
	if (!host)
		return
	host.textContent = ""
	if (!view || view.sel || !Array.isArray(view.overflow) || !view.overflow.length)
		return
	const segs = target_edges(view.overflow)
	if (segs.length)
		host.appendChild(build_targetlines_svg(segs, "#f00"))
}

function update_combat_hexes() {

	const host = document.getElementById("combathexes")
	const click_host = document.getElementById("combathexes_click")
	if (!host || !click_host)
		return
	host.textContent = ""
	click_host.textContent = ""
	if (!view || !Array.isArray(view.combat_hexes) || !view.combat_hexes.length)
		return
	const segs = target_edges(view.combat_hexes)
	if (segs.length)
		host.appendChild(build_targetlines_svg(segs))

	if (view.battle_hex) {
		const segs2 = target_edges([view.battle_hex])
		if (segs2.length)
			host.appendChild(build_targetlines_svg(segs2, "#00ffff"))
	}

	const battle_click_actions = [
		[ "declare_battle", view.actions && view.actions.declare_battle ],
		[ "resolve_battle", view.actions && view.actions.resolve_battle ],
	]
	for (const [ act, hexes ] of battle_click_actions) {
		if (!Array.isArray(hexes) || !hexes.length)
			continue
		const cw = data.hex_w || 162.78
		const ch = data.hex_h || 186.72
		for (const hex of hexes) {
			const c = data.cells[hex]
			if (!c)
				continue
			const tile = document.createElement("div")
			tile.className = "target"
			tile.style.left = Math.floor(c.x - cw / 2) + "px"
			tile.style.top = Math.floor(c.y - ch / 2) + "px"
			tile.style.width = cw + "px"
			tile.style.height = ch + "px"
			tile.addEventListener("click", evt => {
				if (evt.button !== 0)
					return
				evt.stopPropagation()
				send_action(act, hex)
			})
			click_host.appendChild(tile)
		}
	}
}

const battle_marker_elts = {}

const retreat_marker_elts = {}

function sync_hex_markers(store, want, cls) {

	for (const hex in store) {
		const el = store[hex]
		if (want[hex] && el.u && el.u.marker_id === want[hex])
			continue
		el.remove()
		delete store[hex]
	}
	const hexes = Object.keys(want)
	if (!hexes.length)
		return
	const mk_by_id = {}
	for (const m of data.markers || [])
		mk_by_id[m.id] = m
	for (const hex of hexes) {
		const c = data.cells[hex]
		if (!c)
			continue
		const mk = mk_by_id[want[hex]]
		if (!mk)
			continue
		let el = store[hex]
		if (!el) {
			el = document.createElement("div")
			el.className = "piece " + cls + " hex_marker"
			host_of(hex).appendChild(el)
			bind_piece_click(el)
			store[hex] = el
		}
		el.style.backgroundImage = 'url("counters/' + mk.image + '")'
		el.style.backgroundSize = PIECE_SIZE + "px " + PIECE_SIZE + "px"
		el.style.backgroundPosition = "0 0"
		el.u = { marker: true, marker_id: mk.id, grid: hex }

		if (!stacks[hex])
			stacks[hex] = []
		if (!stacks[hex].includes(el))
			stacks[hex].push(el)
		el.stk = stacks[hex]
	}
}

function update_battle_markers() {

	const bt = (view && view.battles) || null
	const want = {}
	if (Array.isArray(bt)) {
		for (const hex of bt)
			want[hex] = "10"
	} else if (bt && typeof bt === "object") {
		for (const hex in bt)
			want[hex] = bt[hex] === "assault" ? "11" : "10"
	}
	sync_hex_markers(battle_marker_elts, want, "bevel_attack")
}

function update_retreat_markers() {
	const rs = (view && view.retreats) || null
	const want = {}
	if (Array.isArray(rs)) {
		for (const hex of rs)
			want[hex] = "12"
	}
	sync_hex_markers(retreat_marker_elts, want, "bevel_move")
}

const air_marker_elts = {}

function air_marker_marker_id(m) {
	return m.side === "SU" ? String(15 + m.level) : String(12 + m.level)
}

function update_air_markers() {
	const marks = (view && view.air_marks) || []

	for (const id in air_marker_elts) {
		if (marks.some(m => m.id === id))
			continue
		air_marker_elts[id].remove()
		delete air_marker_elts[id]
	}
	const mk_by_id = {}
	for (const m of data.markers || [])
		mk_by_id[m.id] = m
	const selectable = (view && view.actions &&
		Array.isArray(view.actions.select_air)) ? view.actions.select_air : null
	for (const m of marks) {
		const c = data.cells[m.hex]
		if (!c)
			continue
		const mk = mk_by_id[air_marker_marker_id(m)]
		if (!mk)
			continue
		let el = air_marker_elts[m.id]
		if (!el) {
			el = document.createElement("div")
			el.className = "piece bevel_" + mk.bevel + " hex_marker air_marker"
			host_of(m.hex).appendChild(el)
			bind_piece_click(el)
			air_marker_elts[m.id] = el
		}
		el.style.backgroundImage = 'url("counters/' + mk.image + '")'
		el.style.backgroundSize = PIECE_SIZE + "px " + PIECE_SIZE + "px"
		el.style.backgroundPosition = "0 0"
		el.u = { marker: true, marker_id: mk.id, grid: m.hex, air_id: m.id, moved: m.moved }

		el.classList.toggle("selectable", !m.moved && !!selectable && selectable.includes(m.id))

		el.classList.toggle("moving", !!view.air_sel && view.air_sel === m.id)

		if (!stacks[m.hex])
			stacks[m.hex] = []
		if (!stacks[m.hex].includes(el))
			stacks[m.hex].push(el)
		el.stk = stacks[m.hex]
	}
}

let command_range_visible = true

function toggle_command_range() {
	command_range_visible = !command_range_visible
	update_command_range()
	const item = document.querySelector("#info_menu menu .command_range_toggle")
	if (item)
		item.classList.toggle("checked", command_range_visible)
}

function command_range_path(hexes) {
	const w = data.hex_w || 162.78
	const h = data.hex_h || 186.72
	const vx = [ 0, w / 2, w / 2, 0, -w / 2, -w / 2 ]
	const vy = [ -h / 2, -h / 4, h / 4, h / 2, h / 4, -h / 4 ]
	let d = ""
	for (const id of hexes) {
		const c = data.cells[id]
		if (!c)
			continue
		d += "M" + (c.x + vx[0]).toFixed(1) + " " + (c.y + vy[0]).toFixed(1)
		for (let i = 1; i < 6; i++)
			d += "L" + (c.x + vx[i]).toFixed(1) + " " + (c.y + vy[i]).toFixed(1)
		d += "Z"
	}
	return d
}

function update_command_range() {
	const host = document.getElementById("command_range")
	if (!host)
		return
	host.textContent = ""
	if (!command_range_visible || !view || !Array.isArray(view.command_range) || !view.command_range.length)
		return
	const NS = "http://www.w3.org/2000/svg"
	const svg = document.createElementNS(NS, "svg")
	svg.setAttribute("class", "targetlines")
	svg.setAttribute("width", data.map_width)
	svg.setAttribute("height", data.map_height)
	const d = command_range_path(view.command_range)
	if (!d)
		return
	const p = document.createElementNS(NS, "path")
	p.setAttribute("d", d)
	p.setAttribute("fill", "black")
	p.setAttribute("opacity", "0.2")
	svg.appendChild(p)
	host.appendChild(svg)
}

let control_layer_visible = false

function control_state_of(hex) {

	const sv = view && view.control
	if (sv && sv[hex] !== undefined) {
		const v = sv[hex]
		return v === "争议" ? null : v
	}
	const r = (data.geography && data.geography.controlRanges) || {}
	if (r["小剧本轴心控制范围"] && r["小剧本轴心控制范围"].includes(hex))
		return "AX"
	if (r["小剧本苏联控制范围"] && r["小剧本苏联控制范围"].includes(hex))
		return "SU"
	return null
}

function toggle_control_layer() {
	control_layer_visible = !control_layer_visible
	render_control_layer()
	const item = document.querySelector("#info_menu menu .control_layer_toggle")
	if (item)
		item.classList.toggle("checked", control_layer_visible)
}

function render_control_layer() {
	const map_el = document.getElementById("map")
	let layer = document.getElementById("control_layer")
	if (!control_layer_visible) {
		if (layer)
			layer.remove()
		return
	}
if (!layer) {
			layer = document.createElement("div")
			layer.id = "control_layer"

			map_el.insertBefore(layer, map_el.firstChild)
		}
	layer.textContent = ""

	const byId = {}
	for (const mk of data.markers || []) {
		if (mk.id === "4" || mk.id === "5" || mk.id === "6")
			byId[mk.id] = mk
	}
	for (const hex in data.cells) {
		const side = control_state_of(hex)
		/* 只有 AX / AP / SU 三方显示控制标记；中立（"中立"）与未定义不显示 */
		if (side !== "AX" && side !== "AP" && side !== "SU")
			continue
		const mk = byId[side === "AX" ? "5" : side === "AP" ? "4" : "6"]
		const c = data.cells[hex]
		if (!mk || !c)
			continue
		const el = document.createElement("div")
		el.className = "control_marker " + (side === "AX" ? "bevel_cp_control"
			: side === "AP" ? "bevel_ap" : "bevel_allied_war_status")
		el.style.backgroundImage = 'url("counters/' + mk.image + '")'
		el.style.backgroundSize = PIECE_SIZE + "px " + PIECE_SIZE + "px"
		el.style.backgroundPosition = "0 0"

		el.style.left = Math.floor(c.x - PIECE_BOX / 2) + "px"
		el.style.top = Math.floor(c.y - PIECE_BOX / 2) + "px"
		layer.appendChild(el)
	}
}

/* 测试用服务器回滚按钮：调用游戏服务器的 /api/rewind 接口，
 * 回退到上一个快照（通常是上一步操作/上一个行动席位）。 */
function rewind_to_previous_snapshot() {
	if (!confirm("确定回滚到上一个快照吗？\n该操作会撤销最近一步，仅用于测试。"))
		return
	fetch("/api/rewind/" + params.game_id, { method: "POST" })
		.then(res => res.text())
		.then(text => {
			if (text === "SUCCESS") {
				window.location.reload()
			} else {
				alert("回滚失败：" + text)
			}
		})
		.catch(err => alert("回滚请求失败：" + err))
}

if (params.mode === "play" && params.game_id) {
	const toolbar = document.getElementById("toolbar")
	const rewind_button = document.createElement("button")
	rewind_button.id = "rewind_button"
	rewind_button.textContent = "回滚"
	rewind_button.title = "回滚到上一个快照（测试用；房主/管理员可用）"
	rewind_button.addEventListener("click", rewind_to_previous_snapshot)
	toolbar.appendChild(rewind_button)
}