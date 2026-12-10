/**
 * issue #8：`foldSurface` 跨宿主代际解析（`lib/host-fold-surface.js` 专用正/反例单测，
 * 仿 dsh-retrace `test/fold-surface-generations.test.js` 4 例）：
 *   ① old-only ⇒ 旧实现（不触碰新包）；② new-only ⇒ 新实现（回落 `dsh-session-store`）；
 *   ③ both-absent ⇒ 显式抛错且消息含两处入口（不静默降级）；④ 进程内只解析一次（缓存）。
 * 全部用注入的 tryOld/tryNew 假实现，不依赖本机装了哪一代宿主包。
 */
import { describe, it, expect, vi } from 'vitest';
import { resolveFoldSurface, __resetFoldSurfaceCache } from '../lib/host-fold-surface.js';

describe('host-fold-surface · foldSurface 代际感知', () => {
  it('正例① old-only ⇒ 旧实现（不触碰新包）', async () => {
    __resetFoldSurfaceCache();
    const old = vi.fn(() => function oldFold() {});
    const neu = vi.fn(() => function newFold() {});
    const fn = await resolveFoldSurface({ tryOld: async () => old(), tryNew: async () => neu(), reset: true });
    expect(fn.name).toBe('oldFold');
    expect(neu).not.toHaveBeenCalled();
  });

  it('正例② new-only（旧入口无导出/不可用）⇒ 新实现', async () => {
    __resetFoldSurfaceCache();
    const fn = await resolveFoldSurface({ tryOld: async () => undefined, tryNew: async () => function newFold() {}, reset: true });
    expect(fn.name).toBe('newFold');

    __resetFoldSurfaceCache();
    const fn2 = await resolveFoldSurface({
      tryOld: async () => { throw new Error('ERR_MODULE_NOT_FOUND'); },
      tryNew: async () => function newFold2() {},
      reset: true,
    });
    expect(fn2.name).toBe('newFold2');
  });

  it('反例 both-absent ⇒ 抛错且消息含两处入口（不静默）', async () => {
    __resetFoldSurfaceCache();
    await expect(resolveFoldSurface({ tryOld: async () => undefined, tryNew: async () => undefined, reset: true }))
      .rejects.toThrow(/foldSurface unavailable.*dsh-session.*dsh-session-store/);
  });

  it('缓存：同一进程只解析一次', async () => {
    __resetFoldSurfaceCache();
    const tryOld = vi.fn(async () => function f() {});
    await resolveFoldSurface({ tryOld, tryNew: async () => undefined, reset: true });
    await resolveFoldSurface({ tryOld, tryNew: async () => undefined });
    expect(tryOld).toHaveBeenCalledTimes(1);
  });
});
