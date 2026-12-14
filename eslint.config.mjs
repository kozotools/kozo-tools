// @tanstack/oracles の oracle ファイル用の ESLint 設定（開発時だけ使う。サイトのコードの書式は対象にしない）。
import oracles from '@tanstack/eslint-plugin-oracles';
import tsParser from '@typescript-eslint/parser';

export default [
  { ignores: ['node_modules/**', 'dist/**', '.wrangler/**', 'test-results/**', 'playwright-report/**'] },
  oracles.configs.recommended,
  { files: ['tests/**/*oracle*.ts'], languageOptions: { parser: tsParser } },
  // 本番コードは src/ にあるので、probe の書き方の規則をそこにも当てる。
  { files: ['src/**/*.js'], plugins: { oracle: oracles }, rules: { 'oracle/probe-form': 'error' } },
];
