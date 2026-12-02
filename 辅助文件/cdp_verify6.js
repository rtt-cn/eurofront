/* 需求#25 浏览器端到端验证（第 6 版）
 *
 * 前 5 版的问题：B 段"完成初设"判定用前端自算的统计（曾把 game 8
 * 的已污染状态误判为"已满足"，且旧贪心把 5 个前线格全部排除在移动
 * 目标之外）。本版一切判定以服务器 view 为准：
 *   - view.prompt / view.actions.end_setup / view.overflow 即真相；
 *   - 贪心移动的目标合法性由服务器回执 view.actions.move 确认。
 *
 * 流程：
 *   A1  fresh 态：prompt=未填满 / end_setup=false / 按钮灰 / 红框 SVG 存在
 *   A2  选中普通单位 → 黄框出现、红框消失；取消选中 → 红框回归
 *   A3  HQ/SHQ 选中后 move targets 不含任何前线格；普通单位含前线格
 *   B1  贪心填满 5 个 AX 前线格并疏散所有超限格 → end_setup=true
 *   B2  真实点击"完成初设" → active 移交 Soviet Union；AX 视角等待文案、
 *       按钮隐藏、红框清除（服务器日志出现 ACTION end_setup）
 *   C   SU 视角：SU 初设文案、无 end_setup 按钮
 */

const WebSocket = require("ws")
const sleep = ms => new Promise(r => setTimeout(r, ms))
const data = require("../data.js")
const AX_FRONTLINE = [ "1033", "0533", "0633", "0733", "0932" ]
const OK = (label, got, want) => {
	const g = typeof got === "object" ? JSON.stringify(got) : got
	const w = typeof want === "object" ? JSON.stringify(want) : want
	const pass = g === w
	console.log((pass ? "PASS" : "FAIL") + "  " + label + "  " + g + (pass ? "" : " != " + w))
	return pass
}
const stack_limit = id => {
	const t = ((data.geography.cells[id] || {}).terrain) || []
	if (t.includes("山地")) return 2
	if (t.includes("沼泽")) return 3
	return 4
}

function cdp(base) {
	const ws = new WebSocket(base)
	return new Promise((res, rej) => {
		ws.on("open", () => {
			let id = 1
			const pend = {}
			ws.on("message", raw => {
				const m = JSON.parse(raw)
				if (m.id && pend[m.id]) { pend[m.id].res(m); delete pend[m.id] }
			})
			res({
				call: (method, params = {}) => new Promise(r => { const i = id++; pend[i] = { res: r }; ws.send(JSON.stringify({ id: i, method, params })) }),
				close: () => ws.close(),
			})
		})
		ws.on("error", rej)
	})
}

;(async () => {
	const tabs = await (await fetch("http://localhost:9333/json/list")).json()
	for (const t of tabs) if (t.type === "page") await fetch("http://localhost:9333/json/close/" + t.id).catch(() => {})
	const mk = async role => {
		const tab = await (await fetch("http://localhost:9333/json/new?" + encodeURIComponent("about:blank"), { method: "PUT" })).json()
		const c = await cdp(tab.webSocketDebuggerUrl)
		await c.call("Runtime.enable"); await c.call("Page.enable"); await c.call("Network.enable")
		await c.call("Network.setCookie", { name: "login", value: "145331876655819", domain: "localhost", path: "/" })
		await c.call("Page.navigate", { url: "http://localhost:8081/EuroFront/play.html?mode=play&game=8&role=" + encodeURIComponent(role) })
		const ev = async e => {
			const r = await c.call("Runtime.evaluate", { expression: e, returnByValue: true })
			if (r.result.exceptionDetails) return "EXC: " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)
			return r.result.result.value
		}
		for (let i = 0; i < 60; i++) { await sleep(400); const n = await ev("document.querySelectorAll('.piece.selectable').length"); if (n >= 50) break }
		await sleep(600)
		return { c, ev }
	}

	const gv = ev => ev(`(() => {
		const a = view.actions || {}
		return JSON.stringify({
			prompt: view.prompt || "",
			sel: view.sel || null,
			endSetup: typeof a.end_setup === "boolean" ? a.end_setup : null,
			overflow: Array.isArray(view.overflow) ? view.overflow : [],
			move: Array.isArray(a.move) ? a.move : [],
			selectable: Array.isArray(a.select_unit) ? a.select_unit : [],
			units: view.units.map(u => ({ id: u.id, type: u.type, grid: u.grid }))
		})
	})()`)

	/* ============ A 段：AX 初设初始 UI ============ */
	const ax = await mk("Axis Powers")
	console.log("---- A1 fresh 初始态 UI ----")
	let v = JSON.parse(await gv(ax.ev))
	OK("prompt=前线未填满", v.prompt, "轴心国初设阶段(前线未填满单位)")
	OK("end_setup=false", v.endSetup, false)
	OK("sel=null", v.sel, null)
	const a1btn = await ax.ev(`(() => { const b = document.getElementById('end_setup_button'); return b ? JSON.stringify({ hidden: b.hidden, disabled: b.disabled, text: b.textContent }) : 'MISSING' })()`)
	const a1btnJ = JSON.parse(a1btn)
	OK("完成初设按钮存在且灰", a1btnJ, JSON.stringify({ hidden: false, disabled: true, text: "完成初设" }))
	const a1red = await ax.ev(`document.querySelector('#overflow svg') ? document.querySelectorAll('#overflow svg path').length : 0`)
	OK("红框 SVG 存在(有边)", a1red > 0, true)
	OK("红框格=初始超限3格", JSON.stringify(v.overflow), JSON.stringify(["1231", "0829", "1632"]))
	const a1pass = await ax.ev(`(() => { const b = document.getElementById('pass_button'); return b ? JSON.stringify({ hidden: b.hidden, disabled: b.disabled }) : 'MISSING' })()`)
	OK("结束回合按钮存在", a1pass, JSON.stringify({ hidden: false, disabled: false }))
	OK("可选中单位数=58", v.selectable.length, 58)

	console.log("---- A2 选中/取消 ----")
	/* 选一个非 HQ 的 GE 单位（288 在 1231） */
	await ax.ev(`send_action('select_unit', '288')`)
	await sleep(600)
	v = JSON.parse(await gv(ax.ev))
	OK("选中后 sel=288", v.sel, "288")
	const a2yellow = await ax.ev(`document.querySelector('#movetargets svg') ? document.querySelectorAll('#movetargets svg path').length : 0`)
	OK("选中后黄框出现", a2yellow > 0, true)
	const a2red = await ax.ev(`document.querySelector('#overflow svg') ? 1 : 0`)
	OK("选中后红框隐藏", a2red, 0)
	OK("选中后 move targets>0", v.move.length > 0, true)
	await ax.ev(`send_action('select_unit', '288')`) /* toggle 取消 */
	await sleep(600)
	v = JSON.parse(await gv(ax.ev))
	OK("取消后 sel=null", v.sel, null)
	const a2red2 = await ax.ev(`document.querySelector('#overflow svg') ? 1 : 0`)
	OK("取消后红框回归", a2red2, 1)

	console.log("---- A3 HQ 限制 ----")
	/* HQ 28 北方集团军群 @0731 */
	await ax.ev(`send_action('select_unit', '28')`)
	await sleep(600)
	v = JSON.parse(await gv(ax.ev))
	OK("HQ 选中后 sel=28", v.sel, "28")
	const a3hq = v.move.filter(h => AX_FRONTLINE.includes(h))
	OK("HQ move 不含前线格", a3hq.length, 0)
	OK("HQ move targets>0", v.move.length > 0, true)
	await ax.ev(`send_action('select_unit', '28')`)
	await sleep(600)
	/* 普通单位 288 targets 应含可用的前线格（GE 单位可去任意 AX 格） */
	await ax.ev(`send_action('select_unit', '288')`)
	await sleep(600)
	v = JSON.parse(await gv(ax.ev))
	const a3norm = v.move.filter(h => AX_FRONTLINE.includes(h))
	OK("普通单位 move 含前线格", a3norm.length > 0, true)
	await ax.ev(`send_action('select_unit', '288')`)
	await sleep(600)

	/* ============ B 段：贪心达成"符合初设限制" ============ */
	console.log("---- B1 贪心填满前线 + 疏散超限 ----")
	const selAndRead = async id => {
		/* client 的 send_action 在 view.actions 为空时会被防重守卫拒绝，
		 * 所以发送前必须等上一帧 view 推送完毕；发送后再等 sel 生效。 */
		for (let i = 0; i < 30; i++) {
			const vv = JSON.parse(await gv(ax.ev))
			if (vv.actions) break
			await sleep(100)
		}
		await ax.ev(`send_action('select_unit', '${id}')`)
		for (let i = 0; i < 30; i++) {
			await sleep(100)
			const vv = JSON.parse(await gv(ax.ev))
			if (vv.sel === id) return vv
		}
		return null
	}
	const doMove = async to => {
		for (let i = 0; i < 30; i++) {
			const vv = JSON.parse(await gv(ax.ev))
			if (vv.actions && Array.isArray(vv.move)) break
			await sleep(100)
		}
		await ax.ev(`send_action('move', '${to}')`)
		for (let i = 0; i < 30; i++) {
			await sleep(100)
			const vv = JSON.parse(await gv(ax.ev))
			if (vv.sel === null) return vv
		}
		return null
	}
	let moves = 0
	let endSetup = null
	loop:
	for (let k = 0; k < 500; k++) {
		v = JSON.parse(await gv(ax.ev))
		endSetup = v.endSetup
		if (endSetup === true) { console.log(">> end_setup=true after " + moves + " moves"); break }
		const per = {}
		for (const u of v.units) if (v.selectable.includes(u.id)) per[u.grid] = (per[u.grid] || 0) + 1
		const overflow = v.overflow.length ? v.overflow : Object.entries(per).filter(([g, n]) => n > stack_limit(g)).map(([g]) => g)
		const missing = AX_FRONTLINE.filter(h => !per[h])
		if (moves % 30 === 0)
			console.log("   k=" + k + " moves=" + moves + " overflow=" + JSON.stringify(overflow) + " missing=" + JSON.stringify(missing))
		const cands = v.selectable.filter(id => {
			const u = v.units.find(x => x.id === id)
			return u && u.type !== "HQ" && u.type !== "SHQ"
		})
		let doneStep = false
		if (overflow.length) {
			/* 疏散：把超限格 g 的一个单位移到不超限的格 */
			for (const g of overflow) {
				const cand = cands.find(id => v.units.find(x => x.id === id).grid === g)
				if (!cand) continue
				const vv = await selAndRead(cand)
				if (!vv) continue
				const to = vv.move.find(h => (per[h] || 0) + 1 <= stack_limit(h))
				if (!to) continue
				await doMove(to)
				moves++
				doneStep = true
				break
			}
		} else if (missing.length) {
			/* 填前线：找一个 move targets 含 h 的单位，但
			 * ① 不从另一个空缺前线格取单位（避免 0533↔0633 拉锯）；
			 * ② 优先取所在格 count>=2 的单位（不留唯一单位）。 */
			for (const h of missing) {
				const gc = id => v.units.find(x => x.id === id).grid
				const ordered = cands.slice().sort((a, b) => {
					const score = id => {
						const u = v.units.find(x => x.id === id)
						if (missing.includes(u.grid)) return 9
						if (u.nation !== "GE") return 4
						return (per[u.grid] || 0) >= 2 ? 0 : 5
					}
					return score(a) - score(b)
				})
				let found = null
				for (const id of ordered) {
					const g = gc(id)
					if (missing.includes(g)) continue
					const vv = await selAndRead(id)
					if (vv && vv.move.includes(h)) { found = id; break }
				}
				if (!found) { console.log("!! 无单位可前往前线格 " + h); break loop }
				await doMove(h)
				moves++
				doneStep = true
				break
			}
		}
		if (!doneStep) { console.log("!! 无可执行步骤（state=" + JSON.stringify({ prompt: v.prompt, sel: v.sel, overflow, missing }) + "）"); break }
	}
	OK("达到符合初设限制(end_setup=true)", endSetup, true)
	v = JSON.parse(await gv(ax.ev))
	OK("prompt=符合初设限制", v.prompt, "轴心国初设阶段(符合初设限制)")
	const b1btn = JSON.parse(await ax.ev(`(() => { const b = document.getElementById('end_setup_button'); return JSON.stringify({ hidden: b.hidden, disabled: b.disabled }) })()`))
	OK("完成初设按钮可点", b1btn, JSON.stringify({ hidden: false, disabled: false }))
	const b1red = await ax.ev(`document.querySelector('#overflow svg') ? 1 : 0`)
	OK("无红框(无超限)", b1red, 0)

	console.log("---- B2 点击完成初设 → 移交 SU ----")
	await ax.ev(`document.getElementById('end_setup_button').click()`)
	await sleep(1000)
	v = JSON.parse(await gv(ax.ev))
	OK("active 移交 Soviet Union", v.prompt, "等待 Soviet Union 行动")
	OK("sel=null", v.sel, null)
	const b2btn = await ax.ev(`(() => { const b = document.getElementById('end_setup_button'); return b ? b.hidden : 'GONE' })()`)
	OK("AX 视角完成初设按钮隐藏", b2btn, true)
	const b2red = await ax.ev(`document.querySelector('#overflow svg') ? 1 : 0`)
	OK("红框清除", b2red, 0)
	ax.c.close()

	/* ============ C 段：SU 视角 ============ */
	console.log("---- C SU 初设视角 ----")
	const su = await mk("Soviet Union")
	v = JSON.parse(await gv(su.ev))
	OK("SU prompt=布置部队", v.prompt, "初设阶段 · Soviet Union 布置部队（点击己方算子再点目标格）")
	OK("SU 无 end_setup 键", v.endSetup, null)
	const cbtn = await ax.ev(`(() => { const b = document.getElementById('end_setup_button'); return b ? b.hidden : 'GONE' })()`)
	OK("SU 视角完成初设按钮隐藏", cbtn, true)
	const cselCount = v.selectable.length
	OK("SU 可选中单位>0", cselCount > 0, true)
	su.c.close()

	console.log("==== done. moves=" + moves + " ====")
	process.exit(0)
})().catch(e => { console.error("ERR", e); process.exit(1) })