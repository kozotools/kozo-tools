// URL KOZO: URL エンコード・デコード（ES モジュール）。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
import { PercentEncodingError, decode, encode } from './url-codec.js';
import { lineColumn } from './json-format.js';
import { bindFieldFeedback } from './field-feedback.js';
import { resetCopy } from './copy-button.js';
import './sw-register.js';

const CONVERTERS = { encode, decode };

const MESSAGES = {
    encode: 'エンコードしました。',
    decode: 'デコードしました。',
    error: (line, column, message) => `エラー: ${line} 行 ${column} 列目: ${message}`,
    failed: 'エラー: 変換できませんでした。入力が大きすぎる可能性があります。',
};

const form = document.getElementById('url-form');
const input = document.getElementById('url-input');
const directionSelect = document.getElementById('url-direction');
const formatSelect = document.getElementById('url-format');
const status = document.getElementById('url-status');
const result = document.getElementById('url-result');
const resultBox = result.closest('.url-result');

/** 入力のエラーを表示している間は true。入力を変えると解除する。 */
let hasInputError = false;
/** @type {string | null} 最後に変換した入力（オプションを変えると、これを変換し直す）。 */
let snapshot = null;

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
    resultBox.hidden = true;
    result.value = '';
    showStatus('');
}

const syncAria = bindFieldFeedback(input, {
    onInvalid: () => {
        snapshot = null;
        clearOutput();
    },
    customError: () => (hasInputError ? status.id : null),
});

/**
 * 入力欄の中を、指定した行が中央に来るようにスクロールする。
 * 選択範囲を設定しただけでは、高さを抑えたテキストエリアがスクロールしないブラウザがある。
 * 折り返した行は数えないので、長い行が続くと少しずれる。
 * @param {number} line 1 始まり
 */
function scrollToLine(line) {
    const style = getComputedStyle(input);
    const lineHeight = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5;
    const top = (line - 1) * lineHeight + Number.parseFloat(style.paddingBlockStart || '0');
    input.scrollTop = Math.max(0, top - (input.clientHeight - lineHeight) / 2);
}

/**
 * 変換できなかった理由を表示する。
 * focus が true なら（変換ボタンや Ctrl + Enter のとき）入力欄に戻り、エラーの範囲を選択する。
 * @param {unknown} error
 * @param {string} text 変換した入力
 * @param {boolean} focus
 */
function showError(error, text, focus) {
    clearOutput();
    if (!(error instanceof PercentEncodingError)) {
        // メモリ不足などの想定外のエラー。ブラウザによって型が違うため、まとめて扱う。
        console.error(error);
        showStatus(MESSAGES.failed, 'error');
        return;
    }
    const { line, column } = lineColumn(text, error.index);
    showStatus(MESSAGES.error(line, column, error.message), 'error');
    // 位置は変換した時点の入力のもの。入力がその後に変わっていれば、入力欄のエラーにはしない。
    if (input.value !== text) return;
    hasInputError = true;
    syncAria();
    if (!focus) return;
    input.focus();
    input.setSelectionRange(error.index, error.end);
    scrollToLine(line);
}

/**
 * snapshot を、いまのオプションで変換して表示する。
 * @param {boolean} focus エラーのとき入力欄に戻るか
 */
function render(focus) {
    const direction = directionSelect.value === 'decode' ? 'decode' : 'encode';
    hasInputError = false;
    let output;
    try {
        output = CONVERTERS[direction](snapshot, formatSelect.value);
    } catch (error) {
        showError(error, snapshot, focus);
        return;
    }
    resetCopy(result);
    result.value = output;
    resultBox.hidden = false;
    showStatus(MESSAGES[direction]);
    syncAria();
}

form.addEventListener('submit', (event) => {
    // 送信はせず、この端末の中で変換する。
    event.preventDefault();
    snapshot = input.value;
    render(true);
});

// Ctrl / ⌘ + Enter でも変換する。Enter 単体は改行のまま。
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

// 変換した後は、オプションを変えるとすぐに変換し直す。
// 変換するのは最後に変換した入力なので、編集途中の入力の影響を受けず、フォーカスも動かない。
for (const control of [directionSelect, formatSelect]) {
    control.addEventListener('change', () => {
        if (snapshot !== null) render(false);
    });
}
