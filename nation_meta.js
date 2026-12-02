var nation_meta = (typeof module !== "undefined" && module.exports)
? (module.exports = {})
: (typeof window !== "undefined" ? (window.nation_meta = {}) : {})

nation_meta.list = [
 {
  "code": "BE",
  "name": "比利时",
  "side": "AP",
  "type": "小国"
 },
 {
  "code": "BR",
  "name": "英国",
  "side": "AP",
  "type": "主要国家"
 },
 {
  "code": "BU",
  "name": "保加利亚",
  "side": "AX",
  "type": "小国"
 },
 {
  "code": "DE",
  "name": "丹麦",
  "side": "AP",
  "type": "小国"
 },
 {
  "code": "ER",
  "name": "爱尔兰",
  "side": "AP",
  "type": "小国"
 },
 {
  "code": "FF",
  "name": "自由法国",
  "side": "AP",
  "type": "小国"
 },
 {
  "code": "FI",
  "name": "芬兰",
  "side": "AX",
  "type": "小国"
 },
 {
  "code": "FR",
  "name": "法国",
  "side": "AP",
  "type": "大国"
 },
 {
  "code": "GE",
  "name": "德国",
  "side": "AX",
  "type": "主要国家"
 },
 {
  "code": "GR",
  "name": "希腊",
  "side": "AP",
  "type": "小国"
 },
 {
  "code": "HU",
  "name": "匈牙利",
  "side": "AX",
  "type": "小国"
 },
 {
  "code": "IR",
  "name": "伊拉克",
  "side": "AX",
  "type": "小国"
 },
 {
  "code": "IT",
  "name": "意大利",
  "side": "AX",
  "type": "大国"
 },
 {
  "code": "NE",
  "name": "荷兰",
  "side": "AP",
  "type": "小国"
 },
 {
  "code": "NW",
  "name": "挪威",
  "side": "AP",
  "type": "小国"
 },
 {
  "code": "PE",
  "name": "波斯",
  "side": "AX",
  "type": "小国"
 },
 {
  "code": "PL",
  "name": "巴勒斯坦",
  "side": "AX",
  "type": "小国"
 },
 {
  "code": "PO",
  "name": "波兰",
  "side": "AP",
  "type": "小国"
 },
 {
  "code": "PT",
  "name": "葡萄牙",
  "side": "AX",
  "type": "小国"
 },
 {
  "code": "RO",
  "name": "罗马尼亚",
  "side": "AX",
  "type": "小国"
 },
 {
  "code": "SP",
  "name": "西班牙",
  "side": "AX",
  "type": "小国"
 },
 {
  "code": "SU",
  "name": "苏联",
  "side": "SU",
  "type": "主要国家"
 },
 {
  "code": "SW",
  "name": "瑞典",
  "side": "AX",
  "type": "小国"
 },
 {
  "code": "SY",
  "name": "叙利亚",
  "side": "AX",
  "type": "小国"
 },
 {
  "code": "SZ",
  "name": "瑞士",
  "side": "AP",
  "type": "小国"
 },
 {
  "code": "TU",
  "name": "土耳其",
  "side": "AX",
  "type": "小国"
 },
 {
  "code": "US",
  "name": "美国",
  "side": "AP",
  "type": "主要国家"
 },
 {
  "code": "VF",
  "name": "维希法国",
  "side": "AX",
  "type": "小国"
 },
 {
  "code": "YU",
  "name": "南斯拉夫",
  "side": "AP",
  "type": "小国"
 }
]
nation_meta.byCode = Object.fromEntries(nation_meta.list.map(n => [ n.code, n ]))
