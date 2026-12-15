// ツールの登録（唯一の元）。順序はトップページの一覧の順序。
// トップページの一覧と、テストが使うツールの一覧は、ここから作る。
// ページ、スクリプト、CSS は別のファイルに足す（CLAUDE.md の「Adding a tool」）。
/** @type {ReadonlyArray<{ slug: string, name: string, description: string }>} */
export const TOOLS = [
  { slug: 'qr', name: 'QR', description: 'QR コードを作る' },
  { slug: 'json', name: 'JSON', description: 'JSON を整形する' },
  { slug: 'contrast', name: 'Contrast', description: '2 色のコントラスト比を確かめる' },
  { slug: 'password', name: 'Password', description: 'パスワードを作る' },
  { slug: 'diff', name: 'Diff', description: '2 つのテキストの差分を見る' },
  { slug: 'url', name: 'URL', description: 'URL をエンコード・デコードする' },
  { slug: 'svg', name: 'SVG', description: 'SVG を Data URL にする' },
  { slug: 'ratio', name: 'Ratio', description: '黄金比・白銀比で長さを求める' },
  { slug: 'timestamp', name: 'Timestamp', description: 'Unix 時間と日時を相互に変換する' },
];
