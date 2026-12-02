/* 1939 双人 / 单人SOLO 模式回归
 *
 * 验证：
 *   1. 两个新剧本的玩家角色列表正确；
 *   2. 三人初设顺序（盟军→轴心→苏联）在玩家角色被合并后仍能完成；
 *   3. 回合顺序/生产仍按 AX→AP→SU 三个行动席位进行；
 *   4. 双人模式中盟军玩家可以操作苏联席位，单人模式可操作全部席位；
 *   5. 服务器使用的 active_role 映射正确。
 */
const path = require("path")
const RULES = require(path.join(__dirname, "..", "rules.js"))

const TWO_PLAYER = "1939–1945 全战役（双人）"
const SOLO = "1939–1945 全战役（单人SOLO）"

let pass = 0, fail = 0
function ok(cond, msg) {
	if (cond) { pass++; console.log("  PASS  " + msg) }
	else { fail++; console.log("  FAIL  " + msg) }
}

const CASES = [
	[ TWO_PLAYER, [ "Axis Powers", "Allied Powers" ] ],
	[ SOLO, [ "Solo" ] ],
]

function actor_for(s, roles, verb) {
	for (const role of roles) {
		const view = RULES.view(s, role)
		if (view.actions && view.actions[verb])
			return { role, view }
	}
	return null
}

function setup_to_command(scenario, roles) {
	let s = RULES.setup(20261029, scenario, {})
	for (let step = 0; step < 3; step++) {
		const a = actor_for(s, roles, "end_setup")
		ok(!!a, scenario + " 初设第 " + (step + 1) + " 席有玩家可操作")
		if (!a)
			return s
		s = RULES.action(s, a.role, "end_setup", null)
	}
	return s
}

for (const [ scenario, roles ] of CASES) {
	console.log("\n== " + scenario + " ==")
	ok(JSON.stringify(RULES.roles(scenario)) === JSON.stringify(roles),
		"玩家角色 = " + JSON.stringify(RULES.roles(scenario)))

	let s = setup_to_command(scenario, roles)
	ok(s.phase === "command", "初设完成进入指挥阶段")
	ok(JSON.stringify(s.turn_order) ===
		JSON.stringify([ "Axis Powers", "Allied Powers", "Soviet Union" ]),
		"三席回合顺序 = " + JSON.stringify(s.turn_order))

	const start = actor_for(s, roles, "activate_hq")
	ok(!!start, "当前席位有 HQ 指挥动作")
	if (start) {
		ok(start.view.active_seat === "Axis Powers", "view.active_seat 指向轴心席位")
		ok(typeof start.view.your_seat === "string", "view.your_seat 已提供给客户端")
	}

	/* 生产席位轮转：双人模式中 AP 玩家连续操作 AP/SU；SOLO 同一角色全部操作。 */
	s.phase = "production"
	s.turn = 2
	s.date_idx = 2
	s.active = "Axis Powers"
	s.pp_start = { AX: 37, AP: 24, SU: 55 }
	s.pp = { AX: 37, AP: 24, SU: 55 }
	s.front_pp = {
		AX: { WF: 37, EF: 0, MF: 0, NF: 0 },
		AP: { WF: 24, EF: 0, MF: 0, NF: 0 },
		SU: { WF: 0, EF: 55, MF: 0, NF: 0 },
	}
	s.alloc = { AX: {}, AP: {}, SU: {} }
	for (const seat of [ "Axis Powers", "Allied Powers", "Soviet Union" ]) {
		ok(s.active === seat, "生产小节 = " + seat + "（实际 " + s.active + "）")
		const a = actor_for(s, roles, "finish_production")
		ok(!!a, seat + " 生产有玩家可操作")
		if (!a)
			break
		s = RULES.action(s, a.role, "finish_production", null)
	}
	ok(s.phase === "diplomacy", "苏联生产结束后进入外交阶段")

	/* 服务器 games.active / 回合通知使用玩家角色，而不是内部席位。 */
	const probe = RULES.setup(1, scenario, {})
	const setup_controller = scenario === SOLO ? "Solo" : "Allied Powers"
	ok(RULES.active_role(probe) === setup_controller,
		"初设 active_role = " + RULES.active_role(probe))
	probe.active = "Soviet Union"
	ok(RULES.active_role(probe) === roles[roles.length - 1],
		"苏联席位的 active_role = " + RULES.active_role(probe))
}

console.log("\n===== 结果：PASS " + pass + " / FAIL " + fail + " =====")
process.exit(fail ? 1 : 0)
