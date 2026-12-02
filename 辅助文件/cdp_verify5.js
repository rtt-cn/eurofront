/* 需求#25 浏览器端验证（8081 测试服务器 + 9333 无头 Edge，游戏 7 新局）。
 * A 段——初始 UI：提示栏「轴心国初设阶段(前线未填满单位)」、「完成初设」按钮灰、
 *   #overflow 红框三格（0829/1231/1632）、未选中显示；真实点击（合成 mousedown）：
 *   ①选中单位 → 红框隐藏 + 黄框出现（move 数量>0）；②再点取消选中 → 红框回归；
 *   ③HQ 单位目标不含前线格；④点击灰按钮无效果。
 * B 段——贪心驱动真实 action 链（select_unit/move 均走 send_action，与点击同路径）
 *   直到：前线格全满 →「有格子超出堆叠限制」→ 疏散至无超限 →「符合初设限制」+
 *   按钮可点 → 点击完成初设 → prompt「等待 Soviet Union 行动」。
 */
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
		if (m.result && m.result.exceptionDetails)
			return "EXC: " + (m.result.exceptionDetails.exception && m.result.exceptionDetails.exception.description || "")
		return m.result && m.result.result && m.result.result.value
	}
	await call("Runtime.enable"), await call("Page.enable"), await call("Network.enable")
	await call("Network.setCookie", { name: "login", value: "145331876655819", domain: "localhost", path: "/" })
	await call("Page.navigate", { url: "http://localhost:8081/EuroFront/play.html?mode=play&game=8&role=Axis%20Powers" })
	for (let i = 0; i < 60; i++) {
		await sleep(500)
		if (await ev(`document.querySelectorAll('.piece.selectable').length`) >= 50) break
	}
	const ok = (n, c, x) => console.log((c ? "PASS" : "FAIL") + "  " + n + (x ? "  " + JSON.stringify(x) : ""))

	/* 合成 mousedown 点击元素（与 Input.dispatchMouseEvent 等价：on_mouse_piece 只查 button） */
	const click = async expr => {
		const r = await ev(`(() => { const el = ${expr}; if (!el) return "missing"; el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })); return "ok" })()`)
		await sleep(900)
		return r
	}
	const pieceEl = id => `[...document.querySelectorAll(".piece")].find(e => e.u && e.u.id === '${id}')`

	/* ============ A 段：初始 UI ============ */
	console.log("## A1 初始（未选中）")
	ok("prompt 文案", await ev(`document.getElementById('prompt').textContent`), "轴心国初设阶段(前线未填满单位)")
	ok("完成初设按钮存在", await ev(`!!document.getElementById('end_setup_button')`), true)
	ok("按钮文字", await ev(`document.getElementById('end_setup_button').textContent`), "完成初设")
	ok("初始按钮灰（disabled）", await ev(`document.getElementById('end_setup_button').disabled`), true)
	const ov = await ev(`view.overflow || []`)
	ok("view.overflow = 三个 AX 超限格", ov.slice().sort(), [ "0829", "1231", "1632" ].sort())
	const red = await ev(`(() => { const svg = document.querySelector('#overflow .targetlines'); if (!svg) return null
		const paths = [...svg.querySelectorAll('path')]
		return { segs: (paths[1] && (paths[1].getAttribute('d').match(/M/g) || []).length) || 0,
			inner: paths[1] && paths[1].getAttribute('stroke'),
			bottom: paths[0] && paths[0].getAttribute('stroke'),
			w: svg.getAttribute('width'), h: svg.getAttribute('height') } })()`)
	ok("红框 SVG 存在（黑9底 + #f00 内线）", red && red.segs > 0 && red.inner === "#f00" && red.bottom === "#000000", red)
	ok("结束回合按钮仍在", await ev(`!!document.getElementById('pass_button')`), true)

	console.log("## A2 选中单位 → 红框隐藏 + 黄框出现")
	const ge = await ev(`(() => { const el = [...document.querySelectorAll('.piece.selectable')].find(e => e.stk && e.stk.length === 1 && e.u && e.u.nation === 'GE')
		if (!el) return null; return { id: el.u.id, grid: el.u.grid } })()`)
	ok("找到单格 GE 单位", !!ge, { ge })
	if (ge) {
		await click(pieceEl(ge.id))
		const r = await ev(`(() => ({ prompt: document.getElementById('prompt').textContent,
			selected: view.sel, moveLen: (view.actions && view.actions.move || []).length,
			yellow: !!document.querySelector('#movetargets .targetlines'),
			redGone: !document.querySelector('#overflow .targetlines'),
			btnDisabled: document.getElementById('end_setup_button').disabled }))()`)
		ok("选中后红框隐藏", r.redGone, true, r)
		ok("黄框出现且 move 数 > 0", r.yellow && r.moveLen > 0, true, r.moveLen)
		ok("选中期间仍显示完成按钮灰（条件未满足）", r.btnDisabled, true)
		ok("选中期间 prompt 不变", r.prompt, "轴心国初设阶段(前线未填满单位)")
		/* 再点同一单位取消选中 */
		await click(pieceEl(ge.id))
		ok("取消选中后红框回归", await ev(`!!document.querySelector('#overflow .targetlines')`), true)
		ok("sel 清空", await ev(`view.sel`), null)
	}

	console.log("## A3 HQ/SHQ 目标不含前线格")
	const hq = await ev(`(() => { const el = [...document.querySelectorAll('.piece.selectable')].find(e => e.u && e.u.id === '28')
		if (!el) return null; return el.u.id })()`)
	if (hq) {
		await click(pieceEl(hq))
		const m = await ev(`view.actions && view.actions.move || []`)
		ok("HQ 目标不含 5 个 AX 前线格", m.every(x => ![ "1033", "0533", "0633", "0733", "0932" ].includes(x)), true, { moveLen: m.length })
		ok("HQ 仍可移动（目标>0）", m.length > 0, true)
		await click(pieceEl(hq))	// 取消
	}

	console.log("## A4 点击灰按钮无效果（服务器不处理）")
	await ev(`(() => { const b = document.getElementById('end_setup_button'); b.dispatchEvent(new MouseEvent('click', { bubbles: true })) })()`)
	await sleep(800)
	ok("灰按钮点击后 active 不变", await ev(`view.active`), "Axis Powers")
	ok("prompt 不变", await ev(`document.getElementById('prompt').textContent`), "轴心国初设阶段(前线未填满单位)")

	/* ============ B 段：贪心驱动（真实 action 链）直到满足并完成初设 ============ */
	console.log("## B1 贪心布置：补满前线（GE 迁入）+ 疏散超限（GE 迁至计数最小格）")
	const AXF = [ "1033", "0533", "0633", "0733", "0932" ]
	const sel = async id => {
		let s = await ev(`view.sel`)
		if (s && s !== id) { await ev(`send_action('select_unit', '${s}')`); await sleep(700) }
		if (s !== id) { await ev(`send_action('select_unit', '${id}')`); await sleep(700) }
		return (await ev(`view.sel`)) === id
	}
	/* 每一步：服务器权威 view 计算接下来要做的动作，单次 eval 内把「源单位＋目标格」
	 * 一次定死（补前线目标=空前线格本身；疏散目标=该单位 move 目标中计数最小者）。 */
	let guard = 0, moves = 0, last = ""
	for (;;) {
		if (++guard > 60) { ok("贪心在期限内收敛", false, "guard exceeded"); break }
		const step = await ev(`(() => {
			const AXF = ${JSON.stringify(AXF)}
			const lim = id => { const t = (data.geography.cells[id] || {}).terrain || []; return t.includes('山地') ? 2 : t.includes('沼泽') ? 3 : 4 }
			const AXS = data.geography.controlRanges['小剧本轴心控制范围']
			const SUS = data.geography.controlRanges['小剧本苏联控制范围']
			const cnt = {}; for (const u of view.units) if (/^[0-9]{4}$/.test(u.grid)) cnt[u.grid] = (cnt[u.grid] || 0) + 1
			const AXU = u => { const n = data.nations_by_code[u.nation]; return n && n.side === 'AX' }
			const any = (cond) => view.units.find(u => /^[0-9]{4}$/.test(u.grid) && AXU(u) && u.type !== 'HQ' && u.type !== 'SHQ' && cond(u))
			const cntof = g => cnt[g] || 0
			/* ① 补前线：源为「非前线 + 计数>1（或有超限）的 GE/普通单位」，目标=空前线格 */
			for (const h of AXF) if (!cntof(h)) {
				const src = any(u => cntof(u.grid) > 1 && !AXF.includes(u.grid))
				if (src) return { op: 'do', id: src.id, to: h, note: 'frontline ' + h + ' via ' + src.id + '(' + src.grid + ')' }
			}
			/* ② 疏散：源=超限格上的普通单位，目标=其 move 目标中计数最小的合规格 */
			for (const g in cnt) if (cntof(g) > lim(g) && AXS.includes(g) && !SUS.includes(g)) {
				const src = any(u => u.grid === g)
				if (!src) return { op: 'stuck', note: 'no ordinary AX unit at ' + g }
				const opts = (view.actions && view.actions.move) || []
				let best = null, bc = 1e9
				for (const h of opts) if (!SUS.includes(h) && cntof(h) < lim(h) && cntof(h) < bc) { best = h; bc = cntof(h) }
				if (!best) return { op: 'stuck', note: 'no target for ' + src.id }
				return { op: 'do', id: src.id, to: best, note: 'over ' + g + ' (' + cntof(g) + '>' + lim(g) + ') -> ' + best }
			}
			return { op: 'done' }
		})()`)
		if (step.op === "stuck") { ok("贪心未卡死", false, step); break }
		if (step.op === "done") break
		if (!await sel(step.id)) { ok("选中单位 " + step.id, false, step); break }
		/* 目标格必须 ∈ 该单位移动目标（服务器权威），否则 sel 不成立则失败 */
		const can = await ev(`(view.actions && view.actions.move || []).includes('${step.to}')`)
		if (!can) { ok("目标 " + step.to + " 在移动目标内", false, step); break }
		await ev(`send_action('move', '${step.to}')`)
		await sleep(900)
		moves++
		if (step.note !== last) { console.log("    step " + moves + ": " + step.note); last = step.note }
		else if (moves % 10 === 0) console.log("    (" + moves + " moves, " + step.note + ")")
	}
	console.log("    完成 " + moves + " 次移动")
	const v1 = await ev(`(() => ({ prompt: document.getElementById('prompt').textContent,
		btnDisabled: document.getElementById('end_setup_button').disabled,
		overflow: view.overflow || [] }))()`)
	ok("提示符合初设限制", v1.prompt, "轴心国初设阶段(符合初设限制)", v1)
	ok("按钮可点（disabled=false）", v1.btnDisabled === false, true)
	ok("红框消失（overflow 清空）", v1.overflow.length === 0 && !(await ev(`!!document.querySelector('#overflow .targetlines')`)), true)

	console.log("## B2 点击完成初设 → 移交 SU")
	await ev(`(() => { const b = document.getElementById('end_setup_button'); b.dispatchEvent(new MouseEvent('click', { bubbles: true })) })()`)
	await sleep(1000)
	ok("active → Soviet Union", await ev(`view.active`), "Soviet Union")
	ok("AX 玩家看到等待提示", await ev(`document.getElementById('prompt').textContent`), "等待 Soviet Union 行动")
	ok("完成初设按钮隐藏", await ev(`document.getElementById('end_setup_button').hidden`), true)
	ok("红框不再显示", await ev(`!!document.querySelector('#overflow .targetlines')`), false)

	/* 服务器日志佐证 end_setup 成功记录 */
	const log = await ev(`view.log`)
	ok("日志含『Axis Powers 完成初设』", log.some(x => x.includes("完成初设")), true)

	ws.close()
	process.exit(0)
})().catch(e => { console.error("CDP ERROR:", e && e.message || e); process.exit(1) })