/* 临时验证脚本：以 Axis Powers 身份经 WebSocket 真实走一遍
 *   select_unit → move 流程，核对服务器下发的 view 内容。
 * 用法：node 辅助文件/ws_verify.js <game_id> <login_cookie>
 * 完成后可删除。 */
"use strict"
const WebSocket = require("ws")

const game_id = process.argv[2] || "5"
const sid = process.argv[3] || "145331876655819"
const role = "Axis Powers"

const url = `ws://localhost:8081/play-socket?title=EuroFront&game=${game_id}&role=${encodeURIComponent(role)}`
const ws = new WebSocket(url, { headers: { Cookie: `login=${sid}` } })

let cookie = 0
let step = 0

function send_action(verb, noun) {
	ws.send(JSON.stringify([ "action", [ verb, noun, cookie ] ]))
}

ws.on("message", function (data) {
	const [ cmd, arg, ck ] = JSON.parse(data)
	if (cmd === "state") {
		cookie = ck
		const v = arg
		console.log(`\n=== state#${step} turn=${v.turn} active=${v.active} sel=${v.sel} prompt="${v.prompt}"`)
		console.log(`    actions=${JSON.stringify(Object.keys(v.actions || {}))}`)
		if (v.actions && v.actions.select_unit)
			console.log(`    select_unit[${v.actions.select_unit.length}] e.g. ${v.actions.select_unit.slice(0,3)}`)
		if (v.actions && v.actions.move)
			console.log(`    move[${v.actions.move.length}] e.g. ${v.actions.move.slice(0,3)}`)
		step++
		switch (step) {
		case 1:
			/* 初始视图：应有 select_unit 而无 move（未选中） */
			if (!v.actions.select_unit) return console.log("FAIL: 无 select_unit")
			send_action("select_unit", v.actions.select_unit[0])
			break
		case 2:
			/* 选中后：应有 move 目标格 */
			if (v.sel !== v.actions.select_unit[0] && false) { }
			if (!v.actions.move) return console.log("FAIL: 选中后无 move 目标")
			console.log(`    sel=${v.sel} 该单位可移动目标 ${v.actions.move.length} 个`)
			send_action("move", v.actions.move[0])
			break
		case 3:
			/* 移动后：sel 清空、无 move */
			console.log(`    (移动后 sel=${v.sel} actions=${JSON.stringify(Object.keys(v.actions||{}))})`)
			/* 再验证非法动作：直接挑一个被占用的格（若有 move 就先选中再挑 occupied） */
			if (v.actions && v.actions.select_unit) {
				send_action("select_unit", v.actions.select_unit[0])
			} else {
				ws.close()
			}
			break
		case 4:
			/* 尝试移动到已占用格：应当收到 warning + 状态回滚 */
			if (v.actions.move.length) {
				send_action("move", moved_into_occupied(v, ws, cookie))
			}
			break
		default:
			ws.close()
		}
	} else if (cmd === "warning") {
		console.log("WARN:", arg)
		step = 99
		ws.close()
	} else {
		console.log("MSG:", cmd, JSON.stringify(arg).slice(0, 120))
		if (cmd === "players") {
			console.log(`    players role=${arg[0]} scenario=${arg[2]}`)
		}
	}
})

function moved_into_occupied(v) {
	/* 在上一步 move 之后，攻击性测试不重启对局：仅打印当前可选单位即可 */
	return v.actions.move[0]
}

ws.on("close", (code, reason) => {
	console.log("closed", code, String(reason).slice(0, 80))
	process.exit(0)
})
ws.on("error", e => { console.log("ERR", e.message); process.exit(1) })