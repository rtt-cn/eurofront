const s = (typeof module !== "undefined" && module.exports) ?
	(module.exports = {}) :
	(window.unit_stats = {})

s.moves = {
	"步兵": 2,
	"机步": 3,
	"装甲": 3,
	"突击": 1,
	"骑兵": 3,
	"伞兵": 2,
	"山地步兵": 2,
	"两栖步兵": 2,
	"卫戍": 1,
	"HQ": 2,
	"SHQ": 2,
}

s.attack_fire = {
	"步兵": "SF",
	"机步": "SF",
	"装甲": "DF",
	"突击": "DF",
	"骑兵": "SF",
	"伞兵": "SF",
	"山地步兵": "SF",
	"两栖步兵": "SF",
	"卫戍": "SF",
	"HQ": "无",
	"SHQ": "无",
}

s.defense_fire = {
	"步兵": "SF",
	"机步": "DF",
	"装甲": "DF",
	"突击": "DF",
	"骑兵": "SF",
	"伞兵": "DF",
	"山地步兵": "SF",
	"两栖步兵": "SF",
	"卫戍": "SF",
	"HQ": "无",
	"SHQ": "无",
}

s.restore_cost = {
	"步兵": { AX: 4, SU: 2, AP: 4 },
	"机步": { AX: 6, SU: 3, AP: 6 },
	"装甲": { AX: 8, SU: 4, AP: 8 },
	"突击": { AX: null, SU: 3, AP: 6 },
	"骑兵": { AX: null, SU: 3, AP: 6 },
	"伞兵": { AX: 12, SU: 6, AP: 12 },
	"山地步兵": { AX: 5, SU: null, AP: 5 },
	"两栖步兵": { AX: null, SU: 2, AP: 4 },
	"卫戍": { AX: 3, SU: null, AP: 3 },
	"要塞": { AX: 10, SU: null, AP: 10 },
	"HQ": { AX: 10, SU: 10, AP: 10 },
	"SHQ": { AX: 10, SU: 10, AP: 10 },
	"THQ": { AX: 10, SU: 10, AP: 5 },
}

s.rebuild_cost = {
	"步兵": { AX: 6, SU: 4, AP: 8 },
	"机步": { AX: 9, SU: 6, AP: 12 },
	"装甲": { AX: 12, SU: 8, AP: 16 },
	"突击": { AX: null, SU: 6, AP: 12 },
	"骑兵": { AX: null, SU: 6, AP: 12 },
	"伞兵": { AX: 18, SU: 12, AP: 24 },
	"山地步兵": { AX: 8, SU: null, AP: 10 },
	"两栖步兵": { AX: null, SU: 6, AP: 12 },
	"卫戍": { AX: 2, SU: null, AP: 3 },
	"要塞": { AX: 15, SU: null, AP: 20 },
	"HQ": { AX: 20, SU: 20, AP: 20 },
	"SHQ": { AX: 20, SU: 20, AP: 20 },
	"THQ": { AX: 20, SU: 20, AP: 10 },
}
