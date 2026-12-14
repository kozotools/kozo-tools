// テストが使うツールの一覧と、配信するページのパス（ツールの登録 src/tools.js から作る）。
import { TOOLS } from '../../src/tools.js';

export { TOOLS };

/** トップページと各ツールのページ（ルートからのパス）。 */
export const PAGE_PATHS = ['/', ...TOOLS.map((t) => '/' + t.slug)];
