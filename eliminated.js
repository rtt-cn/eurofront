var eliminated = (typeof module !== "undefined" && module.exports)
	? (module.exports = {})
	: (typeof window !== "undefined" ? (window.eliminated = {}) : {})

eliminated.maxPerCell = 10

eliminated.ap = null

eliminated.rules = [

	{ side: "SU", cell: "SU阵亡格1", kind: "HQ",  desc: "苏联 HQ/THQ/SHQ" },
	{ side: "SU", cell: "SU阵亡格9", kind: "name", name: ["罗马尼亚集团军", "保加利亚集团军", "匈牙利集团军"],
		desc: "SU 罗马尼亚/保加利亚/匈牙利集团军" },
	{ side: "SU", cell: "SU阵亡格2", kind: "步兵", v: 4, desc: "苏联最大兵力为4的步兵" },
	{ side: "SU", cell: "SU阵亡格3", kind: "步兵", v: 3, overflowTo: "SU阵亡格4",
		desc: "苏联最大兵力为3的步兵（超10转SU阵亡格4）" },
	{ side: "SU", cell: "SU阵亡格5", kind: "type", types: ["骑兵", "山地步兵", "两栖步兵", "伞兵"],
		desc: "苏联骑兵/山地步兵/两栖步兵/伞兵" },
	{ side: "SU", cell: "SU阵亡格6", kind: "type", types: ["突击"], desc: "苏联突击" },
	{ side: "SU", cell: "SU阵亡格7", kind: "type", types: ["机步"], desc: "苏联机步" },
	{ side: "SU", cell: "SU阵亡格8", kind: "type", types: ["装甲"], desc: "苏联装甲/坦克" },

	{ side: "GE", cell: "AX阵亡格1", kind: "HQ", desc: "德国 HQ/THQ/SHQ" },
	{ side: "GE", cell: "AX阵亡格10", kind: "ss", desc: "德国 SS（任意兵种）" },
	{ side: "GE", cell: "AX阵亡格2", kind: "步兵", v: 4, overflowTo: "AX阵亡格3",
		desc: "德国最大兵力为4的步兵（超10转AX阵亡格3）" },
	{ side: "GE", cell: "AX阵亡格4", kind: "步兵", v: 3, overflowTo: "AX阵亡格5",
		desc: "德国最大兵力为3的步兵（超10转AX阵亡格5）" },
	{ side: "GE", cell: "AX阵亡格6", kind: "type", types: ["骑兵", "山地步兵", "伞兵"],
		desc: "德国骑兵/山地步兵/伞兵（非SS）" },
	{ side: "GE", cell: "AX阵亡格7", kind: "type", types: ["机步"], desc: "德国机步（非SS）" },
	{ side: "GE", cell: "AX阵亡格8", kind: "type", types: ["装甲"], overflowTo: "AX阵亡格9",
		desc: "德国装甲（非SS，超10转AX阵亡格9）" },
	{ side: "GE", cell: "AX阵亡格11", kind: "type", types: ["卫戍"], desc: "德国卫戍" },
	{ side: "GE", cell: "AX阵亡格12", kind: "type", types: ["要塞"], desc: "德国要塞" },

	{ side: "AX", cell: "AX阵亡格13", kind: "any", desc: "AX 非德国任意单位" },

	{ side: "AP", cell: "AP阵亡格1", kind: "HQ", desc: "盟军 HQ/THQ/SHQ" },
	{ side: "AP", cell: "AP阵亡格2", kind: "步兵", v: 4, desc: "盟军最大兵力为4的步兵" },
	{ side: "AP", cell: "AP阵亡格3", kind: "步兵", v: 3, desc: "盟军最大兵力为3的步兵" },
	{ side: "AP", cell: "AP阵亡格4", kind: "步兵", v: 2, desc: "盟军最大兵力为2的步兵" },
	{ side: "AP", cell: "AP阵亡格5", kind: "步兵", v: 1, desc: "盟军最大兵力为1的步兵" },
	{ side: "AP", cell: "AP阵亡格6", kind: "type", types: ["装甲"], desc: "盟军装甲" },
	{ side: "AP", cell: "AP阵亡格7", kind: "type", types: ["机步"], desc: "盟军机步" },
	{ side: "AP", cell: "AP阵亡格8", kind: "type", types: ["骑兵", "山地步兵", "两栖步兵", "伞兵"],
		desc: "盟军骑兵/山地/两栖/伞兵" },
	{ side: "AP", cell: "AP阵亡格9", kind: "type", types: ["卫戍", "要塞"], desc: "盟军卫戍/要塞" },
	{ side: "AP", cell: "AP阵亡格10", kind: "any", desc: "盟军其他单位" },
]

eliminated.findFor = function (unit, sideOf) {
	const side = sideOf ?
		(sideOf(unit.nation) === "SU" || unit.nation === "SU" ? "SU"
			: sideOf(unit.nation) === "AX" ? (unit.nation === "GE" ? "GE" : "AX")
			: sideOf(unit.nation) === "AP" ? "AP"
			: null)
		: (unit.nation === "SU" ? "SU"
			: unit.nation === "GE" ? "GE"
			: null)
	if (!side)
		return null
	for (const r of eliminated.rules) {
		if (r.side !== side)
			continue
		let hit = false
		if (r.kind === "HQ")
			hit = ["HQ", "THQ", "SHQ"].includes(unit.type)
		else if (r.kind === "ss")
			hit = /SS/.test(unit.name)
		else if (r.kind === "步兵")
			hit = unit.type === "步兵" && unit.level_max === r.v
		else if (r.kind === "type")
			hit = r.types.includes(unit.type)
		else if (r.kind === "name")
			hit = r.name.some(s => unit.name.includes(s))
		else if (r.kind === "any")
			hit = true
		if (hit)
			return r.overflowTo ?
				{ cell: r.cell, overflowTo: r.overflowTo } :
				{ cell: r.cell, overflowTo: null }
	}
	return null
}