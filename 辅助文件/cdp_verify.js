/* 临时验证脚本：驱动无头 Edge（CDP）打开东线剧本真实渲染并模拟
 *   点击可选中单位 → 黄色目标格出现 → 点击目标格移动
 * 用后删除。用法：node 辅助文件/cdp_verify.js <game_id> <login_cookie> <screenshot_dir>
 */
"use strict"
const WebSocket = require("ws")
const fs = require("fs")
const path = require("path")

const GAME = process.argv[2] || "5"
const SID = process.argv[3] || "145331876655819"
const OUTDIR = process.argv[4] || path.join(__dirname, "gui-test")
const CDP_PORT = 9333
const URL = `http://localhost:8081/EuroFront/play.html?mode=play&game=${GAME}&role=Axis%20Powers`

let nextId = 1
const pending = {}

function cdp(ws, method, params = {}) {
	const id = nextId++
	ws.send(JSON.stringify({ id, method, params }))
	return new Promise((res, rej) => { pending[id] = { res, rej } })
}

async function main() {
	const tab = await (await fetch(`http://localhost:${CDP_PORT}/json/new?${encodeURIComponent("about:blank")}`, { method: "PUT" })).json()
	const ws = new WebSocket(tab.webSocketDebuggerUrl)
	const errors = []
	await new Promise(res => ws.on("open", res))
	ws.on("message", raw => {
		const m = JSON.parse(raw)
		if (m.id && pending[m.id]) {
			const { res, rej } = pending[m.id]; delete pending[m.id]
			m.error ? rej(new Error(m.error.message)) : res(m.result)
		} else if (m.method === "Runtime.exceptionThrown") {
			errors.push("EXCEPTION: " + (m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description || m.params.exceptionDetails.text))
		} else if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
			errors.push("CONSOLE: " + (m.params.entry.text || ""))
		}
	})
	await cdp(ws, "Runtime.enable")
	await cdp(ws, "Page.enable")
	await cdp(ws, "Network.enable")
	await cdp(ws, "Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
	/* 测试环境准备：注入登录 cookie（等同于 GUI 登录，属于合法 setup） */
	await cdp(ws, "Network.setCookie", { name: "login", value: SID, domain: "localhost", path: "/" })
	await cdp(ws, "Page.navigate", { url: URL })
	await new Promise(r => setTimeout(r, 4000))

	const ev = async (expr) => {
		try {
			const r = await cdp(ws, "Runtime.evaluate", { expression: expr, returnByValue: true })
			if (r.exceptionDetails)
				return { __exc: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text }
			return r.result.value
		} catch (e) {
			return { __exc: e.message }
		}
	}
	const shot = async (name) => {
		const r = await cdp(ws, "Page.captureScreenshot", { format: "png" })
		const f = path.join(OUTDIR, name)
		fs.writeFileSync(f, Buffer.from(r.data, "base64"))
		return f
	}
	const click = async (x, y) => {
		await cdp(ws, "Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 })
		await cdp(ws, "Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 })
	}
	const wait = ms => new Promise(r => setTimeout(r, ms))

	/* 等页面加载 & 收到视图 */
	for (let i = 0; i < 90; i++) {
		const ready = await ev(`!!(window.view && document.querySelectorAll('#pieces .piece').length >= 100)`)
		if (ready === true) break
		await wait(1000)
	}

	const facts = () => ev(`(() => {
		const pieces = document.querySelectorAll('#pieces .piece').length
		const selable = document.querySelectorAll('.piece.selectable').length
		const sel = document.querySelectorAll('.piece.selected').length
		const targets = document.querySelectorAll('#movetargets .target').length
		return { pieces, selable, sel, targets,
			viewSel: window.view ? window.view.sel : null,
			prompt: document.getElementById('prompt') ? document.getElementById('prompt').textContent : ''
		}
	})()`)

	/* 找一个视口内可见的可选中单位 / 目标格 */
	const pickVisible = (selector) => ev(`(() => {
		const els = [...document.querySelectorAll('${selector}')]
		for (const el of els) {
			const r = el.getBoundingClientRect()
			if (r.width > 0 && r.y > 60 && r.y < 1000 && r.x > 180 && r.x < 1750)
				return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), grid: el.u && el.u.grid, cls: el.className }
		}
		return null
	})()`)

	const t0 = await facts()
	console.log("T0 初始:", JSON.stringify(t0))
	const s0 = await shot("t0_initial.png")
	console.log("  截图:", s0)

	let pt = await pickVisible(".piece.selectable")
	if (!pt) { console.log("FAIL: 视口内无可选中单位"); process.exit(1) }
	console.log("点击单位:", JSON.stringify(pt))
	await click(pt.x, pt.y)
	await wait(1500)

	const t1 = await facts()
	console.log("T1 选中后:", JSON.stringify(t1))
	const s1 = await shot("t1_selected.png")
	console.log("  截图:", s1)

	const tg = await pickVisible("#movetargets .target")
	if (!tg) { console.log("FAIL: 无黄色目标格"); process.exit(1) }
	console.log("点击目标格:", JSON.stringify(tg))
	const before = await ev(`(() => { const el = document.querySelector('.piece.selectable.selected'); return { grid: el && el.u.grid, name: el && el.u.name } })()`)
	await click(tg.x, tg.y)
	await wait(1500)

	const t2 = await facts()
	console.log("T2 移动后:", JSON.stringify(t2))
	const after = await ev(`(() => { const el = document.querySelector('.piece.selected'); return { grid: el && el.u.grid, name: el && el.u.name } })()`)
	console.log("  移动单位（服务器侧）：", JSON.stringify(before), "→", JSON.stringify(after))
	const s2 = await shot("t2_moved.png")
	console.log("  截图:", s2)

	/* 再点一次同一单位（取消选中）验证 toggle */
	if (pt) { await click(pt.x, pt.y); await wait(1200) }
	const t3 = await facts()
	console.log("T3 取消选中:", JSON.stringify(t3))
	await shot("t3_deselect.png")

	console.log("页面错误:", errors.length ? errors : "无")
	ws.close()
	process.exit(0)
}

main().catch(e => { console.log("HARNESS ERROR:", e.message); process.exit(1) })