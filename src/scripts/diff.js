// Diff: 2 つのテキストの差分（ES モジュール）。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
import { diffInline, diffLines } from '../lib/text-diff.js';
import { bindSegmented } from './segmented.js';
import { createAnnouncer } from './announce.js';
import { liveUpdate } from './live-update.js';
import { autoHeight } from './auto-height.js';
import './sw-register.js';

/** 省略するときに、変更の前後に残す変更のない行の数。 */
const CONTEXT = 3;
/** 描画する行の上限。これより多い行は表に入れない（大きな表でページが固まらないように）。 */
const MAX_ROWS = 5000;
/** 1 回の比較で、行の中の差分を求める文字数（UTF-16 単位）の合計の上限。 */
const INLINE_TOTAL = 1_000_000;

const MESSAGES = {
    same: '違いはありません。',
    finalNewlineOnly: '末尾の改行の有無だけが違います。',
    counts: (added, removed) => `削除 ${removed} 行・追加 ${added} 行`,
    announce: (counts, notes) => `${counts}。${notes}`,
    finalNewline: '末尾の改行の有無も違います。',
    inexact: '変更が多いため、最小の差分になっていない箇所があります。',
    truncated: (count) => `先頭の ${count.toLocaleString('ja-JP')} 行だけを表示しています。`,
    failed: '⚠ 比較できませんでした。',
    folded: (count) => `${count} 行省略`,
    rest: (count) => `以降の ${count.toLocaleString('ja-JP')} 行は表示していません`,
};

const LABELS = {
    beforeLine: '変更前の行',
    afterLine: '変更後の行',
    type: '種類',
    content: '内容',
    before: '変更前',
    after: '変更後',
    delete: '削除',
    insert: '追加',
};

const form = document.getElementById('diff-form');
const beforeInput = document.getElementById('diff-before');
const afterInput = document.getElementById('diff-after');
const ignoreSpace = document.getElementById('diff-ignore-space');
const collapse = document.getElementById('diff-collapse');
const output = document.getElementById('diff-output');
const count = document.getElementById('diff-count');
const status = document.getElementById('diff-status');
const resultBox = document.getElementById('diff-result');
const announcer = createAnnouncer(document.getElementById('diff-announce'));
const view = bindSegmented(document.getElementById('diff-view'), rerender);
// 狭い画面では左右に並べず、いつも 1 列で表示する（src/styles/tools/diff.css の切り替えボタンを隠す条件と同じ）。
const NARROW = matchMedia('(width < 48rem)');

/** @type {{ before: string, after: string } | null} 表示中の結果の入力（オプションの変更で比較し直す）。 */
let snapshot = null;
/** @type {ReturnType<typeof diffLines> | null} */
let result = null;
/** 行の中の差分の覚え書き（比較し直すたびに空にする）。parts は変更前の行 → 結果。 */
let inline = { parts: new Map(), chars: 0 };

function showStatus(message, state) {
    status.textContent = message;
    if (state) {
        status.dataset.state = state;
    } else {
        delete status.dataset.state;
    }
}

/** 想定外のエラー（メモリ不足など）を示す。 */
function showFailure() {
    clearOutput();
    output.hidden = false;
    showStatus(MESSAGES.failed, 'error');
}

function clearOutput() {
    snapshot = null;
    result = null;
    output.hidden = true;
    resultBox.hidden = true;
    resultBox.replaceChildren();
    count.textContent = '';
    showStatus('');
}

// ---------- 表示する行 ----------

/**
 * @typedef {{ changed: false, before: number, after: number }
 *   | { changed: true, before: number | null, after: number | null, partner?: number | null }} Row
 *   左右に並べる表示では、変更の行の before と after が両方あれば、それが対応する変更行の組。
 *   1 列表示では、変更の行は before か after の一方だけを持ち、partner が対応する相手の行（なければ null）。
 */

/**
 * 差分を表示する行に並べる。変更のまとまりの中で、同じ順番の削除行と追加行を対応させる。
 * 行の中の差分は、描画する行についてだけ後で求める（inlineFor）。
 * @param {'split' | 'unified'} layout
 * @returns {Row[]}
 */
function buildRows(layout) {
    const { entries } = result;
    /** @type {Row[]} */
    const rows = [];
    let index = 0;
    while (index < entries.length) {
        const entry = entries[index];
        if (entry.type === 'equal') {
            rows.push({ changed: false, before: entry.before, after: entry.after });
            index += 1;
            continue;
        }
        const deleted = [];
        const inserted = [];
        while (index < entries.length && entries[index].type === 'delete') deleted.push(entries[index++].before);
        while (index < entries.length && entries[index].type === 'insert') inserted.push(entries[index++].after);
        if (layout === 'split') {
            for (let k = 0; k < Math.max(deleted.length, inserted.length); k += 1) {
                rows.push({ changed: true, before: deleted[k] ?? null, after: inserted[k] ?? null });
            }
        } else {
            deleted.forEach((line, k) => rows.push({ changed: true, before: line, after: null, partner: inserted[k] ?? null }));
            inserted.forEach((line, k) => rows.push({ changed: true, before: null, after: line, partner: deleted[k] ?? null }));
        }
    }
    return rows;
}

/**
 * 対応する変更行の組の、行の中の差分（比較ごとに覚えておき、表示を切り替えても計算し直さない）。
 * 差分が最小でない（上限を超えた）とき、また 1 回の比較で調べた文字数が上限を超えたら求めない。
 * @param {number} before 変更前の行
 * @param {number} after 変更後の行
 * @returns {{ before: import('../lib/text-diff.js').Part[], after: import('../lib/text-diff.js').Part[] } | null}
 */
function inlineFor(before, after) {
    if (!result.exact) return null;
    if (inline.parts.has(before)) return inline.parts.get(before);
    const a = result.before[before];
    const b = result.after[after];
    let parts = null;
    if (inline.chars + a.length + b.length <= INLINE_TOTAL) {
        inline.chars += a.length + b.length;
        parts = diffInline(a, b, { ignoreWhitespace: ignoreSpace.checked });
    }
    inline.parts.set(before, parts);
    return parts;
}

/**
 * 変更から CONTEXT 行より離れた、変更のない行の並びを省略する。
 * @param {Row[]} rows
 * @returns {(Row | { folded: number })[]}
 */
function foldRows(rows) {
    const keep = new Uint8Array(rows.length);
    rows.forEach((row, index) => {
        if (!row.changed) return;
        keep.fill(1, Math.max(0, index - CONTEXT), Math.min(rows.length, index + CONTEXT + 1));
    });
    const out = [];
    let index = 0;
    while (index < rows.length) {
        if (keep[index]) {
            out.push(rows[index++]);
            continue;
        }
        let end = index;
        while (end < rows.length && !keep[end]) end += 1;
        // 1 行だけなら、省略の表示より行そのものを見せる。
        if (end - index === 1) out.push(rows[index]);
        else out.push({ folded: end - index });
        index = end;
    }
    return out;
}

// ---------- 描画（DOM は createElement / textContent で組み立てる） ----------

function cell(className, text = '') {
    const td = document.createElement('td');
    td.className = className;
    td.textContent = text;
    return td;
}

function lineNumber(line, state) {
    return cell(`diff-num ${state}`, line === null ? '' : String(line + 1));
}

/** 記号（+ / -）。読み上げでは「追加」「削除」と読ませる。 */
function sign(type, state) {
    const td = cell(`diff-sign ${state}`);
    if (!type) return td;
    const mark = document.createElement('span');
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = type === 'insert' ? '+' : '-';
    const label = document.createElement('span');
    label.className = 'visually-hidden';
    label.textContent = LABELS[type];
    td.append(mark, label);
    return td;
}

/**
 * 行の内容。行の中の差分があれば、変わった部分を del / ins で示す。
 * @param {string} text
 * @param {import('../lib/text-diff.js').Part[] | null} parts
 * @param {'del' | 'ins'} tag
 * @param {string} state
 */
function content(text, parts, tag, state) {
    const td = cell(`diff-text ${state}`);
    if (!parts) {
        td.textContent = text;
        return td;
    }
    for (const part of parts) {
        if (part.changed) {
            const mark = document.createElement(tag);
            mark.textContent = part.text;
            td.append(mark);
        } else {
            td.append(part.text);
        }
    }
    return td;
}

/** 片側（変更前または変更後）の 3 つのセル。 */
function side(row, which) {
    const line = row[which];
    const lines = which === 'before' ? result.before : result.after;
    if (line === null) {
        return [lineNumber(null, 'is-empty'), sign(null, 'is-empty'), cell('diff-text is-empty')];
    }
    if (!row.changed) {
        return [lineNumber(line, ''), sign(null, ''), content(lines[line], null, 'del', '')];
    }
    const pair = row.before !== null && row.after !== null ? inlineFor(row.before, row.after) : null;
    const [type, tag, state, parts] =
        which === 'before' ? ['delete', 'del', 'is-del', pair?.before] : ['insert', 'ins', 'is-ins', pair?.after];
    return [lineNumber(line, state), sign(type, state), content(lines[line], parts, tag, state)];
}

function headerRow(labels) {
    const tr = document.createElement('tr');
    for (const label of labels) {
        // 見出しは画面には出さない。th は表に残し、中の文字だけを隠す（表の構造を支援技術に保つ）。
        const th = document.createElement('th');
        th.scope = 'col';
        const text = document.createElement('span');
        text.className = 'visually-hidden';
        text.textContent = label;
        th.append(text);
        tr.append(th);
    }
    return tr;
}

function colgroup(groups) {
    const element = document.createElement('colgroup');
    for (let i = 0; i < groups; i += 1) {
        for (const name of ['diff-col-num', 'diff-col-sign', 'diff-col-text']) {
            const col = document.createElement('col');
            col.className = name;
            element.append(col);
        }
    }
    return element;
}

function render() {
    const { added, removed, exact, finalNewlineDiffers } = result;
    output.hidden = false;
    if (added === 0 && removed === 0) {
        resultBox.hidden = true;
        resultBox.replaceChildren();
        count.textContent = '';
        showStatus(finalNewlineDiffers ? MESSAGES.finalNewlineOnly : MESSAGES.same);
        return;
    }

    const layout = view.value === 'unified' || NARROW.matches ? 'unified' : 'split';
    const rows = buildRows(layout);
    const all = collapse.checked ? foldRows(rows) : rows;
    const shown = all.length > MAX_ROWS ? all.slice(0, MAX_ROWS) : all;
    const columns = layout === 'split' ? 6 : 4;

    const table = document.createElement('table');
    table.className = `diff-table diff-table--${layout}`;
    table.setAttribute('aria-label', '差分');
    // 行番号の列の幅（桁数）。style 属性は使わず、CSS で data-digits に対応させる。
    table.dataset.digits = String(String(Math.max(result.before.length, result.after.length, 1)).length);
    const thead = document.createElement('thead');
    if (layout === 'split') {
        table.append(colgroup(2));
        thead.append(headerRow([LABELS.beforeLine, LABELS.type, LABELS.before, LABELS.afterLine, LABELS.type, LABELS.after]));
    } else {
        const group = colgroup(1);
        group.prepend(Object.assign(document.createElement('col'), { className: 'diff-col-num' }));
        table.append(group);
        thead.append(headerRow([LABELS.beforeLine, LABELS.afterLine, LABELS.type, LABELS.content]));
    }
    const tbody = document.createElement('tbody');
    for (const row of shown) {
        const tr = document.createElement('tr');
        if ('folded' in row) {
            const td = cell('diff-fold', MESSAGES.folded(row.folded));
            td.colSpan = columns;
            tr.append(td);
        } else if (layout === 'split') {
            tr.append(...side(row, 'before'), ...side(row, 'after'));
        } else if (!row.changed) {
            tr.append(
                lineNumber(row.before, ''),
                lineNumber(row.after, ''),
                sign(null, ''),
                // 空白を無視して同じとみなした行は、変更前の内容を表示する。
                content(result.before[row.before], null, 'del', ''),
            );
        } else if (row.before !== null) {
            tr.append(
                lineNumber(row.before, 'is-del'),
                lineNumber(null, 'is-del'),
                sign('delete', 'is-del'),
                content(
                    result.before[row.before],
                    row.partner === null ? null : inlineFor(row.before, row.partner)?.before,
                    'del',
                    'is-del',
                ),
            );
        } else {
            tr.append(
                lineNumber(null, 'is-ins'),
                lineNumber(row.after, 'is-ins'),
                sign('insert', 'is-ins'),
                content(
                    result.after[row.after],
                    row.partner === null ? null : inlineFor(row.partner, row.after)?.after,
                    'ins',
                    'is-ins',
                ),
            );
        }
        tbody.append(tr);
    }
    if (shown.length < all.length) {
        const tr = document.createElement('tr');
        const td = cell('diff-fold', MESSAGES.rest(all.length - shown.length));
        td.colSpan = columns;
        tr.append(td);
        tbody.append(tr);
    }
    table.append(thead, tbody);
    resultBox.replaceChildren(table);
    resultBox.hidden = false;

    count.textContent = MESSAGES.counts(added, removed);
    const notes = [];
    if (finalNewlineDiffers) notes.push(MESSAGES.finalNewline);
    if (!exact) notes.push(MESSAGES.inexact);
    if (shown.length < all.length) notes.push(MESSAGES.truncated(MAX_ROWS));
    showStatus(notes.join(''), exact && shown.length === all.length ? undefined : 'warning');
}

/** 表示中の入力を、いまのオプションで比較し直して描画する。 */
function compareShown() {
    try {
        result = diffLines(snapshot.before, snapshot.after, { ignoreWhitespace: ignoreSpace.checked });
        inline = { parts: new Map(), chars: 0 };
        render();
    } catch (error) {
        // メモリ不足などの想定外のエラー。ブラウザによって型が違うため、まとめて扱う（原因はコンソールに残す）。
        console.error(error);
        showFailure();
    }
}

/** いまの入力を比較する。2 つとも空なら何も出さない。 */
function update() {
    if (!beforeInput.value && !afterInput.value) {
        clearOutput();
        return;
    }
    snapshot = { before: beforeInput.value, after: afterInput.value };
    compareShown();
}

const live = liveUpdate(update);

/** いまの結果を一文で（読み上げ用）。 */
function summary() {
    if (output.hidden) return '';
    return count.textContent ? MESSAGES.announce(count.textContent, status.textContent) : status.textContent;
}

for (const input of [beforeInput, afterInput]) {
    input.addEventListener('input', () => {
        announcer.cancel();
        live.schedule(beforeInput.value.length + afterInput.value.length);
    });
    // 結果の読み上げは確定したとき（change）だけ。
    input.addEventListener('change', () => {
        live.flush();
        announcer.later(summary());
    });
}

// フォームは送信しない（ボタンがないので暗黙の送信も起きないが、念のため）。
form.addEventListener('submit', (event) => event.preventDefault());

// オプションを変えたら、比較した内容から表示し直す（入力欄の編集途中の内容は使わない。フォーカスは動かさない）。
ignoreSpace.addEventListener('change', () => {
    if (snapshot) compareShown();
});

function rerender() {
    if (!result) return;
    try {
        render();
    } catch (error) {
        console.error(error);
        showFailure();
    }
}
collapse.addEventListener('change', rerender);
NARROW.addEventListener('change', rerender);

autoHeight(beforeInput, afterInput);
// 戻る操作などで値が残っていれば、その値で比較する。
if (beforeInput.value || afterInput.value) live.now();
