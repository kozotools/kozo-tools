// ビルド結果（dist）を読むテスト（tests/build/*.test.mjs）用の Vitest 設定。開発時のテストだけで使う。
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['tests/build/**/*.test.mjs'], environment: 'node' },
});
