/* 战斗承损小节「大厅轮到你」修复专项回归（临时脚本，运行后删除）
 * 背景：修复前承损小节只用角色检查放行、state.active 从不转给防御方，导致
 * 服务器大厅「轮到你」信号（= state.active 与玩家 role 匹配）在等待对手承受
 * 损失时错报。修复 = enter_def_loss 把 active 转防御方 + atk_side 稳定攻方侧
 * + confirm_loss 防御方分支恢复 active。
 * 验证点：
 *   A. resolve_battle 真实链：攻击方开火产生防御方受损 → enter_def_loss 翻转
 *      active=防御方（Soviet Union）；防御方 view 有 apply_loss/confirm_loss、
 *      提示「防御方承受损失」；攻击方 view 无操作键、提示「请等待防御方承受损失」。
 *   B. apply_loss 放行（经 atk_side 推导受损方）、undo 边界、confirm_loss 后
 *      active 恢复 state.turn_side（攻方）。
 *   C. 空袭分支：空袭伤害产生防御方受损同样翻转 active，confirm_loss（step
 *      "air"）恢复 active 后转防御方开火，再经攻击方开火二次翻转（完整闭环）。
 */
const path = require("path")
const RULES = require(path.join(__dirname, "..", "rules.js"))
const EAST = "东线（1942年6月）"

let pass = 0, fail = 0
function ok(cond, msg) {
	if (cond) { pass++; console.log("  PASS  " + msg) }
	else { fail++; console.log("  FAIL  " + msg) }
}
function onMap(grid) { return /^\d{4}$/.test(String(grid)) }

/* setup 到指挥阶段（AX 先手），315=AX 单位、201=SU 单位挂到 0531 */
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

/* 构造一场真实战斗：AX 攻 0531（内驻 AX 与 SU 单位）。axLevel/suLevel 用于
 * 提高确定性（攻击方必出伤害、防御方 0 伤）。返回走完 resolve_battle 的 state。 */
function makeBattle(seed, { air = false, axLevel = 40, suLevel = 0 } = {}) {
	let s = setupGame(seed)
	/* 清空 0531 内其他初设单位（移到邻格 0533），保证本场只有 315/201 参战，
	 * 消除防御方开火随机伤害与攻击方多余单位带来的不确定性 */
	for (const us of s.units)
		if (us.grid === "0531" && us.id !== "315" && us.id !== "201")
			us.grid = "0533"
	const axU = s.units.find(x => x.id === "315")
	const suU = s.units.find(x => x.id === "201")
	axU.grid = "0531"; suU.grid = "0531"
	axU.level = axLevel; suU.level = suLevel
	s.phase = "combat"
	s.combat_stage = "settle"
	s.battles = { "0531": "battle" }
	s.turn_side = "Axis Powers"
	s.active = "Axis Powers"
	if (air)
		s.air_marks = [{ hex: "0531", side: "AX", level: 30 }]
	s = RULES.action(s, "Axis Powers", "resolve_battle", "0531")
	return { s, suU }
}

/* ---- A：攻击方开火 → 防御方受损（atk_fire 分支） ---- */
console.log("== A. 攻击方开火产生防御方受损（enter_def_loss 翻转 active）==")
{
	const { s } = makeBattle(20261009)
	ok(!!s.resolve && s.resolve.loser === "def", "进入防御方受损小节（resolve.loser=def）")
	ok(s.active === "Soviet Union", "active 已转防御方（实际=" + s.active + "）")
	const vDef = RULES.view(s, "Soviet Union")
	ok(vDef.actions && vDef.actions.apply_loss, "防御方 view 下发 apply_loss")
	ok(vDef.actions && vDef.actions.confirm_loss === undefined,
		"损失未承受完时不下发 confirm_loss")
	ok(vDef.prompt && vDef.prompt.indexOf("防御方承受损失") !== -1,
		"防御方提示 = " + vDef.prompt)
	const vAtk = RULES.view(s, "Axis Powers")
	ok(!vAtk.actions || (!vAtk.actions.apply_loss && !vAtk.actions.confirm_loss),
		"攻击方 view 无承损操作键")
	ok(vAtk.prompt.includes("请等待防御方承受损失"),
		"攻击方提示含「请等待防御方承受损失」，实际=" + vAtk.prompt)
	/* 攻击方尝试 apply_loss 应被拒（受损方是防御方） */
	let threw = false
	try { RULES.action(s, "Axis Powers", "apply_loss", "201") } catch (e) { threw = true }
	ok(threw, "攻击方替防御方 apply_loss 被拒绝")
}

/* ---- B：防御方承受损失 / 撤回 / 确认后恢复攻方 ---- */
console.log("== B. apply_loss / undo / confirm_loss 恢复 ==")
{
	let { s, suU } = makeBattle(20261010)
	ok(s.active === "Soviet Union", "承损建立：active=Soviet Union")
	/* 本小节只验证承损/撤回/确认流程：把守军恢复到 3 级并固定总损失为 2，
	 * 确保不会在承损途中被全灭（全灭时剩余损失会自动归零，见 B2）。 */
	suU.level = 3
	s.resolve.total = 2
	/* 另置一枚保留战斗标记（0533），使 finish_battle 后战斗阶段不自动结束，
	 * confirm_loss 恢复 active=攻方的中间态可直接观察 */
	s.battles["0533"] = "battle"
	const preLevel = suU.level
	/* undo 边界：承损建立时（尚无快照）SU 点撤回 → 无快照，应报错 */
	let threw = false
	try { RULES.action(s, "Soviet Union", "undo", null) } catch (e) { threw = true }
	ok(threw, "承损建立后未压栈前 SU 撤回被拒（空栈）")
	/* 承受 1 点损失 */
	s = RULES.action(s, "Soviet Union", "apply_loss", "201")
	ok(s.active === "Soviet Union", "apply_loss 后 active 仍为防御方")
	ok(s.resolve.taken === 1, "损失已承受 1 点")
	ok(s.units.find(x => x.id === "201").level < preLevel ||
		s.units.find(x => x.id === "201").grid !== "0531",
		"防御单位已承受损失（兵力-1 或达下限送阵亡区）")
	/* 撤回（快照栈顶属本小节） */
	const vUndo = RULES.view(s, "Soviet Union")
	ok(vUndo.actions && vUndo.actions.undo === true, "防御方 view 下发可点撤回")
	s = RULES.action(s, "Soviet Union", "undo", null)
	ok(s.active === "Soviet Union", "undo 恢复快照后 active 仍为防御方")
	ok(s.resolve.taken === 0, "撤回后损失回退（taken=0）")
	/* 攻击方在承损小节不可撤回 */
	let threwAtk = false
	try { RULES.action(s, "Axis Powers", "undo", null) } catch (e) { threwAtk = true }
	ok(threwAtk, "攻击方不可撤回防御方承损")
	/* 重新承受 2 点并确认 → 恢复攻方（保留标记使战斗阶段不自动结束） */
	s = RULES.action(s, "Soviet Union", "apply_loss", "201")
	s = RULES.action(s, "Soviet Union", "apply_loss", "201")
	s = RULES.action(s, "Soviet Union", "confirm_loss", null)
	ok(s.active === "Axis Powers", "confirm_loss 后 active 恢复攻方（实际=" + s.active + "）")
	ok(s.phase === "combat", "战斗阶段未自动结束（保留标记）")
	ok(!s.resolve || !s.resolve.loser, "战斗已结束（resolve 清除）")
	const vAfter = RULES.view(s, "Axis Powers")
	ok(!vAfter.actions || !vAfter.actions.apply_loss, "战斗结束后无承损操作键")
}

/* ---- B2：守军全灭 → 未承受损失归零，不再要求确认 ---- */
console.log("== B2. 守军全灭时剩余损失自动归零 ==")
{
	let { s, suU } = makeBattle(20261010)
	ok(s.active === "Soviet Union", "承损建立：active=Soviet Union")
	suU.level = 1
	s.battles["0533"] = "battle"
	s = RULES.action(s, "Soviet Union", "apply_loss", "201")
	ok(!s.resolve && !s.attack && !s.battles["0531"],
		"最后守军被消灭后本场立即收尾，无需 confirm_loss")
	ok(s.active === "Axis Powers", "自动归零后行动权回到攻方")
	ok(s.log.some(x => /剩余 .* 点损失归零/.test(x)), "日志记录剩余损失归零")
}

/* ---- C：空袭分支 → 防御方受损 → confirm（air）→ 防御方开火收尾 ---- */
console.log("== C. 空袭分支承损 + confirm_loss(air) 恢复 ==")
{
	/* 空袭 30 级 DF 火力：几乎必出伤害（0 命概率 ≈ (5/6)^30 ≈ 0.4%），
	 * 若未出伤害（转到防御方开火）则换 seed 重试，最多 20 次。 */
	let r = null, tries = 0
	while (!r && tries < 20) {
		const out = makeBattle(20260901 + tries, { air: true, suLevel: 3 })
		if (out.s.resolve && out.s.resolve.loser === "def" &&
				out.s.attack && out.s.attack.step === "air") {
			r = out
		}
		tries++
	}
	ok(!!r, "空袭伤害进入防御方受损小节（retry " + tries + " 次）")
	if (r) {
		let { s } = r
		ok(s.active === "Soviet Union", "空袭承损建立：active=Soviet Union")
		ok(s.attack.step === "air", "attack.step=air（空袭承损）")
		/* 固定为 1 点损失：守军 I 级承受后仍存活，可走确认流程 */
		s.resolve.total = 1
		/* 保留标记 + 攻方单位兵力归零：confirm(air) 恢复 active 后防御方开火
		 * 0 伤、攻击方 0 骰收尾，战斗阶段不自动结束——中间态可观察 */
		s.battles["0533"] = "battle"
		s.units.find(x => x.id === "315").level = 0
		s = RULES.action(s, "Soviet Union", "apply_loss", "201")
		s = RULES.action(s, "Soviet Union", "confirm_loss", null)
		ok(s.active === "Axis Powers", "confirm_loss(air) 恢复 active=攻方（实际=" + s.active + "）")
		ok(s.phase === "combat", "confirm(air) 后战斗阶段未自动结束（保留标记）")
		ok(!s.resolve || !s.resolve.loser, "空袭承损确认后本场收尾（resolve 清除）")
	}
}

console.log("")
console.log("===== 结果：PASS " + pass + " / FAIL " + fail + " =====")
process.exit(fail ? 1 : 0)
