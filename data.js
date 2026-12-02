const data = (typeof module !== "undefined" && module.exports) ?
	(module.exports = {}) :
	(window.data = {})

const _hexfull = (typeof module !== "undefined") ?
	require("./hex.js") :
	(window.hex || {})

data.cells = _hexfull.cells || {}
data.neighbors = _hexfull.neighbors || {}

const _hexname_map = {}
const _hexcities_map = {}
const _hexpp_map = {}
for (const _h in (_hexfull.cells || {})) {
	const _c = _hexfull.cells[_h]
	if (_c.name) _hexname_map[_h] = _c.name
	if (_c.city && _c.city.length) _hexcities_map[_h] = _c.city
	if (_c.pp) _hexpp_map[_h] = _c.pp
}
data.origin = _hexfull.origin
data.hex_w = _hexfull.hex_w
data.hex_h = _hexfull.hex_h
data.hex_r = _hexfull.hex_r
data.row_count = _hexfull.row_count
data.odd_row_cols = _hexfull.odd_row_cols
data.even_row_cols = _hexfull.even_row_cols
data.row_height = _hexfull.row_height
data.row_shift = _hexfull.row_shift

data.geography = {
	names: { terrain: _hexfull.terrainNames || [], nation: _hexfull.nationNames || [] },
	cells: _hexfull.cells || {},
	cities: _hexcities_map,
	controlRanges: _hexfull.controlRanges || {},
	seaEdges: _hexfull.seaEdges || [],
	edgeTerrains: _hexfull.edgeTerrains || { names: [], edges: {} },
	geoOf: _hexfull.geoOf,
	isLand: _hexfull.isLand,
	isSea: _hexfull.isSea,
	isCoastal: _hexfull.isCoastal,
}

data.hex_names = {
	names: _hexname_map,
	cities: _hexcities_map,
}

data.pp_sources = { src: _hexpp_map }

const _unitsdata = (typeof module !== "undefined") ?
	require("./units.js") :
	(window.units || {})
Object.assign(data, _unitsdata)

const _elimdata = (typeof module !== "undefined") ?
	require("./eliminated.js") :
	(window.eliminated || {})
data.eliminated = _elimdata

const _paneldat = (typeof module !== "undefined") ?
	require("./panel_cells.js") :
	(window.panel_cells || {})
data.panel_cells = _paneldat
data.panel_cells_by_name = Object.fromEntries(
	Object.values(_paneldat).map(c => [c.name, c]))

const _markersdata = (typeof module !== "undefined") ?
	require("./markers.js") :
	(window.markers || {})
data.markers = _markersdata.markers || []

data.nations_by_code = Object.fromEntries(
	(data.nations || []).map(n => [n.code, n]))

data.map = "Map.webp"
data.map_width = 7826
data.map_height = 5226

data.roles = [ "Axis Powers", "Allied Powers", "Soviet Union" ]