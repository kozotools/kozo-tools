// JSON: JSON の整形とキーの並べ替え（ES モジュール）。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
import { JSONSyntaxError, lineColumn, parseJSON, stringifyNode } from '../lib/json-format.js';
import { resetCopy } from './copy-button.js';
import { bindSegmented } from './segmented.js';
import { createAnnouncer } from './announce.js';
import { liveUpdate } from './live-update.js';
import { autoHeight, fitHeight } from './auto-height.js';
import './sw-register.js';

const INDENTS = { 2: '  ', 4: '    ', tab: '\t', none: '' };

const MESSAGES = {
    success: '整形しました。',
    successSorted: '整形し、キーを並べ替えました。',
    duplicate: (keys) => `⚠ 同じオブジェクトの中に重複したキーがあります（${keys}）。すべてそのまま残しています。`,
    syntax: (line, column, message) => `⚠ ${line} 行 ${column} 列目: ${message}`,
    failed: '⚠ 整形できませんでした。入力が大きすぎる可能性があります。',
};

const form = document.getElementById('json-form');
const input = document.getElementById('json-input');
const sortCheckbox = document.getElementById('json-sort');
const status = document.getElementById('json-status');
const locate = document.getElementById('json-locate');
const result = document.getElementById('json-result');
const announcer = createAnnouncer(document.getElementById('json-announce'));
const indent = bindSegmented(document.getElementById('json-indent'), rerender);

/** @type {ReturnType<typeof parseJSON> | null} 表示中の結果の解析結果（オプションの変更で書き出し直す）。 */
let shown = null;
/** 表示中の構文エラーの位置（UTF-16 の位置）。なければ null。 */
let errorIndex = null;

function showStatus(message, state) {
    status.textContent = message;
    if (state) {
        status.dataset.state = state;
    } else {
        delete status.dataset.state;
    }
}

function setResult(text) {
    resetCopy(result);
    result.value = text;
    fitHeight(result);
}

/** 入力のエラーを示す（結果は消す）。index があれば「エラーの位置へ」で選べるようにする。 */
function showInputError(message, index = null) {
    shown = null;
    setResult('');
    showStatus(message, 'error');
    errorIndex = index;
    locate.hidden = index === null;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', status.id);
}

function clearInputError() {
    errorIndex = null;
    locate.hidden = true;
    input.setAttribute('aria-invalid', 'false');
    input.removeAttribute('aria-describedby');
}

/** 表示中の解析結果を、いまのオプションで書き出す。 */
function render() {
    setResult(
        stringifyNode(shown.root, {
            indent: INDENTS[indent.value] ?? INDENTS[2],
            sortKeys: sortCheckbox.checked,
        }),
    );
    if (shown.duplicateKeys.length) {
        const keys = shown.duplicateKeys.map((key) => JSON.stringify(key)).join('、');
        showStatus(MESSAGES.duplicate(keys), 'warning');
    } else {
        showStatus('');
    }
}

/** 入力を解析して書き出す。空なら何も出さない（エラーにもしない）。 */
function update() {
    clearInputError();
    if (!input.value.trim()) {
        shown = null;
        setResult('');
        showStatus('');
        return;
    }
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
    }
}

const live = liveUpdate(update);

/** いまの結果を一文で（読み上げ用）。 */
function summary() {
    if (status.textContent) return status.textContent;
    if (!shown) return '';
    return sortCheckbox.checked ? MESSAGES.successSorted : MESSAGES.success;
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

/** 構文エラーの位置の 1 文字を選び、見える位置までスクロールする。 */
locate.addEventListener('click', () => {
    if (errorIndex === null) return;
    const text = input.value;
    const index = errorIndex;
    const end = index < text.length ? index + (text.codePointAt(index) > 0xffff ? 2 : 1) : index;
    input.focus();
    input.setSelectionRange(index, end);
    scrollToLine(lineColumn(text, index).line);
});

input.addEventListener('input', () => {
    announcer.cancel();
    live.schedule(input.value.length);
});

// 結果の読み上げは確定したとき（change）だけ。
input.addEventListener('change', () => {
    live.flush();
    announcer.later(summary());
});

// オプションを変えたら、表示中の解析結果から書き出し直す（解析し直さず、フォーカスも動かさない）。
function rerender() {
    if (!shown) return;
    try {
        render();
    } catch {
        showInputError(MESSAGES.failed);
    }
}
sortCheckbox.addEventListener('change', rerender);

// フォームは送信しない（ボタンがないので暗黙の送信も起きないが、念のため）。
form.addEventListener('submit', (event) => event.preventDefault());

autoHeight(input, result);
// 戻る操作などで値が残っていれば、その値で整形する。
if (input.value) live.now();
