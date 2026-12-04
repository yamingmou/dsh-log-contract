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
import { Session } from '@deepseek-ai/dsh-session';
import { envelopeViolations } from '../lib/checks.js';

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
