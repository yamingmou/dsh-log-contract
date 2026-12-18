## [0.3.55] — 2026-12-19

- 文档：VERSIONS 版本指针与 0.3.53/0.3.54 行的 schemaVersion 列补齐；identity 登记与包摘要对齐（无行为变化）

## [0.3.54] — 2026-12-19

- 修复：文档契约生成模板/生成物/VERSIONS 指针与 0.3.53 的声明范围对齐（0.3.0-rc.3 支持）；无行为变化

## [0.3.53] — 2026-12-19

- 兼容：声明与基线放宽到支持 DeepSeek Harness **0.3.0-rc.3**（DSH NEXT 2.0.29-next）；旧版本范围保持

## [0.3.51] — 2026-12-04

- 新增 **R-8 环境可用性前置**（run-contract）：调用前验证依赖存在（provider adapter / 宿主服务），缺项 ⇒ 拒绝执行并列出缺失（`assertEnvironmentReady`）；未声明依赖/环境未知 ⇒ `ok:null`（不冒充通过）
- 新增体检项 **E14**：会话声明的 provider（`request/header` 配置、`assistant/message` model source）不在当前环境已注册 adapter 集合内 ⇒ 红（提前暴露，不必等 `NO_ADAPTER` 断连）；`check --providers a,b`（或 `DSH_LOG_CONTRACT_PROVIDERS`）提供集合；未提供 ⇒ `summary.providerCheck.status = unverifiable`
- 实证来源：`agent turn failed … [NO_ADAPTER]: no adapter registered for provider "xiaomi-token-plan-cn"` ⇒ 用户只见"断连"
- `check --json` 的 `schemaVersion` 升至 `"8"`（只增 `E14` / `R-8` / `summary.providerCheck`）

## [0.3.50] — 2026-12-04

- 新增 `migrate-legacy-rows` 子命令/库：既有行一次性迁移（默认 dry-run）——为缺 `time` 的普通事件行按物理顺序补数字 `time`（前一事件 time +1ms，保持单调）；`--apply` 先备份 `<file>.bak-<ts>`、写后复跑 `check`（可用时并跑 `dshsk verify`），不达标自动回滚
- 安全：必须显式 `--file`；仅普通文件；文件被打开（活会话）⇒ 拒绝；幂等（无改动不写盘、不备份）；坏 JSON ⇒ 拒绝且不写
- 用例：dry-run 不写盘 / apply 后 check 绿且二次 apply 无改动 / 已合规无改动 / 坏 JSON 拒绝 / `.jsonl.zstd` 保持帧格式 / 活文件拒绝

## [0.3.49] — 2026-12-04

- 修复"既有行违规阻断所有写入"：写前校验把历史遗留行的加载形状问题（E12/E13，如老事件缺 `time`）归因为 `origin: existing` 并降级为 warning，**不再阻断**用户撤回/编辑；本次候选引入的违规仍是 error 硬拒
- CLI 基线门同步：仅"非既有行形状"的 error 阻断写入；存在历史行形状问题时打印迁移提示并继续（`LEGACY_ROW_SHAPE_IDS` / `blockingBaselineViolations` 已导出，供写前守卫复用）
- 用例：既有行缺 `time` + 合法候选 ⇒ 允许写（API 与 CLI 双路径）；候选 ISO `time` ⇒ 仍红；候选缺 `time` ⇒ 按宿主语义补齐

## [0.3.48] — 2026-12-04

- 修复写前校验回归：拟写事件**缺 `time`** 被误判为 E12。官方写入路径自行构建信封（`time: Date.now()`），拟写对象并不携带 `time`——写前校验现按同一语义补齐数字 `time`；E12 继续只拦**存储形态**（文件里缺 `time`/ISO 串仍判红）
- 反例口径：marker 载体缺 `time` ⇒ 写前绿（撤回/编辑路径恢复）；同一形态落盘（文件缺 `time`）⇒ offline check 仍红；显式 ISO 串 `time` ⇒ 仍红
- 规则与文件级判定不变

## [0.3.47] — 2026-12-04

- 修复"体检绿但会话打不开"的盲区：新增 **E12** 宿主加载边界信封（`time` 必须为安全整数——ISO 字符串/缺失/`-0` 判红；`data` 必须存在；`ignorable` 只能 `true`；`seq` 不得为 `-0`）与 **E13** `assistant/attempt` 结算字段（`turn`/`step` 非负安全整数、`stream` 数组）
- 规则镜像官方加载器 seed/restore 边界的实际校验（对照 `dsh-session` 的信封与结算字段校验），而非只查 JSON 语法；日志契约 57 → 59 条
- 正/反例：数字 `time` ⇒ check 绿且官方 `Session.create` 可加载；ISO 字符串 `time` ⇒ check 红（E12）且官方加载抛 `invalid event envelope`
- 规则与判定其余部分不变

## [0.3.46] — 2026-12-02

- 版本记录状态更正：`VERSIONS.md` 按 npm registry 事实逐版核对 `npm 状态`（0.3.44 等已发版本更正为「已发」；未发版本保持「未发」），并补 0.3.45 / 0.3.46 行
- 记录口径改为**快照**：状态为写入日核对结果，之后发布不回写本表，以 `npm view dsh-log-contract versions` 与 `dist-tags.latest` 为准；避免"状态随时间漂移"
- 能力说明对齐 ID-6：版本同一性说明更新为 `runtimeDigest`（运行身份）+ `packageDigest`（包内容）双摘要
- 规则与判定无变化

## [0.3.45] — 2026-12-01

- IDENTITY 新增 **ID-6 包内容摘要**：包内容（`npm pack --dry-run --json` 清单逐文件 sha256 → 排序后再 sha256）也按版本登记；只改文档/包内容而不换号不重登记 ⇒ 红（同号同物）
- 登记表每版本两组摘要：`runtimeDigest`（运行身份，旧字段 `digest` 保持同值不变）+ `packageDigest`（包内容，只增字段）；`identity --json` 输出两字段与 `ok`（任一不一致 ⇒ 红）
- `identity-register` 一次计算并写入两组摘要；`check --json` 的 `schemaVersion` 升至 `"7"`（只增字段）
- 反例口径：只改 README 不换号不重登记 ⇒ 红；改文档 + 升号 + 重登记 ⇒ 绿；runtime 与 package 同变且登记一致 ⇒ 绿

## [0.3.44] — 2026-11-25

> 文档与可读性修订：不改规则、判定、退出码、`schemaVersion`。

- README（中英）重写为「是什么 → 怎么用 → 规则总览 → 版本与兼容 → FAQ」，并补 30 秒速览、三档结论表、`skipped` / `ok:null`（不可判定）口径与可直接复制的 CLI 示例
- 新增 `VERSIONS.md`（包版本 ↔ `schemaVersion` ↔ 规则变化 + 兼容承诺），随 npm 包发布（README 链接在包内可点）
- `docs/CONTRACTS.md` 增加家族索引（四个报告家族按 `family` 分派，指向各自文档）；`docs/RUN-CONTRACT.md` 统一 7 条编号并补"读失败 = 不可判定（unverifiable）"口径
- `docs/interface-versioning.md` 补齐 `schemaVersion` `"1"`→`"6"` 总表与"新段升版 / 段内字段不升"政策
- npm 包内容补 `VERSIONS.md` / `CHANGELOG.md`（README 中的链接在包内可点）；运行身份摘要重登记为 0.3.44（旧版本条目保留）

## [0.3.43] — 2026-11-25

- 运行时契约扩到 7 条：**`R-2b-2`** 初始化中/取不到时不得按空值推"没有"（`assertInitializedNotTreatedAsEmpty`；`initialized !== true` 却继续判断 ⇒ 红；无初始化信号 ⇒ `ok:null`）；**R-5** 闭集须穷尽 / 开集不得穷尽（`assertClosedSetExhaustive` / `assertOpenSetTolerant`）
- 归档读端降级：`archiveVerdict` 支持 `initialized` 信号；读端**暂不可读**时结论 `unverifiable`（`notReady`/`unavailable`），不再并入"内容缺失"；内容级失败（行缺失等）仍判 `unrestorable`
- `check --json` 的 `schemaVersion` 升至 `"6"`（只增 `runContract.rules` 条目与断言接口；既有键与 `ok`/退出码语义不变）
- 归档**写入**不在本包范围内（本包归档模块没有写调用），写入方为外部 workspace 归档操作——列为协调项，不做写入断言

## [0.3.42] — 2026-11-25

- 运行时契约扩到 5 条：**R-2b** 撤回类响应必须带**消费方可读的原因**字段（原因只在日志/遥测旁路 ⇒ 红；实现侧无该字段 ⇒ `ok:null`，不冒充通过）；**R-6** 副作用幂等（按稳定键分组：同键执行 ≤1 次，后续必须缓存或显式"重复"；记录无稳定键 ⇒ `ok:null`）
- 新增断言 `assertWithdrawalHasReason` / `assertIdempotentSideEffects`（用法与正反例见 `docs/RUN-CONTRACT.md`）
- `check --json` 的 `schemaVersion` 升至 `"5"`（只增 `runContract.rules` 条目与断言接口；既有键与 `ok`/退出码语义不变）
- 运行身份摘要重登记为 0.3.42（旧条目保留，只增不减）

## [0.3.41] — 2026-11-24

- 新增运行时契约组（`run-contract`，`check --json` 的 `runContract` 段）：**R-3** 任一输入缺失 ⇒ 判不兼容且原因点名缺项；**R-1** 失败置位后，恢复/重载/清缓存不得清零；**R-2a** 写失败或结果未知时，产物不得标"完整"
- 新增断言接口：`assertFailClosed` / `assertFailureLatched` / `assertWriteOutcome` / `checkRunContract`（用法与正反例见 `docs/RUN-CONTRACT.md`；R-2b / R-6 的前置项在该文档列出，未实现）
- `check --json` 的 `schemaVersion` 升至 `"4"`（只增 `runContract` 段；既有键与 `ok`/退出码语义不变）
- 运行身份摘要重登记为 0.3.41（旧条目保留，只增不减）

## [0.3.40] — 2026-11-23

- 文档订正：`docs/CONTRACTS.md` 生成说明与 IDENTITY 登记指引不再引用包内不存在的 `scripts/` 目录（npm 包只含 lib/bin/docs/*.md）
- 注释中性化：三处表述改为中性说明（无行为变更）
## [0.3.39] — 2026-11-23

- 发布包只保留对外的 CLI/契约脚本（`gen-contracts-doc` / `identity-register`）；移除非对外工具脚本与本地记录
- 运行身份摘要重登记为 0.3.39（旧版本条目保留，只增不减）

## [0.3.38] — 2026-11-23

- 新增 IDENTITY（版本同一性）契约组：ID1 一物一号（同版本两个摘要 ⇒ 红）；ID2 号可验（package.json ↔ 登记摘要 ↔ 产物实算摘要 三者一致；只改文档 ⇒ 绿，同号改代码/伪造 ⇒ 红）
- 运行身份摘要口径：lib/**/*.js + bin/**/*.mjs 逐文件 sha256 → 排序后整体 sha256；登记表 `docs/identity-registry.json`
- `check --json` 新增 identity 段；schemaVersion 2→3

## [0.3.37] — 2026-11-23

- S9 诊断增强：物理序 seq 非单调时给出病因分类（old-cursor-replay / concurrent-writer / format-mix）+ 置信度 + 判定式 + 提示；判定与退出码不变
- `check --json` schemaVersion 1→2（只增可选字段，v1↔v2 互读）
- 新增 17 条诊断用例

## [0.3.36] — 2026-11-13

- 修复：`check-syntax` 覆盖 `contract/**`；self-test 正对照改隔离夹具；freeze 基线更新
- 测试：删除机器相关夹具路径（为收敛公开面例外铺路）

## [0.3.35] — 2026-11-13

- 新增错误表达契约检查 E1–E6（一码多成因 / message 常量 / 终态词误用等）：输出为**可疑清单，不是缺陷认定**
- 新 CLI 子命令 `error-contract <path...> [--json] [--target T1|T2] [--keys|--config] [--whitelist] [--exclude] [--strict]`
- `check --json` 新增 additive 键 `errorContract`（既有键与 schemaVersion 不变）
- 文档：`docs/ERROR-CONTRACT.md`；路径归一化与退出码 0/1/2 与文档一致

## [0.3.33] — 2026-11-06

- 归因修正（Z7）：阶梯实验（单帧 4.07–60.57MB）显示**大帧本身不会导致会话消失**；真悬崖是 **Z4（首帧必须恰好一行 header）**
- Z7 明确为**工程提示**（>8MB warn / >32MB BIG32，不参与 ok/退出码）；可见性硬门以 Z4 为准
- Z4 描述补充 2026-11 对照实证；规则数不变（57）

## [0.3.32] — 2026-11-05

- 新增 framing 规则 **Z7**：单帧尺寸上限（>8MB / >32MB 均 WARN，初版只告警；阈值集中常量，后续可升 ERROR）
- 新增 framing 规则 **Z8**：帧校验和必存（v4+ 缺 `Content_Checksum` ⇒ ERROR；v0–v3 历史会话 ⇒ WARNING，避免误伤可正常加载的旧会话）
- `log-reader` 逐帧输出 `{start,end,size,checksum}` 元数据（旧 `[start,end]` 解构保持兼容）
- 规则总数 55 → 57；正负例测试与 `docs/CONTRACTS.md` 同步

## [0.3.31] — 2026-11-04

- 兼容性：`@deepseek-ai/dsh-session` 的 peer 支持面扩展，新增对 `0.1.7-rc.2`（当前 DSH 2.x 宿主）的覆盖；`0.3.0` 仍按预期排除
- 版本支持面（`lib/version-support.js`）同步更新，并补充对应断言

## [0.3.30] — 2026-10-27

- `explain <ruleId>`: render a rule's title/severity/layer/source/criteria and pointers to its positive/negative examples, sourced from the rule registry (single authority; no duplicated criteria text).
- `check --json`: report structure version `schemaVersion: "1"` on the report root, the assessment result object, and the host-capability (unassessable) path; documented in `docs/interface-versioning.md` with compatibility and version-bump rules.
- External-surface hygiene: corpus-statistics figures in comments/docs generalized (no environment-specific counts); public documentation rebuilt from the rule registry.
- No breaking changes; existing report keys and exit codes unchanged.

## [0.3.28] — 2026-10-26 · 读取容错 + 尾部完整性 + seq 来源（规则 51 → 55）

> 本版四条新规则全部来自近期真实故障/盲区的提炼；每条都有**负对照用例**（违规样本必须判红、
> 合规样本必须绿），并登记进规则目录与 `docs/CONTRACTS.md`。

### 新规则
- **R4 读取/解析容错**：单文件损坏（截断 zstd 帧、损坏行、坏 chunk 行、空文件）必须降级为
  **结构化、可计数**结果（返回 null / 逐行 `error` 标记 / `frameInfo` 事实），**不得抛出**、
  不得中断"枚举 N 个会话"这类汇总能力。同时修掉一处真实崩溃点：帧扫描的块头按 **3 字节**读取
  （旧实现越界读 4 字节，恰剩 3 字节时抛 `ERR_OUT_OF_RANGE`，一个截断文件炸掉整个读头/枚举）。
- **R5 汇总/枚举类 API 逐项隔离**：per-item `try/catch` + `skipped` 失败计数；单项异常只丢该项，
  整体结果照常返回（⛔ 既不整体抛出、也不静默吞掉）。
- **E11 seq 由日志层分配**：写侧拟写事件**省略 `seq`**（自动赋值）或恰好等于 `nextSeq`；
  自造/自增 seq 直接拒绝（error）。文件侧痕迹由既有 `E2`（缺口/倒退）与 `S9`（物理序回退）判红，
  覆盖"删行不重编号"与"生产者自行生成 seq"两类破坏。
- **Z6 尾部完整性显式声明**：`tailStatus: complete | interrupted | truncated | unknown`
  （warning 级，刻意不翻转 `ok`——撕裂尾帧在宿主读取器语义下是可恢复的边写边读态）。

### 机器可判字段（`--json`）
- `summary.tailStatus` / `summary.tailStatusReason` / `summary.unreadableRows`（库级 `validateSessionLog()` 返回值另有顶层 `tailStatus`）。

### 口径边界（明示，此前无处声明）
- 体检只保证"**已读到的事件**自洽"，**不保证尾部完整**：最后一帧在写入中被切掉的文件仍可能
  `ok=true`。尾部状态请读 `summary.tailStatus`（README 中英均已写明该边界）。

### 工程
- **规则自检（rules self-test）**：注册表完整性、`violation(id)` 与注册表逐条绑定、
  每条规则在测试里有对照/绑定断言引用（或显式登记的判定委托）、每个报出的违规码都已注册。
- 规则总数 51 → **55**；`docs/CONTRACTS.md` 由注册表重新生成（55 条）。
- README（中英）与实际能力对齐：测试基线（宿主 `0.2.0-rc.2` / 会话格式 v4）、已知格式 0–4、
  退出码契约 `0/1/3/4`（无 `2`）、三档结论（`loadable`/`resumable`/`compactable` + `not-assessable`）、
  读取容错与聚合隔离能力、尾部完整性边界。

---

## [0.3.17] — 2026-09-16 · 新增帧形状规则（首帧必须恰好一行 header；多行日志不得压成单帧）

### 帧形状
- **Z4**：会话日志的 **zstd 首帧必须恰好一行 header**。首帧装多行时，宿主侧的读取断言会失败，
  而该断言发生在**遍历整个会话库**的路径上、没有按会话容错 ⇒ **整个客户端无法启动**。
- **Z5**：**多行日志不得压缩成单帧**。把整份日志重压成一帧会同时触发 Z4；任何重写会话的路径都必须
  **保持原有分帧形状**（逐帧解、逐帧回写，或使用宿主写入器），不要整体重新压缩。
- 这两条来自一次真实损坏的复盘：一次"内容正确、但写回形状错误"的修复导致客户端整体不可用。

### 其它
- 测试夹具与**官方写盘形状**对齐：帧 1 为 header 独占、事件分批、至少 2 帧，并且压缩参数与本包写回一致（首帧逐字节相同）。
- 规则总数 44 → **46**。

## [0.3.16] — 2026-09-15 · 对外文本与代码注释的措辞清理

> 0.3.15 把"发布前检查"固化成自动步骤，但那一步只看 README / CHANGELOG / `docs/`。
> 本版把范围补全：**代码注释、测试标题、字符串字面量、诊断文案、文档**统一按同一条
> 标准处理——只描述产品与契约本身，不描述这份代码是怎么被生产出来的。
> **不含行为变更**：所有判定的结果、退出码、`--json` 字段结构一律不变，
> 只有个别用户可见文案的措辞与测试标题变干净。

### 修复
- **代码注释（`lib/`、`bin/`）**：把"这条规则是谁、在哪一轮、按什么编号确认的"一类叙述
  改成**实测 / 反例**这类技术表述；规则的技术依据与其引用的官方源码行号全部保留。
- **规则出处（`lib/contracts.js` → 自动生成的 `docs/CONTRACTS.md`）**：出处只留
  官方源码定位与实测结论，不再带批次编号或非产品工具文件名。
- **测试（`test/`）**：测试标题与注释改为自述式（"这条钉住什么语义 / 改坏哪里会变红"）；
  夹具里指向真实脚本/会话的名字换成合成名。
- **README（中英）**：把"真值表"从**文件名**改为**日志形态**（缺陷类 → 判定 → 触发规则），
  信息量不降但不指认任何具体文件；顺带订正三处与实现不符的表述
  （一个不存在的函数名、一个不存在的 `--trim` 开关名、ZIP 安装指引里不存在的 `build` 脚本），
  并把绝对化措辞（"每条规则都来自事故"）改为如实表述。

### 工程
- **文本检查范围扩大**：`prepublishOnly` 的文本检查现在也覆盖代码注释、测试标题与诊断
  文案（此前只看 README / CHANGELOG / `docs/`）。
- **发布前元数据校验**：改为**正向断言**（只认 `github.com/yamingmou/<name>`），
  能拦下的错误比原来的黑名单更多，且不再在公开仓里记录历史账号名。

## [0.3.15] — 2026-09-15 · 清理对外文档里与产品无关的信息

> 0.3.8–0.3.14 的一些对外文本里混进了与产品无关的信息（非产品文档名、规划代号、私有路径、
> 某次真实会话的文件名等）。本版把它们清理干净，并把"发布前的文本检查"固化成自动步骤，
> 防止再犯。

### 修复
- **README（中英）**：包名沿革只保留"本包名 / 早期工作名"这一对外事实。
- **`lib/log-reader.js`**：注释里去掉与本机环境相关的描述，改为通用表述。
- **规则出处（全树）**：`lib/contracts.js`（含自动生成的 `docs/CONTRACTS.md`）、`lib/archaeology.js`、
  `lib/checks.js`、`lib/validate.js`、`lib/repair.js`、`bin/` 与本文件里对非产品文档名的引用，
  一律改成**不带文档名**的通用表述——规则出处的可读性不变。
- **测试夹具**：去掉夹具文件名里对某个真实会话的指认，改用合成名。

### 工程
- **发布前检查加强**：文本检查的覆盖面扩大，并把"引用了不存在的文件"（含大小写变体）
  挡在发布之前。
- **契约目录漂移检查**：`pnpm check` 现在会校验 `docs/CONTRACTS.md` 与 `lib/contracts.js` 的
  规则注册表一致——改了注册表却没重生成，检查直接失败。
- **发布包范围**：npm 包与公开仓**只含运行时代码与文档**；维护者本地工具不在其中，
  因此干净克隆里 `pnpm check` / `pnpm test` 即可通过。

### 说明
- 本版**不含行为变更**：0.3.14 → 0.3.15 与 0.3.12 → 0.3.15 的行为一致，升级说明见 README。

## [0.3.14] — 2026-09-14 · 对外文本清理 + 版本支持检测 + 文档如实性

> 背景：0.3.8–0.3.13 的一些对外文本里混进了与产品无关的信息。本版把它们清理干净，
> 并在发布前加入自动检查，避免同类信息再次随包或随公开仓出去。

### 新增
- **版本支持检测**（`lib/version-support.js`）:测试基线（宿主 `@deepseek-ai/dsh-session@0.1.5-rc.1` /
  会话格式 v3 / 已知 0/1/2/3）变成**常量**并**运行时比对**:宿主比基线新 ⇒ 告警;
  被检文件格式未知或无法识别 ⇒ 报"未验证格式"并**按只读处理**（`prewrite`/`fix` 拒绝，退出码 3）。
- **行为探针**（`lib/host-probes.js`）:自造微型日志喂宿主导出的
  `foldSurface`/`adoptSessionEvent`,断言规则假设;不一致 ⇒ 相关规则标 `UNVERIFIED` 并在结论抬头点名。

### 修复（2026-09-14 确证的误报/漏检）
- **Z2 撕裂尾帧误报**:宿主 `readZstdPrefix` 会恢复撕裂尾帧并 `tornTruncateTo`,旧实现直接抛错 ⇒
  级联 `Z1+Z2+H1`、verdict=broken(把宿主能修的文件报成"会话坏了")。现按宿主语义**恢复**
  (无完整帧仍报错);写路径仍 strict(不回写活动会话正在写的尾部)。
- **S2 误报**:未知类型 + `ignorable:true` 的 opaque 元数据宿主**刻意容忍**(`dsh-session:270`),
  不再报 S2 error(E7 warning 保留)。
- **T2/P1/P2/C1/T3 标注**为"出处未复核 / 判定前提存疑"(机读字段 + 结论抬头清单);
  **E5**"写入即被拒"订正为"写入会成功、下一次读取才炸"。
- **历史 marker 白名单收窄**:从"任意 `data.editor`"收窄为可识别的历史 retrace 载体
  (id 前缀 + `editor.targetSeq === op.start`),**只对 ≤v2 降级**且降级可见;
  新增一次性根治 `fix --neutralize-legacy-markers`。
- **补 3 条候选规则**:E9 `system/message` 必须 plugin source;E10 `request/header` 字段约束;
  E8 信封键白名单(**按行为探针订正口径**:load 路径容忍、seed/restore 路径拒 ⇒ warning)。

### 文档
- README 中英:「版本支持」明文（基线 + 未验证版本行为）;`/compact` 表述改为**带前提的如实版**
  （只承诺新写入不再制造 token-meter 配对债;历史单段 marker 需先清理）。
- 删除 README 中英重复的「版本支持」整段;「升级到 0.3.12」标题更新到 0.3.14。

## [0.3.13] — 2026-09-14 · 修复 --tail-renumber 的静默数据破坏 + 迁移门可 opt-out

> ⚠️ **安全修复**:0.3.11/0.3.12 的 `--tail-renumber` 在 v3 会话上会把**区间对** `sourceEventSeqs` 写成 `null`
> （`[[0,1]]` → `[null]`，静默破坏且仍报 `changed`）。本版修复。

### 修复
- **`--tail-renumber` 位移时同步所有 seq 引用**:`data.shadowedRange{start,end}` / `data.shadowedSeqs` /
  `surfaceOp{start,end,startSeq,endSeq}` / `data.messageSeqs` / **v3 区间对 `sourceEventSeqs`**。
  跨平移起点的区间对**明确报错**（不猜：两端分属起点两侧时结果不是单个闭区间）。
  已知未覆盖:`command/done.data.sourceEventSeq`（单数，命中 2/284 文件，低严重度）。
- **迁移门可 opt-out**:新增 `--no-fail-on-migration`（恢复 0.3.11 退出码;**只影响退出码**,JSON 结论不变）;
  与 `--fail-on-migration` 同给时 opt-out 优先。
- **迁移预检新增 G3**（`session/title` 系列 `messageSeqs`,出处 `v0-to-v1:2543-2556`）。

### 一条**做了又撤回**的规则（如实记录）
turn/start 状态机规则（G4）原型在 多处 v0 上 **0 误报**、能把残余 mismatch 打到 0,
但复核发现**官方把它跑在变换后的 v1/v2 artifact 上**（`v1-to-v2:104`,带 `cut`）,不是原始 v0 ——
把官方该断言直接喂**原始 v0** 会 `THROW: assistant/chunk does not match an open turn and step`。
⇒ **撤回**,并写进工具的 `coverage.uncovered`。
**"0 误报"不等于"语义与官方一致"** —— 撤回的价值不是修 mismatch,而是**避免写错病因**。

### 指标
- 迁移交叉表（281 真实 v0）:拦住 **234** / **误拦 0** / 残余 mismatch **26**（原 27）/ 官方 OK 21;
- 双宿主回归:`0.1.5-rc.1` **169/0/2**、`0.1.0-rc.7` **157/0/14**;
- 未覆盖（`coverage.uncovered`,6 类）:`turn/start` close-prior 10 / open-expected 7 / shape 4 / attempt 2 / inheritedCount 2 / inheritedCut 1;
  下轮第一顺位 = `inheritedEventCount`（= `header.seedLength`,须与**展开后**事件数比较）。

## [0.3.12] — 2026-09-14 · 宿主 0.1.5 语义对齐（按被检文件版本择路）+ 诚实性修复

### 新增/修复
- **按被检文件自身 `header.version` 择路**（不按运行时版本）：v0–v2 走本地等价折叠，v3 走官方 `foldSurface`；
  修掉一处**死分支**（旧格式回退路径只看 `.error`，`violations` 成死数据 ⇒ 终验 S8 永不触发）。
- **v3 区间编码**：`sourceEventSeqs` 的官方区间对 `[[a,b],…]` 现在会展开（本地 vendored `decodeSeqRanges`；
  该导出**只有 0.1.5+ 有**，直接引官方会在旧宿主上"装即坏"）；在**读取层 / 体检入口 / 写前入口**三处归一。
  实测：一处真实 v3 会话由「S5×1+S6×4+S8×1 误报」变为 `ok` 且与官方一致（487 节点 / 198 替换）。
- **删掉模块级 `fileVersion` 全局状态**，版本改为「显式参数 > `header.version` > 事件形状推断」，
  消除"同进程先体检 v3 再写前校验 v0 结论翻转"的隐式串味。
- **宿主能力检查**：文件版本高于宿主上限 ⇒ 输出 `not-assessable`（退出码 3），不再误报 `broken`；
  `fix --apply` 拒绝落盘。
- **迁移预检**（`migrationVerdict`）：对"官方升级链会拒"的文件显式 blocked（退出码 4），
  交叉表把"工具判 ok 但官方拒"从 259/280 降到 27/281。
- **`--json` 新增 `assessmentScope`**（`full`/`partial`/`none`）：`partial` 时 CLI 不再给无条件绿。
- `--json` 大报告不再被 `process.exit` 截断（先同步写完）；v2 类型表按官方构造式剔除 `assistant/chunk`。

### ⚠️ 破坏性变更
- **退出码**：新增 3/4，且"工具自己判官方会拒"的文件不再返回 0。

### 已知限制（未覆盖，详见 `coverage.uncovered`）
- 迁移预检只覆盖 2 条规则，另有 6 类未覆盖；`turn/start` 未闭合/未打开预期轮、继承切点、
  `title messageSeqs`、`assistant/attempt` 等仍不在覆盖内。
- payload 层形状（如 `subagent/descriptor.data.version`）与内嵌 `assistant/attempt.data.stream` 的校验未做。
- `fix --tail-renumber` 未同步 `shadowedRange`/`surfaceOp`/`shadowedSeqs` 的位移（未审改动，本版**未纳入**）。

## [0.3.11] — 2026-09-09 · 规则增量 T1-T3

### 新增

- **T1 → P3 双向**：tool/result 无对应 tool/call（孤儿 result）也告警,精确指认 callId
  （原只查孤儿 call;折叠后 wire 流无主 tool 消息 = provider 拒绝风险,W1/W2 同族不同层）;
- **T2 → E7（新规则）**：ignorable 未知 type 合法性——未知 type + ignorable + 无已知
  消费者（retrace/marker、retrace/goal-marker、message-editor/ 白名单外）= warning
  "静默垃圾"（ignorable 后门补校验）;全量 138 会话 0 误报（白名单覆盖 neutralize 产物）;
- **T3 → Z3（新规则）**：空会话文件（有 header 无事件）显式 warning（补空态盲区）;
- `docs/CONTRACTS.md` 自动生成并同步;
- 观察项:T4 重复投递检测语义边界待澄清（内容重复难判:用户重复提问合法）;
  C2 超时专项记 backlog;C4 自查通过（check 纯读不落盘,保持）。

### 风险跟踪（2026-09-06）：官方 session 格式 v1→v2

- 官方 deepseek-harness 9/4 release **0.1.3-alpha.1** + worktree
  `session-format-05-v1-v2-chunk-migration`（9/2-9/4 活跃）——session 格式 v1→v2 迁移；
- 本包解码路径依赖官方：peerDep `@deepseek-ai/dsh-session ^0.1.0-rc.7`，
  `decodeStorageRecord`（log-reader）+ `foldSurface`/`KNOWN_SESSION_EVENT_TYPES`（checks）；
- **现状兼容**：DSH Desktop 2.0.3 捆绑 0.1.1-rc.2（v1），本包服务 v1 会话不受影响；
- **策略**：v2 未冻结不追（追移动靶）；**冻结（进 rc/正式 + DSH 升级）时评估**：
  ① 格式 diff（chunk 迁移改什么）② 解码路径要动的点（理想 = decode 层单点替换，
  log-reader 与规则层边界清晰则只动 decode）③ v1 老会话在 v2 读路径的兼容性（主要战场）。

### 工具

- `scripts/gen-contracts-doc.mjs`：从 `lib/contracts.js` CONTRACT_RULES 自动生成
  `docs/CONTRACTS.md`——规则文档禁止手工维护（曾与注册表滞后 15+ 条）；
- `scripts/check-pkg-meta.mjs`：发布前校验 repository/homepage/bugs 指向 yamingmou
  （地址写错一次即永久 404：npm 已发布版本的元数据不可改），已在发布前检查。

### 新增

- **`readSessionHeader(path)`**：只读会话文件帧 1（header 单行），不读全文件帧——
  全量 ~110 会话扫描 ≈ 30ms（zstd 文件读前缀 64KiB 解帧 1；明文直接取首行）。
  用途：会话短码推导（工作区 createdAt 序号）只需要 header；失败返回 null。

## 0.3.9 — 2026-09-02 · T5 turn/end reason.kind（malformed turn/end 固化）

### 新增（2026-09-02 · T5 turn/end 必须带 data.reason.kind）

- **T5**（`turnEndReasonViolations`）：turn/end 的 `data.reason?.kind` 缺失/非字符串
  = error——官方 validation 强制（镜像 dsh-agent-loop:620），缺失 = malformed →
  会话加载失败（实测：retrace 情形③信封 turn/end 漏 reason，已修 0.4.18）；
- 进 `check` 全量体检 + `--resume`（计入可加载/可压缩阻断）+ prewrite 写前校验；
- 契约注册 T5；测试 fixture 修正（turnEnd helper 的 reason 从字符串改为
  `{ kind: 'completed' }` 对象——真实 DSH 契约）。

## 0.3.8 — 2026-09-02 · 渲染层规则 T3/T4（渲染层白屏事故固化）

### 新增（2026-09-02 · 渲染层规则 T3/T4）

- **T3 step 节点 key 唯一**（`stepKeyViolations`）：同 turn 内两个 step/start 的
  step 号重复 = error（客户端 React 节点 key 冲突 → 渲染死循环白屏事故；
  同类会话已由修复工具整块重编号修复）；
- **T4 step/消息本体 turn 缺失**（`nullTurnStepViolations`）：step/start|step/end|
  assistant/message 的 data.turn 为 null/undefined = error（客户端渲染状态机
  无法归属 → 死循环白屏（D8 事故）；user/message 天然无 turn 不查、chunk 不查）；
- 两条规则进 `check` 全量体检 + `--resume` 三档（计入可加载/可压缩阻断）+ prewrite
  写前校验（拟写事件引入 T3/T4 → error 拒绝，防再犯：任何写 turn:null 或 step
  冲突的 marker 写入前被拦）；
- 契约注册 T3/T4。

## 0.3.7 — 2026-08-31 · L3/L4/L5 + 5 项修复 + 定期巡检

### 新增

- **L3 `check --resume` 三档结论**：loadable / resumable / compactable——体检不只报违规，
  还能判定会话能否加载/续跑/压缩（`bin/dsh-log-contract.mjs check <file> --resume`）；
- **L4 fix 原语收编**：neutralize / clip-crossstep / drop-turnnull / trim 等收进统一命令；
- **L5 `--trim-budget`**：按 token 预算裁剪（中文字符密度实测校准）；
- **定期巡检**：全量扫描会话 → 分级（🟢健康/🟡可自修/🔴损坏）→ 报告归档，
  作为「定期巡检」层（本地运行，产物名 `健康巡检报告-*.md`）。

### 修复（5 项）

- neutralize-orphan 误伤健康文件（孤立判定过宽）；
- extract-turn 同 seq 丢内容（同 seq 多事件只取最后一个）；
- tail-renumber 崩溃（尾部非数字/空文件）；
- keep-ranges 静默输出错误 header（header 被当普通行）；
- 工具 exit 码不统一（成功/失败无法脚本判断）。

---

## [0.3.27] — 2026-10-24 · 发布前检查增强（每仓适用面配置 + 发布可追溯双向核对）

> 本版**不含产品行为变更**（规则/判定/退出码均不变）；改动只在发布前检查流程自身。

### 发布前工具（仓库内，不随包发布）
  理由（记 SKIP），语法检查可排除生成件片段；**未声明的检查照常执行**，配置损坏直接判失败（不静默放行）。
- **发布可追溯核对**：在干净克隆里用 npm 元数据 `gitHead` 与 tarball **逐字节双向核对**
  （补齐 tarball → 提交树的反向比对）；`gitHead` 缺失或绑定提交不可达的版本如实标注"无法判定"，不冒充通过。
- 自检负对照 21 → 26 项（新增适用面 5 项：排除生效、未声明仍判红、标注即不执行、坏配置判失败）。

---

## [0.3.20] — 2026-10-20 · 大会话（>536MB）修复 + 文案中性化

- **`log-reader` 按行 Buffer 解码**：不再把整份日志字符串化，避免 `ERR_STRING_TOO_LONG`（>536MB 会话此前直接失败）
- **`repair` 流式分块重建 `.jsonl.zstd`**：帧 1 = header、正文分块多帧（均带 checksum），逐帧 roundtrip 校验；同样不再构造整份大字符串
- 文案中性化：README（中/英）"事故记录/incident log" → "案例记录/case log"
- 行为不变（规则/判定/退出码不变）

---

## [0.3.19] — 2026-10-20 · v4 契约补充最小集（5 条硬规则）

- **G4 未知历史事件声明式可忽略**：`ignorable: true` 的未知类型不再硬拒（白名单可注入）；未登记仍告警并阻断
- **S10 `sourceEventSeqs` 元素类型硬断言**：存储形态仅允许非负整数或官方区间对 `[start,end]`；解码后必须全为非负整数
- **I2 `seedLength` 语义**：= 继承事件条数（非字节）；`parentSession` 存在且缺失/0 视为合法（依据官方 `isSeeded` 语义）
- **P5 carrier 两段配对**：写侧第 2 段 `sourceEventSeqs[0]` = 第 1 段 seq；读侧兼容早期写法
- **A1 「在位可还原」只认结构化字段**（`archiveRef`/`archive`/`externalized.*`），不再从自由文本推断路径；提供归档根时校验文件/行/sha256，缺根标记 unverifiable

**验证**：377 项测试通过；408/多份真实语料 v3 会话违规签名零变化（472=472）；多份真实语料中 34 份含归档指针、271,538 条记录可还原 100%

---

## [0.3.18] — 2026-10-15 · 会话格式 v4 适配（issue #2 / PR#3）+ Windows 路径判定修复（issue #1）

- **会话格式 v4（DSH 0.2.x）**：按格式版本分派规则，\`tool/result\` 的 \`role\`、\`system/message\` 的 \`source.kind\` 按 v4 语义判定
  ⇒ 修复 v4 健康会话上的 E6/E9 误报（多份真实语料真实 v4：E6 2898→0、E9 22→0、H2 8→0）；v3 规则判据零改动（15 份真实 v3 日志违规集一致）
  （贡献：PR#3 · 木马）
- **Windows**：\`header.cwd\` 绝对路径判定改为平台感知（posix ∥ win32），修复 Windows 上对所有会话误报 H2（issue #1）
- 写前校验：\`validateAppend()\` 在真实 v4 上通过（不再误拒），v3 形状仍按 v3 拒
- 测试：246 passed / 2 skipped / 0 failed（含新增 v4 + H2 用例）

---

## 0.3.6 — 2026-08-30 · T2 规则盲区修复（非 chunk 引用 + usage 前提）

### 事故（2026-08-30 第二层根因）

- 某真实会话 neutralize 后仍报错：6 个 error 级 T2 跨 step 引用。
- 精查该会话：sourceEventSeqs 2011 个引用 = 2001 同 step chunk + **10 个非 chunk**
  （assistant/message、tool/call、tool/result、step/end、step/start 各 2）——DSH resend
  在 step 未关时把旧 step 整段引用进新消息。
- **官方 `dsh-token-meter/lib/index.js:644`：非 chunk 引用直接 throw `is not assistant/chunk`**
  （:640 非更早 / :641 重复 / :644 非 chunk / :645 跨 step，四查全 throw）。
- 我们 0.3.5 的 T2 规则写 `continue`（注释"非 chunk 官方跳过"）——**假设错误** →
  磁盘 check 全绿、实机必崩；clip-crossstep 同样错误保留非 chunk 引用。

### 修复

- **关键区分（官方 :592 前提）**：`_estimateProviderAssistant` 只在
  `event.data.usage !== undefined && nextHeader !== undefined` 时被调用——
  **replace marker（空内容、无 usage）根本不走 source 检查**，其非 chunk
  sourceEventSeqs 是 S5 遮蔽语义、合法且必需，**不可裁剪**；只有带 usage 的
  append 消息才检查/裁剪。
- T2 规则 + clip-crossstep 都加 usage 前提；非 chunk 引用改报 error（原 continue）。
- 某真实会话修复：只裁剪一条跨 step 引用（2011→2001，去掉 10 个非 chunk），
  5 条 replace marker 不动；复检 0 违规。

### 铁律沉淀

- **规则必须逐字镜像官方源码**——凡注释写"官方跳过/官方不管"的，先打开官方源码
  确认，别猜（本事故就是"猜官方跳过"猜错的）。

## 0.3.6 补充核查（2026-08-30）

- 全量历史会话核查：**error 级违规 0**（T1/T2/I1/S9 全清）。
- 该会话遗留的 0.4.6 时代 turn-null marker 已在前序 neutralize 中处理；跨 step 引用已 clip（2011→2001）。
- 说明：0.3.6 的 T2 usage 前提修复后复扫，replace marker（无 usage）的 sourceEventSeqs 不再误报——S5 遮蔽语义合法引用保留。
