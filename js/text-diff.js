// DIFF KOZO: 2 つのテキストの差分（DOM に依存しない ES モジュール）。
//
// - 行単位の差分は Myers の O(ND) アルゴリズム（線形空間の middle snake 版）。
//   計算量に上限（LINE_BUDGET）を設け、超えた範囲は「まとめて削除して追加」として返す（正しいが最小ではない）。
// - 対応する変更行どうしは、単語単位（Intl.Segmenter。日本語も単語に分ける）で差分を取り、変わった部分を示す。
// - 行の区切りは \n だけ（テキストエリアの値は改行が \n に正規化されている）。末尾の改行の有無は別に返す。

/** 行単位の差分で調べる対角線の数の上限。超えると残りの範囲は最小の差分を求めない。 */
export const LINE_BUDGET = 30_000_000;
/** 1 組の変更行の中の差分で調べる対角線の数の上限。超えると行全体を変更として扱う。 */
export const INLINE_BUDGET = 200_000;
/** 行の中の差分を求める行の長さ（2 行の合計、UTF-16 単位）の上限。超えると単語に分けずに行全体を変更とする。 */
export const INLINE_MAX_LENGTH = 10_000;
/** 変わっていない部分がこの割合より少ない行どうしは、部分を示さず行全体を変更とする（細切れの表示を避ける）。 */
const INLINE_MIN_SHARED = 0.3;

/**
 * @typedef {{ type: 'equal', before: number, after: number }
 *   | { type: 'delete', before: number }
 *   | { type: 'insert', after: number }} Entry
 *   before / after は 0 始まりの行番号。変更のまとまりの中では、削除が追加より先に並ぶ。
 */

/**
 * @typedef {object} DiffOptions
 * @property {boolean} [ignoreWhitespace] 空白（スペース、タブなど）の違いをすべて無視する
 */

/**
 * テキストを行に分ける。末尾の改行は行を増やさない（"a\n" も "a" も 1 行）。
 * @param {string} text
 * @returns {{ lines: string[], finalNewline: boolean }}
 */
export function splitLines(text) {
    if (text === '') return { lines: [], finalNewline: false };
    const lines = text.split('\n');
    const finalNewline = lines.at(-1) === '';
    if (finalNewline) lines.pop();
    return { lines, finalNewline };
}

/**
 * 比較に使うキー（オプションで無視する違いを取り除いた文字列）。
 * @param {string} text
 * @param {DiffOptions} options
 */
function normalize(text, { ignoreWhitespace = false }) {
    return ignoreWhitespace ? text.replace(/\s+/gu, '') : text;
}

/**
 * 文字列の列を、同じキーが同じ番号になる整数の列に変える。
 * @param {string[][]} lists
 * @returns {Int32Array[]}
 */
function intern(lists, key) {
    const ids = new Map();
    return lists.map((list) =>
        Int32Array.from(list, (item) => {
            const k = key(item);
            let id = ids.get(k);
            if (id === undefined) {
                id = ids.size;
                ids.set(k, id);
            }
            return id;
        }),
    );
}

/**
 * 2 つの整数列の差分を求める（Myers、線形空間）。
 * @param {Int32Array} a
 * @param {Int32Array} b
 * @param {number} budget 調べる対角線の数の上限
 * @returns {{ ops: Uint8Array, exact: boolean, cost: number }}
 *   ops は a と b を先頭から読む手順: 0 = 共通、1 = a だけ（削除）、2 = b だけ（追加）。
 *   cost は調べた対角線の数（計算量の目安。テストで使う）。
 */
export function diffSequences(a, b, budget) {
    const ops = new Uint8Array(a.length + b.length);
    let length = 0;
    // middleSnake は対角線 -d-1 〜 d+1（d ≤ 両方の長さの和の半分）を読み書きする。
    const max = Math.ceil((a.length + b.length) / 2);
    const vf = new Int32Array(2 * max + 3);
    const vb = new Int32Array(2 * max + 3);
    const offset = max + 1;
    const state = { cost: 0, exact: true };

    const emit = (op, count) => {
        ops.fill(op, length, length + count);
        length += count;
    };

    // 再帰の代わりにスタックで処理する（先頭側から順に出力するため、後で処理する範囲を先に積む）。
    // [aLo, aHi, bLo, bHi, tail]: 範囲 [aLo, aHi) × [bLo, bHi) の差分を出力し、続けて共通部分を tail 個出力する。
    const stack = [[0, a.length, 0, b.length, 0]];
    while (stack.length) {
        let [aLo, aHi, bLo, bHi, tail] = stack.pop();
        // 共通の先頭と末尾を除く（末尾は tail に足して、範囲のあとに出力する）。
        const start = aLo;
        while (aLo < aHi && bLo < bHi && a[aLo] === b[bLo]) {
            aLo += 1;
            bLo += 1;
        }
        emit(0, aLo - start);
        const end = aHi;
        while (aLo < aHi && bLo < bHi && a[aHi - 1] === b[bHi - 1]) {
            aHi -= 1;
            bHi -= 1;
        }
        tail += end - aHi;
        if (aLo === aHi || bLo === bHi) {
            emit(1, aHi - aLo);
            emit(2, bHi - bLo);
            emit(0, tail);
            continue;
        }
        const snake = state.cost <= budget ? middleSnake(a, aLo, aHi, b, bLo, bHi, vf, vb, offset, state, budget) : null;
        if (snake === null) {
            // 上限を超えた: この範囲はまとめて削除して追加する。
            state.exact = false;
            emit(1, aHi - aLo);
            emit(2, bHi - bLo);
            emit(0, tail);
            continue;
        }
        const [x0, y0, x1, y1] = snake;
        stack.push([x1, aHi, y1, bHi, tail], [aLo, x0, bLo, y0, x1 - x0]);
    }
    return { ops: ops.subarray(0, length), exact: state.exact, cost: state.cost };
}

/**
 * 最短の編集経路の中央にある snake（共通部分の斜めの区間）を返す。上限を超えたら null。
 * 先頭と末尾は共通でなく、どちらの範囲も空でないこと。
 * @returns {[number, number, number, number] | null} snake の始点 (x0, y0) と終点 (x1, y1)（絶対位置）
 */
function middleSnake(a, aLo, aHi, b, bLo, bHi, vf, vb, offset, state, budget) {
    const n = aHi - aLo;
    const m = bHi - bLo;
    const delta = n - m;
    const odd = (delta & 1) !== 0;
    vf[offset + 1] = 0;
    vb[offset + 1] = 0;
    const half = Math.ceil((n + m) / 2);
    // 最短の経路は d ≤ half で前後が重なるので、ループを抜けることはない（抜けたら上限超えと同じに扱う）。
    for (let d = 0; d <= half; d += 1) {
        state.cost += 2 * d + 1;
        if (state.cost > budget) return null;
        // 前から。
        for (let k = -d; k <= d; k += 2) {
            let x = k === -d || (k !== d && vf[offset + k - 1] < vf[offset + k + 1]) ? vf[offset + k + 1] : vf[offset + k - 1] + 1;
            let y = x - k;
            const x0 = x;
            const y0 = y;
            while (x < n && y < m && a[aLo + x] === b[bLo + y]) {
                x += 1;
                y += 1;
            }
            vf[offset + k] = x;
            if (odd && k >= delta - (d - 1) && k <= delta + (d - 1) && x + vb[offset + delta - k] >= n) {
                return [aLo + x0, bLo + y0, aLo + x, bLo + y];
            }
        }
        // 後ろから（逆順の列で数える。逆順の対角線 kr は前からの対角線 delta - kr にあたる）。
        for (let kr = -d; kr <= d; kr += 2) {
            let x = kr === -d || (kr !== d && vb[offset + kr - 1] < vb[offset + kr + 1]) ? vb[offset + kr + 1] : vb[offset + kr - 1] + 1;
            let y = x - kr;
            const x0 = x;
            const y0 = y;
            while (x < n && y < m && a[aHi - 1 - x] === b[bHi - 1 - y]) {
                x += 1;
                y += 1;
            }
            vb[offset + kr] = x;
            const k = delta - kr;
            if (!odd && k >= -d && k <= d && x + vf[offset + k] >= n) {
                return [aHi - x, bHi - y, aHi - x0, bHi - y0];
            }
        }
    }
    return null;
}

/**
 * 2 つのテキストの行単位の差分。
 * @param {string} before
 * @param {string} after
 * @param {DiffOptions} [options]
 */
export function diffLines(before, after, options = {}) {
    const a = splitLines(before);
    const b = splitLines(after);
    const [ia, ib] = intern([a.lines, b.lines], (line) => normalize(line, options));
    const { ops, exact } = diffSequences(ia, ib, LINE_BUDGET);
    /** @type {Entry[]} */
    const entries = [];
    let i = 0;
    let j = 0;
    let added = 0;
    let removed = 0;
    for (const op of ops) {
        if (op === 0) {
            entries.push({ type: 'equal', before: i++, after: j++ });
        } else if (op === 1) {
            entries.push({ type: 'delete', before: i++ });
            removed += 1;
        } else {
            entries.push({ type: 'insert', after: j++ });
            added += 1;
        }
    }
    return {
        before: a.lines,
        after: b.lines,
        entries: groupChanges(entries),
        added,
        removed,
        exact,
        // 末尾の改行の有無の違い。両側に最終行があるときだけ（空のテキストには問えない）。空白を無視するときは違いとしない。
        finalNewlineDiffers:
            !options.ignoreWhitespace && a.finalNewline !== b.finalNewline && a.lines.length > 0 && b.lines.length > 0,
    };
}

/**
 * 連続する変更の中で、削除を追加より先に並べる（行の順序はそれぞれ保つ）。
 * @param {Entry[]} entries
 * @returns {Entry[]}
 */
function groupChanges(entries) {
    const out = [];
    let deletes = [];
    let inserts = [];
    const flush = () => {
        // スプレッドで渡すと、引数の数の上限（約 12 万）を超える大きなまとまりで RangeError になる。
        for (const entry of deletes) out.push(entry);
        for (const entry of inserts) out.push(entry);
        deletes = [];
        inserts = [];
    };
    for (const entry of entries) {
        if (entry.type === 'delete') deletes.push(entry);
        else if (entry.type === 'insert') inserts.push(entry);
        else {
            flush();
            out.push(entry);
        }
    }
    flush();
    return out;
}

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;
// Intl.Segmenter がない環境の代わり: 英数字の並び、空白の並び、それ以外は 1 文字（結合文字を含む）ずつ。
const FALLBACK_TOKEN = /[\p{L}\p{N}_]+|\s+|\P{M}\p{M}*|\p{M}+/gu;

/**
 * 行を単語などの部分に分ける。
 * @param {string} text
 * @returns {string[]}
 */
export function tokenize(text) {
    if (segmenter) return Array.from(segmenter.segment(text), (s) => s.segment);
    return text.match(FALLBACK_TOKEN) ?? [];
}

/**
 * @typedef {{ text: string, changed: boolean }} Part
 */

/**
 * 対応する変更行どうしの、行の中の差分。変わった部分が多すぎるときは null（行全体を変更として扱う）。
 * @param {string} before
 * @param {string} after
 * @param {DiffOptions} [options]
 * @returns {{ before: Part[], after: Part[] } | null}
 */
export function diffInline(before, after, options = {}) {
    // 長すぎる行（minify したコードなど）は、単語に分ける前にあきらめる。
    if (before.length + after.length > INLINE_MAX_LENGTH) return null;
    const ta = tokenize(before);
    const tb = tokenize(after);
    // 空白を無視するときは、空白の部分を比べる対象から外す（変更として示さない）。
    const skip = (token) => options.ignoreWhitespace && /^\s+$/u.test(token);
    const pa = ta.flatMap((token, index) => (skip(token) ? [] : [index]));
    const pb = tb.flatMap((token, index) => (skip(token) ? [] : [index]));
    const keysA = pa.map((index) => normalize(ta[index], options));
    const keysB = pb.map((index) => normalize(tb[index], options));
    const [ia, ib] = intern([keysA, keysB], (key) => key);
    const { ops, exact } = diffSequences(ia, ib, INLINE_BUDGET);
    if (!exact) return null;

    const changedA = new Uint8Array(ta.length);
    const changedB = new Uint8Array(tb.length);
    let i = 0;
    let j = 0;
    let shared = 0;
    let index = 0;
    while (index < ops.length) {
        if (ops[index] === 0) {
            shared += keysA[i].length + keysB[j].length;
            i += 1;
            j += 1;
            index += 1;
            continue;
        }
        // 変更のまとまり（共通部分にはさまれた削除と追加）。
        const runA = [];
        const runB = [];
        // ops の外は undefined なので、> 0 が末尾でも止まる。
        for (; ops[index] > 0; index += 1) {
            if (ops[index] === 1) runA.push(i++);
            else runB.push(j++);
        }
        // 空白を無視するとき、空白で分かれ方が変わっただけ（foo bar → foobar）なら変更としない。
        const joinedA = runA.map((k) => keysA[k]).join('');
        if (options.ignoreWhitespace && joinedA === runB.map((k) => keysB[k]).join('')) {
            shared += 2 * joinedA.length;
            continue;
        }
        for (const k of runA) changedA[pa[k]] = 1;
        for (const k of runB) changedB[pb[k]] = 1;
    }
    // 比べた部分（空白を無視するときは空白以外）のうち、共通部分の割合。
    const total = keysA.join('').length + keysB.join('').length;
    // 比べた部分がない（0 / 0 は NaN）ときは、この比較が false になり、行の中の差分を返す。
    if (shared / total < INLINE_MIN_SHARED) return null;
    return { before: toParts(ta, changedA), after: toParts(tb, changedB) };
}

/** 隣り合う同じ種類の部分をつなげる。 */
function toParts(tokens, changed) {
    /** @type {Part[]} */
    const parts = [];
    tokens.forEach((text, index) => {
        const flag = changed[index] === 1;
        const last = parts.at(-1);
        if (last && last.changed === flag) last.text += text;
        else parts.push({ text, changed: flag });
    });
    return parts;
}
