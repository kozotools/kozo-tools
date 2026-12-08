// JSON KOZO: JSON の整形とキーの並べ替え（ES モジュール）。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
import { JSONSyntaxError, lineColumn, parseJSON, stringifyNode } from './json-format.js';
import { bindFieldFeedback } from './field-feedback.js';
import { resetCopy } from './copy-button.js';
import './sw-register.js';

const INDENTS = { 2: '  ', 4: '    ', tab: '\t', none: '' };

const MESSAGES = {
    success: '整形しました。',
    successSorted: '整形し、キーを並べ替えました。',
    duplicate: (keys) => `注意: 同じオブジェクトの中に重複したキーがあります（${keys}）。すべてそのまま残しています。`,
    syntax: (line, column, message) => `エラー: ${line} 行 ${column} 列目: ${message}`,
    failed: 'エラー: 整形できませんでした。入力が大きすぎる可能性があります。',
};

const form = document.getElementById('json-form');
const input = document.getElementById('json-input');
const indentSelect = document.getElementById('json-indent');
const sortCheckbox = document.getElementById('json-sort');
const status = document.getElementById('json-status');
const result = document.getElementById('json-result');
const resultBox = result.closest('.json-result');

/** 入力のエラー（構文エラーなど）を表示している間は true。入力を変えると解除する。 */
let hasInputError = false;
/** @type {ReturnType<typeof parseJSON> | null} 表示中の結果の解析結果（オプションの変更で書き出し直す）。 */
let shown = null;

function showStatus(message, state) {
    status.textContent = message;
    if (state) {
        status.dataset.state = state;
    } else {
        delete status.dataset.state;
    }
}

function clearOutput() {
    resetCopy(result);
    shown = null;
    resultBox.hidden = true;
    result.value = '';
    showStatus('');
}

const syncAria = bindFieldFeedback(input, {
    onInvalid: clearOutput,
    customError: () => (hasInputError ? status.id : null),
});

/**
 * 入力のエラーを表示し、入力欄に戻る。index があれば、その位置を選択して見える位置までスクロールする。
 * @param {string} message
 * @param {number} [index]
 */
function showInputError(message, index) {
    clearOutput();
    showStatus(message, 'error');
    hasInputError = true;
    syncAria();
    input.focus();
    if (index === undefined) return;
    const text = input.value;
    const end = index < text.length ? index + (text.codePointAt(index) > 0xffff ? 2 : 1) : index;
    input.setSelectionRange(index, end);
    scrollToLine(lineColumn(text, index).line);
}

/**
 * 入力欄の中を、指定した行が中央に来るようにスクロールする（wrap="off" なので 1 行 = 1 論理行）。
 * 選択範囲を設定しただけでは、高さを抑えたテキストエリアがスクロールしないブラウザがある。
 * @param {number} line 1 始まり
 */
function scrollToLine(line) {
    const style = getComputedStyle(input);
    const lineHeight = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5;
    const top = (line - 1) * lineHeight + Number.parseFloat(style.paddingBlockStart || '0');
    input.scrollTop = Math.max(0, top - (input.clientHeight - lineHeight) / 2);
}

/** 表示中の解析結果を、いまのオプションで書き出す。 */
function render() {
    const output = stringifyNode(shown.root, {
        indent: INDENTS[indentSelect.value] ?? INDENTS[2],
        sortKeys: sortCheckbox.checked,
    });
    resetCopy(result);
    result.value = output;
    resultBox.hidden = false;
    const done = sortCheckbox.checked ? MESSAGES.successSorted : MESSAGES.success;
    if (shown.duplicateKeys.length) {
        const keys = shown.duplicateKeys.map((key) => JSON.stringify(key)).join('、');
        showStatus(`${done}${MESSAGES.duplicate(keys)}`, 'warning');
    } else {
        showStatus(done);
    }
}

function run() {
    hasInputError = false;
    try {
        shown = parseJSON(input.value);
        render();
    } catch (error) {
        if (error instanceof JSONSyntaxError) {
            const { line, column } = lineColumn(input.value, error.index);
            showInputError(MESSAGES.syntax(line, column, error.message), error.index);
        } else {
            // メモリ不足などの想定外のエラー。ブラウザによって型が違うため、まとめて扱う。
            showInputError(MESSAGES.failed);
        }
        return;
    }
    syncAria();
}

form.addEventListener('submit', (event) => {
    // 送信はせず、この端末の中で整形する。
    event.preventDefault();
    run();
});

// Ctrl / ⌘ + Enter でも整形する。Enter 単体は改行のまま。
// IME の変換中は何もしない（Modern Web Guidance: ime-safe-enter-submit。Safari 向けに keyCode 229 も見る）。
input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
    if (event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    form.requestSubmit();
});

// 入力を変えたら、前の入力に対するエラー（行・列）は消す。
input.addEventListener('input', () => {
    if (!hasInputError) return;
    hasInputError = false;
    showStatus('');
    syncAria();
});

// 結果を表示している間は、オプションを変えるとすぐに書き出し直す。
// 解析し直さないので、編集途中の入力の影響を受けず、フォーカスも動かない。
for (const control of [indentSelect, sortCheckbox]) {
    control.addEventListener('change', () => {
        if (!shown) return;
        try {
            render();
        } catch {
            clearOutput();
            showStatus(MESSAGES.failed, 'error');
        }
    });
}
