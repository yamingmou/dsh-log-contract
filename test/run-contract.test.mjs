/**
 * test/run-contract.test.mjs —— 运行时契约 R-3 / R-1 / R-2a
 *
 * 每条规则都给**正例（必须绿）**与**反例（必须红）**，并钉住报告面：
 * `check --json` 的 `schemaVersion` 递增与 `runContract` 段（只增字段，既有键不破坏）。
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RUN_CONTRACT_RULES,
  RUN_CONTRACT_RULE_BY_ID,
  RUN_CONTRACT_FAMILY,
  assertFailClosed,
  assertFailureLatched,
  assertWriteOutcome,
  checkRunContract,
  isMissingInput,
  reasonMentions,
  assertWithdrawalHasReason,
  assertIdempotentSideEffects,
  assertInitializedNotTreatedAsEmpty,
  assertClosedSetExhaustive,
  assertOpenSetTolerant,
  assertEnvironmentReady,
} from '../lib/run-contract.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CLI = path.join(ROOT, 'bin', 'dsh-log-contract.mjs');

describe('规则目录', () => {
  it('三条规则齐全，id/family/layer/severity 稳定', () => {
    expect(RUN_CONTRACT_RULES.map((r) => r.id)).toEqual(['R-3', 'R-1', 'R-2a', 'R-2b', 'R-2b-2', 'R-5', 'R-6', 'R-8']);
    for (const r of RUN_CONTRACT_RULES) {
      expect(r.family).toBe(RUN_CONTRACT_FAMILY);
      expect(r.severity).toBe('error');
      expect(r.layer).toBe('run');
      expect(typeof r.title).toBe('string');
      expect(r.description.length).toBeGreaterThan(20);
    }
    expect(RUN_CONTRACT_RULE_BY_ID['R-3'].title).toContain('缺失');
  });
});

describe('R-3 · 输入缺失 ⇒ 判不兼容（fail-closed）', () => {
  it('正例：输入齐全 ⇒ 绿', () => {
    const r = assertFailClosed({ required: ['a', 'b'], provided: { a: 1, b: 2 }, result: { compatible: true, reasons: [] } });
    expect(r.ok).toBe(true);
    expect(r.missing).toEqual([]);
    expect(r.findings).toEqual([]);
  });

  it('正例：缺 fileB ⇒ 拒绝且原因点名 ⇒ 绿', () => {
    const r = assertFailClosed({ required: ['a', 'fileB'], provided: { a: 1 }, result: { compatible: false, reasons: ['fileB missing'] } });
    expect(r.ok).toBe(true);
    expect(r.missing).toEqual(['fileB']);
  });

  it('反例：缺输入却判兼容（fail-open）⇒ R-3 红', () => {
    const r = assertFailClosed({ required: ['a', 'fileB'], provided: { a: 1 }, result: { compatible: true } });
    expect(r.ok).toBe(false);
    expect(r.findings[0].id).toBe('R-3');
    expect(r.findings[0].input).toBe('fileB');
    expect(r.findings[0].message).toContain('缺失必须判不兼容');
  });

  it('反例：拒绝但原因不可见（未点名缺项）⇒ R-3 红', () => {
    const r = assertFailClosed({ required: ['fileB'], provided: {}, result: { compatible: false, reasons: ['bad input'] } });
    expect(r.ok).toBe(false);
    expect(r.findings[0].message).toContain('原因不可见');
  });

  it('缺失口径：缺键/undefined/null/空白串/NaN 都算缺失', () => {
    for (const v of [undefined, null, '', '   ', Number.NaN]) expect(isMissingInput(v)).toBe(true);
    for (const v of [0, false, [], 'x']) expect(isMissingInput(v)).toBe(false);
    const r = assertFailClosed({ required: ['x'], provided: { x: '' }, result: { compatible: true } });
    expect(r.ok).toBe(false);
  });

  it('反例（子串假通过）：required=[file] + reasons=[profile missing] ⇒ R-3 红（完整 token 匹配）', () => {
    const r = assertFailClosed({ required: ['file'], provided: {}, result: { compatible: false, reasons: ['profile missing'] } });
    expect(r.ok).toBe(false);
    expect(r.findings[0].message).toContain('完整 token');
    // 词边界正例：'file missing' 才算点名
    expect(reasonMentions('file missing', 'file')).toBe(true);
    expect(reasonMentions('profile missing', 'file')).toBe(false);
    expect(reasonMentions('fileB missing', 'fileB')).toBe(true);
  });
});

describe('R-1 · 失败置位，恢复不清零', () => {
  it('正例：从未失败 ⇒ 绿（latchedAt=null）', () => {
    const r = assertFailureLatched([{ phase: 'run', failed: false }, { phase: 'run', failed: false }]);
    expect(r.ok).toBe(true);
    expect(r.latchedAt).toBe(null);
  });

  it('正例：失败后恢复/重载仍为 true ⇒ 绿（置位保持）', () => {
    const r = assertFailureLatched([
      { phase: 'run', failed: false },
      { phase: 'run', failed: true },
      { phase: 'recover', failed: true },
      { phase: 'reload', failed: true },
      { phase: 'cache-clear', failed: true },
    ]);
    expect(r.ok).toBe(true);
    expect(r.latchedAt).toEqual({ index: 1, phase: 'run' });
  });

  it('反例：恢复路径把置位清零 ⇒ R-1 红（带 index/phase）', () => {
    const r = assertFailureLatched([{ phase: 'run', failed: true }, { phase: 'reload', failed: false }]);
    expect(r.ok).toBe(false);
    expect(r.findings[0].id).toBe('R-1');
    expect(r.findings[0].index).toBe(1);
    expect(r.findings[0].phase).toBe('reload');
    expect(r.findings[0].message).toContain('不得清零');
  });

  it('边界：置位后 failed 缺省（未声明）不算清零 ⇒ 绿', () => {
    const r = assertFailureLatched([{ phase: 'run', failed: true }, { phase: 'recover' }]);
    expect(r.ok).toBe(true);
  });

  it('反例：多次清零 ⇒ 逐条红', () => {
    const r = assertFailureLatched([
      { phase: 'run', failed: true },
      { phase: 'reload', failed: false },
      { phase: 'run', failed: true },
      { phase: 'cache-clear', failed: false },
    ]);
    expect(r.ok).toBe(false);
    expect(r.findings.length).toBe(2);
  });
});

describe('R-2a · 写失败不得标完整', () => {
  it('正例：写成功 ⇒ 可标完整', () => {
    const r = assertWriteOutcome({ write: { ok: true }, artifact: { complete: true } });
    expect(r.ok).toBe(true);
  });

  it('正例：写失败 ⇒ 标 partial/unavailable ⇒ 绿', () => {
    for (const status of ['partial', 'unavailable', 'withdrawn']) {
      const r = assertWriteOutcome({ write: { ok: false, error: 'EIO' }, artifact: { complete: false, status } });
      expect(r.ok, status).toBe(true);
    }
  });

  it('反例：写失败却标完整 ⇒ R-2a 红', () => {
    const r = assertWriteOutcome({ write: { ok: false, error: 'EIO' }, artifact: { complete: true } });
    expect(r.ok).toBe(false);
    expect(r.findings[0].id).toBe('R-2a');
    expect(r.findings[0].message).toContain('标记为完整');
  });

  it('反例：写入结果未知（ok 缺省）+ status=complete ⇒ R-2a 红', () => {
    const r = assertWriteOutcome({ write: {}, artifact: { status: 'complete' } });
    expect(r.ok).toBe(false);
    expect(r.findings[0].id).toBe('R-2a');
  });

  it('正例：写成功但产物未标完整 ⇒ 绿（不要求必须完整）', () => {
    const r = assertWriteOutcome({ write: { ok: true }, artifact: { complete: false, status: 'partial' } });
    expect(r.ok).toBe(true);
  });
});

describe('R-2b · 撤回必须带消费方可读的原因', () => {
  it('正例：撤回类响应带非空 reason ⇒ 绿', () => {
    const r = assertWithdrawalHasReason({ withdrawals: [{ kind: 'withdrawal', target: 'x', reason: 'user asked' }] });
    expect(r.ok).toBe(true);
    expect(r.checked).toBe(1);
  });

  it('反例：撤回类响应缺 reason ⇒ R-2b 红', () => {
    const r = assertWithdrawalHasReason({ withdrawals: [{ withdrawn: true, target: 'x' }] });
    expect(r.ok).toBe(false);
    expect(r.findings[0].id).toBe('R-2b');
    expect(r.findings[0].message).toContain('消费方可读');
  });

  it('反例：原因只出现在日志/旁路 ⇒ 仍红，并点名旁路字段', () => {
    const r = assertWithdrawalHasReason({ withdrawals: [{ kind: 'withdrawal', target: 'x', log: 'revoked by policy' }] });
    expect(r.ok).toBe(false);
    expect(r.findings[0].sideChannels).toEqual(['log']);
    expect(r.findings[0].message).toContain('旁路');
  });

  it('不可判定：实现侧无 reason 字段（reasonSupported:false）⇒ ok=null（不冒充通过）', () => {
    const r = assertWithdrawalHasReason({ withdrawals: [{ withdrawn: true }], reasonSupported: false });
    expect(r.ok).toBeNull();
    expect(r.skipped).toContain('no-reason-field');
  });

  it('不可判定：没有撤回类条目 ⇒ ok=null（不适用）', () => {
    const r = assertWithdrawalHasReason({ withdrawals: [{ kind: 'write', effect: 'applied' }] });
    expect(r.ok).toBeNull();
    expect(r.skipped).toBe('no-withdrawal-items');
  });
});

describe('R-6 · 副作用幂等（同键只执行一次）', () => {
  it('正例：同键首次执行 + 第二次返回缓存 ⇒ 绿', () => {
    const r = assertIdempotentSideEffects({ operations: [
      { key: 'call-1', effect: 'applied' },
      { key: 'call-1', effect: 'cached' },
    ] });
    expect(r.ok).toBe(true);
    expect(r.keys).toBe(1);
  });

  it('反例：同键副作用执行两次 ⇒ R-6 红', () => {
    const r = assertIdempotentSideEffects({ operations: [
      { key: 'call-1', applied: true },
      { key: 'call-1', applied: true },
    ] });
    expect(r.ok).toBe(false);
    expect(r.findings[0].id).toBe('R-6');
    expect(r.findings[0].applied).toBe(2);
  });

  it('反例：同键第二次结果不可判定（未标缓存/重复）⇒ 红', () => {
    const r = assertIdempotentSideEffects({ operations: [
      { key: 'call-1', effect: 'applied' },
      { key: 'call-1' },
    ] });
    expect(r.ok).toBe(false);
    expect(r.findings.some((f) => f.message.includes('不可判定'))).toBe(true);
  });

  it('不可判定：记录里没有稳定键 ⇒ ok=null（缺前置，不冒充通过）', () => {
    const r = assertIdempotentSideEffects({ operations: [{ effect: 'applied' }, { effect: 'applied' }] });
    expect(r.ok).toBeNull();
    expect(r.skipped).toBe('no-stable-keys');
  });

  it('正例：不同键各自执行一次 ⇒ 绿', () => {
    const r = assertIdempotentSideEffects({ operations: [{ key: 'a', applied: true }, { key: 'b', applied: true }] });
    expect(r.ok).toBe(true);
    expect(r.keys).toBe(2);
  });
});

describe('R-2b-2 · 初始化中/取不到 不得按空值推"没有"', () => {
  it('正例：已就绪后才判断 ⇒ 绿', () => {
    const r = assertInitializedNotTreatedAsEmpty({ resources: [{ name: 'archive-index', initialized: true, judgedFromEmpty: true }] });
    expect(r.ok).toBe(true);
    expect(r.checked).toBe(1);
  });

  it('反例：未就绪却按空值继续判断 ⇒ R-2b-2 红', () => {
    const r = assertInitializedNotTreatedAsEmpty({ resources: [{ name: 'parent-chain', initialized: false, judgedFromEmpty: true }] });
    expect(r.ok).toBe(false);
    expect(r.findings[0].id).toBe('R-2b-2');
    expect(r.findings[0].message).toContain('不得推"没有"');
  });

  it('异常诊断：未就绪且未继续判断 ⇒ 绿（但资源名可定位）；无初始化信号 ⇒ ok=null', () => {
    const held = assertInitializedNotTreatedAsEmpty({ resources: [{ name: 'archive-index', initialized: false, judgedFromEmpty: false }] });
    expect(held.ok).toBe(true);
    const noSignal = assertInitializedNotTreatedAsEmpty({ resources: [{ name: 'x', judgedFromEmpty: true }] });
    expect(noSignal.ok).toBeNull();
    expect(noSignal.skipped).toBe('no-initialization-signal');
  });
});

describe('R-5 · 闭集穷尽 / 开集不穷尽', () => {
  it('闭集正例：声明与处理一一对应 ⇒ 绿', () => {
    const r = assertClosedSetExhaustive({ closedSet: ['a', 'b'], covered: ['a', 'b'] });
    expect(r.ok).toBe(true);
  });

  it('闭集反例①：声明里有但没处理（漏值）⇒ 红', () => {
    const r = assertClosedSetExhaustive({ closedSet: ['a', 'b'], covered: ['a'] });
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(['b']);
  });

  it('闭集反例②：处理分支外溢（不在声明内）⇒ 红', () => {
    const r = assertClosedSetExhaustive({ closedSet: ['a'], covered: ['a', 'c'] });
    expect(r.ok).toBe(false);
    expect(r.extra).toEqual(['c']);
  });

  it('开集正例：未知值留痕 + 默认放行 + 可升级 ⇒ 绿', () => {
    const r = assertOpenSetTolerant({ openSet: ['user/message'], observations: [{ value: 'future/event', decision: 'allow', traced: true, upgradeable: true }] });
    expect(r.ok).toBe(true);
    expect(r.unknown).toEqual(['future/event']);
  });

  it('开集反例①：未知值被拒绝 ⇒ 红（外部集合不得穷尽）', () => {
    const r = assertOpenSetTolerant({ openSet: [], observations: [{ value: 'future/event', decision: 'reject', traced: true, upgradeable: true }] });
    expect(r.ok).toBe(false);
    expect(r.findings[0].message).toContain('不得穷尽');
  });

  it('开集反例②：未知值没留痕 / 不可升级 ⇒ 红', () => {
    const untraced = assertOpenSetTolerant({ openSet: [], observations: [{ value: 'x', decision: 'allow', traced: false, upgradeable: true }] });
    expect(untraced.ok).toBe(false);
    const noUpgrade = assertOpenSetTolerant({ openSet: [], observations: [{ value: 'x', decision: 'allow', traced: true, upgradeable: false }] });
    expect(noUpgrade.ok).toBe(false);
  });
});

describe('R-8 · 环境可用性前置（provider adapter / 宿主服务）', () => {
  it('反例（真实事故形态）：声明的 provider 无 adapter ⇒ R-8 红并列出缺失项', () => {
    const r = assertEnvironmentReady({ required: ['xiaomi-token-plan-cn'], available: ['deepseek-official'] });
    expect(r.ok).toBe(false);
    expect(r.findings[0].id).toBe('R-8');
    expect(r.findings[0].missing).toBe('xiaomi-token-plan-cn');
    expect(r.findings[0].message).toContain('拒绝执行');
  });

  it('正例：依赖齐全 ⇒ 绿；缺项多时逐项列出', () => {
    expect(assertEnvironmentReady({ required: ['a', 'b'], available: ['a', 'b'] }).ok).toBe(true);
    const r = assertEnvironmentReady({ required: ['a', 'b'], available: ['a'] });
    expect(r.missing).toEqual(['b']);
  });

  it('未声明 required / 环境未知 ⇒ ok=null（不冒充通过）', () => {
    expect(assertEnvironmentReady({}).ok).toBeNull();
    const unknown = assertEnvironmentReady({ required: ['a'] });
    expect(unknown.ok).toBeNull();
    expect(unknown.skipped).toBe('environment-unknown');
  });
});

describe('checkRunContract · 汇总与"未提供≠通过"', () => {
  it('空输入 ⇒ 一条断言都没跑 ⇒ ok=null（unverifiable，不冒充通过）', () => {
    const rep = checkRunContract({});
    expect(rep.ok).not.toBe(true);
    expect(rep.ok).toBeNull();
    expect(rep.checks).toEqual([]);
    expect(rep.skipped).toEqual(['R-1', 'R-2a', 'R-3', 'R-2b', 'R-2b-2', 'R-5-closed', 'R-5-open', 'R-6', 'R-8']);
  });

  it('只提供部分输入 ⇒ skipped 列出未跑断言，ok 只由已跑项决定', () => {
    const rep = checkRunContract({ history: [{ phase: 'run', failed: false }] });
    expect(rep.family).toBe(RUN_CONTRACT_FAMILY);
    expect(rep.checks.map((c) => c.id)).toEqual(['R-1']);
    expect(rep.skipped).toEqual(['R-2a', 'R-3', 'R-2b', 'R-2b-2', 'R-5-closed', 'R-5-open', 'R-6', 'R-8']);
    expect(rep.ok).toBe(true);
  });

  it('任一断言红 ⇒ 汇总红 + findings 带规则号', () => {
    const rep = checkRunContract({
      history: [{ phase: 'run', failed: true }, { phase: 'reload', failed: false }],
      write: { ok: false },
      artifact: { complete: true },
      required: ['x'],
      provided: {},
      result: { compatible: true },
    });
    expect(rep.ok).toBe(false);
    expect(rep.findings.map((f) => f.id).sort()).toEqual(['R-1', 'R-2a', 'R-3']);
  });
});

describe('集成：check --json 的 runContract 段', () => {
  it('schemaVersion=4，runContract 段含三条规则，既有键不破坏', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-run-'));
    const file = path.join(dir, 's.jsonl');
    fs.writeFileSync(file, JSON.stringify({ type: 'session', version: 4, id: 'x', createdAt: 1 }) + '\n');
    const res = spawnSync(process.execPath, [CLI, 'check', file, '--json'], { encoding: 'utf8' });
    const payload = JSON.parse(res.stdout);
    expect(payload.schemaVersion).toBe('8');
    for (const k of ['ok', 'assessable', 'assessmentScope', 'host', 'support', 'migration', 'summary', 'violations', 'identity', 'errorContract']) {
      expect(Object.hasOwn(payload, k), `既有键 ${k} 丢了`).toBe(true);
    }
    expect(payload.runContract.family).toBe('run-contract');
    expect(payload.runContract.rules.map((r) => r.id)).toEqual(['R-3', 'R-1', 'R-2a', 'R-2b', 'R-2b-2', 'R-5', 'R-6', 'R-8']);
    expect(payload.runContract.note).toContain('RUN-CONTRACT');
  });
});
