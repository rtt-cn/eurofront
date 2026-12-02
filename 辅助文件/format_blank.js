/* 空行收敛工具（临时脚本，运行后删除）
 * 剥离注释后块注释的换行占位留下大量连续空行，此脚本把连续空行收敛为至多 1 个：
 *   - JS  ：基于 acorn 词法间隙（token 之间的纯空白区域）折叠，字符串/模板/正则
 *           是完整 token，其内容绝不会被改动
 *   - CSS  ：逐行折叠，保留每行缩进
 *   - HTML ：折叠，但 <script>/<style>/<pre>/<textarea> 内部保持原样
 * 同时顺带去掉行尾空白与文件末尾空行。
 */
const fs = require("fs")
const path = require("path")
const acorn = require("acorn")

function fmtGap(gap) {
	if (gap.indexOf("\n") === -1) return gap
	const segs = gap.split("\n")
	const n = segs.length - 1
	const indent = segs[segs.length - 1]
	return "\n" + (n >= 2 ? "\n" : "") + indent
}

function fmtJS(src, file) {
	const tokens = []
	acorn.parse(src, { ecmaVersion: "latest", sourceType: "script", onToken: tokens })
	const toks = tokens.slice().sort((a, b) => a.start - b.start)
	let out = "", prev = 0
	for (const t of toks) {
		const gap = src.slice(prev, t.start)
		if (prev === 0) {
			const segs = gap.split("\n")
			out += segs[segs.length - 1]
		} else {
			out += fmtGap(gap)
		}
		out += src.slice(t.start, t.end)
		prev = t.end
	}
	return out.replace(/[ \t]+$/gm, "").replace(/\n+$/, "\n")
}

function fmtCSS(src) {
	return src
		.replace(/\n{3,}/g, "\n\n")
		.replace(/[ \t]+$/gm, "")
		.replace(/\n+$/, "\n")
}

function fmtHTML(src) {
	const parts = src.split(/(<(script|style|pre|textarea)\b[^>]*>[\s\S]*?<\/\2>)/i)
	return parts.map((p, idx) => (idx % 2 === 1 ? p :
		p.replace(/\n{3,}/g, "\n\n").replace(/[ \t]+$/gm, "").replace(/\n+$/, "\n"))).join("")
}

for (const file of process.argv.slice(2)) {
	const abs = path.resolve(file)
	const src = fs.readFileSync(abs, "utf8")
	const ext = path.extname(abs).toLowerCase()
	let out
	try {
		if (ext === ".js") out = fmtJS(src, abs)
		else if (ext === ".css") out = fmtCSS(src)
		else if (ext === ".html") out = fmtHTML(src)
		else continue
	} catch (e) {
		console.log("PARSE ERROR   " + file + " : " + e.message)
		process.exitCode = 1
		continue
	}
	fs.writeFileSync(abs, out)
	console.log("OK " + (src.length - out.length).toString().padStart(7) + "B   " + file)
}
