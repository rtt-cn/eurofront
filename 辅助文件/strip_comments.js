/* 一次性注释剥离工具（临时脚本，运行后删除）
 * 用户要求：删除 EuroFront 模组代码中尽可能多的注释（无论正确与否）。
 * 策略：
 *   - JS   ：acorn 词法解析，收集全部注释区间并剔除（块注释保留换行，行号不变）
 *   - CSS  ：状态机扫描，剔除块注释（保留字符串内与 url() 中的内容）
 *   - HTML ：剔除 <!-- -->（跳过 <script>/<style> 块内容）
 * 用法：node strip_comments.js <文件...>
 */
const fs = require("fs")
const path = require("path")
const acorn = require("acorn")

function stripJS(src, file) {
	const comments = []
	acorn.parse(src, { ecmaVersion: "latest", sourceType: "script", onComment: comments })
	let out = "", pos = 0
	for (const c of comments) {
		out += src.slice(pos, c.start)
		if (c.type === "Block")
			out += src.slice(c.start, c.end).replace(/[^\n]/g, "")
		pos = c.end
	}
	out += src.slice(pos)
	return out
}

function stripCSS(src) {
	let out = "", i = 0, inStr = null
	const n = src.length
	while (i < n) {
		const ch = src[i]
		if (inStr) {
			out += ch
			if (ch === "\\") { out += src[i + 1] || ""; i += 2; continue }
			if (ch === inStr) inStr = null
			i++
			continue
		}
		if (ch === '"' || ch === "'") { inStr = ch; out += ch; i++; continue }
		if (ch === "/" && src[i + 1] === "*") {
			const end = src.indexOf("*/", i + 2)
			if (end === -1) { out += src.slice(i); break }
			out += src.slice(i, end + 2).replace(/[^\n]/g, "")
			i = end + 2
			continue
		}
		out += ch
		i++
	}
	return out
}

function stripHTML(src) {
	let out = "", i = 0
	const n = src.length
	while (i < n) {
		if (src.startsWith("<!--", i)) {
			const end = src.indexOf("-->", i + 4)
			if (end === -1) { out += src.slice(i); break }
			out += src.slice(i, end + 3).replace(/[^\n]/g, "")
			i = end + 3
			continue
		}
		const m = /<(script|style)\b[^>]*>/i.exec(src.slice(i, i + 300))
		if (m && m.index === 0) {
			const tag = m[1].toLowerCase()
			const close = src.toLowerCase().indexOf("</" + tag + ">", i)
			if (close === -1) { out += src.slice(i); break }
			out += src.slice(i, close + tag.length + 3)
			i = close + tag.length + 3
			continue
		}
		out += src[i]
		i++
	}
	return out
}

let totalRemoved = 0
for (const file of process.argv.slice(2)) {
	const abs = path.resolve(file)
	if (!fs.existsSync(abs)) { console.log("SKIP(不存在)  " + file); continue }
	const src = fs.readFileSync(abs, "utf8")
	const ext = path.extname(abs).toLowerCase()
	let out
	try {
		if (ext === ".js") out = stripJS(src, abs)
		else if (ext === ".css") out = stripCSS(src)
		else if (ext === ".html") out = stripHTML(src)
		else { console.log("SKIP(类型)    " + file); continue }
	} catch (e) {
		console.log("PARSE ERROR   " + file + " : " + e.message)
		process.exitCode = 1
		continue
	}
	const removed = src.length - out.length
	totalRemoved += removed
	fs.writeFileSync(abs, out)
	console.log("OK " + (src.length - out.length).toString().padStart(7) + "B   " + file)
}
console.log("总削减字节数：" + totalRemoved)
