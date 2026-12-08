// Node だけで動く単体テスト（tests/unit/*.test.mjs）用の Vitest 設定（開発時のテストだけで使い、サイトには関係しない）。
// ブラウザが要るテストは Playwright（tests/*.spec.mjs）で動かす。
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['tests/unit/**/*.test.mjs'], environment: 'node' },
});
