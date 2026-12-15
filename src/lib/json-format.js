// JSON KOZO: JSON の解析と整形（DOM に依存しない ES モジュール）。
//
// JSON.parse → JSON.stringify では、次のように中身が変わってしまうため、自前で解析する。
// - 数値: 12345678901234567890 → 12345678901234567000、1.50 → 1.5、1e2 → 100
//   （数値は書かれたとおりの文字列のまま残す）
// - 重複したキー: 後のものだけが残る（すべて残し、重複を知らせる）
// - "__proto__" キー: オブジェクトの扱いに影響する（キーと値の組の配列で持つ）
// 文字列はデコードしてから JSON.stringify で書き直す（値は変わらない。あ などは文字に戻る）。

/** JSON の構文エラー。index は入力文字列中の位置（UTF-16 単位）。 */
export class JSONSyntaxError extends Error {
    /**
     * @param {string} message
     * @param {number} index
     */
    constructor(message, index) {
        super(message);
        this.name = 'JSONSyntaxError';
        this.index = index;
    }
}

/**
 * @typedef {{ type: 'object', entries: { key: string, value: Node }[] }
 *   | { type: 'array', items: Node[] }
 *   | { type: 'string', value: string }
 *   | { type: 'raw', raw: string }} Node
 *   raw は数値と true / false / null（書かれたとおりに出力する）。
 */

// 文字列中の、エスケープも制御文字も含まない部分（1 つの文字クラスの繰り返しなので、長くてもスタックを使わない）。
const PLAIN_CHARS = /[^"\\\u0000-\u001f]+/y;
const HEX4 = /^[0-9a-fA-F]{4}$/;
const HEX_PREFIX = /^[0-9a-fA-F]{0,3}$/;
const ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
/** 入れ子の上限。どのブラウザでも再帰の上限に届かず、実用上の JSON には十分な深さ。 */
export const MAX_DEPTH = 1000;
const NUMBER = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
const WHITESPACE = /[ \t\n\r]*/y;
const LITERALS = ['true', 'false', 'null'];

/** エラーメッセージ用に 1 文字を表す（コードポイント単位）。 */
function describeChar(text, index) {
    const char = String.fromCodePoint(text.codePointAt(index));
    if (char === '\n') return '改行';
    if (char === '\t') return 'タブ';
    if (/[\u0000-\u001f\u007f]/.test(char)) return `制御文字 U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
    if (/\s/u.test(char)) return `空白文字 U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
    return `「${char}」`;
}

class Parser {
    /** @param {string} text */
    constructor(text) {
        this.text = text;
        this.pos = 0;
        this.depth = 0;
        /** @type {Set<string>} */
        this.duplicateKeys = new Set();
    }

    /** @returns {never} */
    fail(message, index = this.pos) {
        throw new JSONSyntaxError(message, index);
    }

    skipWhitespace() {
        WHITESPACE.lastIndex = this.pos;
        WHITESPACE.test(this.text);
        this.pos = WHITESPACE.lastIndex;
    }

    peek() {
        return this.text[this.pos];
    }

    /** @returns {Node} */
    parseDocument() {
        // 先頭の BOM は JSON の範囲外だが、ファイルからの貼り付けで混ざりやすいため読み飛ばす。
        if (this.text.startsWith('\uFEFF')) this.pos = 1;
        this.skipWhitespace();
        if (this.pos >= this.text.length) this.fail('JSON が空です。');
        const value = this.parseValue();
        this.skipWhitespace();
        if (this.pos < this.text.length) {
            this.fail(`値の後ろに余分な${describeChar(this.text, this.pos)}があります。`);
        }
        return value;
    }

    /** @returns {Node} */
    parseValue() {
        const char = this.peek();
        if (char === '{' || char === '[') {
            if (this.depth >= MAX_DEPTH) this.fail(`入れ子が深すぎます（${MAX_DEPTH} 段まで）。`);
            this.depth += 1;
            const node = char === '{' ? this.parseObject() : this.parseArray();
            this.depth -= 1;
            return node;
        }
        if (char === '"') return { type: 'string', value: this.parseString() };
        if (char === "'") this.fail('文字列はダブルクォート（"）で囲んでください。');
        if (char === '-' || (char >= '0' && char <= '9')) return this.parseNumber();
        for (const literal of LITERALS) {
            if (this.text.startsWith(literal, this.pos)) {
                this.pos += literal.length;
                return { type: 'raw', raw: literal };
            }
        }
        // parseValue は入力の途中でしか呼ばれない（終わりは呼び出し側が先に確かめる）ので、ここには必ず文字がある。
        this.fail(`予期しない${describeChar(this.text, this.pos)}があります。`);
    }

    parseObject() {
        const start = this.pos;
        this.pos += 1;
        /** @type {{ key: string, value: Node }[]} */
        const entries = [];
        const seen = new Set();
        this.skipWhitespace();
        if (this.peek() === '}') {
            this.pos += 1;
            return { type: 'object', entries };
        }
        for (;;) {
            this.skipWhitespace();
            if (this.peek() !== '"') {
                if (this.peek() === '}' && entries.length) this.fail('最後の要素の後ろにカンマは書けません。', this.lastComma);
                if (this.peek() === "'") this.fail('キーはダブルクォート（"）で囲んでください。');
                if (this.pos >= this.text.length) this.fail(`{ が閉じられていません。`, start);
                this.fail(`キーがありません（キーは "..." の形で書きます）。予期しない${describeChar(this.text, this.pos)}があります。`);
            }
            const key = this.parseString();
            if (seen.has(key)) this.duplicateKeys.add(key);
            seen.add(key);
            this.skipWhitespace();
            if (this.peek() !== ':') {
                if (this.pos >= this.text.length) this.fail(`{ が閉じられていません。`, start);
                this.fail(`キーの後ろにコロン（:）がありません。予期しない${describeChar(this.text, this.pos)}があります。`);
            }
            this.pos += 1;
            this.skipWhitespace();
            if (this.pos >= this.text.length) this.fail(`{ が閉じられていません。`, start);
            entries.push({ key, value: this.parseValue() });
            this.skipWhitespace();
            const next = this.peek();
            if (next === ',') {
                this.lastComma = this.pos;
                this.pos += 1;
            } else if (next === '}') {
                this.pos += 1;
                return { type: 'object', entries };
            } else if (next !== undefined) {
                this.fail(`カンマ（,）か } が必要です。予期しない${describeChar(this.text, this.pos)}があります。`);
            }
            // 入力の終わりなら、次の周の先頭で「{ が閉じられていません」になる。
        }
    }

    parseArray() {
        const start = this.pos;
        this.pos += 1;
        /** @type {Node[]} */
        const items = [];
        this.skipWhitespace();
        if (this.peek() === ']') {
            this.pos += 1;
            return { type: 'array', items };
        }
        for (;;) {
            this.skipWhitespace();
            if (this.peek() === ']' && items.length) this.fail('最後の要素の後ろにカンマは書けません。', this.lastComma);
            if (this.pos >= this.text.length) this.fail('[ が閉じられていません。', start);
            items.push(this.parseValue());
            this.skipWhitespace();
            const next = this.peek();
            if (next === ',') {
                this.lastComma = this.pos;
                this.pos += 1;
            } else if (next === ']') {
                this.pos += 1;
                return { type: 'array', items };
            } else if (next !== undefined) {
                this.fail(`カンマ（,）か ] が必要です。予期しない${describeChar(this.text, this.pos)}があります。`);
            }
            // 入力の終わりなら、次の周の先頭で「[ が閉じられていません」になる。
        }
    }

    parseString() {
        const start = this.pos;
        const text = this.text;
        /** @type {string[]} */
        const parts = [];
        let i = start + 1;
        for (;;) {
            PLAIN_CHARS.lastIndex = i;
            if (PLAIN_CHARS.test(text)) {
                parts.push(text.slice(i, PLAIN_CHARS.lastIndex));
                i = PLAIN_CHARS.lastIndex;
            }
            if (i >= text.length) this.fail('文字列が閉じられていません（" がありません）。', start);
            const char = text[i];
            if (char === '"') {
                this.pos = i + 1;
                return parts.join('');
            }
            if (char === '\\') {
                const escape = text[i + 1];
                const hex = text.slice(i + 2, i + 6);
                // \ や \u12 のように、エスケープの途中で入力が終わったときは、文字列が閉じていない。
                if (escape === undefined || (escape === 'u' && HEX_PREFIX.test(hex))) {
                    this.fail('文字列が閉じられていません（" がありません）。', start);
                }
                if (escape === 'u') {
                    if (!HEX4.test(hex)) this.fail('\\u の後ろには 16 進数 4 桁が必要です。', i);
                    // サロゲートペアは隣り合う 2 つの \\u で書かれ、連結すると 1 文字になる（片方だけでもそのまま残す）。
                    parts.push(String.fromCharCode(Number.parseInt(hex, 16)));
                    i += 6;
                } else if (Object.hasOwn(ESCAPES, escape)) {
                    parts.push(ESCAPES[escape]);
                    i += 2;
                } else {
                    this.fail(`使えないエスケープ（\\${String.fromCodePoint(text.codePointAt(i + 1))}）があります。`, i);
                }
                continue;
            }
            // 残るのは制御文字（U+0000〜U+001F）だけ。
            this.fail(`文字列の中に${describeChar(text, i)}があります（\\n や \\t のようにエスケープしてください）。`, i);
        }
    }

    parseNumber() {
        NUMBER.lastIndex = this.pos;
        const match = NUMBER.exec(this.text);
        const end = match ? NUMBER.lastIndex : this.pos;
        // 1.、01、-、1e のように、規則の途中で終わっている数値を検出する。
        const next = this.text[end];
        if (!match || (next !== undefined && /[0-9.eE+\-]/.test(next))) {
            this.fail('数値の書き方が正しくありません。', match ? end : this.pos);
        }
        this.pos = end;
        return { type: 'raw', raw: match[0] };
    }
}

/**
 * JSON テキストを解析する。
 * @param {string} text
 * @returns {{ root: Node, duplicateKeys: string[] }}
 * @throws {JSONSyntaxError}
 */
export function parseJSON(text) {
    const parser = new Parser(text);
    const root = parser.parseDocument();
    return { root, duplicateKeys: [...parser.duplicateKeys] };
}

/**
 * エントリをキーの UTF-16 コード単位順に並べる（jq -S や多くのツールと同じく、ロケールに依存しない）。
 * 同じキーは書かれた順のまま。既定の sort() は文字列を UTF-16 コード単位で比べると仕様で決まっているので、
 * 比較関数を渡さず、異なるキーだけを並べる（比較関数の 0 と 1 の扱いのような、エンジンごとの違いが入らない）。
 * @param {{ key: string, value: Node }[]} entries
 */
function sortEntries(entries) {
    /** @type {Map<string, { key: string, value: Node }[]>} */
    const groups = new Map();
    for (const entry of entries) {
        const group = groups.get(entry.key);
        if (group) group.push(entry);
        else groups.set(entry.key, [entry]);
    }
    return [...groups.keys()].sort().flatMap((key) => groups.get(key));
}

/**
 * 解析結果を文字列に書き出す。
 * @param {Node} root
 * @param {{ indent: string, sortKeys: boolean }} options
 *   indent: 1 段分のインデント（'' なら 1 行に圧縮）。sortKeys: オブジェクトのキーを再帰的に並べ替える。
 * @returns {string}
 */
export function stringifyNode(root, { indent, sortKeys }) {
    /** @type {string[]} */
    const out = [];
    const colon = indent ? ': ' : ':';

    /**
     * @param {Node} node
     * @param {string} current このノードの行のインデント
     */
    function write(node, current) {
        switch (node.type) {
            case 'raw':
                out.push(node.raw);
                return;
            case 'string':
                out.push(JSON.stringify(node.value));
                return;
            case 'array':
            case 'object': {
                const [open, close] = node.type === 'array' ? ['[', ']'] : ['{', '}'];
                const children = node.type === 'array' ? node.items : node.entries;
                if (children.length === 0) {
                    out.push(open, close);
                    return;
                }
                const inner = indent ? `\n${current}${indent}` : '';
                const ordered = node.type === 'object' && sortKeys ? sortEntries(children) : children;
                out.push(open);
                ordered.forEach((child, index) => {
                    if (index > 0) out.push(',');
                    out.push(inner);
                    if (node.type === 'object') {
                        out.push(JSON.stringify(child.key), colon);
                        write(child.value, current + indent);
                    } else {
                        write(child, current + indent);
                    }
                });
                out.push(indent ? `\n${current}` : '', close);
                return;
            }
            default:
                throw new TypeError(`不明なノードです: ${node.type}`);
        }
    }

    write(root, '');
    return out.join('');
}

/**
 * 入力中の位置を行と列（どちらも 1 始まり。列はコードポイント単位）にする。
 * 巨大な 1 行の入力でも、コピーや配列を作らずに数える。
 * @param {string} text
 * @param {number} index
 * @returns {{ line: number, column: number }}
 */
export function lineColumn(text, index) {
    let line = 1;
    let lineStart = 0;
    for (let i = text.indexOf('\n'); i !== -1 && i < index; i = text.indexOf('\n', i + 1)) {
        line += 1;
        lineStart = i + 1;
    }
    let column = 1;
    for (let i = lineStart; i < index; i += 1) {
        const code = text.charCodeAt(i);
        // サロゲートペアは 1 文字として数える（後半を飛ばす）。
        if (code >= 0xd800 && code <= 0xdbff && i + 1 < index) {
            const next = text.charCodeAt(i + 1);
            if (next >= 0xdc00 && next <= 0xdfff) i += 1;
        }
        column += 1;
    }
    return { line, column };
}
