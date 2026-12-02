/* 一键回归（2026-10-21）
 * 依次运行 辅助文件/ 下的回归脚本；任一失败则退出码 1。
 * 用法：node 辅助文件/run_regress.js
 */
"use strict"

const { spawnSync } = require("child_process")
const path = require("path")

const FILES = [
	"state_machine_regress.js",
	"battle_loss_regress.js",
	"supply_choice_regress.js",
	"grand_turn_order_regress.js",
	"grand_1939_regress.js",
	"grand_modes_regress.js",
	"isolation_regress.js",
]

let failed = 0
for (const f of FILES) {
	const full = path.join(__dirname, f)
	console.log("\n########## " + f + " ##########")
	const r = spawnSync(process.execPath, [ full ], { stdio: "inherit" })
	if (r.status !== 0)
		failed++
}
console.log("\n==========================================")
console.log(failed ? "回归失败：" + failed + " 个脚本" : "全部回归通过（" + FILES.length + " 个脚本）")
process.exit(failed ? 1 : 0)
