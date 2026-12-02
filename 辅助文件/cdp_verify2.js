/* 需求#22 验证（cdp_verify.js 的续篇）：
 * ① 选中一个单位后，其他单位取消可交互：无 .selectable 绿框、点击无反应；
 * ② 已占用格也出现在黄色目标格中，且可移入（堆叠）。
 * 依赖：8081 测试服务器 + 9333 无头 Edge（Network.setCookie 注入登录态）。 */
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

	/* 等待渲染完成：可选中单位出现（58 枚） */
	for (let i = 0; i < 40; i++) {
		await sleep(500)
		const n = await ev(`document.querySelectorAll('.piece.selectable').length`)
		if (n >= 50) break
	}
	const facts = () => ev(`(() => ({
		selectable: document.querySelectorAll('.piece.selectable').length,
		selected: document.querySelectorAll('.piece.selected').length,
		targets: document.querySelectorAll('#movetargets .target').length,
		viewSel: view.sel,
		moveLen: view.actions && view.actions.move ? view.actions.move.length : null,
		occInTargets: view.actions && view.actions.move ? view.actions.move.some(h => view.units.some(u => u.grid === h)) : null
	}))()`)
	const clickEl = async sel => {
		const p = await ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null;
			const r = el.getBoundingClientRect(); return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) } })()`)
		if (!p) throw new Error("element not found: " + sel)
		await call("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "left", clickCount: 1 })
		await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "left", clickCount: 1 })
		await sleep(1200)
	}

	const ok = (name, cond, extra) =>
		console.log((cond ? "PASS" : "FAIL") + "  " + name + (extra ? "  " + JSON.stringify(extra) : ""))

	/* T0 初始：全部 AX 地图单位可选中，无选中、无目标格 */
	const t0 = await facts()
	ok("T0 初始 58 可选中", t0.selectable === 58, t0)
	ok("T0 无选中/无目标格", t0.selected === 0 && t0.targets === 0)

	/* T1 点击第一枚可选中单位 */
	await clickEl(".piece.selectable")
	const t1 = await facts()
	ok("T1 恰好 1 枚被选中", t1.selected === 1, t1)
	ok("T1 其余单位取消绿框（selectable 仅剩选中单位自身）", t1.selectable === 1)
	ok("T1 目标格出现且含已占用格", t1.targets > 0 && t1.targets === t1.moveLen && t1.occInTargets === true)

	/* 选中态计算样式：浅蓝环 */
	const style = await ev(`(() => { const el = document.querySelector('.piece.selected');
		return { cls: el.className, boxShadow: getComputedStyle(el).boxShadow } })()`)
	ok("T1 选中单位计算样式为浅蓝环", /173, 216, 230/.test(style.boxShadow), style)
	const otherStyle = await ev(`(() => { const el = [...document.querySelectorAll('.piece')].find(e => e.u && e.u.id !== view.sel && data.cells[e.u.grid]);
		return { boxShadow: getComputedStyle(el).boxShadow, hasSelectable: el.classList.contains('selectable') } })()`)
	ok("T1 其他地图单位无绿环", otherStyle.hasSelectable === false && !/\(0, 255, 0\)/.test(otherStyle.boxShadow), otherStyle)

	/* T2 点击一个不在目标格上的其他单位 → 应无反应（sel 不变） */
	const clickedId = await ev(`view.sel`)
	const cand = await ev(`(() => {
		const tgt = [...document.querySelectorAll('.piece')].find(e => e.u && e.u.id !== view.sel &&
			data.cells[e.u.grid] && !view.actions.move.includes(e.u.grid))
		if (!tgt) return null
		tgt.scrollIntoView({ block: 'center', inline: 'center' })
		return tgt.u.id
	})()`)
	if (cand) {
		await sleep(400)
		const p = await ev(`(() => { const el = [...document.querySelectorAll('.piece')].find(e => e.u && e.u.id === '${cand}')
			const r = el.getBoundingClientRect()
			return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) } })()`)
		await call("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "left", clickCount: 1 })
		await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "left", clickCount: 1 })
		await sleep(1200)
		const t2 = await facts()
		ok("T2 点击其他单位无反应（sel 不变、未新增选中）", t2.viewSel === clickedId && t2.selected === 1 && t2.moveLen === t1.moveLen, t2)
	} else {
		console.log("SKIP  T2 无可点击的非目标单位")
	}

	/* T3 点击选中单位本身 → 取消选中 */
	await clickEl(".piece.selected")
	const t3 = await facts()
	ok("T3 再点取消选中（sel=null、目标格消失、恢复 58 可选中）", t3.viewSel === null && t3.targets === 0 && t3.selectable === 58, t3)

	/* T4 重新选中 → 点击一个已占用目标格 → 落位成堆叠 */
	await clickEl(".piece.selectable")
	const t4 = await facts()
	ok("T4 重新选中", t4.viewSel !== null && t4.targets > 0)
	const moveInfo = await ev(`(() => {
		const selU = view.units.find(u => u.id === view.sel)
		const cw = data.hex_w || 162.78, ch = data.hex_h || 186.72
		const occHex = view.actions.move.find(h => h !== selU.grid && view.units.some(o => o.grid === h))
		if (!occHex) return null
		const td = [...document.querySelectorAll('#movetargets .target')].find(el =>
			Math.abs(parseFloat(el.style.left) - (data.cells[occHex].x - cw/2)) < 1 &&
			Math.abs(parseFloat(el.style.top)  - (data.cells[occHex].y - ch/2)) < 1)
		const r = td.getBoundingClientRect()
		return { selId: selU.id, beforeGrid: selU.grid, occHex, cx: Math.round(r.x + r.width/2), cy: Math.round(r.y + r.height/2) }
	})()`)
	if (moveInfo) {
		await call("Input.dispatchMouseEvent", { type: "mousePressed", x: moveInfo.cx, y: moveInfo.cy, button: "left", clickCount: 1 })
		await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: moveInfo.cx, y: moveInfo.cy, button: "left", clickCount: 1 })
		await sleep(1200)
		const t5 = await facts()
		const after = await ev(`(() => { const u = view.units.find(x => x.id === '${moveInfo.selId}');
			return { grid: u.grid, stack: view.units.filter(x => x.grid === u.grid).length } })()`)
		ok("T5 移入已占用格成功（sel 清空、目标格消失）", t5.viewSel === null && t5.targets === 0, t5)
		ok("T5 单位落位到已占用格且形成堆叠",
			after.grid === moveInfo.occHex && after.stack >= 2, { before: moveInfo.beforeGrid, after })
	} else {
		console.log("SKIP  T4/T5 未找到已占用目标格")
	}

	/* 页面错误收集 */
	const errs = await ev(`window.__errors || []`)
	console.log("pageErrors:", JSON.stringify(errs))
	ws.close()
	process.exit(0)
})().catch(e => { console.log("ERR", e.message); process.exit(1) })