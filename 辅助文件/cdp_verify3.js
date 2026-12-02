/* 需求#23 验证：目标格边线改为「按格边渲染的单 SVG 层 + 透明点击层」。
 * 断言：① 选中后 #movetargets 出现 svg.targetlines（黑 9 / 金 5 两条 path，
 * path 子段数 == 770，node 侧 target_edges 已验）；② 透明点击层 229 个 div；
 * ③ 边线层 pointer-events:none；④ 点击目标格仍能移动；⑤ 页面无错误。 */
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
	const clickAt = async sel => {
		const p = await ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null;
			const r = el.getBoundingClientRect(); return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) } })()`)
		if (!p) throw new Error("not found " + sel)
		await call("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "left", clickCount: 1 })
		await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "left", clickCount: 1 })
		await sleep(1300)
	}

	/* T0 无选中：无目标层 */
	ok("T0 初始无目标层",
		!await ev(`document.querySelector('#movetargets .targetlines')`) && !await ev(`document.querySelector('#movetargets .target')`))

	/* T1 选中一个「单格堆叠」的可选中单位（多单位堆叠首次点击只会展开，
	 * 不会点中——POG 行为；此处选单格避免展开干扰） */
	const target = await ev(`(() => {
		const el = [...document.querySelectorAll('.piece.selectable')].find(e => e.stk && e.stk.length === 1)
		if (!el) return null
		const r = el.getBoundingClientRect()
		return { id: el.u.id, x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) }
	})()`)
	if (!target) throw new Error("无单格可选中单位")
	await call("Input.dispatchMouseEvent", { type: "mousePressed", x: target.x, y: target.y, button: "left", clickCount: 1 })
	await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: target.x, y: target.y, button: "left", clickCount: 1 })
	await sleep(1300)
	const t1 = await ev(`(() => {
		try {
			const svg = document.querySelector('#movetargets .targetlines')
			const paths = svg ? [...svg.querySelectorAll('path')] : []
			const d = paths[0] ? paths[0].getAttribute('d') : ''
			return {
				viewSel: view.sel,
				hasSvg: !!svg,
				pathCount: paths.length,
				segCount: (d.match(/M/g) || []).length,
				strokeWidths: paths.map(p => p.getAttribute('stroke-width')),
				strokes: paths.map(p => p.getAttribute('stroke')),
				pointerEvents: svg ? getComputedStyle(svg).pointerEvents : null,
				clickLayers: document.querySelectorAll('#movetargets .target').length,
				svgW: svg ? svg.getAttribute('width') : null,
				svgH: svg ? svg.getAttribute('height') : null
			}
		} catch (e) { return { error: String(e) } }
	})()`)
	ok("T1 选中后出现边线 SVG 层", t1.hasSvg === true, t1)
	ok("T1 双层 path（黑9 / 金5）", t1.pathCount === 2 && t1.strokeWidths[0] === "9" && t1.strokeWidths[1] === "5" && t1.strokes[0] === "#000000" && t1.strokes[1] === "#ffd700")
	ok("T1 边线段数 == 770（去重后）", t1.segCount === 770, { segCount: t1.segCount })
	ok("T1 SVG 覆盖整张地图", t1.svgW === "7826" && t1.svgH === "5226")
	ok("T1 边线层不挡点击", t1.pointerEvents === "none")
	ok("T1 透明点击层铺满目标格", t1.clickLayers === 229)

	/* T2 点击一个目标格（取其点击层中心）→ 移动生效、层消失 */
	const m = await ev(`(() => {
		const cw = data.hex_w || 162.78, ch = data.hex_h || 186.72
		const hex = view.actions.move[0]
		const c = data.cells[hex]
		const tile = [...document.querySelectorAll('#movetargets .target')].find(el =>
			Math.abs(parseFloat(el.style.left) - (c.x - cw/2)) < 1 && Math.abs(parseFloat(el.style.top) - (c.y - ch/2)) < 1)
		const r = tile.getBoundingClientRect()
		return { hex, before: view.sel, cx: Math.round(r.x + r.width/2), cy: Math.round(r.y + r.height/2) }
	})()`)
	await call("Input.dispatchMouseEvent", { type: "mousePressed", x: m.cx, y: m.cy, button: "left", clickCount: 1 })
	await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: m.cx, y: m.cy, button: "left", clickCount: 1 })
	await sleep(1300)
	const t2 = await ev(`(() => ({
		viewSel: view.sel,
		hasSvg: !!document.querySelector('#movetargets .targetlines'),
		clickLayers: document.querySelectorAll('#movetargets .target').length,
		unitGrid: view.units.find(u => u.id === '${m.before}') ? view.units.find(u => u.id === '${m.before}').grid : null
	}))()`)
	ok("T2 点击目标格移动成功且层消失", t2.viewSel === null && t2.hasSvg === false && t2.clickLayers === 0 && t2.unitGrid === m.hex, { before: m.before, hex: m.hex, t2 })

	/* 页面错误 */
	console.log("pageErrors:", JSON.stringify(await ev(`window.__errors || []`)))
	ws.close()
	process.exit(0)
})().catch(e => { console.log("ERR", e.message); process.exit(1) })