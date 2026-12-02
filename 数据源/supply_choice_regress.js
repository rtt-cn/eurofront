/* 补给阶段要塞格断补小节「大厅轮到你」修复专项回归（临时脚本，运行后删除）
 * 背景：修复前要塞格断补点选小节只用角色检查放行、state.active 从不转给检查方，
 * 导致等待对手点选断补单位时大厅错报「轮到我」。修复 = enter_supply_choice 把
 * active 转检查方 + confirm_supply 恢复行动方 + view 操作键迁移到 active 分支。
 * 验证点：
 *   A. 真实链：AX 行动 → 补给阶段建立要塞格待选（SU 要塞格多个守方单位）→
 *      active 已翻转=检查方（SU 玩家）；检查方 view 有 supply_mark/confirm_supply/
 *      undo、提示「请点选要塞格中断补的单位」；行动方 view 无操作键、提示
 *      「请等待SU选择要塞格断补单位」。
 *   B. supply_mark 点击/取消、undo 边界、confirm_supply 后 active 恢复行动方
 *      （state.turn_side）并离开补给阶段。
 */
const path = require("path")
const RULES = require(path.join(__dirname, "..", "rules.js"))
const UNITS = require(path.join(__dirname, "..", "units.js"))
const EAST = "东线（1942年6月）"

let pass = 0, fail = 0
function ok(cond, msg) {
	if (cond) { pass++; console.log("  PASS  " + msg) }
	else { fail++; console.log("  FAIL  " + msg) }
}
function onMap(grid) { return /^\d{4}$/.test(String(grid)) }

function setupGame(seed) {
	let s = RULES.setup(seed, EAST, {})
	s.active = "Axis Powers"
	for (const [id, hex] of [["315", "0531"], ["201", "0531"]]) {
		const us = s.units.find(x => x.id === id)
		if (us && !onMap(us.grid)) us.grid = hex
	}
	s = RULES.action(s, "Axis Powers", "end_setup", null)
	s = RULES.action(s, "Soviet Union", "end_setup", null)
	return s
}

/* AX 行动全链推进到补给阶段（无命令自动跳过移动；战斗阶段直接结束） */
function runToSupply(s) {
	s = RULES.action(s, s.active, "confirm_command", null)
	if (s.phase === "combat")
		s = RULES.action(s, s.active, "end_combat", null)
	return s
}

/* 找东线地图上的 SU 单位 id（units.js nation=SU + 初设在地图格） */
function suMapUnits(s) {
	return s.units.filter(us => onMap(us.grid) &&
		UNITS.units.find(u => u.id === us.id && u.nation === "SU"))
}

/* 要塞格待选触发探测：把 N 个 SU 单位放入要塞格 0532（列宁格勒），AX 补给检查
 * SU 时该格不在 SU 补给覆盖内（若覆盖内则不触发，需改控制权踢出覆盖）。 */
function makeSupplyChoice(seed) {
	let s = setupGame(seed)
	const suUnits = suMapUnits(s)
	ok(suUnits.length >= 3, "找到至少 3 个地图上的 SU 单位（实际 " + suUnits.length + "）")
	for (let i = 0; i < Math.min(3, suUnits.length); i++)
		suUnits[i].grid = "0532"
	/* AX 行动推进到补给阶段 */
	s = runToSupply(s)
	ok(s.phase === "supply", "进入补给阶段（实际=" + s.phase + "）")
	return s
}

/* ---- A：真实链建立要塞格待选 → active 翻转 ---- */
console.log("== A. 要塞格断补小节建立（enter_supply_choice 翻转 active）==")
let s = null
{
	const st = makeSupplyChoice(20261010)
	/* 若要塞格在 SU 补给覆盖内导致未触发待选，尝试把 SU 铁路网相关控制权改 AX
	 * 使其覆盖外（探测策略：列宁格勒区域 SU 格控制改 AX） */
	if (st.phase === "supply" && !st.supply_choice) {
		console.log("  待选未触发，尝试改控制权踢出覆盖…")
		for (const g of ["0532", "0531", "0431", "0432", "0533", "0632", "0631", "0423", "0433"])
			if ((st.control || {})[g] === "SU") st.control[g] = "AX"
		st = runToSupply(st)
	}
	s = st
	ok(s.phase === "supply", "进入补给阶段（实际=" + s.phase + "）")
	ok(!!s.supply_choice && !s.supply_choice.done, "建立要塞格断补待选（supply_choice 非空）")
	if (s.supply_choice) {
		ok(s.supply_choice.side === "SU", "待选方=SU（被检查方要塞守方，实际=" + s.supply_choice.side + "）")
		ok(s.active === "Soviet Union", "active 已转检查方（实际=" + s.active + "）")
		const vChk = RULES.view(s, "Soviet Union")
		ok(vChk.actions && vChk.actions.supply_mark, "检查方 view 下发 supply_mark")
		ok(vChk.prompt && vChk.prompt.indexOf("请点选要塞格中断补的单位") !== -1,
			"检查方提示 = " + vChk.prompt)
		ok(vChk.actions && vChk.actions.confirm_supply === false,
			"点选未足时 confirm_supply 置灰（false）")
		const vAct = RULES.view(s, "Axis Powers")
		ok(!vAct.actions || (!vAct.actions.supply_mark && !vAct.actions.confirm_supply),
			"行动方 view 无待选操作键")
		ok(vAct.prompt.includes("请等待SU选择要塞格断补单位"),
			"行动方提示含「请等待SU选择要塞格断补单位」，实际=" + vAct.prompt)
		/* 行动方尝试 supply_mark 应被拒 */
		let threw = false
		try {
			const one = s.supply_choice.groups[0].ids[0]
			RULES.action(s, "Axis Powers", "supply_mark", one)
		} catch (e) { threw = true }
		ok(threw, "行动方替检查方 supply_mark 被拒绝")
	}
}

/* ---- B：点选 / 撤回 / 确认后恢复行动方 ---- */
console.log("== B. supply_mark / undo / confirm_supply 恢复 ==")
if (s && s.supply_choice && s.active === "Soviet Union") {
	const turnSide = s.turn_side
	const g = s.supply_choice.groups[0]
	/* 未点选前 SU 撤回（空栈）应被拒 */
	let threw = false
	try { RULES.action(s, "Soviet Union", "undo", null) } catch (e) { threw = true }
	ok(threw, "未压栈前检查方撤回被拒（空栈）")
	/* 点选第 1 个单位（断补） */
	const id1 = g.ids[0]
	s = RULES.action(s, "Soviet Union", "supply_mark", id1)
	ok(s.active === "Soviet Union", "supply_mark 后 active 仍为检查方")
	ok(s.supply_choice.chosen.includes(id1), "已点选单位记入 chosen")
	/* 再点取消 */
	s = RULES.action(s, "Soviet Union", "supply_mark", id1)
	ok(!s.supply_choice.chosen.includes(id1), "再点取消点选")
	/* 重新点选 2 个单位（该组共 3 个 → 保留 1 个不断补） */
	s = RULES.action(s, "Soviet Union", "supply_mark", id1)
	s = RULES.action(s, "Soviet Union", "supply_mark", g.ids[1])
	/* 撤回：回退到点选前（撤销最近一次点选） */
	s = RULES.action(s, "Soviet Union", "undo", null)
	ok(s.active === "Soviet Union", "undo 后 active 仍为检查方")
	ok(s.supply_choice.chosen.length === 1, "撤回后 chosen 回退到 1 个")
	ok(s.supply_choice.chosen.includes(id1), "保留第 1 个点选")
	/* 行动方（AX）在待选小节不可撤回 */
	let threwAtk = false
	try { RULES.action(s, "Axis Powers", "undo", null) } catch (e) { threwAtk = true }
	ok(threwAtk, "行动方不可撤回检查方点选")
	/* 撤回已回退 g.ids[1] 的点选，且 undo 后 supply_choice 为新快照对象（原 g
	 * 引用失效）：重新取组、补点 g.ids[1]，再补点其余单位（该格共 ids.length
	 * 个守方单位，需点选 ids.length-1 个）并确认 → 恢复行动方 */
	const g2 = s.supply_choice.groups[0]
	s = RULES.action(s, "Soviet Union", "supply_mark", g2.ids[1])
	const need = g2.ids.length - 1
	for (let i = 2; i < need; i++)
		s = RULES.action(s, "Soviet Union", "supply_mark", g2.ids[i])
	const vReady = RULES.view(s, "Soviet Union")
	ok(vReady.actions && vReady.actions.confirm_supply === true,
		"点足后 confirm_supply 可点（true）")
	s = RULES.action(s, "Soviet Union", "confirm_supply", null)
	ok(s.phase === "command", "确认后已离开补给阶段进入指挥阶段（实际=" + s.phase + "）")
	ok(s.active === "Soviet Union" && s.turn_side === "Soviet Union",
		"干燥月 AX 先行动完 → confirm_supply 恢复行动方后按四分支轮转给 SU（实际 active=" + s.active + "）")
	const vAfter = RULES.view(s, s.active)
	ok(!vAfter.actions || !vAfter.actions.supply_mark, "离开补给阶段后无待选操作键")
} else {
	ok(false, "A 组未建立待选，B 组跳过（视为失败）")
}

console.log("")
console.log("===== 结果：PASS " + pass + " / FAIL " + fail + " =====")
process.exit(fail ? 1 : 0)
