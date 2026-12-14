// 移行中だけ使う。旧 <slug>.html と dist/<slug>.html の <main> を比べる（Task 7 で削除する）。
//   node scripts/compare-markup.mjs <slug> [旧ファイル] [新ファイル]
// 各行の先頭と末尾の空白と空行を無視し、旧ファイルの href="<x>.html" と href="./" を
// 新しい URL（/<x>、/）に読み替える。それ以外は手を加えずに比べる。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);

function normalize(html, { legacy }) {
  const main = html.match(/<main\b[\s\S]*?<\/main>/)?.[0];
  if (!main) throw new Error('<main> が見つかりません');
  let text = main;
  if (legacy) {
    text = text.replace(/href="([a-z0-9-]+)\.html"/g, 'href="/$1"').replace(/href="\.\/"/g, 'href="/"');
  }
  return text.split('\n').map((line) => line.trim()).filter(Boolean);
}

const [slug, oldPath, newPath] = process.argv.slice(2);
if (!slug) {
  console.error('使い方: node scripts/compare-markup.mjs <slug> [旧ファイル] [新ファイル]');
  process.exit(2);
}
const before = normalize(readFileSync(oldPath ?? fileURLToPath(new URL(`${slug}.html`, root)), 'utf8'), { legacy: true });
const after = normalize(readFileSync(newPath ?? fileURLToPath(new URL(`dist/${slug}.html`, root)), 'utf8'), { legacy: false });

let differs = before.length !== after.length;
for (let i = 0; i < Math.max(before.length, after.length); i++) {
  if (before[i] !== after[i]) {
    differs = true;
    console.log(`行 ${i + 1}:\n- ${before[i] ?? '(なし)'}\n+ ${after[i] ?? '(なし)'}`);
  }
}
if (differs) {
  console.log(`${slug}: <main> が一致しません`);
  process.exit(1);
}
console.log(`${slug}: <main> が一致しました（${before.length} 行）`);
