/**
 * test/migrate-legacy-rows.test.mjs —— 既有行一次性迁移工具
 *
 * 覆盖：dry-run 不写盘 / apply 备份 + 补 time + 写后 check 绿 / 幂等（二次 apply 无改动）/
 * 已合规文件无改动 / 坏 JSON 拒绝 / .jsonl.zstd 保持帧格式 / 活文件（lsof）拒绝。
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rebuildZstdLines } from '../lib/repair.js';
import { migrateLegacyRows, scanMigratableRows, formatMigration } from '../lib/migrate-legacy-rows.js';
import { loadSessionLog } from '../lib/log-reader.js';
import { validateSessionLog } from '../lib/validate.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CLI = path.join(ROOT, 'bin', 'dsh-log-contract.mjs');

const header = (id = 'mig') => ({ type: 'session', version: 4, id, createdAt: 1, isSeeded: false });
const user = (seq, time) => ({ type: 'user/message', seq, time, surfaceOp: 'append', data: { id: `u-${seq}`, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] } });
const asst = (seq, time) => ({ type: 'assistant/message', seq, time, surfaceOp: 'append', data: { turn: 0, step: 0, message: { id: `a-${seq}`, role: 'assistant', source: { kind: 'model', provider: 'x', model: 'y' }, content: [{ type: 'text', text: 'yo' }] } } });
const end = (seq, time) => ({ type: 'turn/end', seq, time, data: { turn: 0, reason: { kind: 'completed' } } });

function writeJsonl(events, { zstd = false, name = 's' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-mig-'));
  const file = path.join(dir, `${name}${zstd ? '.jsonl.zstd' : '.jsonl'}`);
  const lines = [JSON.stringify(header()), ...events.map((e) => JSON.stringify(e)), ''];
  fs.writeFileSync(file, zstd ? rebuildZstdLines(lines) : lines.join('\n'));
  return file;
}

/** 缺 time 的样本：seq0 缺、seq1 有、seq2 缺（补后应为 1 / 3 / 4）。 */
const missingTimeEvents = () => {
  const e0 = user(0, undefined); delete e0.time;
  const e2 = end(2, undefined); delete e2.time;
  return [e0, asst(1, 3), e2];
};

const backupsOf = (file) => fs.readdirSync(path.dirname(file)).filter((n) => n.startsWith(path.basename(file) + '.bak-'));

describe('migrate-legacy-rows · dry-run（默认）', () => {
  it('列出缺 time 的行，且**不写盘**', () => {
    const file = writeJsonl(missingTimeEvents());
    const before = fs.readFileSync(file);
    const res = migrateLegacyRows(file);
    expect(res.ok).toBe(true);
    expect(res.dryRun).toBe(true);
    expect(res.applied).toBe(false);
    expect(res.changes).toHaveLength(2);
    expect(res.changes.map((c) => [c.lineNo, c.time])).toEqual([[2, 1], [4, 4]]);
    expect(fs.readFileSync(file)).toEqual(before);
    expect(backupsOf(file)).toHaveLength(0);
    const human = formatMigration(res);
    expect(human).toContain('dry-run');
    expect(human).toContain('补数字 time');
  });

  it('已合规文件：无改动、无备份、仍 ok', () => {
    const file = writeJsonl([user(0, 1), asst(1, 3), end(2, 4)]);
    const before = fs.readFileSync(file);
    const res = migrateLegacyRows(file, { apply: true });
    expect(res.ok).toBe(true);
    expect(res.applied).toBe(false);
    expect(res.changes).toHaveLength(0);
    expect(fs.readFileSync(file)).toEqual(before);
    expect(backupsOf(file)).toHaveLength(0);
  });
});

describe('migrate-legacy-rows · --apply', () => {
  it('备份 → 补 time → 写后 check 绿；二次 apply 无改动（幂等）', () => {
    const file = writeJsonl(missingTimeEvents());
    const res = migrateLegacyRows(file, { apply: true });
    expect(res.ok, JSON.stringify(res)).toBe(true);
    expect(res.applied).toBe(true);
    expect(res.backupPath).toBeTruthy();
    expect(fs.existsSync(res.backupPath)).toBe(true);
    expect(res.check.ok).toBe(true);
    expect(res.check.byId.E12 ?? 0).toBe(0);
    expect(['pass', 'unavailable']).toContain(res.verify.status);

    const after = validateSessionLog(loadSessionLog(file));
    expect(after.ok).toBe(true);
    const times = loadSessionLog(file).events.map((e) => e.event.time);
    expect(times).toEqual([1, 3, 4]); // 单调，按前一事件 +1ms

    const backupsBefore = backupsOf(file).length;
    const bytes = fs.readFileSync(file);
    const second = migrateLegacyRows(file, { apply: true });
    expect(second.ok).toBe(true);
    expect(second.applied).toBe(false);
    expect(fs.readFileSync(file)).toEqual(bytes);
    expect(backupsOf(file)).toHaveLength(backupsBefore); // 幂等：不再备份
  });

  it('.jsonl.zstd：保持帧格式并迁移成功', () => {
    const file = writeJsonl(missingTimeEvents(), { zstd: true });
    const res = migrateLegacyRows(file, { apply: true });
    expect(res.ok, JSON.stringify(res)).toBe(true);
    const buf = fs.readFileSync(file);
    expect(buf.readUInt32LE(0)).toBe(0xfd2fb528); // 仍是 zstd
    expect(validateSessionLog(loadSessionLog(file)).ok).toBe(true);
  });

  it('坏 JSON ⇒ 拒绝且不写盘（visible 失败）', () => {
    const file = writeJsonl(missingTimeEvents());
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split('\n');
    lines[1] = '{ not json';
    fs.writeFileSync(file, lines.join('\n'));
    const before = fs.readFileSync(file);
    const res = migrateLegacyRows(file, { apply: true });
    expect(res.ok).toBe(false);
    expect(res.reason).toContain('不是合法 JSON');
    expect(fs.readFileSync(file)).toEqual(before);
    expect(backupsOf(file)).toHaveLength(0);
  });
});

describe('migrate-legacy-rows · CLI', () => {
  it('dry-run 默认 exit 0 且不写盘；--apply 后 check 绿', () => {
    const file = writeJsonl(missingTimeEvents());
    const before = fs.readFileSync(file);
    const dry = spawnSync(process.execPath, [CLI, 'migrate-legacy-rows', '--file', file, '--json'], { encoding: 'utf8' });
    expect(dry.status).toBe(0);
    const dryPayload = JSON.parse(dry.stdout);
    expect(dryPayload.dryRun).toBe(true);
    expect(dryPayload.changes).toHaveLength(2);
    expect(fs.readFileSync(file)).toEqual(before);

    const applied = spawnSync(process.execPath, [CLI, 'migrate-legacy-rows', '--file', file, '--apply', '--json'], { encoding: 'utf8' });
    expect(applied.status, applied.stderr).toBe(0);
    const appliedPayload = JSON.parse(applied.stdout);
    expect(appliedPayload.applied).toBe(true);
    const check = spawnSync(process.execPath, [CLI, 'check', file, '--json'], { encoding: 'utf8' });
    expect(JSON.parse(check.stdout).ok).toBe(true);
  });

  it('缺 --file ⇒ 非零退出并给出用法（不碰默认路径）', () => {
    const res = spawnSync(process.execPath, [CLI, 'migrate-legacy-rows'], { encoding: 'utf8' });
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('--file');
  });

  it('活文件（被打开）⇒ 拒绝（lsof 可用时）', () => {
    const hasLsof = spawnSync('which', ['lsof'], { encoding: 'utf8' }).status === 0;
    if (!hasLsof) return;
    const file = writeJsonl(missingTimeEvents());
    const fd = fs.openSync(file, 'r');
    try {
      const res = spawnSync(process.execPath, [CLI, 'migrate-legacy-rows', '--file', file, '--apply', '--json'], { encoding: 'utf8' });
      expect(res.status).toBe(1);
      const payload = JSON.parse(res.stdout);
      expect(payload.reason).toContain('活会话');
    } finally {
      fs.closeSync(fd);
    }
  });
});
