// URL: URL エンコード・デコード（ES モジュール）。
// テキストとエンコード済みの 2 つの欄のどちらに書いても、もう一方を書き換える。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
import { PercentEncodingError, decode, encode } from '../lib/url-codec.js';
import { lineColumn } from '../lib/json-format.js';
import { resetCopy } from './copy-button.js';
import { bindSegmented } from './segmented.js';
import { createAnnouncer } from './announce.js';
import { liveUpdate } from './live-update.js';
import { autoHeight, fitHeight } from './auto-height.js';
import './sw-register.js';

const MESSAGES = {
    encode: 'エンコードしました。',
    decode: 'デコードしました。',
    error: (line, column, message) => `⚠ ${line} 行 ${column} 列目: ${message}`,
    failed: '⚠ 変換できませんでした。入力が大きすぎる可能性があります。',
};

const form = document.getElementById('url-form');
const announcer = createAnnouncer(document.getElementById('url-announce'));

/**
 * @typedef {object} Side
 * @property {HTMLTextAreaElement} field
 * @property {HTMLElement} status
 * @property {HTMLButtonElement} locate
 * @property {'encode' | 'decode'} direction この欄から、もう一方の欄への変換
 * @property {{ index: number, end: number } | null} error 表示中のエラーの範囲
 */

/** @returns {Side} */
function side(id, direction) {
    return {
        field: document.getElementById(id),
        status: document.getElementById(`${id}-status`),
        locate: document.querySelector(`[data-locate="${id}"]`),
        direction,
        error: null,
    };
}

const text = side('url-text', 'encode');
const encoded = side('url-encoded', 'decode');
const other = (s) => (s === text ? encoded : text);
const format = bindSegmented(document.getElementById('url-format'), () => live.now());

/** 最後に書いた欄（もう一方はこの欄から求める）。 */
let source = text;

/** @param {Side} s */
function clearError(s) {
    s.error = null;
    s.status.textContent = '';
    s.locate.hidden = true;
    s.field.setAttribute('aria-invalid', 'false');
    s.field.removeAttribute('aria-describedby');
}

/**
 * @param {Side} s
 * @param {string} message
 * @param {{ index: number, end: number } | null} range
 */
function showError(s, message, range) {
    s.error = range;
    s.status.textContent = message;
    s.locate.hidden = range === null;
    s.field.setAttribute('aria-invalid', 'true');
    s.field.setAttribute('aria-describedby', s.status.id);
}

/** @param {Side} s */
function setValue(s, value) {
    resetCopy(s.field);
    s.field.value = value;
    fitHeight(s.field);
}

/** 書いた欄から、もう一方の欄を求める。空なら空にする（エラーにもしない）。 */
function update() {
    const target = other(source);
    clearError(text);
    clearError(encoded);
    resetCopy(source.field);
    const value = source.field.value;
    if (!value) {
        setValue(target, '');
        return;
    }
    try {
        setValue(target, (source.direction === 'encode' ? encode : decode)(value, format.value));
    } catch (error) {
        setValue(target, '');
        if (error instanceof PercentEncodingError) {
            const { line, column } = lineColumn(value, error.index);
            showError(source, MESSAGES.error(line, column, error.message), { index: error.index, end: error.end });
        } else {
            // メモリ不足などの想定外のエラー。ブラウザによって型が違うため、まとめて扱う。
            console.error(error);
            showError(source, MESSAGES.failed, null);
        }
    }
}

const live = liveUpdate(update);

/** いまの結果を一文で（読み上げ用）。 */
function summary() {
    if (!source.field.value) return '';
    return source.status.textContent || MESSAGES[source.direction];
}

/**
 * 欄の中を、指定した行が中央に来るようにスクロールする。
 * 選択範囲を設定しただけでは、高さを抑えたテキストエリアがスクロールしないブラウザがある。
 * 折り返した行は数えないので、長い行が続くと少しずれる。
 * @param {HTMLTextAreaElement} field
 * @param {number} line 1 始まり
 */
function scrollToLine(field, line) {
    const style = getComputedStyle(field);
    const lineHeight = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5;
    const top = (line - 1) * lineHeight + Number.parseFloat(style.paddingBlockStart || '0');
    field.scrollTop = Math.max(0, top - (field.clientHeight - lineHeight) / 2);
}

for (const s of [text, encoded]) {
    s.field.addEventListener('input', () => {
        source = s;
        announcer.cancel();
        live.schedule(s.field.value.length);
    });
    // 結果の読み上げは確定したとき（change）だけ。
    s.field.addEventListener('change', () => {
        live.flush();
        announcer.later(summary());
    });
    // エラーの範囲を選び、見える位置までスクロールする。
    s.locate.addEventListener('click', () => {
        if (!s.error) return;
        s.field.focus();
        s.field.setSelectionRange(s.error.index, s.error.end);
        scrollToLine(s.field, lineColumn(s.field.value, s.error.index).line);
    });
}

// フォームは送信しない（ボタンがないので暗黙の送信も起きないが、念のため）。
form.addEventListener('submit', (event) => event.preventDefault());

autoHeight(text.field, encoded.field);
// 戻る操作などで値が残っていれば、テキストの欄から求める。
if (text.field.value) live.now();
