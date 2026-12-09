// @tanstack/oracles の oracle ファイル専用の Vitest 設定（開発時のテストだけで使い、サイトには関係しない）。
// Playwright のテスト（tests/*.spec.mjs）を拾わないよう、oracle ファイルだけを対象にする。
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['tests/**/*oracle*.test.ts'] },
});
