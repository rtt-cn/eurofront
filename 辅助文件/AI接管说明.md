# EuroFront《欧洲前线》模组 — AI 接管说明（2026-10-09 重写）

> **2026-10-21 更新**：新增「1939–1945 全战役」剧本（`scenarios/grand_1939.js`），
> 三阵营/全图控制/三席回合已接通；确定性随机数；战斗层已去掉二元守方假设。
> 全战役的规则差距、1939 初设口径与分阶段路线见 `辅助文件/新剧本实施蓝图.md`
> 与 `辅助文件/1939_setup_notes.md`。本文以下内容仍以东线两剧本为准。

> 本文档是 EuroFront 模组（RTT 网页游戏）的**唯一权威交接文档**，写给后续接手的 AI 或人。
> 与代码不一致时以代码为准，并回写本文档。
>
> 全文分两部分：
> - **第一部分（精简）**：RTT 网页游戏的**整体架构**——模组代码要满足哪些契约，
>   才能在 RTT 服务器上跑起来、在浏览器里显示出来、能点击操作。
> - **第二部分（主部分）**：本游戏的**规则书**——以游戏流程为骨架，一步步说明游戏
>   如何运行：每一步之后轮到谁、玩家做什么（发出的指令是什么）、服务器用什么函数
>   处理、参数是什么、代码在哪、之后推进到哪一步。
>
> 第二部分严格对齐用户提供的权威流程文档 `辅助文件/完整回合流程说明.txt`
> （9 大环节 + 环节内编号步骤）。今后改规则请说「改第 N 环节第 M 步」，按下表定位。

---

# 第一部分　RTT 架构：如何写游戏代码使其适配 RTT

## 1.1 总体：一半在服务器，一半在浏览器

一个 RTT 游戏模组 = 一个文件夹 `public/<title_id>/`（本例 `public/EuroFront`），其中
含两半代码，**通过一个 view 对象通信**：

| 半边 | 文件 | 运行位置 | 职责 |
|------|------|----------|------|
| 规则 rules | `rules.js` | 服务器 | 保存全部状态 state；执行玩家动作 action()；生成视图 view() |
| 客户端 client | `play.js` + `play.css` + `play.html` | 玩家浏览器 | 把 view 渲染成棋盘；把点击翻译成动作消息发回服务器 |

```
 服务器 rules.js                      浏览器 play.js
 ┌──────────────┐ view()            ┌──────────────────┬─────────┐
 │  state 完整状态│ ─── view ───────▶ │ on_update()      │ 渲染棋盘 │
 │  action()    │ ◀── 动作消息 ───── │ send_action(v,n) │ 点击翻译 │
 └──────────────┘  [verb, noun]     └──────────────────┴─────────┘
```

- **state**：服务器持有完整状态（含对手不可见的隐藏信息），是**可 JSON 序列化的普通对象**
  （不能有函数/循环引用——服务器要 `JSON.stringify` 做快照与回放，server.js:4125）。
- **view**：同一份 state 对每个玩家生成不同的「可见子集」（隐藏单位标记 hidden）。
- 客户端**不做任何规则判断**，只做两件事：把 view 画出来、把可点的东西编号成动作发走。

## 1.2 服务器端契约：rules.js 必须导出哪些函数

服务器在 `server.js` 中按以下方式使用模组（行号均为 d:\rtt-server\server.js）：

- 自动发现：扫描数据库 `titles`，对每个标题尝试 `require("public/{title_id}/rules.js")`（L1557-1579）。
- 热重载：`fs.watchFile` 监视 rules.js 及其依赖，改动即重新加载并刷新对局（L1530-1553）。
- 建局：`RULES[title_id].setup(seed, game.scenario, options)`（L2405-2428）。
- 视图：`RULES[title_id].view(state, socket.role, false)`（L4079-4101），并把
  `view.log / view.prompt / view.actions` 序列化发给客户端（**view.actions 会被服务器缓存，
  用于校验后续动作**）。
- 动作：校验客户端发的 verb/noun 在 view.actions 允许范围内后，调用
  `RULES[title_id].action(state, role, action, args)`（L4212-4255）。
- 结束：`state.active` 为空时服务器判定游戏结束，调用 `finish()`（L4313-4325）。
- 兜底：`roles / scenarios / view` 缺失时服务器提供默认值（L1513-1528）。

rules.js 必须实现的导出（签名固定）：

```js
exports.scenarios          // 剧本选项数组，如 [ "东线（1942年6月）" ]
exports.roles = function (scenario) { … }        // 座位数组，或 (scenario, options)=>数组
exports.setup = function (seed, scenario, options) { return state }   // 开局状态
exports.static_view = function (game) { return {} }   // 整局不变的数据（可选）
exports.view = function (state, current) { return out }  // 该玩家可见的子集
exports.action = function (state, current, verb, arg) { …; return state }  // 就地改 state
exports.finish = function (state, result, message) { …; return state }     // 结束态
```

**view 对象的三样必需属性**（框架约定）：

| 属性 | 类型 | 含义 |
|------|------|------|
| `view.log` | string[] | 日志行（框架喂给 on_log，重连时全量重放） |
| `view.prompt` | string | 顶部提示语（如「请等待苏联进行移动」） |
| `view.actions` | object 或 null | 动作表 `{ verb: [noun,…] }`；**非行动方必须为 null**（只读等待） |

除三样外 view 可带任意自定字段（EuroFront 放了几十项：units、control、engagements、
markers、command_range…）。

**动作语义约定**：`verb` 是动作名，`arg` 是参数——**选中/操作类 arg 是单位 id**；
**放置/移动类 arg 是格子号**；「确认/结束」类无参。非法动作一律 `throw new Error(...)`。

## 1.3 客户端契约：play.html 与 play.js

`play.html` 必须按固定骨架引入通用客户端 `/common/client.js`，再引入本模组 `play.js`：

```html
<link rel="stylesheet" href="/common/client.css">
<link rel="stylesheet" href="play.css">
<script defer src="/common/client.js"></script>
<script defer src="play.js"></script>
<main data-min-zoom="0.5" data-max-zoom="2.0">…游戏区域…</main>
```

play.js 必须实现的钩子（名字固定，不能改名）：

| 函数 | 被调用时机 | 职责 |
|------|-----------|------|
| `on_init(scenario, options, static_view)` | 连接成功、拿到静态数据 | 建场景：画地图、建算子素材、初始化容器 |
| `on_update()` | 每次 view 更新后 | 按 view 重绘棋盘、按钮、高亮（框架已先更新 prompt 与 log） |
| `on_log(text, ix)` | 每行日志 | 自定义日志行样式（返回 DOM 元素，可选） |
| `on_prompt(text)` | 每次 view 更新 | 自定义提示栏（可选） |
| `on_reply(what, response)` | send_query 应答到达 | 处理查询（可选） |

通用客户端（client.js）提供给模组的全局量/函数：

- `player`：本窗口扮演的角色名（如 "Axis Powers"）。
- `view`：服务器下发的当前视图。
- `send_action(verb, noun)`：发动作。**咽喉校验（client.js:1006）：必须
  `view.actions[verb]` 是数组且 `includes(noun)`，否则静默失败返回 false。**
  本模组历史上多个「点击无反应」bug 都源于键名不一致（见 §2 排错表）。
- `action_button(verb, label)` / `action_button_with_argument(verb, noun, label)`：
  顶栏按钮（仅当动作合法时显示）。
- `confirm_send_action(verb, noun, msg)`：发动作前弹确认框。
- `send_query(what)`：向规则层发查询，应答回调到 `on_reply`。

## 1.4 状态机与数据

- **状态机**：不用框架的 P 状态表，自己在 `state.phase` 字符串字段上做阶段机。
  `exports.action` 是一台大分派器（按 verb 进分支，分支内再按 phase 细分）；
  phase 推进 = 在动作里改 `state.phase`。**行动权 = `state.active`**：只有
  `state.active === current` 的玩家拿到非空 actions。
- **随机**：切勿用 `Math.random()`。战斗结算等随机必须由种子派生（state 里保存种子
  状态），保证对局可回放（server.js 会对 state 做快照）。
- **结束**：把 `state.active` 置空（而非只改自定义标记）——服务器以此判定结束并广播
  `finished`，客户端显示 replay/rematch。
- **数据文件**：`rules.js` 顶部 `require("./data.js")` 等数据模块；`data.js` 聚合
  hex.js（格子唯一权威，手写）、units.js、Scenary(east).js（东线剧本算子部署 + 剧本初始设置
  east.config）、panel_cells.js、
  markers.js、eliminated.js 等。**改格子属性 = 改 hex.js**（每格一行，按 id 定位），
  不要重新运行生成脚本（输入已删除）。

---

# 第二部分　规则书：EuroFront 一局游戏如何一步步运行

> 全部函数都在 `public/EuroFront/rules.js`（约 7000 行）；视图/按钮渲染在 `play.js`。
> 行号仅供参考定位，会随代码漂移。**每个关键位置在代码里都写了中文注释
> 「需求第N环节第M步」**——`grep -n "需求第" rules.js` 可直接列出全部环节步骤锚点。

## 2.0 全局速览

### 2.0.1 座位与阵营码

```js
function scenario_roles(scenario) {          // 东线两座；其余剧本三座（AP 未上场）
    return [ "Axis Powers", "Soviet Union" ]
}
const SIDE_OF_ROLE = { "Axis Powers":"AX", "Allied Powers":"AP", "Soviet Union":"SU" }
```

代码内部**以侧码 AX/SU 运算**，只在提示文字与座位比较时用角色名。常用助手：

| 函数 | 作用 |
|------|------|
| `action_side(state)` | 当前行动方侧码 = SIDE_OF_ROLE[state.active] |
| `side_of_unit(u)` | 由单位国籍得侧码 |
| `side_name_of_seat(seat)` | 角色名 → 侧码（seat 为 null 时返回 null，勿拼提示语） |
| `side_label(side)` | 侧码 → 「轴心国」/「苏联」 |
| `hex_name(h)` | 4 位格号 → 中文地名 |

### 2.0.2 回合概念（重构后，2026-10-09）

- **大回合（grand turn）= 半个月**：由 `state.date_idx` 标识。0=「1942年6月上半月」、
  1=「6月下半月」、2=「7月上半月」……（`date_label()`）。
- **行动回合（player turn）= 一方的一整轮**：由 `state.turn_side` 标识。一个行动回合内
  依次走完：指挥 → 移动 → HQ移动 → 战斗 → 〔闪电战〕 → 补给。
- 一个大回合通常含**两个行动回合**，**先后由天气决定**（需求第4环节第2步）：
  干燥/泥泞 → 先 AX 再 SU；降雪 → 先 SU 再 AX。轮转发生在补给阶段结束处
  （`finish_supply` 四分支，需求第9环节第8步，2026-10-09 起**自动轮转**，无
  「结束补给阶段」按钮）。后一方补给结束 = 大回合结束，
  `date_idx+1` 进入下一大回合。`state.monthly_acted`（每半月重置）守卫同半月内
  每方至多行动一次。

> `state.active`（当前阶段行动方）与 `state.turn_side`（本行动回合拥有者）要区分：
> 战斗中「防御方承受损失」小节会把 active 临时交给对手，但 turn_side 不变。

### 2.0.3 state.phase 全部取值与阶段入口

| phase | 中文 | 进入方式（函数） |
|-------|------|------------------|
| `setup` | 初设阶段 | `setup()` 初始值 |
| `production` | 生产阶段 | `begin_grand_turn`（上半月且非首月） |
| `command` | 指挥阶段 | `enter_command_phase` |
| `movement` | 移动阶段 | `confirm_command` |
| `hq_move` | HQ/SHQ 移动小节 | `finish_unit_move` |
| `combat` | 战斗阶段 | `enter_combat_phase`（公共入口，end_move/D3 共用） |
| `blitz_move` | 闪电战移动阶段 | `end_combat_phase`（闪电战HQ分叉） |
| `blitz_hq_move` | 闪电战 HQ 移动 | `finish_unit_move`（blitz 分支） |
| `blitz_battle` | 闪电战战斗阶段 | `end_blitz_move` |
| `supply` | 补给阶段 | `enter_supply_phase` |
| `game_over` | 结束 | `exports.finish` |

战斗阶段内部子阶段 `state.combat_stage` ∈ { `declare` 宣告 / `air` 分配空袭 / `settle` 结算 }。
`in_combat_phase(state)` 判定 phase 是否为 combat 或 blitz_battle。

### 2.0.4 state 关键字段

| 字段 | 用途 |
|------|------|
| `phase` / `active` / `turn_side` | 阶段 / 当前操作方 / 本行动回合拥有者 |
| `date_idx` / `turn` | 大回合序号 / 行动回合计数 |
| `weather` / `monthly_acted` / `air_power` | 天气 / 本半月已行动方 / 空袭火力配置 {AX:"DF",SU:"SF"} |
| `units` | `[{ id, grid, level, … }]`，grid 为 4 位地图格号或面板格 id |
| `log` / `undo` | 日志数组 / 撤回快照栈 |
| `control` | 格子控制权 hex→"AX"/"SU"/"争议" |
| `hq_orders` / `revealed` | HQ 命令记录 / 揭示单位 |
| `battles` / `combat_hexes` / `combat_stage` | 战斗/突击标记 / 交战格列表 / 战斗子阶段 |
| `resolving` | 当前结算中的一场战斗（resolve_battle 设） |
| `out_of_supply` / `supply_choice` | 断补标记 / 要塞格半断补待选 |
| `unrestorable` | 生产阶段记录「无法补员」单位（D4，生产结束清理） |
| `pp` / `restored` / `rebuilt_at` / `reinf_sel` | 产值 / 已恢复 / 各格重建计费 / 增援选中 |
| `v_elim` / `v_eliminated` / `ss_restored` | 自愿消灭模式 / 被自愿消灭 / SS 配额 |

## 2.1 环节对照表（《完整回合流程说明.txt》 × 代码）

| 环节 | 需求步骤 | 代码入口 / 关键函数 | 出口 |
|------|----------|---------------------|------|
| 1 游戏开始 | 1 剧本日志 2 初始回合/产值/空袭火力/控制权（读 `east.config`） 3 初设日志 4 AX初设 5 SU初设 6 回合开始 | `exports.setup`（DATE_START/BASE_PP/air_power/control 均取 east.config） | `end_setup`×2 → `begin_grand_turn` |
| 2 回合开始 | 1 回合名日志 2 上半月(非首月)→生产，否则→天气 | `begin_grand_turn`（.h1 标题 + is_top_half 分叉） | 生产 / 天气判定 |
| 3 生产阶段 | 1 控制权 2 无法补员检测 2' AX生产 3' SU生产 4 清理→天气 | `detect_unrestorable` → `restore_unit`/`rebuild_unit`/`deploy_reinforce`/`v_elim` → `finish_production` | `finish_production`×2 → 天气 |
| 4 天气判定 | 1 判天气 2 干燥→AX/降雪→SU 3 「X行动回合」日志 4 进指挥 | `weather_label`（唯一占位点）/ `enter_weather_phase` / `weather_first_role` | `enter_command_phase` |
| 5 指挥阶段 | 1 控制权 2 日志 3 激活HQ 4 进移动 | `enter_command_phase` → `activate_hq`/`blitz_hq`/`move`/`stop` → `confirm_command` | 移动阶段 |
| 6 移动阶段 | 1 控制权 2 日志 3 无活跃HQ→跳7 4 单位移动 5 HQ移动 6 追击 7 移动日志→战斗 | `confirm_command`（D3）→ `select_unit`/`move`/`finish_unit_move` → `end_move`（resolve_pursuit） | `enter_combat_phase` |
| 7 战斗阶段 | 1~11（见 §2.7） | `enter_combat_phase` → `declare_battle`/`confirm_battle`/`select_air`/`confirm_air`/`resolve_battle`…`finish_battle` → `end_combat_phase` | 闪电移动 或 补给 |
| 8 闪电移动→闪电战斗 | 移动小节→追击→清战略运输→战斗→停HQ→补给 | `end_combat_phase`（blitz分叉）→ `finish_unit_move`(blitz)/`end_blitz_move` → `end_blitz_phase` | 补给阶段 |
| 9 补给阶段 | 1 控制权/清运输 2~4 断补 5 半断补选择 6 清标签 7 断补日志 8 四分支 | `enter_supply_phase`（resolve_supply）→ `supply_mark`/`confirm_supply` → `finish_supply`（自动轮转） | 转对方 或 下一大回合 |

---

# 9 大环节逐环节详解

## 环节1　游戏开始（`setup` → `end_setup`×2）

- **步骤1 自动**：输出剧本名称日志（setup 初始化日志）。
- **步骤2 自动**：设置初始信息——全部从剧本信息文件 `east.config` 读取
  （rules.js 只描述「设置什么」，不写死数值）：开局日期（`startDate`，idx 0 =
  1942年6月上半月；`state.date_idx=0`）、基础产值 `BASE_PP`（`basePP`，AX 40/SU 12）、
  空袭火力 `air_power`（`airPower`，AX DF/SU SF）、开局 PP `INITIAL_PP`（`initialPP`，
  AX 80/SU 56）；初始控制权 `state.control` 按 `controlRanges` 声明的两侧范围
  （hex.js `geography.controlRanges`）赋值。
- **步骤3 自动**：输出初设阶段日志行。
- **步骤4/5（AX / SU 初设小节）**：玩家把己方单位在己方前线格内布置，并可增减兵力
  （兵力从初设池取还）。玩家指令：

  | verb | arg | 作用 | 服务器位置 |
  |------|-----|------|-----------|
  | `select_unit` | 单位 id | 选中/取消己方单位 | rules.js:2871 附近 |
  | `move` | 目标格 | 把选中单位移到相邻合法格 | rules.js:3036 附近 |
  | `reduce_level` / `increase_level` | — | 兵力 −1 / +1，返还/消耗初设池 | rules.js:3085 |
  | `end_setup` | — | 结束本方初设 | rules.js:3644-3678 |
  | `undo` | — | 撤回（回到最近一次选中前） | rules.js:5484 |

  `end_setup` 内部先跑 `setup_status(state, side)` 校验四件事——**任一不满足即抛错
  「初设尚未完成：…」**：①本侧特殊增援（AX=315 / SU=201）若仍留在待部署增援格 → 不阻断
  （2026-10-11 用户定义：可留在待部署格，后续生产/初设阶段随时部署；
  不构成完成初设的条件）；②每个本方前线格有单位；③无超堆叠；
  ④兵力池已用尽。AX 完成初设把 active 交给 SU；**SU 完成初设才是真正开局**：
  `state.turn++`、`date_idx=0`、`begin_grand_turn(state)`，并揭示开局交战格 0533
  中的苏联单位（OPENING_ENGAGEMENTS，AX 为原始守方）。

## 环节2　回合开始（`begin_grand_turn`）

- **步骤1 自动**：写 `.h1 ` 日期标题行（如「1942年6月上半月」）。
- **步骤2 自动**：`state.turn_side = weather_first_role(state)`（先手随天气）并清空
  `monthly_acted`；然后分流：**上半月（偶数 date_idx）→ 生产阶段**（首月即 date_idx=0
  时明确记录「>第1个月跳过生产阶段」并直接天气+指挥）；**下半月 → 直接天气判定 → 指挥**。

## 环节3　生产阶段（仅上半月且非首月，`phase="production"`）

- **步骤1 自动**：`update_control(state)` 重算控制权。
- **步骤2 自动**：`detect_unrestorable(state)` —— 检查双方在场所有单位能否追溯补给源，
  不能者记入 `state.unrestorable`（仅记录；恢复/重建资格规则仍以现有为准）。
- **AX 生产小节（玩家行动）**，玩家可做五类事：

  | verb | arg | 作用 |
  |------|-----|------|
  | `restore_unit` | 单位 id | 绿框单位 +1 兵力、扣 PP、标记已恢复（每单位每阶段限 1 次） |
  | `select_rebuild` → `rebuild_unit` | 阵亡区id → 目标格 | 重建阵亡单位（最小兵力放回合法格，扣 PP） |
  | `select_reinforce` → `deploy_reinforce` | 增援id → 目标格 | 部署本月增援（免费） |
  | `v_elim` → `eliminate_unit` | — → 单位 id | 进入/退出自愿消灭模式并送走单位 |
  | `finish_production` | — | 结束本方生产小节 |

  PP 逻辑：`finish_production` 时记「>X使用了N点PP」（理论产值 − 剩余），PP 重置回
  理论产值；本月未部署的增援留在待部署增援格，后续生产/初设阶段可随时部署（`pending_reinforcements`）。
- **AX 完成 → SU 生产小节**（active 换 SU，undo 截断，重建计费与恢复记录跨小节保留）；
- **SU 完成（步骤4 自动）**：`state.unrestorable = {}`（清理无法补员标签）→
  `enter_weather_phase` → `enter_command_phase(state, weather_first_role(state))`。

## 环节4　天气判定（自动，无玩家操作）

- **步骤1 自动**：`weather_label(state)` 判定天气并写「天气判定：X」日志。
  **当前为占位恒「干燥」**——日后提供季节/随机规则表时**只替换这个函数**，
  其余骨架（先手映射、补给四分支）无需改动。
- **步骤2/3 自动**：`weather_first_role` 映射行动方（干燥/泥泞→AX，降雪→SU），
  `enter_command_phase` 写标题「X行动回合」（类 POG 的 .h3 色条：AX 浅蓝、SU 红）。
- **步骤4 自动**：进入指挥阶段。

## 环节5　指挥阶段（`phase="command"`）

- **步骤1 自动**：`enter_command_phase` 内 `update_control`、重置各单位 cmd_moved、
  记录指挥开始超堆叠豁免快照、清空 undo（回合边界）。
- **步骤2 自动**：日志「指挥阶段」。
- **步骤3（玩家行动）激活 HQ**：对己方地图上的 HQ/SHQ 下达命令：

  | verb | arg | 作用 |
  |------|-----|------|
  | `activate_hq` | HQ id | 常规激活：揭示、记 hq_orders、投射指挥范围、自动进入部署一格会话 |
  | `blitz_hq` | HQ id | 闪电战激活（兵力须 ≥1；SHQ 无此选项） |
  | `move` | 目标格 | 部署：刚激活的 HQ 移动一格 |
  | `stop` | — | 「不部署」，结束该 HQ 的部署会话 |
  | `confirm_command` | — | 结束指挥阶段 → 移动阶段 |
  | `undo` | — | 按 HQ 会话逐条撤回 |

  指挥官单位类型：`HQ` 常规、`SHQ`（可激活但无闪电战、不投射指挥范围）、`THQ`（不参与东线指挥）。
  激活/闪电战会把该 HQ 锁死（移动阶段不能选中移动）；命令标记为「激活X / 闪电战X」。

- **步骤4 自动**：`confirm_command` 推进到移动阶段（日志「移动阶段」+ 更新控制权）。

## 环节6　移动阶段（`phase="movement"` → `"hq_move"`）

- **步骤1/2 自动**：`update_control` + 日志「移动阶段」（confirm_command 内完成）。
- **步骤3 自动（D3 无活跃HQ分支）**：若场上无活跃 HQ/SHQ
  ——输出「>无活跃HQ」与「>X玩家移动了0个单位」，清空 undo，直接 `enter_combat_phase`
  进入战斗阶段，**跳过整个移动**。无命令、无激活时即走此分支。
- **步骤4（单位移动小节，玩家行动）**：移动指挥范围内（非活跃HQ）的单位：

  | verb | arg | 作用 |
  |------|-----|------|
  | `select_unit` | 单位 id | 选中指挥范围内、未移动过、移动力>0、非活跃 HQ、无战略运输图层的己方单位 |
  | `move` | 相邻格 | 逐格移动（校验移动力/格边/接战额度） |
  | `stop` | — | 结束当前单位移动（消耗 SHQ 高级指挥则记入） |
  | `shq_advance` | SHQ id | 开启 SHQ「常规移动」会话（可移动一个范围外单位） |
  | `rail_transport` → `rail_move` | SHQ id → 目标格 | SHQ 铁路运输（1~10 格，置战略运输图层） |
  | `shq_cancel` | — | 关闭 SHQ 会话 |
  | `finish_unit_move` | — | 结束小节 → 写「>X玩家移动了N个单位」→ hq_move |

- **步骤5（HQ移动小节，玩家行动）**：移动活跃 HQ/SHQ：

  | verb | arg | 作用 |
  |------|-----|------|
  | `select_unit` / `move` / `stop` | HQ id / 相邻格 / — | 逐格移动（默认移动力 2） |
  | `hq_rail` → `rail_move` | SHQ id → 目标格 | HQ 改走铁路 |
  | `end_move` | — | 结束整个移动阶段 |
  | `end_blitz_move` | — | 结束闪电战移动阶段（blitz 分支） |

- **步骤6 自动**：`end_move` 先结算待处理的撤退/追击（`resolve_pursuit`，如结算了
  至少一场追击则截断撤回链）。
- **步骤7 自动**：`end_move` 调用公共入口 `enter_combat_phase(state)` —— 移对数日志
  由 finish_unit_move 已记；进战斗阶段。

## 环节7　战斗阶段（`phase="combat"`，子阶段 declare/air/settle）

> 通用入口 `enter_combat_phase`（end_move 与 D3 无活跃HQ分支共用）：统计交战格写入
> `state.combat_hexes`、清空接战/脱战配额与高级指挥/铁路模式、要塞格交战格（己方为
> 原始攻方）自动放置战斗标记；再按小节判定：未全标记→declare；全标记且有活跃HQ→
> air（init_air_marks）；全标记无HQ→settle；**无任何交战格 → 写「>无交战格，跳过战斗
> 阶段」并直接走战斗收尾**。要塞格地形（如「堡垒」）见 hex.js。

- **步骤1 自动**：更新控制权。
- **步骤2 自动**：要塞地形交战格、当前回合方为原始攻方 → 自动放一枚战斗标记。
- **步骤3/5 自动检查**：无交战格 → 跳第10步；无任何战斗/突击标记 → 跳第10步。
- **步骤4（宣告战斗小节，玩家行动）**：

  | verb | arg | 作用 |
  |------|-----|------|
  | `declare_battle` | 交战格号 | 在未标记交战格放置「战斗」标记 |
  | `confirm_battle` | — | 确认宣告 → 进入空袭或结算小节 |
  | `end_combat` | — | 未宣告任何战斗 → 弹确认框后直接结束战斗阶段 |
  | `undo` | — | 撤回放下的标记 |

- **步骤6/7（分配空袭小节）**：当前每个活跃 HQ 所在格放与激活等级相等的空袭标记；
  玩家可移动空袭标记（`select_air`/`air_move`/`cancel_air`），`confirm_air` 确认。
  无活跃 HQ 时自动跳过本小节。
- **步骤8（结算战斗小节，玩家行动）**——玩家点击有标记的交战格，进入一场战斗的
  A~R 子流程（`resolve_battle` 开始；每场结算完截断撤回链）：

  | 子步 | 内容 | 玩家操作（动词） |
  |------|------|------------------|
  | A | 取消其他格黄框，输出攻/守方日志 | 无 |
  | B | 判定火力等级（SF/DF/TF）与防御优势（双倍/三倍/免疫） | 无 |
  | C | 有无空袭标记？无 → 跳 G | 无 |
  | D/E | 空袭掷骰判伤害；超出的伤害溢出保存 | 无 |
  | F | 守方承受空袭损失 | `apply_loss`（点选单位）→ `confirm_loss` |
  | G | 守方无存活或只剩 HQ → 跳 K | 无 |
  | H | 守方各存活单位掷骰 | 无 |
  | I | 判伤害；突击还判击退；无伤害击退 → 跳 K | 无 |
  | J | 攻击方承受守方开火损失 | `apply_loss`/`select_push`/`push_move` → `confirm_loss` |
  | K | 攻击方无存活非HQ → 跳 P | 无 |
  | L | 攻击方开火掷骰 | 无 |
  | M | 判伤害 + 叠加 E 步溢出，结合防御优势得守方损失 | 无 |
  | O | 守方承受损失 | `apply_loss` → `confirm_loss` |
  | P/Q/R | 移除战斗/空袭标记、更新控制权、写总结日志 → 回步骤8循环 | 无 |

  损失承受机制：`loss_target_ids` 只允许「当前兵力最大」的单位承受；候选为空时
  `loss_can_confirm` 放行 `confirm_loss`，避免卡死。突击时守方可选 `select_push`/
  `push_move` 退回接战前来源格。
- **步骤9 自动**：仍有有标记的交战格 → 回第8步；否则进第10步。
- **步骤10 自动**：`end_combat_phase`——停止所有非闪电战活跃 HQ（解除揭示、减1兵力、
  不再活跃）；闪电战 HQ 减1兵力保持激活。
- **步骤11 自动**：仍有活跃 HQ → 进入闪电战移动阶段；否则 `enter_supply_phase`
  （无闪电战 HQ 时顺带清理己方所有战略运输图层）→ 补给阶段。

## 环节8　闪电移动阶段 → 闪电战斗阶段

- **入口**：`end_combat_phase` 检测到仍有闪电战 HQ 在地图上 → 写「闪电移动阶段」标题，
  初始化移动字段（重置 moves_left、战斗标记清空、记 blitz_start_overflow）。指挥范围
  仅来自闪电战 HQ；覆盖战略运输图层的单位本阶段不可动。
- **步骤2/3（玩家行动）**：指令与移动阶段一一对应——`select_unit`/`move`/`stop`/
  `shq_advance`/`rail_transport`/`finish_unit_move`（进入 blitz_hq_move）；再 `end_blitz_move`。
  **`end_blitz_move`（步骤5）**：结算追击、清空所有单位战略运输图层、写「闪电战斗阶段」。
- **战斗阶段流程**：与环节7相同（declare→air→settle，`declare_battle`/`resolve_battle`…
  `end_combat`）。闪电战战斗阶段收尾 `end_blitz_phase`：停止仍活跃的闪电战 HQ →
  `enter_supply_phase`。

## 环节9　补给阶段（`phase="supply"`）

- **步骤1 自动**：`update_control`；清理所有单位战略运输图层。
- **步骤2/3 自动**：`resolve_supply`——检查地图上所有**非当前回合方**单位能否追溯补给源；
  不能者各减 1 兵力并盖「断补」图层，记入 `out_of_supply`。
- **步骤4~6（要塞格半断补，玩家行动）**：若因特殊情形某格有多个断补候选、但至多留
  1 个不断补 → `state.supply_choice` 非空，玩家用 `supply_mark`（点选单位）/
  `confirm_supply`（确认）选择哪些单位断补；确认结算后即清空半断补标签并自动轮转。
- **步骤7 自动**：写「>X共有N个断补单位」日志。
- **步骤8 自动（finish_supply 四分支，2026-10-09 自动轮转）**：补给阶段出口
  **没有「结束补给阶段」按钮**——`enter_supply_phase` 在无要塞格断补待选时、
  `confirm_supply` 在结算完成后，均直接调用 `finish_supply` 完成轮转：

  ```
  干燥 + 当前AX   → 行动方改 SU，进入指挥阶段（同半月）
  干燥 + 当前SU   → date_idx+1 → begin_grand_turn（下一大回合）
  降雪 + 当前SU   → 行动方改 AX，进入指挥阶段（同半月）
  降雪 + 当前AX   → date_idx+1 → begin_grand_turn
  ```

  `monthly_acted` 守卫：轮转目标方若本半月已行动过 → 直接进下一大回合。
  `enter_command_phase`/`begin_grand_turn` 完成控制权/标题初始化。`state.turn` 每个行动
  回合 +1。

---

## 2.11 撤回（undo）语义

`state.undo` 是快照栈（JSON 深拷贝 state，去掉 undo 自身）。`undo` 动作按阶段回退：

| 阶段 | 一次 undo 回退到 |
|------|------------------|
| setup | 最近一次「选中前」 |
| command | 最近一次 HQ 命令会话之前 |
| movement | 最近选中单位的移动前位置 |
| production | 最近一次恢复/重建/消灭之前 |
| 战斗 declare/air | 最近一次放/移标记之前 |
| 战斗 settle | 最近一次承受损失之前（边界保护，不越出本小节） |
| supply | 本小节内最近一次点选之前 |

清空 undo 栈的时机（此后不可再回退更早）：进入指挥阶段、结束初设、结算追击、
D3 无活跃HQ、生产换席、结算战斗、进入补给阶段出口等环节边界。

## 2.12 排错速查（常见故障模式）

| 症状 | 根因 | 排查 |
|------|------|------|
| 点击单位/按钮**无反应** | view.actions 键名或参数与 play.js 发送的 verb/noun 不一致 | 比对 server 下发动作键与客户端 send_action 参数 |
| 提示栏出现「请等待None…」 | 对 active=null 调 side_name_of_seat | 结束态在 view 最前面拦截；勿在 active 可能为 null 时拼名 |
| 游戏**结束不了** | 结束路径未把 state.active 置空 | 检查 finish 是否设 active=null |
| 损失/选择**卡死** | view 未在无可选目标时下发确认动作 | 检查对应 *_can_confirm 判定 |
| 数据与素材对不上 | 改了源数据但没重跑生成脚本 | 重跑 辅助文件/generate_*.py（或直接改 hex.js 权威文件） |
| 改样式/脚本不生效 | 浏览器缓存 | Ctrl+F5 强制刷新 |

## 2.13 给接手者的检查清单

1. 先读第一部分：rules/view/action 三者关系，尤其 `send_action` 的咽喉校验。
2. 再读第二部分按流程走一遍，对照 `rules.js` 的 `exports.action` 与 `exports.view`
   两大分派器。
3. 改交互前先确认：**服务器打算下发什么动作键 → 客户端会发什么 verb/noun → 逐字一致**。
4. 改阶段推进前先确认：**phase 改成什么、active 是谁、view 会命中哪个分支**。
5. 需要精确行号时用 `grep -n` 现查，`grep -n "需求第" rules.js` 列出全部环节锚点。