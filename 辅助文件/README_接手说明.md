# EuroFront 规则完善 —— 整体接手说明（2026-11-04）

> 这是给**下一位接手者**的入口文件。先读这份，再读同目录的
> `规则书逐条对照_缺口_20261104.md`（按规则书条目逐条列出的缺口），
> 然后按「一次一个规则簇」推进。

## 1. 这是什么

EuroFront v1.17A（Columbia Games）的**网页版规则引擎 + 客户端**，运行在 Node 服务器上。
工作区根目录就是被服务器直接托管的模块目录：

- 工作目录：`E:\awawrtt\server\public\EuroFront`
- 服务器入口：`E:\awawrtt\server\server.js`
- 访问地址：`http://localhost:8080/EuroFront`

当前只完整支持 **1939–1945 全战役**（三席：Axis / Allied / Soviet；另有双人、SOLO 模式）。
其余剧本（1940–1944、1936）为空壳。

## 2. 运行与回归

### 2.1 从本包部署运行（推荐）

本包**根目录就是 EuroFront 模块目录**（与工作区 `public/EuroFront` 同布局）：

```powershell
# 1) 准备服务器（本包 运行环境/ 已含 server.js、package.json、views、common/fonts/images）
mkdir C:\rt
copy 运行环境\* C:\rt\ -Recurse
cd C:\rt
npm install                     # express/ws/sqlite3/marked/dotenv/nodemailer/pug 等

# 2) 放入模块与共享静态资源
xcopy /E /I <本包路径> C:\rt\public\EuroFront\      :: 本包根目录 = 模块目录
xcopy /E /I 运行环境\public\common  C:\rt\public\common\
xcopy /E /I 运行环境\public\fonts   C:\rt\public\fonts\
xcopy /E /I 运行环境\public\images  C:\rt\public\images\

# 3) 启动
cd C:\rt
node server.js
# 浏览器打开 http://localhost:8080/EuroFront
```

> `title.sql` 是向服务器 `titles` 表登记本模块的 SQL（可选，若服务器已有登记则不用）。
> 根目录的 `关于/辅助表/区域编辑器`（about/charts/area_editor.html）是附属页面，不影响对局。

### 2.2 回归

```powershell
cd <本包路径>            # 即 EuroFront 模块目录
node 辅助文件\run_regress.js   # 全量回归（当前 1185 项）
```

> 若本机 `node` 不在 PATH，用 DSH 自带运行时（路径以实际安装为准），或直接安装 Node 18+。

回归由 7 个脚本组成（`run_regress.js` 串行调用）：

| 脚本 | 项数 |
|---|---|
| `state_machine_regress.js` | 78 |
| `battle_loss_regress.js` | 31 |
| `supply_choice_regress.js` | 24 |
| `grand_turn_order_regress.js` | 12 |
| `grand_1939_regress.js` | 983 |
| `grand_modes_regress.js` | 36 |
| `isolation_regress.js` | 21 |
| **合计** | **1185（全绿，2026-11-07，C1–C6 + C7 + 21.39 组合空降）** |

## 3. 目录与文件

**本包根目录 = EuroFront 模块目录**（可直接放进服务器的 `public/EuroFront`）：

```
接手包/                       ← 复制到 server/public/EuroFront
├─ rules.js / play.js / play.html / play.css / data.js
├─ units.js / hex.js / unit_stats.js / markers.js / panel_cells.js / eliminated.js
├─ Scenary(east).js / Scenary(Barbarossa).js   （rules.js 顶部 require，旧剧本）
├─ scenarios/grand_1939.js
├─ 辅助文件/  运行时只需 3 个 JSON：off_map_areas / sea_bases / straits
├─ pieces/ counters/ charts/   算子与面板素材（已含全部文件）
├─ Map.webp / East.webp / favicon.png / cover*.jpg / thumbnail.jpg
├─ create.html / charts.html / about.html / area_editor.html / title.sql
├─ 数据源/    源表 xlsx、hex1–4.json、生成脚本、7 个回归脚本
├─ 交接文档/  旧审计、优先级、海权审计、蓝图、规格等
├─ 规则书/    eurofront_rules.txt
├─ 运行环境/  server.js、package.json、views/、public/{common,fonts,images}
└─ README/清单/新审计
```

运行时还会请求若干**绝对路径**资源：
`/common/client.js`、`/common/client.css`、`/fonts/fonts.css`、`/images/*.svg`——
它们不在 EuroFront 目录内，已放在 `运行环境/public/`，部署时复制到服务器 `public/` 下。

**源表与生成物**：
- 生成物（勿手改）：`units.js`（`单位数据.xlsx`）、`hex.js`（`hex1–4.json`）、
  `unit_stats.js`（`兵种信息表.xlsx`）、`markers.js`（`标记算子定义.xlsx`）、
  `panel_cells.js`（面板定义 xlsx）。
- 数据源与生成脚本都在 `数据源/`。

## 4. 当前状态

- 回归 **1185 项全绿**（2026-11-07）。
- 1939 全战役主线闭合：地图/单位/回合/战斗/控制/铁路/补给/生产/天气/空权/伞兵/海权/
  政治/战略目标/离图 Area/胜利（19.2–19.4）均已实现。
- 明确**暂缓**：19.5（1944 Victory Cities）、22.x 新剧本与 22.4 连续性。
- 主要剩余缺口见 `规则书逐条对照_缺口_20261104.md`，摘要：
  1. 20.x 国别长尾（20.2 海军霸权、20.4 殖民地分裂、20.5 西伯利亚/GPW）；
  2. 21.x 战线细则（21.472 组合空降，随 21.392 暂缓）；
  3. 16.6 外交事件内容（p.89–91 转录，已给图）；
  4. 11.5 Allocation 细节、6.x 边界情形；22.x 新剧本（含 19.5）。
- 2026-11-04 已完成：两处历史断链、C1 1.45（Malta/Gibraltar 堆叠）、
  C2 21.471（NF 登陆限制）、C3 6.72/21.431（铁路两档 + `half_mul` 统一半效倍数，
  含 STAVKA 在 NF 全效）、C4 11.7/11.71（MF 补充兵 ×4、BH/Area 叠乘、SS 按战线）、
  C5 20.1/20.12/20.132（DE PW 兼并西波兰、柏林补给起点前置、意大利占领限制）、
  C6 16.5/16.41/20.17/20.36（p.88 反应表重建、背叛三效果）、C7 DE 骨架；
  详见 `本轮规则完善工作安排_20261104.md`。
- 已知修复记录（2026-10～11）：见 `新会话接手_规则完善.md` 的「已完成」，
  以及 `规则书缺口审计.md` 的历史条目。

## 5. 工作约束（务必遵守）

1. **一次只做一个规则簇**；做完立即跑全量回归，保持基线全绿。
2. **回复中文**；不自创规则——规则书没有的，先说明并询问。
3. **所有中文文档只用 edit/write 工具编辑**，禁止用 PowerShell 整段读写
   （2026-11-02 曾因编码往返损坏整份接手文档）。
4. 不要一次读整个 `rules.js`；先 `Select-String`/`grep` 定位行号再读局部。
5. 改动 `units.js` / `hex.js` 等生成文件前，先改 `辅助文件/*.xlsx` 或 `hex*.json`，
   再跑对应 `generate_*.py/js` 重新生成，不要手改生成物。
6. 每次改动后：更新 `新会话接手_规则完善.md` 的基线数字与「已完成」，
   并在 `规则书逐条对照_缺口_20261104.md` 里把对应条目状态改掉。

## 6. 接手步骤（建议）

1. 跑一次 `node 辅助文件\run_regress.js`，确认 1003 全绿、环境可用；
2. 读 `规则书逐条对照_缺口_20261104.md` 的「结论摘要 + 附录 A」；
3. 选一个规则簇（建议从 1.45 堆叠、21.431 跨线半效、20.x 长尾中挑），
   先读 `规则书/eurofront_rules.txt` 对应段落；
4. 在 `rules.js` 实现 + 在 `辅助文件/grand_1939_regress.js` 末尾加 `Znn` 段测试；
5. 跑全量回归；更新文档与基线。

## 7. 已知坑

- **引擎开关**：全战役逻辑用 `is_grand(state)`；旧剧本（巴巴罗萨/蓝色方案）行为不同，
  改共用函数时务必用 `is_grand` 隔离（例如 11.73 HQ 加价只在 grand 启用）。
- **生成物**：`units.js`、`hex.js`、`markers.js`、`panel_cells.js` 都是脚本产物，
  手改会在下次生成时丢失。
- **随机数**：规则层禁止 `Math.random`，一律用 `rng_d6(state)`，保证回放/重连一致。
- **Area 单位**用伪格 `AREA:<名称>`；不要与六角格混用 `on_map`。
- **测试计数**：`run_regress.js` 依赖 7 个脚本的固定名称/顺序，新增测试请放进现有脚本
  （通常加到 `grand_1939_regress.js` 末尾的 Z 段）。
- `_work/` 里有临时探针与备份（如 `hex.js.bak-*`），可清理，但不要删
  `_work/eurofront_rules.txt`（规则书全文，所有条款核对都靠它）。
- 本包是**快照**：以工作区当前文件为准，包内源码可能落后于最新改动。

## 8. 本包内容

- 包根目录（= EuroFront 模块）：规则/客户端 JS、`Map.webp`、`pieces/`、`counters/`、
  `charts/`、`scenarios/`、运行时 3 个 JSON（`辅助文件/`）、附属 HTML、`title.sql`
- `运行环境/`：`server.js`、`package.json`、`views/`、`public/{common,fonts,images}`
  （EuroFront 目录之外的运行依赖；`npm install` 后可用）
- `README_接手说明.md`（本文件）
- `规则书逐条对照_缺口_20261104.md`（新审计，按 1–22 章逐条）
- `关键文件清单.md`（文件 → 用途 → 是否生成物）
- `交接文档/`（旧审计、优先级、海权审计、新剧本蓝图、规格、流程说明等）
- `数据源/`（源表 xlsx、hex1–4.json、生成脚本、7 个回归脚本、其余 JSON）
- `规则书/eurofront_rules.txt`（v1.17A 全文摘录）

> **历史断链已于 2026-11-04 修复**（原为工作区既存问题，不是本包遗漏）：
> `play.js` 的 `turn_marker.png` → `counters/回合标记.png`，
> `play.css` 的 `turn_production.png` → `charts/回合与生产.png`；
> 改的是引用而非补图（`charts/回合与生产.png` 为 7826×1520，与
> `#turn_panel_inner` 设计尺寸 1:1）。实测新地址 200、旧地址 404 消除，
> 另做了静态资源扫描，无其他真实 404。本轮安排见 `本轮规则完善工作安排_20261104.md`。

