/* 三席回合骨架回归（2026-10-21）
 * 验证 fortnight_turn_order 的四种顺序，以及 finish_supply 在 3 席下
 * 依次轮转、三席走完后进入下一半月。
 * 运行：node 辅助文件/grand_turn_order_regress.js
 */
"use strict"

const RULES = require("../rules.js")
const assert = require("assert")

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
function eq(a, b, msg) {
	ok(JSON.stringify(a) === JSON.stringify(b), msg + "，实际=" + JSON.stringify(a))
}

const AX = "Axis Powers", AP = "Allied Powers", SU = "Soviet Union"
const GRAND = "1939–1945 全战役"

console.log("== A. 四种顺序 ==")
const mk = (weather, sf) => ({ scenario: GRAND, weather_east: weather, second_front: !!sf })
eq(RULES._fortnight_turn_order(mk("干燥", false)), [AX, AP, SU], "第二战场前·干燥 AX→AP→SU")
eq(RULES._fortnight_turn_order(mk("泥泞", false)), [AX, AP, SU], "第二战场前·泥泞 AX→AP→SU")
eq(RULES._fortnight_turn_order(mk("降雪", false)), [SU, AX, AP], "第二战场前·降雪 SU→AX→AP")
eq(RULES._fortnight_turn_order(mk("干燥", true)), [AP, AX, SU], "第二战场后·干燥 AP→AX→SU")
eq(RULES._fortnight_turn_order(mk("降雪", true)), [AP, SU, AX], "第二战场后·降雪 AP→SU→AX")

console.log("== B. 东线两席兼容 ==")
const east = (weather) => ({ scenario: "巴巴罗萨教学剧本", weather_east: weather })
eq(RULES._fortnight_turn_order(east("干燥")), [AX, SU], "两席·干燥 AX→SU")
eq(RULES._fortnight_turn_order(east("降雪")), [SU, AX], "两席·降雪 SU→AX")

console.log("== C. finish_supply 三席轮转 ==")
const seedState = RULES.setup(20261021, "巴巴罗萨教学剧本", {})
const s = JSON.parse(JSON.stringify(seedState))
s.scenario = GRAND
s.units = []
s.control = {}
s.hq_orders = {}
s.log = []
s.pp = { AX: 0, AP: 0, SU: 0 }
s.date_idx = 0
s.turn = 1
s.phase = "supply"
s.active = AX
s.turn_side = AX
s.weather_east = "干燥"
s.turn_order = [AX, AP, SU]
s.monthly_acted = [AX]
s.supply_choice = null
s.retreats = {}
s.retreat_pairs = {}
s.out_of_supply = {}

RULES._finish_supply(s)
ok(s.phase === "command" && s.active === AP,
	"AX 补给结束 → AP 指挥阶段，实际=" + s.active + "/" + s.phase)

s.monthly_acted.push(AP)
s.active = AP
s.turn_side = AP
s.phase = "supply"
RULES._finish_supply(s)
ok(s.phase === "command" && s.active === SU,
	"AP 补给结束 → SU 指挥阶段，实际=" + s.active + "/" + s.phase)

s.monthly_acted.push(SU)
s.active = SU
s.turn_side = SU
s.phase = "supply"
RULES._finish_supply(s)
ok(s.date_idx === 1 && s.phase === "command",
	"三席走完 → 下一半月，实际 date_idx=" + s.date_idx + "/" + s.phase)

console.log("== D. 东线 setup 的 turn_order ==")
const b = RULES.setup(12345, "巴巴罗萨教学剧本", {})
eq(b.turn_order, [AX, SU], "巴巴罗萨·干燥 turn_order")
eq(RULES.setup(999, "巴巴罗萨教学剧本", {}).turn_order, [AX, SU], "同 seed 确定性 turn_order")

console.log("\n===== 结果：PASS " + pass + " / FAIL " + fail + " =====")
process.exit(fail ? 1 : 0)
