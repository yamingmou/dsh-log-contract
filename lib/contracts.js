/**
 * dsh-log-contract · lib/contracts.js
 *
 * DSH 会话日志契约规则目录（spec）。
 *
 * 规则集来源：
 * - 历史会话日志的实测事故与契约缺口（持久化 / 客户端引擎 / 插件语义三层）
 * - `@deepseek-ai/dsh-session@0.1.0-rc.7` 官方源码逐行核对（见每条 `source`）
 *
 * 每条规则只描述"契约是什么"；具体判定逻辑在 `lib/validate.js`（离线体检）
 * 与 `lib/prewrite.js`（写前校验）中按 id 实现。severity：
 * - error   —— 违反即会话不可加载 / 写入会被拒（fail-loud）
 * - warning —— 合法但可疑（撕裂尾帧、未知 marker 前缀等）
 * - info    —— 事实性观察（压缩统计等）
 */

export const LAYER = {
  PERSISTENCE: 'persistence', // 持久化层：日志能被官方解码器完整重放
  ENGINE: 'engine', // 客户端引擎层：事件形状匹配客户端定义
  PLUGIN: 'plugin', // 插件语义层：marker 隐藏语义
  CONCURRENCY: 'concurrency', // 并发/写入者假设
  FRAMING: 'framing', // zstd 帧结构
  MIGRATION: 'migration', // 迁移预检层：官方 v0/v1/v2 → 当前格式的升级路径会不会拒（**独立维度**）
  ARCHIVE: 'archive', // 归档层：外置内容的**结构化指针**能否在位还原（**独立维度**：要归档根目录才能评估）
};

export const SEVERITY = { ERROR: 'error', WARNING: 'warning', INFO: 'info' };

/**
 * 契约规则目录。id 前缀：
 * - H  header / 会话头
 * - R  存储行 / chunk 行
 * - E  事件信封 / seq / type 词汇表
 * - S  surface（模型可见面）不变量 —— 事故核心层
 * - M  客户端引擎层
 * - P  插件 marker 语义层
 * - C  并发 / 写入者假设
 * - Z  zstd 帧结构
 * - G  迁移预检（migration gate，**独立维度**：官方迁移会不会拒；不进 ok/verdict）
 */
/**
 * （2026-09-14 实测）——**机读的漂移/未复核标注**。
 *
 * 核对结论：规则的 `source` 大量停在 `@deepseek-ai/dsh-session@0.1.0-rc.7` 的行号上，
 * 且其中 4 条（T2/P1/P2/C1）的**判定前提**在真宿主 0.1.5 上已不成立——此前**没有任何机制
 * 能发现**（`source` 只是人读字符串）。这里把它们变成机读字段，并由 `check` 抬头点名。
 */
export const SOURCE_DRIFT = Object.freeze({
  /** 出处停在 rc.7 行号、未在 0.1.5 上复核（清单见下）。 */
  drifted: Object.freeze(['T2', 'P1', 'P2', 'C1', 'I1', 'G3', 'R2', 'R3', 'E5', 'E6']),
  /**
   * **判定前提在 0.1.5 上不成立/无法判定**：
   * T2 token-meter 已改从 `event.data.stream` 重建（无 sourceEventSeqs/无 belongs to another step）；
   * P1/P2 载体已换成 `user/message + data.id`（无 data.editor）；C1 前提"无会话级排他锁"被
   * `session.lock` flock 租约证伪；T3/T4 半步需真机实验。⇒ 这些规则的结论**不可单独采信**。
   */
  premiseStale: Object.freeze(['T2', 'P1', 'P2', 'C1']),
  /** 明确"无法判定"、需要真机实验的条目（列出来是为了不假装覆盖）。 */
  undecidable: Object.freeze(['T3', 'T4']),
  note: '出处/前提漂移是**静默失真**：行为探针（lib/host-probes.js）负责机器可判的那部分，'
    + '其余在此显式列出，结论抬头必须带漂移清单与未复核清单。',
});

export const CONTRACT_RULES = [
  // ── H · header ──────────────────────────────────────────────────────────
  {
    id: 'H1',
    title: '首行为合法 JSON 且 type=session',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:1109-1126 (validateSessionHeader)',
    description: '会话日志首行必须是可 JSON.parse 的对象，且 type 为 "session"。首行损坏 = 整个会话不可读。',
  },
  {
    id: 'H2',
    title: 'header 版本与必填字段',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:1110-1125；已知格式版本 0/1/2/3/4（App 2.0.9 内置 v0→v1→v2→v3 迁移，SESSION_FORMAT_VERSION=3；DSH 0.2.x 追加 v3→v4，SESSION_FORMAT_VERSION=4）',
    description: 'header.version 必须为已知受支持版本（0/1/2/3/4）；未知版本报 H2。id 为字符串；createdAt 为非负安全整数；cwd 若存在必须为绝对路径（POSIX 与 Windows 盘符/UNC 形态均接受）；origin 只能为 "subagent"。',
  },

  // ── R · 存储行 ──────────────────────────────────────────────────────────
  {
    id: 'R1',
    title: '每行必须是合法 JSON',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: 'seq 缺口扫描；dsh-session-persistence-jsonl 读路径',
    description: '非空行无法 JSON.parse = 损坏行。帧边界产生的空行是合法的（跳过）。',
  },
  {
    id: 'R2',
    sourceVerified: false,
    title: 'chunk 行必须满足精确信封形状',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:922-971 (validateRow)',
    description: 'text-chunks / reasoning-chunks / tool-call-chunks 行必须精确为 {type, seq0, time0, data}，data 精确为 {turn, step, index, dt, texts|args}。损坏 = 整段 run 丢失且加载失败（fail-loud，无跳过逃生舱）。',
  },
  {
    id: 'R3',
    sourceVerified: false,
    title: 'chunk 行展开后成员 seq/time 安全',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:964-969',
    description: '展开后成员 seq 与 time 必须保持安全整数（seq0+len-1 与逐 gap 累加的 time 不溢出）。',
  },
  {
    id: 'R4',
    title: '读取/解析容错：单文件损坏不得抛出、不得中断枚举与汇总',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '2026-10 实测：一个截断 zstd 帧让会话读头抛 ERR_OUT_OF_RANGE，逐会话读头的聚合/枚举能力整体失败（33 天内数百次）；根因之一是帧扫描的块头 3 字节越界读（readUInt32LE 读了 4 字节）',
    description: '**读取/解析入口的行为契约**（判在 rules self-test，不是逐文件判据）：任何单文件**内容级**异常（截断帧、损坏行、坏 chunk 行、空文件、非法 JSON）都必须降级为**结构化结果**——返回 null / 逐行 error 标记 / 帧事实（frameInfo.error / torn / tailStatus / unreadableRows），可被调用方统计；**不得抛出异常**中断"枚举 N 个会话"这类汇总能力。IO 级异常（文件不存在/无权限）不在本条范围（照常抛给调用方处理）。违规样本（截断/损坏文件）必须"判红"（R1/R2/Z1/Z2 或结构化 null + 计数）而不是抛栈；合规样本（健康文件）必须全绿。覆盖入口：读头 readSessionHeader、全量读取 loadSessionLog、尾部查询 tailSeq、帧扫描 scanZstdFrames。',
  },
  {
    id: 'R5',
    title: '汇总/枚举类 API 逐项隔离（per-item try/catch + 失败计数）',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '2026-10 实测：单文件炸整表的第二个根因——聚合循环"一项坏 ⇒ 整批抛"，既无逐项 try/catch 也无失败计数（坏项不可见、整体不可用）',
    description: '聚合/汇总类 API（逐事件扫描、工具调用审计、逐项配对导出等）必须**逐项**隔离失败：单项异常只丢该项并**计数**（如 skipped/unreadable），整体结果照常返回。违规样本（构造一个读取即抛的畸形事件）必须让 API 返回"结果 + skipped≥1"且不抛；合规样本必须 skipped=0。⛔ "整体抛出"或"静默吞掉且不可统计"都算违规。',
  },

  // ── E · 事件信封 ────────────────────────────────────────────────────────
  {
    id: 'E1',
    title: '每个事件携带非负安全整数 seq',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:295-298 (isEventSeq)、:1453-1459 (append 信封)',
    description: '事件信封为 {type, seq, time, data, ...surfaceMetadata}；seq 必须是非负安全整数。',
  },
  {
    id: 'E2',
    title: 'seq 严格连续（单写入者假设）',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:398 (planSurfaceEvent "not contiguous")',
    description: 'seq 必须从 0（或窗口 baseSeq）严格连续递增。缺口/倒退 = 违反单写入者假设（多实例共享存储并发写的痕迹），加载时直接 throw。',
  },
  {
    id: 'S9',
    title: '文件物理序 seq 单调（多写入者交织现场特征）',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '2026-08-28 实锤（某真实会话）：文件物理序出现回退（大→小→更大）；单进程 appendCore 断言 seq==cursor+i 且按 id 串行化不可能写出',
    description: '按文件物理行序要求展开后事件 seq 严格单调递增。E2 在排序后检查（loadSessionLog 会 sort），物理序倒退被掩盖；S9 在排序前按行序检查，非单调 = 多写入者/旧光标回放交织的直接现场证据，加载会被拒。本版起**判定不变**，额外输出诊断分类（old-cursor-replay / concurrent-writer / format-mix）+ 置信度 + 判定式，并提示"疑似旧内存态或并发写者，建议 loaded=no 重载后再写"；分类是提示，不改变是否判红。',
  },
  {
    id: 'S10',
    title: 'sourceEventSeqs 元素必须是（解码后的）非负整数；存储形态只允许官方区间对',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session@0.2.0-rc.2 lib/index.js:963-999（encodeSeqRanges：连续 ≥3 才压缩成 `[start,end]`，即 v3+ JSONL 的存储形态）、:1000-1026（decodeSeqRanges/assertSeq：元素必须是非负安全整数，区间对只允许 `[start,end]` 且 start ≤ end、解码后严格递增）',
    description: '所有事件的 `sourceEventSeqs`（**含非 surface 类型与 ignorable 未知插件事件**）原始存储形态只允许两种元素：非负安全整数、或官方区间对 `[start,end]`；经官方 `decodeSeqRanges` 解码后必须全部是非负安全整数。解码后仍为数组/非整数 = 契约违规（投影层/restore/重写路径会把它静默当成 seq，实测 v4test 即如此）⇒ 判红并给出该事件的 seq/行号。注意：`[a,b]` 本身是 v3+ 的**合法存储形态**（大规模真实语料真实会话里 265 处，全部可解码），不得误报；判红点是「解码后仍非整数」与「非官方区间对形态」。',
  },
  {
    id: 'I1',
    sourceVerified: false,
    title: 'inbox seed 相对重放（fork 边界孤儿 spliced）',
    layer: LAYER.ENGINE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-agent lib/types/inbox.js:155-178 (apply/validate)；2026-08-28 实锤（某两个真实会话）：fork 边界 removedCount=1 孤儿',
    description: '从 header.seedLength 起重放 agent/inbox/spliced，next-turn/next-step 双队列；start+removedCount 不得超过队列长、不得产生重复 pending id。fork 时"移除父待处理提示词"的 splice 假设父会话 inbox，子会话 seed 相对空 inbox 上非法 → resume 被拒（invalid persisted inbox splice）。',
  },
  {
    id: 'I2',
    title: 'seedLength = 继承事件条数（不是字节数）；parentSession ∧ seedLength∈{缺失,0} 合法',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session-format-v0-to-v1@0.2.0-rc.2 package/lib/index.js:1707（`seedLength` → `inheritedEventCount`，缺省 0）、:1720（`isSeeded = seedLength !== undefined`）、:1517-1520（"Session inheritedEventCount exceeds its event count" / "unseeded Session inheritedEventCount must be 0"）；v4 运行时头禁该字段：dsh-session@0.2.0-rc.2 lib/index.js:1040（"session header has invalid field \\"seedLength\\""）',
    description: '`header.seedLength` 的语义被钉死为**继承事件条数**（官方 `inheritedEventCount`），不是字节数、不是行数。判据：① 若存在必须是非负安全整数；② `seedLength > 展开后事件数` ⇒ error（官方解码/迁移直接抛 "inheritedEventCount exceeds its event count"）；③ 文件版本 ≥4 时该字段必须不存在（v4 运行时 header 校验拒）。**`parentSession` 有值 ∧ `seedLength` 缺失或 0 ⇒ 合法**：`parentSession` 只记血缘，是否 seeded 由 `seedLength` 字段是否存在决定（`isSeeded = seedLength !== undefined`；只有 unseeded 才要求 inheritedEventCount === 0）——实测大规模真实语料 v3/v4 头带 `parentSession` 且无 `seedLength`（`isSeeded:false`）仍正常加载，不能判违规。真实读数（真实语料样本）：带 `seedLength` 的样本全部 ≤ 展开后事件数，与"继承事件条数"语义一致。',
  },
  {
    id: 'E3',
    title: 'type 必须在已知词汇表内（或带 ignorable 标记）',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:1046-1049 (KNOWN_SESSION_EVENT_TYPES 注释)',
    description: '词汇表外的 type 会被持久化读路径拒绝，除非事件带信封级 ignorable 标记（新版本 harness 写入的日志）。插件事件（如 retrace marker 以 assistant/message 承载）不在词汇表外——它们复用核心类型。',
  },
  {
    id: 'E4',
    title: 'data 与 surface 元数据必须 JSON 无损',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:1446-1450 (snapshotJsonValue 双快照)',
    description: 'append 热路径对 data 与 surfaceMetadata 各做一次 lossless-JSON 全量校验；非 JSON 安全值（函数/循环引用/非有限数）写入前即被拒。',
  },
  {
    id: 'E5',
    sourceVerified: false,
    title: '禁用遗留词汇',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:1273-1277 (assertSupportedRequestHeader)',
    description: 'request/header-delta 与 reason=fallback 的 request/header 是已删除的遗留格式。注意（订正 E5）：宿主 Session.append/appendLines 不看 type ⇒ 写入会成功、下一次读取才炸（依据 dsh-session@0.1.5-rc.1 lib/index.js:1170-1210 / persistence-jsonl:3046-3073），不是写入即被拒。',
  },
  {
    id: 'E6',
    sourceVerified: false,
    title: '消息类事件消息形状',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:1242-1266 (assertMessageEventShape)；v4：dsh-session@0.2.0-rc.2 src/index.ts:331-381',
    description: 'user/message、assistant/message、tool/result 必须携带具名 message（非空 id、正确 role、合法 source、content 数组；assistant 需 model source，tool/result 需 tool source 且 toolCallId 匹配）。v0–v3：tool/result role 为 user 且恰含一个 tool-result 块；v4：tool/result role 为 tool、不得含 tool-result 包装块、message.toolCallId 等于 source.callId，新增 developer/message（role developer），且任何消息 source.kind 不得为 plugin。',
  },

  // ── S · surface 不变量（事故核心层）────────────────────────────────────
  {
    id: 'S1',
    title: 'surface 候选类型必须携带 surfaceOp',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:312-317 (surfaceOpOf)',
    description: 'user/message、assistant/message、tool/result（v3 起含 system/message，v4 起含 developer/message）是 surface-eligible 类型，缺 surfaceOp 即违反契约。',
  },
  {
    id: 'S2',
    title: '非 surface 类型不得携带 surface 元数据',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:307-311 (surfaceOpOf)',
    description: '词汇表内非 surface-eligible 类型带 surfaceOp / sourceEventSeqs = 违反契约。',
  },
  {
    id: 'S3',
    title: 'append 的 sourceEventSeqs 契约',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:401-407、:320-337 (assertProvenance)',
    description: 'append 以空 shadowed 集校验：sourceEventSeqs 若携带必须满足 assertProvenance（数组、无重复、全部引用更早事件）；任何违规即写入被拒。',
  },
  {
    id: 'S4',
    title: 'replace 操作数与范围合法性',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:300-303 (isReplaceOp)、:339-350 (replacementRange)',
    description: 'replace 必须是精确的 {op:"replace", start, end}（v0–v2）或 {op:"replace", startSeq, endSeq}（v3/v4）；端点必须存在于当前 surface 节点且 startIdx ≤ endIdx。',
  },
  {
    id: 'S5',
    title: 'replace 的 sourceEventSeqs 必须完整覆盖被替换节点',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:335-336 (assertProvenance)；复盘事故第 1 次尝试',
    description: '★ 写前校验核心规则：sourceEventSeqs 必须包含每一个被替换（shadowed）的 surface 节点，缺一个 = 会话加载被拒（SessionPersistenceCorruptionError）。2026-08-25 事故第 1 次尝试（清空 sourceEventSeqs）正是违反此规则。',
  },
  {
    id: 'S6',
    title: 'sourceEventSeqs 自身约束',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:320-333 (assertProvenance)',
    description: 'sourceEventSeqs 存在时必须为数组、无重复、全部引用更早事件（< 当前 seq），且除 assistant/message 外不得为空。',
  },
  {
    id: 'S7',
    title: 'tool/result 替换仅允许单节点内容改写',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:369-395 (assertToolResultRewrite)',
    description: 'tool/result 的 replace 必须恰好重写 1 个当前节点、目标是 tool/result，且除 message.content 外不得改动任何字段。',
  },
  {
    id: 'S8',
    title: '整日志 foldSurface 可重放',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session lib/index.js:444-455 (foldSurface, v3)；v0/v1/v2 用本地等价实现 lib/legacy-fold.js（rc.7 lib/index.js:229-455 逐条移植）',
    description: '终验：按被检文件 header.version 选折叠器（v3 → 官方 foldSurface；v0/v1/v2 → 本地 legacyFoldSurface），不抛 = 持久化层通过。S1–S7 任何一条违反都会在此暴露。注意 0.1.5 的官方 foldSurface 是 v3 语义（replace 用 startSeq/endSeq、assistant/message 禁 sourceEventSeqs），对旧格式文件会误报，不可借用。',
  },

  {
    id: 'T1',
    title: 'token-meter 配对：assistant/message 与 step/end 必须匹配当前打开的 step/start',
    layer: LAYER.ENGINE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-token-meter lib/index.js:566-625 (_foldEvent)',
    description: 'token meter 折叠要求 assistant/message 与 step/end 与打开的 step/start（turn/step 完全一致）匹配；违反即 /compact 与压力测量永久失败。retrace 的 turn-null 编辑/撤回 marker（空 assistant/message replace）命中此条——foldSurface 认可其合法性但 token meter 崩溃（M1 只约束 append 形态的盲区），压缩前需清理。',
  },
  {
    id: 'T2',
    premiseStale: true,
    sourceVerified: false,
    title: 'token-meter 源引用：assistant/message 的 sourceEventSeqs 引用的 chunk 必须同 turn/step',
    layer: LAYER.ENGINE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-token-meter lib/index.js:634-650 (_estimateProviderAssistant，:645 belongs to another step)',
    description: 'token meter 重建 provider 输出时，逐条检查 assistant/message 的 sourceEventSeqs：指向 assistant/chunk 的引用必须与消息同 turn/step，且 seq 更早、不重复；跨 step 引用 → 官方抛 belongs to another step → 每次事件追加都重抛（consumedEvents 不前进）→ 刷屏压垮 host（2026-08-30 实测：某真实会话的 chunk 源引用跨 step 7/8/9）。T1 只查 step 配对不查源引用，此条补盲区；修复用 fix --clip-crossstep。',
  },
  {
    id: 'T3',
    title: 'step 节点 key 唯一（同 turn 内 step/start 的 step 号不得复用）',
    layer: LAYER.ENGINE,
    severity: SEVERITY.ERROR,
    source: '复盘 2026-09-02 渲染层白屏事故：客户端渲染节点 key = turn:step，冲突 → React 渲染死循环（由离线自查脚本判出）',
    description: '客户端渲染消息列表从事件流构建节点，节点 key = data.turn:data.step。同 turn 内两个 step/start 的 step 号相同 → key 冲突 → React 渲染死循环 → 白屏/不展示（实测：同一 turn 内两个 step/start 复用 step 95/1，一个来自正常轮、一个来自编辑块；后续全量扫描又发现多个同型冲突）。修复：同 turn 内 step 递增、整块重编号（含块内 chunk/tool/assistant）。',
  },
  {
    id: 'T4',
    title: 'step/消息本体 turn 缺失（null/undefined）→ 渲染死循环',
    layer: LAYER.ENGINE,
    severity: SEVERITY.ERROR,
    source: '复盘 2026-09-01 D8 事故：retrace 0.4.17 编辑块 turn:null（离线自查脚本判致命）',
    description: '客户端渲染状态机对 turn=null 的 step/start|step/end|assistant/message 无法归属任何 turn → 渲染死循环 → 白屏「载入历史」（实测：编辑块的 step/start + marker + step/end 连续若干行 turn 全为 null）。user/message 天然无 turn 不查；chunk 坐标可缺失不查。step/消息本体必须带真实 turn 号。',
  },
  {
    id: 'T5',
    title: 'turn/end 必须带 data.reason.kind',
    layer: LAYER.ENGINE,
    severity: SEVERITY.ERROR,
    source: '官方 dsh-agent-loop lib/index.js:620（turn/end = {turn, reason:{kind}}）；malformed turn/end 事故（2026-09-02，由离线自查脚本判出）',
    description: '官方 validation 强制 turn/end 的 data.reason.kind 存在（kind ∈ completed|max-tokens|blocked|aborted|error|interrupted）。缺失 = malformed → 官方 SessionPersistenceCorruptionError → 会话加载失败。实测：retrace 情形③信封 turn/end 漏 reason → 每次编辑后加载失败（已修 0.4.18）。',
  },
  {
    id: 'E7',
    title: 'ignorable 未知 type 合法性（带被忽略标记的未知事件须有消费者）',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.WARNING,
    source: '实测 2026-09-09 T2（E3 ignorable 无合法性校验 = 后门）',
    description: '未知 type + ignorable:true 被读路径接纳但无人消费 = 静默垃圾。排除已知消费者白名单（retrace/marker、retrace/goal-marker、message-editor/ 前缀等 retrace 客户端消费的插件 marker）后，其余 ignorable 未知事件报 warning。',
  },
  {
    id: 'E8',
    title: '事件信封键白名单（多余键：seed/restore 路径会拒）',
    layer: LAYER.PERSISTENCE,
    // 候选规则 + 探针订正：宿主 `assertSessionEventEnvelope`（dsh-session@0.1.5-rc.1
    // lib/index.js:849-861）确实拒多余键，但其**唯一调用点是 Session 构造器的 seed 路径**
    // （:1063-1068）；JSONL **load 路径**（`adoptSessionEvent`）实测**容忍**（探针 p5 钉住）。
    // 故本规则按 **warning** 报（不影响"可加载"，但该日志作为 seed/restore 输入会被拒）。
    severity: SEVERITY.WARNING,
    source: '@deepseek-ai/dsh-session@0.1.5-rc.1 lib/index.js:849-861（assertSessionEventEnvelope）+ :1063-1068（唯一调用点=seed 路径）；load 路径容忍见行为探针 p5',
    description: '事件对象只允许 7 个信封键（type/seq/time/data/surfaceOp/sourceEventSeqs/ignorable）。实测反例指出"宿主拒、旧契约 0 违规"；行为探针进一步订正口径：**load 路径容忍、seed/restore 路径拒** ⇒ warning。',
    candidate: true,
  },
  {
    id: 'E9',
    title: 'system/message 的 source 契约（v3 plugin / v4 system-prompt）',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session@0.1.5-rc.1 lib/index.js:942-944（"must have plugin source"）；角色表 :917-926；v4：dsh-session@0.2.0-rc.2 src/index.ts:360-364（"must have system-prompt source"）',
    description: 'v3 新增的 system/message：role 必须为 system，source.kind 必须为 plugin 且 plugin 非空。实测（反例）：source.kind=\'user\' 宿主拒、旧契约 0 违规 ⇒ 漏检。v4（v3→v4 迁移把 @deepseek-ai/dsh-system-prompt 改写为生产者自有 kind）：source.kind 必须为 system-prompt。',
    candidate: true,
  },
  {
    id: 'E10',
    title: 'request/header 的 data.header 字段约束',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '@deepseek-ai/dsh-session@0.1.5-rc.1 lib/index.js:231-248（validateSessionEventData：omit header.system / omit empty tools / omit empty adapterDefaults）',
    description: 'request/header 必须省略 header.system（系统提示改走 system/message）、空 tools、空 adapterDefaults。实测（反例）：带 header.system 的写入宿主拒、旧契约 0 违规 ⇒ 漏检。',
    candidate: true,
  },
  {
    id: 'E11',
    title: 'seq 由日志层分配：写侧不得自造（省略 seq，或必须等于 nextSeq）',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '官方 append 信封按日志层连续光标分配 seq（dsh-session lib/index.js:1453-1459 append 信封、:398 planSurfaceEvent "not contiguous"）；实测两类破坏：① 生产者自行生成 seq 写入 ⇒ E2/S8 类红；② 删除两行不重编号 ⇒ 缺口',
    description: 'seq 的唯一合法来源是**日志层的连续光标**（写入时分配）。写侧（prewrite）拟写事件**不携带 seq**（由校验器赋 nextSeq），携带时必须等于 nextSeq，否则 E11 拒绝——⛔ 生产者不得自造/自增 seq。文件侧的"写侧自造"痕迹由 E2（缺口/倒退）与 S9（文件物理序回退）判红：删行不重编号 = 缺口 ⇒ E2；自造/回放旧光标 = 与光标不连续或物理序回退 ⇒ E2/S9。离线单看一行无法知道 seq 是谁写的，故文件侧判据是"连续性/物理序"这条可判下界。',
  },
  {
    id: 'E12',
    title: '宿主加载边界信封：time 必须可解析、data 必须存在、ignorable 只能是 true',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '官方加载/种子边界 assertSessionEventEnvelope（dsh-session@0.2.0-rc.2 lib/index.js:1110-1130）：要求 type 为 string、seq 为非负安全整数且非 -0、time 为 number 且安全整数且非 -0、data !== undefined、ignorable 只能 undefined|true，多键白名单见 E8',
    description: '宿主在把事件装进会话（seed/restore/读取）时会校验**信封形状**，契约只查语法会漏掉一类"体检绿但会话打不开"的样本。判据：① `time` 必须是 number 且安全整数、不得为 `-0`（⚠️ ISO 字符串、缺失、`null`、`"2026-…"` 一律判红——这是真实盲区）；② `data` 必须存在（`undefined` 判红）；③ `ignorable` 若出现只能是 `true`；④ `seq` 不得为 `-0`（E1 的补强）。以上任一违反 ⇒ 宿主加载器抛 invalid event envelope。',
  },
  {
    id: 'E13',
    title: 'assistant/attempt 结算字段：turn/step 非负安全整数 + stream 数组',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '官方 assertAssistantSettlementShape（dsh-session@0.2.0-rc.2 lib/index.js:1156-1160，经 assertCurrentLlmShape 在加载/种子边界调用）：data.turn/data.step 必须为非负安全整数且非 -0，data.stream 必须为数组',
    description: '`assistant/attempt` 的 `data.turn` / `data.step` 必须是非负安全整数（`-0` 也算非法），`data.stream` 必须是数组；缺失或类型不符 ⇒ 宿主加载器直接拒绝（"invalid settlement fields"）。这是"只查 type 存在"会漏的第二类加载边界形状。',
  },
  {
    id: 'E14',
    title: '声明的 provider 必须有可用 adapter（环境可用性前置）',
    layer: LAYER.PERSISTENCE,
    severity: SEVERITY.ERROR,
    source: '实证：`agent turn failed … [NO_ADAPTER]: no adapter registered for provider "xiaomi-token-plan-cn"`——配了不存在的 provider，请求发出才失败（用户看到"断连"）；判据：会话里声明的 provider 必须存在于调用方提供的可用 adapter 集合',
    description: '会话声明的 provider（`request/header` 的 `data.header.config.provider`、`assistant/message` 的 `message.source.provider`）若不在**当前环境已注册的 adapter 集合**内 ⇒ 判红（提前暴露，不必等 turn 失败）。⚠️ 未提供可用集合时状态为 `unverifiable`（`summary.providerCheck`），不冒充通过；只在显式给出环境集合时判定（`check --providers a,b` 或环境变量 `DSH_LOG_CONTRACT_PROVIDERS`）。',
  },
  {
    id: 'Z3',
    title: '空会话文件（有 header 无事件）显式报出',
    layer: LAYER.FRAMING,
    severity: SEVERITY.WARNING,
    source: '实测 2026-09-09 T3（36 条规则全来自有内容事故,空态无覆盖）',
    description: '有 header 但零事件 = 异常空会话（新建即空或写入未落盘）。空态不在任何有内容规则的覆盖下,显式 warning 供人判断。**与文件版本无关**：v0–v4 一律判（v4 空壳同样报 Z3）；0 字节/无 header 的空文件另由 H1 判（首行不可解析）+ tailStatus=unknown。',
  },
  {
    id: 'P3',
    title: 'tool/call ↔ tool/result 配对完整性（考古 B1）',
    layer: LAYER.PLUGIN,
    severity: SEVERITY.WARNING,
    source: '考古方法 §2/§4.2（callId 配对，不可用"上一个 call"推断）',
    description: '每个 tool/call 的 data.callId 必须能在 tool/result 的 data.message.source.callId 中找到配对；孤儿 call（无 result）告警——中断/失败轮次可能产生孤儿（合法但要审计），考古提取将缺该输出。',
  },
  {
    id: 'P4',
    title: 'tool/result 输出结构可解析（考古 B2）',
    layer: LAYER.PLUGIN,
    severity: SEVERITY.WARNING,
    source: '考古方法 §2/§4.2（content 递归 text 结构）',
    description: 'tool/result 的 data.message.content 必须可递归解析（list[dict{type:text,text}] 或等价）；不可解析片段 = 考古提取将漏数据。空 content（失败/无输出）合法。',
  },
  // ── M · 客户端引擎层 ────────────────────────────────────────────────────
  {
    id: 'M1',
    title: 'turn/step 为 null 的 assistant/message 只能 replace，不能 append',
    layer: LAYER.ENGINE,
    severity: SEVERITY.ERROR,
    source: '复盘事故第 2 次尝试（rt.js:6816 崩溃）；实证 data.turn/data.step：正常消息为数字、插件 marker 为 null',
    description: 'data.turn/data.step 为 null 的 assistant/message（如插件 marker）只能以 replace 承载（走插件 marker 定义）；作为 append 会落进核心 assistant-step 定义，因 turn=null 发布 location data 导致客户端引擎崩溃。',
  },

  // ── P · 插件 marker 语义层 ──────────────────────────────────────────────
  {
    id: 'P1',
    premiseStale: true,
    sourceVerified: false,
    title: 'marker id 前缀必须被识别',
    layer: LAYER.PLUGIN,
    severity: SEVERITY.WARNING,
    source: 'retrace 插件 RENAME RULE（lib/client.js:29-44）；复盘事故',
    description: 'assistant/message 替换事件的 message.id 以 retrace- / message-editor- 为已知前缀。未知前缀 = 改名后未登记遗留前缀，旧 marker 的隐藏语义会断裂（软兼容丢失）。',
  },
  {
    id: 'P2',
    premiseStale: true,
    sourceVerified: false,
    title: 'marker 自身 seq 不得出现在自身 shadowed 集',
    layer: LAYER.PLUGIN,
    severity: SEVERITY.ERROR,
    source: 'retrace 插件 lib/client.js:393（"event and never a surface node"）',
    description: 'marker 的 sourceEventSeqs（= shadowedSeqs，驱动 CSS 隐藏）不得包含 marker 自身 seq——marker 节点由隐藏逻辑跳过，出现在 shadowed 集属于自指语义错误。',
  },
  {
    id: 'P5',
    title: 'carrier 两段配对：第 2 段 sourceEventSeqs 首元素 = 第 1 段（审计段）seq',
    layer: LAYER.PLUGIN,
    severity: SEVERITY.ERROR,
    source: '仓库既有两段载体形状（test/semantics-v4.test.js:108-121：`compaction/prune` 审计段 + `user/message` replace 载体）；2026-10-20 实测（大规模真实语料） v3/v4：884 个载体按现役写法（审计段 seq 在 `sourceEventSeqs[0]`，全部 user/message）；另有 1,519 个载体按**早期写法**（首元素 = 区间起点、不引用审计段 seq；user/message 1,022 + tool/result 497）⇒ 读侧必须两种都认；对照官方 compaction 的 `compaction/summary` 引用是另一形状（`[compaction/start, compaction/summary, …]`，15 例），不属本条',
    description: '两段载体（第 1 段 = `compaction/prune` 审计段，带 `data.shadowedRange`/`shadowedSeqs`；第 2 段 = 紧随其后的 surface replace 载体）的配对规则：第 2 段 `sourceEventSeqs[0]` 必须等于第 1 段的 seq（现役写法），其余元素覆盖被遮蔽节点。**读侧容错（两种写法都认）**：① 现役 `[审计段 seq, ...被遮蔽节点]`；② 早期 `[区间起点, ...被遮蔽节点]`（不引用审计段 seq——实测真实语料 1,519 个载体即此写法，若判红会全成"孤儿"）。只有"审计段 seq 在中间位且首元素既非审计段也非区间起点"、或"紧邻审计段却既不引用它、首元素也不是区间起点"才报 error。**写侧**（prewrite）按现役写法严格校验：拟写载体若紧邻审计段，`sourceEventSeqs[0]` 必须是该审计段 seq，否则拒绝（早期写法在写侧被要求升级）。',
  },

  // ── C · 并发 / 写入者假设 ───────────────────────────────────────────────
  {
    id: 'C1',
    premiseStale: true,
    sourceVerified: false,
    title: 'seq 缺口/倒退提示多写入者',
    layer: LAYER.CONCURRENCY,
    severity: SEVERITY.WARNING,
    source: 'dsh-session-persistence-jsonl appendLines 无锁（:1200-1227），全仓无会话级排他锁',
    description: '离线体检无法直接观测跨进程竞态，但 E2 暴露的缺口/倒退即是"≥2 个 Host 进程共享同一 session 目录并发写"的后果。单实例部署不触发。',
  },

  // ── Z · zstd 帧结构 ─────────────────────────────────────────────────────
  {
    id: 'Z1',
    title: 'zstd 尾帧撕裂',
    layer: LAYER.FRAMING,
    severity: SEVERITY.WARNING,
    source: 'zstd 帧布局（dsh-session-persistence-jsonl 多帧）',
    description: '尾帧不完整（torn）：可能正在写入（in-flight）或文件被截断。若这是唯一异常，通常可等待写入完成；若持续存在则是截断证据。',
  },
  {
    id: 'Z2',
    title: 'zstd 帧解码失败 = 单帧全损',
    layer: LAYER.FRAMING,
    severity: SEVERITY.ERROR,
    source: '多帧单帧全损 → 整会话不可读',
    description: '任一帧解码失败（磁盘 bitrot / 传输截断 / 并发写撕裂）即整会话不可读；帧越多，单帧损坏下丢失概率线性上升。',
  },
  {
    id: 'Z4',
    title: '首帧必须恰好一行 header',
    layer: LAYER.FRAMING,
    severity: SEVERITY.ERROR,
    source: '宿主 assertZstdHeaderFrame（0.1.5-rc.2 lib/index.js:2184）：首帧非"恰好一行"即抛',
    description: '官方写盘形状是 header **独占第一帧**。首帧装多行时宿主抛错，且抛点在 listArtifacts **遍历全库**、无 per-session 容错 ⇒ **整个客户端起不来**（2026-09-16 真机事故：有人把整份日志重压成单帧写回）。**2026-11 阶梯对照实证：这是"会话消失/点不开"的唯一硬门**（同内容 64MB、首帧塞 63 行 ⇒ host 日志 `session header is missing` ⇒ 不可见；首帧 1 行则 60.57MB 也正常）。',
  },
  {
    id: 'Z5',
    title: '多行日志不得压成单帧',
    layer: LAYER.FRAMING,
    severity: SEVERITY.ERROR,
    source: '官方形状：header 第一帧 + 事件批次逐帧追加',
    description: '把整份日志重压成 1 帧会同时触发 Z4；任何"重写会话"的路径都必须**保形**（逐帧解、逐帧回写，或走宿主写入器），不得整体重压缩。',
  },
  {
    id: 'Z6',
    title: '尾部完整性必须显式声明（tailStatus: complete|truncated|interrupted|unknown）',
    layer: LAYER.FRAMING,
    severity: SEVERITY.WARNING,
    source: '2026-10 实测口径边界：体检只保证"已读到的事件自洽"，最后一帧被切掉仍可能 ok=true；判定实现见 lib/log-reader.js deriveTailStatus（与宿主 readZstdPrefix"保留完整记录、丢弃未写完尾帧"语义对齐）',
    description: '每次体检必须给出机器可判的 `tailStatus`（`complete` 尾部完整｜`interrupted` zstd 尾帧撕裂=写入中断/进行中，宿主可恢复｜`truncated` 末行记录被切断｜`unknown` 帧解码失败/空文件/不可读）。**口径边界**：`ok=true` 只保证"已读到的事件自洽"，**不保证尾部完整**——判读尾部请用 `check --json` 的 `summary.tailStatus`（库级 `validateSessionLog()` 返回值另有顶层 `tailStatus`）。非 complete 时显式报 warning（⛔ 不翻转 ok：撕裂尾帧在宿主读取器语义下是可恢复的边写边读态，见 Z1；真损坏由 Z2/R1 判 error）。离线无法区分"写入中被读到"与"写完前进程中断"（字节形态相同）⇒ 都归 `interrupted`。',
  },

  {
    id: 'Z7',
    title: '单帧尺寸（工程提示：>8MB warn；>32MB BIG32）；可见性硬门是 Z4',
    layer: LAYER.FRAMING,
    severity: SEVERITY.WARNING,
    source: '2026-11 阶梯实验（7 档：4.07/8.21/15.44/22.18/32.80/49.44/60.57MB，同内容仅改单帧大小）⇒ 侧栏可见/可打开全部正常、console error 0；**大帧本身不导致会话消失**。真悬崖=Z4（首帧≠1 行 header ⇒ 不可见/点不开，同内容 64MB 首帧 63 行对照实证）。阈值为本包工程纪律：>8MB 共 15 帧/8 个在写 v4 大会话（最大 26.4MB），无 >32MB',
    description: '任一 zstd 帧的**压缩后字节数**（`scanZstdFrames()` 的 `size`）超阈值即给**工程提示**：>8MB ⇒ warning；>32MB ⇒ BIG32 提示；**⛔ 不参与 ok / 退出码（不是功能阻断线）**。**可见性硬门是 Z4（首帧必须恰好一行 header）**。阈值集中在 `lib/checks.js` 的 `FRAME_SIZE_LIMITS` / `FRAME_SIZE_SEVERITY` 常量块；理由：单帧越大 ⇒ Z2「单帧全损」一次丢得越多、读取内存峰值越高；宿主写盘按批次分帧，缩短批次即可。判据实现 `lib/checks.js` `frameMetadataViolations()`。⚠ 归因修正（2026-11 阶梯实验）：此前"大帧致会话消失"的结论**已推翻**，不要把 8MB 当功能阻断线。',
  },
  {
    id: 'Z8',
    title: 'zstd 帧校验和必存（descriptor 的 Content_Checksum 位）',
    layer: LAYER.FRAMING,
    severity: SEVERITY.ERROR,
    source: '2026-11 实测反例（校验和缺失；zstd descriptor bit 2）；zstd 帧头 descriptor bit 2 = Content_Checksum；本包写回路径 lib/repair.js 用 ZSTD_c_checksumFlag=1；2026-11-05 真实语料实测（1,551 会话/约 25.8 万帧）：17 帧（10 个 2026-09-27 老 v3 会话）缺该位、v4 会话 0 例',
    description: '每一帧的 descriptor 必须置 `Content_Checksum` 位（bit 2），即帧尾带 4 字节 xxhash64；缺位时帧内容无法自证完整（bitrot/截断只有解码失败才暴露，宿主读路径**不校验** checksum，缺位不会被发现）。**按文件格式版本分档（闸门零误报，2026-11-05 判定）**：v4+ 帧缺位 ⇒ **error**（面向新格式/我方写入器）；v0–v3 帧缺位 ⇒ **warning**（历史写入器产物，宿主仍能正常加载，判 error 会把"能加载的老会话"误报成 broken —— 实测 10 个老 v3 会话 / 17 帧即此类）。判据实现：`lib/log-reader.js` `scanZstdFrames()` 逐帧解析 descriptor 并输出 `{start,end,size,checksum}`（向后兼容：仍可按 `[start,end]` 解构），`lib/checks.js` `frameMetadataViolations(frames, { fileVersion })` 判定。⚠️ ID 说明：本规则**不是** Z3——Z3 是既有「空会话文件」warning，语义与用例不动。',
  },

  // ── W · wire 消息流（模型请求序列）───────────────────────────────────────
  {
    id: 'W1',
    title: 'wire 流：tool 消息必须跟在带 tool-call 的 assistant 消息之后',
    layer: LAYER.ENGINE,
    severity: SEVERITY.ERROR,
    source: '2026-08-27 实锤：MiMo 等严格端点对悬空 tool 直接 INVALID_REQUEST（Messages with role "tool" must be a response to a preceding message with "tool_calls"）；marker 遮蔽 assistant(tool_calls) 而未盖住 tool/result、或中断回合重放重复 tool/result 写在 marker 之后都会产生',
    description: '按 surface 折叠顺序展开 wire 消息流：每个 role=tool 消息必须消费一个仍未满足的 assistant tool-call；不足 = 悬空（provider 拒绝）。常见来源：marker 范围漏盖 tool/result、重放重复事件。',
  },
  {
    id: 'W2',
    title: 'wire 流：user 文本不得插在 tool_calls 与其 tool 结果之间',
    layer: LAYER.ENGINE,
    severity: SEVERITY.ERROR,
    source: 'OpenAI 兼容端点对 tool 消息顺序的严格校验；DSH 序列化器将混合 user 消息展开为 text 在前、tool-result 在后',
    description: '当仍有未满足的 assistant tool-call 时出现 user 文本消息，会产生 [assistant(tool_calls), user(text), tool] 序列，严格端点同样拒绝。',
  },

  // ── G · 迁移预检（migration precheck；**独立维度**，不是"可加载"判定）──────────
  // 存在理由：官方把 v0/v1/v2 会话升到当前格式时会做一轮**迁移校验**，其规则比本工具的
  // "读取/折叠"规则集更严（官方原文见各条 source）。本工具判"可加载"≠"可升级"。
  // 这些规则只描述"官方迁移会不会拒"，因此 severity 固定 warning、layer 固定 migration：
  // 它们**不参与** ok / loadable / resumable / compactable，只喂 `migrationVerdict()`。
  {
    id: 'G1',
    title: '迁移预检：v0 源文件的 subagent/descriptor.data.version 必须为 3',
    layer: LAYER.MIGRATION,
    severity: SEVERITY.WARNING,
    source: '@deepseek-ai/dsh-session-format-v0-to-v1@0.1.5-rc.2 lib/index.js:1584-1586（assertReleasedEventPayload）：data.version !== 3 且源版本 === 0 → SessionFormatUnsupportedMigrationError("uses unsupported descriptor version N")；源版本 1/2 时官方提前 return（容忍）',
    description: '文件版本 0 且事件类型为 subagent/descriptor 且 data.version !== 3 → 官方 v0→v1 迁移直接拒绝（消息形如 `subagent/descriptor <seq> uses unsupported descriptor version 2`）；源版本 1/2 不受此条约束。',
  },
  {
    id: 'G2',
    title: '迁移预检：v0 源文件不得含词表外的历史事件类型（含 ignorable）',
    layer: LAYER.MIGRATION,
    severity: SEVERITY.WARNING,
    source: '@deepseek-ai/dsh-session-format-v0-to-v1@0.1.5-rc.2 lib/index.js:1580-1583（assertReleasedEventPayload）：RELEASED_V0_EVENT_DISPOSITIONS 里没有该 type → "format v0 contains unknown historical event type … migration refuses unknown historical events even when ignorable"',
    description: '文件版本 0 且事件 type 不在官方 v0 dispositions（本包 vendored 为 V0_EVENT_TYPES）内 → 官方迁移拒绝，**即使该事件带 ignorable:true**。E3 的 ignorable 豁免是**读取路径**语义（不改），本条只在迁移预检维度表达。',
  },
  {
    id: 'G3',
    sourceVerified: false,
    title: '迁移预检：v0 源 session/title 系列的 messageSeqs 必须引用更早的人类 user/message',
    layer: LAYER.MIGRATION,
    severity: SEVERITY.WARNING,
    source: '@deepseek-ai/dsh-session-format-v0-to-v1@0.1.5-rc.2 lib/index.js:2543-2556（assertTitleSources）：`session/title` 的 messageSeqs 为空 ⟺ source.kind === "user"；每个被引 seq 必须解析到 `user/message` 且其 `data.source.kind === "user"`，否则 "messageSeqs must cite earlier human user/message events" / "must be empty exactly for a user title"',
    description: '文件版本 0 且事件为 session/title 或 session/title-llm-request：messageSeqs 必须是数组；session/title 的"空数组 ⟺ 用户标题"必须成立；每个被引 seq 必须是更早的 user/message 且 source.kind === "user"。违反 → 官方升级到当前格式时拒绝。**应用面说明**：官方 `assertTitleSources` 与 turn/start 状态机同在 `assertReleasedArtifactRelationships`，由 v1→v2 在**变换后的 v1/v2 artifact** 上调用（`dsh-session-format-v1-to-v2/lib/index.js:104`）；对 messageSeqs 这类按 seq 索引 + 类型/source 判定的引用，变换保序保类型 ⇒ 在原始 v0 上判是必要条件的近似，实测 281 真实 v0 上 0 误报。',
  },
  {
    id: 'G4',
    title: '未知历史事件声明式可忽略（ignorable:true + 白名单）——迁移不得硬拒',
    layer: LAYER.MIGRATION,
    severity: SEVERITY.WARNING,
    source: '@deepseek-ai/dsh-session-format-v0-to-v1@0.2.0-rc.2 package/lib/index.js:1513-1535（assertReleasedArtifactCoordinates：`ignorableCurrent` 分支只在 allowLegacySteering=false 时生效；:1531 原文 "migration refuses unknown historical events even when ignorable"）、同处 `vocabularyNeutral` 参数（"whether unknown event types remain opaque"，未知类型按不透明事件保留的策略）',
    description: '未知历史事件（不在本包 vendored v0 词表内）若带信封级 `ignorable:true`，契约层按**声明式可忽略**处置：允许按声明丢弃并登记为 `acceptedDrop`，**不得**让整条迁移硬拒（这正是"每新增一类插件事件就卡死整条迁移"的根因）。消费者白名单可注入：`opts.ignorableWhitelist` / `createPreWriter({ignorableWhitelist})` / 环境变量 `DSH_LOG_CONTRACT_IGNORABLE_WHITELIST`（逗号分隔；元素为精确 type 或以 `/` 结尾的前缀），默认 = 已知插件消费者 `retrace/`、`message-editor/`。**未登记**的未知 ignorable 事件仍报 G4 warning（⛔ 不静默），且保持迁移阻断。G2 仍**原样保留**为"官方 v0→v1 会拒"的事实预检，不放宽；本规则只把"已声明可忽略且已登记"的事件从迁移阻断移入 `acceptedDrops`。实测：多份真实语料真实 v0 化石含 `retrace/goal-marker`（ignorable），默认白名单命中 ⇒ acceptedDrops，迁移不再被它阻断。',
  },
  {
    id: 'A1',
    title: '在位可还原只认结构化归档指针（archiveRef / archive / externalized.*）',
    layer: LAYER.ARCHIVE,
    severity: SEVERITY.ERROR,
    source: '归档指针口径的外部实测（2026-10-20）：只认 `archiveRef`/`archive`/`externalized.*`，⛔ 不得从自由文本 grep 路径；两版文本口径实测全错（原版 78.26%、只认绝对路径 2.04%）；大规模真实语料真实会话实测：大量结构化指针 个 → 按（目标,行）去重后 271,538 条记录，**可还原 271,538（100%）**、真实落空 0、行缺失 0、sha 不符 0；同批数据自由文本 `archive 第 N 行` 出现在 大量事件里（口径差近 20 倍）',
    description: '外置内容的"在位可还原"判定**只**从结构化字段取指针：`data.archiveRef` / `data.archive` / `data.externalized.archiveRef` / `data.externalized.archive`（校验元数据取同级 `archiveLine`/`sha256`）；⛔ **永不**从 `content`/`pointer`/散文模板等自由文本 grep 路径（实测两版全错：模板/示例会被算成引用，真实路径示例又被误计）。判据：目标文件存在 + `archiveLine` 行存在 + `sha256` 匹配 = 在位可还原；目标缺失/行缺失/sha 不符 = error；绝对路径失效但同名归档在归档根可解析 = `relocated` warning（re-home 未回写）。**按记录去重**：同一事件同时带 `archiveRef`(basename) 与 `archive`(绝对路径) 时按（目标,行）算一条记录——多处双字段指针即此类（其中 `/tmp` 绝对路径已失效者由 `archiveRef` 解析回 history 根，故真实落空 0，而不是把工具限制或旧路径算成内容缺失）。**独立维度**：需要归档根目录才能评估（`opts.archiveRoots` / `check --archive-root DIR`），未提供时结论为 `unverifiable`（不冒充通过，也不产生违规）。启用本维度后，真实缺失/行缺失/sha 不符是 **error**（红判据：在位可还原须 100%），会进 `ok` 与三档结论；`relocated` 只是 warning。',
  },
];

/** 按 id 取规则。 */
export function ruleById(id) {
  return CONTRACT_RULES.find((r) => r.id === id);
}

/** 生成 docs/CONTRACTS.md 的目录行（供文档维护）。 */
export function ruleTableRows() {
  return CONTRACT_RULES.map(
    (r) => `| ${r.id} | ${r.severity} | ${r.layer} | ${r.title} |`,
  ).join('\n');
}
