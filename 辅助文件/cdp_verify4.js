/* 需求#24 验证：初设放置范围按国家本土规则约束。
 * ① AX 单位可选中、目标格按国别给出不同数量（GE≈229 / RO(普通)≈47 / HU≈23 / BU≈15）；
 * ② 渲染双层与 view.actions.move 数量一致；③ 点击目标格仍可移动；④ 页面无错误。
 * 依赖：8081 测试服务器 + 9333 无头 Edge。 */
const WebSocket = require("ws")
const sleep = ms => new Promise(r => setTimeout(r, ms))

;(async () => {
	const tab = await (await fetch("http://localhost:9333/json/new?" +
		encodeURIComponent("about:blank"), { method: "PUT" })).json()
	const ws = new WebSocket(tab.webSocketDebuggerUrl)
	await new Promise(r => ws.on("open", r))
	let id = 1
	const pend = {}
	const call = (method, params = {}) => new Promise(res => {
		const i = id++
		pend[i] = { res }
		ws.send(JSON.stringify({ id: i, method, params }))
	})
	ws.on("message", raw => {
		const m = JSON.parse(raw)
		if (m.id && pend[m.id]) { pend[m.id].res(m); delete pend[m.id] }
	})
	const ev = async expr => {
		const m = await call("Runtime.evaluate", { expression: expr, returnByValue: true })
		return m.result && m.result.result && m.result.result.value
	}
	await call("Runtime.enable"), await call("Page.enable"), await call("Network.enable")
	await call("Network.setCookie", { name: "login", value: "145331876655819", domain: "localhost", path: "/" })
	await call("Page.navigate", { url: "http://localhost:8081/EuroFront/play.html?mode=play&game=5&role=Axis%20Powers" })
	for (let i = 0; i < 40; i++) {
		await sleep(500)
		if (await ev(`document.querySelectorAll('.piece.selectable').length`) >= 50) break
	}
	const ok = (n, c, x) => console.log((c ? "PASS" : "FAIL") + "  " + n + (x ? "  " + JSON.stringify(x) : ""))
	const clickPiece = async id => {
		const p = await ev(`(() => { const el = [...document.querySelectorAll('.piece')].find(e => e.u && e.u.id === '${id}')
			if (!el) return null; const r = el.getBoundingClientRect()
			return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) } })()`)
		if (!p) throw new Error("piece not found " + id)
		await call("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "left", clickCount: 1 })
		await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "left", clickCount: 1 })
		await sleep(1300)
	}

	/* 目标国别的单格可选中单位：分别选中 GE 与 HU，比对目标格数量差异 */
	const probe = async nat => {
		const pick = await ev(`(() => { const el = [...document.querySelectorAll('.piece.selectable')].find(e => e.stk && e.stk.length === 1 && e.u && e.u.nation === '${nat}')
			if (!el) return null; return { id: el.u.id, name: el.u.name } })()`)
		if (!pick) return { nat, pick: null }
		await clickPiece(pick.id)
		const r = await ev(`(() => {
			const svg = document.querySelector('#movetargets .targetlines')
			const paths = svg ? [...svg.querySelectorAll('path')] : []
			const d = paths[0] ? paths[0].getAttribute('d') : ''
			return { moveLen: view.actions.move.length, segCount: (d.match(/M/g) || []).length,
				clickLayers: document.querySelectorAll('#movetargets .target').length, sel: view.sel }
		})()`)
		/* 取消选中 */
		await clickPiece(pick.id)
		return { nat, pick, r }
	}

	const g = await probe("GE")
	const h = await probe("HU")
	const b = await probe("BU")
	const ro = await probe("RO")
	ok("GE 单格单位可选中且目标格 ≈229（按 AX 全范围）", g.pick && g.r.moveLen > 200, { name: g.pick && g.pick.name, moveLen: g.r && g.r.moveLen })
	ok("HU 目标格远小于 GE（仅本土+相邻）", h.pick && h.r && h.r.moveLen < 60 && h.r.moveLen > 0, { name: h.pick && h.pick.name, moveLen: h.r && h.r.moveLen })
	ok("BU 目标格仅本土+相邻", b.pick && b.r && b.r.moveLen < 60 && b.r.moveLen > 0, { moveLen: b.r && b.r.moveLen })
	ok("RO（普通或特例）目标格 < GE", ro.pick && ro.r && ro.r.moveLen < 200 && ro.r.moveLen > 0, { name: ro.pick && ro.pick.name, moveLen: ro.r && ro.r.moveLen })
	ok("渲染边线段数 == 目标格数对应的去重边（> 0）", g.r && g.r.segCount > 300, { segCount: g.r && g.r.segCount })
	ok("透明点击层 == view.actions.move.length", g.r && g.r.clickLayers === g.r.moveLen, { clickLayers: g.r && g.r.clickLayers })

	/* 最后：选中一个单格 GE 单位并点击一个目标格，验证移动仍生效 */
	const pick = await ev(`(() => { const el = [...document.querySelectorAll('.piece.selectable')].find(e => e.stk && e.stk.length === 1 && e.u && e.u.nation === 'GE')
		if (!el) return null; return { id: el.u.id, grid: el.u.grid } })()`)
	if (pick) {
		await clickPiece(pick.id)
		const m = await ev(`(() => {
			const cw = data.hex_w || 162.78, ch = data.hex_h || 186.72
			const hex = view.actions.move[0]; const c = data.cells[hex]
			const tile = [...document.querySelectorAll('#movetargets .target')].find(el =>
				Math.abs(parseFloat(el.style.left) - (c.x - cw/2)) < 1 && Math.abs(parseFloat(el.style.top) - (c.y - ch/2)) < 1)
			const r = tile.getBoundingClientRect()
			return { hex, cx: Math.round(r.x + r.width/2), cy: Math.round(r.y + r.height/2) }
		})()`)
		await call("Input.dispatchMouseEvent", { type: "mousePressed", x: m.cx, y: m.cy, button: "left", clickCount: 1 })
		await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: m.cx, y: m.cy, button: "left", clickCount: 1 })
		await sleep(1300)
		const after = await ev(`(() => { const u = view.units.find(x => x.id === '${pick.id}')
			return { grid: u.grid, sel: view.sel, layers: document.querySelectorAll('#movetargets .target').length } })()`)
		ok("移动仍生效且层消失", after.grid === m.hex && after.sel === null && after.layers === 0, { from: pick.grid, to: m.hex, after })
	}

	console.log("pageErrors:", JSON.stringify(await ev(`window.__errors || []`)))
	ws.close()
	process.exit(0)
})().catch(e => { console.log("ERR", e.message); process.exit(1) })