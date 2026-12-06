/**
 * test/provider-availability.test.mjs —— E14：声明的 provider 必须有可用 adapter
 *
 * 真实事故形态：`agent turn failed … [NO_ADAPTER]: no adapter registered for provider
 * "xiaomi-token-plan-cn"` —— 配了不存在的 provider，请求发出才失败（用户看到"断连"）。
 * E14 在体检期提前暴露：会话声明的 provider ∉ 当前环境已注册 adapter 集合 ⇒ 红；
 * 未提供环境集合 ⇒ `unverifiable`（不冒充通过）。
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSessionLog, declaredProvidersOf } from '../lib/index.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CLI = path.join(ROOT, 'bin', 'dsh-log-contract.mjs');

const ACCIDENT_PROVIDER = 'xiaomi-token-plan-cn';

const events = () => [
  { type: 'request/header', seq: 0, time: 1, data: { header: { config: { provider: ACCIDENT_PROVIDER, model: 'm' } }, reason: 'initial' } },
  { type: 'user/message', seq: 1, time: 2, surfaceOp: 'append', data: { id: 'u-1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] } },
  { type: 'assistant/message', seq: 2, time: 3, surfaceOp: 'append', data: { turn: 0, step: 0, message: { id: 'a-2', role: 'assistant', source: { kind: 'model', provider: ACCIDENT_PROVIDER, model: 'm' }, content: [{ type: 'text', text: 'yo' }] } } },
  { type: 'turn/end', seq: 3, time: 4, data: { turn: 0, reason: { kind: 'completed' } } },
];

const logOf = (header = { type: 'session', version: 4, id: 'prov', createdAt: 1, isSeeded: false }) => {
  const evs = events();
  return {
    header,
    headerLine: 0,
    rows: evs.map((e, i) => ({ lineNo: i + 1, value: e, decoded: [e], error: null })),
    events: evs.map((e, i) => ({ seq: e.seq, event: e, lineNo: i + 1 })),
    frameInfo: { frames: 3, torn: false, compressedBytes: 0, plaintextBytes: 0, firstFrameOneLine: true, firstFrameLines: 1 },
  };
};

describe('E14 · 声明的 provider 必须有可用 adapter', () => {
  it('反例（真实事故）：声明 provider 无 adapter ⇒ E14 红，消息点名缺失', () => {
    const r = validateSessionLog(logOf(), { availableProviders: ['deepseek-official'] });
    expect(r.ok).toBe(false);
    const e14 = r.violations.filter((v) => v.id === 'E14');
    expect(e14).toHaveLength(1);
    expect(e14[0].severity).toBe('error');
    expect(e14[0].message).toContain(ACCIDENT_PROVIDER);
    expect(e14[0].message).toContain('NO_ADAPTER');
    expect(r.summary.providerCheck.status).toBe('missing');
  });

  it('正例：声明 provider 在可用集合内 ⇒ 绿，providerCheck=ok', () => {
    const r = validateSessionLog(logOf(), { availableProviders: [ACCIDENT_PROVIDER] });
    expect(r.violations.some((v) => v.id === 'E14')).toBe(false);
    expect(r.summary.providerCheck.status).toBe('ok');
    expect(r.ok).toBe(true);
  });

  it('skipped：未提供可用集合（环境未知）⇒ unverifiable，不产生 E14', () => {
    const r = validateSessionLog(logOf());
    expect(r.violations.some((v) => v.id === 'E14')).toBe(false);
    expect(r.summary.providerCheck.status).toBe('unverifiable');
    expect(r.ok).toBe(true);
  });

  it('声明收集：request/header.config.provider + assistant message.source.provider，去重', () => {
    expect(declaredProvidersOf(events())).toEqual([ACCIDENT_PROVIDER]);
  });
});

describe('E14 · CLI 集成（--providers）', () => {
  const fileOf = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-prov-'));
    const file = path.join(dir, 's.jsonl');
    fs.writeFileSync(file, [JSON.stringify({ type: 'session', version: 4, id: 'prov', createdAt: 1, isSeeded: false }), ...events().map((e) => JSON.stringify(e))].join('\n') + '\n');
    return file;
  };
  const run = (file, extra = []) => spawnSync(process.execPath, [CLI, 'check', file, '--json', ...extra], { encoding: 'utf8' });

  it('--providers 缺该 provider ⇒ exit 1 + E14；含该 provider ⇒ exit 0', () => {
    const file = fileOf();
    const bad = run(file, ['--providers', 'deepseek-official']);
    const badPayload = JSON.parse(bad.stdout);
    expect(badPayload.ok).toBe(false);
    expect(badPayload.violations.some((v) => v.id === 'E14')).toBe(true);
    expect(badPayload.summary.providerCheck.status).toBe('missing');

    const good = run(file, ['--providers', `${ACCIDENT_PROVIDER},deepseek-official`]);
    const goodPayload = JSON.parse(good.stdout);
    expect(goodPayload.ok).toBe(true);
    expect(goodPayload.summary.providerCheck.status).toBe('ok');
  });

  it('不给 --providers ⇒ unverifiable（不冒充通过）', () => {
    const file = fileOf();
    const payload = JSON.parse(run(file).stdout);
    expect(payload.summary.providerCheck.status).toBe('unverifiable');
    expect(payload.violations.some((v) => v.id === 'E14')).toBe(false);
  });
});
