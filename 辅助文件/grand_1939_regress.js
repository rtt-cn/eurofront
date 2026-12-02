/* 1939 全战役剧本回归（2026-10-21）
 * 验证：自动初设、三席回合、控制权、起始 PP、部署合法性、三席轮转。
 * 运行：node 辅助文件/grand_1939_regress.js
 */
"use strict"

const RULES = require("../rules.js")
const data = require("../data.js")
const panelCells = require("../panel_cells.js")
const GRAND = "1939–1945 全战役"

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

function gameSetup(seed, opts) {
	let st = RULES.setup(seed, GRAND, opts || {})
	for (const role of [ "Allied Powers", "Axis Powers", "Soviet Union" ])
		st = RULES.action(st, role, "end_setup", null)
	return st
}

const sideOf = id => (data.nations_by_code[data.units.find(u => u.id === id).nation] || {}).side
/* 在图上（排除待部署增援格） */
const isOnMap = us => /^\d{4}$/.test(us.grid) &&
	![ "0924", "0925", "0815" ].includes(us.grid)
const nationOf = id => (data.units.find(u => u.id === id) || {}).nation

console.log("== A. 开局 ==")
let s = RULES.setup(20261021, GRAND, {})
ok(s.engine === "grand", "engine=grand")
ok(s.phase === "setup" && s.active === "Allied Powers", "开局盟军初设阶段")
ok(s.turn === 1 && s.date_idx === 0, "turn=1 / 初设")
ok(JSON.stringify(RULES.roles(GRAND)) === JSON.stringify([ "Axis Powers", "Allied Powers", "Soviet Union" ]),
	"三席角色")
ok(s.units.length === 119, "起始算子 119，实际=" + s.units.length)
/* 2026-10-30：hex2(国家新) 把奥克尼(0213)/设德兰(0214) 标为英国陆地岛，
 * 可玩陆地格 1172 → 1174，AP 248 → 250（地图核对无误，非误标）。 */
ok(s.playable.length === 1174, "可玩陆地格 1174，实际=" + s.playable.length)
/* 2026-11-11 用户裁定：1939-09 跳过生产、各阵营不产出 PP，故起始可用 PP 为 0。 */
ok(s.pp.AX === 0 && s.pp.AP === 0 && s.pp.SU === 0,
	"起始 PP 0/0/0（1939-09 无产出），实际=" + JSON.stringify(s.pp))
const fixed = { "251": "2804", "252": "3119", "254": "3441", "255": "3436", "256": "AREA:卡拉奇" }
let fixedOk = true
for (const id in fixed)
	if ((s.units.find(us => us.id === id) || {}).grid !== fixed[id])
		fixedOk = false
ok(fixedOk, "固定初设格：马耳他/直布罗陀/哈巴尼亚/巴勒斯坦/印度")
const axTargets = RULES._setup_grids_for(s, data.units.find(u => u.id === "31"))
ok(axTargets.length > 0 && axTargets.every(h => {
	const c = data.geography.cells[h]
	return c && (c.nation === "德国" || c.nation === "捷克斯洛伐克")
}), "德军 1939 初设落点：德国本土 + 捷克")
const suTargets = RULES._setup_grids_for(s, data.units.find(u => u.id === "152"))
ok(suTargets.length > 0 && suTargets.every(h => {
	const c = data.geography.cells[h]
	return c && c.nation === "苏联"
}), "苏联 1939 初设落点仅限苏联原始国土")
ok(axTargets.includes("1321") && !axTargets.includes("1124"),
	"柏林可部署，但泽/波兰不可部署")
/* 21.315 但泽自由市：初设无单位；双方可进入；不阻断 AGN 指挥东普鲁士；
 * 但泽中立（无海权）不影响柯尼斯堡产出。 */
ok(s.control["1124"] === "中立" && !s.units.some(us => us.grid === "1124"),
	"但泽为中立自由市，初设无任何单位")
ok(RULES._may_enter_hex(s, "AX", "1124") === true &&
	RULES._may_enter_hex(s, "AP", "1124") === true &&
	RULES._may_enter_hex(s, "SU", "1124") === false,
	"轴心/盟军可进入但泽，无需宣战")
const dzCr = RULES.command_range_hexes(s, "1123", 3, "AX")
ok(dzCr.includes("1124") && dzCr.includes("1125") && dzCr.includes("1126"),
	"AGN 指挥范围可经但泽到达东普鲁士，实际=" + JSON.stringify(dzCr))
const dzMv = JSON.parse(JSON.stringify(s))
dzMv.phase = "movement"
dzMv.active = "Axis Powers"
dzMv.turn_side = "Axis Powers"
dzMv.hq_orders = { 28: { kind: "activate", lv: 3 } }
const dzU = dzMv.units.find(us => us.id === "288")
dzU.moves_left = 3
dzU.moved = false
dzU.phase_start = dzU.grid
let dzA = RULES.action(dzMv, "Axis Powers", "select_unit", "288")
dzA = RULES.action(dzA, "Axis Powers", "move", "1124")
ok((dzA.units.find(us => us.id === "288") || {}).grid === "1124",
	"德军可进入但泽自由市")
dzA = RULES.action(dzA, "Axis Powers", "move", "1125")
ok((dzA.units.find(us => us.id === "288") || {}).grid === "1125",
	"德军可经但泽进入东普鲁士")
ok(RULES._sea_control_now(s, "东波罗的海") === "AX",
	"但泽中立无海权，东波罗的海仍由轴心控制")
const dzAxWF = RULES._grand_front_income(s, "AX").WF
const dzNoKbg = JSON.parse(JSON.stringify(s))
dzNoKbg.control["1126"] = "中立"
ok(dzAxWF - RULES._grand_front_income(dzNoKbg, "AX").WF === 1,
	"但泽中立时柯尼斯堡仍产出 1 AX PP（EF 未激活归 WF）")
const dzBadSetup = JSON.parse(JSON.stringify(s))
dzBadSetup.active = "Axis Powers"
dzBadSetup.turn_side = "Axis Powers"
dzBadSetup.units.find(us => us.id === "288").grid = "1124"
let dzSetupErr = ""
try { RULES.action(dzBadSetup, "Axis Powers", "end_setup", null) }
catch (e) { dzSetupErr = e.message }
ok(/但泽/.test(dzSetupErr), "初设放在但泽会被拒绝，实际=" + dzSetupErr)
ok(!!s.units.find(us => us.id === "250") && !s.units.find(us => us.id === "259"),
	"BR 初设卫戍为 250（259 为 1939-10 增援）")
const pcVals = Object.values(panelCells)
ok(pcVals.length === 35 && pcVals.every(c => c.area === "阵亡区域" &&
	c.x > 5400 && c.x < 7826 && c.y > 0 && c.y < 1520),
	"阵亡区域面板格：35 格，坐标位于地图下方")
const deadTest = JSON.parse(JSON.stringify(s))
const deadUs = deadTest.units.find(us => sideOf(us.id) === "AP" && us.level > 0)
RULES._eliminate_unit(deadTest, deadUs)
ok(!!panelCells[deadUs.grid] && panelCells[deadUs.grid].area === "阵亡区域",
	"被消灭算子进入阵亡区域面板格")
const plLv = { "140": 4, "141": 4, "142": 3, "143": 3, "144": 3,
	"145": 2, "146": 2, "148": 1, "149": 1, "150": 1, "151": 1, "147": 2, "7": 2 }
let plOk = true
for (const id in plLv)
	if ((s.units.find(us => us.id === id) || {}).level !== plLv[id])
		plOk = false
ok(plOk, "波兰 OB：2×4/4、3×3/4、2×2/4、4×1/3、1×2/3 骑兵、HQ 2/2")
function setupTargets(st, id) {
	const after = RULES.action(st, "Allied Powers", "select_unit", id)
	return (RULES.view(after, "Allied Powers").actions.move) || []
}
ok(setupTargets(JSON.parse(JSON.stringify(s)), "251").length === 0,
	"直布罗陀卫戍初设不可调整")
ok(setupTargets(JSON.parse(JSON.stringify(s)), "252").length === 0,
	"马耳他卫戍初设不可调整")
ok(RULES._france_setup_issues(s).length === 0, "法国初设规则初始满足")
ok(RULES._german_setup_issues(s).length === 0, "德军固定初设格初始满足")
const geBad2 = JSON.parse(JSON.stringify(s))
geBad2.units.find(us => us.id === "307").grid = "1321"
ok(RULES._normalize_german_setup(geBad2).length > 0 &&
	geBad2.units.find(us => us.id === "307").grid === "1118",
	"德军不合法初设会被纠正回固定格")
ok(RULES._soviet_setup_issues(s).length === 0, "苏联各军区初设满足约束")
const suBorderBad = JSON.parse(JSON.stringify(s))
suBorderBad.units.find(us => us.id === "156").grid = "1032"
ok(RULES._soviet_setup_issues(suBorderBad).some(x => /没有单位/.test(x)),
	"与波兰/罗马尼亚相邻的苏联边境格必须占领")
ok(RULES._unit_cost_total(s, "SU", data.units.find(u => u.id === "8"), "1037", false) === 20,
	"Red Army Purge：1939 苏联 HQ 20 PP/step")
const su159 = data.units.find(u => u.id === "159")
const su159tg = RULES._setup_grids_for(s, su159)
ok(su159tg.length > 0 && su159tg.every(h => [ "1031", "1131", "1231", "1330", "1431", "1531" ].includes(h)) &&
	!su159tg.includes("1037"), "西部军区机械化只能在普里皮亚季河北岸边境")
const su13tg = RULES._setup_grids_for(s, data.units.find(u => u.id === "13"))
ok(su13tg.length === 3 && su13tg.every(h => /^AREA:(索罗卡|彼得罗扎沃茨克|摩尔曼斯克)$/.test(h)) &&
	!su13tg.includes("AREA:大天使"),
	"北方军区初设限定在 3 个与芬兰接壤的北极 Area，实际=" + JSON.stringify(su13tg))
const su174tg = RULES._setup_grids_for(s, data.units.find(u => u.id === "174"))
ok(su174tg.length > 0 && su174tg.every(h => [ "2641", "2642", "2742", "2843", "2943" ].includes(h)),
	"高加索军区只能在土耳其边境")
const suSetupView = JSON.parse(JSON.stringify(s))
suSetupView.phase = "setup"
suSetupView.active = "Soviet Union"
suSetupView.turn_side = "Soviet Union"
suSetupView.sel = "159"
const suV = RULES.view(suSetupView, "Soviet Union")
ok(suV.actions && suV.actions.increase_level === undefined &&
	suV.actions.reduce_level === undefined,
	"1939 苏联初设不显示增减兵力按钮")
/* II-b. 北方 MD 的 Area 初设可调整 */
const suArea = JSON.parse(JSON.stringify(s))
suArea.phase = "setup"
suArea.active = "Soviet Union"
suArea.turn_side = "Soviet Union"
const suAreaSel = RULES.action(suArea, "Soviet Union", "select_unit", "171")
const suAreaMove = RULES.view(suAreaSel, "Soviet Union").actions.move || []
ok(suAreaMove.includes("AREA:索罗卡") && suAreaMove.includes("AREA:摩尔曼斯克") &&
	!suAreaMove.includes("AREA:彼得罗扎沃茨克") && !suAreaMove.includes("AREA:大天使"),
	"北方 MD 在 3 个北极 Area 间可调整，实际=" + JSON.stringify(suAreaMove))
const suAreaMoved = RULES.action(suAreaSel, "Soviet Union", "move", "AREA:索罗卡")
ok((suAreaMoved.units.find(us => us.id === "171") || {}).grid === "AREA:索罗卡" &&
	RULES._soviet_setup_issues(suAreaMoved).length === 0,
	"北方 MD 可初设到北极 Area 且仍符合初设规则")
/* II-c. 法国三要塞可在三格间互换 */
const frSwap = JSON.parse(JSON.stringify(s))
frSwap.phase = "setup"
frSwap.active = "Allied Powers"
frSwap.turn_side = "Allied Powers"
const frSwapSel = RULES.action(frSwap, "Allied Powers", "select_unit", "224")
const frSwapMove = RULES.view(frSwapSel, "Allied Powers").actions.move || []
ok(frSwapMove.includes("1617") && frSwapMove.includes("1716"),
	"法国要塞可选另外两个法德边境格（含被友军占用的格）")
let frSwap2 = RULES.action(frSwapSel, "Allied Powers", "move", "1617")
frSwap2 = RULES.action(frSwap2, "Allied Powers", "select_unit", "226")
frSwap2 = RULES.action(frSwap2, "Allied Powers", "move", "1516")
ok([ "224", "226", "229" ].every((id, i) => {
	const us = frSwap2.units.find(x => x.id === id)
	return us && us.grid === [ "1617", "1516", "1716" ][i]
}) && RULES._france_setup_issues(frSwap2).length === 0,
	"法国三要塞完成两两互换后仍符合初设规则")
/* II-d. 全战役空军范围：普通/闪击 HQ 都能覆盖战斗格 */
const airS = JSON.parse(JSON.stringify(s))
airS.turn = 2
airS.phase = "combat"
airS.combat_stage = "air"
airS.active = "Axis Powers"
airS.turn_side = "Axis Powers"
airS.hq_orders = {
	"28": { kind: "activate", lv: 3 },
	"30": { kind: "blitz", lv: 3 },
}
airS.battles = Object.fromEntries(airS.playable.map(h => [ h, "battle" ]))
RULES._init_air_marks(airS)
let airAllOk = airS.air_marks.length === 2
for (const mk of airS.air_marks) {
	const stAir = RULES.action(JSON.parse(JSON.stringify(airS)), "Axis Powers", "select_air", mk.id)
	const mv = (RULES.view(stAir, "Axis Powers").actions || {}).air_move || []
	if (!mv.length)
		airAllOk = false
}
ok(airAllOk, "北方/南方集团军群 HQ 均可为战斗格分配空袭")
/* II-e. 守军全灭后未承受的损失自动归零，不再要求确认 */
const lossS = JSON.parse(JSON.stringify(s))
lossS.turn = 2
lossS.phase = "combat"
lossS.combat_stage = "settle"
lossS.active = "Allied Powers"
lossS.turn_side = "Axis Powers"
lossS.battles = { "1224": "battle", "9999": "battle" }
lossS.attack = { hex: "1224", step: "def_fire", adv: "half", carry: 0, atk_loss: 0, def_loss: 0 }
lossS.battle_defender = { "1224": "AP" }
lossS.resolve = { hex: "1224", total: 4, taken: 2, loser: "def", defender: "AP" }
lossS.air_marks = []
lossS.revealed = {}
lossS.units = lossS.units.filter(us => us.grid !== "1224")
const lossDef = lossS.units.find(us => us.id === "230")
lossDef.grid = "1224"
lossDef.level = 1
lossS.units.find(us => us.id === "288").grid = "1224"
ok(RULES._defender_side_at(lossS, "1224", "AX") === "AP",
	"守军全灭后原守方仍为盟军，不会回退到中立的苏联")
const lossAfter = RULES.action(lossS, "Allied Powers", "apply_loss", "230")
ok(!lossAfter.resolve && !lossAfter.attack && !lossAfter.battles["1224"],
	"最后守军被消灭后，未承受损失自动归零并推进战斗")
ok(lossAfter.log.some(x => /剩余 1 点损失归零/.test(x)),
	"日志记录剩余损失归零")
ok(lossAfter.units.find(us => us.id === "230").grid !== "1224",
	"最后守军已被消灭")
ok([ ...RULES._grand_road_network(s, "AX") ].every(h => RULES._supply_coverage(s, "AX").has(h)),
	"10.33 道路补给网并入补给覆盖")
ok(s.units.some(us => us.id === "159") && !s.units.some(us => us.id === "207"),
	"西部军区机械化为第3机械化军")
ok(s.units.some(us => us.id === "166") && s.units.some(us => us.id === "167"),
	"南方军区换为第2/6骑兵军")
ok(s.units.some(us => us.id === "169") && !s.units.some(us => us.id === "203"),
	"莫斯科军区换为第21集团军")
ok(RULES._su_allowed_for("13", "AREA:索罗卡") &&
	RULES._su_allowed_for("13", "AREA:摩尔曼斯克") &&
	!RULES._su_allowed_for("13", "AREA:西伯利亚") &&
	!RULES._su_allowed_for("13", "0333"),
	"北方军区只能在北极区地图外 Area，不能在 Olonets")
const suBad = JSON.parse(JSON.stringify(s))
suBad.units.find(us => us.id === "159").grid = "1830"
ok(RULES._normalize_soviet_setup(suBad).length > 0 &&
	suBad.units.find(us => us.id === "159").grid === "1531",
	"苏军不合法初设会被纠正")
const suOld = JSON.parse(JSON.stringify(s))
suOld.units = suOld.units.filter(us => ![ "159", "166", "167", "169" ].includes(us.id))
suOld.units.push({ id: "207", grid: "1032", level: 2 })
suOld.units.push({ id: "188", grid: "2032", level: 1 })
suOld.units.push({ id: "181", grid: "2133", level: 1 })
suOld.units.push({ id: "203", grid: "1038", level: 4 })
RULES._migrate_soviet_ob(suOld)
ok([ "159", "166", "167", "169" ].every(id => suOld.units.some(us => us.id === id)) &&
	![ "207", "188", "181", "203" ].some(id => suOld.units.some(us => us.id === id)),
	"旧苏联编制自动迁移为新编制")
let airPair = null
for (const h in s.control) {
	if (s.control[h] === "中立" || !data.geography.cells[h]) continue
	for (const n of data.neighbors[h] || []) {
		if (s.control[n] === "中立" && data.geography.cells[n]) { airPair = [ h, n ]; break }
	}
	if (airPair) break
}
ok(!!airPair && !RULES._air_range_hexes(s, airPair[0], 1).includes(airPair[1]),
	"Air Range 不进入中立国")
ok(RULES._hq_paralyzed(s, { id: "32", grid: "3532" }).includes("MF Alien"),
	"MF 内 Alien HQ 被 disrupted")
ok(!RULES._hq_paralyzed(s, { id: "18", grid: "3532" }).includes("MF Alien"),
	"盟军 ME THQ 在 MF 不被 disrupted")
const mfRange2 = JSON.parse(JSON.stringify(s))
mfRange2.units.find(us => us.id === "18").grid = "3532"
mfRange2.hq_orders = { "18": { kind: "activate", lv: 2 } }
ok([ ...RULES.command_range_set(mfRange2) ].every(h => RULES._grand_front_of_hex(h) === "MF"),
	"ME THQ 指挥范围只覆盖 MF")
const arrState = JSON.parse(JSON.stringify(s))
const arrU = arrState.units.find(us => us.id === "250")
arrU.level = 1
arrU.arrived_ym = RULES._current_ym_key(arrState)
arrState.phase = "production"
arrState.active = "Allied Powers"
arrState.turn_side = "Allied Powers"
arrState.pp.AP = 50
arrState.front_pp.AP.WF = 50
ok(!RULES._restorable_units(arrState, "AP").includes("250"),
	"到达/重建当月不能 build up（11.8）")
const seaAir = JSON.parse(JSON.stringify(s))
seaAir.date_start = { year: 1944, month: 6 }
seaAir.date_idx = 0
seaAir.control["1410"] = "AX"
ok(RULES._sea_control_now(seaAir, "比斯开湾") === "AP",
	"13.32 空优+海权时大西洋海盆归盟军")
ok(RULES._hq_paralyzed(s, { id: "13", grid: "1426" }).includes("Nth Outside NF"),
	"苏联 Nth HQ 离开 NF 时 disrupted")
const bhSecure = JSON.parse(JSON.stringify(s))
const bhUnit = bhSecure.units.find(us => us.id === "250")
bhUnit.grid = "1410"
bhUnit.level = 1
bhSecure.control["1410"] = "AP"
bhSecure.beachheads = [ { hex: "1410", side: "AP", ready: true } ]
ok(!RULES._secure_supply_ok(bhSecure, bhUnit), "BH Supply 不是 Secure Supply")
const blockSecure = JSON.parse(JSON.stringify(s))
blockSecure.sea_supply_block = new Set([ "2804" ])
const gib = blockSecure.units.find(us => us.id === "251")
ok(!RULES._secure_supply_ok(blockSecure, gib), "海运被拦截的港口不是 Secure Supply")
const fiSnow = JSON.parse(JSON.stringify(s))
fiSnow.date_start = { year: 1939, month: 12 }
fiSnow.date_idx = 0
fiSnow.weather_east = "降雪"
const fiUnit = { id: "56", grid: "0327", level: 1 }
ok(RULES._weather_mp(fiSnow, fiUnit, 1) === 2,
	"21.442 芬兰步兵在芬兰本土降雪时速度 2")

const westHexes = [ "1018","1118","1218","1317","1418","1517","1618","1717","1019","1020","1121" ]
ok([ "25","307","308","309","310","311","312","313","314","315","316" ]
	.every(id => westHexes.includes((s.units.find(us => us.id === id) || {}).grid)),
	"AGp West 初设在边境或德国西线港口")
ok(RULES._setup_grids_for(s, data.units.find(u => u.id === "307"))
	.every(h => westHexes.includes(h)), "AGp West 落点仅限边境/西线港口")
const frBad = JSON.parse(JSON.stringify(s))
frBad.units.find(us => us.id === "224").grid = "1520"
let frWarn = ""
try { RULES.action(frBad, "Allied Powers", "end_setup", null) }
catch (e) { frWarn = e.message }
ok(/初设不符合规则/.test(frWarn), "法国初设违规时提示确认并继续调整")
const geBad = JSON.parse(JSON.stringify(s))
geBad.active = "Axis Powers"
geBad.units.find(us => us.id === "288").grid = "1321"
let geWarn = ""
try { RULES.action(geBad, "Axis Powers", "end_setup", null) }
catch (e) { geWarn = e.message }
ok(/初设不符合规则/.test(geWarn), "德军固定初设格违规时提示")
const westBad = JSON.parse(JSON.stringify(s))
westBad.active = "Axis Powers"
westBad.units.find(us => us.id === "307").grid = "1321"
let westWarn = ""
try { RULES.action(westBad, "Axis Powers", "end_setup", null) }
catch (e) { westWarn = e.message }
ok(/初设不符合规则/.test(westWarn), "AGp West 离开边境/港口时提示")
ok(setupTargets(JSON.parse(JSON.stringify(s)), "254").length === 0,
	"哈巴尼亚守军初设不可调整")
const wdfTargets = setupTargets(JSON.parse(JSON.stringify(s)), "253")
ok(wdfTargets.length > 0 && wdfTargets.every(h => RULES._grand_front_of_hex(h) === "MF"),
	"西部沙漠军只能在 MF 初设格内调整")
function finishSetup(st) {
	for (const role of [ "Allied Powers", "Axis Powers", "Soviet Union" ])
		st = RULES.action(st, role, "end_setup", null)
	return st
}
s = finishSetup(s)
ok(s.phase === "command" && s.active === "Axis Powers" && s.turn === 2,
	"初设完成 → AX 指挥阶段")
const im = JSON.parse(JSON.stringify(s))
im.phase = "movement"
im.active = "Allied Powers"
im.turn_side = "Allied Powers"
im.sel = "251"
let imErr = false
try { RULES.action(im, "Allied Powers", "move", "2803") }
catch (e) { imErr = /21\.315/.test(e.message) }
ok(imErr, "直布罗陀卫戍在游戏中不可移动")

console.log("== B. 控制权 ==")
const cnt = {}
for (const h of s.playable)
	cnt[s.control[h]] = (cnt[s.control[h]] || 0) + 1
ok(cnt.AX === 72 && cnt.AP === 244 && cnt.SU === 373 && cnt["中立"] === 485,
	"控制权 AX72/AP244/SU373/中立485（三个委任地基地格归英），实际=" + JSON.stringify(cnt))

console.log("== C. 部署合法性 ==")
const bad = s.units.filter(us => {
	if (["254"].includes(us.id))
		return false
	const areaName = typeof us.grid === "string" && us.grid.startsWith("AREA:") ?
		us.grid.slice(5) : null
	if (areaName)
		return (s.areas || {})[areaName] !== sideOf(us.id)
	return s.control[us.grid] !== sideOf(us.id)
})
ok(bad.length === 0, "所有算子位于己方控制格/Area，异常=" + bad.length)
ok(s.units.filter(us => us.grid === "1124").length === 0, "但泽（1124）无算子")
const ids = s.units.map(us => us.id)
ok(new Set(ids).size === ids.length, "算子 id 无重复")
const stack = {}
for (const us of s.units)
	stack[us.grid] = (stack[us.grid] || 0) + 1
const stackOk = Object.entries(stack).every(([ h, n ]) => {
	const areaName = h.startsWith("AREA:") ? h.slice(5) : null
	if (areaName)
		return n <= RULES._area_stack_limit(areaName)
	return n <= 3
})
ok(stackOk, "单格/Area 堆叠不超上限（北方军区已分散到北极区）")

console.log("== D. 视图 ==")
const vAx = RULES.view(s, "Axis Powers")
ok(vAx.actions && vAx.actions.activate_hq && vAx.actions.activate_hq.length > 0, "AX 可激活 HQ")
ok(vAx.prompt.includes("1939年9月上半月"), "提示栏含日期")
ok(RULES.view(s, "Allied Powers").actions === null, "非行动方无动作")
ok(RULES.view(s, "Soviet Union").actions === null, "第三席非行动方无动作")

console.log("== E. 三席轮转 ==")
let t = s
function turn(hq) {
	t = RULES.action(t, t.active, "activate_hq", hq)
	t = RULES.action(t, t.active, "stop", null)
	t = RULES.action(t, t.active, "confirm_command", null)
	t = RULES.action(t, t.active, "finish_unit_move", null)
	t = RULES.action(t, t.active, "end_move", null)
}
turn("26")
ok(t.active === "Allied Powers" && t.phase === "command", "AX 结束 → AP，实际=" + t.active)
turn("17")
ok(t.active === "Soviet Union" && t.phase === "command", "AP 结束 → SU，实际=" + t.active)
turn("8")
ok(t.date_idx === 1 && t.active === "Axis Powers" && t.phase === "command",
	"SU 结束 → 下一半月，实际 date=" + t.date_idx + "/" + t.active)
ok(JSON.stringify(t.turn_order) === JSON.stringify([ "Axis Powers", "Allied Powers", "Soviet Union" ]),
	"1939年9月下半月顺序")

console.log("== F. 补给检查 ==")
const sup = JSON.parse(JSON.stringify(s))
for (const h of sup.playable) {
	if (sup.control[h] === "AP" || sup.control[h] === "SU")
		sup.control[h] = "AX"
}
const target = sup.units.find(us => sideOf(us.id) === "AP" && us.level >= 2)
const lv0 = target.level
sup.turn_side = "Axis Powers"
sup.active = "Axis Powers"
RULES._resolve_supply(sup)
ok(target.level === lv0 - 1, "断补单位损失 1 step，实际 " + lv0 + "→" + target.level)
ok(sup.supply_hit[target.id] === true, "记录本半月已承损")
const lv1 = target.level
RULES._resolve_supply(sup)
ok(target.level === lv1, "同一半月第二次检查不再掉兵（10.5）")

console.log("== G. 生产与月收入 ==")
turn("26")
turn("17")
turn("8")
ok(t.phase === "production" && t.date_idx === 2, "1939年10月上半月进入生产，实际=" + t.phase + "/" + t.date_idx)
ok(t.pp.AX === 38 && t.pp.AP === 24 && t.pp.SU === 18,
	"10月可用 PP = 当月收入 38/24/18（9 月无产出、不叠加），实际=" + JSON.stringify(t.pp))
/* 临时激活 EF，验证 Allocation 从 WF 拨 10 PP */
const ta = JSON.parse(JSON.stringify(t))
ta.front_active.EF = true
const va = RULES.view(ta, "Axis Powers")
ok((va.actions.allocate_pp || []).includes("EF+10"), "EF 激活后出现 EF+10 分配键")
const wf0 = ta.front_pp.AX.WF
const ef0 = ta.front_pp.AX.EF
const tb = RULES.action(ta, "Axis Powers", "allocate_pp", "EF+10")
ok(tb.front_pp.AX.WF === wf0 - 10 && tb.front_pp.AX.EF === ef0 + 10,
	"EF+10 从 WF 拨 10 PP：" + wf0 + "/" + ef0 + " → " + tb.front_pp.AX.WF + "/" + tb.front_pp.AX.EF)
ok(tb.alloc.AX.EF === 10, "EF Allocation = 10")
const tc = RULES.action(ta, "Axis Powers", "transfer_pp", "EF")
ok(tc.front_pp.AX.WF === wf0 - 20, "Transfer 从 WF 再扣 10 PP（已先分配 10）")
const tm = JSON.parse(JSON.stringify(ta))
tm.front_active.MF = true
const tmBefore = tm.front_pp.AX.EF
const tmRes = RULES.action(tm, "Axis Powers", "transfer_pp", "EF>MF")
ok(tmRes.front_pp.AX.EF === tmBefore - 10 &&
	(tmRes.transfers || []).some(tr => tr.from === "EF" && tr.to === "MF" && tr.amount === null),
	"11.61/11.62 EF→MF Transfer，进入 MF 受 Shipping Losses")
const apsu = gameSetup(20261021)
apsu.phase = "production"
apsu.active = "Allied Powers"
apsu.turn_side = "Allied Powers"
apsu.areas["摩尔曼斯克"] = "AP"
apsu.areas["西伯利亚"] = "SU"
apsu.control["1013"] = "AP"
/* 起始 PP 改为 0 后，这里补足 AP 的 WF 池，专测 Arctic Transfer 是否可用 */
apsu.front_pp.AP.WF = Math.max(apsu.front_pp.AP.WF || 0, 30)
const apBefore = apsu.front_pp.AP.WF
ok((RULES.view(apsu, "Allied Powers").actions.transfer_pp || []).includes("WF>SU"),
	"11.62 盟军可向苏联 Arctic Transfer")
const apsuRes = RULES.action(apsu, "Allied Powers", "transfer_pp", "WF>SU")
ok(apsuRes.front_pp.AP.WF === apBefore - 10 &&
	(apsuRes.transfers || []).some(tr => tr.to === "SU"),
	"AP→SU Transfer 进入队列")
const suBefore = apsuRes.front_pp.SU.EF
apsuRes.date_idx = 4
RULES._process_transfers(apsuRes)
ok(apsuRes.front_pp.SU.EF === suBefore + 5, "AP→SU Transfer 到达苏联 EF")
ok((tc.transfers || []).length === 1, "Transfer 进入队列")
const tef0 = tc.front_pp.AX.EF
tc.date_idx = 4
RULES._process_transfers(tc)
ok(tc.front_pp.AX.EF === tef0 + 5, "Transfer 下月到达 5 PP：" + tef0 + "→" + tc.front_pp.AX.EF)
t = RULES.action(t, "Axis Powers", "finish_production", null)
ok(t.active === "Allied Powers" && t.phase === "production", "AX 生产结束 → AP 生产")
const vp = RULES.view(t, "Allied Powers")
ok(vp.actions && (vp.actions.restore_unit || []).length > 0, "AP 有可恢复单位")
ok(vp.prompt.startsWith("1939年10月生产阶段"), "AP 生产提示含年月，实际=" + vp.prompt)
const rid = vp.actions.restore_unit[0]
const pp0 = t.pp.AP
t = RULES.action(t, "Allied Powers", "restore_unit", rid)
ok(t.pp.AP < pp0, "AP 恢复单位扣除 PP：" + pp0 + "→" + t.pp.AP)
const fpAp = t.front_pp.AP
ok(fpAp.WF + fpAp.EF + fpAp.MF + fpAp.NF === t.pp.AP,
	"AP 战线 PP 之和 = 总 PP，实际=" + JSON.stringify(fpAp))

console.log("== H. 定时历史事件 ==")
function atMonth(y, m) {
	const st = RULES.setup(20261021, GRAND, {})
	st.date_start = { year: y, month: m }
	st.date_idx = 0
	RULES._apply_timed_events(st)
	return st
}
/* 意大利不是定时参战：测试里直接走「加入 + 20.22 初设」构造参战态。 */
function italyJoined(seed) {
	const st = gameSetup(seed || 20261021)
	st.date_start = { year: 1940, month: 6 }
	st.date_idx = 0
	st.flags = st.flags || {}
	st.flags.italy_axis = true
	RULES._join_nation_side(st, "意大利", "AX", "测试")
	RULES._deploy_italian_setup(st)
	if (st.front_active)
		st.front_active.MF = true
	return st
}
/* 苏联只能由轴心宣战或盟军 DE SM 参战；测试用 SM 构造东线激活。 */
function sovietMobilized() {
	const st = gameSetup(20261021)
	st.date_start = { year: 1941, month: 6 }
	st.date_idx = 0
	st.flags = st.flags || {}
	st.flags.curzon_line = true
	for (let i = 0; i < 100 && !st.flags.soviet_mobilized; i++)
		RULES._apply_de(st, "AP", "SM")
	return st
}
const oct39 = atMonth(1939, 10)
/* 2026-11-11：DE PP 改为必须走确认流程（盟军提议→苏联同意），不再定时自动执行。
 * 这里只校验「10 月没有自动设置 DE 旗标」。 */
ok(oct39.flags.polish_partition !== true,
	"1939-10 不再定时自动吞并东波兰（须走 DE PP 流程）")
const jun40 = italyJoined()
ok(jun40.front_active.MF === true, "1940-06 意大利参战 → MF 激活")
ok(jun40.nation_status.意大利 === "AX", "意大利加入轴心")
const itUnits = jun40.units.filter(us => data.units.find(u => u.id === us.id).nation === "IT")
ok(itUnits.length === 15, "意大利 15 枚算子入场，实际=" + itUnits.length)
ok(jun40.control["2419"] === "AX", "罗马转为轴心控制")
ok(jun40.units.find(us => us.id === "49").grid === "3419" &&
	jun40.units.find(us => us.id === "53").grid === "3524" &&
	jun40.units.find(us => us.id === "54").grid === "3428",
	"20.22 三个 MF Resident 各占一个利比亚港口")
ok(jun40.units.find(us => us.id === "55").grid === "",
	"20.22 第20摩托化军下一生产到达")
ok(jun40.units.find(us => us.id === "51").grid === "AREA:埃塞俄比亚",
	"20.2 1EA static 初设在埃塞俄比亚 Area")
ok(RULES._sea_control_now(jun40, "爱奥尼亚海") === "AX" &&
	RULES._sea_control_now(jun40, "中地中海") === "AX",
	"20.2 意大利参战后 Ionian/Central Med 归轴心")
ok([ "2017", "2018", "2021", "2116", "2419", "2621", "2625" ].every(h =>
	jun40.units.some(us => us.grid === h && data.units.find(u => u.id === us.id).nation === "IT")),
	"20.22 意大利各大城市与阿尔巴尼亚至少 1 个单位")
const itRestr = jun40.units.find(us => us.id === "42")
const itRange = RULES._unit_move_range(jun40, data.units.find(u => u.id === "42"), itRestr)
ok(itRange && itRange.has("2018") && !itRange.has("1321"),
	"20.23 意大利非 MF 单位限制在 Greater Italy")
/* p.91：XR 前置 = 巴尔干绥靖 + 塞瓦斯托波尔与希腊由轴心控制，骰 1–3 */
const xrState = JSON.parse(JSON.stringify(jun40))
for (const h in data.geography.cells) {
	const n0 = data.geography.cells[h].nation
	if ([ "希腊", "阿尔巴尼亚", "匈牙利", "罗马尼亚", "保加利亚", "南斯拉夫" ]
		.indexOf(n0) !== -1)
		xrState.control[h] = "AX"
}
xrState.control["2435"] = "AX"          /* 塞瓦斯托波尔 */
xrState.nation_status.希腊 = "AX"
ok(RULES._de_options(xrState, "AX").includes("XR"),
	"XR 前置成立（巴尔干绥靖 + 塞瓦斯托波尔 + 希腊）后才可选")
for (let i = 0; i < 40 && xrState.flags.italy_xr_released !== true; i++)
	RULES._apply_de(xrState, "AX", "XR")
ok(xrState.flags.italy_xr_released === true &&
	RULES._unit_restriction_released(xrState, data.units.find(u => u.id === "42")),
	"20.23 DE XR 解除意大利限制")
const itSurr = JSON.parse(JSON.stringify(jun40))
itSurr.nation_status.意大利 = "AX"
itSurr.demoralized = { 意大利: true }
itSurr.control["2116"] = "AP"
RULES._run_politics(itSurr, "Allied Powers")
ok(itSurr.defeated && itSurr.defeated["意大利"] === true,
	"意大利士气崩溃 + 盟军控制意大利港口 → 投降")
ok(RULES._sea_control_now(itSurr, "西地中海") === "AP",
	"20.26 意大利战败后地中海海域归盟军")
const jun41 = sovietMobilized()
ok(jun41.front_active.EF === true, "DE SM 苏联动员 → EF 激活")
const dec41 = atMonth(1941, 12)
const usUnits = dec41.units.filter(us => data.units.find(u => u.id === us.id).nation === "US")
ok(usUnits.length === 22, "美国 22 枚算子入场，实际=" + usUnits.length)
ok(dec41.flags.us_belligerent === true, "20.32 美国参战标志")
const may40 = atMonth(1940, 5)
const beUnits = may40.units.filter(us => data.units.find(u => u.id === us.id).nation === "BE")
const neUnits = may40.units.filter(us => data.units.find(u => u.id === us.id).nation === "NE")
ok(beUnits.length === 0 && neUnits.length === 0,
	"1940-05 比利时/荷兰不因定时事件入场（只能经 DE/宣战/联盟反应）")
const apr40 = atMonth(1940, 4)
const dkUnits = apr40.units.filter(us => data.units.find(u => u.id === us.id).nation === "DE")
const nwUnits = apr40.units.filter(us => data.units.find(u => u.id === us.id).nation === "NW")
ok(dkUnits.length === 0 && nwUnits.length === 0,
	"1940-04 丹麦/挪威不因威悉河日程自动参战")
const nov40 = atMonth(1940, 11)
const huUnits = nov40.units.filter(us => data.units.find(u => u.id === us.id).nation === "HU")
const roUnits = nov40.units.filter(us => data.units.find(u => u.id === us.id).nation === "RO")
ok(huUnits.length === 0 && roUnits.length === 0,
	"1940-11 匈牙利/罗马尼亚不因定时事件入场")
const apr41 = atMonth(1941, 4)
const yuUnits = apr41.units.filter(us => data.units.find(u => u.id === us.id).nation === "YU")
const grUnits = apr41.units.filter(us => data.units.find(u => u.id === us.id).nation === "GR")
ok(yuUnits.length === 0 && grUnits.length === 0,
	"1941-04 南斯拉夫/希腊不因定时事件入场")

console.log("== I. 中立/未参战限制 ==")
ok(RULES._may_enter_hex(s, "AX", "1234") === false, "EF 未激活时轴心不能进入苏联")
ok(RULES._may_enter_hex(s, "AX", "2419") === false, "轴心不能进入中立意大利")
ok(RULES._may_enter_hex(s, "SU", "1224") === false, "苏联不能离开本土进入波兰")
ok(RULES._may_enter_hex(s, "AX", "1224") === true, "轴心可进入交战的波兰")
/* 16.1/8.34：中立国不投射 ZOC。波兰被征服后，中立的苏联不能把与苏联
 * 接壤的波兰格纳入控制。 */
const zocNeutral = gameSetup(20261021)
zocNeutral.units = zocNeutral.units.filter(us => {
	const u = data.units.find(x => x.id === us.id)
	return !(u && u.nation === "PO")
})
for (const h in zocNeutral.control) {
	const c = data.geography.cells[h]
	if (c && (c.nation === "波兰西部" || c.nation === "波兰东部"))
		zocNeutral.control[h] = "AX"
}
RULES._update_control(zocNeutral)
ok(zocNeutral.control["1230"] === "AX" && zocNeutral.control["1630"] === "AX",
	"中立的苏联不向被征服的波兰投射 ZOC")
zocNeutral.front_active.EF = true
RULES._update_control(zocNeutral)
ok(zocNeutral.control["1230"] === "SU",
	"EF 激活后苏联成为交战国，ZOC 才正常投射")

console.log("== J. 宣战与中立国部署 ==")
const dwOpen = gameSetup(20261021)
ok(!(RULES.view(dwOpen, "Axis Powers").actions.declare_war || []).includes("比利时"),
	"1939 开局第一回合跳过外交：AX 不能宣战")
let openDowErr = ""
try { RULES.action(dwOpen, "Axis Powers", "declare_war", "比利时") }
catch (e) { openDowErr = e.message }
ok(/跳过外交/.test(openDowErr), "第一回合宣战动作被拒绝")
const dw = gameSetup(20261021)
dw.date_idx = 1
const vDw = RULES.view(dw, "Axis Powers")
ok((vDw.actions.declare_war || []).includes("比利时"), "AX 可对齐邻中立国比利时宣战")
const dw2 = RULES.action(dw, "Axis Powers", "declare_war", "比利时")
const beDw = dw2.units.filter(us => data.units.find(u => u.id === us.id).nation === "BE")
ok(beDw.length === 3, "宣战后比利时 3 枚入场，实际=" + beDw.length)
ok(dw2.control["1416"] === "AP", "比利时控制权转为盟军")
ok(dw2.nation_status.比利时 === "AP", "比利时加入盟军")
ok(RULES._may_enter_hex(dw2, "AX", "1416") === true, "宣战后轴心可进入比利时")
let chain = 0
for (let i = 1; i <= 15; i++) {
	let st = gameSetup(i)
	st.date_idx = 1
	st = RULES.action(st, "Axis Powers", "declare_war", "比利时")
	if (st.nation_status["荷兰"] === "AP")
		chain++
}
ok(chain > 0, "对 Belgium 宣战会触发 Holland 联盟反应（15 个 seed 中 " + chain + " 次）")

console.log("== K. 胜利判定 ==")
const v1 = gameSetup(20261021)
v1.control["1321"] = "SU"
v1.date_start = { year: 1945, month: 5 }
v1.date_idx = 0
RULES._check_victory(v1)
ok(v1.phase === "game_over" && v1.result === "soviet", "苏军占领柏林 → 游戏结束")
const v2 = gameSetup(20261021)
v2.control["1321"] = "AP"
v2.date_start = { year: 1944, month: 1 }
v2.date_idx = 0
RULES._check_victory(v2)
ok(v2.phase === "game_over" && v2.result === "allied", "1944年初盟军占领柏林 → 决定性胜利")

console.log("== L. 海运 ==")
let sea = gameSetup(20261021)
sea = RULES.action(sea, "Axis Powers", "activate_hq", "26")
sea = RULES.action(sea, "Axis Powers", "stop", null)
sea = RULES.action(sea, "Axis Powers", "confirm_command", null)
sea = RULES.action(sea, "Axis Powers", "finish_unit_move", null)
sea = RULES.action(sea, "Axis Powers", "end_move", null)
sea = RULES.action(sea, "Allied Powers", "activate_hq", "17")
sea = RULES.action(sea, "Allied Powers", "stop", null)
sea = RULES.action(sea, "Allied Powers", "confirm_command", null)
const vSea = RULES.view(sea, "Allied Powers")
/* 2026-11-13：SHQ 菜单的「海上运输」是激活指令，指挥其他港口单位，
 * SHQ 自己不再被装船（其自身移动在 HQ 移动环节） */
ok(!(vSea.actions.sea_transport || []).includes("17"), "SHQ 自己不在海运清单中")
ok((vSea.actions.sea_transport || []).includes("242"), "港口中的 BR 单位可被 SHQ 海运")
sea = RULES.action(sea, "Allied Powers", "sea_transport", "17")
ok(sea.sea_cmd && sea.sea_cmd.hq === "17", "SHQ 的「海上运输」进入指挥模式")
const vSea2 = RULES.view(sea, "Allied Powers")
ok((vSea2.actions.sea_transport || []).includes("242"), "海运指挥模式下可选港口单位")
sea = RULES.action(sea, "Allied Powers", "sea_transport", "242")
ok(sea.sea_transport && sea.sea_transport.unit === "242", "进入海运模式")
const vSea3 = RULES.view(sea, "Allied Powers")
ok((vSea3.actions.sea_move || []).length > 0, "列出可到达的友方港口")
const dest = vSea3.actions.sea_move[0]
const cmdBefore = sea.units.find(us => us.id === "17").shq_cmd_left
sea = RULES.action(sea, "Allied Powers", "sea_move", dest)
ok(sea.units.find(us => us.id === "242").grid === dest, "单位海运至目标港口")
ok(sea.units.find(us => us.id === "17").shq_cmd_left < cmdBefore,
	"按经过的海区数扣除高级指挥点")
ok(sea.sea_transport === null, "海运结束后清除会话")

/* 2026-11-13：海运指挥模式——选中港口单位后直接高亮目标港（不用按钮），
 * 且只列出消耗不超过现有指挥点的目标。 */
const seaCmdSt = gameSetup(20261021)
seaCmdSt.phase = "movement"
seaCmdSt.active = "Allied Powers"
seaCmdSt.turn_side = "Allied Powers"
seaCmdSt.hq_orders = { "17": { kind: "activate", lv: 4 } }
seaCmdSt.units.find(us => us.id === "17").grid = "1013"
seaCmdSt.units.find(us => us.id === "17").shq_cmd_left = 4
seaCmdSt.sea_cmd = { hq: "17" }
seaCmdSt.sel = "242"
const sdv = RULES.view(seaCmdSt, "Allied Powers")
ok((sdv.actions.sea_move || []).length > 0,
	"海运指挥模式：选中港口单位后直接给出目标港")
ok((sdv.actions.sea_move || []).every(h =>
	(sdv.sea_move_cost || {})[h] <= 4),
	"目标港消耗不超过现有高级指挥点")
ok(!(sdv.actions.move || []).length,
	"海运模式下不再给出陆地相邻移动目标")
const sdDest = sdv.actions.sea_move[0]
const sdm = RULES.action(seaCmdSt, "Allied Powers", "sea_move", sdDest)
ok(sdm.units.find(us => us.id === "242").grid === sdDest &&
	!!sdm.sea_cmd, "点目标港即出发，海运指挥模式保留")
/* 2026-11-13：卫戍单位可以通过高级指挥（含海运模式）移动，不应报错 */
const garSt = gameSetup(20261021)
garSt.phase = "movement"
garSt.active = "Axis Powers"
garSt.turn_side = "Axis Powers"
garSt.hq_orders = { "25": { kind: "activate", lv: 4 } }
garSt.units.find(us => us.id === "25").grid = "1321"
garSt.units.find(us => us.id === "25").shq_cmd_left = 4
garSt.sea_cmd = { hq: "25" }
const garU = garSt.units.find(us =>
	(data.units.find(x => x.id === us.id) || {}).type === "卫戍" && isOnMap(us) &&
	sideOf(us.id) === "AX")
garU.grid = "2419"
garU.moves_left = 2
garU.moved = false
let garErr = ""
try {
	RULES.action(garSt, "Axis Powers", "select_unit", garU.id)
} catch (e) {
	garErr = e.message
}
ok(!garErr, "海运模式下卫戍单位可以选中（不再报错）：" + garErr)

/* 2026-11-13：格拉斯哥西部（0510）不是港口；格拉斯哥（0511）仍是 */
ok(!RULES._is_port_hex("0510") && RULES._is_port_hex("0511"),
	"0510 格拉斯哥西部不是港口，0511 格拉斯哥是港口")
ok(((data.geography.cells["0511"].terrain) || []).includes("大港口"),
	"0511 格拉斯哥保留「大港口」")
/* 15.3：Area 港口按 adjacentSeas 参与海运（同海区 = 1） */
ok(RULES._area_port_seas("卡拉奇").length === 2 &&
	RULES._sea_dist(RULES._area_port_seas("卡拉奇"), [ "波斯湾" ]) === 1,
	"Area 港口按其相邻海域参与海运（卡拉奇同属印度洋/波斯湾）")
/* 2026-11-15 用户补充数据：亚丁同时属于波斯湾与红海两个海区 */
ok(RULES._area_port_seas("亚丁湾").indexOf("persian_gulf") !== -1 &&
	RULES._sea_dist(RULES._area_port_seas("亚丁湾"), [ "红海" ]) === 1 &&
	RULES._sea_dist(RULES._area_port_seas("亚丁湾"), [ "波斯湾" ]) === 1,
	"亚丁 Area 同属红海与波斯湾（两个海区均为 1 次）")
const areaSeaSt = gameSetup(20261021)
const areaTg = RULES._area_sea_targets(areaSeaSt, "南非", "AP", 5)
ok(areaTg.has("1011") && areaTg.has("AREA:卡拉奇"),
	"Area 港口可与友方港口格 / 友方 Area 港口格互相海运")
/* Area 目标同样计港口容量、同样进入海路拦截队列 */
const areaMoveSt = gameSetup(20261021)
areaMoveSt.phase = "movement"
areaMoveSt.active = "Allied Powers"
areaMoveSt.turn_side = "Allied Powers"
areaMoveSt.hq_orders = { "17": { kind: "activate", lv: 4 } }
areaMoveSt.units.find(us => us.id === "17").grid = "1013"
areaMoveSt.units.find(us => us.id === "17").shq_cmd_left = 8
areaMoveSt.sea_cmd = { hq: "17" }
const areaMoveU = areaMoveSt.units.find(us => us.id === "242")
areaMoveU.grid = "AREA:南非"
areaMoveU.moved = false
areaMoveSt.sel = areaMoveU.id
const areaMoveV = RULES.view(areaMoveSt, "Allied Powers")
ok((areaMoveV.actions.sea_move || []).includes("1011"),
	"Area 港口海运：目标含友方港口 1011")
const areaMoved = RULES.action(areaMoveSt, "Allied Powers", "sea_move", "1011")
ok(areaMoved.units.find(us => us.id === "242").grid === "1011",
	"Area 港口海运执行成功")
ok(areaMoved.port_used["AREA:南非"] === 1 && areaMoved.port_used["1011"] === 1,
	"Area 目标同样占用出发/目标港口容量")
ok((areaMoved.pending_interdict || []).some(t => t.unit === "242"),
	"Area 目标同样进入海路拦截队列")
/* 5.8/5.73：HQ 自身在 HQ 移动环节海运，消耗 ≤ 剩余指挥 + 1 */
const hqSeaSt = gameSetup(20261021)
hqSeaSt.phase = "hq_move"
hqSeaSt.active = "Axis Powers"
hqSeaSt.turn_side = "Axis Powers"
hqSeaSt.hq_orders = { "25": { kind: "activate", lv: 2 } }
const hqSeaU = hqSeaSt.units.find(us => us.id === "25")
hqSeaU.grid = "1019"
hqSeaU.moved = false
hqSeaU.moves_left = 3
hqSeaU.shq_cmd_left = 2
let hqSeaErr = ""
let hqSeaDone = hqSeaSt
try {
	hqSeaDone = RULES.action(hqSeaSt, "Axis Powers", "hq_sea", "25")
	const hv = RULES.view(hqSeaDone, "Axis Powers")
	const hvT = hv.actions.hq_sea_move || []
	hqSeaDone = RULES.action(hqSeaDone, "Axis Powers", "hq_sea_move", hvT[0])
} catch (e) {
	hqSeaErr = e.message
}
ok(!hqSeaErr && hqSeaDone.units.find(us => us.id === "25").grid !== "1019",
	"5.8：HQ 自身可在 HQ 移动环节海运（" + hqSeaErr + "）")
ok(hqSeaDone.units.find(us => us.id === "25").shq_cmd_left <= 2,
	"5.73：HQ 海运消耗其剩余指挥点（不超过剩余+1）")
/* 21.46：NF 没有独立战线 PP，在 NF 花费记入 WF（苏联记 EF） */
const nfPpSt = gameSetup(20261021)
nfPpSt.pp.AP = 20
nfPpSt.front_pp.AP = { WF: 10, EF: 0, MF: 0, NF: 0 }
RULES._spend_pp(nfPpSt, "AP", "NF", 4)
ok(nfPpSt.front_pp.AP.WF === 6 && nfPpSt.front_pp.AP.NF === 0,
	"21.46：NF 花费从 WF 扣（NF 不单独记账）")
/* 20.52：苏联参战前不能主动宣战 */
const suDowSt = gameSetup(20261021)
suDowSt.phase = "command"
suDowSt.active = "Soviet Union"
suDowSt.turn_side = "Soviet Union"
let suDowErr = ""
try {
	RULES.action(suDowSt, "Soviet Union", "declare_war", "芬兰")
} catch (e) {
	suDowErr = e.message
}
ok(/20\.52/.test(suDowErr), "苏联参战前不能主动宣战：" + suDowErr)

console.log("== M. 登陆 ==")
let inv = gameSetup(20261021)
inv = RULES.action(inv, "Axis Powers", "activate_hq", "26")
inv = RULES.action(inv, "Axis Powers", "stop", null)
inv = RULES.action(inv, "Axis Powers", "confirm_command", null)
inv = RULES.action(inv, "Axis Powers", "finish_unit_move", null)
inv = RULES.action(inv, "Axis Powers", "end_move", null)
inv.units.find(us => us.id === "230").grid = "1013"
inv.units.find(us => us.id === "17").grid = "1013"
inv = RULES.action(inv, "Allied Powers", "invasion_hq", "17")
inv = RULES.action(inv, "Allied Powers", "confirm_command", null)
const vInv = RULES.view(inv, "Allied Powers")
ok((vInv.actions.sea_invade || []).includes("230"), "法国第9集团军可登陆")
inv = RULES.action(inv, "Allied Powers", "sea_invade", "230")
const vInv2 = RULES.view(inv, "Allied Powers")
ok((vInv2.actions.sea_assault || []).length > 0, "列出可登陆海岸")
const invTarget = vInv2.actions.sea_assault[0]
inv = RULES.action(inv, "Allied Powers", "sea_assault", invTarget)
const invUnit = inv.units.find(us => us.id === "230")
ok(invUnit.grid === invTarget, "登陆部队到达目标海岸")
ok(invUnit.invasion_unit === true, "标记为登陆散布")

console.log("== N. 滩头 ==")
let bh = gameSetup(20261021)
bh = RULES.action(bh, "Axis Powers", "activate_hq", "26")
bh = RULES.action(bh, "Axis Powers", "stop", null)
bh = RULES.action(bh, "Axis Powers", "confirm_command", null)
bh = RULES.action(bh, "Axis Powers", "finish_unit_move", null)
bh = RULES.action(bh, "Axis Powers", "end_move", null)
bh.units.find(us => us.id === "230").grid = "1013"
bh.units.find(us => us.id === "17").grid = "1013"
bh = RULES.action(bh, "Allied Powers", "invasion_hq", "17")
bh = RULES.action(bh, "Allied Powers", "confirm_command", null)
bh = RULES.action(bh, "Allied Powers", "sea_invade", "230")
const vBh = RULES.view(bh, "Allied Powers")
const openCoast = (vBh.actions.sea_assault || []).find(h =>
	!bh.units.some(us => us.grid === h))
ok(!!openCoast, "找到无防守海岸")
bh = RULES.action(bh, "Allied Powers", "sea_assault", openCoast)
bh = RULES.action(bh, "Allied Powers", "finish_unit_move", null)
bh = RULES.action(bh, "Allied Powers", "end_move", null)
ok(!(bh.beachheads || []).some(b => b.hex === openCoast && b.side === "AP"),
	"15.62 非两栖单位登陆不建立滩头")

console.log("== O. 海军霸权与海道 ==")
const nav39 = gameSetup(20261021)
ok(RULES._naval_supremacy(nav39) === "AP", "1939 盟军海军霸权")
ok(RULES._seaway_count(nav39, "AP") === 2, "1939 盟军 Southern+Middle 两条海道，实际=" + RULES._seaway_count(nav39, "AP"))
const nav40 = italyJoined()
ok(RULES._seaway_count(nav40, "AP") === 1, "意大利参战后 Middle Seaway 关闭，实际=" + RULES._seaway_count(nav40, "AP"))

console.log("== P. 政治：战败与征服 ==")
const pol = gameSetup(20261021)
pol.control["1426"] = "AX"
pol.units = pol.units.filter(us =>
	data.units.find(u => u.id === us.id).nation !== "PO")
RULES._run_politics(pol, "Axis Powers")
ok(pol.defeated.波兰 === true, "波兰首都失守且全军覆没 → 战败")
ok(pol.control["1530"] !== "AX", "16.84 投降当阶段控制权不变更")
/* 16.92：同一回合不能征服，须等到下一次（下一个回合的）政治阶段 */
RULES._run_politics(pol, "Axis Powers")
ok(pol.control["1530"] !== "AX", "16.92 同一回合内不能征服")
pol.units.push({ id: "288", grid: "1530", level: 2, moves_left: 2, moved: false, entry: 950 })
pol.turn = (pol.turn || 1) + 1
RULES._run_politics(pol, "Axis Powers")
ok(pol.control["1530"] === "AX", "16.92 下一次政治：波兰领土转归轴心")
ok(pol.nation_status["波兰西部"] === "defeated", "波兰国家状态记为 defeated")

const fra = gameSetup(20261021)
fra.control["1514"] = "AX"
fra.phase = "diplomacy"
fra.active = "Allied Powers"
fra.de_done = { AP: false, AX: false }
fra.de_side = "AP"
/* 20.44/20.46：法国士气崩溃后由盟军提议停战、轴心答复；不再是 DE FA */
ok(!(RULES.view(fra, "Allied Powers").actions.offer_armistice || []).includes("法国"),
	"20.44 未崩溃时不能提议法国停战")
fra.demoralized = { 法国: true }
ok((RULES.view(fra, "Allied Powers").actions.offer_armistice || []).includes("法国"),
	"20.44 法国士气崩溃 → 盟军可提议停战")
RULES.action(fra, "Allied Powers", "offer_armistice", "法国")
ok(fra.armistice && fra.armistice.status === "pending" &&
	fra.active === "Axis Powers", "停战提议待轴心答复")
RULES.action(fra, "Axis Powers", "armistice_accept", null)
ok(fra.defeated.法国 === true, "20.46 接受停战 → 法国战败")
ok(fra.flags.vichy_established === true, "20.46 接受停战 → 维希成立")
ok(fra.control["2416"] === "中立", "20.48 科西嘉转中立（维希）")
ok(!fra.units.some(us => data.units.find(u => u.id === us.id).nation === "FR" &&
	/^\d{4}$/.test(us.grid)), "法国残余部队撤出地图")

console.log("== Q. 士气崩溃 ==")
const it = italyJoined()
for (const h in it.control) {
	const c = data.geography.cells[h]
	if (c && c.nation === "利比亚")
		it.control[h] = "AP"
}
RULES._run_politics(it, "Allied Powers")
ok(it.demoralized && it.demoralized.意大利 === true, "盟军控制利比亚 → 意大利士气崩溃")
const polNoDemo = gameSetup(20261021)
polNoDemo.control[RULES._capitals.get("波兰")] = "AX"
ok(RULES._is_demoralized(polNoDemo, "波兰", "AX") === false,
	"16.71：波兰不属于可士气崩溃国家")
const roNoDemo = gameSetup(20261021)
roNoDemo.control[RULES._capitals.get("罗马尼亚")] = "AP"
ok(RULES._is_demoralized(roNoDemo, "罗马尼亚", "AP") === true,
	"16.71：轴心卫星国罗马尼亚首都失守会士气崩溃")
const noNoDemo = gameSetup(20261021)
noNoDemo.control[RULES._capitals.get("挪威")] = "AP"
ok(RULES._is_demoralized(noNoDemo, "挪威", "AP") === false,
	"16.71：挪威只有 DE NP 才士气崩溃，首都失守不触发")

console.log("== R. 战略目标 ==")
const st = gameSetup(20261021)
const sg = RULES._strategic_state(st)
ok(sg.axisOil === true && sg.axisOre === true, "1939 轴心有油/矿来源")
ok(sg.balkansPacified === false, "1939 巴尔干尚未绥靖")
ok(sg.mareNostro === false, "1939 未达成 Mare Nostro")
ok(sg.sovietOil === true, "苏联保有巴库")
const inc0 = RULES._grand_front_income(st, "AX")
ok(inc0.WF + inc0.EF + inc0.MF + inc0.NF === 38, "AX 月收入 38（名义 68 + Basic −30）")
st.control["0425"] = "AP"
const inc1 = RULES._grand_front_income(st, "AX")
ok(inc1.WF + inc1.EF + inc1.MF + inc1.NF === 28, "失去瑞典铁矿 → 收入 -10")

console.log("== S. HQ 成本修正 ==")
const hqS = gameSetup(20261021)
const hqU = { type: "HQ" }
ok(RULES._hq_cost_extra(hqS, "AX", hqU, false) === 0, "有油时 AX HQ 无额外成本")
for (const h of [ "2229", "2647", "3645" ])
	hqS.control[h] = "AP"
hqS.flags.red_army_reforms = 2
ok(RULES._hq_cost_extra(hqS, "AX", hqU, false) === 5, "无油 → AX HQ +5")
ok(RULES._hq_cost_extra(hqS, "AX", hqU, true) === 10, "无油 → AX HQ cadre +10")
ok(RULES._hq_cost_extra(hqS, "SU", hqU, false) === 5, "巴库失守 → SU HQ +5")

console.log("== T. 红军改革 ==")
const ra39 = gameSetup(20261021)
ok(RULES._hq_cost_extra(ra39, "SU", hqU, false) === 10, "1939 苏军 HQ +10（20/step）")
ok(RULES._hq_cost_extra(ra39, "SU", hqU, true) === 20, "1939 苏军 HQ cadre +20（40）")
const ra40 = atMonth(1940, 3)
ok(RULES._hq_cost_extra(ra40, "SU", hqU, false) === 5, "S1 后苏军 HQ +5（15/step）")
const ra41 = atMonth(1941, 1)
ok(RULES._hq_cost_extra(ra41, "SU", hqU, false) === 0, "S2 后苏军 HQ 无额外（10/step）")

console.log("== U. MF/NF Extreme Costs ==")
const ex = gameSetup(20261021)
const mech = { type: "机步" }
ok(RULES._extreme_mult(ex, "1013") === 1, "西线正常成本")
ok(RULES._extreme_mult(ex, "3532") === 2, "MF 未激活 ×2")
ok(RULES._unit_cost_total(ex, "AP", mech, "1013", false) === 6, "机步 WF 成本 6")
ok(RULES._unit_cost_total(ex, "AP", mech, "3532", false) === 24,
	"机步 MF 未激活成本 24（Extreme ×2 再 ×2，2026-11-04 口径）")
ex.front_active.MF = true
ok(RULES._unit_cost_total(ex, "AP", mech, "3532", false) === 9, "MF 激活后成本 9")

console.log("== V. 国家到达地点 ==")
const arr = italyJoined()
const itT = RULES._rebuild_targets(arr, "AX", { nation: "IT", type: "步兵" })
const brT = RULES._rebuild_targets(arr, "AP", { nation: "BR", type: "步兵" })
const frT = RULES._rebuild_targets(arr, "AP", { nation: "FR", type: "步兵" })
ok(itT.length > 0 && itT.every(h => data.geography.cells[h].nation === "意大利"),
	"意大利只能在意大利城市重建")
ok(brT.includes("1013"), "英军可在伦敦重建")
ok(!brT.includes("1514"), "英军不能在内陆巴黎重建")
ok(frT.includes("1514") && !frT.includes("1013"), "法军只能在法国城市重建")

function ap_de(st, id) {
	RULES.action(st, "Allied Powers", "de_event", id)
	if (st.de_pending)
		RULES.action(st, "Soviet Union", "approve_de", null)
	return st
}

console.log("== W. 外交阶段 ==")
const deWW = gameSetup(20261021)
deWW.date_start = { year: 1939, month: 12 }
deWW.date_idx = 0
deWW.phase = "diplomacy"
deWW.active = "Allied Powers"
deWW.de_done = { AP: false, AX: false }
deWW.de_side = "AP"
const vWW = RULES.view(deWW, "Allied Powers")
ok((vWW.actions.de_event || []).includes("WW"), "1939-12 盟军可选 WW")
ap_de(deWW, "WW")
ok(deWW.flags.winter_war === true, "执行 WW → 冬季战争标志")
const consent = deState()
RULES.action(consent, "Allied Powers", "de_event", "PP")
ok(!!consent.de_pending && consent.active === "Soviet Union" &&
	consent.flags.polish_partition !== true, "盟军 DE 需苏联确认")
RULES.action(consent, "Soviet Union", "approve_de", null)
ok(consent.flags.polish_partition === true && consent.active === "Axis Powers",
	"苏联同意后盟军 DE 生效")
const reject = deState()
RULES.action(reject, "Allied Powers", "de_event", "PP")
RULES.action(reject, "Soviet Union", "reject_de", null)
ok(reject.flags.polish_partition !== true && reject.active === "Axis Powers",
	"苏联否决后盟军 DE 不生效")
const deDS = gameSetup(20261021)
deDS.date_start = { year: 1940, month: 3 }
deDS.date_idx = 0
deDS.phase = "diplomacy"
deDS.active = "Axis Powers"
deDS.de_done = { AP: true, AX: false }
deDS.de_side = "AX"
const vDS = RULES.view(deDS, "Axis Powers")
ok((vDS.actions.de_event || []).includes("DS"), "1940-03 轴心可选 DS")
RULES.action(deDS, "Axis Powers", "de_event", "DS")
ok(deDS.nation_status.丹麦 === "AX", "DS → 丹麦加入轴心")
ok(deDS.front_active.NF === true, "DS → 北线激活")

console.log("== X. 苏联 DE 链 ==")
function deState() {
	const st = gameSetup(20261021)
	st.phase = "diplomacy"
	st.active = "Allied Powers"
	st.de_done = { AP: false, AX: false }
	st.de_side = "AP"
	return st
}
let sd = deState()
ok((RULES.view(sd, "Allied Powers").actions.de_event || []).includes("PP"), "开局可选 PP")
ap_de(sd, "PP")
ok(sd.flags.polish_partition === true && sd.control["1129"] === "SU", "PP 吞并东波兰")
sd = deState()
sd.flags.polish_partition = true
ok((RULES.view(sd, "Allied Powers").actions.de_event || []).includes("CL"), "PP 后可选 CL")
sd = deState()
sd.flags.polish_partition = true
sd.flags.curzon_line = true
ok((RULES.view(sd, "Allied Powers").actions.de_event || []).includes("SM"), "CL 后可选 SM")
/* p.88：SM = Less than or equal to Count（战争年 + 大德国格数），失败可重掷 */
for (let i = 0; i < 40 && sd.flags.soviet_mobilized !== true; i++)
	RULES._apply_de(sd, "AP", "SM")
ok(sd.flags.soviet_mobilized === true && sd.front_active.EF === true,
	"SM 动员并激活东线（≤ Count）")

console.log("== Y. 轴心 DE ==")
function axDeState() {
	const st = gameSetup(20261021)
	st.date_start = { year: 1940, month: 8 }
	st.date_idx = 0
	RULES._apply_timed_events(st)
	st.phase = "diplomacy"
	st.active = "Axis Powers"
	st.de_done = { AP: true, AX: false }
	st.de_side = "AX"
	return st
}
let ax = axDeState()
ok((RULES.view(ax, "Axis Powers").actions.de_event || []).includes("RX"), "1940-08 可选 RX")
/* p.91：RX = 1–2，失败累计使下次骰值 −1（失败可重掷） */
for (let i = 0; i < 40 && ax.nation_status.罗马尼亚 !== "AX"; i++)
	RULES._apply_de(ax, "AX", "RX")
ok(ax.nation_status.罗马尼亚 === "AX", "RX → 罗马尼亚加入轴心（1–2）")
ax = axDeState()
ax.flags.rumania_ceded = true
ax.flags.vienna_award = true
ax.flags.rumania_axis = true
ok((RULES.view(ax, "Axis Powers").actions.de_event || []).includes("HX"), "维也纳裁决后可选 HX")
ax = RULES.action(ax, "Axis Powers", "de_event", "HX")
ok(ax.nation_status.匈牙利 === "AX", "HX → 匈牙利加入轴心")

console.log("== Z. 起义 ==")
const rev = gameSetup(20261021)
rev.exploited = { "南斯拉夫": true }
rev.control["2225"] = "AP"
RULES._run_politics(rev, "Allied Powers")
const tito = rev.units.find(us => us.id === "267")
ok(!!tito && /^\d{4}$/.test(tito.grid), "南斯拉夫起义 → 铁托游击队上场")
ok(rev.revolted["南斯拉夫"] === true, "起义状态记录")
ok(tito && tito.level === 1, "16.732 铁托以 1 cv 出现（第二战场前），实际=" + (tito && tito.level))
ok(tito && ((data.geography.cells[tito.grid] || {}).terrain || []).indexOf("山地") !== -1,
	"16.732 铁托只出现在南斯拉夫山地格")
ok(tito && tito.volunteer && tito.volunteer.home === true,
	"16.73 抵抗军只限本土活动")
const occ = gameSetup(20261021)
occ.control["1514"] = "AX"
occ.phase = "diplomacy"
occ.active = "Allied Powers"
occ.de_done = { AP: false, AX: false }
occ.de_side = "AP"
occ.demoralized = { 法国: true }
RULES.action(occ, "Allied Powers", "offer_armistice", "法国")
RULES.action(occ, "Axis Powers", "armistice_accept", null)
ok(!occ.units.some(us => us.id === "268" && isOnMap(us)),
	"16.72 停战 ≠ 16.84 投降：法国停战不触发倒戈")
ok(occ.exploited_pending && occ.exploited_pending["法国"] != null,
	"16.73 法国停战 → 进入 Exploitation 候选（需满一个冬季）")
ok(!(occ.exploited && occ.exploited["法国"]),
	"16.73 击败当月尚未 exploited")

console.log("== Z2. 16.84 倒戈 / 2.36 志愿军 ==")
/* 16.84：法国投降 → 1 个本国单位倒戈为 1 cv 志愿军（Maquis），其余本国单位消灭 */
const defFr = gameSetup(20261021)
RULES._surrender_nation(defFr, "法国", "AX", " 测试")
const maquis = defFr.units.find(us => us.id === "268")
ok(!!maquis && isOnMap(maquis), "16.84 法国倒戈 → 法国起义军上场")
ok(maquis && maquis.level === 1, "16.84 倒戈志愿军为 1 cv，实际=" + (maquis && maquis.level))
ok(maquis && maquis.volunteer && maquis.volunteer.nation === "法国" &&
	maquis.volunteer.home === "adjacent", "16.84 志愿军标记：限本国本土及相邻格")
ok(defFr.units.filter(us => isOnMap(us) && nationOf(us.id) === "FR").length === 0,
	"16.84 其余法国本土单位全部消灭")
ok(defFr.units.some(us => us.id === "268") &&
	(defFr.log || []).some(l => String(l).includes("16.84 倒戈")),
	"16.84 倒戈写入战报")

/* 16.84：无单位可倒戈 → 记入「下次生产于首都建造」 */
const defNw = gameSetup(20261021)
RULES._surrender_nation(defNw, "挪威", "AX", " 测试")
ok(defNw.volunteer_build && defNw.volunteer_build["挪威"] === "135",
	"16.84 无单位可倒戈 → 志愿军可在下次生产于首都建造")

/* 16.84：有挪威单位时，倒戈为 1 cv 挪威卫戍（志愿军算子不被清除） */
const nwHex = Object.keys(data.geography.cells)
	.find(h => data.geography.cells[h].nation === "挪威")
const defNw2 = gameSetup(20261021)
defNw2.units.push({ id: "135", grid: nwHex, level: 2, entry: 999 })
RULES._surrender_nation(defNw2, "挪威", "AX", " 测试")
const nwVol = defNw2.units.find(us => us.id === "135")
ok(!!nwVol && nwVol.grid === nwHex && nwVol.level === 1 && !!nwVol.volunteer,
	"16.84 挪威卫戍倒戈 → 1 cv 志愿军留在原格")

/* 16.84 侧栏：维希志愿军（FF2 山地军）在下次生产到达阿尔及尔 */
const defVf = gameSetup(20261021)
RULES._surrender_nation(defVf, "维希", "AX", " 测试")
ok(defVf.volunteer_pending && defVf.volunteer_pending["维希"],
	"16.84 维希倒戈 → 志愿军进入下次生产阶段队列")
ok(!defVf.units.some(us => us.id === "409" && isOnMap(us)),
	"16.84 维希志愿军不在投降当回合出现")
RULES._arrive_pending_volunteers(defVf)
const ff2 = defVf.units.find(us => us.id === "409")
ok(!!ff2 && ff2.grid === "3010", "16.84 维希志愿军下次生产到达阿尔及尔")
ok(ff2 && ff2.level === 1 && !!ff2.volunteer, "16.84 维希志愿军 1 cv 且带志愿军标记")
ok(isOnMap(ff2) && nationOf("409") === "FF" &&
	(data.nations_by_code.FF || {}).side === "AP",
	"2.36 FF2 山地军属盟军一侧（伦敦补给网络）")

/* 2.36：意大利倒戈 → Friuli（复用 266「意大利志愿军」，1 cv）
 * 1939 初设意大利尚未参战（无算子在场），此处手工放 1 个 IT 单位。 */
const defIt = gameSetup(20261021)
const itHex = Object.keys(data.geography.cells)
	.find(h => data.geography.cells[h].nation === "意大利")
defIt.units.push({ id: "51", grid: itHex, level: 1, entry: 999 })
RULES._surrender_nation(defIt, "意大利", "AP", " 测试")
const friuli = defIt.units.find(us => us.id === "266")
ok(!!friuli && isOnMap(friuli), "2.36 意大利倒戈 → 弗留利志愿军上场")
ok(friuli && friuli.level === 1 && !!friuli.volunteer,
	"2.36 弗留利志愿军 1 cv 且带志愿军标记")

/* 16.84 注：无单位可倒戈 → 下次生产在首都建造志愿军（按既有重建价格） */
const vbSt = gameSetup(20261021)
vbSt.phase = "production"
vbSt.active = "Allied Powers"
vbSt.turn_side = "Allied Powers"
vbSt.pp.AP = 300
vbSt.control["0320"] = "AP"
vbSt.volunteer_build = { "挪威": "135" }
const vbView = RULES.view(vbSt, "Allied Powers")
ok((vbView.actions.build_volunteer || []).includes("135"),
	"16.84 首都建造志愿军的入口出现")
const vbUnitDef = data.units.find(u => u.id === "135")
const vbCost = RULES._unit_cost_total(vbSt, "AP", vbUnitDef, "0320", true)
const vbPp = vbSt.pp.AP
const vbAfter = RULES.action(vbSt, "Allied Powers", "build_volunteer", "135")
const vbNew = vbAfter.units.find(us => us.id === "135")
ok(!!vbNew && vbNew.grid === "0320", "16.84 志愿军在挪威首都奥斯陆建造")
ok(vbAfter.pp.AP === vbPp - vbCost,
	"16.84 建造按既有重建价格扣 PP（" + vbCost + "）")
ok(vbAfter.volunteer_build && !vbAfter.volunteer_build["挪威"],
	"16.84 建造后清除待建造记录")

/* 16.84/16.73：志愿军限本土（16.84 可含相邻格） */
const volFr = { volunteer: { nation: "法国", home: "adjacent" } }
const frHome = Object.keys(data.geography.cells)
	.find(h => data.geography.cells[h].nation === "法国北部")
ok(RULES._volunteer_may_enter(null, volFr, frHome) === true,
	"16.84 志愿军可在本国本土活动")
ok(RULES._volunteer_may_enter(null, volFr, "1321") === false,
	"16.84 志愿军不能进入德国本土")
ok(RULES._volunteer_may_enter(null, {}, "1321") === true,
	"普通单位不受志愿军活动范围限制")
const volTito = { volunteer: { nation: "南斯拉夫", home: true } }
const yuHome = Object.keys(data.geography.cells)
	.find(h => data.geography.cells[h].nation === "南斯拉夫")
const yuNeighbor = Object.keys(data.geography.cells).find(h => {
	const c = data.geography.cells[h]
	return c.nation && c.nation !== "南斯拉夫" &&
		(data.neighbors[h] || []).includes(yuHome)
})
ok(yuNeighbor ? RULES._volunteer_may_enter(null, volTito, yuNeighbor) === false : true,
	"16.73 起义军只限本土（不含相邻外国格）")

console.log("== Z3. 16.732 铁托特权 ==")
const yuHexes = Object.keys(data.geography.cells)
	.filter(h => data.geography.cells[h].nation === "南斯拉夫")
const yuMtn = yuHexes.find(h => (data.geography.cells[h].terrain || []).includes("山地"))
const yuMtn2 = yuHexes.find(h => h !== yuMtn &&
	(data.geography.cells[h].terrain || []).includes("山地"))
const yuFlat = yuHexes.find(h => !(data.geography.cells[h].terrain || []).includes("山地"))

/* • 免疫断补损耗：断补仍标记 out_of_supply（无 ZOC / 不能建造），但不掉兵力 */
const tSup = gameSetup(20261021)
tSup.units.push({ id: "267", grid: yuMtn, level: 2, entry: 999,
	volunteer: { nation: "南斯拉夫", home: true } })
tSup.turn_side = "Axis Powers"
tSup.active = "Axis Powers"
tSup.out_of_supply = {}
tSup.supply_hit = {}
RULES._resolve_supply(tSup)
const tSupU = tSup.units.find(us => us.id === "267")
ok(tSup.out_of_supply["267"] === true,
	"16.732 铁托断补时仍标记断补（故无 ZOC、不能建造）")
ok(tSupU.level === 2, "16.732 铁托免疫断补损耗，兵力保持 2，实际=" + tSupU.level)

/* • 可退入南斯拉夫境内无单位山地格（无视轴心 ZOC） */
const tRet = gameSetup(20261021)
const tUnit = { id: "267", grid: yuMtn, level: 1, entry: 1,
	volunteer: { nation: "南斯拉夫", home: true } }
tRet.units.push(tUnit)
tRet.control[yuMtn2] = "AX"
ok(RULES._tito_mountain_retreat(tRet, tUnit, yuMtn2) === true,
	"16.732 铁托可退入轴心控制但无单位的山地格（无视 ZOC）")
ok(RULES._tito_mountain_retreat(tRet, tUnit, yuFlat) === false,
	"16.732 铁托不能按此特权退入非山地格")
ok(RULES._tito_mountain_retreat(tRet, { id: "152" }, yuMtn2) === false,
	"16.732 该特权只属于铁托")
tRet.units.push({ id: "152", grid: yuMtn2, level: 1, entry: 2 })
ok(RULES._tito_mountain_retreat(tRet, tUnit, yuMtn2) === false,
	"16.732 山地格有单位时不能退入")

/* • 免疫追击火力 */
const tPur = gameSetup(20261021)
const gePursuer = data.units.find(u => u.nation === "GE" && u.type === "步兵" &&
	u.level_max >= 2)
tPur.units = [
	{ id: "267", grid: yuMtn, level: 2, entry: 1,
		volunteer: { nation: "南斯拉夫", home: true } },
	{ id: gePursuer.id, grid: yuMtn, level: 3, entry: 2 },
]
tPur.retreats = { [yuMtn]: true }
tPur.retreat_pairs = { "267": yuMtn }
tPur.active = "Axis Powers"
RULES.resolve_pursuit(tPur)
const tPurU = tPur.units.find(us => us.id === "267")
ok(tPurU.level === 2, "16.732 铁托免疫追击火力，兵力保持 2，实际=" + tPurU.level)
ok(!tPur.retreats[yuMtn], "追击结算后清除撤退标记")

/* • 自愿解散 → 3 个月后开始的季节复出 */
const tDis = gameSetup(20261021)
tDis.units.push({ id: "267", grid: yuMtn, level: 1, entry: 999,
	volunteer: { nation: "南斯拉夫", home: true } })
tDis.phase = "production"
tDis.active = "Allied Powers"
tDis.turn_side = "Allied Powers"
const tDis2 = RULES.action(tDis, "Allied Powers", "disband_unit", "267")
const tDisU = tDis2.units.find(us => us.id === "267")
ok(!isOnMap(tDisU), "16.732 铁托自愿解散后离场")
ok(tDis2.tito_return && tDis2.tito_return.due === 1939 * 12 + 11,
	"16.732 记录复出季节：1939-09 解散 → 1939-12（3 个月后）")
tDis2.date_start = { year: 1939, month: 12 }
tDis2.date_idx = 0
RULES._maybe_return_tito(tDis2)
const tBack = tDis2.units.find(us => us.id === "267")
ok(!!tBack && isOnMap(tBack), "16.732 铁托在 1939-12 季节复出")
ok(tBack && tBack.level === 1, "16.732 复出时仍为 1 cv")
ok(tBack && ((data.geography.cells[tBack.grid] || {}).terrain || []).includes("山地"),
	"16.732 复出仍在南斯拉夫山地格")

console.log("== Z4. 16.731 起义细节 ==")
/* Maqui 不出现在维希领土（16.731 表注：Can appear in Occupied France [not Vichy]） */
const mqSt = gameSetup(20261021)
mqSt.flags = mqSt.flags || {}
mqSt.flags.vichy_created = true
const mqOk = RULES._place_volunteer(mqSt, "法国", "268")
const mqU = mqSt.units.find(us => us.id === "268")
const VICHY_REGIONS = [ "法国南部", "科西嘉岛", "摩洛哥", "阿尔及利亚", "突尼斯" ]
ok(mqOk && mqU && VICHY_REGIONS.indexOf((data.geography.cells[mqU.grid] || {}).nation) === -1,
	"16.731 Maqui 不出现在维希领土（只在占领区法国）")

/* 掷骰分母 = 己控 hex 数 + 己控 Area 数 */
const cntSt = gameSetup(20261021)
const areasView = RULES.view(cntSt, "Allied Powers").areas || {}
const frArea = Object.keys(areasView).find(n => areasView[n].nation === "FR")
ok(!!frArea, "地图外 Area 中存在 FR 属 Area（" + frArea + "）")
cntSt.areas = { ...(cntSt.areas || {}), [frArea]: "AX" }
const cntBase = RULES._revolt_control_count(cntSt, "法国")
cntSt.areas[frArea] = "AP"
ok(RULES._revolt_control_count(cntSt, "法国") === cntBase + 1,
	"16.731 己控 FR Area 计入起义掷骰分母")

/* 轴心背叛维希 → 法国可随时起义（不需 Exploited 或己控 hex） */
const betSt = gameSetup(20261021)
betSt.flags = betSt.flags || {}
betSt.flags.vichy_created = true
betSt.flags.vichy_betrayed = true
betSt.phase = "diplomacy"
betSt.active = "Axis Powers"
RULES._run_politics(betSt, "Allied Powers")
ok(!!betSt.units.find(us => us.id === "268" && isOnMap(us)),
	"16.731 轴心背叛维希 → 法国立即起义（无需 Exploited）")
ok(betSt.revolted && betSt.revolted["法国"] === true, "16.731 起义状态记录")

console.log("== Z5. 15.3/15.32 海运 ==")
function seaState() {
	const st = gameSetup(20261021)
	st.phase = "movement"
	st.active = "Allied Powers"
	st.turn_side = "Allied Powers"
	const hq = st.units.find(us => us.id === "17")
	hq.grid = "1013"
	st.hq_orders = { "17": { kind: "activate", lv: 3 } }
	hq.shq_cmd_left = 4
	return st
}
function pickMover(st, n) {
	const list = st.units.filter(us => isOnMap(us) &&
		nationOf(us.id) === "BR" && !us.moved)
	const out = []
	for (const us of list) {
		const u = data.units.find(x => x.id === us.id)
		if (u.type === "HQ" || u.type === "SHQ" || u.type === "THQ")
			continue
		out.push(us)
		if (out.length >= (n || 1))
			break
	}
	return out
}
let seaSt = seaState()
const movers = pickMover(seaSt, 3)
const m1 = movers[0]
m1.grid = "1013"
m1.level = 1
m1.moved = false
m1.moved_steps = 0
m1.moves_left = 2
let ss1 = RULES.action(seaSt, "Allied Powers", "sea_transport", m1.id)
ok(!!ss1.sea_transport && ss1.sea_transport.hq === "17",
	"15.3 海运由已激活 SHQ 下令（记录下令 HQ）")
const ss1v = RULES.view(ss1, "Allied Powers")
ok((ss1v.actions.sea_move || []).includes("1014"),
	"15.3 同海区的友方港口列为海运目标")
ok(ss1v.sea_move_cost && ss1v.sea_move_cost["1014"] === 1,
	"15.31 同海区 = 1 次 Sea Move")
let ss2 = RULES.action(ss1, "Allied Powers", "sea_move", "1014")
const m1b = ss2.units.find(us => us.id === m1.id)
ok(m1b.grid === "1014", "15.3 海运到达目标港口")
ok(ss2.units.find(us => us.id === "17").shq_cmd_left === 3,
	"15.31 海运消耗 1 点高级指挥（4→3）")
ok(ss2.port_used["1013"] === 1 && ss2.port_used["1014"] === 1,
	"15.32 出发港与目标港各占 1 容量（进出都算）")
ok(m1b.moved === true && m1b.moves_left === 0,
	"15.3 海运后本阶段不能再普通移动/铁路")

/* 15.32：伊普斯威奇是小港（容量 1），第二个单位不能再进入 */
const m2 = movers[1]
m2.grid = "1013"
m2.level = 1
m2.moved = false
m2.moved_steps = 0
m2.moves_left = 2
const cap1 = RULES.action(ss2, "Allied Powers", "sea_transport", m2.id)
let capErr = null
try {
	RULES.action(cap1, "Allied Powers", "sea_move", "1014")
} catch (e) {
	capErr = e.message
}
ok(!!capErr && /容量/.test(capErr), "15.32 小港容量已满时拒绝再进入")

/* 15.3：只有「移动前已在港口、尚未移动」的单位能海运 */
const m3 = movers[2]
m3.grid = "1013"
m3.moved = false
m3.moved_steps = 1
m3.moves_left = 1
let moveErr = null
try {
	RULES.action(ss2, "Allied Powers", "sea_transport", m3.id)
} catch (e) {
	moveErr = e.message
}
const inland = Object.keys(data.geography.cells).find(h =>
	data.geography.cells[h].nation === "英国" &&
	(data.geography.cells[h].terrain || []).indexOf("大港口") === -1 &&
	(data.geography.cells[h].terrain || []).indexOf("小港口") === -1)
const m4 = movers[0]
m4.grid = inland
m4.moved = false
m4.moved_steps = 0
m4.moves_left = 2
let landErr = null
try {
	RULES.action(ss2, "Allied Powers", "sea_transport", m4.id)
} catch (e) {
	landErr = e.message
}
ok(!!moveErr && /15\.3/.test(moveErr), "15.3 已移动的单位不能海运")
ok(!!landErr && /15\.3/.test(landErr), "15.3 不在港口的单位不能海运")

console.log("== Z6. 15.1/15.2 海军基地控制 ==")
const sbSt = gameSetup(20261021)
sbSt.control["1013"] = "AX"
sbSt.control["1014"] = "AP"
sbSt.control["1113"] = "AP"
sbSt.control["1214"] = "AP"
ok(RULES._sea_control_now(sbSt, "北海") === "AX",
	"15.2 北海由海军基地（伦敦）归属决定：伦敦失守 → 北海归轴心")
sbSt.control["1013"] = "AP"
sbSt.control["1014"] = "AX"
ok(RULES._sea_control_now(sbSt, "北海") === "AP",
	"15.2 基地在盟军手中即控制北海（其他港口归属不影响）")
ok(RULES._sea_control_now(sbSt, "大西洋") === "AP", "15.1 大西洋固定盟军控制")

/* 15.81：南向海道改用卡拉奇 Area 控制判定（旧判定用不存在的格 3843） */
const swSt = gameSetup(20261021)
swSt.areas = swSt.areas || {}
swSt.areas["卡拉奇"] = "AX"
const swAx = RULES._seaway_count(swSt, "AP")
swSt.areas["卡拉奇"] = "AP"
const swAp = RULES._seaway_count(swSt, "AP")
ok(swAp === swAx + 1, "15.81 卡拉奇被轴心控制 → 南向海道关闭")

console.log("== Z7. 15.1 地图外海区与基地 ==")
const offSea = gameSetup(20261021)
offSea.areas = offSea.areas || {}
offSea.areas["亚丁湾"] = "AX"
ok(RULES._sea_control_now(offSea, "红海") === "AX",
	"15.1 红海基地是地图外 Area 亚丁湾（轴心控制 → 红海归轴心）")
offSea.areas["特隆赫姆"] = "AX"
/* 挪威 1939 为中立国，其中立基地不控制海区；先让其参战再验证 Area 基地判定 */
offSea.nation_status["挪威"] = "AX"
ok(RULES._sea_control_now(offSea, "挪威海") === "AX",
	"15.1 挪威海基地是地图外 Area 特隆赫姆")
ok(RULES._sea_areas["挪威海"] && RULES._sea_areas["挪威海"].next.has("挪威沿岸"),
	"15.1 挪威海与挪威沿岸相邻（规则层可用，地图无格）")
ok(RULES._sea_areas["白海"] && RULES._sea_areas["白海"].next.size === 1 &&
	RULES._sea_areas["白海"].next.has("巴伦支海"), "15.1 白海只与巴伦支海相邻")
ok(RULES._sea_areas["印度洋"] && RULES._sea_areas["印度洋"].next.has("红海") &&
	RULES._sea_areas["印度洋"].next.has("大西洋") &&
	RULES._sea_areas["印度洋"].next.has("波斯湾"), "15.1 印度洋与红海/大西洋/波斯湾相邻")
ok(RULES._is_port_hex("0511") === true, "地图数据修正：0511 格拉斯哥为大港口")
ok(!(RULES._sea_areas["北海"].ports.has("0511")),
	"地图数据修正：0511 不再计入北海港口（属北大西洋/爱尔兰海）")

console.log("== Z8. 15.12 海峡 ==")
const stG = gameSetup(20261021)
ok(RULES._strait_blocked(stG, "大西洋", "阿尔沃兰海", "AP") === false,
	"15.12 直布罗陀未被敌方控制时通行")
stG.control["2804"] = "AX"
ok(RULES._strait_blocked(stG, "大西洋", "阿尔沃兰海", "AP") === true,
	"15.12 直布罗陀被敌控 → 大西洋↔阿尔沃兰海 封锁")
ok(RULES._strait_blocked(stG, "阿尔沃兰海", "大西洋", "AX") === false,
	"15.12 海峡对控制方自身通行")
const stD = gameSetup(20261021)
ok(RULES._strait_blocked(stD, "北海", "斯卡格拉克", "AP") === false,
	"15.12 中立控制的海峡可通行")
stD.control["0919"] = "AX"
ok(RULES._strait_blocked(stD, "北海", "斯卡格拉克", "AP") === true,
	"15.12 丹麦海峡被轴心 command → 北海↔斯卡格拉克 封锁")
const stP = gameSetup(20261021)
stP.control["2804"] = "AX"
stP.control["3635"] = "AX"
stP.areas = stP.areas || {}
stP.areas["卡拉奇"] = "AX"
ok(RULES._sea_path_raw(stP, "1013", "3532", "AP", false, false,
	new Set([ "印度洋" ])) === null,
	"15.12 直布罗陀+苏伊士封锁后 伦敦—亚历山大 无海路")

console.log("== Z9. 15.11 海权限制 ==")
const limSt = gameSetup(20261021)
ok(RULES._sea_basin("马尔马拉海") === "黑海海盆", "12.5 马尔马拉海归黑海海盆")
ok(RULES._sea_basin("里海北部") === "里海海盆", "12.5 里海自成一海盆")
ok(RULES._sea_side_allowed(limSt, "SU", "里海北部") === true, "15.11 苏联可用里海海权")
ok(RULES._sea_side_allowed(limSt, "AX", "里海北部") === false, "15.11 轴心不得使用里海")
ok(RULES._sea_side_allowed(limSt, "SU", "黑海西部") === true, "15.11 苏联可用黑海海权")
ok(RULES._sea_side_allowed(limSt, "AP", "黑海西部") === false, "15.11 盟军不得使用黑海")
ok(RULES._sea_side_allowed(limSt, "SU", "中部地中海") === false,
	"15.11 土耳其未加入盟军时苏联不得进入地中海")
limSt.nation_status["土耳其"] = "AP"
ok(RULES._sea_side_allowed(limSt, "SU", "中部地中海") === true,
	"15.11 土耳其属盟军后苏联可用地中海海权")
/* 新增两条海峡格边（1.371 陆上穿越） */
const stEdges = (data.geography.edgeTerrains.edges || {})
const stIdx = (data.geography.edgeTerrains.names || []).indexOf("海峡")
ok((stEdges["0523_0624"] || []).includes(stIdx + 1), "1.371 0523_0624 标为海峡")
ok((stEdges["0719_0819"] || []).includes(stIdx + 1), "1.371 0719_0819 标为海峡")
/* 15.1 侧栏：绕好望角必须经南非停靠，不允许连续通过 */
ok(RULES._cape_passage_blocked("大西洋", "印度洋") === true &&
	RULES._cape_passage_blocked("印度洋", "大西洋") === true,
	"15.1 大西洋↔印度洋 不能连续通过（须经南非停靠）")
ok(RULES._cape_passage_blocked("红海", "印度洋") === false,
	"15.1 红海↔印度洋 可通行")

console.log("== Z10. 5.7x/21.431 战线指挥 ==")
const cmdSt = gameSetup(20261021)
ok(RULES._command_front_of_grid("0317") === "NFW", "21.4 挪威地图内格 = 西部 NF")
ok(RULES._command_front_of_grid("AREA:特隆赫姆") === "NFW",
	"21.4 挪威地图外 Area = 西部 NF")
ok(RULES._command_front_of_grid("0327") === "EF", "21.4 芬兰地图内格 = EF")
ok(RULES._command_front_of_grid("AREA:约恩苏") === "NFE",
	"21.4 芬兰地图外 Area = 东部 NF")
ok(RULES._command_front_of_grid("1031") === "EF", "苏联格 = EF")
const hq25 = cmdSt.units.find(us => us.id === "25")
const hq26 = cmdSt.units.find(us => us.id === "26")
const hq8 = cmdSt.units.find(us => us.id === "8")
const hq18 = cmdSt.units.find(us => us.id === "18")
ok(RULES._shq_can_command_front(cmdSt, hq25, "NFW") === true &&
	RULES._shq_can_command_front(cmdSt, hq25, "EF") === false,
	"5.72 OKW 可指挥西部 NF，不能指挥 EF")
ok(RULES._shq_can_command_front(cmdSt, hq26, "NFE") === true &&
	RULES._shq_can_command_front(cmdSt, hq26, "MF") === false,
	"21.431 OKH 可指挥东部 NF，不能指挥 MF")
ok(RULES._shq_can_command_front(cmdSt, hq8, "NFW") === true &&
	RULES._shq_can_command_front(cmdSt, hq8, "NFE") === true,
	"21.431 STAVKA 任意位置可指挥整个 NF")
ok(RULES._shq_can_command_front(cmdSt, hq18, "MF") === true &&
	RULES._shq_can_command_front(cmdSt, hq18, "WF") === false,
	"5.8 中东司令部 THQ 只能指挥 MF")

/* 半效成本：OKW 从 WF 指挥西部 NF = 2 点；指挥 EF = 不可（99） */
const costSt = gameSetup(20261021)
const axU = costSt.units.find(us => us.id === "24") ||
	costSt.units.find(us => sideOf(us.id) === "AX")
costSt.shq_advance = { shq: "25", unit: null, mode: "move" }
axU.grid = "0317"
ok(RULES._shq_move_cost(costSt, axU) === 2, "5.721 OKW 从 WF 指挥西部 NF 半效（2 点）")
axU.grid = "1031"
ok(RULES._shq_move_cost(costSt, axU) === 99, "5.72 OKW 不能指挥 EF（99）")

/* 5.723 Flex：Berlin 仅在 EF 未激活、Warsaw 仅在已激活；Leningrad 只对 OKH */
const flexSt = gameSetup(20261021)
flexSt.front_active = { EF: false }
ok(JSON.stringify(RULES._flex_pair_for(flexSt, { id: "26", grid: "1321" })) ===
	JSON.stringify([ "WF", "EF" ]), "5.723 EF 未激活：柏林为 Flex 点")
ok(RULES._flex_pair_for(flexSt, { id: "26", grid: "1426" }) === null,
	"5.723 EF 未激活：华沙不是 Flex 点")
flexSt.front_active = { EF: true }
ok(RULES._flex_pair_for(flexSt, { id: "26", grid: "1321" }) === null,
	"5.723 EF 激活后柏林不再是 Flex 点")
ok(JSON.stringify(RULES._flex_pair_for(flexSt, { id: "26", grid: "1426" })) ===
	JSON.stringify([ "WF", "EF" ]), "5.723 EF 激活后华沙成为 Flex 点")
ok(JSON.stringify(RULES._flex_pair_for(flexSt, { id: "26", grid: "0532" })) ===
	JSON.stringify([ "EF", "NFE" ]), "21.431 列宁格勒对 OKH 为 Flex（EF/东部 NF）")
ok(RULES._flex_pair_for(flexSt, { id: "25", grid: "0532" }) === null,
	"21.431 列宁格勒只对 OKH 生效")

/* 6.72：同一次铁路运输跨过战线后，之后每段 Rail Move 最多 5 格 */
const railCap = gameSetup(20261021)
for (const h of railCap.playable)
	railCap.control[h] = "AX"
railCap.shq_advance = { shq: "25", unit: null, mode: "rail" }
const dCap = RULES._rail_moves_detail(railCap, "AX", "1321", 0)
railCap.shq_advance = null
const dFree = RULES._rail_moves_detail(railCap, "AX", "1321", 0)
const capT = dCap.get("0530")
const freeT = dFree.get("0530")
ok(!!capT && !!freeT && capT.steps === freeT.steps && capT.steps >= 16,
	"6.72 长距离跨线目标样本存在（" + (capT && capT.steps) + " 格）")
ok(capT && freeT && capT.moves === 3 && freeT.moves === 2,
	"6.72 跨线后每段 5 格：16 格跨线运输需 3 段（无 HQ 时 2 段）")

console.log("== Z11. 21.46/21.462 NF 生产 ==")
const nfSt = gameSetup(20261021)
nfSt.control["0320"] = "AX"
ok(RULES._extreme_mult(nfSt, "0317", { nation: "GE" }) === 1.5,
	"21.462 NF 单位按 Extreme Cost（1.5×）")
ok(RULES._extreme_mult(nfSt, "0317", { nation: "NW" }) === 1,
	"21.462 Scandinavian 单位免 Extreme Cost（挪威实际代码 NW）")
const geNF = data.units.find(u => u.id === "309")
ok(RULES._is_nf_unit(geNF) === true, "21.462 北线身份单位判定为 NF 单位")
const arrNf = RULES._reinf_deploy_targets(nfSt, "AX", geNF)
ok(arrNf.length === 1 && arrNf[0] === "0320",
	"21.462 轴心 NF 增援只能到达 Oslo，实际=" + JSON.stringify(arrNf))
nfSt.nation_status["瑞典"] = "AX"
nfSt.control["0425"] = "AX"
const arrNf2 = RULES._reinf_deploy_targets(nfSt, "AX", geNF)
ok(arrNf2.indexOf("0425") !== -1, "21.462 瑞典属轴心后也可到达 Stockholm")

console.log("== Z12. 15.71/15.72 海运拦截 ==")
const itSt = gameSetup(20261021)
ok(RULES._sea_interdict_value(itSt, "北海") === 2, "15.71 北海拦截值 = 2")
ok(RULES._sea_interdict_value(itSt, "大西洋") === 3, "15.71 大西洋拦截值 = 3")
ok(RULES._sea_interdict_value(itSt, "里海北部") === 2, "15.71 里海拦截值 = 2")

/* 敌方控制英吉利海峡（基地朴茨茅斯）→ 海运仍可走，但进入待结算队列 */
itSt.phase = "movement"
itSt.active = "Allied Powers"
itSt.turn_side = "Allied Powers"
const itHq = itSt.units.find(us => us.id === "17")
itHq.grid = "1013"
itSt.hq_orders = { "17": { kind: "activate", lv: 3 } }
itHq.shq_cmd_left = 4
const itU = itSt.units.find(us => isOnMap(us) &&
	nationOf(us.id) === "BR" &&
	[ "HQ", "SHQ", "THQ" ].indexOf((data.units.find(x => x.id === us.id) || {}).type) === -1)
itU.grid = "1013"
itU.level = 2
itU.moved = false
itU.moved_steps = 0
itSt.control["1111"] = "AX"
itSt.control["1113"] = "AP"
const itS1 = RULES.action(itSt, "Allied Powers", "sea_transport", itU.id)
const itS2 = RULES.action(itS1, "Allied Powers", "sea_move", "1113")
const itMoved = itS2.units.find(us => us.id === itU.id)
ok(itMoved.grid === "1113", "15.3 海运可穿越敌方控制海区（有被拦截风险）")
ok((itS2.pending_interdict || []).length === 1, "15.72 拦截不在移动时立即结算，进入待结算队列")
ok(itMoved.level === 2, "15.72 移动当下不扣兵力")
const itS3 = RULES.action(itS2, "Allied Powers", "finish_unit_move", null)
ok((itS3.pending_interdict || []).length === 0, "15.72 移动阶段结束后统一结算")
const itS4 = JSON.parse(JSON.stringify(itS3))
itS4.pending_interdict = [{
	unit: itU.id, from: "1013", to: "1113", path: [ "英吉利海峡" ], side: "AP",
}]
RULES._resolve_pending_interdict(itS4)
ok((itS4.log || []).some(l => String(l).includes("英吉利海峡 拦截（值 2")),
	"15.72 按海区拦截值掷 2 个骰")

console.log("== Z13. 15.73 双向 Sea Lane ==")
const supSt = gameSetup(20261021)
supSt.control["0317"] = "AX"
const axNet = new Set([ "1019" ])   /* 汉堡：北海港口，作为己方铁路终点 */
const axLane = RULES._sea_lane_to_rail(supSt, "AX", "0317", axNet)
ok(Array.isArray(axLane) && axLane.includes("北海"),
	"15.73 轴心挪威港口可经北海形成 Sea Lane（双向）")
ok(Array.isArray(axLane) && axLane[0] === "挪威沿岸",
	"15.73 Sea Lane 从出发港所在海区开始")
/* 敌方海峡封锁线路：直布罗陀给轴心后，阿尔及尔→伦敦的 Sea Lane 不走阿尔沃兰海 */
const laneSt = gameSetup(20261021)
laneSt.control["2804"] = "AX"
const apLane = RULES._sea_lane_to_rail(laneSt, "AP", "3010",
	new Set([ "1013" ]))
ok(apLane === null || !apLane.includes("阿尔沃兰海"),
	"15.73 敌控直布罗陀时 Sea Lane 绕开阿尔沃兰海，实际=" + JSON.stringify(apLane))

console.log("== Z14. 15.52/15.53/15.56 登陆细则 ==")
function invasionState() {
	const st = gameSetup(20261021)
	st.phase = "movement"
	st.active = "Allied Powers"
	st.turn_side = "Allied Powers"
	st.bh_ready = { AP: 2 }
	const hq = st.units.find(us => us.id === "17")
	hq.grid = "1013"
	st.hq_orders = { "17": { kind: "invasion", lv: 3, shq: true } }
	hq.shq_cmd_left = 4
	return st
}
function catchErr(fn) {
	try {
		fn()
		return null
	} catch (e) {
		return e.message
	}
}
const invSt = invasionState()
invSt.control["1214"] = "AX"
invSt.units.push({ id: "288", grid: "1214", level: 2, entry: 900 })   // GE 防守
invSt.units.push({ id: "275", grid: "1013", level: 2, entry: 901, moves_left: 3 })   // US 装甲
const armorErr = catchErr(() => {
	const a = RULES.action(invSt, "Allied Powers", "sea_invade", "275")
	RULES.action(a, "Allied Powers", "sea_assault", "1214")
})
ok(!!armorErr && /15\.53/.test(armorErr),
	"15.53 装甲不能登陆突击（有防守格），实际=" + armorErr)

const inv2 = invasionState()
inv2.control["1214"] = "AX"
inv2.units.push({ id: "288", grid: "1214", level: 2, entry: 900 })
inv2.units.push({ id: "271", grid: "1013", level: 2, entry: 901, moves_left: 3 })
const waveA = RULES.action(inv2, "Allied Powers", "sea_invade", "271")
const waveB = RULES.action(waveA, "Allied Powers", "sea_assault", "1214")
ok(waveB.units.find(us => us.id === "271").grid === "1214", "15.52 两栖可登陆突击有防守格")
/* 15.521：同一有防守格本阶段已有 1 个单位登陆 → 拒绝（构造会话，避开波次限制） */
const hexSt = invasionState()
hexSt.control["1214"] = "AX"
hexSt.units.push({ id: "271", grid: "1013", level: 2, entry: 900, moves_left: 3 })
hexSt.units.push({ id: "288", grid: "1214", level: 2, entry: 901 })
hexSt.sea_invasion = { unit: "271", from: "1013", hq: "17", bh: true }
hexSt.invasion_hex_used = { "1214|movement": true }
const hexErr = catchErr(() =>
	RULES.action(hexSt, "Allied Powers", "sea_assault", "1214"))
ok(/15\.521/.test(hexErr || ""), "15.521 同一有防守格每阶段限 1 个登陆单位")

const blitzSt = invasionState()
blitzSt.control["1113"] = "AX"
blitzSt.units.push({ id: "288", grid: "1113", level: 2, entry: 900 })
blitzSt.units.push({ id: "271", grid: "1013", level: 2, entry: 901, moves_left: 3 })
blitzSt.hq_orders = {
	"17": { kind: "invasion_blitz", lv: 3, shq: true },
	/* 15.56 只测「登陆后不能动」，另给一个投射指挥范围的普通 HQ */
	"19": { kind: "activate", lv: 3 },
}
blitzSt.units.find(us => us.id === "19").grid = "1013"
const invMove = RULES.action(blitzSt, "Allied Powers", "sea_invade", "271")
const landed = RULES.action(invMove, "Allied Powers", "sea_assault", "1113")
const dispUnit = landed.units.find(us => us.id === "271")
ok(dispUnit.invasion_unit === true, "15.56 登陆部队当回合处于散布状态")
landed.phase = "blitz_move"
const adjHex = (data.neighbors["1113"] || [])[0]
const dispErr = catchErr(() => {
	const sel = RULES.action(landed, "Allied Powers", "select_unit", "271")
	RULES.action(sel, "Allied Powers", "move", adjHex)
})
ok(!!dispErr && /15\.56|已移动/.test(dispErr),
	"15.56 散布中的登陆部队闪击阶段不能移动，实际=" + dispErr)
ok(dispUnit.moved === true && (dispUnit.moves_left || 0) === 0,
	"15.56 登陆后 moved=1 / moves_left=0（闪击阶段无法再动）")

console.log("== Z15. 15.55 海上撤离 ==")
const evSt = gameSetup(20261021)
evSt.phase = "movement"
evSt.active = "Allied Powers"
evSt.turn_side = "Allied Powers"
const evHq = evSt.units.find(us => us.id === "17")
evHq.grid = "1013"
/* 15.55：撤离由目标港口的 Invasion HQ 指挥（2026-11-13 按规则改为 Invasion HQ） */
evSt.hq_orders = { "17": { kind: "invasion", lv: 3 } }
/* 清空多佛原有盟军部队，确保撤离者就是「最后的友军」 */
for (const us of evSt.units)
	if (us.grid === "1113" && sideOf(us.id) !== "AX")
		us.grid = "1013"
evSt.units.push({ id: "271", grid: "1113", level: 3, entry: 900, moves_left: 3 })
evSt.units.push({ id: "288", grid: "1113", level: 3, entry: 901 })
ok(RULES.is_engagement_hex(evSt, "1113") === true, "15.55 多佛为交战格")
const ev1 = RULES.action(evSt, "Allied Powers", "sea_evacuate", "271")
ok(!!ev1.sea_evacuation, "15.55 交战中可以直接撤离（不再要求先脱战）")
const ev2 = RULES.action(ev1, "Allied Powers", "sea_evac_to", "1013")
const evU = ev2.units.find(us => us.id === "271")
ok(evU.grid === "1013", "15.55 撤离至友方港口")
ok((ev2.log || []).some(l => String(l).includes("作为后卫撤离")),
	"15.55 最后离开交战格者为后卫")
ok((ev2.log || []).some(l => String(l).includes("追击")),
	"15.55 后卫撤离时承受追击火力")
ok(((ev2.invasion_waves || {})["17"] || 0) === 1,
	"15.55：消耗该 Invasion HQ 的 1 次撤离名额")

/* 每个交战格每阶段只能撤 1 个 */
const evLim = gameSetup(20261021)
evLim.phase = "movement"
evLim.active = "Allied Powers"
evLim.turn_side = "Allied Powers"
const evLimHq = evLim.units.find(us => us.id === "17")
evLimHq.grid = "1013"
evLim.hq_orders = { "17": { kind: "invasion", lv: 3 } }
for (const us of evLim.units)
	if (us.grid === "1113" && sideOf(us.id) !== "AX")
		us.grid = "1013"
evLim.units.push({ id: "271", grid: "1113", level: 3, entry: 900, moves_left: 3 })
evLim.units.push({ id: "288", grid: "1113", level: 3, entry: 901 })
evLim.evac_battle_used = { "1113|movement": true }
const evLimErr = catchErr(() =>
	RULES.action(evLim, "Allied Powers", "sea_evacuate", "271"))
ok(/15\.55/.test(evLimErr || ""), "15.55 同一交战格每阶段限撤 1 个单位")

console.log("== Z16. 15.6 BeachHead 算子 ==")
const bhInit = gameSetup(20261021)
ok(bhInit.bh_counters.length === 11, "15.6 初始 BH 算子 11 枚（AP 10 + SU 1），实际=" +
	bhInit.bh_counters.length)
ok(bhInit.bh_ready.AP === 6 && bhInit.bh_prep.AP === 4,
	"15.61 AP 初始 6 Ready / 4 Prep")
ok(bhInit.bh_ready.SU === 0 && bhInit.bh_prep.SU === 0,
	"15.67 苏军 BH 1941-11 才到场（初始 0 Ready / 0 Prep）")
const paired = bhInit.bh_counters.filter(c => c.side === "AP" && c.unit)
ok(paired.length === 5 &&
	[ "246", "270", "271", "272", "274" ].every(id => paired.some(c => c.unit === id)),
	"15.6 每枚两栖单位都有对应的 BH 算子")

/* 两栖登陆 → 补给阶段安放对应 BH */
const bhSt = gameSetup(20261021)
bhSt.phase = "movement"
bhSt.active = "Allied Powers"
bhSt.turn_side = "Allied Powers"
bhSt.units.find(us => us.id === "17").grid = "1013"
bhSt.hq_orders = { "17": { kind: "invasion", lv: 3, shq: true } }
bhSt.units.push({ id: "271", grid: "1013", level: 3, entry: 900, moves_left: 3 })
bhSt.control["1214"] = "AX"
const invU = RULES.action(bhSt, "Allied Powers", "sea_invade", "271")
const dropU = RULES.action(invU, "Allied Powers", "sea_assault", "1214")
ok(dropU.units.find(us => us.id === "271").grid === "1214", "15.52 两栖登陆成功")
const supU = RULES.action(dropU, "Allied Powers", "finish_unit_move", null)
const supU2 = RULES.action(supU, "Allied Powers", "end_move", null)
const placed = (supU2.beachheads || []).find(b => b.hex === "1214")
ok(!!placed && !!placed.bh, "15.62 两栖登陆后在补给阶段安放对应 BH 算子")
ok(supU2.bh_counters.some(c => c.id === placed.bh && c.status === "emplaced"),
	"15.62 被安放的 BH 算子状态为 emplaced")
ok(supU2.bh_ready.AP === 5, "15.62 安放后 Ready 数量 -1，实际=" + supU2.bh_ready.AP)

/* 15.67 苏军 BH 到场 */
const suBh = gameSetup(20261021)
suBh.date_start = { year: 1941, month: 11 }
suBh.date_idx = 0
RULES._spawn_month_reinf(suBh)
ok(suBh.bh_prep.SU === 1, "15.67 苏军 BH 在 1941-11 到场且为 Prep")

/* 15.62：未交战的 BH 可在补给阶段免 PP 移除回 Prep */
const rmSt = JSON.parse(JSON.stringify(supU2))
rmSt.phase = "supply"
rmSt.active = "Allied Powers"
rmSt.turn_side = "Allied Powers"
const prepBefore = rmSt.bh_prep.AP
const removed = RULES.action(rmSt, "Allied Powers", "remove_bh", "1214")
ok(!(removed.beachheads || []).some(b => b.hex === "1214" && b.side === "AP"),
	"15.62 移除滩头")
ok(removed.bh_prep.AP === prepBefore + 1, "15.62 移除后 BH 回到 Prep")

console.log("== Z17. 15.52/15.67 收尾 ==")
/* 15.52：HQ 可登陆（但不能突击） */
const hqInv = invasionState()
hqInv.control["1214"] = "AX"
const hqLand = hqInv.units.find(us => us.id === "15")
hqLand.grid = "1013"
hqLand.level = 1
hqLand.moved = false
hqLand.moves_left = 3
const hqInvOk = catchErr(() => RULES.action(hqInv, "Allied Powers", "sea_invade", "15"))
ok(hqInvOk === null, "15.52 HQ 可参加登陆，实际=" + hqInvOk)
/* action 就地修改 state：上面已进入登陆会话，直接沿用 */
const hqAs = hqInv
hqAs.control["1214"] = "AX"
hqAs.units.push({ id: "288", grid: "1214", level: 2, entry: 901 })
const hqAsErr = catchErr(() =>
	RULES.action(hqAs, "Allied Powers", "sea_assault", "1214"))
ok(/15\.53/.test(hqAsErr || ""), "15.53 HQ 不能登陆突击（有防守格）")

/* 15.52：浅滩（Shoal）不能登陆 */
const shoalSt = invasionState()
shoalSt.control["1214"] = "AX"
shoalSt.units.push({ id: "271", grid: "1013", level: 2, entry: 900, moves_left: 3 })
const c1214 = data.geography.cells["1214"]
const oldTerr = c1214.terrain
c1214.terrain = (oldTerr || []).concat("浅滩")
const shoalErr = catchErr(() => {
	const a = RULES.action(shoalSt, "Allied Powers", "sea_invade", "271")
	RULES.action(a, "Allied Powers", "sea_assault", "1214")
})
c1214.terrain = oldTerr
ok(/浅滩/.test(shoalErr || ""), "15.52 浅滩格不能登陆")

/* 15.66/15.67：两栖单位在自家 BH 有 DF；苏军海岸集团军没有 */
const dfSt = gameSetup(20261021)
dfSt.control["1214"] = "AP"
dfSt.units.push({ id: "271", grid: "1214", level: 2, entry: 900 })
dfSt.beachheads = [ { hex: "1214", side: "AP" } ]
const dfU = dfSt.units.find(us => us.id === "271")
ok(RULES._defense_fire_at(dfSt, dfU) === "DF", "15.66 两栖单位在自家 BH 格防守得 DF")
const suDfSt = gameSetup(20261021)
suDfSt.control["2435"] = "SU"
suDfSt.units.push({ id: "190", grid: "2435", level: 2, entry: 900 })
suDfSt.beachheads = [ { hex: "2435", side: "SU" } ]
const suDfU = suDfSt.units.find(us => us.id === "190")
ok(RULES._defense_fire_at(suDfSt, suDfU) !== "DF",
	"15.67 苏军海岸集团军不因 BH 获得 DF，实际=" +
	RULES._defense_fire_at(suDfSt, suDfU))

/* 15.67：苏军 BH 只补给自身/相邻格 */
const suSup = gameSetup(20261021)
suSup.control["2435"] = "SU"
const near1 = (data.neighbors["2435"] || [])[0]
const far = (data.neighbors[near1] || []).find(h => h !== "2435")
suSup.units.push({ id: "190", grid: "2435", level: 2, entry: 900 })
suSup.units.push({ id: "152", grid: near1, level: 2, entry: 901 })
suSup.units.push({ id: "153", grid: far, level: 2, entry: 902 })
suSup.beachheads = [ { hex: "2435", side: "SU" } ]
const suSet = RULES._soviet_bh_supplied_ids(suSup)
ok(suSet.has("190") && suSet.has("152"), "15.67 苏军 BH 补给自身与相邻格")
ok(!suSet.has("153"), "15.67 苏军 BH 不补给 2 格外的部队")

console.log("== Z18. 17.3 / 20.71 ==")
ok(RULES._satellite_release_held(gameSetup(20261021)) === false,
	"17.3 初始未控制两城 → 卫星国解禁不成立")
const roSt = gameSetup(20261021)
roSt.turn_side = "Allied Powers"
roSt.active = "Allied Powers"
roSt.flags.rumanian_3r_released = true
roSt.control["2132"] = "AX"
roSt.units.push({ id: "40", grid: "1031", level: 2, entry: 900 })
const roU = roSt.units.find(us => us.id === "40")
roU.moved = false
RULES._resolve_supply(roSt)
ok(roSt.out_of_supply["40"] === true, "17.3 受限卫星国部队在允许领土外断补")
roSt.control["2435"] = "AX"
const roSt2 = JSON.parse(JSON.stringify(roSt))
roSt2.out_of_supply = {}
roSt2.supply_hit = {}
roSt2.units.find(us => us.id === "40").level = 2
RULES._resolve_supply(roSt2)
ok(RULES._unit_restriction_released(roSt2,
	data.units.find(u => u.id === "40")) === true,
	"17.3 两城齐备 → 解禁")
const dkSt = gameSetup(20261107)
dkSt.date_start = { year: 1940, month: 6 }
dkSt.date_idx = 0
ok(RULES._nation_prod_pp("丹麦") === 2 &&
	RULES._peacetime_pp(dkSt, "丹麦") === 0,
	"20.71 丹麦名义产值 2，但没有平时生产")

console.log("== Z20. 20.73/20.74/20.76 小国国民补给 ==")
const spNatSt = gameSetup(20261021)
spNatSt.control["2306"] = "AX"
const spNatPort = Object.keys(data.geography.cells).find(h =>
	data.geography.cells[h].nation === "西班牙" &&
	(data.geography.cells[h].terrain || []).some(t => /港口/.test(t)))
spNatSt.control[spNatPort] = "AX"
ok(RULES._grand_national_connected(spNatSt, "西班牙", "AX", new Set()) === true,
	"20.74 Fortress Spain：首都 + 友方港口即连通")
spNatSt.control[spNatPort] = "AP"
ok(RULES._grand_national_connected(spNatSt, "西班牙", "AX", new Set()) === false,
	"20.74 无友方港口则不连通")

const swNatSt = gameSetup(20261021)
swNatSt.control["1817"] = "AX"
swNatSt.control["1917"] = "AX"
ok(RULES._grand_national_connected(swNatSt, "瑞士", "AX", new Set()) === true,
	"20.76 Fortress Switzerland：首都 + 要塞格即连通")
swNatSt.control["1917"] = "中立"
ok(RULES._grand_national_connected(swNatSt, "瑞士", "AX", new Set()) === false,
	"20.76 无要塞格则不连通")

console.log("== Z19. 20.16/20.72 突袭与比利时 ==")
const surSt = gameSetup(20261021)
surSt.turn = 3
RULES._declare_war_on(surSt, "AX", "比利时")
ok(!!surSt.surprised && surSt.surprised["比利时"] === 3,
	"20.16 轴心对中立国宣战 → 该国被突袭")
ok(RULES._is_surprised(surSt, "比利时") === true, "20.16 本半月处于突袭状态")
surSt.turn = 4
ok(RULES._is_surprised(surSt, "比利时") === false, "20.16 突袭只持续一个半月")

/* 20.72 Gamelin：比利时被突袭时，驻法国的盟军 HQ 不能闪击 */
const gamSt = gameSetup(20261021)
gamSt.phase = "command"
gamSt.active = "Allied Powers"
gamSt.turn_side = "Allied Powers"
gamSt.turn = 3
gamSt.surprised = { "比利时": 3 }
const frHq = gamSt.units.find(us => us.id === "15")
frHq.grid = "1514"
const gamErr = catchErr(() =>
	RULES.action(gamSt, "Allied Powers", "blitz_hq", "15"))
ok(/20\.72/.test(gamErr || ""), "20.72 Gamelin：驻法国盟军 HQ 不能闪击，实际=" + gamErr)

/* 20.72 Eben Emael：要塞被空降突击后按步兵火力 */
const eeSt = gameSetup(20261021)
eeSt.units.push({ id: "128", grid: "1316", level: 2, entry: 900 })
const eeFort = eeSt.units.find(us => us.id === "128")
const fortFp = RULES._defense_fire_at(eeSt, eeFort)
eeFort.fort_broken = true
const brokeFp = RULES._defense_fire_at(eeSt, eeFort)
ok(fortFp !== brokeFp || fortFp === "无",
	"20.72 列日要塞被空降突击后失去要塞火力（" + fortFp + " → " + brokeFp + "）")

console.log("== Z21. 17.7 西班牙共和志愿军 ==")
const repSt = gameSetup(20261021)
repSt.phase = "production"
repSt.active = "Allied Powers"
repSt.turn_side = "Allied Powers"
repSt.front_pp.AP.WF = 80
repSt.pp.AP = 80
repSt.control["2306"] = "AP"
repSt.control["2008"] = "AP"
const rep1 = RULES.action(repSt, "Allied Powers", "build_republican", "2306")
const repU1 = rep1.units.find(us => us.id === "410")
ok(!!repU1 && repU1.grid === "2306", "17.7 在红色大城市（马德里）组建共和卫戍")
ok(RULES._side_of_unit(data.units.find(u => u.id === "410"), rep1) === "AP",
	"17.7 共和卫戍属盟军")
ok(!!repU1.volunteer && repU1.volunteer.home === "adjacent",
	"17.7 限定大西班牙及相邻格活动")
const rep2 = RULES.action(rep1, "Allied Powers", "build_republican", "2306")
ok(rep2.units.filter(us => us.grid === "2306" &&
	[ "410", "411", "412", "413", "414", "415" ]
		.includes(us.id)).length === 2, "17.7 大城市可建 2 个")
const rep3Err = catchErr(() =>
	RULES.action(rep2, "Allied Powers", "build_republican", "2306"))
ok(/上限/.test(rep3Err || ""), "17.7 大城市上限 2（第三次被拒）" + rep3Err)
const repMinor = RULES.action(rep2, "Allied Powers", "build_republican", "2008")
ok(repMinor.units.filter(us => us.grid === "2008").length === 1,
	"17.7 红色小城市可建 1 个")
const repBadErr = catchErr(() =>
	RULES.action(repMinor, "Allied Powers", "build_republican", "2106"))
ok(/17\.7/.test(repBadErr || ""), "17.7 非红色城市不能组建（布尔戈斯）")

console.log("== Z22. 20.77 南斯拉夫分裂军队 ==")
const yuAx = gameSetup(20261021)
RULES._join_nation_side(yuAx, "南斯拉夫", "AX", "DE")
const yuIds = [ "118", "119", "120", "121", "122", "123", "124", "125" ]
const yuOn = yuAx.units.filter(us => yuIds.includes(us.id))
const yuCro = yuOn.filter(us => /\(克\)/.test(data.units.find(u => u.id === us.id).name))
ok(yuOn.length === 3 && yuCro.length === 3,
	"20.77 经 DE 加入轴心 → 只部署 3 个克罗地亚军，实际=" + yuOn.length)
ok(yuCro.every(us => RULES._side_of_unit(
	data.units.find(u => u.id === us.id), yuAx) === "AX"),
	"20.77 克罗地亚军属轴心")
ok(RULES._side_of_unit(data.units.find(u => u.id === "118"), yuAx) === "AP",
	"20.77 塞尔维亚军仍属盟军")

const yuAp = gameSetup(20261021)
RULES._join_nation_side(yuAp, "南斯拉夫", "AP", "联盟反应")
const yuOnAp = yuAp.units.filter(us => yuIds.includes(us.id))
ok(yuOnAp.length === 5 && yuOnAp.every(us =>
	/\(塞\)/.test(data.units.find(u => u.id === us.id).name)),
	"20.77 经 AR 加入盟军 → 只部署 5 个塞尔维亚军")

const yuDow = gameSetup(20261021)
RULES._declare_war_on(yuDow, "AX", "南斯拉夫")
const yuOnDow = yuDow.units.filter(us => yuIds.includes(us.id))
ok(yuOnDow.length === 8, "20.77 被宣战 → 8 个军全部部署防御，实际=" + yuOnDow.length)
ok(yuOnDow.every(us => RULES._side_of_unit(
	data.units.find(u => u.id === us.id), yuDow) === "AP"),
	"20.77 被宣战的南斯拉夫全军属盟军")

console.log("== Z23. 17.7 反向（西班牙国民卫戍） ==")
const natSt = gameSetup(20261021)
natSt.phase = "production"
natSt.active = "Axis Powers"
natSt.turn_side = "Axis Powers"
natSt.front_pp.AX.WF = 80
natSt.pp.AX = 80
natSt.control["2604"] = "AX"     /* 塞维利亚（黑色小城市） */
const nat1 = RULES.action(natSt, "Axis Powers", "build_nationalist", "2604")
const natU = nat1.units.find(us => us.id === "81")
ok(!!natU && natU.grid === "2604", "17.7 反向：轴心在黑色城市组建国民卫戍")
ok(RULES._side_of_unit(data.units.find(u => u.id === "81"), nat1) === "AX",
	"17.7 反向：国民卫戍属轴心")
const natLimErr = catchErr(() =>
	RULES.action(nat1, "Axis Powers", "build_nationalist", "2604"))
ok(/上限/.test(natLimErr || ""), "17.7 反向：黑色小城市上限 1")
const natRedErr = catchErr(() =>
	RULES.action(nat1, "Axis Powers", "build_nationalist", "2608"))
ok(/17\.7/.test(natRedErr || ""), "17.7 反向：红色城市不能组建国民卫戍")

/* 西班牙已属轴心 → 不允许再组建国民卫戍 */
const natAxSp = JSON.parse(JSON.stringify(natSt))
natAxSp.nation_side = natAxSp.nation_side || {}
natAxSp.nation_side.SP = "AX"
natAxSp.control["2605"] = "AX"
const natOwnErr = catchErr(() =>
	RULES.action(natAxSp, "Axis Powers", "build_nationalist", "2605"))
ok(/已属轴心/.test(natOwnErr || ""), "17.7 反向：西班牙属轴心时不能组建")

/* 西班牙已属盟军 → 不允许再组建共和卫戍 */
const repApSp = gameSetup(20261021)
repApSp.phase = "production"
repApSp.active = "Allied Powers"
repApSp.turn_side = "Allied Powers"
repApSp.front_pp.AP.WF = 80
repApSp.pp.AP = 80
repApSp.control["2306"] = "AP"
repApSp.nation_side = repApSp.nation_side || {}
repApSp.nation_side.SP = "AP"
const repOwnErr = catchErr(() =>
	RULES.action(repApSp, "Allied Powers", "build_republican", "2306"))
ok(/已属盟军/.test(repOwnErr || ""), "17.7 正向：西班牙属盟军时不能组建共和卫戍")

console.log("== AA. 风暴海盆 ==")
ok(RULES._sea_basin("大西洋") === "大西洋海盆", "大西洋 → 大西洋海盆")
ok(RULES._sea_basin("东波罗的海") === "东波罗的海海盆", "东波罗的海 → 东波罗的海海盆")
ok(RULES._sea_basin("西部地中海") === "地中海海盆", "西部地中海 → 地中海海盆")
ok(RULES._sea_basin("黑海") === "黑海海盆", "黑海 → 黑海海盆")
ok(RULES._sea_basin("挪威海") === "北极海盆", "挪威海 → 北极海盆")
const storm = gameSetup(20261021)
storm.storm_basin = "大西洋海盆"
ok(RULES._sea_in_storm(storm, "北海") === true, "北海受大西洋风暴影响")
ok(RULES._sea_in_storm(storm, "西部地中海") === false, "地中海不受大西洋风暴影响")

console.log("== BB. 维希分割 ==")
const vc = gameSetup(20261021)
vc.control["1514"] = "AX"
vc.phase = "diplomacy"
vc.active = "Allied Powers"
vc.de_done = { AP: false, AX: false }
vc.de_side = "AP"
vc.demoralized = { 法国: true }
const ppBeforeFA = RULES._grand_front_income(vc, "AX")
RULES.action(vc, "Allied Powers", "offer_armistice", "法国")
RULES.action(vc, "Axis Powers", "armistice_accept", null)
ok(vc.flags.vichy_established === true, "20.46 接受停战 → 维希法国成立")
ok(vc.control["2416"] === "中立", "科西嘉转中立（维希）")
ok(vc.control["2916"] === "中立" || vc.control["2916"] === "AX", "突尼斯转中立（维希）")
ok(vc.control["1514"] === "AX", "巴黎仍由轴心控制")
/* 2026-11-07（C-14）：20.482 的合作随停战生效，不再由 DE VF 触发；
 * p.89 的 VF 是「维希加入盟军 = 自由法国」，属盟军 DE。 */
ok(vc.flags.vichy_cooperates === true, "20.482 停战即维希与轴心合作")
ok(!(RULES._de_options(vc, "AX") || []).includes("VF"),
	"VF 不再是轴心事件（p.89：维希加入盟军）")
const ppAfterFA = RULES._grand_front_income(vc, "AX")
ok(ppAfterFA.WF + ppAfterFA.EF > ppBeforeFA.WF + ppBeforeFA.EF,
	"维希合作后轴心收入增加")
ok(RULES._may_enter_hex(vc, "AX", "3010") === true, "维希合作 → 轴心可进入法属北非")

console.log("== CC. 空中优势/战略轰炸 ==")
const a44 = gameSetup(20261021)
a44.date_start = { year: 1944, month: 6 }
a44.date_idx = 0
ok(RULES._allied_air_supremacy(a44) === true, "1944-06 盟军空中优势")
ok(RULES._extended_air_range(a44) === true, "1944-06 Extended Air Range")
const a43 = gameSetup(20261021)
a43.date_start = { year: 1943, month: 12 }
a43.date_idx = 0
ok(RULES._allied_air_supremacy(a43) === false, "1943-12 尚无空中优势")
ok(RULES._extended_air_range(a43) === true, "1943-12 Extended Air Range 生效")
ok(RULES._rail_max_steps(a44, { id: "26", grid: "1018" }) === 5,
	"1944-06 空中优势：Axis WF Rail Move 5 格")
ok(RULES._rail_max_steps(a44, { id: "26", grid: "1125" }) === 10,
	"Axis EF Rail Move 仍为 10 格")
const hqAir = { type: "HQ" }
ok(RULES._unit_cost_total(a43, "AX", hqAir, "1018", false) === 15, "战略轰炸：AX 西线 HQ 15 PP")
ok(RULES._unit_cost_total(a43, "AX", hqAir, "1125", false) === 15,
	"东普鲁士（1125）开局只有海运补给：15 PP")

console.log("== DD. 空袭火力表 ==")
const air39 = gameSetup(20261021)
ok(RULES._grand_air_firepower(air39, "AX", "EF", "SU") === "TF", "1939 AX 东线 TF")
ok(RULES._grand_air_firepower(air39, "AX", "WF", "AP") === "TF", "1939 AX 西线 TF")
ok(RULES._grand_air_firepower(air39, "AX", "MF", "AP") === "DF", "1939 AX 地中海最高 DF")
ok(RULES._grand_air_firepower(air39, "AP", "MF", "AX") === "SF", "1939 盟军 SF")
const air41 = gameSetup(20261021)
air41.date_start = { year: 1941, month: 12 }
air41.date_idx = 0
ok(RULES._grand_air_firepower(air41, "AX", "EF", "SU") === "DF", "1941-12 AX 东线 DF")
const air44 = gameSetup(20261021)
air44.date_start = { year: 1944, month: 6 }
air44.date_idx = 0
ok(RULES._grand_air_firepower(air44, "AX", "EF", "SU") === "SF", "1944-06 AX 东线 SF")
ok(RULES._grand_air_firepower(air44, "AX", "WF", "AP") === "无", "1944-06 AX 西线无空袭")
ok(RULES._grand_air_firepower(air44, "AP", "WF", "AX") === "TF", "1944-06 盟军 TF")

console.log("== EE. 港口容量 ==")
const pc = gameSetup(20261021)
ok(RULES._port_capacity("1013") === 2, "伦敦大港容量 2")
ok(RULES._port_capacity("1010") === 1, "斯旺西小港容量 1")
pc.port_used = { "1013": 1, "1010": 1 }
ok(RULES._port_capacity_left(pc, "1013") === 1, "伦敦剩 1 容量")
ok(RULES._port_capacity_left(pc, "1010") === 0, "斯旺西容量已满")

console.log("== FF. Invasion HQ ==")
let noHq = gameSetup(20261021)
noHq = RULES.action(noHq, "Axis Powers", "activate_hq", "26")
noHq = RULES.action(noHq, "Axis Powers", "stop", null)
noHq = RULES.action(noHq, "Axis Powers", "confirm_command", null)
noHq = RULES.action(noHq, "Axis Powers", "finish_unit_move", null)
noHq = RULES.action(noHq, "Axis Powers", "end_move", null)
noHq = RULES.action(noHq, "Allied Powers", "confirm_command", null)
let noHqThrew = false
try { RULES.action(noHq, "Allied Powers", "sea_invade", "230") } catch (e) { noHqThrew = true }
ok(noHqThrew, "没有 Invasion HQ 时不能登陆")

console.log("== GG. 登陆散布恢复 ==")
const disp = gameSetup(20261021)
const dispU = disp.units.find(us => us.id === "230")
dispU.grid = "1416"
dispU.invasion_unit = true
disp.control["1416"] = "AX"
RULES._update_control(disp)
ok(disp.control["1416"] === "AX", "登陆散布期间不改变格控制")
dispU.invasion_unit = false
RULES._update_control(disp)
ok(disp.control["1416"] === "AP", "散布恢复后取得格控制")

console.log("== HH. 海运补给拦截 ==")
let seaBlocks = 0
for (let seed = 1; seed <= 10; seed++) {
	const ss = gameSetup(seed)
	for (const h of ss.playable) {
		const c = data.geography.cells[h]
		if (c.seas && c.seas.some(x => /地中海/.test(x)) &&
			ss.control[h] === "AP")
			ss.control[h] = "AX"
	}
	/* 同时封住好望角航线（印度洋基地=卡拉奇），否则补给绕非洲、不经地中海 */
	ss.areas = ss.areas || {}
	ss.areas["卡拉奇"] = "AX"
	RULES._compute_sea_supply(ss)
	if (ss.sea_supply_block && ss.sea_supply_block.size)
		seaBlocks++
}
ok(seaBlocks > 0, "地中海被轴心控制后出现海运补给拦截（10 seed 中 " + seaBlocks + " 次）")

console.log("== II. 要塞补给 ==")
const fortS = gameSetup(20261021)
const f1 = fortS.units.find(us => us.id === "152")
const f2 = fortS.units.find(us => us.id === "153")
f1.grid = "2435"
f1.level = 2
f2.grid = "2435"
f2.level = 1
fortS.control["2435"] = "SU"
const fortIds = [ ...RULES._grand_fortress_supplied_ids(fortS, "SU") ]
ok(fortIds.includes("152"), "塞瓦斯托波尔最大守军获得要塞补给")
ok(!fortIds.includes("153"), "同格较小守军不获得要塞补给")

console.log("== JJ. 围城补给 ==")
const sie = gameSetup(20261021)
const sieAp = sie.units.find(us => us.id === "242")
const sieAx = sie.units.find(us => us.id === "288")
sieAp.grid = "1010"
sieAx.grid = "1010"
sie.control["1010"] = "AP"
const sieIds = [ ...RULES._grand_siege_supply_ids(sie, "AP") ]
ok(sieIds.includes("242"), "海军霸权下被围港口可养 1 个守军")

console.log("== KK. Peacetime Production ==")
const peace = italyJoined()
const pitUnits = peace.units.filter(us =>
	data.units.find(u => u.id === us.id).nation === "IT")
const pitBase = data.units.filter(u => u.nation === "IT")
	.reduce((a, u) => a + (u.level != null ? u.level : (u.level_min || 1)), 0)
const pitNow = pitUnits.reduce((a, us) => a + us.level, 0)
ok(pitNow === pitBase, "意大利参战后先按基础等级部署（平时生产留给玩家选择）")
const peaceStarted = RULES._start_recent_joins_phase(peace, null)
ok(!!peaceStarted && peace.phase === "alliance_deploy",
	"意大利参战进入 alliance_deploy 平时生产交互")
const peaceV = RULES.view(peace, "Axis Powers")
const peaceCand = peaceV.actions.alliance_candidates || []
ok(peaceCand.length > 0, "意大利可提升单位被高亮为候选")
const peaceId = peaceCand[0]
const peaceU = peace.units.find(us => us.id === peaceId)
const peaceLv = peaceU.level
const peacePp = peace.alliance_last.prod["意大利"].pp
RULES.action(peace, "Axis Powers", "select_unit", peaceId)
RULES.action(peace, "Axis Powers", "increase_level", null)
ok(peaceU.level === peaceLv + 1 &&
	peace.alliance_last.prod["意大利"].pp < peacePp,
	"玩家选择花意大利平时生产 PP 提升兵力")

console.log("== LL. 地图外 Area ==")
const areaS = gameSetup(20261021)
ok(Object.keys(areaS.areas).length === 49, "地图外 Area 49 个")
ok(areaS.areas["卡拉奇"] === "AP" && areaS.areas["西伯利亚"] === "SU", "Area 初始控制")
const aAX = RULES._grand_front_income(areaS, "AX")
const aAP = RULES._grand_front_income(areaS, "AP")
const aSU = RULES._grand_front_income(areaS, "SU")
ok(aAX.WF + aAX.EF + aAX.MF + aAX.NF === 38, "AX 收入含 Area PP（名义 68）")
ok(aAP.WF + aAP.EF + aAP.MF + aAP.NF === 24, "AP 名义 48（含伊拉克/波斯/马赛）− Basic 与补给过滤 = 24")
ok(aSU.WF + aSU.EF + aSU.MF + aSU.NF === 18,
	"SU 平时收入 = 满战时 55 的 1/3（18）")
const bremLinks = RULES._area_map_links("布雷芒厄")
ok(bremLinks.includes("0216"), "布雷芒厄与 0216 海相邻")
const kzLinks = RULES._area_links("哈萨克斯坦").filter(l => {
	const n = l.from.type === "area" && l.from.name === "哈萨克斯坦" ? l.to.name :
		l.from.type === "area" ? l.from.name : l.to.name
	return n === "西伯利亚"
})
ok(kzLinks.some(l => l.distance === 20 && l.type === "rail"), "哈萨克斯坦—西伯利亚 20 格铁路")
const am = gameSetup(20261021)
am.phase = "movement"
am.active = "Soviet Union"
am.turn_side = "Soviet Union"
const amU = am.units.find(us => us.id === "8")
amU.grid = "AREA:西伯利亚"
am.sel = "8"
am.hq_orders = { "8": { kind: "activate", lv: 3, shq: true } }
amU.shq_cmd_left = 20
ok((RULES.view(am, "Soviet Union").actions.area_move || []).includes("哈萨克斯坦"),
	"Area 间 Route 可移动")
RULES.action(am, "Soviet Union", "area_move", "哈萨克斯坦")
ok(amU.grid === "AREA:哈萨克斯坦", "Area 间移动到达目标")
ok(amU.rail_loaded === true, "18.3 Rail Route 标记铁路运输")
ok(amU.shq_cmd_left === 0, "18.3 20 格铁路消耗战略移动点")
const acost = gameSetup(20261021)
const acCostU = acost.units.find(us => us.id === "242")
acCostU.grid = "AREA:罗斯"
const acBase = RULES._unit_cost_total(acost, "AP", data.units.find(u => u.id === "242"), "AREA:罗斯", false)
acost.units.find(us => us.id === "288").grid = "AREA:罗斯"
const acEng = RULES._unit_cost_total(acost, "AP", data.units.find(u => u.id === "242"), "AREA:罗斯", false)
ok(acEng === acBase * 2, "18.62 交战 Area 成本加倍")
am.hq_orders = { "8": { kind: "activate", lv: 3, shq: true } }
ok(RULES._area_command_ok(am, amU) === true, "18.22 Area HQ 指挥范围")
const amAir = gameSetup(20261021)
amAir.phase = "movement"
amAir.active = "Soviet Union"
amAir.turn_side = "Soviet Union"
const amAirU = amAir.units.find(us => us.id === "8")
amAirU.grid = "AREA:大天使"
amAir.hq_orders = { "8": { kind: "activate", lv: 3, shq: true } }
RULES._init_air_marks(amAir)
ok((amAir.air_marks || []).some(m => m.hex === "0136"), "18.2 Area HQ Air Range 接入地图端点")
const as = gameSetup(20261021)
as.areas["罗斯"] = "AP"
as.area_original["罗斯"] = "AP"
as.units.find(us => us.id === "242").grid = "AREA:罗斯"
as.units.find(us => us.id === "288").grid = "AREA:罗斯"
ok(RULES._area_supply_ok(as, "罗斯", "AP") === true &&
	RULES._area_supply_ok(as, "罗斯", "AX") === false,
	"18.5 交战 Region：原守方有补给，进攻方只能进入")
const asD = gameSetup(20261021)
asD.areas["苏丹"] = "AX"
asD.area_original["苏丹"] = "AP"
asD.units.find(us => us.id === "242").grid = "AREA:苏丹"
asD.units.find(us => us.id === "288").grid = "AREA:苏丹"
ok(RULES._area_supply_ok(asD, "苏丹", "AP") === false,
	"18.52 交战 District 港口被围")

console.log("== MM. 补给/维护/冬季 ==")
const mm = gameSetup(20261021)
const mmArmor = mm.units.find(us =>
	data.units.find(u => u.id === us.id).nation === "GE" &&
	data.units.find(u => u.id === us.id).type === "装甲")
mmArmor.grid = "3419"
mm.control["3419"] = "AX"
ok(RULES._stack_limit("3419", mm) === 3, "MF 堆叠 3")
ok(RULES._attack_fire_at(mm, mmArmor) === "TF", "MF 沙漠 Armor 进攻 TF")
mm.front_pp.AX.MF = 10
mm.front_active.MF = true
RULES._apply_maintenance(mm)
ok(mm.front_pp.AX.MF === 5, "MF 外来装甲单位维护费 -5 PP")
const win = gameSetup(20261021)
win.date_start = { year: 1941, month: 12 }
win.date_idx = 0
win.front_active.EF = true
ok(RULES._first_ef_winter(win) === true, "1941-12 为第一次 EF 冬季")
ok(RULES._unit_cost_total(win, "AX", { type: "HQ" }, "1125", false) === 20,
	"冬季 Axis EF HQ 20 PP/step（海运 15 + 冬季 5）")
const ore = gameSetup(20261021)
ok(RULES._strategic_state(ore).axisOreSea === true, "1939 铁矿海路畅通")
ore.control["0320"] = "AP"
ok(RULES._strategic_state(ore).axisOreSea === false, "盟军控制挪威港口 → 铁矿海路中断")
const bhProd = gameSetup(20261021)
bhProd.phase = "production"
bhProd.active = "Allied Powers"
bhProd.turn_side = "Allied Powers"
bhProd.front_pp.AP.WF = 30
bhProd.pp.AP = 30
const bhProdBefore = bhProd.bh_ready.AP
ok((RULES.view(bhProd, "Allied Powers").actions.build_bh) === true, "生产阶段可建造 BH")
RULES.action(bhProd, "Allied Powers", "build_bh", null)
ok(bhProd.bh_ready.AP === bhProdBefore + 1, "建造 BH → Ready +1")

const ro3 = gameSetup(20261021)
const ro3u = data.units.find(u => u.id === "40")
ok(RULES._unit_restriction_released(ro3, ro3u) === false, "RO 第3集团军初始受限")
ro3.flags.rumanian_3r_released = true
ok(RULES._unit_restriction_released(ro3, ro3u) === false,
	"17.3 只有 DE 3R、两城均未控制时仍受限")
ro3.control["2435"] = "AX"
ok(RULES._unit_restriction_released(ro3, ro3u) === true,
	"17.3 控制塞瓦斯托波尔（and/or）即解禁 RO 第3集团军")
ro3.control["2132"] = "AX"
ok(RULES._unit_restriction_released(ro3, ro3u) === true,
	"17.3 两城齐备仍解禁")
ro3.control["2435"] = "SU"
ro3.control["2132"] = "SU"
ok(RULES._unit_restriction_released(ro3, ro3u) === false,
	"17.3 两城都失守 → 重新受限")
console.log("== NN. 适应/张伯伦 ==")
const ac = gameSetup(20261021)
const acU = ac.units.find(us => us.id === "242")
acU.grid = "1013"
acU.level = 4
RULES._maybe_acclimatize(ac, acU, "1013", "3419")
ok(acU.level === 2 && acU.acclimated === "MF", "进入 MF 适应损失 -2 cv")
const cham = gameSetup(20261021)
cham.active = "Allied Powers"
cham.turn_side = "Allied Powers"
cham.phase = "command"
let chamThrew = false
try { RULES.action(cham, "Allied Powers", "declare_war", "比利时") }
catch (e) { chamThrew = /张伯伦/.test(e.message) }
ok(chamThrew, "W39 前盟军不能宣战（张伯伦规则）")
const mfc = gameSetup(20261021)
for (const h of [ "3010", "2916", "3419", "3524", "3532", "3635" ])
	mfc.control[h] = "AP"
const mfcU = mfc.units.find(us => us.id === "242")
mfcU.grid = "1013"
mfcU.level = 4
RULES._maybe_acclimatize(mfc, mfcU, "1013", "3419")
ok(mfcU.level === 4, "控制北非 6 大港 → 免除 MF 适应损失")

console.log("== OO. 海上撤离 ==")
/* 1939 开局德国步兵在汉堡/不莱梅等港口，但没有可作为撤离目标的港口
 * （目标港需有已激活 HQ），不应显示「撤离」按钮或进入撤离模式。 */
const noEvac = gameSetup(20261021)
noEvac.phase = "movement"
noEvac.active = "Axis Powers"
noEvac.turn_side = "Axis Powers"
noEvac.hq_orders = { 28: { kind: "activate", lv: 3 }, 30: { kind: "blitz", lv: 3 } }
const noEvacU = noEvac.units.find(us => us.id === "311")
noEvacU.moves_left = 3
noEvacU.moved = false
ok(RULES._sea_evac_targets(noEvac, noEvacU).length === 0,
	"德国沿海步兵没有合法撤离港口")
ok(!(RULES.view(noEvac, "Axis Powers").actions || {}).sea_evacuate,
	"无撤离目标时不显示海上撤离按钮")
let noEvacErr = ""
try { RULES.action(noEvac, "Axis Powers", "sea_evacuate", "311") }
catch (e) { noEvacErr = e.message }
ok(/没有可撤离/.test(noEvacErr),
	"无撤离目标时拒绝进入撤离模式，实际=" + noEvacErr)
let sev = gameSetup(20261021)
sev.phase = "movement"
sev.active = "Allied Powers"
sev.turn_side = "Allied Powers"
sev.hq_orders = { 17: { kind: "invasion", lv: 2 } }
const sevU = sev.units.find(us => us.id === "242")   /* BR：英军 HQ 指挥同国籍 */
sevU.grid = "1014"
sevU.moves_left = 3
sevU.moved = false
sev.control["1014"] = "AP"
sev.control["1013"] = "AP"
sev = RULES.action(sev, "Allied Powers", "sea_evacuate", "242")
ok(!!sev.sea_evacuation, "进入海上撤离模式")
ok((RULES.view(sev, "Allied Powers").actions.sea_evac_to || []).includes("1013"),
	"撤离目标列出伦敦")
sev = RULES.action(sev, "Allied Powers", "sea_evac_to", "1013")
ok(sev.units.find(us => us.id === "242").grid === "1013", "部队撤离至伦敦")
ok(((sev.invasion_waves || {})["17"] || 0) === 1,
	"15.55：撤离占用 Invasion HQ 的 1 次名额")

/* 5.72：AP 的 SHQ 只能指挥同国籍/英美/小国单位——不能指挥法国单位 */
const natCmd = gameSetup(20261021)
natCmd.phase = "movement"
natCmd.active = "Allied Powers"
natCmd.turn_side = "Allied Powers"
natCmd.hq_orders = { "17": { kind: "activate", lv: 4 } }
natCmd.units.find(us => us.id === "17").shq_cmd_left = 8
const natCmdFr = natCmd.units.find(us => {
	const u = data.units.find(x => x.id === us.id) || {}
	return u.nation === "FR" && (us.level || 0) > 0
})
const natCmdErr = catchErr(() =>
	RULES.action(natCmd, "Allied Powers", "select_unit", natCmdFr.id))
ok(/指挥范围/.test(natCmdErr),
	"英军 SHQ 不能指挥法国单位（实际=" + natCmdErr + "）")

console.log("== PP. Mulberry ==")
let mul = gameSetup(20261021)
mul.phase = "movement"
mul.active = "Allied Powers"
mul.turn_side = "Allied Powers"
mul.control["1014"] = "AP"
mul.beachheads = [ { hex: "1014", side: "AP" } ]
const mulU = mul.units.find(us => us.id === "242")
mulU.grid = "1013"
mulU.moves_left = 3
mulU.moved = false
mul.hq_orders = { "17": { kind: "activate", lv: 3 } }
mul.units.find(us => us.id === "17").shq_cmd_left = 4
mul.sea_transport = { unit: "242", from: "1013", hq: "17" }
mul = RULES.action(mul, "Allied Powers", "sea_move", "1014")
ok(mul.units.find(us => us.id === "242").grid === "1014", "海运可进入己方 BH（临时小港）")

console.log("== QQ. 自愿消灭（原解散流程已并入） ==")
let dis = gameSetup(20261021)
dis.phase = "production"
dis.active = "Allied Powers"
dis.turn_side = "Allied Powers"
ok(!(RULES.view(dis, "Allied Powers").actions.disband_unit),
	"生产阶段不再输出「解散」按钮（改走自愿消灭）")
dis.v_elim = true
ok((RULES.view(dis, "Allied Powers").actions.v_elim_units || []).includes("242"),
	"自愿消灭模式下列出己方单位")
dis = RULES.action(dis, "Allied Powers", "eliminate_unit", "242")
const disU = dis.units.find(us => us.id === "242")
ok(!/^\d{4}$/.test(disU.grid), "自愿消灭后单位离开地图")
ok(dis.v_eliminated && dis.v_eliminated["242"] === true, "记录本阶段已自愿消灭")
/* HQ/SHQ/THQ 同样可以自愿消灭 */
let disHq = gameSetup(20261021)
disHq.phase = "production"
disHq.active = "Allied Powers"
disHq.turn_side = "Allied Powers"
disHq.v_elim = true
disHq = RULES.action(disHq, "Allied Powers", "eliminate_unit", "17")
ok((disHq.v_eliminated || {})["17"] === true,
	"HQ/SHQ 可自愿消灭")

console.log("== RR. 提前增援 ==")
let adv = gameSetup(20261021)
adv.phase = "production"
adv.active = "Axis Powers"
adv.turn_side = "Axis Powers"
adv.date_idx = 2
adv.advanced_reinf_done = false
/* 起始 PP 改为 0 后，这里补足可用 PP，专测「提前增援」本身 */
adv.pp.AX = Math.max(adv.pp.AX || 0, 40)
adv.front_pp.AX.WF = Math.max(adv.front_pp.AX.WF || 0, 40)
const advArgs = RULES.view(adv, "Axis Powers").actions.advance_reinf || []
ok(advArgs.includes("27") && !advArgs.includes("320"),
	"只列出下个月可提前的增援")
adv = RULES.action(adv, "Axis Powers", "advance_reinf", "27")
ok(!!adv.units.find(us => us.id === "27"), "提前增援已进入待部署格")
ok(adv.advanced_reinf_done === true, "本月已使用提前增援")

console.log("== SS. BH 风暴失效 ==")
const bhs = gameSetup(20261021)
bhs.beachheads = [ { hex: "1112", side: "AP" } ]
ok(RULES._port_capacity_left(bhs, "1112", "AP") === 1, "平静海况 BH 容量 1")
bhs.storm_basin = "大西洋海盆"
ok(RULES._port_capacity_left(bhs, "1112", "AP") === 0, "风暴海盆 BH 容量归零")
ok(RULES._sea_in_storm(bhs, "北海") === true, "北海受大西洋风暴影响")

console.log("== TT. National Supply LOC ==")
const ns = gameSetup(20261021)
const nsAP = RULES._grand_supply_sources(ns, "AP")
ok(nsAP.has("1013") && nsAP.has("1514"), "伦敦与巴黎在 AP 补给源中")
ok(RULES._grand_national_connected(ns, "波兰", "AP", new Set()) === true,
	"波兰可经中立罗马尼亚/海路连伦敦")
ok(RULES._grand_national_connected(ns, "法国", "AP", new Set()) === false,
	"法国首都不在基础网时不能直连")
const nsBase = RULES._grand_base_supply_sources(ns, "AP")
ok(nsBase.has("1013") && !nsBase.has("1514"), "基础源不含法国首都")

console.log("== UU. MF Residents ==")
const mfS = gameSetup(20261021)
const mfIT = data.units.find(u => u.id === "49")
const mfRange = RULES._unit_move_range(mfS, mfIT, { id: "49", grid: "2419" })
ok(mfRange.has("3419") && mfRange.has("2419"), "意大利 Resident 可在 MF 与本国活动")
ok(!mfRange.has("1514"), "意大利 Resident 不能进入法国")
ok(RULES._restricted_outside_range(mfS, mfIT, { grid: "2419" }) === false,
	"在本国不受限")
ok(RULES._restricted_outside_range(mfS, mfIT, { grid: "1514" }) === true,
	"离开 MF/本国则断补")
ok(RULES._mf_maintenance_exempt(mfS, data.units.find(u => u.id === "49")) === true,
	"意大利 10A 是 MF Resident，免维护")
ok(RULES._mf_maintenance_exempt(mfS, data.units.find(u => u.id === "342")) === true,
	"DAK 是 MF Veteran，免维护")
ok(RULES._mf_maintenance_exempt(mfS, data.units.find(u => u.id === "288")) === false,
	"普通德国步兵军不是 Resident/Veteran，需维护")
mfS.control["3001"] = "AX"
mfS.control["2803"] = "AX"
ok(RULES._mf_maintenance_exempt(mfS, data.units.find(u => u.id === "17")) === false,
	"AF SHQ 无 Basing 时需维护")
mfS.control["3001"] = "AP"
ok(RULES._mf_maintenance_exempt(mfS, data.units.find(u => u.id === "17")) === true,
	"控制 Casablanca → AF SHQ 获得 Morocco Basing 免维护")

console.log("== VV. Area 单位/Route ==")
let ar = gameSetup(20261021)
ar.phase = "movement"
ar.active = "Allied Powers"
ar.turn_side = "Allied Powers"
const arU = ar.units.find(us => us.id === "242")
arU.grid = "0311"
arU.moves_left = 3
arU.moved = false
ok((RULES.view(ar, "Allied Powers").actions.area_enter || []).includes("罗斯"),
	"Route 端点有部队时可进入 罗斯")
ar = RULES.action(ar, "Allied Powers", "area_enter", "罗斯")
ok(ar.units.find(us => us.id === "242").grid === "AREA:罗斯", "部队进入 Area")
ok((RULES.view(ar, "Allied Powers").areas.罗斯.units || []).includes("242"),
	"Area 视图列出部队")
ar = RULES.action(ar, "Allied Powers", "area_exit", "罗斯")
ok(ar.units.find(us => us.id === "242").grid === "0311", "部队离开 Area 回到 Route 端点")
const ar2 = gameSetup(20261021)
ar2.phase = "movement"
ar2.active = "Allied Powers"
ar2.turn_side = "Allied Powers"
for (const id of [ "242", "243", "244", "245" ])
	ar2.units.find(us => us.id === id).grid = "AREA:罗斯"
ar2.units.find(us => us.id === "246").grid = "0311"
let areaFull = false
try { RULES.action(ar2, "Allied Powers", "area_enter", "罗斯") }
catch (e) { areaFull = /堆叠/.test(e.message) }
ok(areaFull, "Area 堆叠满时拒绝进入")
const ar3 = gameSetup(20261021)
ar3.phase = "production"
ar3.active = "Allied Powers"
ar3.turn_side = "Allied Powers"
/* 起始 PP 现已为 0（1939-09 无产出），这里补足 PP 专测 Area 恢复 */
ar3.pp.AP = Math.max(ar3.pp.AP || 0, 60)
ar3.front_pp.AP.WF = Math.max(ar3.front_pp.AP.WF || 0, 60)
const ar3U = ar3.units.find(us => us.id === "242")
ar3U.grid = "AREA:罗斯"
ar3U.level = 1
const ar3Lv = ar3U.level
ok((RULES.view(ar3, "Allied Powers").actions.restore_unit || []).includes("242"),
	"Area 内单位可在生产阶段恢复")
RULES.action(ar3, "Allied Powers", "restore_unit", "242")
ok(ar3U.level === ar3Lv + 1, "Area 内单位恢复 1 step")
console.log("== WW. Area 战斗 ==")
let arC = gameSetup(20261021)
arC.phase = "movement"
arC.active = "Allied Powers"
arC.turn_side = "Allied Powers"
arC.areas.罗斯 = "AX"
const arCAP = arC.units.find(us => us.id === "242")
arCAP.grid = "0311"
arCAP.moves_left = 3
arCAP.moved = false
arC = RULES.action(arC, "Allied Powers", "area_enter", "罗斯")
ok(arC.areas.罗斯 === "AP", "进入无守军的敌方 Area → 取得控制")
const arC2 = gameSetup(20261021)
arC2.phase = "movement"
arC2.active = "Allied Powers"
arC2.turn_side = "Allied Powers"
arC2.areas.罗斯 = "AX"
const arC2AP = arC2.units.find(us => us.id === "242")
arC2AP.grid = "0311"
arC2AP.moves_left = 3
arC2AP.moved = false
const arC2AX = arC2.units.find(us => us.id === "288")
arC2AX.grid = "AREA:罗斯"
arC2AX.level = 1
const arC2After = RULES.action(arC2, "Allied Powers", "area_enter", "罗斯")
ok(arC2After.log.some(l => l.includes("Area 战斗")), "进入有守军的 Area 触发 Area 战斗")
const arC3 = gameSetup(20261021)
arC3.phase = "movement"
arC3.active = "Allied Powers"
arC3.turn_side = "Allied Powers"
arC3.units.find(us => us.id === "242").grid = "AREA:罗斯"
arC3.units.find(us => us.id === "288").grid = "AREA:罗斯"
let arCBlocked = false
try { RULES.action(arC3, "Allied Powers", "area_exit", "罗斯") }
catch (e) { arCBlocked = /交战中/.test(e.message) }
ok(arCBlocked, "Area 交战时不能直接离开")

console.log("== XW. 后卫自动判定 ==")
const rgAuto = gameSetup(20261021)
rgAuto.turn = 2
rgAuto.phase = "movement"
rgAuto.active = "Axis Powers"
rgAuto.turn_side = "Axis Powers"
rgAuto.control["1330"] = "AX"
rgAuto.control["1331"] = "AX"
for (const id of ["310", "312"]) {
	const us = rgAuto.units.find(x => x.id === id)
	us.grid = "1330"
	us.phase_start = "1330"
	us.moves_left = 3
	us.moved = false
}
rgAuto.units.find(x => x.id === "155").grid = "1330"
rgAuto.phase_start_engagements = [ "1330" ]
rgAuto.sel = "310"
RULES.action(rgAuto, "Axis Powers", "move", "1331")
ok(!rgAuto.retreats["1330"], "第一个单位离开战斗格时不是后卫")
rgAuto.sel = "312"
RULES.action(rgAuto, "Axis Powers", "move", "1331")
ok(rgAuto.units.find(x => x.id === "312").grid === "1331" &&
	!rgAuto.retreats["1330"], "最后一个离开战斗格的单位自动成为后卫并结算追击")

const bo = gameSetup(20261021)
bo.units.find(us => us.id === "310").grid = "1330"
bo.units.find(us => us.id === "242").grid = "1330"
bo.units.find(us => us.id === "310").entry = 1
bo.units.find(us => us.id === "242").entry = 2
bo.battle_defender = { "1330": "AP" }
ok(RULES._defender_side_at(bo, "1330", "AX") === "AP", "6.5 记录 Original Defender")
const bo2 = JSON.parse(JSON.stringify(bo))
bo2.units.find(us => us.id === "242").grid = "1013"
bo2.units.find(us => us.id === "155").grid = "1330"
ok(RULES._defender_side_at(bo2, "1330", "SU") === "AX", "原守方撤离后新战斗重判 Original Defender")
const shqX = gameSetup(20261021)
shqX.units.find(us => us.id === "25").grid = "1321"
shqX.units.find(us => us.id === "242").grid = "3532"
shqX.shq_advance = { shq: "25", mode: "land", unit: null }
ok(RULES._shq_move_cost(shqX, shqX.units.find(us => us.id === "242")) === 2,
	"5.721 SHQ 跨战线移动消耗 2 点")
shqX.shq_advance = { shq: "26", mode: "land", unit: null }
shqX.units.find(us => us.id === "26").grid = "1231"
ok(RULES._shq_move_cost(shqX, shqX.units.find(us => us.id === "242")) >= 99,
	"5.72 OKH 不能指挥 MF")

const flexS = gameSetup(20261021)
flexS.phase = "command"
flexS.active = "Axis Powers"
flexS.turn_side = "Axis Powers"
const flexHq = flexS.units.find(us => us.id === "25")
flexHq.grid = "1321"
flexHq.shq_cmd_left = 6
flexHq.shq_cmd_left = 6
flexS.hq_orders = { "25": { kind: "activate", lv: 3, shq: true } }
flexS.shq_advance = { shq: "25", mode: "land", unit: null }
const flexTarget = flexS.units.find(us => us.id === "155")
flexTarget.grid = "1231"
ok(RULES._shq_move_cost(flexS, flexTarget) === 2, "5.723 Flex 默认非主战线 2 点")
const fv = RULES.view(flexS, "Axis Powers")
ok((fv.actions.choose_flex || []).includes("25:EF"), "Flex Location 可选择 EF 主战线")
RULES.action(flexS, "Axis Powers", "choose_flex", "25:EF")
ok(RULES._shq_move_cost(flexS, flexTarget) === 1, "Flex EF 主战线后 1 点")
const allyS = gameSetup(20261021)
allyS.phase = "movement"
allyS.active = "Allied Powers"
allyS.turn_side = "Allied Powers"
allyS.shq_advance = { shq: "17", mode: "land", unit: null }
allyS.units.find(us => us.id === "17").grid = "1013"
allyS.units.find(us => us.id === "222").grid = "1514"
ok(RULES._shq_move_cost(allyS, allyS.units.find(us => us.id === "222")) >= 99,
	"5.72 Allied SHQ 不能指挥其他大国单位")

console.log("== XX. Cooperation 不驻留 ==")
const cs = gameSetup(20261021)
cs.active = "Axis Powers"
cs.turn_side = "Axis Powers"
cs.cooperating = { "维希": "AX" }
const csU = cs.units.find(us => us.id === "288")
csU.grid = "3010"
cs.control["3010"] = "中立"
ok(/不能驻留/.test(String(RULES._coop_stay_error(cs))), "合作国领土驻留会被阻止")
csU.grid = "1321"
ok(RULES._coop_stay_error(cs) === null, "离开合作国领土后可结束移动")

console.log("== YY. DE 扩展 ==")
const deS = gameSetup(20261021)
deS.flags.winter_war = true
ok(RULES._de_options(deS, "AP").includes("FR"), "WW 后可执行 FR")
deS.flags.finnish_relief = true
ok(RULES._de_options(deS, "AP").includes("NP"), "FR 后可执行 NP")
deS.phase = "diplomacy"
deS.active = "Allied Powers"
deS.de_done = { AP: false, AX: false }
deS.de_side = "AP"
ap_de(deS, "NP")
ok(deS.demoralized && deS.demoralized["挪威"] === true, "NP → 挪威士气崩溃")
const ab = gameSetup(20261021)
ab.control["0320"] = "AP"
const abBefore = RULES._grand_front_income(ab, "AP")
ok(RULES._de_options(ab, "AP").includes("AB"), "盟军控制挪威港口且有海军霸权 → AB")
ab.phase = "diplomacy"
ab.active = "Allied Powers"
ab.de_done = { AP: false, AX: false }
ab.de_side = "AP"
/* p.89：AB = 1–3，失败可重掷 */
for (let i = 0; i < 40 && ab.flags.atlantic_barrage !== true; i++)
	RULES._apply_de(ab, "AP", "AB")
const abAfter = RULES._grand_front_income(ab, "AP")
ok(abAfter.WF + abAfter.EF === abBefore.WF + abBefore.EF + 5, "AB → 盟军 +5 PP/月")
const no = gameSetup(20261021)
no.date_start = { year: 1940, month: 4 }
no.date_idx = 0
no.phase = "diplomacy"
no.active = "Allied Powers"
no.de_done = { AP: false, AX: false }
no.de_side = "AP"
/* p.89：NO 前置 = 轴心对丹麦宣战或 DS —— 未动丹麦时不该出现 */
ok(!RULES._de_options(no, "AP").includes("NO"),
	"丹麦未被宣战/未投降时 NO 不可执行")
no.flags.denmark_axis = true
ok(RULES._de_options(no, "AP").includes("NO"), "1940-04 丹麦已投降 → 可执行 NO")
for (let i = 0; i < 40 && no.nation_status["挪威"] !== "AP"; i++)
	RULES._apply_de(no, "AP", "NO")
ok(no.nation_status["挪威"] === "AP", "NO → 挪威加入盟军")

console.log("== ZZ. 动态换边 ==")
const sw = gameSetup(20261021)
const ro40 = data.units.find(u => u.id === "40")
ok(RULES._side_of_unit(ro40, sw) === "AX", "罗马尼亚初始为 AX")
RULES._join_nation_side(sw, "罗马尼亚", "AP", "test")
ok(sw.nation_side && sw.nation_side.RO === "AP", "记录 RO 动态阵营")
ok(RULES._side_of_unit(ro40, sw) === "AP", "罗马尼亚算子切换到 AP")

console.log("== AAA. Victory Cities ==")
const vcS = gameSetup(20261021)
const vcC = RULES._victory_city_counts(vcS)
ok(vcC.AX + vcC.AP + vcC.SU + vcC.neutral === 22, "21 个 Victory City 权重齐全（合计 22）")
ok(vcC.AX >= 2, "柏林（权重 2）计入轴心")
vcS.victory_mode = "cities"
vcS.date_start = { year: 1945, month: 5 }
vcS.date_idx = 0
ok(RULES._check_victory(vcS) === true, "1944 Victory Cities 模式在 1945-05 结算")

console.log("== BBB. Area 多轮/地形/到达 ==")
const ac4 = gameSetup(20261021)
ac4.phase = "movement"
ac4.active = "Allied Powers"
ac4.turn_side = "Allied Powers"
ac4.units.find(us => us.id === "242").grid = "AREA:罗斯"
ac4.units.find(us => us.id === "288").grid = "AREA:罗斯"
ok((RULES.view(ac4, "Allied Powers").actions.area_combat || []).includes("罗斯"),
	"交战中可继续 Area 战斗")
const ac4Log = ac4.log.length
RULES.action(ac4, "Allied Powers", "area_combat", "罗斯")
ok(ac4.log.length > ac4Log, "Area 战斗追加一轮")
ok(RULES.view(ac4, "Allied Powers").areas.西伯利亚.terrain === "marsh", "西伯利亚为沼泽")
const rb = gameSetup(20261021)
rb.phase = "production"
rb.active = "Allied Powers"
rb.turn_side = "Allied Powers"
ok(RULES._rebuild_targets(rb, "AP", data.units.find(u => u.id === "242"))
	.includes("AREA:卡拉奇"), "Area 可作为重建到达地点")

console.log("== CCC. NX/自由法国 ==")
const nx = gameSetup(20261021)
nx.active = "Allied Powers"
nx.turn_side = "Allied Powers"
nx.flags.phony_war = true
nx.flags.norway_expedition = true
RULES._declare_war_on(nx, "AP", "挪威")
ok(nx.nation_status["挪威"] && nx.nation_status["挪威"] !== "中立", "NX 后盟军可对挪威宣战")
ok(!(nx.betrayed && nx.betrayed.AP), "对挪威宣战不构成背叛")
const ff = gameSetup(20261021)

console.log("== DDD. GPW 成本 / BH 重建 ==")
const gp = gameSetup(20261021)
const inf = { type: "步兵" }
ok(RULES._unit_cost_total(gp, "SU", inf, "1125", false) === 4,
	"GPW 前苏军使用 Allied 成本（4）")
gp.flags.great_patriotic_war = true
ok(RULES._unit_cost_total(gp, "SU", inf, "1125", false) === 2,
	"GPW 后苏军使用 Soviet 成本（2）")
const bh2 = gameSetup(20261021)
bh2.phase = "production"
bh2.active = "Allied Powers"
bh2.turn_side = "Allied Powers"
bh2.front_pp.AP.WF = 30
bh2.pp.AP = 30
const lostC = bh2.bh_counters.find(c => c.side === "AP" && c.status === "ready")
lostC.status = "lost"
RULES._sync_bh_counts(bh2)
const prep0 = bh2.bh_prep.AP
ok(RULES.view(bh2, "Allied Powers").actions.rebuild_bh === true, "有损失 BH 时可重建")
RULES.action(bh2, "Allied Powers", "rebuild_bh", null)
ok(bh2.bh_lost.AP === 0 && bh2.bh_prep.AP === prep0 + 1, "重建 BH → Prep +1")

console.log("== EEE. Area 战斗进入 Combat phase ==")
const acb = gameSetup(20261021)
acb.active = "Allied Powers"
acb.turn_side = "Allied Powers"
acb.units.find(us => us.id === "242").grid = "AREA:罗斯"
acb.units.find(us => us.id === "288").grid = "AREA:罗斯"
RULES._enter_combat_phase(acb)
ok(acb.phase === "combat" && acb.combat_stage === "declare",
	"仅有 Area 交战时也进入 Combat phase")
ok((RULES.view(acb, "Allied Powers").actions.area_combat || []).includes("罗斯"),
	"Combat phase 可执行 area_combat")

console.log("== GGG. 20.x 战败规则 ==")
const pol2 = gameSetup(20261021)
pol2.control["1426"] = "AX"
RULES._run_politics(pol2, "Axis Powers")
ok(pol2.defeated && pol2.defeated["波兰"] === true,
	"小国：首都失守即战败（无需全灭）")
const fra2 = gameSetup(20261021)
fra2.control["1514"] = "AX"
RULES._run_politics(fra2, "Axis Powers")
ok(!(fra2.defeated && fra2.defeated["法国"]),
	"大国：仅首都失守不自动战败（需 FA 或全灭）")

console.log("== HHH. 德军埃及限制 ==")
const eg = gameSetup(20261021)
const egAf = eg.units.find(us => us.id === "32")
if (egAf) egAf.grid = "0"
ok(RULES._afrika_hq_on_map(eg) === false, "Afrika HQ 未到场时禁止德军进入埃及")
if (egAf) egAf.grid = "3419"
else eg.units.push({ id: "32", grid: "3419", level: 1 })
ok(RULES._afrika_hq_on_map(eg) === true, "Afrika HQ 到场后解除限制")

console.log("== III. Occupation Limit ==")
const occ2 = gameSetup(20261021)
const roCells = []
for (const h in data.geography.cells)
	if (data.geography.cells[h].nation === "罗马尼亚" && roCells.length < 4)
		roCells.push(h)
for (let i = 0; i < 4; i++)
	occ2.units.find(us => us.id === String(288 + i)).grid = roCells[i]
const occNew = data.units.find(u => u.id === "292")
occ2.units.find(us => us.id === "292").grid = "1321"
ok(RULES._occupation_blocked(occ2, occNew, roCells[0]) === true,
	"罗马尼亚已有 4 个外国轴心单位时拒绝第 5 个")
occ2.nation_status.罗马尼亚 = "AX"
occ2.phase = "command"
occ2.active = "Axis Powers"
occ2.turn_side = "Axis Powers"
occ2.date_idx = 1
RULES.action(occ2, "Axis Powers", "declare_war", "罗马尼亚")
ok(occ2.betrayed.AX === true, "超 Occupation Limit 宣战构成背叛")
ok(occ2.nation_status.罗马尼亚 === "AP", "被宣战的轴心小国加入盟军")
ok(occ2.control[roCells[0]] === "AP", "被宣战小国领土转归盟军")

console.log("== KKK. 苏联升级/油路 ==")
const sb = gameSetup(20261021)
sb.flags.soviet_mobilized = true
for (const us of sb.units) {
	const u = data.units.find(x => x.id === us.id)
	if (u && u.nation === "SU" && [ "HQ", "SHQ", "THQ" ].indexOf(u.type) !== -1)
		us.level = u.level_max
}
sb.pp.SU = 120
sb.front_pp.SU.EF = 120
sb.flags.soviet_reserved_pp = 120
ok(RULES._de_options(sb, "AP").includes("SA"), "苏联满足 SA 前置（全在场/HQ满编/100PP）")
sb.phase = "diplomacy"
sb.active = "Allied Powers"
sb.de_done = { AP: false, AX: false }
sb.de_side = "AP"
ap_de(sb, "SA")
sb.phase = "diplomacy"
sb.active = "Allied Powers"
sb.de_done = { AP: false, AX: false }
sb.de_side = "AP"
sb.flags.soviet_sa_season = (sb.flags.soviet_sa_season || 0) - 1
sb.flags.soviet_sb_fail = 10
ap_de(sb, "SB")
ok(sb.flags.soviet_buildup === 1, "SB 完成第一次升级")
const sbShock = data.units.find(u => u.nation === "SU" && u.type === "突击")
ok(RULES._soviet_upgrade_fire(sb, sbShock, true, "SF") === "TF",
	"第一次升级：Shock 进攻 TF")
const sbMech = data.units.find(u => u.nation === "SU" && u.type === "机步")
ok(RULES._soviet_upgrade_fire(sb, sbMech, true, "SF") === "DF",
	"第一次升级：Mech 进攻 DF")
const ko = gameSetup(20261021)
const kst = RULES._strategic_state(ko)
ok(kst.sovietOil === true && kst.sovietOilViaKazakhstan === false,
	"1939 巴库油路直连，不经哈萨克斯坦")

console.log("== ZZZ. 21.352 MF 道路战略移动 ==")
/* 北非道路链（沿铁路线）：2803 → 2902 → 3002 → 3003 → 3103 */
const ROAD_CHAIN = [ "2803", "2902", "3002", "3003", "3103" ]
function mfRoadBase(at) {
	const st = gameSetup(20261021)
	st.front_active.MF = true
	st.phase = "movement"
	st.active = "Allied Powers"
	st.turn_side = "Allied Powers"
	st.hq_orders["18"] = { kind: "activate", lv: 2 }
	st.units.find(us => us.id === "18").shq_cmd_left = 4
	const us = st.units.find(x => x.id === "255")
	us.grid = at || "2803"
	us.moved = false
	us.moved_steps = 0
	us.moves_left = 2
	us.phase_start = us.grid
	for (const h of [ "2901", "2902", "3001", "3002", "3003", "3101", "3103" ])
		st.control[h] = "AP"
	st.control[us.grid] = "AP"
	return st
}
const roadU = st => st.units.find(x => x.id === "255")
let rds = mfRoadBase("2803")
ok((RULES.view(rds, "Allied Powers").actions.mf_road_advance || []).includes("18"),
	"21.352 MF 内活跃 THQ 可下令战略道路移动")
rds = RULES.action(rds, "Allied Powers", "mf_road_advance", "18")
ok(rds.shq_advance && rds.shq_advance.mode === "road", "21.352 开启道路战略移动模式")
rds = RULES.action(rds, "Allied Powers", "select_unit", "255")
ok(roadU(rds).moves_left === 4 && roadU(rds).mf_road_move === true,
	"21.352/#4 双倍基础移动力（步兵 2→4，无视天气）")
let roadThrew = false
let roadOff = mfRoadBase("2901")
let rdsOff = RULES.action(roadOff, "Allied Powers", "mf_road_advance", "18")
rdsOff = RULES.action(rdsOff, "Allied Powers", "select_unit", "255")
try { RULES.action(rdsOff, "Allied Powers", "move", "2902") } catch (e) { roadThrew = true }
ok(roadThrew, "21.352 战略道路移动不能离开道路")
let roadBad = mfRoadBase("2901")
roadBad.control["3001"] = "AX"
let rds2 = RULES.action(roadBad, "Allied Powers", "mf_road_advance", "18")
rds2 = RULES.action(rds2, "Allied Powers", "select_unit", "255")
roadThrew = false
try { RULES.action(rds2, "Allied Powers", "move", "3001") } catch (e) { roadThrew = true }
ok(roadThrew, "21.352 战略道路移动全程须在友好领土")
const roadEng = mfRoadBase("2901")
roadEng.units.find(x => x.id === "288").grid = "3101"
let rds3 = RULES.action(roadEng, "Allied Powers", "mf_road_advance", "18")
rds3 = RULES.action(rds3, "Allied Powers", "select_unit", "255")
rds3 = RULES.action(rds3, "Allied Powers", "move", "3001")
roadThrew = false
try { RULES.action(rds3, "Allied Powers", "move", "3101") } catch (e) { roadThrew = true }
ok(roadThrew, "21.352 战略道路移动不能接战")
for (let i = 1; i < ROAD_CHAIN.length; i++)
	rds = RULES.action(rds, "Allied Powers", "move", ROAD_CHAIN[i])
ok(roadU(rds).grid === "3103" && roadU(rds).moved === true &&
	roadU(rds).mf_road_used === true,
	"21.352 沿道路走完 4 格双倍距离并标记本回合已用")
ok(rds.units.find(x => x.id === "18").shq_cmd_left === 3,
	"21.352 消耗 1 次 Supreme Move")
ok(!rds.shq_advance || rds.shq_advance.mode === "move",
	"21.352 道路模式结束后回到常规高级指挥")
roadU(rds).moved = false
roadU(rds).moves_left = 2
let rds4 = RULES.action(rds, "Allied Powers", "shq_cancel", null)
rds4 = RULES.action(rds4, "Allied Powers", "mf_road_advance", "18")
roadThrew = false
try { RULES.action(rds4, "Allied Powers", "select_unit", "255") } catch (e) { roadThrew = true }
ok(roadThrew, "21.352 每回合每单位只能一次战略道路移动")

console.log("== ZZZ2. 孤身单位不能用道路战略移动脱战 ==")
function roadBattle(extraFriend) {
	const st = mfRoadBase("2901")
	st.units.find(x => x.id === "288").grid = "2901"
	st.phase_start_engagements = [ "2901" ]
	if (extraFriend) {
		const mate = st.units.find(x => x.id === "253")
		mate.grid = "2901"
		mate.moved = false
		mate.moves_left = 2
	}
	return st
}
let lone = RULES.action(roadBattle(false), "Allied Powers", "mf_road_advance", "18")
lone = RULES.action(lone, "Allied Powers", "select_unit", "255")
roadThrew = false
try { RULES.action(lone, "Allied Powers", "move", "3001") } catch (e) { roadThrew = true }
ok(roadThrew, "21.352 孤身单位不能借战略道路移动脱战")
let pair = RULES.action(roadBattle(true), "Allied Powers", "mf_road_advance", "18")
pair = RULES.action(pair, "Allied Powers", "select_unit", "255")
let pairOk = true
try { pair = RULES.action(pair, "Allied Powers", "move", "3001") }
catch (e) { pairOk = false }
ok(pairOk && pair.units.find(x => x.id === "255").grid === "3001",
	"21.352 有友军留守时可以脱战（计入格边限额）")
ok(RULES._edge_crossings === undefined ||
	((pair.edge_crossings || {})[Object.keys(pair.edge_crossings || {})[0]] || 0) === 1,
	"21.352 脱战计入 Hexside Limit")

console.log("== ZZZ3. 5.8 THQ Supreme Move ==")
let thq = gameSetup(20261021)
thq.phase = "command"
thq.active = "Allied Powers"
thq.turn_side = "Allied Powers"
thq.sel = null
thq.hq_orders = { "18": { kind: "activate", lv: 2 }, "17": { kind: "activate", lv: 2, shq: true } }
thq.shq_cmd_left = 0
thq.units.find(us => us.id === "18").shq_cmd_left = 0
thq.units.find(us => us.id === "17").shq_cmd_left = 0
thq.units.find(us => us.id === "18").cmd_moved = true
thq.units.find(us => us.id === "17").cmd_moved = true
thq = RULES.action(thq, "Allied Powers", "confirm_command", null)
ok(thq.units.find(us => us.id === "18").shq_cmd_left === 2,
	"5.8 THQ 每 cv 1 次 Supreme Move（级 2 → 2），实际=" +
	thq.units.find(us => us.id === "18").shq_cmd_left)
ok(thq.units.find(us => us.id === "17").shq_cmd_left === 4,
	"6.6 SHQ 每 cv 2 次 Supreme Move（级 2 → 4）")
let tr = gameSetup(20261021)
tr.phase = "movement"
tr.active = "Allied Powers"
tr.turn_side = "Allied Powers"
tr.hq_orders = { "18": { kind: "activate", lv: 2 } }
tr.units.find(us => us.id === "18").shq_cmd_left = 2
tr = RULES.action(tr, "Allied Powers", "rail_transport", "18")
ok(tr.shq_advance && tr.shq_advance.mode === "rail", "5.8 THQ 可以下令铁路运输")
/* 5.7：SHQ 没有闪击，也不能提供战斗支援；高级普通/铁路移动在移动阶段提供 */
let shqCmd = gameSetup(20261021)
const shqCmdV = RULES.view(shqCmd, "Axis Powers")
ok(!(shqCmdV.actions.blitz_hq || []).includes("26") &&
	(shqCmdV.actions.activate_hq || []).includes("26"),
	"SHQ 没有闪击选项，只能常规激活")
shqCmd = RULES.action(shqCmd, "Axis Powers", "activate_hq", "26")
shqCmd = RULES.action(shqCmd, "Axis Powers", "stop", null)
shqCmd = RULES.action(shqCmd, "Axis Powers", "confirm_command", null)
const shqMoveV = RULES.view(shqCmd, "Axis Powers")
ok(shqMoveV.actions.shq_ready.includes("26") &&
	shqMoveV.actions.shq_advance.includes("26") &&
	shqMoveV.actions.rail_transport.includes("26"),
	"SHQ 移动阶段提供高级普通/铁路移动")
const shqSupport = JSON.parse(JSON.stringify(shqCmd))
shqSupport.hq_orders = { "26": { kind: "activate", lv: 3, shq: true } }
shqSupport.turn_side = "Axis Powers"
shqSupport.active = "Axis Powers"
ok(RULES.has_combat_support(shqSupport, "1423") === false,
	"SHQ 不能提供战斗支援")
shqSupport.hq_orders = { "28": { kind: "activate", lv: 3 } }
ok(RULES.has_combat_support(shqSupport, "1123") === true,
	"普通 HQ 仍可提供战斗支援")
let hr = gameSetup(20261021)
hr.phase = "hq_move"
hr.active = "Allied Powers"
hr.turn_side = "Allied Powers"
hr.hq_orders = { "18": { kind: "activate", lv: 2 } }
const hrU = hr.units.find(us => us.id === "18")
hrU.moved = false
hrU.moves_left = 1
hr = RULES.action(hr, "Allied Powers", "hq_rail", "18")
ok(hr.hq_rail && hr.hq_rail.unit === "18", "5.8 THQ 自身可铁路战略移动")
/* #3：HQ 自身战略移动上限 = 10 + 剩余指挥点×10，不含常规移动的基础 2 格 */
const hrUnit = hr.units.find(us => us.id === "18")
hrUnit.shq_cmd_left = 2
ok(RULES._rail_max_steps_of(hr, hrUnit) === 30,
	"#3 HQ 铁路战略移动上限 10 + 2×10 = 30，实际=" +
	RULES._rail_max_steps_of(hr, hrUnit))
hrUnit.shq_cmd_left = 0
ok(RULES._rail_max_steps_of(hr, hrUnit) === 10,
	"#3 指挥点耗尽时仍可移动 10 格（基础 10，非 2）")

console.log("== ZZZ4. #1 跨战线按起始格战线 / #4 道路无视地形天气 ==")
const wt = gameSetup(20261021)
const wtU = wt.units.find(us => us.id === "255")
wtU.phase_start = "1430"
wt.weather_east = "干燥"
ok(RULES._terrain_stops_unit(wt, wtU, "1430") === true,
	"#1 起始战线非降雪：沼泽格使移动停止")
wt.weather_east = "降雪"
ok(RULES._terrain_stops_unit(wt, wtU, "1430") === false,
	"#1 起始战线降雪：沼泽格不停止")
wtU.phase_start = "1013"
ok(RULES._terrain_stops_unit(wt, wtU, "1430") === true,
	"#1 跨战线移动按起始格所在战线判定天气（不受目标格战线影响）")
ok(RULES._mf_road_mp(wt, wtU) === 4,
	"#4 道路战略移动双倍基础移动力，无视天气修正")

console.log("== ZZZ5. 21.353 MF 离开道路移动 ==")
/* 非静态单位：本次移动只要有一段离开道路，速度 −1 */
let off353 = mfRoadBase("2901")
off353 = RULES.action(off353, "Allied Powers", "shq_advance", "18")
off353 = RULES.action(off353, "Allied Powers", "select_unit", "255")
off353 = RULES.action(off353, "Allied Powers", "move", "2902")
const offU = off353.units.find(x => x.id === "255")
ok(offU.grid === "2902" && offU.moves_left === 0,
	"21.353 MF 离开道路速度 −1（移动力 2 → 走 1 格即止），实际=" + offU.moves_left)
/* 沿道路移动不受 21.353 惩罚 */
let on353 = mfRoadBase("2901")
on353 = RULES.action(on353, "Allied Powers", "shq_advance", "18")
on353 = RULES.action(on353, "Allied Powers", "select_unit", "255")
on353 = RULES.action(on353, "Allied Powers", "move", "3001")
const onU = on353.units.find(x => x.id === "255")
ok(onU.grid === "3001" && onU.moves_left === 1 && !onU.mf_offroad_penalty,
	"21.353 沿道路移动不扣速度")
/* 静态单位（卫戍）：不得离开道路。用 1940-06 意大利参战后的
 * CS THQ(1) + 意大利卫戍(53) 验证（1939 开局意大利单位尚未入场）。 */
const stat = italyJoined()
stat.phase = "movement"
stat.active = "Axis Powers"
stat.turn_side = "Axis Powers"
stat.sel = null
stat.hq_orders = { "1": { kind: "activate", lv: 2 } }
stat.units.find(x => x.id === "1").shq_cmd_left = 4
const statU = stat.units.find(x => x.id === "53")
statU.grid = "2901"
statU.moved = false
statU.moved_steps = 0
statU.moves_left = 1
statU.phase_start = "2901"
for (const h of [ "2901", "2902", "3001" ])
	stat.control[h] = "AX"
let stat2 = RULES.action(stat, "Axis Powers", "shq_advance", "1")
stat2 = RULES.action(stat2, "Axis Powers", "select_unit", "53")
ok(stat2.sel === "53", "21.353 卫戍可经高级指挥选中")
roadThrew = false
try { RULES.action(stat2, "Axis Powers", "move", "2902") } catch (e) { roadThrew = true }
ok(roadThrew, "21.353 静态单位在 MF 不能离开道路")
stat2 = RULES.action(stat2, "Axis Powers", "move", "3001")
ok(stat2.units.find(x => x.id === "53").grid === "3001",
	"21.353 静态单位可以沿道路移动")

console.log("== ZZZ6. 5.8 HQ 自身在 MF 沿道路战略移动 ==")
function hqRoadBase(at) {
	const st = gameSetup(20261021)
	st.phase = "hq_move"
	st.active = "Allied Powers"
	st.turn_side = "Allied Powers"
	st.sel = null
	st.hq_orders = { "18": { kind: "activate", lv: 2 } }
	const us = st.units.find(x => x.id === "18")
	us.grid = at
	us.moved = false
	us.moved_steps = 0
	us.moves_left = 1
	us.shq_cmd_left = 2
	for (const h of ROAD_CHAIN)
		st.control[h] = "AP"
	return st
}
let hqR = hqRoadBase("2803")
ok((RULES.view(hqR, "Allied Powers").actions.hq_road || []).includes("18"),
	"5.8 MF 内活跃 THQ 可自身沿道路战略移动")
hqR = RULES.action(hqR, "Allied Powers", "hq_road", "18")
ok(hqR.hq_rail && hqR.hq_rail.mode === "road" && hqR.sel === "18",
	"5.8 进入道路战略移动模式")
ok((RULES.view(hqR, "Allied Powers").actions.rail_move || []).includes("3103"),
	"5.8 落点包含道路 4 格外的 3103")
hqR = RULES.action(hqR, "Allied Powers", "rail_move", "3103")
const hqR18 = hqR.units.find(x => x.id === "18")
ok(hqR18.grid === "3103" && hqR18.moved === true,
	"5.8 HQ 沿 MF 道路战略移动 4 格")
ok(hqR18.shq_cmd_left === 0 && !hqR.hq_orders["18"] && hqR18.rail_loaded === true,
	"5.8 道路战略移动与铁路一致：移动后停止激活")
ok(RULES._hq_road_cost(10) === 0 && RULES._hq_road_cost(11) === 1 &&
	RULES._hq_road_cost(21) === 2, "5.8 每超出 10 格消耗 1 次 Supreme Move")
let hqRBad = hqRoadBase("1013")
roadThrew = false
try { RULES.action(hqRBad, "Allied Powers", "hq_road", "18") } catch (e) { roadThrew = true }
ok(roadThrew, "5.8 只有 MF 内的 HQ 可以沿道路战略移动")

console.log("== ZZZ7. 14.x 伞兵 ==")
/* 1939 初设没有伞兵在场（均为后续增援），测试时手工放入 1 枚英军伞兵 */
const paraDef = data.units.find(u => u.nation === "BR" && u.type === "伞兵")
function withPara() {
	const st = gameSetup(20261021)
	st.units.push({
		id: paraDef.id, grid: "1013", level: 2, moves_left: 2, moved: false,
		moved_steps: 0, phase_start: "1013", entry: 999,
	})
	return st
}
const par = withPara()
const pgSide = RULES._side_of_unit(paraDef)
ok(RULES._para_is_grounded(par, paraDef) === false, "14.6 初始未 Grounded")
/* 14.21 / 21.392 / 21.472：MF / NF 禁止空降 */
const mfTargets = RULES._airdrop_targets(par, "2901", 8)
ok(mfTargets.length > 0 &&
	mfTargets.every(h => ![ "MF", "NF" ].includes(RULES._grand_front_of_hex(h))),
	"14.21 空降目标不含 MF / NF")
/* 14.6：德国伞兵在盟军空中优势下自动 Grounded */
const airG44 = atMonth(1944, 6)
const airG43 = atMonth(1943, 6)
const gePara = data.units.find(u => u.nation === "GE" && u.type === "伞兵")
ok(!!gePara && RULES._para_is_grounded(airG44, gePara) === true,
	"14.6 盟军空中优势 → 德国伞兵自动 Grounded")
ok(!!gePara && RULES._para_is_grounded(airG43, gePara) === false,
	"14.6 空中优势前德国伞兵未 Grounded")
/* 14.6：自愿 Grounding + 重建成本减半 */
const pg = withPara()
pg.phase = "production"
pg.active = "Allied Powers"
pg.turn_side = "Allied Powers"
pg.de_done = { AP: true, AX: true }
const costBefore = RULES._unit_cost_total(pg, pgSide, paraDef, "1013", true)
const pgAfter = RULES.action(pg, "Allied Powers", "ground_paras", null)
ok(pgAfter.paras_grounded && pgAfter.paras_grounded[pgSide] === true,
	"14.6 生产阶段可自愿 Grounded 本方伞兵")
const costAfter = RULES._unit_cost_total(pgAfter, pgSide, paraDef, "1013", true)
ok(costAfter === Math.ceil(costBefore / 2),
	"14.6 Grounded 后重建成本减半（" + costBefore + "→" + costAfter + "）")
ok(RULES._para_is_grounded(pgAfter, paraDef) === true, "14.6 Grounding 生效")
/* 14.5 Linkup：所在格友方即会合；否则无接应则被消灭 */
const lk = withPara()
const lkU = lk.units.find(us => us.id === paraDef.id)
lk.control[lkU.grid] = pgSide
lkU.airdrop_unit = true
RULES._airdrop_meetup_check(lk)
ok(lk.units.some(us => us.id === lkU.id) && lkU.airdrop_unit === false,
	"14.5 散布伞兵在友方格 → 会合并恢复")
const lk2 = withPara()
const lk2U = lk2.units.find(us => us.id === paraDef.id)
/* 选一个空无一人的格子，避免同格友军触发会合 */
const emptyHex = lk2.playable.find(h => !lk2.units.some(x => x.grid === h))
lk2U.grid = emptyHex
lk2U.phase_start = emptyHex
lk2U.airdrop_unit = true
lk2.control[emptyHex] = "AX"
for (const n of data.neighbors[emptyHex])
	lk2.control[n] = "AX"
RULES._airdrop_meetup_check(lk2)
ok(!lk2.playable.includes(lk2U.grid), "14.5 未会合的散布伞兵被消灭")
/* 14.3：散布中的伞兵不能移动 */
const dm = withPara()
dm.phase = "blitz_move"
dm.active = "Allied Powers"
dm.turn_side = "Allied Powers"
const dmU = dm.units.find(us => us.id === paraDef.id)
dmU.airdrop_unit = true
dmU.moved = false
dmU.moves_left = 2
dmU.phase_start = dmU.grid
let dmThrew = false
try { RULES.action(dm, "Allied Powers", "move", data.neighbors[dmU.grid][0]) }
catch (e) { dmThrew = true }
ok(dmThrew, "14.3 散布中的伞兵不能移动")

console.log("== ZZZ8. 14.41/14.42 空降突击与闪击空降 ==")
/* 14.41/14.42：突击击退骰区间 */
const ap = withPara()
const apU = ap.units.find(us => us.id === paraDef.id)
const fortHex = Object.keys(data.geography.cities).find(h =>
	data.geography.cities[h].some(c => c.fortress === true))
ap.battles = { [apU.grid]: "assault" }
ap.weather_east = "干燥"
ap.weather_west = "干燥"
apU.airdrop_unit = true
ok(RULES._assault_push_range(ap, apU.grid) === 1, "14.42 空降突击（可组合河流/海上）击退骰为 1")
apU.airdrop_unit = false
ok(RULES._assault_push_range(ap, apU.grid) === 2, "7.62 普通突击击退骰为 1-2")
const apF = withPara()
const apFU = apF.units.find(us => us.id === paraDef.id)
apF.battles = { [fortHex]: "assault" }
apFU.grid = fortHex
apFU.airdrop_unit = true
apF.units.push({ id: "331", grid: fortHex, level: 2, moves_left: 0, moved: true, entry: 901 })
ok(RULES._assault_push_range(apF, fortHex) === 3, "14.41 空降突击要塞击退骰为 1-3")
const sparesRs = { loser: "def", hex: fortHex, total: 2, taken: 0 }
ok(RULES._air_assault_spares_forts(apF, sparesRs) === true,
	"14.41 空降突击要塞：Fort 单位不受伤害")
/* 14.4：空降 HQ 不提供战斗支援 */
const paraSup = withPara()
paraSup.hq_orders = { "18": { kind: "airdrop", lv: 2 } }
ok(RULES.has_combat_support(paraSup, apU.grid) === false, "14.4 空降 HQ 不提供战斗支援")
/* 14.21：闪击空降 HQ 两阶段各一次 */
let bd = gameSetup(20261021)
bd.phase = "command"
bd.active = "Axis Powers"
bd.turn_side = "Axis Powers"
bd.sel = null
const bdHq = bd.units.find(us => us.id === "25")
const geParas = data.units.filter(u => u.nation === "GE" && u.type === "伞兵")
geParas.forEach((p, i) => {
	bd.units.push({ id: p.id, grid: bdHq.grid, level: 2, moves_left: 2, moved: false,
		moved_steps: 0, phase_start: bdHq.grid, entry: 900 + i })
})
bd = RULES.action(bd, "Axis Powers", "airdrop_hq_blitz", "25")
ok(bd.hq_orders["25"] && bd.hq_orders["25"].blitz === true, "14.21 可下达闪击空降命令")
bd = RULES.action(bd, "Axis Powers", "confirm_command", null)
bd = RULES.action(bd, "Axis Powers", "airdrop", "25")
const bdTgt = RULES._airdrop_targets(bd, bdHq.grid, 6)[0]
bd = RULES.action(bd, "Axis Powers", "select_unit", geParas[0].id)
bd = RULES.action(bd, "Axis Powers", "airdrop_move", bdTgt)
ok(bd.airdrop_hq === "25" && bd.airdrop_drops["25"] === 1,
	"14.21 第 1 次空降后 HQ 保留到闪击阶段")
bd.phase = "blitz_move"
bd = RULES.action(bd, "Axis Powers", "airdrop", "25")
bd.units.find(us => us.id === geParas[1].id).moved = false
bd.units.find(us => us.id === geParas[1].id).moves_left = 2
bd = RULES.action(bd, "Axis Powers", "select_unit", geParas[1].id)
bd = RULES.action(bd, "Axis Powers", "airdrop_move", bdTgt)
ok(bd.airdrop_drops["25"] === 2 && bd.airdrop_hq === null,
	"14.21 闪击阶段第 2 次空降后命令用尽")
/* 14.21：空降 HQ 的激活只能用于空降，不能部署/普通闪击 */
ok(RULES._hq_can_move_in_hq_phase(bd, bd.units.find(us => us.id === "25")) === false,
	"14.21 空降 HQ 不能在 HQ 移动环节部署")
/* 14.5 NOTE：散布伞兵断补不额外惩罚（只由 Linkup 判定）。
 * 参考格取一个 AP 控制但不在补给覆盖内的地图格。 */
function paraSupplyState(dispersed) {
	const st = withPara()
	st.phase = "supply"
	st.active = "Axis Powers"
	st.turn_side = "Axis Powers"
	const cov = RULES._supply_coverage(st, "AP")
	const refGrid = st.playable.find(h => st.control[h] === "AP" &&
		!cov.has(h) && [ "3441", "3744", "3645" ].indexOf(h) === -1) || "3240"
	const us = st.units.find(x => x.id === paraDef.id)
	us.grid = refGrid
	us.phase_start = refGrid
	us.airdrop_unit = dispersed
	return { st, us }
}
const supA = paraSupplyState(true)
const supALv = supA.us.level
RULES._resolve_supply(supA.st)
ok(supA.us.level === supALv && !(supA.st.out_of_supply || {})[supA.us.id],
	"14.5 散布伞兵断补不掉兵力（只看 Linkup）")
const supB = paraSupplyState(false)
RULES._resolve_supply(supB.st)
ok((supB.st.out_of_supply || {})[supB.us.id] === true,
	"14.5 对照：非散布伞兵在同一格断补会标记断补")

console.log("== ZZZ9. 16.81/16.82 战意（War Weariness） ==")
const wwL = gameSetup(20261021)
const roHexes = Object.keys(data.geography.cells).filter(h =>
	data.geography.cells[h].nation === "罗马尼亚")
const wwL0 = RULES._war_weariness(wwL, "罗马尼亚")
wwL.control[roHexes[0]] = "AP"
wwL.control[roHexes[1]] = "AP"
const wwL1 = RULES._war_weariness(wwL, "罗马尼亚")
ok(wwL1 === wwL0 + 2, "16.82 陆上卫星国：每 1 个敌方控制 hex 计 1（" +
	wwL0 + "→" + wwL1 + "）")
const wwM = gameSetup(20261021)
const itHexes = Object.keys(data.geography.cells).filter(h =>
	data.geography.cells[h].nation === "意大利")
const itInland = itHexes.find(h =>
	(((data.geography.cells[h] || {}).terrain) || []).indexOf("大港口") === -1)
const wwM0 = RULES._war_weariness(wwM, "意大利")
wwM.control[itInland] = "AP"
ok(RULES._war_weariness(wwM, "意大利") === wwM0,
	"16.81 海上卫星国：内陆 hex 不计战意")

console.log("== ZZZ10. 16.72/16.721 停战与撤军 ==")
let arm = gameSetup(20261021)
arm.phase = "diplomacy"
arm.active = "Allied Powers"
arm.turn_side = "Allied Powers"
arm.de_done = { AP: false, AX: false }
arm.demoralized = { 法国: true }        /* 20.44：崩溃后才可提议 */
ok((RULES.view(arm, "Allied Powers").actions.offer_armistice || []).includes("法国"),
	"16.72 盟军可提议法国停战")
/* 提议方留在停战国境内的部队：无法撤离则被消灭（16.721） */
arm.units.find(x => x.id === "253").grid = "1514"
arm = RULES.action(arm, "Allied Powers", "offer_armistice", "法国")
ok(arm.armistice && arm.armistice.status === "pending" && arm.active === "Axis Powers",
	"16.72 停战提议交由轴心立即答复")
arm = RULES.action(arm, "Axis Powers", "armistice_accept", null)
ok(arm.defeated && arm.defeated["法国"] === true, "16.72 接受停战 → 法国停战/投降")
ok(arm.units.find(x => x.id === "253").grid !== "1514",
	"16.721 无法撤出停战国的部队被消灭")
ok(arm.armistice_used && arm.armistice_used["法国"] === true, "16.72 停战提议每局一次")
arm.phase = "diplomacy"
arm.active = "Allied Powers"
ok(!(RULES.view(arm, "Allied Powers").actions.offer_armistice || []).includes("法国"),
	"16.72 已用过的停战提议不再出现")

console.log("== ZZZ11. 16.71/20.44/20.45/16.73 ==")
/* 20.44 法国士气崩溃条件 */
const frD = atMonth(1939, 10)
ok(RULES._is_demoralized(frD, "法国", "AX") === false, "20.44 波兰未战败时法国不崩溃")
frD.defeated = { 波兰: true }
ok(RULES._is_demoralized(frD, "法国", "AX") === false, "20.44 仅波兰战败不足以崩溃")
frD.control["1514"] = "AX"
ok(RULES._is_demoralized(frD, "法国", "AX") === true, "20.44 波兰战败 + 轴心占巴黎 → 法国崩溃")
/* 16.73 Exploitation：需满一个完整冬季（12–5 月） */
const exW = atMonth(1939, 10)
exW.exploited_pending = { 法国: 1939 * 12 + 9 }
exW.exploited = {}
RULES._update_exploitation(exW)
ok(!exW.exploited["法国"], "16.73 击败当月不 exploited")
const exMay = atMonth(1940, 5)
exMay.exploited_pending = { 法国: 1939 * 12 + 9 }
exMay.exploited = {}
RULES._update_exploitation(exMay)
ok(!exMay.exploited["法国"], "16.73 冬季未结束（1940-05）仍不 exploited")
const exJun = italyJoined()
exJun.exploited_pending = { 法国: 1939 * 12 + 9 }
exJun.exploited = {}
RULES._update_exploitation(exJun)
ok(exJun.exploited["法国"] === true, "16.73 满一个冬季后（1940-06）exploited")
/* 20.45 Solidarity：法国崩溃后同盟政治判定，两次失败 → 强制停战 */
function solidarityState() {
	const st = atMonth(1939, 10)
	st.defeated = { 波兰: true }
	st.control["1514"] = "AX"
	st.demoralized = { 法国: true }
	st.flags = {}
	/* 清空英军 → BEF Commitment 0 → 掷点必 >= 0，必定失败 */
	st.units = st.units.filter(us => data.units.find(u => u.id === us.id).nation !== "BR")
	return st
}
const solA = solidarityState()
ok(RULES._bef_commitment(solA) === 0, "20.45 无 BEF → Commitment 0")
RULES._run_politics(solA, "Allied Powers")
ok(solA.flags.solidarity_fails === 1 && solA.flags.petain === true,
	"20.45 第 1 次 Solidarity 失败 → 贝当政权")
RULES._run_politics(solA, "Allied Powers")
ok(solA.flags.solidarity_fails >= 2 && solA.flags.armistice_forced === true,
	"20.45 第 2 次失败 → 强制提议法国停战")
ok(!(solA.defeated && solA.defeated["法国"]),
	"20.45 法国士气崩溃不会直接投降（战意只对轴心卫星国生效）")

console.log("== ZZZ12. 9.11 铁路轮渡 ==")
/* 数据：5 条轮渡边 = 铁路 + 海峡 + 渡运；把丹麦一线控制权设为 AX 便于测试 */
function ferryState() {
	const st = gameSetup(20261021)
	for (const h of [ "0819", "0919", "0920", "0921" ])
		st.control[h] = "AX"
	st.phase = "movement"
	st.active = "Axis Powers"
	st.turn_side = "Axis Powers"
	return st
}
const fm = RULES._rail_moves_of(ferryState(), "AX", "0819", 0)
ok(fm.get("0919") === 1, "9.11 铁路到欧登赛 1 次，实际=" + fm.get("0919"))
ok(fm.get("0920") === 2, "9.11 过哥本哈根轮渡共 2 次，实际=" + fm.get("0920"))
ok(fm.get("0921") === 3, "9.11 连过两条轮渡共 3 次，实际=" + fm.get("0921"))
ok(RULES._rail_moves_of(ferryState(), "AX", "0919", 0).get("0920") === 1,
	"9.11 只过轮渡 1 次（停轮渡格 → 过海峡）")

let fr = ferryState()
const frU = fr.units.find(us => us.id === "288")
frU.grid = "0819"; frU.moved = false; frU.moves_left = 2
fr.units.find(us => us.id === "26").shq_cmd_left = 3
fr.shq_advance = { shq: "26", unit: null, mode: "rail" }
fr.sel = "288"
fr = RULES.action(fr, "Axis Powers", "rail_move", "0920")
ok(fr.units.find(us => us.id === "288").grid === "0920" &&
	fr.units.find(us => us.id === "26").shq_cmd_left === 1,
	"9.11 过轮渡扣 2 次 Supreme Move")

let fr2 = ferryState()
const fr2U = fr2.units.find(us => us.id === "288")
fr2U.grid = "0819"; fr2U.moved = false; fr2U.moves_left = 2
fr2.units.find(us => us.id === "26").shq_cmd_left = 1
fr2.shq_advance = { shq: "26", unit: null, mode: "rail" }
fr2.sel = "288"
let fr2Err = ""
try { RULES.action(fr2, "Axis Powers", "rail_move", "0920") } catch (e) { fr2Err = e.message }
ok(/高级指挥数不足/.test(fr2Err), "9.11 次数不足时禁止过轮渡")

/* 1.371：跨海峡必须起步一侧、止步另一侧 */
let fl = ferryState()
const flU = fl.units.find(us => us.id === "288")
flU.grid = "0919"; flU.moved = false; flU.moves_left = 3; flU.moved_steps = 0; flU.phase_start = "0919"
fl.sel = "288"
fl = RULES.action(fl, "Axis Powers", "move", "0920")
ok(fl.units.find(us => us.id === "288").grid === "0920" &&
	(fl.units.find(us => us.id === "288").moves_left || 0) === 0,
	"1.371 跨海峡必须止步对岸")

let fl2 = ferryState()
const fl2U = fl2.units.find(us => us.id === "288")
fl2U.grid = "0919"; fl2U.moved = false; fl2U.moves_left = 3; fl2U.moved_steps = 1; fl2U.phase_start = "0919"
fl2.sel = "288"
let fl2Err = ""
try { RULES.action(fl2, "Axis Powers", "move", "0920") } catch (e) { fl2Err = e.message }
ok(/海峡/.test(fl2Err), "1.371 跨海峡只能在移动第一步")

console.log("== ZZZ13. 高级指挥 / Area / 撤离 交互 ==")
/* 18.x：Area 移动目标不能是自身 */
let zz13ar = gameSetup(20261021)
zz13ar.phase = "movement"; zz13ar.active = "Soviet Union"; zz13ar.turn_side = "Soviet Union"
zz13ar.units.find(us => us.id === "8").shq_cmd_left = 3
zz13ar.shq_advance = { shq: "8", unit: "171", mode: "normal" }
zz13ar.sel = "171"
const zz13arV = RULES.view(zz13ar, "Soviet Union")
ok(JSON.stringify(zz13arV.actions.area_move) === JSON.stringify([ "索罗卡", "约恩苏" ]),
	"Area 移动目标不含自身，实际=" + JSON.stringify(zz13arV.actions.area_move))

/* 高级指挥可选地图外 Area 单位，并按 Supreme Move 计费 */
let zz13adv = gameSetup(20261021)
zz13adv.phase = "movement"; zz13adv.active = "Soviet Union"; zz13adv.turn_side = "Soviet Union"
zz13adv.units.find(us => us.id === "8").shq_cmd_left = 3
zz13adv.shq_advance = { shq: "8", unit: null, mode: "normal" }
const zz13advV = RULES.view(zz13adv, "Soviet Union")
ok((zz13advV.actions.select_unit || []).includes("171"), "高级指挥可选北极 Area 单位 171")
zz13adv = RULES.action(zz13adv, "Soviet Union", "select_unit", "171")
const zz13advV2 = RULES.view(zz13adv, "Soviet Union")
ok((zz13advV2.actions.area_move || []).includes("索罗卡"), "选中 Area 单位后给出 Area 移动目标")
zz13adv = RULES.action(zz13adv, "Soviet Union", "area_move", "索罗卡")
ok(zz13adv.units.find(us => us.id === "171").grid === "AREA:索罗卡" &&
	zz13adv.units.find(us => us.id === "8").shq_cmd_left < 3,
	"高级指挥下 Area 移动消耗 Supreme Move")

/* 15.55：点选单位后直接给出撤离目标，点目标即可撤离（目标港需 Invasion HQ） */
let zz13ev = gameSetup(20261021)
zz13ev.phase = "movement"; zz13ev.active = "Allied Powers"; zz13ev.turn_side = "Allied Powers"
zz13ev.hq_orders = { "17": { kind: "invasion", lv: 3 } }
zz13ev.units.find(us => us.id === "17").grid = "1013"
const zz13evU = zz13ev.units.find(us => us.id === "242")
zz13evU.grid = "1014"; zz13evU.moved = false; zz13evU.moves_left = 2
zz13ev.sel = "242"
const zz13evV = RULES.view(zz13ev, "Allied Powers")
ok((zz13evV.actions.sea_evac_to || []).includes("1013"), "选中海岸单位后给出撤离目标港")
zz13ev = RULES.action(zz13ev, "Allied Powers", "sea_evac_to", "1013")
ok(zz13ev.units.find(us => us.id === "242").grid === "1013", "点目标港直接完成撤离（无需按钮）")

/* 9.11：铁路轮渡提示 */
let zz13rn = gameSetup(20261021)
for (const h of [ "0819", "0919", "0920" ]) zz13rn.control[h] = "AX"
zz13rn.phase = "movement"; zz13rn.active = "Axis Powers"; zz13rn.turn_side = "Axis Powers"
const zz13rnU = zz13rn.units.find(us => us.id === "288")
zz13rnU.grid = "0819"; zz13rnU.moved = false; zz13rnU.moves_left = 2
zz13rn.units.find(us => us.id === "26").shq_cmd_left = 3
zz13rn.shq_advance = { shq: "26", unit: null, mode: "rail" }
zz13rn.sel = "288"
const zz13rnV = RULES.view(zz13rn, "Axis Powers")
ok((zz13rnV.actions.rail_move_note || {})["0920"] === "含轮渡，需 2 次",
	"铁路目标提示含轮渡次数，实际=" + JSON.stringify((zz13rnV.actions.rail_move_note || {})["0920"]))

console.log("== ZZZ14. 18.331 Area 指挥范围 / 不部署 ==")
/* 地图外 Area 内的 HQ：无法部署一格，必须有「不部署」才能结束指挥阶段 */
let zz14c = gameSetup(20261021)
zz14c.phase = "command"; zz14c.active = "Soviet Union"; zz14c.turn_side = "Soviet Union"
zz14c = RULES.action(zz14c, "Soviet Union", "activate_hq", "13")
const zz14v = RULES.view(zz14c, "Soviet Union")
ok(zz14v.actions.stop === "不部署" && zz14v.actions.confirm_command === false,
	"Area 内 HQ 提供「不部署」")
zz14c = RULES.action(zz14c, "Soviet Union", "stop", null)
ok(RULES.view(zz14c, "Soviet Union").actions.confirm_command === true,
	"不部署后可结束指挥阶段")

/* 18.331：普通 HQ 指挥范围覆盖的 Area 单位可 March（Route 计入指挥距离） */
let zz14m = gameSetup(20261021)
zz14m.phase = "command"; zz14m.active = "Soviet Union"; zz14m.turn_side = "Soviet Union"
zz14m = RULES.action(zz14m, "Soviet Union", "activate_hq", "407")
zz14m = RULES.action(zz14m, "Soviet Union", "stop", null)
zz14m = RULES.action(zz14m, "Soviet Union", "confirm_command", null)
ok(zz14m.units.find(us => us.id === "171").moves_left === 2,
	"Area 单位在移动阶段获得移动力（实际=" +
	zz14m.units.find(us => us.id === "171").moves_left + "）")

let zz14a = gameSetup(20261021)
zz14a.phase = "movement"; zz14a.active = "Soviet Union"; zz14a.turn_side = "Soviet Union"
zz14a.units.find(us => us.id === "407").grid = "0334"
zz14a.hq_orders = { "407": { kind: "activate", lv: 3 } }
const zz14u = zz14a.units.find(us => us.id === "171")
zz14u.moves_left = 3; zz14u.moved = false
ok((RULES.view(zz14a, "Soviet Union").actions.select_unit || []).includes("171"),
	"普通 HQ 指挥范围内可选地图外 Area 单位")
zz14a = RULES.action(zz14a, "Soviet Union", "select_unit", "171")
ok((RULES.view(zz14a, "Soviet Union").actions.area_move || []).includes("约恩苏"),
	"选中 Area 单位后可 March 短 Route")
zz14a = RULES.action(zz14a, "Soviet Union", "area_move", "约恩苏")
ok(zz14a.units.find(us => us.id === "171").grid === "AREA:约恩苏",
	"March 到达相邻 Area")

/* 普通 HQ 不能下令 Area 铁路运输（18.32） */
let zz14r = gameSetup(20261021)
zz14r.phase = "movement"; zz14r.active = "Soviet Union"; zz14r.turn_side = "Soviet Union"
zz14r.units.find(us => us.id === "407").grid = "0334"
zz14r.hq_orders = { "407": { kind: "activate", lv: 3 } }
const zz14ru = zz14r.units.find(us => us.id === "171")
zz14ru.moves_left = 3; zz14ru.moved = false
zz14r.sel = "171"
let zz14err = ""
try { RULES.action(zz14r, "Soviet Union", "area_move", "索罗卡") } catch (e) { zz14err = e.message }
ok(/SHQ\/THQ/.test(zz14err), "普通 HQ 不能下令 Area 铁路运输，实际=" + zz14err)

console.log("== ZZZ15. SHQ 高级指挥 Area 单位（普通/铁路） ==")
let zz15n = gameSetup(20261021)
zz15n.phase = "movement"; zz15n.active = "Soviet Union"; zz15n.turn_side = "Soviet Union"
zz15n.units.find(us => us.id === "8").shq_cmd_left = 3
zz15n.shq_advance = { shq: "8", unit: null, mode: "normal" }
ok((RULES.view(zz15n, "Soviet Union").actions.select_unit || []).includes("171"),
	"高级指挥（普通）可选 Area 单位")

let zz15r = gameSetup(20261021)
zz15r.phase = "movement"; zz15r.active = "Soviet Union"; zz15r.turn_side = "Soviet Union"
zz15r.units.find(us => us.id === "8").shq_cmd_left = 3
zz15r.shq_advance = { shq: "8", unit: null, mode: "rail" }
ok((RULES.view(zz15r, "Soviet Union").actions.select_unit || []).includes("171"),
	"高级指挥（铁路）可选 Area 单位")
zz15r = RULES.action(zz15r, "Soviet Union", "select_unit", "171")
const zz15v = RULES.view(zz15r, "Soviet Union")
ok((zz15v.actions.area_move || []).includes("索罗卡"),
	"铁路模式把 Area 直接列为铁路目标")
zz15r = RULES.action(zz15r, "Soviet Union", "area_move", "索罗卡")
const zz15u = zz15r.units.find(us => us.id === "171")
ok(zz15u.grid === "AREA:索罗卡" && zz15u.rail_loaded === true &&
	zz15u.moved === true, "一次点击完成铁路进入 Area")
ok(zz15r.units.find(us => us.id === "8").shq_cmd_left === 1,
	"Area 铁路同样参与半效判定：消耗 2 次 Supreme Move（该 Area 属 WF，STAVKA 在 EF）")
ok(!(RULES.view(zz15r, "Soviet Union").actions.select_unit || []).includes("171"),
	"铁路运输后本回合不能再运输")

console.log("== ZZZ16. 18.x Area 点选式移动 ==")
let zz16 = gameSetup(20261021)
zz16.phase = "movement"; zz16.active = "Soviet Union"; zz16.turn_side = "Soviet Union"
zz16.units.find(us => us.id === "407").grid = "0334"
zz16.hq_orders = { "407": { kind: "activate", lv: 3 } }
const zz16u = zz16.units.find(us => us.id === "171")
zz16u.moves_left = 3; zz16u.moved = false
zz16 = RULES.action(zz16, "Soviet Union", "select_unit", "171")
const zz16v = RULES.view(zz16, "Soviet Union")
ok((zz16v.actions.area_move || []).includes("约恩苏"), "Area 单位点选后给出 Area 移动目标")
ok((zz16v.actions.area_exit_to || []).includes("0334"), "Area 单位点选后给出地图出口目标")
zz16 = RULES.action(zz16, "Soviet Union", "area_exit_to", "0334")
ok(zz16.units.find(us => us.id === "171").grid === "0334", "点地图出口格离开 Area")

const zz16b = zz16.units.find(us => us.id === "171")
zz16b.moved = false; zz16b.moves_left = 3
zz16 = RULES.action(zz16, "Soviet Union", "select_unit", "171")
const zz16v2 = RULES.view(zz16, "Soviet Union")
ok((zz16v2.actions.area_enter || []).includes("彼得罗扎沃茨克"), "地图单位点选后给出进入 Area 目标")
zz16 = RULES.action(zz16, "Soviet Union", "area_enter", "彼得罗扎沃茨克")
ok(zz16.units.find(us => us.id === "171").grid === "AREA:彼得罗扎沃茨克", "点 Area 进入")

console.log("== ZZZ17. Area 进出按 March / DoubleMarch ==")
/* Area → 地图：普通移动 = March，不按移动力，移动后结束 */
let zz17a = gameSetup(20261021)
zz17a.phase = "movement"; zz17a.active = "Soviet Union"; zz17a.turn_side = "Soviet Union"
zz17a.units.find(us => us.id === "407").grid = "0334"
zz17a.hq_orders = { "407": { kind: "activate", lv: 3 } }
const zz17au = zz17a.units.find(us => us.id === "171")
zz17au.moves_left = 3; zz17au.moved = false
zz17a = RULES.action(zz17a, "Soviet Union", "select_unit", "171")
zz17a = RULES.action(zz17a, "Soviet Union", "area_exit_to", "0334")
ok(zz17au.grid === "0334" && zz17au.moved === true &&
	zz17au.moves_left === 3, "Area→地图按 March 处理（不扣移动力，移动结束）")

/* 地图 → Area：普通移动 = March */
let zz17b = gameSetup(20261021)
zz17b.phase = "movement"; zz17b.active = "Soviet Union"; zz17b.turn_side = "Soviet Union"
zz17b.units.find(us => us.id === "407").grid = "0334"
zz17b.hq_orders = { "407": { kind: "activate", lv: 3 } }
const zz17bu = zz17b.units.find(us => us.id === "171")
zz17bu.grid = "0334"; zz17bu.moves_left = 4; zz17bu.moved = false
zz17b = RULES.action(zz17b, "Soviet Union", "select_unit", "171")
zz17b = RULES.action(zz17b, "Soviet Union", "area_enter", "彼得罗扎沃茨克")
ok(zz17bu.grid === "AREA:彼得罗扎沃茨克" && zz17bu.moved === true,
	"地图→Area 按 March 处理（移动结束）")

/* Long Route（5 格）= DoubleMarch：普通 HQ 不能下令 */
let zz17l = gameSetup(20261021)
zz17l.phase = "movement"; zz17l.active = "Soviet Union"; zz17l.turn_side = "Soviet Union"
zz17l.units.find(us => us.id === "407").grid = "0334"
zz17l.hq_orders = { "407": { kind: "activate", lv: 3 } }
const zz17lu = zz17l.units.find(us => us.id === "171")
zz17lu.moves_left = 3; zz17lu.moved = false
zz17l = RULES.action(zz17l, "Soviet Union", "select_unit", "171")
ok(!(RULES.view(zz17l, "Soviet Union").actions.area_move || []).includes("索罗卡"),
	"普通 HQ 不能指挥 Long Route（DoubleMarch）")
let zz17lerr = ""
try { RULES.action(zz17l, "Soviet Union", "area_move", "索罗卡") } catch (e) { zz17lerr = e.message }
ok(/DoubleMarch|Long Route/.test(zz17lerr), "Long Route 需 SHQ/THQ 以 DoubleMarch 移动")

/* 铁路：Area → 地图后继续沿地图铁路网运输 */
let zz17r = gameSetup(20261021)
zz17r.phase = "movement"; zz17r.active = "Soviet Union"; zz17r.turn_side = "Soviet Union"
zz17r.units.find(us => us.id === "8").shq_cmd_left = 5
zz17r.shq_advance = { shq: "8", unit: null, mode: "rail" }
const zz17ru = zz17r.units.find(us => us.id === "171")
zz17ru.grid = "AREA:彼得罗扎沃茨克"; zz17ru.moved = false; zz17ru.rail_loaded = false
zz17r = RULES.action(zz17r, "Soviet Union", "select_unit", "171")
zz17r = RULES.action(zz17r, "Soviet Union", "rail_move", "0334")
ok(zz17ru.grid === "0334" && zz17ru.rail_loaded === true && zz17ru.moved === true,
	"一次点击铁路离开 Area 到地图格")
ok(!(RULES.view(zz17r, "Soviet Union").actions.select_unit || []).includes("171"),
	"铁路运输后本回合不能再运输")

console.log("== ZZZ18. 高级铁路运输直达地图外 Area ==")
let zz18 = gameSetup(20261021)
zz18.phase = "command"; zz18.active = "Soviet Union"; zz18.turn_side = "Soviet Union"
zz18 = RULES.action(zz18, "Soviet Union", "activate_hq", "8")
zz18 = RULES.action(zz18, "Soviet Union", "stop", null)
zz18 = RULES.action(zz18, "Soviet Union", "confirm_command", null)
zz18 = RULES.action(zz18, "Soviet Union", "rail_transport", "8")
const zz18u = zz18.units.find(us => us.id === "171")
zz18u.grid = "1037"; zz18u.moved = false; zz18u.rail_loaded = false; zz18u.moves_left = 2
zz18 = RULES.action(zz18, "Soviet Union", "select_unit", "171")
const zz18v = RULES.view(zz18, "Soviet Union")
ok((zz18v.actions.area_enter || []).includes("彼得罗扎沃茨克"),
	"铁路运输可直接把 Area 作为目标")
ok((zz18v.actions.rail_move || []).includes("0334"),
	"同一目标列表里也包含地图内铁路格")
const zz18cmd = zz18.units.find(us => us.id === "8").shq_cmd_left
zz18 = RULES.action(zz18, "Soviet Union", "area_enter", "彼得罗扎沃茨克")
ok(zz18u.grid === "AREA:彼得罗扎沃茨克" && zz18u.rail_loaded === true &&
	zz18u.moved === true, "一次点击完成铁路进入 Area")
ok(zz18.units.find(us => us.id === "8").shq_cmd_left < zz18cmd,
	"铁路进入 Area 按总格数扣指挥点")

console.log("== ZZZ19. 高级铁路运输离开 Area ==")
let zz19 = gameSetup(20261021)
zz19.phase = "command"; zz19.active = "Soviet Union"; zz19.turn_side = "Soviet Union"
zz19 = RULES.action(zz19, "Soviet Union", "activate_hq", "8")
zz19 = RULES.action(zz19, "Soviet Union", "stop", null)
zz19 = RULES.action(zz19, "Soviet Union", "confirm_command", null)
zz19 = RULES.action(zz19, "Soviet Union", "rail_transport", "8")
const zz19u = zz19.units.find(us => us.id === "171")
zz19u.grid = "AREA:彼得罗扎沃茨克"; zz19u.moved = false; zz19u.rail_loaded = false
zz19 = RULES.action(zz19, "Soviet Union", "select_unit", "171")
const zz19v = RULES.view(zz19, "Soviet Union")
const zz19far = (zz19v.actions.rail_move || []).find(h => h !== "0334")
ok(!!zz19far, "铁路模式下列出 Area 外的地图铁路目标")
const zz19cmd = zz19.units.find(us => us.id === "8").shq_cmd_left
zz19 = RULES.action(zz19, "Soviet Union", "rail_move", zz19far)
ok(zz19u.grid === zz19far && zz19u.rail_loaded === true && zz19u.moved === true,
	"一次点击完成铁路离开 Area 并到达地图铁路格")
ok(zz19.units.find(us => us.id === "8").shq_cmd_left < zz19cmd,
	"铁路离开 Area 按总格数扣指挥点")
ok(!(RULES.view(zz19, "Soviet Union").actions.select_unit || []).includes("171"),
	"铁路运输后本回合不能再运输")

console.log("== ZZZ20. 点选 / 再点取消选中 ==")
let zz20 = gameSetup(20261021)
zz20.phase = "movement"; zz20.active = "Soviet Union"; zz20.turn_side = "Soviet Union"
zz20.units.find(us => us.id === "407").grid = "0334"
zz20.hq_orders = { "407": { kind: "activate", lv: 3 } }
const zz20u = zz20.units.find(us => us.id === "171")
zz20u.grid = "0334"; zz20u.moves_left = 3; zz20u.moved = false
zz20 = RULES.action(zz20, "Soviet Union", "select_unit", "171")
ok(zz20.sel === "171" &&
	(RULES.view(zz20, "Soviet Union").actions.select_unit || []).includes("171"),
	"选中后该单位仍在可选列表（可再次点击）")
zz20 = RULES.action(zz20, "Soviet Union", "select_unit", "171")
ok(zz20.sel === null, "再点一次该单位取消选中")

/* Area 内单位同样可取消选中 */
let zz20b = gameSetup(20261021)
zz20b.phase = "movement"; zz20b.active = "Soviet Union"; zz20b.turn_side = "Soviet Union"
zz20b.units.find(us => us.id === "407").grid = "0334"
zz20b.hq_orders = { "407": { kind: "activate", lv: 3 } }
zz20b.units.find(us => us.id === "171").moves_left = 2
zz20b = RULES.action(zz20b, "Soviet Union", "select_unit", "171")
zz20b = RULES.action(zz20b, "Soviet Union", "select_unit", "171")
ok(zz20b.sel === null, "Area 内单位再点一次取消选中")

/* 高级指挥（普通/铁路）同样取消并清空该次激活 */
let zz20c = gameSetup(20261021)
zz20c.phase = "movement"; zz20c.active = "Soviet Union"; zz20c.turn_side = "Soviet Union"
zz20c.units.find(us => us.id === "8").shq_cmd_left = 3
zz20c.shq_advance = { shq: "8", unit: null, mode: "normal" }
zz20c.units.find(us => us.id === "171").moves_left = 2
zz20c = RULES.action(zz20c, "Soviet Union", "select_unit", "171")
ok(zz20c.sel === "171" && zz20c.shq_advance.unit === "171", "高级指挥选中单位")
zz20c = RULES.action(zz20c, "Soviet Union", "select_unit", "171")
ok(zz20c.sel === null && zz20c.shq_advance.unit === null,
	"再点一次取消选中并清空高级指挥单位")

/* 初设阶段：再点取消 */
let zz20d = RULES.setup(20261021, "1939–1945 全战役", {})
zz20d.phase = "setup"; zz20d.active = "Allied Powers"; zz20d.turn_side = "Allied Powers"
zz20d = RULES.action(zz20d, "Allied Powers", "select_unit", "19")
ok(zz20d.sel === "19" &&
	(RULES.view(zz20d, "Allied Powers").actions.select_unit || []).includes("19"),
	"初设选中后仍在可选列表")
zz20d = RULES.action(zz20d, "Allied Powers", "select_unit", "19")
ok(zz20d.sel === null, "初设再点一次取消选中")

/* HQ 移动阶段：活跃 HQ 再点取消 */
let zz20e = gameSetup(20261021)
zz20e.phase = "hq_move"; zz20e.active = "Allied Powers"; zz20e.turn_side = "Allied Powers"
const zz20eh = zz20e.units.find(us => us.id === "19")
zz20eh.moves_left = 3; zz20eh.moved = false
zz20e.hq_orders = { "19": { kind: "activate", lv: 1 } }
zz20e = RULES.action(zz20e, "Allied Powers", "select_unit", "19")
ok(zz20e.sel === "19" &&
	(RULES.view(zz20e, "Allied Powers").actions.select_unit || []).includes("19"),
	"HQ 移动阶段选中后仍在可选列表")
zz20e = RULES.action(zz20e, "Allied Powers", "select_unit", "19")
ok(zz20e.sel === null, "HQ 移动阶段再点一次取消选中")

/* ================= Z24. 20.75 葡萄牙 Ambivalence / 20.77 大国战败 ================= */
console.log("\n== Z24. 20.75 / 20.77 ==")
const codeOfNation = n => (data.nations.find(x => x.name === n) || {}).code
const NPT = codeOfNation("葡萄牙"), NUS = codeOfNation("美国"), NBR = codeOfNation("英国")
const NYU = codeOfNation("南斯拉夫")

/* 20.75：只有 DE 2F 的士气崩溃才让葡萄牙 ambivalent */
let z24a = gameSetup(20261101)
ok(RULES._is_ambivalent(z24a, "葡萄牙") === false, "20.75 葡萄牙未崩溃时非 Ambivalent")
z24a.demoralized = z24a.demoralized || {}
z24a.demoralized["葡萄牙"] = true
ok(RULES._is_ambivalent(z24a, "葡萄牙") === true, "20.75 葡萄牙崩溃后 Ambivalent")
/* 7.7 投降骰：葡萄牙 美军 1 / 英军 1-2（与维希相反） */
ok(RULES._capitulation_range(z24a, "葡萄牙", NUS) === 1 &&
	RULES._capitulation_range(z24a, "葡萄牙", NBR) === 2,
	"7.7 葡萄牙投降骰：美军 1 / 英军 1-2")
z24a.demoralized["维希"] = true
ok(RULES._capitulation_range(z24a, "维希", NUS) === 2 &&
	RULES._capitulation_range(z24a, "维希", NBR) === 1,
	"7.7 维希投降骰：美军 1-2 / 英军 1")
z24a.flags.norway_np = true
ok(RULES._capitulation_range(z24a, "挪威", NBR) === 2, "7.7 挪威（DE NP）盟军掷 1-2")

/* 7.7：Ambivalent 单位对盟军突击只在掷 1 时击退（泥泞的 1-3 也降为 1） */
const ptUnitId = data.units.find(u => u.nation === NPT).id
z24a.units.push({ id: ptUnitId, grid: "2301", level: 2, entry: 0 })
const z24pt = z24a.units[z24a.units.length - 1]
ok(RULES._repulse_range_for(z24a, z24pt, "AP", 3) === 1 &&
	RULES._repulse_range_for(z24a, z24pt, "AX", 3) === 3,
	"7.7 葡萄牙对盟军突击只掷 1 击退（不对轴心生效）")

/* 7.7：盟军掷出投降区间 → 该战斗内该国全部单位被消灭 */
function z24battle() {
	const s = gameSetup(20261101)
	s.demoralized = s.demoralized || {}
	s.demoralized["葡萄牙"] = true
	s.units.push({ id: ptUnitId, grid: "2301", level: 2, entry: 0 })
	return s
}
const z24b = z24battle()
ok(RULES._capitulation_check(z24b, "2301", NUS, [ 1 ]) === true &&
	!z24b.units.some(us => us.grid === "2301" && us.id === ptUnitId),
	"7.7 美军掷 1 → 葡萄牙单位 Capitulate")
const z24c = z24battle()
ok(RULES._capitulation_check(z24c, "2301", NUS, [ 2 ]) === false, "7.7 美军掷 2 不触发（葡萄牙）")
const z24d = z24battle()
ok(RULES._capitulation_check(z24d, "2301", NBR, [ 2 ]) === true, "7.7 英军掷 2 → 葡萄牙 Capitulate")
const z24e = z24battle()
z24e.demoralized["葡萄牙"] = false
ok(RULES._capitulation_check(z24e, "2301", NUS, [ 1 ]) === false, "7.7 未崩溃的葡萄牙不投降")

/* 20.77：南斯拉夫按大国战败 = 首都失守 **且** 全军覆没 */
let z24f = gameSetup(20261101)
RULES._join_nation_side(z24f, "南斯拉夫", "AP", "测试")
z24f.control["2225"] = "AX"
RULES._run_politics(z24f, "Axis Powers")
ok(!(z24f.defeated && z24f.defeated["南斯拉夫"]),
	"20.77 仅首都失守不战败（大国口径）")
let z24g = gameSetup(20261101)
RULES._join_nation_side(z24g, "南斯拉夫", "AP", "测试")
z24g.control["2225"] = "AX"
z24g.units = z24g.units.filter(us =>
	(data.units.find(u => u.id === us.id) || {}).nation !== NYU)
RULES._run_politics(z24g, "Axis Powers")
ok(z24g.defeated && z24g.defeated["南斯拉夫"] === true,
	"20.77 首都失守 + 全军覆没 → 南斯拉夫战败")

/* ================= Z25. 20.16 突袭 / 20.72 Sedan Appendix ================= */
console.log("\n== Z25. 20.16 / 20.72 Sedan ==")

/* 20.41/20.72：法军可在 1416（色当/菲利普维尔）放 1 个单位，且至多 1 个 */
let z25a = gameSetup(20261102)
const z25fr = z25a.units.filter(us => (data.units.find(u => u.id === us.id) || {}).nation === "FR")
/* 马奇诺要塞（224/226/229）固定三格，落点列表不含 1416，先跳过 */
const z25sedan = z25fr.find(us =>
	RULES._setup_grids_for(z25a, data.units.find(u => u.id === us.id)).includes("1416"))
const z25other = z25fr.find(us => us !== z25sedan)
ok(!!z25sedan, "20.72 Sedan：法军初设落点包含 1416")
z25sedan.grid = "1416"
z25other.grid = "1416"
ok(RULES._france_setup_issues(z25a).some(s => /1416 格至多一个法国单位/.test(s)),
	"20.72 Sedan：1416 至多 1 个法军")
z25other.grid = "1514"

/* 20.16：1416 属比利时领土，比利时被突袭时该格即突袭领土（无特判） */
let z25b = gameSetup(20261102)
z25b.turn = 3
z25b.surprised = { "比利时": 3 }
ok(RULES._surprised_territory(z25b, "1416") === true,
	"20.16 1416（比利时领土）属突袭领土")
ok(RULES._surprised_territory(z25b, "1514") === false,
	"20.16 法国本土格不因比利时突袭而受影响")
z25b.battles = { "1416": "assault" }
ok(RULES._assault_push_range(z25b, "1416") === 0,
	"20.16 突袭领土内突击不可击退（含 Sedan 法军）")
z25b.surprised = {}
z25b.weather_west = "干燥"
ok(RULES._assault_push_range(z25b, "1416") === 2, "20.16 无突袭时干燥突击击退 1-2")
z25b.weather_west = "泥泞"
ok(RULES._assault_push_range(z25b, "1416") === 3, "20.16 无突袭时泥泞突击击退 1-3")

/* 20.16 + 7.7 叠加：base=0（突袭领土）不得被 ambivalent 抬回 1 */
z25b.demoralized = z25b.demoralized || {}
z25b.demoralized["葡萄牙"] = true
const z25ptId = data.units.find(u => (data.nations_by_code[u.nation] || {}).name === "葡萄牙").id
z25b.units.push({ id: z25ptId, grid: "1416", level: 2, entry: 0 })
ok(RULES._repulse_range_for(z25b, z25b.units[z25b.units.length - 1], "AP", 0) === 0,
	"20.16 突袭领土不可击退：ambivalent 不会把 0 抬回 1")

/* 20.16：被突袭国家的 HQ disrupted */
const z25c = gameSetup(20261102)
z25c.turn = 3
z25c.surprised = { "法国": 3 }
const z25hq = z25c.units.find(us => us.id === "15")
z25hq.grid = "1514"
ok(RULES._hq_paralyzed(z25c, z25hq).includes("突袭"), "20.16 法国被突袭 → 法军 HQ 瘫痪")
z25c.surprised = {}
ok(!RULES._hq_paralyzed(z25c, z25hq).includes("突袭"), "20.16 突袭结束后 HQ 恢复正常")

/* 20.16：被突袭国控制的海区，15.7 拦截作废 */
const z25d = gameSetup(20261102)
z25d.turn = 3
RULES._join_nation_side(z25d, "挪威", "AP", "测试")
z25d.control["0317"] = "AP"
z25d.surprised = { "挪威": 3 }
const z25ctl = RULES._sea_control_now(z25d, "挪威沿岸")
ok(RULES._sea_suppressed_by_surprise(z25d, "挪威沿岸", z25ctl) === true,
	"20.16 挪威沿岸（突袭国控制）拦截作废")
z25d.surprised = {}
ok(RULES._sea_suppressed_by_surprise(z25d, "挪威沿岸", z25ctl) === false,
	"20.16 突袭结束后拦截恢复")

/* ================= Z26. 5.9 Invasion HQ / 15.511 支援范围 ================= */
console.log("\n== Z26. 5.9 Invasion HQ ==")
function z26state() {
	const st = gameSetup(20261104)
	st.phase = "command"
	st.active = "Allied Powers"
	st.turn_side = "Allied Powers"
	st.units.find(us => us.id === "17").grid = "1013"
	const z26u = st.units.find(us => us.id === "230")
	z26u.grid = "1013"
	z26u.moves_left = 2
	z26u.moved = false
	return st
}
/* 5.9：THQ 不能担任 Invasion HQ */
const z26a = z26state()
z26a.units.find(us => us.id === "18").grid = "1013"
ok(/5\.9/.test(catchErr(() =>
	RULES.action(z26a, "Allied Powers", "invasion_hq", "18")) || ""),
	"5.9 THQ 不能担任 Invasion HQ")
/* 15.51：必须在港口 */
const z26b = z26state()
z26b.units.find(us => us.id === "17").grid = "1514"
ok(/15\.51/.test(catchErr(() =>
	RULES.action(z26b, "Allied Powers", "invasion_hq", "17")) || ""),
	"15.51 Invasion HQ 必须在港口")
/* 15.51 NOTE：允许只作战斗支援激活（不要求同格有登陆单位） */
const z26c = z26state()
z26c.units.find(us => us.id === "230").grid = "1410"
const z26cSt = RULES.action(z26c, "Allied Powers", "invasion_hq", "17")
ok(z26cSt.hq_orders["17"] && z26cSt.hq_orders["17"].kind === "invasion",
	"15.51 NOTE 无同格单位也可仅支援激活")
/* 5.9：耗尽全部移动指挥能力、不能部署、不投射普通指挥范围 */
let z26d = z26state()
z26d = RULES.action(z26d, "Allied Powers", "invasion_hq", "17")
const z26hq = z26d.units.find(us => us.id === "17")
ok(z26d.hq_orders["17"].kind === "invasion" && z26hq.moves_left === 0 &&
	z26hq.cmd_moved === true && (z26hq.shq_cmd_left || 0) === 0,
	"5.9 Invasion HQ 耗尽全部移动指挥能力且不能部署")
ok(RULES._order_projects_range(z26d.hq_orders["17"]) === false,
	"5.9 Invasion HQ 不投射普通指挥范围")
/* 15.51：普通激活的 HQ 不能指挥登陆 */
const z26e = z26state()
z26e.phase = "movement"
z26e.hq_orders = { "17": { kind: "activate", lv: 3 } }
ok(/5\.9\/15\.51/.test(catchErr(() =>
	RULES.action(z26e, "Allied Powers", "sea_invade", "230")) || ""),
	"15.51 普通激活的 HQ 不能指挥登陆")
/* 15.51：非闪击 Invasion HQ 只指挥 1 个登陆单位 */
let z26f = z26state()
z26f.phase = "movement"
z26f.bh_ready = { AP: 2 }
z26f.hq_orders = { "17": { kind: "invasion", lv: 3, shq: true } }
const z26u2 = z26f.units.find(us => us.id === "19")
z26u2.grid = "1013"; z26u2.moves_left = 2; z26u2.moved = false
z26f = RULES.action(z26f, "Allied Powers", "sea_invade", "230")
ok(/波次/.test(catchErr(() =>
	RULES.action(z26f, "Allied Powers", "sea_invade", "19")) || ""),
	"15.51 非闪击 Invasion HQ 只能指挥 1 个登陆单位")
/* 15.511：支援范围只经海/沿海格；Naval Supremacy 加倍 */
const z26g = z26state()
z26g.phase = "movement"
z26g.hq_orders = { "17": { kind: "invasion", lv: 2, shq: true } }
const z26hq2 = z26g.units.find(us => us.id === "17")
ok(RULES._is_coastal_hex("1111") === true && RULES._is_coastal_hex("1514") === false,
	"15.511 沿海格判定（朴茨茅斯 vs 巴黎）")
const z26sup = RULES._invasion_support_hexes(z26g, z26hq2, 2)
ok(z26sup.has("1111") && !z26sup.has("1514"),
	"15.511 Invasion HQ 支援只覆盖沿海格")
ok(RULES._has_combat_support(z26g, "1111") === true,
	"15.511 Invasion HQ 可支援沿海战斗")
ok(RULES._has_combat_support(z26g, "1514") === false,
	"15.511 Invasion HQ 不能支援内陆战斗")
ok(RULES._naval_supremacy(z26g) === "AP", "15.511 测试前提：盟军海权优势")
const z26sup1 = RULES._invasion_support_hexes(z26g, z26hq2, 1)
const z26adj = new Set(data.neighbors["1013"] || [])
ok([ ...z26sup1 ].some(h => h !== "1013" && !z26adj.has(h)),
	"15.511 海权优势使 cv1 支援范围翻倍（可达 2 格）")

/* ================= Z27. 15.511 支援范围（海区口径） ================= */
console.log("\n== Z27. 15.511 海区口径 ==")
const z27 = gameSetup(20261105)
z27.phase = "movement"
z27.active = "Allied Powers"
z27.turn_side = "Allied Powers"
z27.hq_orders = { "17": { kind: "invasion", lv: 2, shq: true } }
const z27hq = z27.units.find(us => us.id === "17")
z27hq.grid = "1013"
/* 用户 2026-11-02 裁定：同海区的沿海格可互达 */
ok(RULES._invasion_trace_step(z27, "1010", "0910", "AP") === true,
	"15.511 同海区沿海格可互达（斯旺西↔伯明翰西部）")
ok(RULES._invasion_trace_step(z27, "1012", "0912", "AP") === false,
	"15.511 无海区陆地格不能进入（陆↔陆禁止）")
/* 多海区格换乘：汉堡（北海/西波罗的海/斯卡格拉克）可连两个不同海区 */
ok(RULES._invasion_trace_step(z27, "1019", "1018", "AP") === true &&
	RULES._invasion_trace_step(z27, "1019", "1020", "AP") === true,
	"15.511 多海区沿海格可换乘不同海区")
/* 15.52：MF 只能登陆港口格 */
ok(RULES._is_invadable_hex("2901") === false && RULES._is_invadable_hex("3010") === true,
	"15.52 MF 只能登陆港口格（拉巴特 false / 阿尔及尔 true）")
/* 敌控海峡按格对：直布罗陀 2803/2804 */
z27.control["2804"] = "AX"
ok(RULES._invasion_trace_step(z27, "2803", "2804", "AP") === false,
	"15.511 敌控海峡格对不能通过")
z27.control["2804"] = "AP"
ok(RULES._invasion_trace_step(z27, "2803", "2804", "AP") === true,
	"15.511 己控海峡格对可通过")
/* 支援仍只落在可登陆海岸 */
const z27sup = RULES._invasion_support_hexes(z27, z27hq, 2)
ok(z27sup.has("1111") && !z27sup.has("1514"), "15.511 支援范围只覆盖沿海格")
ok(RULES._has_combat_support(z27, "1111") === true &&
	RULES._has_combat_support(z27, "1514") === false, "15.511 支援判定接入新模型")

/* ================= Z28. 15.511 换乘与全陆格边 ================= */
console.log("\n== Z28. 15.511 换乘/全陆格边 ==")
const z28 = gameSetup(20261106)
z28.phase = "movement"
z28.active = "Axis Powers"
z28.turn_side = "Axis Powers"
z28.hq_orders = { "26": { kind: "invasion", lv: 2, shq: true } }
const z28hq = z28.units.find(us => us.id === "26")
z28hq.grid = "1018"
/* 汉堡：北海与另两个海区不能换乘，另两海区之间可以 */
ok(RULES._transfer_allowed(z28, "1019", "北海", "西波罗的海", "AX") === false &&
	RULES._transfer_allowed(z28, "1019", "西波罗的海", "斯卡格拉克", "AX") === true,
	"15.511 汉堡：北海不能与另两海区换乘")
/* 指定多海区格不能换乘 */
ok(RULES._transfer_allowed(z28, "0918", "北海", "斯卡格拉克", "AX") === false,
	"15.511 埃斯比约不能换乘")
/* 换乘封锁体现在支援范围：不莱梅 2 格内到不了罗斯托克 */
const z28sup = RULES._invasion_support_hexes(z28, z28hq, 2)
ok(z28sup.has("1019") && !z28sup.has("1020"),
	"15.511 支援范围不因汉堡换乘而扩大")
/* 全陆格边：伯明翰西部↔利物浦禁止；斯旺西↔伯明翰西部仍可 */
ok(RULES._invasion_trace_step(z28, "0910", "0811", "AX") === false &&
	RULES._invasion_trace_step(z28, "1010", "0910", "AX") === true,
	"15.511 全陆格边禁止，普通同海区边仍可")
/* 换乘格本身属海峡两侧海区时，敌控海峡不能绕行 */
z28.control["2804"] = "AX"
ok(RULES._transfer_allowed(z28, "2803", "大西洋", "阿尔沃兰海", "AP") === false,
	"15.511 换乘格属海峡两侧时不能绕行敌控海峡")
z28.control["2804"] = "AP"
ok(RULES._transfer_allowed(z28, "2803", "大西洋", "阿尔沃兰海", "AP") === true,
	"15.511 己控海峡时换乘正常")

/* ================= Z29. 11.731-733 HQ 补给加价 ================= */
console.log("\n== Z29. 11.73 HQ Costs ==")
const z29 = gameSetup(20261107)
const z29hqA = data.units.find(u => u.id === "26")
const z29hqB = data.units.find(u => u.id === "17")
z29.control["1321"] = "AX"
z29.control["1013"] = "AP"
ok(RULES._unit_cost_total(z29, "AX", z29hqA, "1321", false) === 10,
	"11.73 铁路补给 HQ 不加价")
ok(RULES._unit_cost_total(z29, "AP", z29hqB, "1013", false) === 10,
	"11.73 伦敦 HQ 不加价")
/* 11.731 Sea：布雷斯特（小港、非铁路、无大港相邻） */
z29.control["1410"] = "AP"
ok(RULES._supply_cost_kind(z29, "AP", "1410", z29hqB) === "sea" &&
	RULES._unit_cost_total(z29, "AP", z29hqB, "1410", false) === 15 &&
	RULES._unit_cost_total(z29, "AP", z29hqB, "1410", true) === 30,
	"11.731 Sea Supply：HQ +5/step（cadre +10）")
/* 大港口豁免：直布罗陀 */
z29.control["2804"] = "AP"
ok(RULES._unit_cost_total(z29, "AP", z29hqB, "2804", false) === 10,
	"11.731 大港口豁免（直布罗陀）")
/* 加价从低到高：sea(+5) 优先于 BH(+10) */
z29.beachheads = [ { hex: "2804", side: "AP" } ]
z29.control["2804"] = "AP"
ok(RULES._supply_cost_kind(z29, "AP", "2804", z29hqB) === "sea" &&
	RULES._unit_cost_total(z29, "AP", z29hqB, "2804", false) === 10,
	"11.731 优先于 BH：大港口豁免按 Sea 计 10")
/* 11.733 BH：+10（合计 20），不乘 2（1023 科尔贝格东北，非港口、非铁路） */
z29.beachheads = [ { hex: "1023", side: "AP" } ]
z29.control["1023"] = "AP"
ok(RULES._supply_cost_kind(z29, "AP", "1023", z29hqB) === "bh" &&
	RULES._unit_cost_total(z29, "AP", z29hqB, "1023", false) === 20 &&
	RULES._unit_cost_total(z29, "AP", z29hqB, "1023", true) === 40,
	"11.733 BH Supply：HQ 合计 20（cadre 40），不乘 2")
/* 11.71：非 HQ 在 BH 仍 ×2 */
const z29inf = data.units.find(u => u.type === "步兵" && u.nation === "BR")
ok(RULES._unit_cost_total(z29, "AP", z29inf, "1023", false) === 8,
	"11.71 非 HQ 在 BH 仍 ×2")
/* 11.81 侧栏与 11.731 同一条：巴黎只加一次 +5 */
z29.beachheads = []
z29.control["1514"] = "AP"
ok(RULES._supply_cost_kind(z29, "AP", "1514", z29hqB) === "sea" &&
	RULES._unit_cost_total(z29, "AP", z29hqB, "1514", false) === 15,
	"11.81/11.731 英美大陆 HQ 只加一次 +5")
/* 法国 HQ：1939 由巴黎内陆补给，不按 Sea 加价；巴黎失守后改按 Sea */
const z29fr = data.units.find(u => u.id === "15")
z29.control["1514"] = "AP"
z29.control["1410"] = "AP"
ok(RULES._supply_cost_kind(z29, "AP", "1410", z29fr) === "rail" &&
	RULES._unit_cost_total(z29, "AP", z29fr, "1410", false) === 10,
	"11.81 法国 HQ 经巴黎内陆补给：不按 Sea 加价")
z29.control["1514"] = "AX"
ok(RULES._unit_cost_total(z29, "AP", z29fr, "1410", false) === 15,
	"巴黎失守后法国 HQ 按 Sea +5")
/* 2026-11-13 用户裁定：但泽不再是特例——东普鲁士开局只有海运补给；
 * 补给「2 格内」只沿陆地边（但泽–柯尼斯堡是海洋/湖泊，不计陆路）。 */
const z29corr = gameSetup(20261021)
const z29corrNet = RULES._rail_network(z29corr, "AX")
ok(!z29corrNet.has("1124"),
	"但泽不再特例：中立但泽不在轴心铁路网内")
ok(RULES._supply_cost_kind(z29corr, "AX", "1125", { type: "HQ" }) === "sea",
	"东普鲁士开局按海运补给（不再有但泽走廊例外）")

/* ================= Z30. 12.42 雪天 HQ / 12.33 攻城炮 / 12.7 先手 ================= */
console.log("\n== Z30. 12.42 / 12.33 / 12.7 ==")
const z30 = gameSetup(20261108)
z30.weather_east = "降雪"
z30.weather_west = "降雪"
const z30hq = id => z30.units.find(us => us.id === id)
/* 12.42：雪天格内所有 HQ −1，仅 SU 与 Scandinavian 豁免 */
z30hq("28").grid = "1125"
ok(RULES._hq_paralyzed(z30, z30hq("28")).includes("降雪"),
	"12.42 轴心 HQ 在雪天 disrupted")
z30hq("19").grid = "1514"
ok(RULES._hq_paralyzed(z30, z30hq("19")).includes("降雪"),
	"12.42 盟军 HQ 在雪天同样 disrupted")
z30hq("9").grid = "1125"
ok(!RULES._hq_paralyzed(z30, z30hq("9")).includes("降雪"),
	"12.42 苏军 HQ 雪天豁免")
z30hq("25").grid = "1321"
ok(!RULES._hq_paralyzed(z30, z30hq("25")).includes("降雪"),
	"12.42 Berlin 的 SHQ 免天气瘫痪")
z30hq("25").grid = "1018"
ok(RULES._hq_paralyzed(z30, z30hq("25")).includes("降雪"),
	"12.42 非首都的 SHQ 仍受雪天影响")
/* 12.61/12.44：雪天冻结河 → 跨河突击不成立（不可击退） */
z30.weather_east = "降雪"
ok(RULES._cross_river_assault_suppressed(z30, "1125") === true,
	"12.61 雪天跨河突击被压制（不可击退）")
z30.weather_east = "干燥"
ok(RULES._cross_river_assault_suppressed(z30, "1125") === false,
	"12.61 干燥天气跨河突击成立")
/* 12.61 泥泞跨河击退 1-3 */
const z30p = gameSetup(20261108)
z30p.weather_east = "泥泞"
z30p.battles = { "2435": "assault" }
ok(RULES._assault_push_range(z30p, "2435") === 3,
	"12.61 泥泞跨河突击击退 1-3")
/* 12.33 泥泞：攻城炮不受 SF 限制，普通单位降 SF */
const z30sg = gameSetup(20261108)
z30sg.weather_east = "泥泞"
z30sg.units.push({ id: "347", grid: "2435", level: 2, entry: 3 })
z30sg.units.push({ id: "152", grid: "2435", level: 2, entry: 2 })
const z30inf = z30sg.units.find(us => {
	const u = data.units.find(x => x.id === us.id) || {}
	return u.nation === "GE" && u.type === "步兵"
})
z30inf.grid = "2435"
ok(RULES._attacker_firepower(z30sg, z30sg.units.find(us => us.id === "347"), "AX", "2435") === "TF",
	"12.33 泥泞中攻城炮不受 SF 限制")
ok(RULES._attacker_firepower(z30sg, z30inf, "AX", "2435") === "SF",
	"12.33 泥泞中普通单位火力降为 SF")
/* 12.7 先手 */
const z30o = gameSetup(20261108)
z30o.weather_east = "降雪"
ok(JSON.stringify(RULES._fortnight_turn_order(z30o)) ===
	JSON.stringify([ "Soviet Union", "Axis Powers", "Allied Powers" ]),
	"12.7 EF 降雪：苏军先手（SU→AX→AP）")
z30o.weather_east = "干燥"
ok(JSON.stringify(RULES._fortnight_turn_order(z30o)) ===
	JSON.stringify([ "Axis Powers", "Allied Powers", "Soviet Union" ]),
	"12.7 非雪天：轴心先于苏联")
const z30b = gameSetup(20261108)
z30b.weather_east = "降雪"
z30b.flags = z30b.flags || {}
z30b.flags.second_front = true
z30b.second_front = true
ok(JSON.stringify(RULES._fortnight_turn_order(z30b)) ===
	JSON.stringify([ "Allied Powers", "Soviet Union", "Axis Powers" ]),
	"12.7 第二战场后雪天：AP→SU→AX")

/* ================= Z31. 18.x Area 收尾 ================= */
console.log("\n== Z31. 18.x Area ==")
/* 18.32 修复：地图单位可铁路直达「经 Area 铁路链连通、但不与地图格直接相连」的 Area */
const z31 = gameSetup(20261109)
z31.phase = "movement"
z31.active = "Soviet Union"
z31.turn_side = "Soviet Union"
const z31u = z31.units.find(us => us.id === "152")
z31u.grid = "0746"
z31u.moved = false
z31u.moves_left = 2
z31.units.find(us => us.id === "8").shq_cmd_left = 5
z31.shq_advance = { shq: "8", unit: "152", mode: "rail" }
z31.sel = "152"
const z31r = RULES.action(z31, "Soviet Union", "area_enter", "西伯利亚")
ok(z31r.units.find(us => us.id === "152").grid === "AREA:西伯利亚",
	"18.32 地图→Area 链铁路运输（修复：不再要求直接相连）")
/* 18.35：交战 District 不能铁路进入；未交战可进入 */
const z31a = gameSetup(20261109)
z31a.areas["耶利瓦勒"] = "AP"
z31a.areas["纳尔维克"] = "AP"
z31a.area_original["耶利瓦勒"] = "AP"
z31a.area_original["纳尔维克"] = "AP"
ok(RULES._area_rail_targets(z31a, "AP", "耶利瓦勒").includes("纳尔维克"),
	"18.35 未交战 District 可铁路进入")
z31a.units.push({ id: "31", grid: "AREA:纳尔维克", level: 2, entry: 1 })
z31a.units.push({ id: "230", grid: "AREA:纳尔维克", level: 1, entry: 2 })
ok(!RULES._area_rail_targets(z31a, "AP", "耶利瓦勒").includes("纳尔维克"),
	"18.35 交战 District 不能铁路进入")
/* 18.52：交战 District 港口的 Siege Supply 只供 1 个单位 */
const z31b = gameSetup(20261109)
z31b.areas["纳尔维克"] = "AP"
z31b.area_original["纳尔维克"] = "AP"
z31b.units.push({ id: "31", grid: "AREA:纳尔维克", level: 2, entry: 1 })
z31b.units.push({ id: "230", grid: "AREA:纳尔维克", level: 1, entry: 2 })
z31b.units.push({ id: "231", grid: "AREA:纳尔维克", level: 2, entry: 3 })
const z31siege = RULES._area_siege_supply_ids(z31b, "AP")
ok(z31siege.size === 1 && z31siege.has("230"),
	"18.52 交战 District 港口 Siege Supply 只供 1 个单位")
/* 18.51：交战 Region 的 Original Defender 保留全功能补给 */
const z31c = gameSetup(20261109)
z31c.areas["耶利瓦勒"] = "AP"
z31c.area_original["耶利瓦勒"] = "AP"
z31c.units.push({ id: "31", grid: "AREA:耶利瓦勒", level: 2, entry: 1 })
z31c.units.push({ id: "230", grid: "AREA:耶利瓦勒", level: 1, entry: 2 })
ok(RULES._area_supply_ok(z31c, "耶利瓦勒", "AP") === true,
	"18.51 交战 Region：Original Defender 补给不受影响")
/* 18.37：同一 Route 每阶段最多 2 个单位进入交战 Area */
const z31d = gameSetup(20261109)
z31d.areas["纳尔维克"] = "AP"
z31d.area_original["纳尔维克"] = "AP"
z31d.units.push({ id: "31", grid: "AREA:纳尔维克", level: 2, entry: 1 })
z31d.units.push({ id: "230", grid: "AREA:纳尔维克", level: 1, entry: 2 })
RULES._area_route_engage_check(z31d, "AP", "0324", "纳尔维克")
RULES._area_route_engage_check(z31d, "AP", "0324", "纳尔维克")
const z31err = catchErr(() => RULES._area_route_engage_check(z31d, "AP", "0324", "纳尔维克"))
ok(/18\.37/.test(z31err || ""),
	"18.37 同一 Route 每阶段最多 2 个单位进入交战 Area")

/* ================= Z32. 18.23 Area 空袭 ================= */
console.log("\n== Z32. 18.23 Area 空袭 ==")
function z32state(hqHex, lv) {
	const st = gameSetup(20261110)
	st.phase = "movement"
	st.active = "Axis Powers"
	st.turn_side = "Axis Powers"
	st.control["3446"] = "AX"
	st.areas["库姆"] = "AX"
	st.units.find(us => us.id === "28").grid = hqHex
	st.hq_orders = { "28": { kind: "activate", lv } }
	st.units.push({ id: "31", grid: "AREA:库姆", level: 2, entry: 1 })
	st.units.push({ id: "152", grid: "AREA:库姆", level: 2, entry: 2 })
	return st
}
ok((RULES.view(z32state("3446", 2), "Axis Powers").actions.area_air || []).includes("库姆"),
	"18.23 2cv HQ 在 Route 端点上可空袭该 Area")
ok(!(RULES.view(z32state("1321", 2), "Axis Powers").actions.area_air || []).includes("库姆"),
	"18.23 超出 Route 空袭范围不能空袭")
const z32n = (data.neighbors["3446"] || [])[0]
ok(!(RULES.view(z32state(z32n, 2), "Axis Powers").actions.area_air || []).includes("库姆"),
	"18.23 2cv HQ 离端点 1 格（3 > 2）不能空袭")
ok((RULES.view(z32state(z32n, 3), "Axis Powers").actions.area_air || []).includes("库姆"),
	"18.23 3cv HQ 可空袭 Short Route + 地图内 1 格")
/* 空袭与 Area 战斗联动 */
let z32 = z32state("3446", 2)
z32 = RULES.action(z32, "Axis Powers", "area_air", "库姆")
ok(/空袭 Area 库姆/.test(z32.log.join("\n")), "18.23 Area 空袭动作记录")
z32 = RULES.action(z32, "Axis Powers", "area_combat", "库姆")
ok(z32.log.some(l => /空袭\(/.test(l)), "18.23 Area 战斗前先结算空袭")

/* ================= Z33. 1.44 要塞港 / 20.486 维希击退投降 ================= */
console.log("\n== Z33. 1.44 / 20.486 ==")
const z33 = gameSetup(20261111)
z33.turn = 3
z33.surprised = { "挪威": 3 }
ok(RULES._is_fortified_port(z33, "0320") === true, "1.44 奥斯陆是要塞港")
ok(RULES._is_fortified_port(z33, "0318") === false, "1.44 卑尔根东部不是港口")
ok(RULES._is_fortified_port(z33, "0317") === false, "1.44 卑尔根（NF 港口）不是要塞港")
ok(RULES._is_fortified_port(z33, "AREA:特隆赫姆") === true, "1.44 特隆赫姆 Area 是要塞港")
ok(RULES._is_fortified_port(z33, "AREA:纳尔维克") === false, "1.44 纳尔维克 Area 不是要塞港")
ok(RULES._surprised_territory(z33, "0320") === false, "1.44 要塞港免疫 Surprise")
ok(RULES._surprised_territory(z33, "0318") === true, "1.44 挪威非港口格仍受 Surprise")
z33.surprised = { "瑞典": 3 }
ok(RULES._surprised_territory(z33, "0425") === false, "1.44 斯德哥尔摩（NF 港口）免 Surprise")
/* 20.486：盟军以 DR 1 击退维希突击 → 维希单位投降 */
const z33b = gameSetup(20261111)
z33b.demoralized = z33b.demoralized || {}
z33b.demoralized["维希"] = true
if (!z33b.units.some(us => us.id === "68"))
	z33b.units.push({ id: "68", grid: "1514", level: 2, entry: 1 })
else
	z33b.units.find(us => us.id === "68").grid = "1514"
ok(RULES._vichy_repulse_capitulation(z33b, "1514", "AP", [ 2 ]) === false,
	"20.486 非 DR 1 不触发维希投降")
ok(RULES._vichy_repulse_capitulation(z33b, "1514", "AP", [ 1 ]) === true &&
	!z33b.units.some(us => us.id === "68" && us.grid === "1514"),
	"20.486 盟军 DR 1 击退维希突击 → 维希投降")

/* ================= Z34. W7 19.x / 13.x ================= */
console.log("\n== Z34. 19.x / 13.x ==")
/* 19.31–19.33：柏林陷落日期分级 */
function z34berlin(y, m) {
	const st = gameSetup(20261112)
	st.date_start = { year: y, month: m }
	st.date_idx = 0
	st.control["1321"] = "AP"
	RULES._check_victory(st)
	return st
}
ok(/决定性/.test(z34berlin(1944, 5).victory),
	"19.31 1944-05 柏林陷落 → 盟军决定性胜利")
ok(/重大/.test(z34berlin(1944, 11).victory),
	"19.32 1944-11 柏林陷落 → 盟军重大胜利")
ok(/次要/.test(z34berlin(1945, 5).victory),
	"19.33 1945-05 柏林陷落 → 盟军次要胜利")
/* 19.4：柏林未失守且产能比不达标 → 平局 */
const z34d = gameSetup(20261112)
z34d.date_start = { year: 1945, month: 5 }
z34d.date_idx = 0
RULES._check_victory(z34d)
ok(z34d.phase === "game_over" && z34d.result === "draw",
	"19.4 1945-05 无柏林且产能不达标 → 平局")
/* 13.11 Air Range：普通 HQ = cv，SHQ = 2×cv */
const z34a = gameSetup(20261112)
z34a.hq_orders = { "26": { kind: "activate", lv: 3 }, "25": { kind: "activate", lv: 2 } }
RULES._init_air_marks(z34a)
ok(z34a.air_marks.find(m => m.id === "air-26").range === 6,
	"13.11 SHQ III Air Range = 6")
ok(z34a.air_marks.find(m => m.id === "air-25").range === 4,
	"13.11 SHQ II Air Range = 4")
/* 13.31 Extended Air Range：W'43 起盟军普通 HQ 2×cv、SHQ 3×cv */
const z34b = gameSetup(20261112)
z34b.date_start = { year: 1943, month: 12 }
z34b.date_idx = 0
z34b.active = "Allied Powers"
z34b.turn_side = "Allied Powers"
z34b.hq_orders = { "19": { kind: "activate", lv: 3 }, "17": { kind: "activate", lv: 3 } }
RULES._init_air_marks(z34b)
ok(z34b.air_marks.find(m => m.id === "air-19").range === 6,
	"13.31 Extended：盟军普通 HQ 2×cv")
ok(z34b.air_marks.find(m => m.id === "air-17").range === 9,
	"13.31 Extended：盟军 SHQ 3×cv")
/* 13.23 Axis MF/NF 火力表 */
ok(RULES._grand_air_firepower(gameSetup(20261112), "AX", "MF", "AP") === "DF",
	"13.23 1939 AX 地中海 DF")
const z34mf = gameSetup(20261112)
z34mf.date_start = { year: 1943, month: 12 }
z34mf.date_idx = 0
ok(RULES._grand_air_firepower(z34mf, "AX", "MF", "AP") === "SF",
	"13.23 1943-12 AX 地中海 SF")
const z34mf2 = gameSetup(20261112)
z34mf2.date_start = { year: 1944, month: 6 }
z34mf2.date_idx = 0
ok(RULES._grand_air_firepower(z34mf2, "AX", "MF", "AP") === "无",
	"13.23 1944-06 AX 地中海无空袭")
/* 13.32：空中优势 + 海权优势 → 大西洋海区归盟军 */
const z34c = gameSetup(20261112)
z34c.date_start = { year: 1944, month: 6 }
z34c.date_idx = 0
ok(RULES._sea_control_now(z34c, "比斯开湾") === "AP",
	"13.32 空中优势+海权 → 比斯开湾归盟军")
/* 13.21：同一战斗只能分配 1 次空袭 */
const z34e = gameSetup(20261112)
z34e.hq_orders = { "26": { kind: "activate", lv: 3 }, "25": { kind: "activate", lv: 2 } }
z34e.battles = { "1426": "assault" }
RULES._init_air_marks(z34e)
const z34m26 = z34e.air_marks.find(m => m.id === "air-26")
z34m26.hex = "1426"
const z34t25 = RULES._air_target_hexes(z34e, z34e.air_marks.find(m => m.id === "air-25"))
ok(!z34t25.includes("1426"), "13.21 同一战斗只允许 1 次空袭")

/* ================= Z35. 1.331 北冰洋 Tundra ================= */
console.log("\n== Z35. 1.331 Tundra ==")
const z35 = [ "摩尔曼斯克", "佩萨莫", "特罗姆瑟" ]
ok(z35.every(n => RULES._off_map_areas[n].terrain === "tundra"),
	"1.331 摩尔曼斯克/佩萨莫/特罗姆瑟 地形为 Tundra")
ok(z35.every(n => RULES._area_stack_limit(n) === 2),
	"1.331 Tundra 堆叠 2（同山地）")

/* ================= Z36. 1.45 Malta / Gibraltar 每方 2 堆叠 ================= */
console.log("\n== Z36. 1.45 Malta / Gibraltar 堆叠 ==")
const z36 = RULES.setup(20261104, GRAND, {})
ok(RULES._stack_limit_for("2804", "AP", z36) === 2, "1.45 直布罗陀 盟军上限 2")
ok(RULES._stack_limit_for("2804", "AX", z36) === 2, "1.45 直布罗陀 轴心上限 2")
ok(RULES._stack_limit_for("3119", "AP", z36) === 2, "1.45 马耳他 盟军上限 2")
ok(RULES._stack_limit_for("3119", "AX", z36) === 2, "1.45 马耳他 轴心上限 2")
ok(RULES._stack_limit_for("3419", "AP", z36) === 3, "1.45 其他格上限不受影响")
z36.flags.second_front = true
ok(RULES._stack_limit_for("2804", "AP", z36) === 4, "1.45 2F 后直布罗陀盟军 4")
ok(RULES._stack_limit_for("3119", "AP", z36) === 4, "1.45 2F 后马耳他盟军 4")
ok(RULES._stack_limit_for("2804", "AX", z36) === 2, "1.45 2F 后轴心仍 2")
ok(RULES._stack_limit_for("2804", "SU", z36) === 2, "1.45 2F 后苏军仍 2（只放宽 the Allies）")

/* 集成：movement_overflow 按阵营分别计数 */
const z36m = RULES.setup(20261104, GRAND, {})
z36m.units = z36m.units.filter(us => us.grid !== "2804" && us.grid !== "3119")
const z36ap = new Set(data.units.filter(u => sideOf(u.id) === "AP").map(u => u.id))
const z36ax = new Set(data.units.filter(u => sideOf(u.id) === "AX").map(u => u.id))
const z36apl = z36m.units.filter(us => z36ap.has(us.id))
const z36axl = z36m.units.filter(us => z36ax.has(us.id))
z36m.active = "Allied Powers"
for (const us of z36apl.slice(0, 3)) us.grid = "2804"
ok(RULES._movement_overflow(z36m).includes("2804"), "1.45 盟军 3 个在直布罗陀：超堆叠")
z36m.units = z36m.units.filter(us => us !== z36apl[2])
ok(!RULES._movement_overflow(z36m).includes("2804"), "1.45 盟军 2 个在直布罗陀：合规")
z36m.flags.second_front = true
z36apl[2].grid = "2804"
ok(!RULES._movement_overflow(z36m).includes("2804"), "1.45 2F 后盟军 3 个在直布罗陀：合规")
z36m.active = "Axis Powers"
for (const us of z36axl.slice(0, 3)) us.grid = "2804"
ok(RULES._movement_overflow(z36m).includes("2804"), "1.45 2F 后轴心 3 个在直布罗陀：超堆叠")

/* ================= Z37. 21.471/21.472 NF 登陆与空降 ================= */
console.log("\n== Z37. 21.471/21.472 NF 登陆与空降 ==")
const z37 = RULES.setup(20261104, GRAND, {})
const z37e = (a, b) => RULES._nf_invasion_error(z37, a, b)
ok(z37e("1019", "0320") === null, "21.471 自 WF 港口(汉堡)登陆 NF 港口(奥斯陆)：允许")
ok(z37e("0532", "0320") === null, "21.471 自 EF 港口(列宁格勒)登陆 NF 港口：允许")
ok(/NF 港口之间/.test(z37e("0320", "0425")), "21.471 NF 港口之间(奥斯陆→斯德哥尔摩)：禁止")
ok(/只能登陆 NF 港口/.test(z37e("0320", "1019")), "21.471 自 NF 出航登陆 WF 港口：禁止")
ok(/WF\/EF/.test(z37e("3010", "0320")), "21.471 自 MF 港口登陆 NF：禁止（须 WF/EF）")
ok(z37e("1019", "0511") === null, "21.471 非 NF 的登陆不受影响(汉堡→格拉斯哥)")
ok(!RULES._airdrop_targets(z37, "0321", 6).includes("0320"),
	"21.472 NF 空降禁止（组合登录例外随 21.392 暂缓）")
ok(!RULES._airdrop_targets(z37, "0321", 6).includes("0425"), "21.472 NF 空降禁止（斯德哥尔摩）")

/* ================= Z38. 6.72 / 21.431 铁路两档计费 ================= */
console.log("\n== Z38. 6.72 / 21.431 铁路计费 ==")
const z38 = RULES.setup(20261104, GRAND, {})
const z38hq = id => z38.units.find(us => us.id === id)
z38hq("25").grid = "1019"          // OKW 移到汉堡（WF，非 Flex 格）
z38.shq_advance = { shq: "25", mode: "rail" }
const z38wf = RULES._rail_ctx(z38, "1019")
ok(!z38wf.halfMode && z38wf.mul === 1 && z38wf.capOf("1019") === 10,
	"6.72 自全效战线(WF)起步：1 点 / 10 格")
ok(z38wf.capOf("0320") === 5, "6.72 跨入非全效战线(奥斯陆)后：每段 5 格（1 点档）")
ok(z38wf.capOf("1426") === 5, "6.72 OKW 的 EF(华沙) 非可指挥：每段 5 格")
z38.shq_flex = {}
const z38nf = RULES._rail_ctx(z38, "0320")
ok(z38nf.halfMode && z38nf.mul === 2, "21.431 自半效战线(NF)起步：2 点档")
ok(z38nf.capOf("0425") === 10 && z38nf.capOf("0320") === 10,
	"21.431 半效档全程 10 格（不再叠加 6.72 的 5 格上限）")
z38hq("25").grid = "0920"          // OKW 到哥本哈根（Flex Location）
z38.shq_flex = { "25": "WF" }
ok(RULES._rail_ctx(z38, "1019").mul === 1, "5.723 Flex 选 WF 为主：WF 1 点档")
ok(RULES._rail_ctx(z38, "0320").mul === 2, "5.723 Flex 选 WF 为主：NF 转半效 2 点档")
z38.shq_flex = { "25": "NFW" }
ok(RULES._rail_ctx(z38, "0320").mul === 1, "5.723 Flex 选 NF 为主：NF 1 点档")
ok(RULES._rail_ctx(z38, "1019").mul === 2, "5.723 Flex 选 NF 为主：WF 转半效 2 点档")

/* ================= Z39. 21.431 STAVKA NF 全效 / 半效适用范围 ================= */
console.log("\n== Z39. 21.431 STAVKA / 半效适用范围 ==")
const z39 = RULES.setup(20261104, GRAND, {})
const z39okw = z39.units.find(us => us.id === "25")
const z39st = z39.units.find(us => us.id === "8")
z39okw.grid = "1019"                 // OKW → 汉堡（WF）
z39st.grid = "1037"                  // STAVKA → 莫斯科（EF）
const z39u = z39.units.find(us => us.id !== "25" && us.id !== "8")
z39u.grid = "0320"                   // NFW 单位
ok(RULES._half_mul(z39, z39okw, z39u) === 2, "5.721 OKW 从 WF 指挥 NF 单位：半效 ×2")
ok(RULES._half_mul(z39, z39st, z39u) === 1, "21.431 STAVKA 在 NF 全效（优先级最高）")
z39u.grid = "1019"
ok(RULES._half_mul(z39, z39okw, z39u) === 1, "OKW 指挥同战线单位：全效")
z39u.grid = "3010"                   // 阿尔及尔（MF）
z39.shq_advance = { shq: "25", mode: "road" }
ok(RULES._shq_move_cost(z39, z39u) === 2,
	"21.352 道路战略移动按半效 ×2（MF 对 OKW 为跨线）")
z39.shq_advance = { shq: "8", mode: "rail" }
const z39rn = RULES._rail_ctx(z39, "0320")
ok(z39rn.mul === 1 && z39rn.capOf("0425") === 10,
	"21.431 STAVKA 自 NF 铁路运输：全效 1 点 / 10 格")
const z39ra = RULES._rail_ctx(z39, "AREA:彼得罗扎沃茨克")
ok(z39ra.mul === 2, "地图外 Area 同样参与半效判定（该 Area 属 WF）")
z39.shq_advance = { shq: "25", mode: "rail" }
ok(RULES._rail_ctx(z39, "1019").mul === 1, "OKW 自 WF 铁路：全效 1 点档")

/* ================= Z40. 11.7 / 11.71 补充兵成本与 SS 名额 ================= */
console.log("\n== Z40. 11.7 / 11.71 成本与 SS 名额 ==")
const z40 = RULES.setup(20261104, GRAND, {})
const z40ap = data.units.find(u => sideOf(u.id) === "AP")
const z40ax = data.units.find(u => sideOf(u.id) === "AX")
const z40base = (side, u) => RULES._unit_cost_total(z40, side, u, null, false)
/* 11.7 + 11.71：盟军在未激活的 MF 内补充，MF 半价之上再翻倍（合计 ×4） */
ok(RULES._unit_cost_total(z40, "AP", z40ap, "3010", false) ===
	Math.ceil(z40base("AP", z40ap) * 4), "11.71 盟军 MF 未激活：Extreme×2 再 ×2 = ×4")
z40.front_active = { ...(z40.front_active || {}), MF: true }
ok(RULES._unit_cost_total(z40, "AP", z40ap, "3010", false) ===
	Math.ceil(z40base("AP", z40ap) * 1.5), "11.7 MF 激活后盟军只付 Extreme ×1.5")
z40.front_active.MF = false
ok(RULES._unit_cost_total(z40, "AX", z40ax, "3010", false) ===
	Math.ceil(z40base("AX", z40ax) * 2), "11.71 的再翻倍只对盟军（轴心 ×2）")
/* 11.71 + Extreme：BH 的 ×2 与 Extreme 叠乘 */
z40.beachheads = [ { hex: "0320", side: "AX" } ]
ok(RULES._unit_cost_total(z40, "AX", z40ax, "0320", false) ===
	Math.ceil(z40base("AX", z40ax) * 3), "11.71 BH ×2 与 NF Extreme ×1.5 叠乘（=×3）")
/* 11.7：SS 每战线每月 1 step —— 候选按战线过滤，不再被全局计数带走 */
const z40ssDefs = data.units.filter(u => /SS/.test(u.name || "")).slice(0, 2)
if (z40ssDefs.length >= 2) {
	const z40s = gameSetup(20261104)
	const z40ss = z40ssDefs.map(def => {
		let us = z40s.units.find(x => x.id === def.id)
		if (!us) {
			us = { id: def.id, grid: "1321", level: def.level_min, entry: 1 }
			z40s.units.push(us)
		}
		us.level = def.level_min
		return us
	})
	z40ss[0].grid = "1321"                // 柏林（WF）
	z40ss[1].grid = "1126"                // 柯尼斯堡（EF）
	z40s.phase = "production"
	z40s.ss_front = { WF: 1 }
	/* 起始 PP 为 0，这里补足 PP 专测 SS 名额 */
	z40s.pp.AX = Math.max(z40s.pp.AX || 0, 200)
	z40s.front_pp.AX.WF = Math.max(z40s.front_pp.AX.WF || 0, 200)
	z40s.front_pp.AX.EF = Math.max(z40s.front_pp.AX.EF || 0, 200)
	const z40r = RULES._restorable_units(z40s, "AX")
	ok(!z40r.includes(z40ss[0].id), "11.7 WF 已用 SS 名额：WF 的 SS 单位不可恢复")
	ok(z40r.includes(z40ss[1].id), "11.7 EF 名额未用：EF 的 SS 单位仍可恢复")
}

/* ================= Z41. 20.1 西波兰兼并 / 20.12 柏林 / 20.132 意大利 ================= */
console.log("\n== Z41. 20.1 / 20.12 / 20.132 ==")
const z41 = gameSetup(20261104)
const z41rebuild = st => RULES._rebuild_targets(st, "AX", { nation: "GE", type: "步兵" })
ok(!z41rebuild(z41).includes("1124"), "20.1 DE PW 前：但泽(1124)不算德国本土到达点")
ok(z41rebuild(z41).includes("1321"), "20.1 DE PW 前：柏林仍是德国本土到达点")
z41.flags.phony_war = true
ok(RULES._german_homeland(z41).includes("波兰西部"), "20.1 DE PW 后：西波兰（含但泽 1124）并入本土")
ok(!RULES._german_homeland(gameSetup(20261104)).includes("波兰西部"),
	"20.1 DE PW 前：西波兰不算本土")
/* 20.12：柏林须经铁路连到另一座友方胜利城市 */
const z41b = gameSetup(20261104)
ok(RULES._grand_base_supply_sources(z41b, "AX").has("1321"), "20.12 柏林连通其他胜利城市：是补给起点")
const z41c = gameSetup(20261104)
for (const h of [ "1019", "1218", "1719", "1126", "1823", "1521" ])
	z41c.control[h] = "AP"
ok(!RULES._grand_base_supply_sources(z41c, "AX").has("1321"),
	"20.12 柏林失去其他友方胜利城市：不再是轴心补给起点")
/* 20.132：意大利本土 4 单位上限，士气崩溃后解除 */
const z41i = gameSetup(20261104)
const z41ge = z41i.units.filter(us => (data.units.find(u => u.id === us.id) || {}).nation === "GE")
const z41rome = "2419"
for (const us of z41ge.slice(0, 4)) us.grid = z41rome
const z41probe = { id: "_probe", nation: "GE", type: "步兵", grid: "1321" }
ok(RULES._occupation_blocked(z41i, z41probe, z41rome) === true,
	"20.132 意大利本土已有 4 个外国轴心单位：再进被拒")
z41i.demoralized = { 意大利: true }
ok(RULES._occupation_blocked(z41i, z41probe, z41rome) === false,
	"20.132 意大利士气崩溃：占领限制解除")

/* ================= Z42. 16.5 / 16.41 / 20.17 / 20.36 联盟反应与背叛 ================= */
console.log("\n== Z42. 16.5 / 16.41 联盟反应与背叛 ==")
const z42T = RULES._reaction_table
let z42n = 0
for (const r in z42T) z42n += z42T[r].length
ok(z42n === 32, "16.5 反应表 32 条连接（原表核对），实际=" + z42n)
ok(RULES._reaction_row_order.length === 14, "16.5 行序 14 国")
ok((z42T["南斯拉夫"] || []).some(l => l.n === "意大利" && l.dr[0] === 1 && l.tag === "AX"),
	"16.5 南斯拉夫→意大利 1*")
ok((z42T["意大利"] || []).some(l => l.n === "西班牙" && l.dr[1] === null &&
	l.cond === "spain_republican"), "16.5 意大利→西班牙 3R / 无反应")
ok((z42T["挪威"] || []).some(l => l.n === "瑞典" && l.dr[0] === null && l.dr[1] === 1 &&
	l.cond === "norway_axis"), "16.5 挪威→瑞典 - / 1X")
/* 16.41：只作废「有利于背叛方」的反应 */
const z42a = gameSetup(20261104)
z42a.betrayed = {}
z42a.log = []
RULES._alliance_checks(z42a, "南斯拉夫", "AP")
ok(!z42a.log.some(l => l.indexOf(">16.41") === 0), "16.41 未背叛：不产生作废日志")
const z42b = gameSetup(20261104)
z42b.betrayed = { AX: true }
z42b.log = []
RULES._alliance_checks(z42b, "南斯拉夫", "AP")
ok(z42b.log.some(l => l.indexOf(">16.41") === 0 && l.indexOf("意大利") !== -1),
	"16.41 轴心背叛：亲轴反应（意大利）作废")
ok(!z42b.log.some(l => l.indexOf(">16.41") === 0 && l.indexOf("希腊") !== -1),
	"16.41 轴心背叛：倒向盟军的反应（希腊）照常")
/* 20.36：盟军背叛对称 */
const z42g = gameSetup(20261104)
z42g.betrayed = { AP: true }
z42g.log = []
RULES._alliance_checks(z42g, "南斯拉夫", "AX")
ok(z42g.log.some(l => l.indexOf(">16.41") === 0 && l.indexOf("希腊") !== -1),
	"20.36 盟军背叛：亲盟反应（希腊）作废")
/* 20.17：背叛后不再授予突袭 */
const z42c = gameSetup(20261104)
z42c.betrayed = {}
RULES._declare_war_on(z42c, "AX", "丹麦")
ok(!!(z42c.surprised && z42c.surprised["丹麦"] !== undefined),
	"20.16 未背叛：宣战授予突袭")
const z42d = gameSetup(20261104)
z42d.betrayed = { AX: true }
RULES._declare_war_on(z42d, "AX", "丹麦")
ok(!(z42d.surprised && z42d.surprised["丹麦"] !== undefined),
	"20.17 轴心背叛后：宣战不再授予突袭")
/* 16.41 / 16.6：背叛方 DE 骰 +1（统一入口），Always 类不受影响 */
const z42e = gameSetup(20261104)
z42e.betrayed = { AX: true }
z42e.log = []
RULES._de_roll(z42e, "AX", "S1")
ok(z42e.log.some(l => l.indexOf("修正 1") !== -1), "16.41 背叛方 DE 骰 +1（统一入口）")
const z42f = gameSetup(20261104)
z42f.betrayed = {}
const z42r = RULES._de_roll(z42f, "AX", "PP")
ok(z42r.ok === true && z42r.value === null, "16.6 Always 类事件不掷骰、不受背叛影响")

console.log("== Z43. C7-A 批：表驱动 DE / 一次性 / Count ==")
/* 2026-11-07 裁定：DE 一旦成功不再出现；失败可再掷 */
const z43a = gameSetup(20261107)
z43a.phase = "diplomacy"
z43a.active = "Axis Powers"
z43a.de_done = { AP: true, AX: false }
z43a.de_side = "AX"
z43a.date_start = { year: 1940, month: 3 }
z43a.date_idx = 0
RULES._apply_timed_events(z43a)
ok(RULES._de_options(z43a, "AX").includes("DS"), "DS 未成功前在候选内")
for (let i = 0; i < 20 && z43a.flags.denmark_axis !== true; i++)
	RULES._apply_de(z43a, "AX", "DS")
ok(z43a.de_fired && z43a.de_fired.DS === 1, "DS 成功后记入 de_fired")
ok(!RULES._de_options(z43a, "AX").includes("DS"), "成功过的 DE 不再出现（一次性）")
const z43b = gameSetup(20261107)
z43b.flags.norway_np = true
ok(RULES._de_options(z43b, "AP").includes("NX"), "NX 前置成立")
const nxRoll = RULES._de_meta.NX.roll
RULES._de_meta.NX.roll = [ -5, -5 ]      /* 临时把骰段改成必失败 */
RULES._apply_de(z43b, "AP", "NX")
RULES._de_meta.NX.roll = nxRoll
ok(!z43b.de_fired || !z43b.de_fired.NX, "失败的 DE 不记 de_fired")
ok(RULES._de_options(z43b, "AP").includes("NX"), "失败的 DE 下月仍可再掷")
/* SM Count = 战争年（1–5 月归上一年）+ 大德国被占格 */
const z43c = gameSetup(20261107)
z43c.date_start = { year: 1940, month: 7 }
z43c.date_idx = 0
z43c.flags.curzon_line = true
ok(RULES._de_sm_count(z43c) === 2, "SM Count = 战争年 2 + 0，实际=" + RULES._de_sm_count(z43c))
z43c.control["1823"] = "AP"          /* 维也纳（奥地利并入德国标签） */
z43c.control["1321"] = "SU"          /* 柏林 */
ok(RULES._de_sm_count(z43c) === 4, "SM Count 计入大德国被占格（维也纳+柏林）")
const z43d = gameSetup(20261107)
z43d.date_start = { year: 1940, month: 3 }
z43d.date_idx = 0
ok(RULES._de_sm_count(z43d) === 1, "1940-03 属 1939 冬季 → 战争年 1")
/* VF Count：曾被轴心占据、现由盟军控制的法国格，港口双计 */
const frHexes = Object.keys(data.geography.cells)
	.filter(h => data.geography.cells[h].nation === "法国北部")
const isPortH = h => {
	const c = data.geography.cells[h]
	const t = c.terrain || []
	return t.indexOf("大港口") !== -1 || t.indexOf("小港口") !== -1 ||
		(c.city || []).some(x => x.port)
}
const frPort = frHexes.find(isPortH)
const frInland = frHexes.find(h => !isPortH(h))
const z43e = gameSetup(20261107)
z43e.fr_ax_occ = { [frPort]: 1, [frInland]: 1 }
z43e.control[frPort] = "AP"
z43e.control[frInland] = "AP"
ok(RULES._de_vf_count(z43e) === 3, "VF Count：港口格按 2 计（1 港 + 1 内陆 = 3）")
z43e.control[frInland] = "AX"
ok(RULES._de_vf_count(z43e) === 2, "未被盟军夺回的法格不计")
/* 2F Count = AP 的 Prep×1 + Ready×2 */
const z43f = gameSetup(20261107)
const exp2f = (z43f.bh_counters || []).filter(b => b.side === "AP" && b.status === "prep").length +
	2 * (z43f.bh_counters || []).filter(b => b.side === "AP" && b.status === "ready").length
ok(RULES._de_2f_count(z43f) === exp2f, "2F Count = Prep + 2×Ready，实际=" + RULES._de_2f_count(z43f))
/* 多档骰段：前置更具体的档优先 */
const z43g = gameSetup(20261107)
z43g.flags.curzon_line = true
z43g.nation_status.南斯拉夫 = "AP"
const specG = RULES._de_spec(z43g, "SM")
ok(Array.isArray(specG) && specG[0] === 1 && specG[1] === 3, "SM：南斯拉夫入盟 → 1–3 档")
z43g.flags.bulgaria_axis = true
const specG2 = RULES._de_spec(z43g, "SM")
ok(Array.isArray(specG2) && specG2[1] === 4, "SM：加 BX → 1–4 档（更具体者胜出）")
/* p.89：VF = 维希加入盟军（自由法国），且 2F 立即自动发生 */
const z43h = gameSetup(20261107)
for (const h of Object.keys(data.geography.cells)) {
	const n0 = data.geography.cells[h].nation
	if (n0 === "法国南部" || n0 === "科西嘉岛")
		z43h.control[h] = "中立"
}
z43h.flags.soviet_mobilized = true
z43h.flags.vichy_established = true
z43h.nation_status.维希 = "中立"
z43h.exploited = { "法国": true }
z43h.fr_ax_occ = { [frPort]: 1 }
z43h.control[frPort] = "AP"
ok(RULES._de_options(z43h, "AP").includes("VF"), "VF 属盟军候选（苏参战 + 法国被榨取）")
ok(!RULES._de_options(z43h, "AX").includes("VF"), "VF 不是轴心事件")
for (let i = 0; i < 80 && z43h.flags.free_france !== true; i++)
	RULES._apply_de(z43h, "AP", "VF")
ok(z43h.flags.free_france === true && z43h.flags.second_front === true,
	"VF → 自由法国 + 第二战场立即发生")

console.log("== Z44. C7 苏联预备队到场 / 多档取最大 ==")
/* 2026-11-07 用户口径：「a/b」中 a = 到场兵力，b = 最大兵力 */
const z44a = gameSetup(20261107)
z44a.date_start = { year: 1941, month: 12 }
z44a.date_idx = 0
z44a.flags.curzon_line = true
z44a.flags.polish_partition = true
for (let i = 0; i < 60 && z44a.flags.soviet_mobilized !== true; i++)
	RULES._apply_de(z44a, "AP", "SM")
ok(z44a.flags.soviet_mobilized === true, "SM 成功（≤ Count）")
const lvOf = (st, id) => {
	const us = st.units.find(x => x.id === id)
	return us ? us.level : null
}
ok([ "208", "209", "210", "211", "212", "213", "214", "215", "216", "217", "218" ]
	.every(id => lvOf(z44a, id) === 1),
	"SM：Reserve Armies 208–218 各 1cv 到场，实际=" +
	[ "208", "209", "210", "211", "212", "213", "214", "215", "216", "217", "218" ]
		.map(id => lvOf(z44a, id)).join("/"))
ok(![ "203", "204", "205", "206", "207" ].some(id =>
	z44a.units.some(x => x.id === id)),
	"SM 不带来 Strategic Reserve（203–207）")
const z44b = gameSetup(20261107)
for (let i = 0; i < 80 && !z44b.units.some(x => x.id === "207"); i++)
	RULES._apply_de(z44b, "AP", "SE")
const se207 = z44b.units.find(x => x.id === "207")
ok(!!se207 && se207.grid === "0925" && se207.level === 2,
	"SE：6 机步 2 cv 进入待部署区（下次生产到场）")
const z44c = gameSetup(20261107)
z44c.date_start = { year: 1941, month: 6 }
z44c.date_idx = 0
RULES._apply_timed_events(z44c)
z44c.flags.curzon_line = true
ok(RULES._de_sr_count(z44c) >= 2,
	"SR Count = (轴心东线单位 − 前线格)/2，实际=" + RULES._de_sr_count(z44c))
for (let i = 0; i < 80 && !z44c.units.some(x => x.id === "207"); i++)
	RULES._apply_de(z44c, "AP", "SR")
const sr207 = z44c.units.find(x => x.id === "207")
ok(!!sr207 && /^\d{4}$/.test(sr207.grid) && sr207.level === 2,
	"SR：战略预备队上场（2 cv）")
/* 多档骰段取「算出来最大的」那一档 */
const z44d = gameSetup(20261107)
z44d.flags.curzon_line = true
z44d.nation_status.南斯拉夫 = "AP"
z44d.flags.bulgaria_axis = true
const specD = RULES._de_spec(z44d, "SM")
ok(Array.isArray(specD) && specD[1] === 4,
	"SM 多档：1–4 档的可成功值最大 → 取它（Count 此时为 1）")
const z44e = gameSetup(20261107)
z44e.date_start = { year: 1945, month: 7 }
z44e.date_idx = 0
z44e.flags.curzon_line = true
z44e.nation_status.南斯拉夫 = "AP"
z44e.flags.bulgaria_axis = true
const specE = RULES._de_spec(z44e, "SM")
ok(specE && typeof specE === "object" && !!specE.le,
	"SM 多档：1945 年 Count(7) 大于固定档 → 取 Count 型")

console.log("== Z45. C 批：中东委任地 ME/MR/TC/TX ==")
function pacifyBalkans(st) {
	for (const h in data.geography.cells) {
		const n0 = data.geography.cells[h].nation
		if ([ "希腊", "阿尔巴尼亚", "匈牙利", "罗马尼亚", "保加利亚", "南斯拉夫" ]
			.indexOf(n0) !== -1)
			st.control[h] = "AX"
	}
	st.nation_status.保加利亚 = "AX"
	st.nation_status.希腊 = "AX"
}
ok(RULES._mandate_of_region("波斯南部") === "波斯" &&
	RULES._mandate_of_region("波斯北部") === "波斯",
	"20.92 波斯南北两片同属「波斯」委任地")
ok(RULES._mandate_of_region("伊拉克") === "伊拉克" &&
	RULES._mandate_of_region("德国") === null, "只认 4 个委任地")
const z45a = gameSetup(20261107)
pacifyBalkans(z45a)
const meOpts = RULES._de_options(z45a, "AX")
ok(meOpts.includes("ME:叙利亚") && meOpts.includes("ME:伊拉克"),
	"ME 可指定 叙利亚/伊拉克")
/* 2026-11-07 用户口径：候选要「全部列出」，一个委任地一个按钮 */
z45a.phase = "diplomacy"
z45a.active = "Axis Powers"
z45a.de_done = { AP: true, AX: false }
z45a.de_side = "AX"
const meView = RULES.view(z45a, "Axis Powers")
const meOptsNow = RULES._de_options(z45a, "AX")
const meLabels = Object.keys(meView.action_labels || {})
ok(meLabels.filter(k => k.indexOf("ME:") === 0).length ===
	meOptsNow.filter(k => k.indexOf("ME:") === 0).length,
	"ME 候选全部列出（每个委任地一个按钮）")
ok((meView.action_labels || {})["ME:叙利亚"] === "中东起义（叙利亚）",
	"ME 候选标签含事件名与委任地，实际=" + (meView.action_labels || {})["ME:叙利亚"])
ok(!meOpts.some(o => o.indexOf("ME:波斯") === 0), "另一地未成功时 波斯 不可指定")
z45a.flags.soviet_mobilized = true
z45a.me_done = { 伊拉克: 1 }
const meOpts2 = RULES._de_options(z45a, "AX")
ok(meOpts2.includes("ME:波斯"), "另一地已成功 + 苏联参战 → 波斯 可指定")
ok(!meOpts2.includes("ME:伊拉克"), "已成功的委任地不再出现（每地 1 次）")
const z45b = gameSetup(20261107)
z45b.control["3419"] = "AX"
z45b.control["3524"] = "AX"
ok(RULES._de_me_count(z45b) === 2,
	"ME Count = 轴心控制的利/埃大港数，实际=" + RULES._de_me_count(z45b))
const z45c = gameSetup(20261107)
pacifyBalkans(z45c)
for (const h of [ "3419", "3524", "3532", "3635" ])
	z45c.control[h] = "AX"
for (let i = 0; i < 60 && !z45c.me_done; i++)
	RULES._apply_de(z45c, "AX", "ME:叙利亚")
ok(!!(z45c.me_done && z45c.me_done.叙利亚), "ME：叙利亚 入轴并记入 me_done")
ok(z45c.nation_status.叙利亚 === "AX", "ME：叙利亚 国家状态转轴心")
ok(z45c.units.some(us => us.id === "109"), "ME：叙利亚 本国部队（109）已部署")
const z45d = gameSetup(20261107)
const palGarrison = z45d.units.find(us => us.grid === "3436")
if (palGarrison)
	palGarrison.grid = "0815"          /* 移出地图（待部署区） */
ok(RULES._de_options(z45d, "AX").includes("MR:巴勒斯坦"),
	"MR：无守军的巴勒斯坦可叛乱")
for (let i = 0; i < 60 && !z45d.mr_done; i++)
	RULES._apply_de(z45d, "AX", "MR:巴勒斯坦")
const rebel = z45d.units.find(us => us.id === "111")
ok(!!rebel && rebel.grid === "3436" && rebel.level === 0,
	"MR：111 以骨干强度(0)出现在耶路撒冷")
ok(!!(z45d.mr_done && z45d.mr_done.巴勒斯坦 === 1), "MR 记入 mr_done")
for (let i = 0; i < 40 && z45d.mr_done.巴勒斯坦 < 2; i++)
	RULES._apply_de(z45d, "AX", "MR:巴勒斯坦")
ok(z45d.mr_done.巴勒斯坦 >= 2, "MR 同一委任地可再次发生（不限次）")
const z45e = gameSetup(20261107)
pacifyBalkans(z45e)
z45e.control["3419"] = "AX"
z45e.control["3337"] = "AX"
ok(RULES._de_tc_count(z45e) === 1,
	"TC Count = 轴心控制的委任地首都数，实际=" + RULES._de_tc_count(z45e))
const ppBeforeTC = z45e.pp.AX
for (let i = 0; i < 80 && !z45e.flags.turkey_transit_ax; i++)
	RULES._apply_de(z45e, "AX", "TC")
ok(z45e.flags.turkey_transit_ax === true, "TC：轴心获土耳其铁路通行权")
ok(z45e.pp.AX === ppBeforeTC + 5,
	"TC：轴心 +5 PP，实际 " + ppBeforeTC + "→" + z45e.pp.AX)
const z45f = gameSetup(20261107)
/* 让 4 个边境城市都处于「苏控但无守军」 */
for (const h of [ "2641", "2742", "2843", "2943" ]) {
	z45f.control[h] = "SU"
	z45f.units = z45f.units.filter(us => us.grid !== h)
}
ok(RULES._de_tx_count(z45f) === 4,
	"TX Count = 土耳其边境无防守苏联城市数，实际=" + RULES._de_tx_count(z45f))
pacifyBalkans(z45f)
z45f.flags.soviet_mobilized = true
ok(RULES._de_options(z45f, "AX").includes("TX"), "TX 前置：苏参战 + 巴尔干绥靖")
for (let i = 0; i < 80 && z45f.nation_status.土耳其 !== "AX"; i++)
	RULES._apply_de(z45f, "AX", "TX")
ok(z45f.nation_status.土耳其 === "AX" && z45f.front_active.EF === true,
	"TX：土耳其入轴 + 东线激活")
const z45g = gameSetup(20261107)
/* 2026-11-12 裁定：伊拉克/叙利亚/波斯开局不归盟军控制（保持中立），
 * 因此盟军对伊拉克宣战构成背叛（16.41；21.396 的例外需 DE 条件）。 */
RULES._declare_war_on(z45g, "AP", "伊拉克")
ok(z45g.betrayed.AP === true,
	"伊拉克为中立委任地：盟军对其宣战构成背叛")
const z45h = gameSetup(20261107)
z45h.me_done = { 伊拉克: 1 }
RULES._declare_war_on(z45h, "AP", "伊拉克")
ok(!z45h.betrayed.AP, "21.396 已入轴的委任地：盟军宣战不算背叛（逐地）")

console.log("== Z46. B 批：TB/SC/SW/FI/RE/SJ/BP/AC/JI ==")
const z46a = gameSetup(20261107)
z46a.flags.soviet_mobilized = true
z46a.control["3635"] = "AP"
z46a.control["2804"] = "AP"
z46a.control["0920"] = "AP"          /* 哥本哈根（丹麦唯一港口） */
z46a.flags.effective_blockade = true
/* 轴心失去全部港口 = 没有「在铁路补给内的大西洋港口」；
 * 同时把挪威/丹麦的全部港口交给盟军（EB 的「全部海军基地」） */
for (const h in data.geography.cells) {
	const c = data.geography.cells[h]
	const t = c.terrain || []
	const port = t.indexOf("大港口") !== -1 || t.indexOf("小港口") !== -1 ||
		(c.city || []).some(x => x.port)
	if (!port)
		continue
	if (z46a.control[h] === "AX" || c.nation === "丹麦" || c.nation === "挪威")
		z46a.control[h] = "AP"
}
ok(RULES._de_options(z46a, "AP").includes("TB"),
	"TB 前置成立（EB + 丹麦全部港口归盟军 + 轴心无大西洋铁路港口）")
const axBeforeTB = RULES._grand_front_income(z46a, "AX").WF
for (let i = 0; i < 80 && !z46a.flags.total_blockade; i++)
	RULES._apply_de(z46a, "AP", "TB")
const axAfterTB = RULES._grand_front_income(z46a, "AX").WF
ok(z46a.flags.total_blockade === true, "TB：全面封锁生效")
ok(axAfterTB === Math.max(0, axBeforeTB - 5),
	"TB：轴心 −5 PP（前置成立期间），实际 " + axBeforeTB + "→" + axAfterTB)
const z46b = gameSetup(20261107)
z46b.date_start = { year: 1942, month: 6 }
z46b.date_idx = 0
/* 256 现在初设在卡拉奇 Area；RS 前置要求印度 Area 无 AP 单位，测试时先移出。 */
z46b.units.find(us => us.id === "256").grid = "3306"
pacifyBalkans(z46b)
z46b.flags.rising_sun = false
const apNoRS = RULES._grand_front_income(z46b, "AP").WF
z46b.flags.rising_sun = true
const apYesRS = RULES._grand_front_income(z46b, "AP").WF
ok(apYesRS === Math.max(0, apNoRS - 10),
	"RS：S'42 后盟军 −10 PP，实际 " + apNoRS + "→" + apYesRS)
const z46c = gameSetup(20261107)
z46c.flags.second_front = true
z46c.control["0320"] = "AP"
ok(RULES._de_options(z46c, "AP").includes("SC"),
	"SC 前置：2F + 瑞典中立 + 奥斯陆盟军控制")
const apBeforeSC = z46c.pp.AP
for (let i = 0; i < 60 && !z46c.flags.sweden_cooperates; i++)
	RULES._apply_de(z46c, "AP", "SC")
ok(z46c.flags.sweden_cooperates === true, "SC：瑞典与盟军合作")
ok(z46c.pp.AP === apBeforeSC + 4, "SC：盟军 +4 PP")
z46c.nation_status.挪威 = "AP"
ok(RULES._de_options(z46c, "AP").includes("SW"), "SW 前置：SC + 挪威盟军控制")
for (let i = 0; i < 60 && z46c.nation_status.瑞典 !== "AP"; i++)
	RULES._apply_de(z46c, "AP", "SW")
ok(z46c.nation_status.瑞典 === "AP", "SW：瑞典加入盟军")
ok(RULES._de_options(z46c, "AP").includes("FI"), "FI 前置：瑞典盟军控制")
for (let i = 0; i < 60 && z46c.nation_status.芬兰 !== "AP"; i++)
	RULES._apply_de(z46c, "AP", "FI")
ok(z46c.nation_status.芬兰 === "AP", "FI：芬兰加入盟军")
const z46d = gameSetup(20261107)
z46d.flags.spain_republican = true
z46d.nation_status.意大利 = "AX"
z46d.flags.soviet_mobilized = true
z46d.nation_status.葡萄牙 = "AP"
ok(RULES._de_options(z46d, "AP").includes("RE"),
	"RE 前置：意轴心 + 苏参战 + 盟控葡萄牙 + 共和派")
for (let i = 0; i < 60 && !z46d.flags.republican_spain_allied; i++)
	RULES._apply_de(z46d, "AP", "RE")
ok(z46d.nation_status.西班牙 === "AP", "RE：西班牙加入盟军")
ok(z46d.units.some(us => us.id === "410"), "RE：部署共和西班牙部队（410）")
const z46e = gameSetup(20261107)
z46e.flags.finnish_armistice_rejected = true
const axPP0SJ = z46e.pp.AX
for (let i = 0; i < 60 && z46e.nation_status.瑞典 !== "AX"; i++)
	RULES._apply_de(z46e, "AX", "SJ")
ok(z46e.nation_status.瑞典 === "AX", "SJ：瑞典加入轴心")
ok(z46e.pp.AX === axPP0SJ + 6, "SJ：轴心 +6 PP（无顺从未加 4）")
const z46f = gameSetup(20261107)
z46f.flags.soviet_mobilized = true
ok(RULES._de_options(z46f, "AX").includes("BP"), "BP 前置：苏联参战")
for (let i = 0; i < 80 && !z46f.flags.balkan_pact_done; i++)
	RULES._apply_de(z46f, "AX", "BP")
ok(z46f.flags.balkan_pact_done === true, "BP：巴尔干协约生效")
ok((z46f.cooperating && z46f.cooperating.保加利亚 === "AX") ||
	z46f.nation_status.保加利亚 === "AX", "BP：保加利亚与轴心合作")
const z46g = gameSetup(20261107)
z46g.flags.soviet_mobilized = true
for (let i = 0; i < 60 && !z46g.flags.anti_comintern; i++)
	RULES._apply_de(z46g, "AX", "AC")
ok(z46g.cooperating && z46g.cooperating.西班牙 === "AX",
	"AC：国民西班牙与轴心合作")
const z46h = gameSetup(20261107)
z46h.date_start = { year: 1941, month: 6 }
z46h.date_idx = 0
z46h.flags.soviet_mobilized = true
const suBeforeJI = RULES._grand_front_income(z46h, "SU").EF
for (let i = 0; i < 60 && !z46h.flags.soviet_ji; i++)
	RULES._apply_de(z46h, "AX", "JI")
ok(z46h.flags.soviet_ji === true, "JI：日本介入远东")
ok(RULES._grand_front_income(z46h, "SU").EF === Math.max(0, suBeforeJI - 10),
	"JI：苏联基础产能永久 −10，实际 " + suBeforeJI + "→" +
	RULES._grand_front_income(z46h, "SU").EF)

console.log("== Z47. 16.6 剩余事件 RB/RG/YX/FX/SX/VX ==")
const z47a = gameSetup(20261107)
z47a.defeated = { 法国: true, 波兰: true }
ok(RULES._de_options(z47a, "AX").includes("RB"),
	"RB 前置：法、波均战败 + 罗马尼亚中立")
RULES._apply_de(z47a, "AX", "RB")
ok(z47a.flags.rumania_ceded === true, "RB：罗马尼亚割让比萨拉比亚")
ok(z47a.control["2523"] === "SU" ||
	Object.keys(data.geography.cells).some(h =>
		data.geography.cells[h].nation === "比萨拉比亚" && z47a.control[h] === "SU"),
	"RB：比萨拉比亚转归苏联")
const z47b = gameSetup(20261107)
z47b.flags.soviet_mobilized = true
z47b.nation_status.罗马尼亚 = undefined
const axPP0RG = z47b.pp.AX
ok(RULES._de_options(z47b, "AX").includes("RG"), "RG 前置：苏联动员")
for (let i = 0; i < 80 && !z47b.flags.vienna_award; i++)
	RULES._apply_de(z47b, "AX", "RG")
ok(z47b.flags.vienna_award === true, "RG：维也纳裁决生效")
ok(z47b.nation_status.匈牙利 === "AX", "RG：匈牙利自动入轴（HX 自动发生）")
ok(z47b.cooperating.罗马尼亚 === "AX", "RG：罗马尼亚与轴心合作")
ok(z47b.pp.AX === axPP0RG + 5, "RG：轴心 +5 PP")
const z47c = gameSetup(20261107)
z47c.nation_status.罗马尼亚 = "AX"
z47c.nation_status.匈牙利 = "AX"
ok(RULES._de_options(z47c, "AX").includes("YX"),
	"YX 前置：罗马尼亚轴心 + 匈牙利轴心")
for (let i = 0; i < 60 && z47c.nation_status.南斯拉夫 !== "AX"; i++)
	RULES._apply_de(z47c, "AX", "YX")
ok(z47c.nation_status.南斯拉夫 === "AX", "YX 成功：南斯拉夫加入轴心")
const z47d = gameSetup(20261107)
z47d.nation_status.罗马尼亚 = "AX"
z47d.nation_status.匈牙利 = "AX"
const yxRoll = RULES._de_meta.YX.rows[0].roll
RULES._de_meta.YX.rows[0].roll = [ -5, -5 ]      /* 强迫失败 */
RULES._apply_de(z47d, "AX", "YX")
RULES._de_meta.YX.rows[0].roll = yxRoll
ok(z47d.nation_status.南斯拉夫 === "AP",
	"YX 失败：南斯拉夫自动加入盟军（YU 自动发生）")
ok(z47d.de_fired && z47d.de_fired.YU === 1, "YX 失败：YU 记为已发生")
const z47e = gameSetup(20261107)
z47e.flags.finland_limited_war = true
z47e.control["0532"] = "AX"          /* 列宁格勒 */
const axPP0FX = z47e.pp.AX
ok(RULES._de_options(z47e, "AX").includes("FX"),
	"FX 前置：芬兰有限战争 + 列宁格勒轴心控制")
for (let i = 0; i < 60 && !z47e.flags.finland_axis; i++)
	RULES._apply_de(z47e, "AX", "FX")
ok(z47e.flags.finland_axis === true, "FX：芬兰加入轴心")
ok(z47e.pp.AX === axPP0FX + 3, "FX：芬兰产能转轴心 +3 PP")
const z47f = gameSetup(20261107)
z47f.flags.axis_north_africa_victory = true
for (const h in data.geography.cells) {
	const n0 = data.geography.cells[h].nation
	if (n0 === "法国北部" || n0 === "法国南部")
		z47f.control[h] = "AX"
}
ok(RULES._de_options(z47f, "AX").includes("SX"),
	"SX 前置：北非胜利 + 全法轴心控制 + 国民派西班牙")
for (let i = 0; i < 60 && z47f.nation_status.西班牙 !== "AX"; i++)
	RULES._apply_de(z47f, "AX", "SX")
ok(z47f.nation_status.西班牙 === "AX", "SX：国民西班牙加入轴心")
const z47g = gameSetup(20261107)
for (const h in data.geography.cells) {
	const n0 = data.geography.cells[h].nation
	if (n0 === "法国南部" || n0 === "科西嘉岛")
		z47g.control[h] = "中立"
}
z47g.flags.vichy_established = true
z47g.nation_status.维希 = "中立"
const brUnit = z47g.units.find(us => us.id === "250")
if (brUnit)
	brUnit.grid = "2306"                /* 马德里 */
ok(RULES._de_options(z47g, "AX").includes("VX"),
	"VX 前置：维希中立 + 西班牙境内有盟军单位")
for (let i = 0; i < 80 && z47g.nation_status.维希 !== "AX"; i++)
	RULES._apply_de(z47g, "AX", "VX")
ok(z47g.nation_status.维希 === "AX", "VX：维希加入轴心")

console.log("== Z48. 20.44 崩溃触发 / IX / FL / SE ==")
const z48a = gameSetup(20261107)
z48a.defeated = { 波兰: true }
z48a.control["1514"] = "AX"          /* 巴黎 */
RULES._run_politics(z48a, "Axis Powers")
ok(z48a.demoralized && z48a.demoralized.法国 === true,
	"20.44 波兰战败 + 轴心控制巴黎 → 法国士气崩溃")
const z48b = gameSetup(20261107)
z48b.control["1514"] = "AX"
RULES._run_politics(z48b, "Axis Powers")
ok(!(z48b.demoralized && z48b.demoralized.法国),
	"20.44 波兰未战败时法国不崩溃")
const z48c = gameSetup(20261107)
for (const name of [ "索罗卡", "彼得罗扎沃茨克", "摩尔曼斯克" ])
	z48c.units = z48c.units.filter(us => us.grid !== "AREA:" + name)
ok(RULES._de_fl_count(z48c) === 3,
	"FL Count = 芬兰边境 3 个无守军 Area，实际=" + RULES._de_fl_count(z48c))
const z48d = gameSetup(20261107)
z48d.units.push({ id: "288", grid: "1037", level: 2, entry: 999 })
ok(RULES._de_spec(z48d, "SE")[1] === 2, "SE：德军进入母俄罗斯 → 1–2")
const z48e = gameSetup(20261107)
z48e.units.push({ id: "288", grid: "0330", level: 2, entry: 999 })
ok(RULES._de_spec(z48e, "SE")[1] === 1, "SE：德军只在芬兰 → 1")
const z48f = gameSetup(20261107)
for (const h in data.geography.cells)
	if (data.geography.cells[h].nation === "法国北部")
		z48f.control[h] = "AX"
ok(RULES._de_ix_count(z48f) >= 2,
	"IX Count = 轴心控制的法国格数（+ 被歼法军），实际=" + RULES._de_ix_count(z48f))
ok(RULES._de_options(z48f, "AX").includes("IX"), "IX 前置成立（轴心控制法国格）")
for (let i = 0; i < 60 && z48f.nation_status.意大利 !== "AX"; i++)
	RULES._apply_de(z48f, "AX", "IX")
ok(z48f.nation_status.意大利 === "AX" && z48f.front_active.MF === true,
	"IX：意大利入轴 + 地中海战线激活")

console.log("== Z49. FL 的德军限区 / SX 的西班牙军受限 ==")
const z49a = gameSetup(20261107)
const geUnit = { nation: "GE", type: "步兵" }
const geUs = z49a.units.find(us => {
	const u = data.units.find(x => x.id === us.id)
	return u && u.nation === "GE"
})
const finHexes = Object.keys(data.geography.cells).filter(h =>
	data.geography.cells[h].nation === "芬兰")
const ouluLinks = new Set()
for (const h of finHexes) {
	const c = data.geography.cells[h]
	if (c && c.nation === "芬兰" && (c.name || "").indexOf("奥卢") !== -1)
		ouluLinks.add(h)
}
ok(RULES._unit_move_range(z49a, data.units.find(u => u.nation === "GE"), geUs) === null,
	"FL 未生效时德军移动不受限")
z49a.flags.finland_limited_war = true
const geRange = RULES._unit_move_range(z49a, data.units.find(u => u.nation === "GE"), geUs)
ok(geRange && geRange instanceof Set, "FL 生效后德军移动受限（返回范围集合）")
const blockedFin = finHexes.find(h => !geRange.has(h))
ok(!!blockedFin, "FL：芬兰境内非 奥卢/佩萨莫 格不可进入")
z49a.flags.finland_axis = true
ok(RULES._unit_move_range(z49a, data.units.find(u => u.nation === "GE"), geUs) === null,
	"FX 之后德军可在芬兰全境（限制解除）")
const z49b = gameSetup(20261107)
const spUnit = z49b.units.find(us => {
	const u = data.units.find(x => x.id === us.id)
	return u && u.nation === "SP"
})
const spU = data.units.find(u => u.nation === "SP")
z49b.flags.spain_nationalist_axis = true
const spRange = RULES._unit_move_range(z49b, spU, spUnit ||
	{ grid: "2306" })
ok(spRange && spRange instanceof Set, "SX：西班牙军受限（返回范围集合）")
ok(spRange.has("2306"), "SX：西班牙军可留在本土（马德里）")
const germanHex = Object.keys(data.geography.cells).find(h =>
	data.geography.cells[h].nation === "德国" && (data.geography.cells[h].city || []).length)
ok(!spRange.has(germanHex), "SX：西班牙军不能进入德国")

console.log("== Z50. 21.392/21.472 组合空降 + 21.391 MF 跨战线 ==")
const z50a = gameSetup(20261107)
const apUnit = z50a.units.find(us => {
	const u = data.units.find(x => x.id === us.id)
	return u && (data.nations_by_code[u.nation] || {}).side === "AP"
})
apUnit.grid = "2804"                     /* 直布罗陀（大港口） */
ok(z50a.control["3419"] !== "AP", "的黎波里在轴心/中立一方（测试前提）")
ok(RULES._combined_drop_ok(z50a, "3419") === false,
	"21.392：未进入登陆模式时，MF 港口不能空降")
z50a.sea_invasion = { unit: apUnit.id, from: "2804" }
ok(RULES._combined_drop_ok(z50a, "3419") === true,
	"21.392：登陆模式下，同格可组合空降（直布罗陀 → 的黎波里）")
ok(RULES._combined_drop_ok(z50a, "1514") === false,
	"21.392：非港口格仍不能组合空降")
/* 21.391：MF 进出必须跨战线 */
const z50b = gameSetup(20261107)
const mfUnit = z50b.units.find(us => {
	const u = data.units.find(x => x.id === us.id)
	return u && (data.nations_by_code[u.nation] || {}).side === "AP"
})
mfUnit.grid = "3010"                     /* 阿尔及尔（MF 大港） */
z50b.phase = "movement"
z50b.active = "Allied Powers"
z50b.turn_side = "Allied Powers"
z50b.sea_invasion = { unit: mfUnit.id, from: "3010" }
let mfErr = null
try {
	RULES.action(z50b, "Allied Powers", "sea_assault", "2916")
} catch (e) {
	mfErr = e.message
}
ok(!!mfErr && mfErr.indexOf("21.391") === 0,
	"21.391：MF → MF 的登陆被拒，实际=" + mfErr)
/* 7.65：空降在场时 Repulse 骰降为 1（对所有突击单位） */
const z50c = gameSetup(20261107)
const z50ParaDef = data.units.find(u => u.type === "伞兵")
z50c.units.push({ id: z50ParaDef.id, grid: "3010", level: 2, entry: 900,
	airdrop_unit: true })
z50c.battles = { 3010: "assault" }
ok(RULES._assault_push_range(z50c, "3010") === 1,
	"14.42/7.65：组合突击 Repulse 骰取最低值 1")
const paraUsC = z50c.units.find(us => us.id === z50ParaDef.id)
paraUsC.airdrop_unit = false
const prNoPara = RULES._assault_push_range(z50c, "3010")
ok(prNoPara === 2 || prNoPara === 3,
	"无空降时按普通突击/泥泞计算 Repulse，实际=" + prNoPara)
/* 组合未成立 → 进入战斗阶段时伞兵撤回出发格 */
const z50d = gameSetup(20261107)
z50d.units.push({ id: z50ParaDef.id, grid: "3010", level: 2, entry: 901,
	airdrop_from: "1013" })
const para2 = z50d.units.find(us => us.id === z50ParaDef.id)
z50d.combined_drop = { hex: "3010", paras: para2.id, side: "AP", phase: "movement" }
z50d.battles = { 3010: "assault" }
RULES._enter_combat_phase(z50d)
ok(para2.grid === "1013" && !z50d.combined_drop,
	"21.392：组合未成立时伞兵撤回出发格")

console.log("== Z51. 16.52 联盟反应顺序（先查完再统一部署）==")
let z51ok = false
for (let seed = 1; seed <= 12 && !z51ok; seed++) {
	const st = gameSetup(20261107 + seed)
	st.log = []
	RULES._alliance_checks(st, "意大利", "AP")
	const joins = []
	const deploys = []
	st.log.forEach((l, i) => {
		if (/ 加入/.test(l)) joins.push(i)
		if (/部署 /.test(l)) deploys.push(i)
	})
	if (joins.length && deploys.length) {
		ok(Math.max(...joins) < Math.min(...deploys),
			"16.52 先完成全部联盟反应检查，再统一部署新参战国部队")
		const firstAp = st.log.findIndex(l => /盟军 部署/.test(l))
		const firstAx = st.log.findIndex(l => /轴心国 部署/.test(l))
		if (firstAp !== -1 && firstAx !== -1)
			ok(firstAp < firstAx,
				"16.52 主动方（盟军）先部署，实际 AP@" + firstAp + " AX@" + firstAx)
		z51ok = true
	}
}
ok(z51ok, "16.52 找到一次同时含「加入 + 部署」的联盟反应（测试前提）")

console.log("\n== Z52. 16.52 新参战国部署子阶段（分国生产 + 双方确认）==")
const z52CodeOf = n => (data.nations.find(x => x.name === n) || {}).code
/* 找一个双方都有 ≥2 个新参战国的联盟反应，便于覆盖部署先后与逐国账户 */
let z52 = null
for (let seed = 20261101; seed <= 20261140 && !z52; seed++) {
	const st = gameSetup(seed)
	st.date_start = { year: 1941, month: 5 }
	st.date_idx = 0
	st.log = []
	RULES._alliance_checks(st, "南斯拉夫", "AP", "AX")
	if (st.alliance_last &&
		RULES._alliance_nations_of(st, "AX").length >= 2 &&
		RULES._alliance_nations_of(st, "AP").length >= 1)
		z52 = st
}
ok(!!z52, "16.52 找到一次双方都有新参战国、且 AX ≥2 国的联盟反应（测试前提）")
const z52al = z52 && z52.alliance_last
const z52ax = z52 ? RULES._alliance_nations_of(z52, "AX") : []
const z52ap = z52 ? RULES._alliance_nations_of(z52, "AP") : []
ok(!!z52al && z52.phase === "alliance_deploy",
	"16.52 联盟检查完毕后进入 phase=alliance_deploy")
ok(!!z52al && z52al.activeSide === "AX" && z52al.startSide === "AP",
	"16.52 区分主动方（宣战方 AX）与被宣战方（AP）")
ok(!!z52 && z52.active === "Axis Powers",
	"16.52 主动方（AX）先部署")
ok(!!z52al && Object.keys(z52al.prod).length === z52al.joined.length,
	"16.52 每个新参战国各有一个平时生产账户")
ok(!!z52al && !("prodDone" in z52al) && z52al.prod[z52ax[0]] &&
	typeof z52al.prod[z52ax[0]].pp === "number" &&
	typeof z52al.prod[z52ax[0]].done === "boolean",
	"16.52 prod 账户形如 { nation: { pp, done } }，旧按方 prodDone 已移除")
ok(!!z52al && z52al.prod[z52ax[0]].pp ===
	Math.floor(20 * RULES._nation_prod_pp(z52ax[0]) / 4),
	"16.32 平时生产 = floor(月数 × 产能 / 4)（1941-05 为 20 个月）")
const z52v = RULES.view(z52, "Axis Powers")
ok(z52v.phase === "alliance_deploy" &&
	Array.isArray(z52v.actions.select_unit) &&
	z52v.actions.select_unit.length > 0,
	"16.52 视图：主动方可点选本次新参战国的部队")
const z52pending = z52ax.filter(n => !z52al.prod[n].done)
ok((z52v.actions.alliance_prod || []).length === z52pending.length,
	"16.52 视图：逐国列出和平生产按钮")
ok(z52v.actions.alliance_confirm === false,
	"16.52 视图：未结算全部平时生产前不提供确认")
ok(/等待轴心国/.test(RULES.view(z52, "Allied Powers").prompt || ""),
	"16.52 视图：被动方等待主动方完成部署")
const z52rest = z52v.actions.alliance_candidates || []
ok(z52rest.length > 0,
	"16.52 视图：高亮可花该国平时生产 PP 提升的部队")
let z52pn = z52pending[0]
let z52rid = z52rest.find(id =>
	(data.units.find(u => u.id === id) || {}).nation === z52CodeOf(z52pn))
if (!z52rid && z52rest.length) {
	z52rid = z52rest[0]
	z52pn = (data.nations_by_code[
		(data.units.find(u => u.id === z52rid) || {}).nation] || {}).name
}
ok(!!z52rid && z52pending.includes(z52pn),
	"16.52 生产投入目标来自当前方新参战国（测试前提）")
const z52budget = z52al.prod[z52pn].pp
const z52pp0 = z52.pp.AX
const z52runit = z52.units.find(us => us.id === z52rid)
const z52rlevel = z52runit.level
const z52rcost = RULES._unit_cost_total(z52, "AX",
	data.units.find(u => u.id === z52rid), z52runit.grid, false)
const z52sameNation = z52.units.filter(us =>
	(data.units.find(u => u.id === us.id) || {}).nation === z52CodeOf(z52pn))
const z52levels0 = z52sameNation.map(us => us.level)
RULES.action(z52, "Axis Powers", "select_unit", z52rid)
const z52selView = RULES.view(z52, "Axis Powers")
ok(z52selView.actions.increase_level === true,
	"16.52 选中候选单位后出现「增加兵力」")
ok(z52selView.actions.reduce_level === false,
	"16.52 未增加前不出现「减少兵力」")
RULES.action(z52, "Axis Powers", "increase_level", null)
ok(z52runit.level === z52rlevel + 1,
	"16.52 玩家选择增加兵力（非自动升级）并花该国平时生产 PP")
ok(z52al.prod[z52pn].pp === z52budget - z52rcost,
	"16.52 从该国籍和平生产账户扣 PP（" + z52budget + "→" +
		z52al.prod[z52pn].pp + "）")
ok(z52.pp.AX === z52pp0, "16.52 和平生产 PP 不进入阵营 PP 池")
RULES.action(z52, "Axis Powers", "reduce_level", null)
ok(z52runit.level === z52rlevel,
	"16.52 减少兵力回到刚部署时的兵力值")
ok(z52al.prod[z52pn].pp === z52budget,
	"16.52 减少兵力退回该国平时生产 PP")
const z52errLow = catchErr(() =>
	RULES.action(z52, "Axis Powers", "reduce_level", null))
ok(/没有可撤回/.test(z52errLow || ""),
	"16.52 不能把兵力减到低于刚部署时的值")
RULES.action(z52, "Axis Powers", "increase_level", null)
const z52restBefore = z52al.prod[z52pn].pp
const z52res = RULES._alliance_prod(z52, z52pn)
ok(z52res.lost === z52restBefore,
	"16.52 结算只把剩余 PP 作废，不自动升级（余 " + z52res.lost + "）")
ok(z52al.prod[z52pn].pp === 0 && z52al.prod[z52pn].done === true,
	"16.52 单国结算后账户清零并标记 done")
ok(z52sameNation.every((us, i) =>
	us.id === z52rid || us.level === z52levels0[i]),
	"16.52 结算不自动升级该国其他单位")
ok(z52.pp.AX === z52pp0, "16.52 平时生产不并入阵营 PP")
const z52otherPending = z52ax.filter(n => !z52al.prod[n].done)
ok(z52otherPending.length > 0,
	"16.52 单国结算不影响同方其他国家的账户")
const z52errAp = catchErr(() => RULES._alliance_prod(z52, z52ap[0]))
ok(/还没轮到/.test(z52errAp || ""),
	"16.52 未轮到被动方时不能替其结算")
const z52pn2 = z52otherPending[0]
RULES.action(z52, "Axis Powers", "alliance_prod", z52pn2)
ok(z52al.prod[z52pn2].done === true,
	"16.52 alliance_prod 动作接线（按国家名结算）")
const z52errConfirm = catchErr(() =>
	RULES.action(z52, "Axis Powers", "alliance_confirm", null))
ok(/和平生产/.test(z52errConfirm || ""),
	"16.52 仍有国家未结算平时生产时不能确认")
/* 调整部署：选中 → 视图给出本国目标格 → alliance_move 动作 */
const z52code = z52CodeOf(z52pn)
const z52unit = z52.units.find(us =>
	(data.units.find(u => u.id === us.id) || {}).nation === z52code)
if (z52.sel !== z52unit.id)
	RULES.action(z52, "Axis Powers", "select_unit", z52unit.id)
ok(z52.sel === z52unit.id, "16.52 选中新参战国部队")
const z52mv = RULES.view(z52, "Axis Powers").actions.move || []
ok(z52mv.length > 0, "16.52 视图：选中后给出本国可调整格")
const z52dest = z52mv[0]
RULES.action(z52, "Axis Powers", "alliance_move", z52dest)
ok(z52unit.grid === z52dest, "16.52 alliance_move 动作接线（本国领土内调整）")
const z52foreign = Object.keys(data.geography.cells).find(h => {
	const c = data.geography.cells[h]
	return c.nation === "德国" && h !== z52unit.grid
})
const z52errMove = catchErr(() =>
	RULES._alliance_move(z52, z52unit.id, z52foreign))
ok(/本国领土/.test(z52errMove || ""),
	"16.52 只能在本国领土内调整部署")
for (const n of z52ax)
	if (!z52al.prod[n].done)
		RULES.action(z52, "Axis Powers", "alliance_prod", n)
RULES.action(z52, "Axis Powers", "alliance_confirm", null)
ok(z52.active === "Allied Powers" && z52.phase === "alliance_deploy",
	"16.52 主动方确认后轮到被动方（阶段保持）")
for (const n of z52ap)
	if (!z52al.prod[n].done)
		RULES.action(z52, "Allied Powers", "alliance_prod", n)
RULES.action(z52, "Allied Powers", "alliance_confirm", null)
ok(z52.phase === "command", "16.52 双方确认后退出 alliance_deploy 回到指挥阶段")
ok(z52.active === "Axis Powers", "16.52 回到指挥阶段时恢复原行动席位")
ok(!z52.alliance_last, "16.52 子阶段结束后清空 alliance_last")

/* 实际宣战路径：declare_war → 联盟反应 → 自动进入 alliance_deploy */
let z52dow = null
for (let seed = 1; seed <= 20 && !z52dow; seed++) {
	const st = gameSetup(seed)
	st.date_idx = 1
	try { RULES.action(st, "Axis Powers", "declare_war", "比利时") }
	catch (e) { continue }
	if (st.phase === "alliance_deploy" && st.alliance_last)
		z52dow = st
}
ok(!!z52dow, "16.52 实际宣战触发联盟反应后自动进入 alliance_deploy")
ok(!!z52dow && z52dow.alliance_last.activeSide === "AX",
	"16.52 宣战方（AX）记为主动方")
ok(!!z52dow && z52dow.active ===
	(RULES._alliance_deploy_side(z52dow) === "AX" ? "Axis Powers" : "Allied Powers"),
	"16.52 进入子阶段后由 alliance_deploy_side 决定行动席位")

console.log("\n== Z53. 16.52 被宣战国本体纳入 alliance_deploy ==")
/* 比利时：无 AX 新参战国时，被宣战国本体由被动方在子阶段部署 */
const z53 = gameSetup(20261107)
z53.date_start = { year: 1941, month: 5 }
z53.date_idx = 1
z53.log = []
RULES.action(z53, "Axis Powers", "declare_war", "比利时")
const z53al = z53.alliance_last
ok(z53.phase === "alliance_deploy",
	"16.52 宣战后进入 alliance_deploy（被宣战国本体）")
ok(!!z53al && z53al.joined.some(x =>
	x.nation === "比利时" && x.side === "AP" && x.reason === "被宣战"),
	"16.52 被宣战国本体记入 alliance_last.joined（防守方 / reason=被宣战）")
ok(!!z53al && z53al.prod["比利时"] &&
	typeof z53al.prod["比利时"].pp === "number" &&
	typeof z53al.prod["比利时"].done === "boolean",
	"16.52 被宣战国本体拥有自己的分国平时生产账户")
ok(!!z53al && z53al.prod["比利时"].pp ===
	Math.floor(20 * RULES._nation_prod_pp("比利时") / 4),
	"16.32 被宣战国平时生产同样按 floor(月数 × 产能 / 4) 计算")
const z53be = z53.units.filter(us =>
	(data.units.find(u => u.id === us.id) || {}).nation === "BE")
ok(z53be.length === 3, "16.52 被宣战国部队在子阶段统一部署（比利时 3 枚）")
const z53v = RULES.view(z53, "Allied Powers")
ok(z53v.phase === "alliance_deploy" &&
	(z53v.actions.select_unit || []).some(id =>
		z53be.some(us => us.id === id)),
	"16.52 视图：被宣战国部队由防守方可调整")
ok((z53v.actions.alliance_prod || []).includes("比利时"),
	"16.52 视图：被宣战国的平时生产按钮")
const z53rest = z53v.actions.alliance_candidates || []
ok(z53rest.length > 0,
	"16.52 视图：高亮被宣战国可花自己平时生产 PP 提升的部队")
const z53rid = z53rest[0]
const z53r = z53.units.find(us => us.id === z53rid)
const z53lv = z53r.level
const z53cost = RULES._unit_cost_total(z53, "AP",
	data.units.find(u => u.id === z53rid), z53r.grid, false)
const z53pp0 = z53.pp.AP
const z53budget = z53al.prod["比利时"].pp
RULES.action(z53, "Allied Powers", "select_unit", z53rid)
RULES.action(z53, "Allied Powers", "increase_level", null)
ok(z53r.level === z53lv + 1,
	"16.52 被宣战国部队由防守方选择增加兵力（非自动）")
ok(z53al.prod["比利时"].pp === z53budget - z53cost,
	"16.52 被宣战国的平时生产 PP 按国籍扣除")
ok(z53.pp.AP === z53pp0, "16.52 被宣战国平时生产不并入阵营 PP")
const z53err = catchErr(() =>
	RULES.action(z53, "Allied Powers", "alliance_confirm", null))
ok(/和平生产/.test(z53err || ""),
	"16.52 被宣战国生产未结算时不能确认")
for (const n of RULES._alliance_nations_of(z53, "AP"))
	if (!z53al.prod[n].done)
		RULES.action(z53, "Allied Powers", "alliance_prod", n)
RULES.action(z53, "Allied Powers", "alliance_confirm", null)
ok(z53.phase === "command" && z53.active === "Axis Powers" &&
	!z53.alliance_last,
	"16.52 只有被动方有新参战国时，确认后直接回到指挥阶段")
/* 20.77：被宣战的南斯拉夫 8 个军全部防御，并纳入子阶段 */
const z53yu = gameSetup(20261107)
z53yu.date_start = { year: 1941, month: 5 }
z53yu.date_idx = 1
RULES._declare_war_on(z53yu, "AX", "南斯拉夫")
ok(z53yu.alliance_last.joined.some(x =>
	x.nation === "南斯拉夫" && x.reason === "被宣战"),
	"16.52 南斯拉夫被宣战后也进入 alliance_deploy")
ok(z53yu.yu_join === "all", "20.77 被宣战的南斯拉夫 8 个军全部防御")
const z53yuIds = data.units.filter(u => u.nation === "YU").map(u => u.id)
const z53yuOn = z53yu.units.filter(us => z53yuIds.includes(us.id))
ok(z53yuOn.length === 8, "20.77 南斯拉夫 8 个军全部部署（子阶段统一部署）")
ok(RULES._alliance_deploy_side(z53yu) === "AX" &&
	z53yu.active === "Axis Powers",
	"16.52 主动方（AX）仍先于被宣战国（AP）部署")
ok(z53yu.alliance_last.activeSide === "AX" &&
	z53yu.alliance_last.startSide === "AP",
	"16.52 被宣战国纳入后仍区分主动方 / 被宣战方")
const z53c = gameSetup(20261107)
z53c.date_start = { year: 1941, month: 5 }
z53c.date_idx = 0
RULES._alliance_checks(z53c, "南斯拉夫", "AP", "AX")
ok(!z53c.alliance_last.joined.some(x => x.nation === "南斯拉夫"),
	"16.52 直接调用 _alliance_checks 默认不纳入被宣战国（兼容 Z42/Z51）")

console.log("\n== Z54. 16.52 DE 参战接入同一套生产交互 ==")
const z54 = gameSetup(20261107)
z54.date_start = { year: 1940, month: 11 }
z54.date_idx = 0
z54.phase = "diplomacy"
z54.active = "Axis Powers"
z54.turn_side = "Axis Powers"
z54.de_done = { AP: true, AX: false }
z54.de_side = "AX"
z54.de_pending = null
z54.flags.rumania_axis = true
z54.flags.vienna_award = true
z54.flags.rumania_ceded = true
RULES.action(z54, "Axis Powers", "de_event", "HX")
const z54al = z54.alliance_last
ok(z54.phase === "alliance_deploy" && !!z54al,
	"16.52 DE HX 参战后进入 alliance_deploy（不再直接 advance_de）")
ok(!!z54al && z54al.resume === "advance_de",
	"16.52 DE 参战记录确认后继续 advance_de")
ok(!!z54al && z54al.joined.some(x =>
	x.nation === "匈牙利" && x.side === "AX"),
	"16.52 DE 参战国纳入 alliance_last.joined")
ok(!!z54al && z54al.prod["匈牙利"] &&
	typeof z54al.prod["匈牙利"].pp === "number",
	"16.52 DE 参战国获得分国平时生产账户")
const z54hu = z54.units.filter(us =>
	(data.units.find(u => u.id === us.id) || {}).nation === "HU")
ok(z54hu.length === 3, "16.52 DE 参战国部队先按基础等级部署（匈牙利 3 枚）")
const z54v = RULES.view(z54, "Axis Powers")
ok((z54v.actions.alliance_candidates || []).length > 0,
	"16.52 视图：高亮 DE 新参战国的平时生产候选")
const z54id = (z54v.actions.alliance_candidates || [])[0]
const z54u = z54.units.find(us => us.id === z54id)
const z54lv = z54u.level
const z54pp = z54al.prod["匈牙利"].pp
RULES.action(z54, "Axis Powers", "select_unit", z54id)
ok(RULES.view(z54, "Axis Powers").actions.increase_level === true,
	"16.52 DE 参战国选中后出现「增加兵力」")
RULES.action(z54, "Axis Powers", "increase_level", null)
ok(z54u.level === z54lv + 1 && z54al.prod["匈牙利"].pp < z54pp,
	"16.52 DE 参战国同样由玩家选择增加兵力并扣该国 PP")
RULES.action(z54, "Axis Powers", "reduce_level", null)
ok(z54u.level === z54lv && z54al.prod["匈牙利"].pp === z54pp,
	"16.52 DE 参战国减少兵力回到刚部署值并退回 PP")
const z54err = catchErr(() =>
	RULES.action(z54, "Axis Powers", "reduce_level", null))
ok(/不能低于刚部署/.test(z54err || ""),
	"16.52 DE 参战国不能减到低于刚部署时的兵力值")
RULES.action(z54, "Axis Powers", "increase_level", null)
for (const n of RULES._alliance_nations_of(z54, "AX"))
	if (!z54al.prod[n].done)
		RULES.action(z54, "Axis Powers", "alliance_prod", n)
RULES.action(z54, "Axis Powers", "alliance_confirm", null)
ok(z54.phase !== "alliance_deploy" && !z54.alliance_last,
	"16.52 DE 生产确认后结束子阶段")
ok(z54.de_done.AX === true && z54.active === "Axis Powers",
	"16.52 DE 生产确认后继续 advance_de（AX 记入 de_done）")

console.log("\n== Z55. 1939 剧本：小国/意大利/苏联没有定时参战 ==")
const grandEvents = require("../scenarios/grand_1939.js").events
const minorNames = new Set(data.nations
	.filter(n => n.type === "小国").map(n => n.name))
const timedMinors = grandEvents.filter(ev =>
	ev.type === "join_war" && minorNames.has(ev.nation))
ok(timedMinors.length === 0,
	"1939 剧本没有小国定时参战事件（只能经 DE/宣战/联盟反应）")
const timedNoAuto = grandEvents.filter(ev =>
	ev.type === "join_war" && [ "意大利", "苏联" ].includes(ev.nation))
ok(timedNoAuto.length === 0,
	"意大利/苏联没有定时参战事件（DE IX / 轴心宣战或 DE SM）")
ok(grandEvents.some(ev =>
	ev.type === "join_war" && ev.nation === "美国"),
	"美国按 20.32 保留 1941-12 定时参战")
const z55 = gameSetup(20261107)
z55.date_start = { year: 1940, month: 5 }
z55.date_idx = 0
z55.phase = "supply"
z55.active = "Axis Powers"
RULES._begin_grand_turn(z55)
const z55be = z55.units.filter(us =>
	(data.units.find(u => u.id === us.id) || {}).nation === "BE")
const z55ne = z55.units.filter(us =>
	(data.units.find(u => u.id === us.id) || {}).nation === "NE")
ok(z55be.length === 0 && z55ne.length === 0,
	"1940-05 比利时/荷兰不会因定时日程自动参战")
ok(z55.phase !== "alliance_deploy" && !z55.alliance_last,
	"没有小国定时参战时不进入 alliance_deploy")
const z55b = gameSetup(20261107)
z55b.date_start = { year: 1940, month: 4 }
z55b.date_idx = 0
z55b.phase = "supply"
z55b.active = "Axis Powers"
RULES._begin_grand_turn(z55b)
const z55dk = z55b.units.filter(us =>
	(data.units.find(u => u.id === us.id) || {}).nation === "DE")
const z55nw = z55b.units.filter(us =>
	(data.units.find(u => u.id === us.id) || {}).nation === "NW")
ok(z55dk.length === 0 && z55nw.length === 0,
	"1940-04 丹麦/挪威不会因威悉河日程自动参战")
const z55c = gameSetup(20261107)
z55c.date_start = { year: 1940, month: 6 }
z55c.date_idx = 0
z55c.phase = "supply"
z55c.active = "Axis Powers"
RULES._begin_grand_turn(z55c)
const z55it = z55c.units.filter(us =>
	(data.units.find(u => u.id === us.id) || {}).nation === "IT")
ok(z55it.length === 0 && z55c.phase !== "alliance_deploy",
	"1940-06 意大利不会定时参战（DE IX / 宣战 / 联盟反应）")
const z55d = gameSetup(20261107)
z55d.date_start = { year: 1941, month: 6 }
z55d.date_idx = 0
z55d.phase = "supply"
z55d.active = "Axis Powers"
RULES._begin_grand_turn(z55d)
ok(!(z55d.front_active && z55d.front_active.EF),
	"1941-06 苏联不会因巴巴罗萨日程自动参战（轴心宣战 / DE SM）")
const z55e = gameSetup(20261107)
z55e.date_start = { year: 1941, month: 12 }
z55e.date_idx = 0
z55e.phase = "supply"
z55e.active = "Axis Powers"
RULES._begin_grand_turn(z55e)
const z55us = z55e.units.filter(us =>
	(data.units.find(u => u.id === us.id) || {}).nation === "US")
ok(z55us.length === 22 && z55e.flags.us_belligerent === true,
	"1941-12 美国按 20.32 定时参战并部署 22 枚算子")
ok(z55e.phase !== "alliance_deploy" && !z55e.alliance_last,
	"美国（无平时生产）不进入 alliance_deploy 生产交互")

console.log("\n== Z56. 20.52 轴心对苏联宣战 / 20.521 效果 ==")
function sovietDowState(seed) {
	const st = gameSetup(seed || 20261107)
	st.date_start = { year: 1939, month: 10 }
	st.date_idx = 1
	st.turn = 2
	st.phase = "command"
	st.active = "Axis Powers"
	st.turn_side = "Axis Powers"
	/* 制造一个轴心—苏联相邻格，满足 16.4「能进入目标国」的入口条件。 */
	st.control["1327"] = "SU"
	st.flags.soviet_reserved_pp = 41
	return st
}
const z56 = sovietDowState(20261107)
ok((RULES.view(z56, "Axis Powers").actions.declare_war || []).includes("苏联"),
	"20.52：轴心指挥阶段出现「宣战：苏联」")
ok(RULES._grand_front_income(z56, "SU").EF === 18,
	"20.51：苏联平时月收入 = 满战时 55 的 1/3（18）")
ok(RULES._grand_front_income(z56, "AX").EF === 0,
	"20.19：EF 未激活时轴心 EF 来源 PP 归 WF")
const z56s = RULES.action(z56, "Axis Powers", "declare_war", "苏联")
ok(z56s.front_active.EF === true, "20.521：对苏宣战后 EF 激活")
ok(z56s.flags.soviet_belligerent === true &&
	z56s.flags.soviet_mobilized === true &&
	z56s.flags.soviet_dow === true &&
	z56s.flags.soviet_sm === false,
	"20.52：苏联记录为「轴心宣战参战」，不是 SM")
ok(z56s.flags.great_patriotic_war === true,
	"20.56：轴心宣战苏联 → GPW 立即发生")
ok(z56s.surprised && z56s.surprised["苏联"] === z56s.turn,
	"20.521 侧栏：轴心宣战后苏联被突袭")
const z56hq = z56s.units.find(us => us.id === "8")
ok(!!z56hq && RULES._hq_paralyzed(z56s, z56hq).includes("突袭"),
	"20.521：苏联 HQ 因 Axis Surprise 指挥瘫痪")
ok(z56s.phase === "soviet_reserve_deploy" &&
	z56s.active === "Soviet Union",
	"20.521：Reserve Armies 到场后进入苏联预备队调整阶段")
const z56city = {
	208: "1237", 209: "0838", 210: "AREA:摩尔曼斯克",
	211: "2039", 212: "1736", 213: "1935", 214: "1334",
	215: "0836", 216: "2435", 217: "AREA:大天使", 218: "1937",
}
ok(Object.keys(z56city).every(id => {
	const us = z56s.units.find(x => x.id === id)
	return us && us.grid === z56city[id]
}), "20.521：Reserve Armies 208–218 按卡面城市/Area 到场")
ok([ "203", "204", "205", "206", "207" ].every(id => {
	const us = z56s.units.find(x => x.id === id)
	return us && us.grid === "0925"
}), "20.521：Strategic Reserve 203–207 下个生产到场（待部署区）")
ok(RULES._soviet_reserve_overstack(z56s).length === 0,
	"20.521：本次到场的 Reserve Armies 无超堆叠（可直接确认）")
RULES.action(z56s, "Soviet Union", "confirm_reserve_deploy", null)
ok(z56s.phase === "command" && z56s.active === "Axis Powers" &&
	!z56s.soviet_reserve_deploy,
	"20.521：预备队调整确认后回到原指挥阶段")
ok(z56s.flags.soviet_reserved_pp === 20,
	"20.56：仅 Soviet Saved PP 减半（41→20）")
ok(z56s.pp.SU === 0,
	"20.56：保存 PP 减半不直接改动当前 pp.SU（起始 0）")
ok(RULES._grand_front_income(z56s, "SU").EF === 55,
	"20.521：参战后苏联产能恢复满战时（55/月）")
ok(RULES._grand_front_income(z56s, "AX").EF >= 1,
	"20.521/20.19：EF 激活后轴心 EF 来源单独计数")
/* 超堆叠：先按城市到场，允许暂时超堆叠；玩家调整后才可确认 */
const z56os = sovietDowState(20261107)
for (const us of z56os.units)
	if (us.grid === "1237")
		us.grid = "1037"
const z56osIds = new Set(Array.from({ length: 11 },
	(_, i) => String(208 + i)))
const osFillers = z56os.units.filter(us => {
	const u = data.units.find(x => x.id === us.id)
	return u && u.nation === "SU" && !z56osIds.has(String(us.id))
}).slice(0, 4)
for (const us of osFillers)
	us.grid = "1237"
const z56osAfter = RULES.action(z56os, "Axis Powers", "declare_war", "苏联")
const z56osOver = RULES._soviet_reserve_overstack(z56osAfter)
ok(z56osOver.some(x => x.hex === "1237" && x.count > x.cap),
	"20.521：Reserve Armies 先到城市，允许暂时超堆叠")
const z56osErr = catchErr(() =>
	RULES.action(z56osAfter, "Soviet Union", "confirm_reserve_deploy", null))
ok(/超堆叠/.test(z56osErr || ""),
	"20.521：尚有超堆叠时不能确认")
RULES.action(z56osAfter, "Soviet Union", "select_unit", "208")
const z56osTargets = RULES.view(z56osAfter, "Soviet Union").actions.move || []
ok(z56osTargets.length > 0 && !z56osTargets.includes("1237"),
	"20.521：预备队可调整到对应城市周围一格")
RULES.action(z56osAfter, "Soviet Union", "move",
	z56osTargets.find(h => h !== "1237"))
ok(!RULES._soviet_reserve_overstack(z56osAfter)
	.some(x => x.hex === "1237"),
	"20.521：玩家调整后超堆叠解除")
const z56osLocal = RULES.view(z56osAfter, "Soviet Union").actions.move || []
ok(z56osLocal.includes("1237") && !z56osLocal.includes("1037"),
	"20.521：调整合法格只限该单位对应城市周围一格")
RULES.action(z56osAfter, "Soviet Union", "confirm_reserve_deploy", null)
ok(z56osAfter.phase === "command" && z56osAfter.active === "Axis Powers",
	"20.521：无超堆叠后确认并继续")
ok(!RULES._de_options(z56s, "AX").includes("JI"),
	"20.55：轴心宣战不触发 SM 专属的 JI")
ok(RULES._soviet_dow_allowed(z56s) === false,
	"20.52：苏联已参战后不再出现宣战入口")
const z56err = catchErr(() =>
	RULES.action(z56s, "Axis Powers", "declare_war", "苏联"))
ok(/已经参战|不能/.test(z56err || ""), "20.52：不能重复对苏联宣战")
const z56p = JSON.parse(JSON.stringify(z56s))
z56p.phase = "production"
z56p.active = "Axis Powers"
z56p.turn_side = "Axis Powers"
z56p.pp.AX = 100
z56p.front_pp.AX.WF = 100
ok((RULES.view(z56p, "Axis Powers").actions.allocate_pp || []).includes("EF+10"),
	"21.22：EF 激活后下个生产阶段可做首次 EF Allocation")
/* Surprise 例外：轴心已对共和西班牙宣战 */
const z56b = sovietDowState(20261107)
z56b.flags.axis_dow_republican_spain = true
RULES.action(z56b, "Axis Powers", "declare_war", "苏联")
ok(!(z56b.surprised && z56b.surprised["苏联"]),
	"20.521 侧栏：轴心对共和西班牙宣战后取消对苏 Surprise")
/* SM 对照：不触发 GPW、不减半 saved PP、不立即派 Strategic Reserve */
const z56sm = gameSetup(20261107)
z56sm.date_start = { year: 1940, month: 6 }
z56sm.date_idx = 0
z56sm.flags.curzon_line = true
z56sm.flags.soviet_reserved_pp = 41
for (let i = 0; i < 100 && !z56sm.flags.soviet_mobilized; i++)
	RULES._apply_de(z56sm, "AP", "SM")
ok(z56sm.flags.soviet_mobilized === true &&
	z56sm.flags.soviet_sm === true &&
	z56sm.flags.soviet_dow !== true,
	"20.55：SM 记录为 soviet_sm（非 Axis DoW）")
ok(z56sm.flags.great_patriotic_war !== true,
	"20.55/20.56：SM 不立即触发 GPW")
ok(z56sm.flags.soviet_reserved_pp === 41,
	"20.55：SM 不减半 saved PP")
ok([ "203", "204", "205", "206", "207" ].every(id =>
	!z56sm.units.some(us => us.id === id)),
	"20.55：SM 不立即派 Strategic Reserve 203–207")
ok(RULES._grand_front_income(z56sm, "SU").EF === 55,
	"20.521：SM 后苏联产能恢复满战时")
ok(RULES._de_options(z56sm, "AX").includes("JI"),
	"20.55：SM 后才解锁轴心 DE JI")
/* 20.51 骑兵：平时不能扩建，也不能重建 cadre */
const z56c = gameSetup(20261107)
const cavIds = data.units.filter(u => u.nation === "SU" && u.type === "骑兵")
	.map(u => String(u.id))
ok(!RULES._restorable_units(z56c, "SU").some(id => cavIds.includes(id)),
	"20.51：苏联平时骑兵不能扩建到 1cv 以上")
const z56cada = JSON.parse(JSON.stringify(z56c))
z56cada.units.find(us => us.id === "164").grid = ""
ok(!RULES._rebuildable_units(z56cada, "SU").includes("164"),
	"20.51：苏联平时不能重建骑兵 cadre")
/* 起始 PP 为 0：补足 PP 后再验证「参战后解除骑兵扩建限制」 */
z56s.pp.SU = Math.max(z56s.pp.SU || 0, 200)
z56s.front_pp.SU.EF = Math.max(z56s.front_pp.SU.EF || 0, 200)
ok(RULES._restorable_units(z56s, "SU").some(id => cavIds.includes(id)),
	"20.521：参战后解除苏联骑兵扩建限制")
/* 20.521：苏联可宣战，且不算盟军背叛 */
const z56su = JSON.parse(JSON.stringify(z56s))
z56su.active = "Soviet Union"
z56su.turn_side = "Soviet Union"
z56su.phase = "command"
z56su.turn = 3
const z56suDow = RULES.view(z56su, "Soviet Union").actions.declare_war || []
ok(z56suDow.includes("土耳其"), "20.521：苏联参战后可对中立国宣战")
RULES.action(z56su, "Soviet Union", "declare_war", "土耳其")
ok(!(z56su.betrayed && z56su.betrayed.AP),
	"20.521：苏联宣战不算盟军背叛")
ok(z56su.nation_status.土耳其 === "AX",
	"20.521：苏联宣战的目标加入轴心")

console.log("\n== Z57. SOLO 下 16.52 新参战国部署 ==")
const SOLO_SCENARIO = "1939–1945 全战役（单人SOLO）"
const z57 = RULES.setup(2, SOLO_SCENARIO, {})
for (let i = 0; i < 3; i++) {
	const v = RULES.view(z57, "Solo")
	if (!(v.actions && v.actions.end_setup))
		break
	RULES.action(z57, "Solo", "end_setup", null)
}
z57.date_start = { year: 1939, month: 9 }
z57.date_idx = 1
z57.turn = 2
z57.phase = "command"
z57.active = "Axis Powers"
z57.turn_side = "Axis Powers"
const z57r = RULES.action(z57, "Solo", "declare_war", "匈牙利")
const z57v = RULES.view(z57r, "Solo")
ok(z57r.phase === "alliance_deploy" &&
	z57v.active === "Solo" &&
	z57v.your_seat === "Allied Powers",
	"SOLO：宣战匈牙利后由 Solo 玩家操作盟军新参战国")
ok((z57v.actions.select_unit || []).some(id =>
	[ "63", "64", "65", "38", "39", "40", "41" ].includes(String(id))),
	"SOLO：匈牙利/罗马尼亚单位可选中")
ok(/0 PP（已结算）/.test(z57v.prompt || ""),
	"16.52：和平生产为 0 时也在提示中列出")
const z57Hu = z57v.actions.select_unit.find(id =>
	[ "63", "64", "65" ].includes(String(id)))
RULES.action(z57r, "Solo", "select_unit", z57Hu)
const z57targets = RULES.view(z57r, "Solo").actions.move || []
ok(z57targets.length > 0, "SOLO：选中后可看到部署目标")
RULES.action(z57r, "Solo", "move", z57targets[0])
ok(z57r.units.find(us => String(us.id) === String(z57Hu)).grid ===
	z57targets[0], "SOLO：旧客户端「move」动作也能完成部署调整")

console.log("\n== Z58. 比萨拉比亚 / 芬兰边境 / 罗马尼亚卫戍 ==")
const z58 = gameSetup(20261107)
ok(data.geography.cells["0432"].nation === "苏联" &&
	data.geography.cells["0531"].nation === "苏联",
	"列宁格勒左上/左侧两格仍属苏联")
ok(data.geography.cells["0331"].nation === "芬兰" &&
	data.geography.cells["0431"].nation === "芬兰",
	"列宁格勒左上格的左上/左侧两格开局属芬兰")
ok(z58.control["0331"] === "中立" && z58.control["0431"] === "中立",
	"两芬兰边境格开局为中立控制")
ok(!z58.units.some(us => us.grid === "0331" || us.grid === "0431"),
	"苏联初设不占用两芬兰边境格")
const z58ro = gameSetup(20261107)
RULES._join_nation_side(z58ro, "罗马尼亚", "AP", "测试")
ok(z58ro.control["2031"] === "AP" && z58ro.control["2131"] === "AP",
	"比萨拉比亚随罗马尼亚参战转为盟军控制")
const z58g = z58ro.units.find(us => us.id === "39")
ok(!!z58g && z58g.level === 0 &&
	data.units.find(u => u.id === "39").level_max === 2,
	"罗马尼亚卫戍按 0/2 部署")

console.log("\n== Z59. 1939 名义产值 / 和平生产特例 ==")
const z59 = gameSetup(20261107)
ok(RULES._nation_prod_pp("挪威") === 1 &&
	RULES._nation_prod_pp("丹麦") === 2 &&
	RULES._nation_prod_pp("波罗的海国家") === 1,
	"挪威/丹麦/波罗的海名义产值 1/2/1")
ok(RULES._nation_prod_pp("芬兰") === 2 &&
	RULES._nation_prod_pp("瑞典") === 4,
	"芬兰/瑞典名义产值 2/4")
const z59incAX = RULES._grand_front_income(z59, "AX")
const z59incAP = RULES._grand_front_income(z59, "AP")
const z59incSU = RULES._grand_front_income(z59, "SU")
ok(z59incAX.WF + z59incAX.EF + z59incAX.MF + z59incAX.NF === 38,
	"AX 名义 68 + Basic −30 = 38")
ok(z59incAP.WF + z59incAP.EF + z59incAP.MF + z59incAP.NF === 24,
	"AW 名义 48 + Basic −20 − 补给过滤 = 24（不再额外 +12）")
ok(z59incSU.WF + z59incSU.EF + z59incSU.MF + z59incSU.NF === 18,
	"SU 名义 79 + Basic −24 = 55，平时再取 1/3 = 18")
z59.date_start = { year: 1940, month: 6 }
z59.date_idx = 0
ok(RULES._peacetime_pp(z59, "挪威") === 0 &&
	RULES._peacetime_pp(z59, "丹麦") === 0 &&
	RULES._peacetime_pp(z59, "波罗的海国家") === 0,
	"挪威/丹麦/波罗的海平时生产为 0")
ok(RULES._peacetime_pp(z59, "芬兰") === 4 &&
	RULES._peacetime_pp(z59, "瑞典") === 9,
	"芬兰/瑞典 9 个月平时累计 = 4/9")
z59.flags.winter_war = true
z59.flags.winter_war_ym = { year: 1939, month: 12 }
ok(RULES._peacetime_pp(z59, "芬兰") === 13,
	"芬兰冬季战争后每月按全额：3 个月 1/4 + 6 个月全额 = 13")

console.log("\n== Z60. 1939 英/法初设本土限制 ==")
const z60 = RULES.setup(20261107, "1939–1945 全战役", {})
const z60Cells = data.geography.cells
const z60BR = RULES._setup_grids_for(z60,
	data.units.find(u => u.id === "17"))
ok(z60BR.length > 0 && z60BR.every(h =>
	z60Cells[h].nation === "英国" &&
	RULES._grand_front_of_hex(h) === "WF"),
	"英国普通单位只能初设在英国西线本土格")
const z60FR = RULES._setup_grids_for(z60,
	data.units.find(u => u.id === "14"))
ok(z60FR.length > 0 && z60FR.every(h => h === "1416" ||
	((/^法国/.test(z60Cells[h].nation || "") ||
		z60Cells[h].nation === "科西嘉岛") &&
	RULES._grand_front_of_hex(h) === "WF")),
	"法国普通单位只能初设在法国西线本土格（1416 Sedan 例外）")
ok(!z60BR.some(h => /波兰/.test(z60Cells[h].nation || "")) &&
	!z60FR.some(h => /波兰/.test(z60Cells[h].nation || "")),
	"英/法普通单位不能初设在波兰")
const z60BRMF = RULES._setup_grids_for(z60,
	data.units.find(u => u.id === "18"))
ok(z60BRMF.includes("3532"),
	"特殊地中海驻守单位仍可在其驻地初设")
const z60PO = RULES._setup_grids_for(z60,
	data.units.find(u => u.id === "7"))
ok(z60PO.some(h => /波兰/.test(z60Cells[h].nation || "")),
	"波兰单位仍可在波兰初设")

console.log("\n== Z61. 埃及英军 / 法属北非初设 ==")
const z61 = gameSetup(20261107)
const z61Cells = data.geography.cells
const z61Ports = [ "3532", "3534", "3635" ]
for (const id of [ "18", "253" ]) {
	const u = data.units.find(x => x.id === id)
	const tg = RULES._setup_grids_for(z61, u)
	ok(tg.length === 3 && tg.every(h => z61Ports.includes(h)),
		"英国 " + id + " 只能初设在埃及 3 个港口格")
	const us = z61.units.find(x => x.id === id)
	ok(us && z61Ports.includes(us.grid),
		"英国 " + id + " 初始已在埃及港口")
}
const z61na = data.units.find(u => u.id === "235")
const z61targets = RULES._setup_grids_for(z61, z61na)
const z61IsNA = h => {
	const c = z61Cells[h]
	return c && [ "摩洛哥", "阿尔及利亚", "突尼斯" ].includes(c.nation)
}
ok(z61targets.length > 0 && z61targets.every(h => z61IsNA(h) &&
	(RULES._is_port_hex(h) ||
		RULES._hex_neighbors(h).some(n => RULES._is_port_hex(n)))),
	"法国北非单位只能放在法属北非港口或相邻格")
ok(!z61targets.some(h => [ "埃及", "巴勒斯坦", "伊拉克" ]
	.includes(z61Cells[h].nation)), "法国北非单位不能初设到英国殖民地")
const z61ok = RULES._france_setup_issues(z61)
ok(z61ok.length === 0, "初始法属北非三殖民地各至少 1 个单位")
const z61bad = JSON.parse(JSON.stringify(z61))
z61bad.units.find(us => us.id === "236").grid = "2916"
ok(RULES._france_setup_issues(z61bad).some(s => /摩洛哥/.test(s)),
	"摩洛哥无单位时初设校验报错")
const z61bad2 = JSON.parse(JSON.stringify(z61))
z61bad2.units.find(us => us.id === "18").grid = "3533"
ok(RULES._france_setup_issues(z61bad2).some(s => /埃及港口/.test(s)),
	"英国中东单位离开埃及港口时初设校验报错")
const z61sup = JSON.parse(JSON.stringify(z61))
z61sup.phase = "supply"
z61sup.active = "Axis Powers"
z61sup.turn_side = "Axis Powers"
RULES._resolve_supply(z61sup)
ok(z61sup.units.find(us => us.id === "256").grid === "AREA:卡拉奇",
	"印度守军 256 初设在卡拉奇区域格")
ok(!(z61sup.out_of_supply || {})["256"],
	"卡拉奇区域格印度守军按海路补给，不再断补")
const z61kar = JSON.parse(JSON.stringify(z61))
z61kar.phase = "supply"
z61kar.active = "Axis Powers"
z61kar.turn_side = "Axis Powers"
z61kar.units.push({ id: "261", grid: "AREA:卡拉奇", level: 1, entry: 999 })
RULES._resolve_supply(z61kar)
ok(!(z61kar.out_of_supply || {})["261"],
	"卡拉奇 Area 英军可由海路补给")

console.log("\n== Z62. 波兰 Forward Defense 初设 ==")
const z62 = gameSetup(20261107)
const z62Cells = data.geography.cells
const z62Front = [ "1323", "1424", "1524", "1625", "1626", "1726" ]
const z62West = [ "1323", "1424", "1524", "1625" ]
ok(z62Front.every(h => z62.units.some(us => us.grid === h &&
	(data.units.find(u => u.id === us.id) || {}).nation === "PO")),
	"波兰所有非东普鲁士方向前线格均已占用")
ok(!z62Front.includes("1224") && !z62Front.includes("1324"),
	"1224/1324 按邻东普鲁士排除")
ok(RULES._polish_setup_issues(z62).length === 0,
	"波兰初始布置满足 Forward Defense")
const z62pom = RULES._setup_grids_for(z62,
	data.units.find(u => u.id === "140"))
ok(z62pom.length === z62West.length &&
	z62pom.every(h => z62West.includes(h)),
	"波兰 4cv 集团军只能布置在西部边境四格")
ok(z62.units.find(us => us.id === "140").grid === "1323",
	"140 波莫瑞集团军不再初设在 1224")
const z62lodz = RULES._setup_grids_for(z62,
	data.units.find(u => u.id === "142"))
ok(z62lodz.includes("1726") && z62lodz.includes("1323") &&
	!z62lodz.includes("3532"),
	"非 4cv 波兰单位可在波兰全境（不含埃及）")
const z62bad = JSON.parse(JSON.stringify(z62))
z62bad.units.find(us => us.id === "140").grid = "1730"
ok(RULES._polish_setup_issues(z62bad).some(s => /4cv/.test(s)),
	"4cv 集团军离开西部边境时校验报错")
const z62bad2 = JSON.parse(JSON.stringify(z62))
z62bad2.units.find(us => us.id === "149").grid = "1326"
ok(RULES._polish_setup_issues(z62bad2).some(s => /1524/.test(s)),
	"前线格空出时校验报错")

console.log("\n== Z63. AW 法国大城市优先补位 ==")
const z63 = gameSetup(20261107)
const z63Paris = z63.units.find(us => us.id === "14")
z63Paris.grid = "1512"
ok(!z63.units.some(us => us.id !== "14" && us.grid === "1514"),
	"测试前巴黎无其他法国单位")
const z63changed = RULES._normalize_french_setup(z63)
ok(z63.units.some(us => us.grid === "1514" &&
	(data.units.find(u => u.id === us.id) || {}).nation === "FR"),
	"法国大城市空出时自动补入至少 1 个单位")
ok(z63changed.length > 0 && /1514/.test(z63changed.join("|")),
	"补位记录包含巴黎 1514")
ok(data.cells["2214"].name === "马赛" &&
	(data.cells["2214"].city || []).some(x => x.name === "马赛" && x.size === "大城市"),
	"马赛 2214 标记为大城市")
ok(z63.units.find(us => us.id === "234").grid === "2214",
	"法国 234 机动骑兵军初设在马赛")
ok(RULES._france_setup_issues(z63).length === 0,
	"加入马赛后法国初设校验仍为 0")

console.log("\n== Z64. 19.5 胜利城市：Rail/Sea Supply 口径 ==")
const z64 = gameSetup(20261111)
ok(RULES._victory_cities["1321"].weight === 2, "柏林权重 2（Berlin counts double）")
ok(RULES._victory_city_in_supply(z64, "AX", "2419", new Set()) === false,
	"无铁路网时罗马 2419 不计入（非铁路补给）")
ok(RULES._victory_city_in_supply(z64, "AP", "2419", new Set([ "1013" ])) === true,
	"盟军控制罗马时经伦敦 1013 海运补给计入（直布罗陀在盟军手中）")
z64.sea_supply_block = new Set([ "2419" ])
ok(RULES._victory_city_in_supply(z64, "AP", "2419", new Set([ "1013" ])) === false,
	"海运被 15.73 切断时罗马不计入")
z64.sea_supply_block = new Set()
ok(RULES._victory_city_in_supply(z64, "AX", "1321", new Set([ "1321" ])) === true,
	"铁路网直接覆盖柏林时计入（铁路一途）")
/* 端到端：同一城「被拦截 → 解除拦截」应相差 1 分 */
z64.control["2419"] = "AP"
z64.sea_supply_block = new Set([ "2419" ])
const z64cut = RULES._victory_city_counts(z64)
z64.sea_supply_block = new Set()
const z64ok = RULES._victory_city_counts(z64)
ok(z64ok.AP === z64cut.AP + 1,
	"罗马被拦截时不计入、解除拦截后计入（AP " + z64cut.AP + " → " + z64ok.AP + "）")
z64.control["2419"] = "中立"
ok(RULES._victory_city_counts(z64).neutral >= 1, "中立的胜利城市不计入任何一方")
ok(Object.keys(RULES._victory_cities).length === 21 &&
	Object.values(RULES._victory_cities).reduce((s, x) => s + x.weight, 0) === 22,
	"胜利城市表：21 个格 / 权重合计 22（柏林计 2）")
/* 2026-11-11 用户裁定：哥本哈根/华沙是 VC；奥斯陆/克拉科夫不是 VC */
ok(RULES._victory_cities["0920"] && RULES._victory_cities["0920"].name === "哥本哈根",
	"哥本哈根 0920 计入 Victory Cities")
ok(RULES._victory_cities["1426"] && RULES._victory_cities["1426"].name === "华沙",
	"华沙 1426 计入 Victory Cities")
ok(!RULES._victory_cities["0320"], "奥斯陆 0320 不计入 Victory Cities")
ok(!RULES._victory_cities["1625"], "克拉科夫 1625 不计入 Victory Cities")

console.log("\n== Z65. 20.41 法国炮兵 / 20.44 附带效果 ==")
const z65 = gameSetup(20261111)
const z65fr = z65.units.find(us => us.id === "222")   /* FR 第1集团军（步兵）*/
z65fr.grid = "1613"                                   /* 法国北部非城市格，排除大城市 DF */
const z65ge = z65.units.find(us => {
	const u = data.units.find(x => x.id === us.id) || {}
	return u.nation === "GE" && u.type === "步兵" && (us.level || 0) > 0
})
z65ge.grid = "1221"
ok(RULES._defense_fire_at(z65, z65fr) === "DF", "20.41 法国步兵防御火力 DF（炮兵）")
ok(RULES._attack_fire_at(z65, z65fr) === "SF", "20.41 法国步兵进攻仍 SF")
ok(RULES._defense_fire_at(z65, z65ge) === "SF", "德国步兵不受法国炮兵加成")
const z65hq = z65.units.find(us => us.id === "14")    /* 法国 SHQ（GQG）*/
ok(z65hq && !RULES._hq_paralyzed(z65, z65hq).includes("法国崩溃"),
	"未崩溃时法国 SHQ 无「法国崩溃」瘫痪")
z65.demoralized = z65.demoralized || {}
z65.demoralized["法国"] = true
ok(RULES._defense_fire_at(z65, z65fr) === "SF", "20.44 崩溃后法国步兵回退 SF/SF")
ok(RULES._attack_fire_at(z65, z65fr) === "SF", "20.44 崩溃后进攻仍 SF")
ok(z65hq && RULES._hq_paralyzed(z65, z65hq).includes("法国崩溃"),
	"20.44 崩溃后法国 SHQ 永久 disrupted（SHQ 也含）")
const z65hq2 = z65.units.find(us => us.id === "15")   /* 法国 HQ */
ok(z65hq2 && RULES._hq_paralyzed(z65, z65hq2).includes("法国崩溃"),
	"20.44 崩溃后法国普通 HQ 同样 disrupted")
const z65dehq = z65.units.find(us => us.id === "25")  /* 德国 OKW */
ok(z65dehq && !RULES._hq_paralyzed(z65, z65dehq).includes("法国崩溃"),
	"德国 HQ 不受 20.44 影响")

console.log("\n== Z66. 20.492 停战被拒 → 自由法国（转化）==")
const z66 = gameSetup(20261111)
const z66fr = z66.units.find(us => us.id === "222")
z66fr.grid = "1613"
ok(RULES._defense_fire_at(z66, z66fr) === "DF", "转化前：法国步兵防御 DF（20.41）")
const z66mapFr = () => z66.units.filter(us => {
	const u = data.units.find(x => x.id === us.id) || {}
	return u.nation === "FR" && /^\d{4}$/.test(us.grid) && !us.ff
})
const z66before = z66mapFr().length
RULES._surrender_nation(z66, "法国", "AP", " test",
	{ deferConquest: true, defection: false, convertFF: true })
ok(z66.defeated && z66.defeated["法国"], "拒绝停战后法国仍记战败")
ok(z66mapFr().length === 0 && z66before > 0, "存活法军全部转为 FFC，场上不再有 FR 单位")
ok(RULES._is_ffc(z66, "222") && z66fr.ff === "conv", "法军标记为 FFC（自由法国·转化）")
ok(/^\d{4}$/.test(z66fr.grid), "转化单位仍留在场上（未送入阵亡区）")
ok(RULES._defense_fire_at(z66, z66fr) === "SF", "转化后失去 20.41 炮兵（防御 SF）")
z66.demoralized = z66.demoralized || {}
z66.demoralized["法国"] = true
const z66hq = z66.units.find(us => us.id === "14")
ok(z66hq && !RULES._hq_paralyzed(z66, z66hq).includes("法国崩溃"),
	"转化 HQ 不再受 20.44 永久瘫痪（Q2：不延续）")
const z66pan = data.panel_cells_by_name["AP阵亡格1"]
z66fr.grid = String(z66pan.id)
ok(!RULES._rebuildable_units(z66, "AP").includes("222"), "被消灭的转化单位不可重建（20.492/20.495）")
const z66b = gameSetup(20261111)
z66b.units.find(us => us.id === "223").grid = String(z66pan.id)
/* 起始 PP 为 0：补足 PP 后才有重建候选，用于对照 */
z66b.pp.AP = Math.max(z66b.pp.AP || 0, 200)
z66b.front_pp.AP.WF = Math.max(z66b.front_pp.AP.WF || 0, 200)
ok(RULES._rebuildable_units(z66b, "AP").includes("223"), "对照：未转化法军仍在重建候选中")
const z66c = gameSetup(20261111)
RULES._surrender_nation(z66c, "法国", "AP", " test", { deferConquest: true, defection: false })
ok(!z66c.units.some(us => {
	const u = data.units.find(x => x.id === us.id) || {}
	return u.nation === "FR" && /^\d{4}$/.test(us.grid)
}), "非转化路径（接受停战/普通投降）仍全灭")
ok(RULES.view(z66, "Allied Powers").units.some(u => u.id === "222" && u.ff === true),
	"视图输出 ff 标记")
ok(!RULES.view(z66b, "Allied Powers").units.some(u => u.id === "223" && u.ff),
	"未转化单位无 ff 标记")

console.log("\n== Z67. 16.52 部署：同国籍 Area 也可选 ==")
const z67 = gameSetup(20261111)
RULES._join_nation_side(z67, "挪威", "AP", "test")
z67.alliance_last = {
	joined: [ { nation: "挪威", side: "AP", reason: "联盟反应" } ],
	prod: {}, done: { AX: false, AP: false }, activeSide: "AX", startSide: "AP",
}
z67.phase = "alliance_deploy"
z67.active = "Allied Powers"
z67.turn_side = "Allied Powers"
const z67nw = z67.units.filter(us => {
	const u = data.units.find(x => x.id === us.id) || {}
	return u.nation === "NW"
})
ok(z67nw.length === 5, "挪威 5 个卫戍到场")
z67.sel = z67nw[0].id
const z67v = RULES.view(z67, "Allied Powers")
ok(Array.isArray(z67v.actions.move) && z67v.actions.move.length > 0,
	"本国格目标可用")
ok(Array.isArray(z67v.actions.alliance_area) &&
	z67v.actions.alliance_area.includes("AREA:特罗姆瑟"),
	"同国籍 Area（特罗姆瑟）列入可选格")
/* 客户端 send_action 只发 `view.actions[verb]` 里存在的目标：
 * 因此 alliance_move 的许可清单必须同时含格与 Area，否则点击无效。 */
ok(Array.isArray(z67v.actions.alliance_move) &&
	z67v.actions.alliance_move.length ===
		(z67v.actions.move || []).length + z67v.actions.alliance_area.length &&
	z67v.actions.alliance_move.includes("AREA:特罗姆瑟") &&
	z67v.actions.alliance_move.includes(z67v.actions.move[0]),
	"alliance_move 许可清单含格与 Area（客户端点击才生效）")
RULES.action(z67, "Allied Powers", "alliance_move", "AREA:特罗姆瑟")
ok(z67nw[0].grid === "AREA:特罗姆瑟", "可部署到同国籍 Area")
ok(z67.sel === null, "调整后自动取消点选（无需再点一次）")
z67.sel = z67nw[0].id
try {
	RULES.action(z67, "Allied Powers", "alliance_move", "AREA:奥卢")
	ok(false, "异国 Area 应被拒绝")
} catch (e) {
	ok(/本国领土/.test(e.message), "异国 Area 被拒绝（" + e.message + "）")
}
z67.sel = z67nw[0].id
RULES.action(z67, "Allied Powers", "alliance_move", "0319")
ok(z67nw[0].grid === "0319", "可从 Area 调回本国格")
ok(z67.sel === null, "调回本国格后同样自动取消点选")

console.log("\n== Z68. 11.34 孤立小国（波兰）国家 PP ==")
const z68 = gameSetup(20261111)
RULES._collect_national_pp(z68)
ok(z68.national_pp["波兰"] === 4,
	"波兰国家 PP = 4（华沙2 + 卡托维茨1 + 克拉科夫1）")
ok(z68.pp.AP === 0, "孤立小国产值不进 AP 阵营池（AP pp 仍为 0）")
z68.phase = "production"
z68.active = "Allied Powers"
z68.turn_side = "Allied Powers"
const z68po = new Set(data.units.filter(u => u.nation === "PO").map(u => u.id))
const z68ids = (RULES.view(z68, "Allied Powers").actions.restore_unit || [])
	.filter(id => z68po.has(id))
ok(z68ids.length > 0, "波兰单位可在生产阶段用国家 PP 恢复")
const z68id = z68ids[0]
const z68lv = z68.units.find(u => u.id === z68id).level
const z68r = RULES.action(z68, "Allied Powers", "restore_unit", z68id)
ok(z68r.national_pp["波兰"] === 0, "恢复扣的是波兰国家 PP（4→0）")
ok(z68r.pp.AP === 0, "恢复不动 AP 阵营 PP 池")
ok(z68r.units.find(u => u.id === z68id).level === z68lv + 1,
	"波兰单位恢复 1 step")

console.log("\n== Z69. 20.921 委任地基地自动补给 ==")
const z69 = gameSetup(20261111)
/* 先把原有站在基地格上的盟军单位挪走，避免干扰计数 */
for (const us of z69.units)
	if (RULES._ME_BASE_HEXES.includes(us.grid))
		us.grid = "3436"
const z69br = z69.units.filter(us => {
	const u = data.units.find(x => x.id === us.id) || {}
	return u.nation === "BR" && (us.level || 0) > 0
})
const z69a = z69br[0], z69b = z69br[1]
z69a.grid = "3744"        /* 巴士拉（基地） */
z69a.level = 2
z69b.grid = "3744"
z69b.level = 1
const z69base = () => [ ...RULES._me_base_supplied_ids(z69, "AP") ]
ok(z69base().includes(z69a.id) && !z69base().includes(z69b.id),
	"同一基地格只自动补给 1 个单位（等级高者）")
z69b.grid = "3442"        /* 巴格达（非基地） */
ok(!z69base().includes(z69b.id), "非基地格不享受基地自动补给")
const z69ax = z69.units.find(us => {
	const u = data.units.find(x => x.id === us.id) || {}
	return u.nation === "GE" && (us.level || 0) > 0
})
z69ax.grid = "3645"       /* 阿巴丹（基地） */
ok(!z69base().includes(z69ax.id), "轴心单位不享受委任地基地补给")
/* 集成：切断整个 AP 补给网，基地格仍供养 1 个单位，非基地格断补 */
for (const h in z69.control)
	if (z69.control[h] === "AP" && h !== "3744" && h !== "3442")
		z69.control[h] = "中立"
z69.turn_side = "Axis Powers"
z69.active = "Axis Powers"
RULES._resolve_supply(z69)
ok(!z69.out_of_supply[z69a.id], "切断补给网后：巴士拉基地上的盟军单位仍受补")
ok(!!z69.out_of_supply[z69b.id], "同一场景：巴格达（非基地）单位断补")

console.log("\n== Z70. 20.921 委任地基地外驻留（撤回 / 宣战）==")
function z70MoveState() {
	const st = gameSetup(20261111)
	st.phase = "movement"
	st.active = "Allied Powers"
	st.turn_side = "Allied Powers"
	const us = st.units.find(x => {
		const u = data.units.find(y => y.id === x.id) || {}
		return u.nation === "BR" && (x.level || 0) > 0
	})
	us.grid = "3442"          /* 巴格达（伊拉克，非基地） */
	us.moved_steps = 1
	us.phase_start = "3436"
	return { st, us }
}
const z70a = z70MoveState()
const z70r = RULES.action(z70a.st, "Allied Powers", "finish_unit_move")
ok(!!z70r.pending_mandate && z70r.phase === "movement",
	"基地外驻留 → 移动结束被挂起等待选择")
ok(z70r.pending_mandate.mandates.length === 1 &&
	z70r.pending_mandate.mandates[0] === "伊拉克",
	"只列伊拉克（巴勒斯坦是殖民地，不触发）")
const z70v = RULES.view(z70r, "Allied Powers")
ok((z70v.actions.mandate_resolve || []).includes("withdraw") &&
	(z70v.actions.mandate_resolve || []).includes("dow:伊拉克"),
	"视图给出两个选项：撤回 / 对伊拉克宣战")
const z70w = RULES.action(z70r, "Allied Powers", "mandate_resolve", "withdraw")
ok(z70w.phase === "movement" && !z70w.pending_mandate,
	"撤回 = 撤销「完成单位移动」：回到移动阶段并清掉待决")
ok(z70w.units.find(u => u.id === z70a.us.id).grid === "3442",
	"撤回不替玩家挪单位（单位仍在巴格达，由玩家自行移出）")
/* 宣战分支 */
const z70b = z70MoveState()
const z70b1 = RULES.action(z70b.st, "Allied Powers", "finish_unit_move")
const z70b2 = RULES.action(z70b1, "Allied Powers", "mandate_resolve", "dow:伊拉克")
ok(z70b2.betrayed && z70b2.betrayed.AP === true,
	"对委任地宣战 → 触发盟军背叛（16.41）")
ok(z70b2.nation_status["伊拉克"] === "AX" && z70b2.phase === "hq_move",
	"伊拉克转轴心，且移动阶段正常结束")

console.log("\n== Z71. 20.92 委任地控制/产值/通行 ==")
const z71 = gameSetup(20261111)
ok(z71.control["3442"] === "中立" && z71.control["3441"] === "AP" &&
	z71.control["3744"] === "AP" && z71.control["3645"] === "AP" &&
	z71.control["3337"] === "中立",
	"委任地非基地格保持中立，三个基地格（哈巴尼亚/巴士拉/阿巴丹）视为英国控制")
ok(RULES._may_enter_hex(z71, "AP", "3442") === true &&
	RULES._may_enter_hex(z71, "AP", "3645") === true,
	"盟军可进入伊拉克/波斯（20.921 通行权）")
ok(RULES._may_enter_hex(z71, "AP", "3337") === false,
	"盟军不可进入叙利亚（无通行权）")
ok(RULES._may_enter_hex(z71, "AX", "3442") === true &&
	RULES._may_enter_hex(z71, "AX", "3337") === true,
	"轴心进入中东委任地无需宣战（20.92 / 21.396）")
const z71inc = RULES._grand_front_income(z71, "AP")
ok(z71inc.WF + z71inc.EF + z71inc.MF + z71inc.NF === 24,
	"伊拉克/波斯产值仍归盟军（收入 24，含阿巴丹 6 + 巴士拉 2 + 基尔库克 2）")
const z71b = gameSetup(20261111)
z71b.phase = "movement"
z71b.active = "Allied Powers"
z71b.turn_side = "Allied Powers"
const z71us = z71b.units.find(us => {
	const u = data.units.find(x => x.id === us.id) || {}
	return u.nation === "BR" && (us.level || 0) > 0
})
z71us.grid = "3441"        /* 哈巴尼亚（基地格） */
RULES._update_control(z71b)
ok(z71b.control["3441"] === "AP",
	"三个基地格视为英国控制（哈巴尼亚保持 AP，不因委任地归中立）")
ok(z71b.control["3442"] === "中立",
	"委任地非基地格仍保持中立")
/* 20.921：指挥范围可穿过伊拉克/波斯（盟军通行权） */
ok(RULES.command_range_hexes(z71, "3436", 8, "AP").includes("3442"),
	"盟军指挥范围可延伸进伊拉克（巴格达 3442）")
/* 旧存档迁移：把叙利亚某格错记成 AP，recompute 后应回到中立 */
const z71c = gameSetup(20261111)
z71c.control["3337"] = "AP"
RULES._update_control(z71c)
ok(z71c.control["3337"] === "中立", "旧存档叙利亚 AP 控制被纠正为中立")
/* 2026-11-12：政治中立的委任地（伊拉克等）无兵在场也不会「全军覆没」战败 */
const z71d = gameSetup(20261111)
RULES._run_politics(z71d, "Allied Powers")
ok(!(z71d.defeated || {})["伊拉克"],
	"中立的伊拉克不会因无兵在场被判战败")
/* 2026-11-15：三个基地格归英后，轴心/盟军政治阶段同样不得把伊拉克判战败 */
const z71e = gameSetup(20261111)
RULES._run_politics(z71e, "Axis Powers")
RULES._run_politics(z71e, "Allied Powers")
ok(!(z71e.defeated || {})["伊拉克"] && !(z71e.defeated || {})["波斯"],
	"基地格归英后，双方政治阶段都不会判伊拉克/波斯战败")
/* 2026-11-15：闪击/空降等激活同样算「已激活 HQ」 */
const zeroHqSt = gameSetup(20261021)
zeroHqSt.phase = "command"
zeroHqSt.active = "Axis Powers"
zeroHqSt.turn_side = "Axis Powers"
zeroHqSt.hq_orders = {}
ok(RULES.view(zeroHqSt, "Axis Powers").confirm_zero_hq === true,
	"未下任何 HQ 指令时给出「没有激活 HQ」确认")
const zeroHqBlitz = RULES.action(zeroHqSt, "Axis Powers", "blitz_hq", "30")
ok(RULES.view(zeroHqBlitz, "Axis Powers").confirm_zero_hq === false,
	"闪击激活 HQ 后不再提示「没有激活任意HQ」")

console.log("\n== Z72. 5.72 SHQ 指挥范围 = 整个战线（不看控制权）==")
const z72 = gameSetup(20261111)
const z72hq = z72.units.find(u => u.id === "17")     /* AF（盟军 SHQ）*/
ok(RULES._shq_can_command_front(z72, z72hq, "MF") === true &&
	RULES._shq_can_command_front(z72, z72hq, "NFW") === true,
	"5.721：盟军在 WF 的 SHQ 可跨 MF / NF 指挥")
z72.hq_orders = { "17": { kind: "activate", lv: 4 } }
const z72set = RULES._command_range_set(z72)
ok(z72set.has("3442"), "SHQ 范围含巴格达（MF，中立的伊拉克）")
ok(z72set.has("1817"), "SHQ 范围含瑞士（中立格）")
ok(z72set.size > 500, "SHQ 范围覆盖整条战线（" + z72set.size + " 格）")
const z72num = gameSetup(20261111)
z72num.hq_orders = { "30": { kind: "activate", lv: 3 } }
const z72nset = RULES._command_range_set(z72num)
ok(z72nset.size < z72set.size, "普通 HQ 仍是半径范围（" + z72nset.size + " 格）")

console.log("\n== Z73. 英国/爱尔兰铁路边 ==")
const z73 = gameSetup(20261111)
const z73net = RULES._rail_network(z73, "AP")
ok(z73net.has("0812") && z73net.has("0911") && z73net.has("0912"),
	"AP 铁路网覆盖英国内陆（曼彻斯特/伯明翰/诺丁汉）")
const z73det = RULES._rail_moves_detail(z73, "AP", "0812", 0)
ok(z73det.has("1013") && z73det.has("0512"),
	"曼彻斯特可铁路直达伦敦/爱丁堡")
ok(RULES._rail_moves_detail(z73, "AP", "0912", 0).has("1111"),
	"诺丁汉可铁路直达朴茨茅斯")
ok(!z73net.has("0809"), "爱尔兰（中立）不在 AP 铁路网内")

console.log("\n===== 结果：PASS " + pass + " / FAIL " + fail + " =====")
process.exit(fail ? 1 : 0)
