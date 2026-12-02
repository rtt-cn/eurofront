/* 状态机重构回归验证（临时脚本，运行后删除，不入主代码）
 * 验证《完整回合流程说明.txt》9 大环节跳转：
 *   A. setup → 初设完成 → 先手（干燥→AX）
 *   B. 干燥月 AX 全链（无命令 D3 分支）→ SU；SU 全链 → 下一大回合
 *   C. 降雪月：先手 SU → AX → 下一大回合
 *   D. 第 3 个大回合（date_idx=2 上半月）进入生产阶段
 * 其余字段断言：state.weather / state.air_power / monthly_acted 轮转守卫 / 术语
 * 2026-10-09 补给自动轮转：文档补给阶段第 8 步（四分支轮转）自动执行，无
 * 「结束补给阶段」按钮（end_supply 动作已删除）——noCommandTurn 断言 end_combat
 * 收尾后已自动离开补给阶段，且视图不再下发 end_supply。
 */
const path = require("path")
const RULES = require(path.join(__dirname, "..", "rules.js"))
const EAST = "东线（1942年6月）"

let pass = 0, fail = 0
function ok(cond, msg) {
	if (cond) { pass++; console.log("  PASS  " + msg) }
	else { fail++; console.log("  FAIL  " + msg) }
}
function hasLog(state, sub) {
	return (state.log || []).join("\n").indexOf(sub) !== -1
}
/* 初设期特殊增援（315/201）暂挂地图格，解除 end_setup 阻断（仅测试用直改——
 * 真实游戏里由玩家在初设小节选中并放置；本期只验证状态机跳转）。 */
function placeReinf(state, id, hex) {
	const us = state.units.find(x => x.id === id)
	if (us && !onMapTest(us.grid))
		us.grid = hex
}
function onMapTest(grid) {
	return /^\d{4}$/.test(grid)
}
/* 无命令全链（2026-10-09 补给自动轮转）：confirm_command →（D3：无活跃HQ 自动
 * 跳过）→ 战斗阶段 → end_combat → 收尾经补给阶段（无「结束补给阶段」按钮，
 * 第 1~8 步自动执行）→ 已进入对方指挥阶段或下一大回合。若存在要塞格断补待选，
 * 测试代玩家点足并「确定」（confirm_supply），结算后仍自动轮转。返回推进后的
 * state。 */
function noCommandTurn(state) {
	state = RULES.action(state, state.active, "confirm_command", null)
	ok(state.phase === "movement" || state.phase === "combat" ||
		state.phase === "blitz_move" || state.phase === "supply",
		"confirm_command 后阶段 ∈ {movement, combat, blitz_move, supply}，实际=" + state.phase)
	if (state.phase === "movement")
		throw new Error("无命令场景未触发 D3 自动跳过（phase 仍为 movement）")
	if (state.phase === "combat") {
		ok(state.combat_stage === "declare", "战斗阶段小节为 declare（无自动标记）")
		state = RULES.action(state, state.active, "end_combat", null)
	}
	if (state.phase === "blitz_move")
		throw new Error("无命令场景不应进入闪击移动阶段（无活跃HQ）")
	ok(hasLog(state, "补给阶段"), "日志含「补给阶段」标题")
	ok(hasLog(state, "个断补单位"), "日志含断补单位总数（>X共有N个断补单位）")
	/* 要塞格断补待选（若存在）：测试代玩家点足（每格留 1 个不断补）并「确定」，
	 * confirm_supply 结算后即自动轮转。 */
	if (state.phase === "supply" && state.supply_choice && !state.supply_choice.done) {
		const sc = state.supply_choice
		sc.chosen = sc.groups.reduce((a, g) => a.concat(g.ids.slice(1)), [])
		state = RULES.action(state, sc.side, "confirm_supply", null)
	}
	ok(state.phase !== "supply",
		"补给阶段自动轮转：结算后已进入下一阶段（实际=" + state.phase + "）")
	const v = RULES.view(state, state.active)
	ok(!v.actions || !v.actions.end_supply,
		"视图不再下发 end_supply 动作（无「结束补给阶段」按钮）")
	return state
}
/* 完整大回合（双方各行动一次；假设处于本大回合第一个指挥阶段且行动方为 AX） */
function fullMonth(state) {
	state.active = "Axis Powers"
	state = noCommandTurn(state)			// AX 行动 → 旋转
	if (state.active === "Soviet Union")
		state = noCommandTurn(state)		// SU 行动 → 下一大回合
	return state
}

/* ---- A：初始链 + 初始字段 + 干燥先手 ---- */
console.log("== A. setup / 初始字段 / 干燥先手 ==")
let s = RULES.setup(12345, EAST, {})
ok(!!s, "setup 可用")
ok(s.phase === "setup", "初始 phase=setup")
ok(s.weather_east === "干燥", "初始 East weather=干燥")
ok(s.air_power && s.air_power.AX === "DF" && s.air_power.SU === "SF",
	"air_power={AX:DF, SU:SF}")
s.active = "Axis Powers"
/* 初设期特殊增援（AX=315、SU=201）先用 placeReinf 暂挂地图格，
 * 否则 setup_status 以「增援单位未部署」阻断 end_setup。 */
placeReinf(s, "315", "0531")
placeReinf(s, "201", "0531")
s = RULES.action(s, "Axis Powers", "end_setup", null)
s = RULES.action(s, "Soviet Union", "end_setup", null)
ok(s.phase === "command", "初设完成进入指挥阶段")
ok(s.turn === 2 && s.date_idx === 0, "turn=2, date_idx=0")
ok(s.active === "Axis Powers", "干燥先手 AX，实际=" + s.active)
ok(hasLog(s, "AX行动回合"), "指挥阶段日志含「AX行动回合」（术语统一）")
ok(!hasLog(s, "AX玩家回合"), "不再出现旧术语「AX玩家回合」")
ok(hasLog(s, "东线天气：干燥") && hasLog(s, "指挥阶段"), "天气判定与指挥阶段日志存在")

/* ---- B：干燥月轮转 ---- */
console.log("== B. 干燥月轮转 ==")
s.active = "Axis Powers"
s = noCommandTurn(s)
ok(s.phase === "command" && s.active === "Soviet Union",
	"AX 补给后旋转至 SU 指挥阶段，实际=" + s.phase + "/" + s.active)
ok(s.date_idx === 0, "同一半月内 date_idx 不变")
ok(hasLog(s, ">无活跃HQ"), "无活跃HQ 分支输出「>无活跃HQ」")
ok(hasLog(s, ">AX玩家移动了0个单位"), "无活跃HQ 分支补记移动日志 0 个单位")
ok((s.monthly_acted || []).indexOf("Axis Powers") !== -1, "monthly_acted 记录 AX")
s.active = "Soviet Union"
s = noCommandTurn(s)
ok(s.phase === "command" && s.date_idx === 1 && s.active === "Axis Powers",
	"SU 补给后进入下一大回合指挥阶段（date_idx=1、先手 AX）")

/* ---- C：降雪月 ---- */
console.log("== C. 降雪月轮转 ==")
let s2 = RULES.setup(999, EAST, {})
/* 用 12 月开局强制降雪（东线 12 月固定 SNOW），替代旧版手工写 state.weather */
s2.date_start = { year: 1942, month: 12 }
s2.active = "Axis Powers"
placeReinf(s2, "315", "0531")
placeReinf(s2, "201", "0531")
s2 = RULES.action(s2, "Axis Powers", "end_setup", null)
s2 = RULES.action(s2, "Soviet Union", "end_setup", null)
ok(s2.active === "Soviet Union", "降雪先手 SU，实际=" + s2.active)
ok(hasLog(s2, "SU行动回合"), "降雪首轮日志含「SU行动回合」")
s2.active = "Soviet Union"
s2 = noCommandTurn(s2)
ok(s2.phase === "command" && s2.active === "Axis Powers" && s2.date_idx === 0,
	"降雪月 SU 补给后旋转至 AX（同半月），实际=" + s2.active + "/date=" + s2.date_idx)
s2.active = "Axis Powers"
s2 = noCommandTurn(s2)
ok(s2.phase === "command" && s2.date_idx === 1,
	"降雪月 AX 补给后进入下一大回合，date_idx=1")
ok(hasLog(s2, "东线天气：降雪"), "下半月天气判定日志含「降雪」")

/* ---- D：date_idx=2（第 2 个大回合上半月）→ 生产阶段 ----
 * 全新干净 setup（强制干燥天气），两个 fullMonth 推进：
 *   fullMonth×1 → date_idx=1（第 1 个大回合下半月，AX 行动回合起步）
 *   fullMonth×2 → date_idx=2（第 2 个大回合上半月）→ 进入生产阶段。
 * 原基于 C 降雪末态继续的方案与状态机冲突（降雪先手 SU），弃用。 */
console.log("== D. 生产阶段入口 ==")
let s3 = RULES.setup(7777, EAST, {})
s3.date_start = { year: 1942, month: 6 }
s3.weather_east = "干燥"
s3.active = "Axis Powers"
placeReinf(s3, "315", "0531")
placeReinf(s3, "201", "0531")
s3 = RULES.action(s3, "Axis Powers", "end_setup", null)
s3 = RULES.action(s3, "Soviet Union", "end_setup", null)
s3 = fullMonth(s3)			// date_idx 0 → 1（第 1 大回合 → 下半月）
s3 = fullMonth(s3)			// date_idx 1 → 2（下半月 → 第 2 大回合上半月）
ok(s3.phase === "production", "date_idx=2 上半月进入生产阶段，实际=" + s3.phase)
ok(s3.active === "Axis Powers", "AX 生产小节先行")
ok(hasLog(s3, "生产阶段"), "生产阶段标题日志存在")
/* 生产阶段 D4：detect_unrestorable 已执行 —— state.unrestorable 为对象 */
ok(typeof s3.unrestorable === "object", "生产阶段检测 state.unrestorable（对象）")
/* SU 完成生产 → 清理标签 → 天气判定 → 进入 AX 指挥阶段 */
s3 = RULES.action(s3, "Axis Powers", "finish_production", null)
ok(s3.active === "Soviet Union", "AX 完成生产后转 SU 生产小节")
s3.active = "Soviet Union"
s3 = RULES.action(s3, "Soviet Union", "finish_production", null)
ok(s3.phase === "command" && s3.active === "Axis Powers",
	"SU 完成生产后进入 AX 指挥阶段（生产阶段结束）")
ok(Object.keys(s3.unrestorable || {}).length === 0, "无法补员标签已清理（生产阶段环节4）")
ok(hasLog(s3, "东线天气："), "生产阶段结束后的天气判定日志存在")
ok(hasLog(s3, "AX行动回合"), "生产后的首轮「AX行动回合」日志存在")

console.log("\n===== 结果：PASS " + pass + " / FAIL " + fail + " =====")
process.exit(fail ? 1 : 0)