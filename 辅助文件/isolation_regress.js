/* 旧剧本隔离回归（2026-10-23）
 * 目标：1939 全战役新增规则不得改变巴巴罗萨/蓝色方案等旧剧本。
 * 运行：node 辅助文件/isolation_regress.js
 */
"use strict"

const RULES = require("../rules.js")

let pass = 0, fail = 0
function ok(cond, msg) {
	if (cond) {
		pass++
		console.log("  PASS  " + msg)
	} else {
		fail++
		console.log("  FAIL  " + msg)
	}
}

console.log("== A. 巴巴罗萨 ==")
const barb = RULES.setup(20261023, "巴巴罗萨教学剧本", {})
ok(barb.engine === undefined, "巴巴罗萨没有 grand 引擎标记")
ok(barb.turn === 2 && barb.phase === "command", "巴巴罗萨仍直接从 1941-06 开始")
ok(barb.victory === undefined, "巴巴罗萨没有 1939 胜利城市状态")
ok(RULES.view(barb, "Axis Powers").victory_cities === undefined,
	"巴巴罗萨视图不输出 Victory Cities")
ok(RULES._unit_cost_total(barb, "SU", { type: "步兵" }, "1125", false) === 2,
	"巴巴罗萨苏军仍用 Soviet 成本（2）")
ok(!(RULES.view(barb, "Axis Powers").actions || {}).sea_evacuate,
	"巴巴罗萨不再显示海上撤离按钮")
const axHex = Object.keys(barb.control).find(h => barb.control[h] === "AX")
const suHex = Object.keys(barb.control).find(h => barb.control[h] === "SU")
ok(RULES._may_enter_hex(barb, "AX", suHex) === true, "巴巴罗萨 AX 可进入苏控区")
ok(RULES._may_enter_hex(barb, "SU", axHex) === true, "巴巴罗萨 SU 可进入轴心控制区")
ok(RULES._occupation_minors_at_limit(barb).length === 0,
	"巴巴罗萨不启用 1939 Occupation Limits")

console.log("== B. 蓝色方案 ==")
const blue = RULES.setup(20261023, "蓝色方案（1942年6月）", {})
ok(blue.engine === undefined, "蓝色方案没有 grand 引擎标记")
ok(blue.turn === 1 && blue.phase === "setup", "蓝色方案仍保留自己的初设")
ok(RULES.view(blue, "Axis Powers").victory_cities === undefined,
	"蓝色方案视图不输出 Victory Cities")

console.log("== C. 法国战役 ==")
const fr = RULES.setup(20261023, "法国战役（1940年5月）", {})
ok(fr.engine === undefined, "法国战役没有 grand 引擎标记")

console.log("== D. 12.45 第一次 EF 冬季 ==")
const data = require("../data.js")
function winterState(base, year, month) {
	const st = JSON.parse(JSON.stringify(base))
	st.date_start = { year, month }
	st.date_idx = 0
	st.weather_east = "降雪"
	return st
}
const bw = winterState(barb, 1941, 12)
ok(RULES._first_ef_winter(bw) === true, "巴巴罗萨 1941-12 进入第一次 EF 冬季")
const bwAx = bw.units.find(us => {
	const u = data.units.find(x => x.id === us.id)
	return u && u.nation === "GE" && us.level > 0 &&
		[ "HQ", "SHQ", "THQ" ].indexOf(u.type) === -1 &&
		RULES._grand_front_of_hex(us.grid) === "EF"
})
ok(!!bwAx && RULES._weather_mp(bw, bwAx, 3) === 1,
	"巴巴罗萨 EF 轴心单位雪天速度 1")
ok(!!bwAx && RULES._attack_fire_at(bw, bwAx) === "SF",
	"巴巴罗萨 EF 轴心单位雪天进攻 SF")
ok(RULES._unit_cost_total(bw, "AX", data.units.find(u => u.id === "28"), "1126", false) === 15,
	"巴巴罗萨第一次 EF 冬季：Axis EF HQ 15 PP/step")
ok(RULES._unit_cost_total(winterState(barb, 1942, 6), "AX",
	data.units.find(u => u.id === "28"), "1126", false) === 10,
	"第一次 EF 冬季结束后 HQ 恢复 10 PP/step")
ok(RULES._first_ef_winter(winterState(barb, 1942, 6)) === false,
	"巴巴罗萨 1942-06 第一次 EF 冬季结束")

const gw = winterState(RULES.setup(20261023, "1939–1945 全战役", {}), 1941, 12)
gw.front_active.EF = true
gw.flags.ef_opened = { year: 1941, month: 6 }
ok(RULES._first_ef_winter(gw) === true, "1939 剧本 1941-12 进入第一次 EF 冬季")
ok(RULES._first_ef_winter(winterState(gw, 1942, 6)) === false,
	"1939 剧本 1942-06 第一次 EF 冬季结束")

/* 2026-11-15：巴巴罗萨德国本土不在东线可玩区，控制权重算曾被清空，
 * 导致 AX 增援没有合法入场格——这里锁定柏林等本土城市可作为入场格。 */
const barbReinf = RULES.setup(20261023, "巴巴罗萨教学剧本", {})
const geUnit = (require("../data.js").units).find(x => String(x.id) === "344")
const geTargets = RULES._reinf_deploy_targets(barbReinf, "AX", geUnit)
ok(barbReinf.control["1321"] === "AX", "巴巴罗萨：柏林属轴心控制")
ok(geTargets.includes("1321") && geTargets.length > 10,
	"巴巴罗萨：AX 增援有合法入场格（含柏林），实际 " + geTargets.length + " 个")

console.log("\n===== 结果：PASS " + pass + " / FAIL " + fail + " =====")
process.exit(fail ? 1 : 0)
