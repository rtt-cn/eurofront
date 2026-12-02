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
ok(s.units.length === 120, "起始算子 120，实际=" + s.units.length)
/* 2026-10-30：hex2(国家新) 把奥克尼(0213)/设德兰(0214) 标为英国陆地岛，
 * 可玩陆地格 1172 → 1174，AP 248 → 250（地图核对无误，非误标）。 */
ok(s.playable.length === 1174, "可玩陆地格 1174，实际=" + s.playable.length)
ok(s.pp.AX === 37 && s.pp.AP === 24 && s.pp.SU === 55,
	"起始 PP 37/24/55，实际=" + JSON.stringify(s.pp))
const fixed = { "251": "2804", "252": "3119", "254": "3441", "255": "3436", "256": "3306" }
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
const dzAxEF = RULES._grand_front_income(s, "AX").EF
const dzNoKbg = JSON.parse(JSON.stringify(s))
dzNoKbg.control["1126"] = "中立"
ok(dzAxEF - RULES._grand_front_income(dzNoKbg, "AX").EF === 1,
	"但泽中立时柯尼斯堡仍产出 1 AX PP")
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
ok([ "25","307","308","309","310","311","312","313","314","315","316","317" ]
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
ok(cnt.AX === 72 && cnt.AP === 250 && cnt.SU === 373 && cnt["中立"] === 479,
	"控制权 AX72/AP250/SU373/中立479，实际=" + JSON.stringify(cnt))

console.log("== C. 部署合法性 ==")
const bad = s.units.filter(us => {
	if (["254", "256"].includes(us.id))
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
ok(t.pp.AX === 77 && t.pp.AP === 36 && t.pp.SU === 111,
	"10月可用 PP 77/36/111（Area 地图外 PP 接入后），实际=" + JSON.stringify(t.pp))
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
const oct39 = atMonth(1939, 10)
ok(oct39.control["1234"] === "SU", "1939-10 苏联吞并东波兰")
const jun40 = atMonth(1940, 6)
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
RULES._apply_de(jun40, "AX", "XR")
ok(jun40.flags.italy_xr_released === true &&
	RULES._unit_restriction_released(jun40, data.units.find(u => u.id === "42")),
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
const jun41 = atMonth(1941, 6)
ok(jun41.front_active.EF === true, "1941-06 巴巴罗萨 → EF 激活")
const dec41 = atMonth(1941, 12)
const usUnits = dec41.units.filter(us => data.units.find(u => u.id === us.id).nation === "US")
ok(usUnits.length === 22, "美国 22 枚算子入场，实际=" + usUnits.length)
ok(dec41.flags.us_belligerent === true, "20.32 美国参战标志")
const may40 = atMonth(1940, 5)
const beUnits = may40.units.filter(us => data.units.find(u => u.id === us.id).nation === "BE")
const neUnits = may40.units.filter(us => data.units.find(u => u.id === us.id).nation === "NE")
ok(beUnits.length === 3, "比利时 3 枚入场，实际=" + beUnits.length)
ok(neUnits.length === 1, "荷兰 1 枚入场（卡面 4，缺荷属东印度），实际=" + neUnits.length)
const nov40 = atMonth(1940, 11)
const huUnits = nov40.units.filter(us => data.units.find(u => u.id === us.id).nation === "HU")
const roUnits = nov40.units.filter(us => data.units.find(u => u.id === us.id).nation === "RO")
ok(huUnits.length === 3 && roUnits.length === 4, "匈牙利 3 / 罗马尼亚 4 入场")
const apr41 = atMonth(1941, 4)
const yuUnits = apr41.units.filter(us => data.units.find(u => u.id === us.id).nation === "YU")
const grUnits = apr41.units.filter(us => data.units.find(u => u.id === us.id).nation === "GR")
ok(yuUnits.length === 8 && grUnits.length === 4, "南斯拉夫 8 / 希腊 4 入场")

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
ok((vSea.actions.sea_transport || []).includes("17"), "英国 SHQ 可在伦敦海运")
sea = RULES.action(sea, "Allied Powers", "sea_transport", "17")
ok(sea.sea_transport && sea.sea_transport.unit === "17", "进入海运模式")
const vSea2 = RULES.view(sea, "Allied Powers")
ok((vSea2.actions.sea_move || []).length > 0, "列出可到达的友方港口")
const dest = vSea2.actions.sea_move[0]
sea = RULES.action(sea, "Allied Powers", "sea_move", dest)
ok(sea.units.find(us => us.id === "17").grid === dest, "SHQ 海运至目标港口")
ok(sea.sea_transport === null, "海运结束后清除会话")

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
const nav40 = atMonth(1940, 6)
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
fra.active = "Axis Powers"
fra.de_done = { AP: true, AX: false }
fra.de_side = "AX"
ok((RULES.view(fra, "Axis Powers").actions.de_event || []).includes("FA"),
	"巴黎失守后轴心可选 FA 停战")
RULES.action(fra, "Axis Powers", "de_event", "FA")
ok(fra.defeated.法国 === true, "FA 停战 → 法国投降")
ok(fra.control["1618"] === "AX", "法国领土转归轴心")
ok(!fra.units.some(us => data.units.find(u => u.id === us.id).nation === "FR" &&
	/^\d{4}$/.test(us.grid)), "法国残余部队撤出地图")

console.log("== Q. 士气崩溃 ==")
const it = atMonth(1940, 6)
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
ok(inc0.WF + inc0.EF + inc0.MF + inc0.NF === 40, "AX 月收入 40（含 Area PP）")
st.control["0425"] = "AP"
const inc1 = RULES._grand_front_income(st, "AX")
ok(inc1.WF + inc1.EF + inc1.MF + inc1.NF === 30, "失去瑞典铁矿 → 收入 -10")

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
ok(RULES._unit_cost_total(ex, "AP", mech, "3532", false) === 12, "机步 MF 未激活成本 12")
ex.front_active.MF = true
ok(RULES._unit_cost_total(ex, "AP", mech, "3532", false) === 9, "MF 激活后成本 9")

console.log("== V. 国家到达地点 ==")
const arr = atMonth(1940, 6)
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
ok(sd.flags.polish_partition === true && sd.control["1234"] === "SU", "PP 吞并东波兰")
sd = deState()
sd.flags.polish_partition = true
ok((RULES.view(sd, "Allied Powers").actions.de_event || []).includes("CL"), "PP 后可选 CL")
sd = deState()
sd.flags.polish_partition = true
sd.flags.curzon_line = true
ok((RULES.view(sd, "Allied Powers").actions.de_event || []).includes("SM"), "CL 后可选 SM")
ap_de(sd, "SM")
ok(sd.flags.soviet_mobilized === true && sd.front_active.EF === true, "SM 动员并激活东线")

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
ax = RULES.action(ax, "Axis Powers", "de_event", "RX")
ok(ax.nation_status.罗马尼亚 === "AX", "RX → 罗马尼亚加入轴心")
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
occ.active = "Axis Powers"
occ.de_done = { AP: true, AX: false }
occ.de_side = "AX"
RULES.action(occ, "Axis Powers", "de_event", "FA")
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
ok(RULES._extreme_mult(nfSt, "0317", { nation: "NO" }) === 1,
	"21.462 Scandinavian 单位免 Extreme Cost")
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
	(data.units.find(x => x.id === us.id) || {}).type !== "HQ")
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
evSt.hq_orders = { "17": { kind: "activate", lv: 3 } }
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

/* 每个交战格每阶段只能撤 1 个 */
const evLim = gameSetup(20261021)
evLim.phase = "movement"
evLim.active = "Allied Powers"
evLim.turn_side = "Allied Powers"
evLim.units.find(us => us.id === "17").grid = "1013"
evLim.hq_orders = { "17": { kind: "activate", lv: 3 } }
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
ok(RULES._nation_prod_pp("丹麦") === 0, "20.71 丹麦没有平时生产")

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
vc.active = "Axis Powers"
vc.de_done = { AP: true, AX: false }
vc.de_side = "AX"
RULES.action(vc, "Axis Powers", "de_event", "FA")
ok(vc.flags.vichy_established === true, "FA → 维希法国成立")
ok(vc.control["2416"] === "中立", "科西嘉转中立（维希）")
ok(vc.control["2916"] === "中立" || vc.control["2916"] === "AX", "突尼斯转中立（维希）")
ok(vc.control["1514"] === "AX", "巴黎仍由轴心控制")
vc.phase = "diplomacy"
vc.active = "Axis Powers"
vc.de_done = { AP: true, AX: false }
vc.de_side = "AX"
ok((RULES.view(vc, "Axis Powers").actions.de_event || []).includes("VF"),
	"维希成立后轴心可选 VF 合作")
const ppBeforeVF = RULES._grand_front_income(vc, "AX")
RULES.action(vc, "Axis Powers", "de_event", "VF")
ok(vc.flags.vichy_cooperates === true, "VF → 维希与轴心合作")
const ppAfterVF = RULES._grand_front_income(vc, "AX")
ok(ppAfterVF.WF + ppAfterVF.EF > ppBeforeVF.WF + ppBeforeVF.EF,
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
ok(RULES._unit_cost_total(a43, "AX", hqAir, "1125", false) === 10, "东线 HQ 仍为 10 PP")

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
const peace = gameSetup(20261021)
peace.date_start = { year: 1940, month: 6 }
peace.date_idx = 0
RULES._apply_timed_events(peace)
const pitUnits = peace.units.filter(us =>
	data.units.find(u => u.id === us.id).nation === "IT")
const pitBase = data.units.filter(u => u.nation === "IT")
	.reduce((a, u) => a + Math.max(1, u.level || 1), 0)
const pitNow = pitUnits.reduce((a, us) => a + us.level, 0)
ok(pitNow > pitBase, "意大利以平时产能提升了等级（" + pitBase + " → " + pitNow + "）")

console.log("== LL. 地图外 Area ==")
const areaS = gameSetup(20261021)
ok(Object.keys(areaS.areas).length === 49, "地图外 Area 49 个")
ok(areaS.areas["卡拉奇"] === "AP" && areaS.areas["西伯利亚"] === "SU", "Area 初始控制")
const aAX = RULES._grand_front_income(areaS, "AX")
const aAP = RULES._grand_front_income(areaS, "AP")
const aSU = RULES._grand_front_income(areaS, "SU")
ok(aAX.WF + aAX.EF + aAX.MF + aAX.NF === 40, "AX 收入含 Area PP")
ok(aAP.WF + aAP.EF + aAP.MF + aAP.NF === 12, "AP Area PP 已接入")
ok(aSU.WF + aSU.EF + aSU.MF + aSU.NF === 55, "SU Area PP 已接入")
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
ok(RULES._unit_cost_total(win, "AX", { type: "HQ" }, "1125", false) === 15,
	"冬季 Axis EF HQ 15 PP/step")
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
sev.hq_orders = { 17: { kind: "activate", lv: 2 } }
const sevU = sev.units.find(us => us.id === "230")
sevU.grid = "1014"
sevU.moves_left = 3
sevU.moved = false
sev.control["1014"] = "AP"
sev.control["1013"] = "AP"
sev = RULES.action(sev, "Allied Powers", "sea_evacuate", "230")
ok(!!sev.sea_evacuation, "进入海上撤离模式")
ok((RULES.view(sev, "Allied Powers").actions.sea_evac_to || []).includes("1013"),
	"撤离目标列出伦敦")
sev = RULES.action(sev, "Allied Powers", "sea_evac_to", "1013")
ok(sev.units.find(us => us.id === "230").grid === "1013", "部队撤离至伦敦")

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

console.log("== QQ. 自愿解散 ==")
let dis = gameSetup(20261021)
dis.phase = "production"
dis.active = "Allied Powers"
dis.turn_side = "Allied Powers"
ok((RULES.view(dis, "Allied Powers").actions.disband_unit || []).includes("242"),
	"生产阶段可解散己方单位")
dis = RULES.action(dis, "Allied Powers", "disband_unit", "242")
const disU = dis.units.find(us => us.id === "242")
ok(!/^\d{4}$/.test(disU.grid), "解散后单位离开地图")
ok(dis.disbanded && dis.disbanded["242"] === true, "记录本阶段已解散")

console.log("== RR. 提前增援 ==")
let adv = gameSetup(20261021)
adv.phase = "production"
adv.active = "Axis Powers"
adv.turn_side = "Axis Powers"
adv.date_idx = 2
adv.advanced_reinf_done = false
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
ap_de(ab, "AB")
const abAfter = RULES._grand_front_income(ab, "AP")
ok(abAfter.WF + abAfter.EF === abBefore.WF + abBefore.EF + 5, "AB → 盟军 +5 PP/月")
const no = gameSetup(20261021)
no.date_start = { year: 1940, month: 4 }
no.date_idx = 0
no.phase = "diplomacy"
no.active = "Allied Powers"
no.de_done = { AP: false, AX: false }
no.de_side = "AP"
ok(RULES._de_options(no, "AP").includes("NO"), "1940-04 可执行 NO")
ap_de(no, "NO")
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
ok(vcC.AX + vcC.AP + vcC.SU + vcC.neutral === 21, "21 个 Victory City 权重齐全")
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
const stat = atMonth(1940, 6)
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
 * 参考格取 256（初始即断补的盟军单位）所在格。 */
function paraSupplyState(dispersed) {
	const st = withPara()
	st.phase = "supply"
	st.active = "Axis Powers"
	st.turn_side = "Axis Powers"
	const ref = st.units.find(x => x.id === "256")
	const us = st.units.find(x => x.id === paraDef.id)
	us.grid = ref.grid
	us.phase_start = ref.grid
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
const exJun = atMonth(1940, 6)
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

/* 15.55：点选单位后直接给出撤离目标，点目标即可撤离 */
let zz13ev = gameSetup(20261021)
zz13ev.phase = "command"; zz13ev.active = "Allied Powers"; zz13ev.turn_side = "Allied Powers"
zz13ev = RULES.action(zz13ev, "Allied Powers", "activate_hq", "17")
zz13ev = RULES.action(zz13ev, "Allied Powers", "stop", null)
zz13ev = RULES.action(zz13ev, "Allied Powers", "confirm_command", null)
const zz13evU = zz13ev.units.find(us => us.id === "230")
zz13evU.grid = "1014"; zz13evU.moved = false; zz13evU.moves_left = 2
zz13ev.sel = "230"
const zz13evV = RULES.view(zz13ev, "Allied Powers")
ok((zz13evV.actions.sea_evac_to || []).includes("1013"), "选中海岸单位后给出撤离目标港")
zz13ev = RULES.action(zz13ev, "Allied Powers", "sea_evac_to", "1013")
ok(zz13ev.units.find(us => us.id === "230").grid === "1013", "点目标港直接完成撤离（无需按钮）")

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
ok(zz15r.units.find(us => us.id === "8").shq_cmd_left === 2,
	"Area 铁路运输消耗 1 次 Supreme Move")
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

console.log("\n===== 结果：PASS " + pass + " / FAIL " + fail + " =====")
process.exit(fail ? 1 : 0)
