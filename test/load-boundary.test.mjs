/**
 * test/load-boundary.test.mjs —— E12/E13：宿主加载边界形状（"check 绿但会话打不开"盲区）
 *
 * 现象（真实）：某会话 `time` 写成 ISO 字符串，`check` 报 0 error 通过，但宿主加载
 * （seed/restore 边界 `assertSessionEventEnvelope`）直接抛 invalid event envelope ⇒ 永久打不开。
 * 本套件钉住：
 *   E12 信封：time 必须是安全整数（ISO 串/缺失/-0 ⇒ 红）、data 必须存在、
 *       ignorable 只能 true、seq 不得为 -0；
 *   E13 assistant/attempt：turn/step 非负安全整数、stream 数组；
 *   并做**真值对照**：同一事件喂官方 `Session.create` —— 数字 time 能加载、ISO time 抛错
 *   （证明规则镜像的是宿主加载器真实消费面，而不是"我们自己的解析器"）。
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// issue #8：`Session` 在宿主新代际迁到 `@deepseek-ai/dsh-session-store` ⇒ 动态代际解析（旧入口优先）。
const hostSession = await import('@deepseek-ai/dsh-session');
const { Session } = hostSession.Session ? hostSession : await import('@deepseek-ai/dsh-session-store');
import { envelopeViolations } from '../lib/checks.js';
import { createPreWriter } from '../lib/prewrite.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CLI = path.join(ROOT, 'bin', 'dsh-log-contract.mjs');

const userEvent = (over = {}) => ({
  type: 'user/message',
  seq: 0,
  time: 1764806400000,
  surfaceOp: 'append',
  data: { id: 'u-0', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] },
  ...over,
});

const ids = (event, version = 4) => envelopeViolations(event, { seq: event.seq }, version).map((v) => v.id);

describe('E12 · 宿主加载边界信封', () => {
  it('反例（真实盲区）：time 为 ISO 字符串 ⇒ E12 红（旧版此处 0 违规）', () => {
    const v = envelopeViolations(userEvent({ time: '2026-12-04T00:00:00.000Z' }), { seq: 0 }, 4);
    const e12 = v.find((x) => x.id === 'E12');
    expect(e12).toBeTruthy();
    expect(e12.severity).toBe('error');
    expect(e12.message).toContain('invalid event envelope');
  });

  it('反例：time 缺失 / null / -0 ⇒ E12 红；time 数字 ⇒ 绿', () => {
    for (const time of [undefined, null, -0]) {
      expect(ids(userEvent({ time })), `time=${String(time)}`).toContain('E12');
    }
    expect(ids(userEvent())).not.toContain('E12');
  });

  it('反例：data 缺失 / ignorable=false / seq=-0 ⇒ E12 红；合规 ⇒ 绿', () => {
    const noData = userEvent();
    delete noData.data;
    expect(ids(noData)).toContain('E12');
    expect(ids(userEvent({ ignorable: false }))).toContain('E12');
    expect(ids(userEvent({ seq: -0 }))).toContain('E12');
    expect(ids(userEvent({ ignorable: true }))).not.toContain('E12');
  });
});

describe('E13 · assistant/attempt 结算字段', () => {
  const attempt = (data) => ({ type: 'assistant/attempt', seq: 0, time: 1, data });

  it('反例：缺 stream / turn 非安全整数 / step=-0 ⇒ E13 红', () => {
    expect(ids(attempt({ turn: 0, step: 0 }))).toContain('E13');
    expect(ids(attempt({ turn: '0', step: 0, stream: [] }))).toContain('E13');
    expect(ids(attempt({ turn: 0, step: -0, stream: [] }))).toContain('E13');
  });

  it('正例：turn/step 非负安全整数 + stream 数组 ⇒ 绿', () => {
    expect(ids(attempt({ turn: 0, step: 0, stream: [] }))).not.toContain('E13');
  });
});

describe('真值对照：宿主加载器实际消费面', () => {
  const header = { version: 4, id: 's1', createdAt: 1, isSeeded: false };

  it('数字 time ⇒ 官方 Session.create 成功；ISO 字符串 ⇒ 抛 invalid event envelope', () => {
    expect(() => Session.create('s1', [userEvent()], header)).not.toThrow();
    let err = null;
    try { Session.create('s1', [userEvent({ time: '2026-12-04T00:00:00.000Z' })], header); } catch (e) { err = e; }
    expect(err).toBeTruthy();
    expect(err.message).toContain('invalid event envelope');
  });
});

describe('写前边界：拟写事件缺 time ≠ 存储错误（P0 回归）', () => {
  const base = () => [
    userEvent(),
    { type: 'assistant/message', seq: 1, time: 2, surfaceOp: 'append', data: { turn: 0, step: 0, message: { id: 'a-1', role: 'assistant', source: { kind: 'model', provider: 'x', model: 'y' }, content: [{ type: 'text', text: 'yo' }] } } },
    { type: 'turn/end', seq: 2, time: 3, data: { turn: 0, reason: { kind: 'completed' } } },
  ];

  it('反例（原 P0）：marker 载体缺 time ⇒ 写前校验绿，且按宿主 append 语义补数字 time', () => {
    const pre = createPreWriter({ events: base(), formatVersion: 4 });
    const audit = pre.validateAppend({ type: 'compaction/prune', data: { shadowedRange: { start: 0, end: 0 }, shadowedSeqs: [0], shadowedTokenCount: 0 } });
    expect(audit.ok).toBe(true);
    const pre2 = createPreWriter({ events: [...base(), { ...audit.stateAfter.events.at(-1) }], formatVersion: 4 });
    const carrier = pre2.validateAppend({ type: 'user/message', surfaceOp: { op: 'replace', startSeq: 0, endSeq: 0 }, sourceEventSeqs: [3, 0], data: { id: 'retrace-edit-x', role: 'user', source: { kind: 'model', provider: 'x', model: 'y' }, content: [{ type: 'text', text: '[edited]' }] } });
    expect(carrier.ok, JSON.stringify(carrier.violations.map((v) => v.id))).toBe(true);
    expect(typeof carrier.stateAfter.events.at(-1).time).toBe('number');
  });

  it('反例：拟写事件显式带 ISO 串 time ⇒ 仍判红（E12 只豁免"缺省"）', () => {
    const pre = createPreWriter({ events: base(), formatVersion: 4 });
    const v = pre.validateAppend(userEvent({ seq: 3, time: '2026-12-04T00:00:00.000Z' }));
    expect(v.ok).toBe(false);
    expect(v.violations.some((x) => x.id === 'E12')).toBe(true);
  });

  it('存储形态仍严格：文件里事件缺 time ⇒ offline check 判红（E12）', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-nowtime-'));
    const file = path.join(dir, 's.jsonl');
    const ev = userEvent();
    delete ev.time;
    fs.writeFileSync(file, [JSON.stringify({ type: 'session', version: 4, id: 'no-time', createdAt: 1, isSeeded: false }), JSON.stringify(ev)].join('\n') + '\n');
    const res = spawnSync(process.execPath, [CLI, 'check', file, '--json'], { encoding: 'utf8' });
    const payload = JSON.parse(res.stdout);
    expect(payload.ok).toBe(false);
    expect(payload.violations.some((x) => x.id === 'E12')).toBe(true);
  });

  it('CLI 写前回归：无 time 的 marker 载体 ⇒ exit 0（撤回/编辑路径可用）', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pre-'));
    const file = path.join(dir, 's.jsonl');
    fs.writeFileSync(file, [
      JSON.stringify({ type: 'session', version: 4, id: 'p0', createdAt: 1, isSeeded: false }),
      JSON.stringify(userEvent()),
      JSON.stringify({ type: 'assistant/message', seq: 1, time: 2, surfaceOp: 'append', data: { turn: 0, step: 0, message: { id: 'a-1', role: 'assistant', source: { kind: 'model', provider: 'x', model: 'y' }, content: [{ type: 'text', text: 'yo' }] } } }),
      JSON.stringify({ type: 'turn/end', seq: 2, time: 3, data: { turn: 0, reason: { kind: 'completed' } } }),
      JSON.stringify({ type: 'compaction/prune', seq: 3, time: 4, data: { shadowedRange: { start: 0, end: 0 }, shadowedSeqs: [0], shadowedTokenCount: 0 } }),
    ].join('\n') + '\n');
    const edit = path.join(dir, 'edit.json');
    fs.writeFileSync(edit, JSON.stringify({ append: { type: 'user/message', surfaceOp: { op: 'replace', startSeq: 0, endSeq: 0 }, sourceEventSeqs: [3, 0], data: { id: 'retrace-edit-x', role: 'user', source: { kind: 'model', provider: 'x', model: 'y' }, content: [{ type: 'text', text: '[edited]' }] } } }));
    const res = spawnSync(process.execPath, [CLI, 'prewrite', edit, '--log', file], { encoding: 'utf8' });
    expect(res.status, `stdout=${res.stdout}\nstderr=${res.stderr}`).toBe(0);
  });
});

describe('既有行 vs 候选：既有行形状问题不得阻断写入（P0·0.3.49）', () => {
  const oldRowNoTime = () => {
    const e = userEvent();
    delete e.time;
    return e;
  };
  const asst = { type: 'assistant/message', seq: 1, time: 2, surfaceOp: 'append', data: { turn: 0, step: 0, message: { id: 'a-1', role: 'assistant', source: { kind: 'model', provider: 'x', model: 'y' }, content: [{ type: 'text', text: 'yo' }] } } };
  const end = { type: 'turn/end', seq: 2, time: 3, data: { turn: 0, reason: { kind: 'completed' } } };

  it('API：既有行缺 time（origin=existing，warning）+ 合法候选 ⇒ 允许写', () => {
    const pre = createPreWriter({ events: [oldRowNoTime(), asst, end], formatVersion: 4 });
    const v = pre.validateAppend({ type: 'user/message', surfaceOp: 'append', data: { id: 'u-9', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'again' }] } });
    expect(v.ok).toBe(true);
    const e12 = v.violations.find((x) => x.id === 'E12');
    expect(e12.severity).toBe('warning');
    expect(e12.origin).toBe('existing');
    expect(e12.originalSeverity).toBe('error');
    expect(v.bySeverity.error).toBe(0);
  });

  it('候选自身引入的问题仍硬拒：候选 ISO time ⇒ error + origin=candidate', () => {
    const pre = createPreWriter({ events: [userEvent(), asst, end], formatVersion: 4 });
    const v = pre.validateAppend(userEvent({ seq: 3, time: '2026-12-04T00:00:00.000Z' }));
    expect(v.ok).toBe(false);
    const e12 = v.violations.find((x) => x.id === 'E12');
    expect(e12.severity).toBe('error');
    expect(e12.origin).toBe('candidate');
  });

  it('CLI：既有行缺 time 的会话 ⇒ prewrite exit 0（撤回/编辑不再被永久拦死）', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pre-old-'));
    const file = path.join(dir, 's.jsonl');
    fs.writeFileSync(file, [
      JSON.stringify({ type: 'session', version: 4, id: 'p0b', createdAt: 1, isSeeded: false }),
      JSON.stringify(oldRowNoTime()),
      JSON.stringify(asst),
      JSON.stringify(end),
      JSON.stringify({ type: 'compaction/prune', seq: 3, time: 4, data: { shadowedRange: { start: 0, end: 0 }, shadowedSeqs: [0], shadowedTokenCount: 0 } }),
    ].join('\n') + '\n');
    const edit = path.join(dir, 'edit.json');
    fs.writeFileSync(edit, JSON.stringify({ append: { type: 'user/message', surfaceOp: { op: 'replace', startSeq: 0, endSeq: 0 }, sourceEventSeqs: [3, 0], data: { id: 'retrace-edit-x', role: 'user', source: { kind: 'model', provider: 'x', model: 'y' }, content: [{ type: 'text', text: '[edited]' }] } } }));
    const res = spawnSync(process.execPath, [CLI, 'prewrite', edit, '--log', file], { encoding: 'utf8' });
    expect(res.status, `stdout=${res.stdout}\nstderr=${res.stderr}`).toBe(0);
    expect(`${res.stdout}${res.stderr}`).toContain('既有行');
  });
});

describe('集成：check --json 对加载边界形状判红', () => {
  const fileOf = (time) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-load-boundary-'));
    const file = path.join(dir, 's.jsonl');
    fs.writeFileSync(file, [
      JSON.stringify({ type: 'session', version: 4, id: 'iso-sample', createdAt: 1, isSeeded: false }),
      JSON.stringify(userEvent({ time })),
    ].join('\n') + '\n');
    return file;
  };

  it('ISO time 文件 ⇒ check --json ok=false + E12；数字 time 文件 ⇒ ok=true', () => {
    const bad = spawnSync(process.execPath, [CLI, 'check', fileOf('2026-12-04T00:00:00.000Z'), '--json'], { encoding: 'utf8' });
    const badPayload = JSON.parse(bad.stdout);
    expect(badPayload.ok).toBe(false);
    expect(badPayload.violations.some((v) => v.id === 'E12')).toBe(true);

    const good = spawnSync(process.execPath, [CLI, 'check', fileOf(1764806400000), '--json'], { encoding: 'utf8' });
    const goodPayload = JSON.parse(good.stdout);
    expect(goodPayload.ok).toBe(true);
  });
});
