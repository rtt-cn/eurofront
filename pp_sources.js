/* ../pp_sources.js — 产值数据（自动生成，请勿手改）
 * 由 辅助文件/generate_pp_sources.py 读取《城市产值与资源格.xlsx》生成。
 * src[hex] = { city, resource }：该格的城市产值与资源产值（皆 ≥0，全 0 不入表）。
 * 引擎侧（rules.js theoretical_pp）：己方控制且位于己方铁路网内的格才计产，
 * AX 资源产值翻倍，并叠加剧本基础产值。
 */
var pp_sources = (typeof module !== "undefined" && module.exports)
    ? (module.exports = {})
    : (typeof window !== "undefined" ? (window.pp_sources = {}) : {})

pp_sources.src = {
 "0429": {
  "city": 1,
  "resource": 0
 },
 "0532": {
  "city": 6,
  "resource": 0
 },
 "0836": {
  "city": 1,
  "resource": 0
 },
 "0838": {
  "city": 1,
  "resource": 0
 },
 "0841": {
  "city": 3,
  "resource": 0
 },
 "0844": {
  "city": 1,
  "resource": 0
 },
 "0646": {
  "city": 1,
  "resource": 0
 },
 "1047": {
  "city": 1,
  "resource": 1
 },
 "1037": {
  "city": 10,
  "resource": 0
 },
 "0829": {
  "city": 1,
  "resource": 0
 },
 "1126": {
  "city": 1,
  "resource": 0
 },
 "1231": {
  "city": 1,
  "resource": 0
 },
 "1334": {
  "city": 1,
  "resource": 0
 },
 "1237": {
  "city": 1,
  "resource": 0
 },
 "1538": {
  "city": 1,
  "resource": 0
 },
 "1443": {
  "city": 1,
  "resource": 0
 },
 "1345": {
  "city": 2,
  "resource": 0
 },
 "1842": {
  "city": 2,
  "resource": 0
 },
 "2039": {
  "city": 1,
  "resource": 0
 },
 "1937": {
  "city": 2,
  "resource": 1
 },
 "1736": {
  "city": 2,
  "resource": 0
 },
 "1935": {
  "city": 2,
  "resource": 0
 },
 "2036": {
  "city": 1,
  "resource": 0
 },
 "2132": {
  "city": 1,
  "resource": 0
 },
 "1632": {
  "city": 1,
  "resource": 0
 },
 "2543": {
  "city": 1,
  "resource": 0
 },
 "2647": {
  "city": 2,
  "resource": 10
 },
 "2933": {
  "city": 1,
  "resource": 0
 },
 "2730": {
  "city": 2,
  "resource": 0
 },
 "3027": {
  "city": 2,
  "resource": 0
 },
 "2527": {
  "city": 1,
  "resource": 0
 },
 "2225": {
  "city": 1,
  "resource": 0
 },
 "2329": {
  "city": 1,
  "resource": 0
 },
 "1924": {
  "city": 3,
  "resource": 0
 },
 "1625": {
  "city": 1,
  "resource": 0
 },
 "1426": {
  "city": 2,
  "resource": 0
 },
 "1124": {
  "city": 2,
  "resource": 0
 },
 "0425": {
  "city": 2,
  "resource": 0
 },
 "0320": {
  "city": 1,
  "resource": 0
 },
 "0920": {
  "city": 2,
  "resource": 0
 },
 "1121": {
  "city": 1,
  "resource": 0
 },
 "1019": {
  "city": 4,
  "resource": 0
 },
 "1018": {
  "city": 1,
  "resource": 0
 },
 "1219": {
  "city": 2,
  "resource": 1
 },
 "1218": {
  "city": 16,
  "resource": 2
 },
 "1317": {
  "city": 2,
  "resource": 0
 },
 "1318": {
  "city": 3,
  "resource": 0
 },
 "1320": {
  "city": 1,
  "resource": 0
 },
 "1321": {
  "city": 10,
  "resource": 0
 },
 "1421": {
  "city": 2,
  "resource": 0
 },
 "1423": {
  "city": 2,
  "resource": 0
 },
 "1420": {
  "city": 2,
  "resource": 0
 },
 "1521": {
  "city": 3,
  "resource": 0
 },
 "1620": {
  "city": 2,
  "resource": 0
 },
 "1618": {
  "city": 2,
  "resource": 0
 },
 "1823": {
  "city": 4,
  "resource": 0
 },
 "1719": {
  "city": 2,
  "resource": 0
 },
 "1818": {
  "city": 2,
  "resource": 0
 },
 "2021": {
  "city": 1,
  "resource": 0
 },
 "2018": {
  "city": 2,
  "resource": 0
 },
 "2017": {
  "city": 1,
  "resource": 0
 },
 "2116": {
  "city": 1,
  "resource": 0
 },
 "2419": {
  "city": 2,
  "resource": 0
 },
 "2621": {
  "city": 1,
  "resource": 0
 },
 "3017": {
  "city": 1,
  "resource": 0
 },
 "1116": {
  "city": 2,
  "resource": 0
 },
 "1115": {
  "city": 2,
  "resource": 0
 },
 "1216": {
  "city": 2,
  "resource": 0
 },
 "1314": {
  "city": 1,
  "resource": 1
 },
 "1616": {
  "city": 1,
  "resource": 0
 },
 "1514": {
  "city": 4,
  "resource": 0
 },
 "1914": {
  "city": 1,
  "resource": 0
 },
 "2306": {
  "city": 2,
  "resource": 0
 },
 "2411": {
  "city": 1,
  "resource": 0
 },
 "2301": {
  "city": 1,
  "resource": 0
 },
 "1111": {
  "city": 1,
  "resource": 0
 },
 "1013": {
  "city": 10,
  "resource": 0
 },
 "1011": {
  "city": 1,
  "resource": 0
 },
 "0911": {
  "city": 2,
  "resource": 0
 },
 "0811": {
  "city": 2,
  "resource": 0
 },
 "0812": {
  "city": 3,
  "resource": 0
 },
 "0511": {
  "city": 2,
  "resource": 0
 },
 "0512": {
  "city": 1,
  "resource": 0
 },
 "1847": {
  "city": 0,
  "resource": 1
 },
 "2339": {
  "city": 0,
  "resource": 1
 },
 "2444": {
  "city": 0,
  "resource": 2
 },
 "2035": {
  "city": 0,
  "resource": 1
 },
 "2229": {
  "city": 0,
  "resource": 4
 },
 "1923": {
  "city": 0,
  "resource": 1
 },
 "1524": {
  "city": 0,
  "resource": 1
 },
 "1516": {
  "city": 0,
  "resource": 1
 },
 "1517": {
  "city": 0,
  "resource": 1
 },
 "3342": {
  "city": 0,
  "resource": 2
 },
 "3645": {
  "city": 0,
  "resource": 6
 },
 "3744": {
  "city": 0,
  "resource": 2
 },
 "3131": {
  "city": 0,
  "resource": 1
 }
}
