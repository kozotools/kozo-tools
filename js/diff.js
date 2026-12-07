// DIFF KOZO: 2 つのテキストの差分（ES モジュール）。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
import { diffInline, diffLines } from './text-diff.js';
import './sw-register.js';

/** 省略するときに、変更の前後に残す変更のない行の数。 */
const CONTEXT = 3;

const MESSAGES = {
    same: '違いはありません。',
    finalNewlineOnly: '末尾の改行の有無だけが違います。',
    counts: (added, removed) => `追加 ${added} 行、削除 ${removed} 行。`,
    finalNewline: '末尾の改行の有無も違います。',
    inexact: '変更が多いため、最小の差分になっていない箇所があります。',
    failed: 'エラー: 比較できませんでした。入力が大きすぎる可能性があります。',
    folded: (count) => `${count} 行省略`,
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
const viewSelect = document.getElementById('diff-view');
const ignoreSpace = document.getElementById('diff-ignore-space');
const collapse = document.getElementById('diff-collapse');
const status = document.getElementById('diff-status');
const resultBox = document.getElementById('diff-result');

/** @type {{ before: string, after: string } | null} 表示中の結果の入力（オプションの変更で比較し直す）。 */
let snapshot = null;
/** @type {ReturnType<typeof diffLines> | null} */
let result = null;

function showStatus(message, state) {
    status.textContent = message;
    if (state) {
        status.dataset.state = state;
    } else {
        delete status.dataset.state;
    }
}

function clearOutput() {
    snapshot = null;
    result = null;
    resultBox.hidden = true;
    resultBox.replaceChildren();
    showStatus('');
}

// ---------- 表示する行 ----------

/**
 * @typedef {{ changed: false, before: number, after: number }
 *   | { changed: true, before: number | null, after: number | null,
 *       partsBefore: import('./text-diff.js').Part[] | null, partsAfter: import('./text-diff.js').Part[] | null }} Row
 *   1 列表示では、変更の行は before か after の一方だけを持つ。
 */

/**
 * 差分を表示する行に並べる。変更のまとまりの中で、同じ順番の削除行と追加行を対応させ、行の中の差分を求める。
 * @param {'split' | 'unified'} view
 * @returns {Row[]}
 */
function buildRows(view) {
    const { entries } = result;
    const options = { ignoreWhitespace: ignoreSpace.checked };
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
        const inline = deleted.map((line, k) =>
            k < inserted.length ? diffInline(result.before[line], result.after[inserted[k]], options) : null,
        );
        if (view === 'split') {
            for (let k = 0; k < Math.max(deleted.length, inserted.length); k += 1) {
                rows.push({
                    changed: true,
                    before: deleted[k] ?? null,
                    after: inserted[k] ?? null,
                    partsBefore: inline[k]?.before ?? null,
                    partsAfter: inline[k]?.after ?? null,
                });
            }
        } else {
            deleted.forEach((line, k) =>
                rows.push({ changed: true, before: line, after: null, partsBefore: inline[k]?.before ?? null, partsAfter: null }),
            );
            inserted.forEach((line, k) =>
                rows.push({ changed: true, before: null, after: line, partsBefore: null, partsAfter: inline[k]?.after ?? null }),
            );
        }
    }
    return rows;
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
 * @param {import('./text-diff.js').Part[] | null} parts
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
    const [type, tag, state, parts] =
        which === 'before' ? ['delete', 'del', 'is-del', row.partsBefore] : ['insert', 'ins', 'is-ins', row.partsAfter];
    return [lineNumber(line, state), sign(type, state), content(lines[line], parts, tag, state)];
}

function headerRow(labels) {
    const tr = document.createElement('tr');
    for (const label of labels) {
        const th = document.createElement('th');
        th.scope = 'col';
        th.textContent = label;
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
    if (added === 0 && removed === 0) {
        resultBox.hidden = true;
        resultBox.replaceChildren();
        showStatus(finalNewlineDiffers ? MESSAGES.finalNewlineOnly : MESSAGES.same);
        return;
    }

    const view = viewSelect.value === 'unified' ? 'unified' : 'split';
    const rows = buildRows(view);
    const shown = collapse.checked ? foldRows(rows) : rows;
    const columns = view === 'split' ? 6 : 4;

    const table = document.createElement('table');
    table.className = `diff-table diff-table--${view}`;
    table.setAttribute('aria-label', '差分');
    const digits = String(Math.max(result.before.length, result.after.length, 1)).length;
    table.style.setProperty('--diff-digits', String(digits));
    const thead = document.createElement('thead');
    thead.className = 'visually-hidden';
    if (view === 'split') {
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
        } else if (view === 'split') {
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
                content(result.before[row.before], row.partsBefore, 'del', 'is-del'),
            );
        } else {
            tr.append(
                lineNumber(null, 'is-ins'),
                lineNumber(row.after, 'is-ins'),
                sign('insert', 'is-ins'),
                content(result.after[row.after], row.partsAfter, 'ins', 'is-ins'),
            );
        }
        tbody.append(tr);
    }
    table.append(thead, tbody);
    resultBox.replaceChildren(table);
    resultBox.hidden = false;

    const notes = [MESSAGES.counts(added, removed)];
    if (finalNewlineDiffers) notes.push(MESSAGES.finalNewline);
    if (!exact) notes.push(MESSAGES.inexact);
    showStatus(notes.join(''), exact ? undefined : 'warning');
}

/** 表示中の入力を、いまのオプションで比較し直して描画する。 */
function compareShown() {
    try {
        result = diffLines(snapshot.before, snapshot.after, { ignoreWhitespace: ignoreSpace.checked });
        render();
    } catch {
        // メモリ不足などの想定外のエラー。ブラウザによって型が違うため、まとめて扱う。
        clearOutput();
        showStatus(MESSAGES.failed, 'error');
    }
}

form.addEventListener('submit', (event) => {
    // 送信はせず、この端末の中で比較する。
    event.preventDefault();
    snapshot = { before: beforeInput.value, after: afterInput.value };
    compareShown();
});

// Ctrl / ⌘ + Enter でも比較する。Enter 単体は改行のまま。
// IME の変換中は何もしない（Modern Web Guidance: ime-safe-enter-submit。Safari 向けに keyCode 229 も見る）。
for (const input of [beforeInput, afterInput]) {
    input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
        if (event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        form.requestSubmit();
    });
}

// 結果を表示している間は、オプションを変えるとすぐに表示し直す。
// 入力欄の今の内容ではなく、比較したときの内容を使う。フォーカスは動かさない。
ignoreSpace.addEventListener('change', () => {
    if (snapshot) compareShown();
});
for (const control of [viewSelect, collapse]) {
    control.addEventListener('change', () => {
        if (!result) return;
        try {
            render();
        } catch {
            clearOutput();
            showStatus(MESSAGES.failed, 'error');
        }
    });
}
