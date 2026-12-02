var sea_areas = (typeof module !== "undefined" && module.exports)
	? (module.exports = {})
	: (typeof window !== "undefined" ? (window.sea_areas = {}) : {})

/* EuroFront 15.1 SEA AREAS（英文原名 + 中文名；按 Sea Basin 分组）。
 * id 使用稳定 ASCII slug，供区域编辑器和后续海权规则引用。 */
sea_areas.basins = [
	{
		id: "atlantic", name: "大西洋海区", en: "ATLANTIC BASIN",
		seas: [
			{ id: "atlantic_ocean", name: "大西洋", en: "Atlantic Ocean" },
			{ id: "north_atlantic", name: "北大西洋", en: "North Atlantic" },
			{ id: "north_sea", name: "北海", en: "North Sea" },
			{ id: "english_channel", name: "英吉利海峡", en: "English Channel" },
			{ id: "irish_sea", name: "爱尔兰海", en: "Irish Sea" },
			{ id: "bay_of_biscay", name: "比斯开湾", en: "Bay of Biscay" },
			{ id: "norwegian_leads", name: "挪威水道", en: "Norwegian Leads" },
			{ id: "norwegian_sea", name: "挪威海", en: "Norwegian Sea" },
			{ id: "nordkapp_sea", name: "北角海", en: "Nordkapp Sea" },
		],
	},
	{
		id: "arctic", name: "北极海区", en: "ARCTIC BASIN",
		seas: [
			{ id: "barents_sea", name: "巴伦支海", en: "Barents Sea" },
			{ id: "white_sea", name: "白海", en: "White Sea" },
			{ id: "arctic_ocean", name: "北冰洋", en: "Arctic Ocean" },
		],
	},
	{
		id: "west_baltic", name: "西波罗的海海区", en: "W. BALTIC BASIN",
		seas: [
			{ id: "skagerrak", name: "斯卡格拉克海峡", en: "Skagerrak" },
			{ id: "western_baltic", name: "西波罗的海", en: "Western Baltic Sea" },
		],
	},
	{
		id: "east_baltic", name: "东波罗的海海区", en: "E. BALTIC BASIN",
		seas: [
			{ id: "baltic_sea", name: "波罗的海", en: "Baltic Sea" },
			{ id: "gulf_of_riga", name: "里加湾", en: "Gulf of Riga" },
			{ id: "gulf_of_finland", name: "芬兰湾", en: "Gulf of Finland" },
			{ id: "gulf_of_bothnia", name: "波的尼亚湾", en: "Gulf of Bothnia" },
		],
	},
	{
		id: "mediterranean", name: "地中海海区", en: "MEDITERRANEAN BASIN",
		seas: [
			{ id: "alboran_sea", name: "阿尔沃兰海", en: "Alboran Sea" },
			{ id: "western_med", name: "西地中海", en: "Western Med." },
			{ id: "gulf_of_lyon", name: "利翁湾", en: "Gulf of Lyon" },
			{ id: "ligurian_sea", name: "利古里亚海", en: "Ligurian Sea" },
			{ id: "tyrrhenian_sea", name: "第勒尼安海", en: "Tyrrhenian Sea" },
			{ id: "central_med", name: "中地中海", en: "Central Med" },
			{ id: "ionian_sea", name: "爱奥尼亚海", en: "Ionian Sea" },
			{ id: "adriatic_sea", name: "亚得里亚海", en: "Adriatic Sea" },
			{ id: "aegean_sea", name: "爱琴海", en: "Aegean Sea" },
			{ id: "eastern_med", name: "东地中海", en: "Eastern Med" },
			{ id: "red_sea", name: "红海", en: "Red Sea" },
			{ id: "persian_gulf", name: "波斯湾", en: "Persian Gulf" },
			{ id: "indian_ocean", name: "印度洋", en: "Indian Ocean" },
		],
	},
	{
		id: "black_sea", name: "黑海海区", en: "BLACK SEA BASIN",
		seas: [
			{ id: "sea_of_marmara", name: "马尔马拉海", en: "Sea of Marmara" },
			{ id: "western_black_sea", name: "西黑海", en: "Western Black Sea" },
			{ id: "eastern_black_sea", name: "东黑海", en: "Eastern Black Sea" },
			{ id: "sea_of_azov", name: "亚速海", en: "Sea of Azov" },
			{ id: "north_caspian", name: "北里海", en: "North Caspian Sea" },
			{ id: "south_caspian", name: "南里海", en: "South Caspian Sea" },
		],
	},
]

sea_areas.list = sea_areas.basins.flatMap(b =>
	b.seas.map(s => ({ ...s, basin: b.id, basinName: b.name, basinEn: b.en })))
sea_areas.byId = Object.fromEntries(sea_areas.list.map(s => [ s.id, s ]))
sea_areas.label = id => {
	const s = sea_areas.byId[id]
	return s ? (s.name + "（" + s.en + "）") : id
}
