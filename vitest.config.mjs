import { defineConfig } from 'vitest/config';

// 部分用例会本地执行 `npm pack --dry-run --json` 取包内容清单（每次 ~1–3s，多夹具调用叠加），
// 默认 5s 超时不够 ⇒ 统一放宽，避免把"慢"误报成"红"。不影响产物与发布面。
export default defineConfig({
  test: {
    // 仓库根下的自指软链 dsh-log-contract → . 会让按名过滤的用例被重复发现
    exclude: ['**/node_modules/**', '**/dist/**', 'dsh-log-contract/**'],
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
