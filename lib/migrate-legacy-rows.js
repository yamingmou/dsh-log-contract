/**
 * lib/migrate-legacy-rows.js —— 既有行形状一次性迁移（`migrate-legacy-rows` 子命令）
 *
 * 背景：0.3.49 起"既有行缺 `time`"在写前校验里降级为 warning（不阻断用户撤回/编辑），
 * 但 `check` 仍会红（E12）——长期看该会话体检永远不过。本工具做**一次性迁移**：
 *
 * - **默认 dry-run**（不写盘）：逐行扫描，列出"会被修的行"（lineNo / seq / 原因 / 建议动作），
 *   人类摘要 + `--json`；
 * - `--apply`：备份（`<file>.bak-<ts>`）→ 只对**缺 `time` 的普通事件行**按物理顺序补数字
 *   `time`（取前一事件 `time` +1ms，保持单调）→ 写回（`.jsonl` 原样重排；`.jsonl.zstd` 走
 *   官方帧格式重建）→ 写后 `check` 复跑 +（若可用）`dshsk verify`；失败 ⇒ 回滚备份。
 *
 * 安全边界：必须显式 `--file`；仅接受普通文件；若 `lsof` 可见文件被打开（活会话）⇒ 拒绝；
 * 幂等：二次 `--apply` 无改动 ⇒ 不写盘、不再备份。
 */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { decompressZstd, loadSessionLog } from './log-reader.js';
import { rebuildZstdLines } from './repair.js';
import { validateSessionLog } from './validate.js';
import { CHUNK_ROW_TYPES } from './checks.js';

const ZSTD_MAGIC = 0xfd2fb528;

/** 读取会话文件为文本（.jsonl / .jsonl.zstd）；strict：不吞撕裂尾帧（写路径不做隐式截断）。 */
function readSessionText(file) {
  const buf = fs.readFileSync(file);
  const isZstd = buf.length >= 4 && buf.readUInt32LE(0) === ZSTD_MAGIC;
  const text = isZstd ? decompressZstd(buf, { allowTorn: false }).toString('utf8') : buf.toString('utf8');
  return { isZstd, text };
}

/** 文件是否正被打开（活会话）；lsof 不可用时返回 {checked:false, open:false}。 */
export function isFileOpen(file) {
  const r = spawnSync('lsof', ['-t', '--', file], { encoding: 'utf8' });
  if (r.error || r.status === null) return { checked: false, open: false };
  return { checked: true, open: String(r.stdout ?? '').trim() !== '' };
}

/**
 * 扫描可迁移行（纯分析，不写盘）。
 *
 * @param {{file: string, text: string}} input
 * @returns {{
 *   ok: boolean, reason?: string, lineNo?: number,
 *   format: 'jsonl'|'zstd', header: object,
 *   changes: Array<{lineNo:number, seq:number|null, reason:string, action:string, time:number}>,
 *   unsupported: Array<{lineNo:number, seq:number|null, reason:string, detail:string}>,
 *   lines: string[], updated: object[],
 * }}
 */
export function scanMigratableRows({ file, text }) {
  const lines = text.split('\n');
  if (lines.length < 2 || lines[lines.length - 1] !== '') {
    return { ok: false, reason: '文件不是"单个换行结尾"的 JSONL 形态（拒绝在不确定边界上改行）', format: file.endsWith('.zstd') ? 'zstd' : 'jsonl', header: null, changes: [], unsupported: [], lines, updated: [] };
  }
  let header;
  try {
    header = JSON.parse(lines[0]);
  } catch {
    return { ok: false, reason: 'header 行不是合法 JSON', lineNo: 1, header: null, changes: [], unsupported: [], lines, updated: [], format: file.endsWith('.zstd') ? 'zstd' : 'jsonl' };
  }
  if (!header || header.type !== 'session') {
    return { ok: false, reason: '首行不是会话 header（type 必须为 "session"）', lineNo: 1, header, changes: [], unsupported: [], lines, updated: [], format: file.endsWith('.zstd') ? 'zstd' : 'jsonl' };
  }
  const changes = [];
  const unsupported = [];
  const updated = [header];
  let prevTime = 0;
  for (let i = 1; i < lines.length - 1; i++) {
    const lineNo = i + 1;
    let value;
    try {
      value = JSON.parse(lines[i]);
    } catch {
      return { ok: false, reason: `第 ${lineNo} 行不是合法 JSON（拒绝在坏行上改）`, lineNo, header, changes: [], unsupported: [], lines, updated: [] };
    }
    const seq = Number.isSafeInteger(value?.seq) ? value.seq : null;
    if (value && CHUNK_ROW_TYPES.has(value.type)) {
      // chunk 行用 time0 承载时间；本工具不改（展开语义由读取层负责）
      if (value.time0 === undefined) unsupported.push({ lineNo, seq, reason: 'chunk-row-without-time0', detail: 'chunk 行的 time0 缺失，需人工/修复工具处理（本工具只补普通事件行的 time）' });
      updated.push(value);
      continue;
    }
    if (value && value.time === undefined) {
      const time = prevTime + 1;
      changes.push({ lineNo, seq, reason: 'missing-time', action: `补数字 time=${time}（前一事件 time ${prevTime} +1ms）`, time });
      updated.push({ ...value, time });
      prevTime = time;
      continue;
    }
    if (value && typeof value.time !== 'number') {
      unsupported.push({ lineNo, seq, reason: 'invalid-time', detail: `time 不是数字（${JSON.stringify(value.time)}）——需人工确认语义（本工具不猜 ISO 时区）` });
      updated.push(value);
      continue;
    }
    if (value && typeof value.time === 'number' && value.time >= prevTime) prevTime = value.time;
    updated.push(value);
  }
  return { ok: true, format: file.endsWith('.zstd') ? 'zstd' : 'jsonl', header, changes, unsupported, lines, updated };
}

/** 把 updated 事件写回为原格式（.jsonl 文本 / .zstd 官方帧）。 */
function renderLines(lines, updated, isZstd) {
  const out = [JSON.stringify(updated[0])];
  for (let i = 1; i < lines.length - 1; i++) out.push(JSON.stringify(updated[i]));
  out.push(''); // 单个换行结尾
  return isZstd ? rebuildZstdLines(out) : Buffer.from(out.join('\n'), 'utf8');
}

/**
 * 迁移一个会话文件。
 *
 * @param {string} file 会话文件（.jsonl / .jsonl.zstd）
 * @param {{apply?: boolean, json?: boolean}} [opts]
 * @returns {object} 结构化结果（dryRun / changes / applied / backupPath / check / verify）
 */
export function migrateLegacyRows(file, { apply = false } = {}) {
  const result = { file, ok: false, dryRun: !apply, applied: false, changes: [], unsupported: [], backupPath: null, check: null, verify: null };
  let st;
  try {
    st = fs.statSync(file);
  } catch (err) {
    return { ...result, reason: `文件不可读：${String(err.message ?? err)}` };
  }
  if (!st.isFile()) return { ...result, reason: '只接受普通文件（--file 指向的不是普通文件）' };
  const open = isFileOpen(file);
  result.fileOpen = open;
  if (apply && open.open) return { ...result, reason: '文件正被打开（活会话）：拒绝在活文件上迁移；请先关闭会话或强杀进程后再试' };

  let read;
  try {
    read = readSessionText(file);
  } catch (err) {
    return { ...result, reason: `读取/解码失败：${String(err.message ?? err)}` };
  }
  const scan = scanMigratableRows({ file, text: read.text });
  if (!scan.ok) return { ...result, reason: scan.reason, lineNo: scan.lineNo ?? null, unsupported: scan.unsupported };
  result.changes = scan.changes;
  result.unsupported = scan.unsupported;
  if (!apply) return { ...result, ok: true };
  if (scan.changes.length === 0) return { ...result, ok: true, reason: '无需迁移（没有缺 time 的普通事件行）；幂等：未写盘' };

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = `${file}.bak-${stamp}`;
  const original = fs.readFileSync(file);
  fs.copyFileSync(file, backupPath);
  result.backupPath = backupPath;
  try {
    fs.writeFileSync(file, renderLines(scan.lines, scan.updated, read.isZstd));
  } catch (err) {
    fs.copyFileSync(backupPath, file); // 写失败 ⇒ 回滚
    return { ...result, reason: `写回失败，已回滚备份：${String(err.message ?? err)}` };
  }

  // 写后复跑 check（同进程）+ dshsk verify（若可用）
  try {
    const after = validateSessionLog(loadSessionLog(file));
    const byId = {};
    for (const v of after.violations) if (v.severity === 'error') byId[v.id] = (byId[v.id] ?? 0) + 1;
    result.check = { ok: after.ok, errors: after.summary.bySeverity.error, byId };
  } catch (err) {
    result.check = { ok: false, errors: null, byId: {}, reason: String(err.message ?? err) };
  }
  const verify = spawnSync('dshsk', ['verify', file], { encoding: 'utf8' });
  if (verify.error || verify.status === null) result.verify = { status: 'unavailable', reason: 'dshsk 不在 PATH 上（未验证 ≠ 通过）' };
  else result.verify = { status: verify.status === 0 ? 'pass' : 'fail', exitCode: verify.status, stdout: String(verify.stdout ?? '').trim().slice(0, 400) };

  const E12Left = result.check?.byId?.E12 ?? 0;
  const verifyFailed = result.verify?.status === 'fail';
  if (verifyFailed || E12Left > 0) {
    fs.copyFileSync(backupPath, file); // 迁移未达预期 ⇒ 回滚
    return { ...result, ok: false, applied: false, reason: `迁移后校验未达标（E12 剩余 ${E12Left}；verify=${result.verify?.status}）——已回滚`, rolledBack: true };
  }
  return { ...result, ok: true, applied: true };
}

/** 人类可读摘要。 */
export function formatMigration(result) {
  const lines = [];
  lines.push(`${result.dryRun ? '🔍 dry-run' : '🛠  apply'} · ${result.file}`);
  if (result.reason) lines.push(`  ${result.ok ? '·' : '✗'} ${result.reason}`);
  if (result.changes?.length) {
    lines.push(`  将被/已修 ${result.changes.length} 行：`);
    for (const c of result.changes.slice(0, 20)) lines.push(`    line ${c.lineNo} · seq ${c.seq ?? '?'} · ${c.action}`);
    if (result.changes.length > 20) lines.push(`    …其余 ${result.changes.length - 20} 行未列出`);
  }
  if (result.unsupported?.length) {
    lines.push(`  ⚠️ 不支持自动迁移 ${result.unsupported.length} 行（需人工）：`);
    for (const u of result.unsupported.slice(0, 10)) lines.push(`    line ${u.lineNo} · seq ${u.seq ?? '?'} · ${u.reason}：${u.detail}`);
  }
  if (result.backupPath) lines.push(`  备份：${result.backupPath}`);
  if (result.check) lines.push(`  写后 check：${result.check.ok ? '✅ 通过' : `❌ ${result.check.errors ?? '?'} error`}${result.check.byId && Object.keys(result.check.byId).length ? `（${Object.entries(result.check.byId).map(([k, v]) => `${k}×${v}`).join(', ')}）` : ''}`);
  if (result.verify) lines.push(`  dshsk verify：${result.verify.status}${result.verify.reason ? `（${result.verify.reason}）` : ''}`);
  return lines.join('\n') + '\n';
}
