/**
 * dsh-log-contract · lib/host-fold-surface.js —— `foldSurface` 的**宿主代际感知**解析
 * （与 dsh-retrace `lib/adapter/fold-surface.js` 同款；issue #8 跨宿主代际导入）
 *
 * 背景：宿主新代际起 `foldSurface` 从 `@deepseek-ai/dsh-session` 迁到
 * `@deepseek-ai/dsh-session-store`；本包其余用到的符号
 * （`isSurfaceEligibleType` / `KNOWN_SESSION_EVENT_TYPES` / `SESSION_FORMAT_VERSION` /
 * `adoptSessionEvent`）**两代仍从旧入口导出** ⇒ 只有 `foldSurface` 需要代际解析。
 * 静态 `import { foldSurface } from '@deepseek-ai/dsh-session'` 在新宿主导入期即抛
 * "does not provide an export named 'foldSurface'" ⇒ 本包整包不可加载（装即坏）。
 *
 * 解析顺序：① 旧入口（旧宿主 ⇒ 与改动前逐字一致）；② 旧入口不可用/无导出 ⇒ 新包入口；
 * ③ 两代都拿不到 ⇒ **显式抛错**（消息含两处入口，不静默降级）。解析结果进程内缓存一次。
 * 解析器可注入（tryOld/tryNew），便于正/反例单测。
 */
let cached = null;

const defaultTryOld = () => import('@deepseek-ai/dsh-session').then((m) => m?.foldSurface);
const defaultTryNew = () => import('@deepseek-ai/dsh-session-store').then((m) => m?.foldSurface ?? m?.default?.foldSurface);

/**
 * @param {{tryOld?:Function, tryNew?:Function, reset?:boolean}} [opts]
 * @returns {Promise<Function>} 宿主 `foldSurface` 实现
 * @throws 两个代际都拿不到 ⇒ Error（消息含两处入口）
 */
export async function resolveFoldSurface({ tryOld = defaultTryOld, tryNew = defaultTryNew, reset = false } = {}) {
  if (reset) cached = null;
  if (cached !== null) return cached;
  let oldError = null;
  try {
    const fn = await tryOld();
    if (typeof fn === 'function') { cached = fn; return fn; }
    oldError = new Error('old-entry: foldSurface is not a function');
  } catch (error) { oldError = error; }
  try {
    const fn = await tryNew();
    if (typeof fn === 'function') { cached = fn; return fn; }
    throw new Error('new-entry: foldSurface is not a function');
  } catch (newError) {
    throw new Error(`foldSurface unavailable: neither @deepseek-ai/dsh-session nor @deepseek-ai/dsh-session-store supplied it (old: ${String(oldError?.message ?? oldError)}; new: ${String(newError?.message ?? newError)})`);
  }
}

/** 仅测试用：清缓存。 */
export function __resetFoldSurfaceCache() { cached = null; }
