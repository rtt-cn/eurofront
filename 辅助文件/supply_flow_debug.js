/* 临时调试脚本（对照《完整回合流程说明.txt》，验证真实动作链的流程，尤其补给阶段）
 * 用法：node 辅助文件/supply_flow_debug.js
 * 运行后删除（不入主代码）。
 */
const path = require("path")
const RULES = require(path.join(__dirname, "..", "rules.js"))
const EAST = "东线（1942年6月）"

function onMap(grid) { return /^\d{4}$/.test(grid) }
function placeReinf(s, id, hex) {
	const us = s.units.find(x => x.id === id)
	if (us && !onMap(us.grid)) us.grid = hex
}
function dump(label, s, verbose) {
	const v = RULES.view(s, s.active, false)
	console.log("\n### " + label)
	console.log("phase=" + s.phase +
		" | active=" + s.active +
		" | turn_side=" + s.turn_side +
		" | date_idx=" + s.date_idx +
		" | weather=" + s.weather +
		" | supply_choice=" + (s.supply_choice ?
			"{side:" + s.supply_choice.side + ", groups:" + s.supply_choice.groups.length +
			", chosen:" + s.supply_choice.chosen.length + ", done:" + s.supply_choice.done + "}" : null))
	console.log("prompt[" + s.active + "] = " + v.prompt)
	console.log("actions[" + s.active + "] = " + Object.keys(v.actions || {}).join(","))
	if (verbose) {
		console.log("-- 日志尾部 --")
		console.log(s.log.slice(-10).join("\n"))
	}
}

console.log("========== A. 初设 → 回合开始 → 天气 → 指挥 ==========")
let s = RULES.setup(4242, EAST, {})
placeReinf(s, "315", "0531")
placeReinf(s, "201", "0531")
s = RULES.action(s, "Axis Powers", "end_setup", null)
s = RULES.action(s, "Soviet Union", "end_setup", null)
dump("初设完成（end_setup ×2）", s, true)

console.log("\n========== B. 无命令全链：指挥→移动→战斗→补给(自动轮转) ==========")
s = RULES.action(s, "Axis Powers", "confirm_command", null)
dump("confirm_command 后（应战斗阶段或补给阶段）", s, true)

while (s.phase === "combat") {
	s = RULES.action(s, s.active, "end_combat", null)
	dump("end_combat 后（2026-10-09：补给阶段无待选则同动作内自动轮转）", s, true)
}
if (s.phase === "blitz_move") {
	console.log("!! 出现闪击移动阶段（无活跃HQ不应出现）")
	process.exit(1)
}
/* 2026-10-09：补给阶段出口**自动轮转**（无「结束补给阶段」按钮）——end_combat 收尾
 * 在同一个 action 内完成断补结算并旋转到下一阶段；仅当存在要塞格断补待选
 * （supply_choice 非空）时补给阶段才短暂可见，由检查方「确定」（confirm_supply）
 * 结算后自动轮转。 */
const vBlitzCheck = RULES.view(s, s.active, false)
if (vBlitzCheck.actions && vBlitzCheck.actions.end_supply) {
	console.log("!! 视图仍下发 end_supply（结束补给阶段按钮）——应已删除")
	process.exit(1)
}
if (s.phase === "supply") {
	const sc = s.supply_choice
	if (!sc || sc.done)
		throw new Error("无待选时补给阶段应已自动轮转，实际仍停在 supply")
	const oppRole = sc.side
	const vo = RULES.view(s, oppRole, false)
	console.log("\n### 补给阶段——检查方(" + oppRole + ")视角（要塞格断补待选）")
	console.log("prompt   = " + vo.prompt)
	console.log("actions  = " + Object.keys(vo.actions || {}).join(","))
	console.log("-- 补给阶段日志 --")
	console.log(s.log.slice(-8).join("\n"))
	sc.chosen = sc.groups.reduce((a, g) => a.concat(g.ids.slice(1)), [])
	s = RULES.action(s, oppRole, "confirm_supply", null)
	dump("confirm_supply 后（应已自动轮转/下一大回合）", s, true)
}
console.log("\n========== 结束 ==========")