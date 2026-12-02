/* HTML/CSS 综合修复（临时脚本，运行后删除）
 * 1) 修复 format_blank 误拼的闭合标签名（</script>script 等重复）
 * 2) 剥离 <script> 内联 JS 注释（acorn）与 <style> 内 CSS 注释
 * 3) 剥离 script/style 之外残留的 <!-- --> HTML 注释
 * 4) 收敛连续空行（先清行尾空白再折叠）
 */
const fs = require("fs")
const path = require("path")
const acorn = require("acorn")

function fmtText(t) {
	return t
		.replace(/[ \t]+$/gm, "")
		.replace(/\n{3,}/g, "\n\n")
}

function stripHTMLComments(t) {
	return t.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ""))
}

function stripJSComments(src) {
	const comments = []
	acorn.parse(src, { ecmaVersion: "latest", sourceType: "script", onComment: comments })
	let out = "", pos = 0
	for (const c of comments) {
		out += src.slice(pos, c.start)
		if (c.type === "Block") out += src.slice(c.start, c.end).replace(/[^\n]/g, "")
		pos = c.end
	}
	return out + src.slice(pos)
}

function stripCSSComments(src) {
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

function processBlock(block, tag) {
	const firstGt = block.indexOf(">")
	const closeTag = "</" + tag + ">"
	const closeIdx = block.lastIndexOf(closeTag)
	const body = block.slice(firstGt + 1, closeIdx)
	if (!body.trim()) return block
	let cleaned
	if (tag === "script") {
		try {
			cleaned = fmtText(stripJSComments(body))
		} catch (e) {
			console.log("  SKIP(script 解析失败): " + e.message)
			return block
		}
	} else {
		cleaned = fmtText(stripCSSComments(body))
	}
	return block.slice(0, firstGt + 1) + "\n" + cleaned.replace(/^\n+/, "") + "\n" + block.slice(closeIdx)
}

function fixHTML(src) {
	src = src.replace(/(<\/script>)(script)|(<\/style>)(style)|(<\/pre>)(pre)|(<\/textarea>)(textarea)/gi, "$1$3$5$7")
	let out = "", pos = 0
	const re = /<(script|style)\b[^>]*>[\s\S]*?<\/\1>/i
	let m
	while ((m = re.exec(src.slice(pos)))) {
		const absStart = pos + m.index
		out += fmtText(stripHTMLComments(src.slice(pos, absStart)))
		out += processBlock(m[0], m[1].toLowerCase())
		pos = absStart + m[0].length
	}
	out += fmtText(stripHTMLComments(src.slice(pos)))
	return out.replace(/[ \t]+$/gm, "").replace(/\n+$/, "\n").replace(/^\n+/, "")
}

function fixCSS(src) {
	return src
		.replace(/[ \t]+$/gm, "")
		.replace(/\n{3,}/g, "\n\n")
		.replace(/\n+$/, "\n")
}

for (const file of process.argv.slice(2)) {
	const abs = path.resolve(file)
	const src = fs.readFileSync(abs, "utf8")
	const ext = path.extname(abs).toLowerCase()
	const out = ext === ".html" ? fixHTML(src) : fixCSS(src)
	fs.writeFileSync(abs, out)
	console.log("OK " + (src.length - out.length).toString().padStart(7) + "B   " + file)
}
