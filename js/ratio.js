// RATIO KOZO: 黄金比・白銀比で長さを計算する（ES モジュール）。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
import { MAX_DIGITS, calculate, parseLength } from './ratio-calc.js';
import { bindFieldFeedback } from './field-feedback.js';
import './sw-register.js';

const MESSAGES = {
    empty: '長さを入力してください。',
    invalid: '長さは 120 や 12.5 のように、数字と小数点で入力してください。',
    'too-long': `数字は ${MAX_DIGITS} 個までにしてください。`,
    fieldError: (error) => `長さ: ${error}`,
    summary: (label, r) => `${label}: 長辺 ${r.long}、短辺 ${r.short}、大 ${r.major}、小 ${r.minor}。`,
};
const LABELS = { golden: '黄金比', silver: '白銀比' };

const form = document.getElementById('ratio-form');
const input = document.getElementById('ratio-length');
const decimals = document.getElementById('ratio-decimals');
const errorText = document.querySelector('#ratio-length-error .error-msg__text');
const table = document.getElementById('ratio-table');
const cells = [...table.querySelectorAll('[data-result]')].map((cell) => {
    const [ratio, kind] = cell.dataset.result.split(' ');
    return { cell, ratio, kind };
});
const sync = bindFieldFeedback(input);

/**
 * いまの入力で結果を表示する。
 * @returns {{ error: string } | { summary: string }}
 */
function render() {
    const length = parseLength(input.value);
    const error = 'error' in length ? MESSAGES[length.error] : '';
    // 完全な空欄は required が無効にする。空白だけの値やそれ以外のエラーは、独自の検証メッセージで無効にする。
    input.setCustomValidity(input.value === '' ? '' : error);
    if (error) errorText.textContent = error;
    sync();
    if (error) {
        table.dataset.state = 'invalid';
        for (const { cell } of cells) cell.textContent = '—';
        return { error };
    }
    delete table.dataset.state;
    const results = calculate(length, Number(decimals.value));
    for (const { cell, ratio, kind } of cells) cell.textContent = results[ratio][kind];
    return { summary: Object.entries(LABELS).map(([ratio, label]) => MESSAGES.summary(label, results[ratio])).join('') };
}

// ---------- 読み上げ（Modern Web Guidance: validate-input-after-interaction） ----------
// 入力中は読み上げず、値が確定したとき（change、Enter）と桁数を変えたときだけ伝える。
// 次にフォーカスした欄の読み上げと重ならないよう、少し待ってから入れる。

const status = document.getElementById('ratio-status');
let announceTimer;
let lastAnnouncement = '';
// 読み上げを待っている文。値を変えて Enter を押すと change と submit が続けて起きるので、同じ文は 1 回にする。
let pending = null;

function cancelAnnouncement() {
    clearTimeout(announceTimer);
    pending = null;
}

function renderAndAnnounce() {
    const result = render();
    const message = 'error' in result ? MESSAGES.fieldError(result.error) : result.summary;
    if (message === pending) return;
    cancelAnnouncement();
    status.textContent = '';
    // 同じ文が続くと読み上げない支援技術があるため、ノーブレークスペースで変える。
    const text = message === lastAnnouncement ? `${message}\u00A0` : message;
    lastAnnouncement = text;
    pending = message;
    announceTimer = setTimeout(() => {
        status.textContent = text;
        pending = null;
    }, 500);
}

// ---------- イベント ----------

input.addEventListener('input', () => {
    render();
    cancelAnnouncement();
});
input.addEventListener('change', renderAndAnnounce);
decimals.addEventListener('change', renderAndAnnounce);
// テキスト欄が 1 つなので、Enter でフォームが送信される（暗黙の送信、IME の確定では起きない）。
// 送信先はないので取り消し、確定として扱う。値が無効なら送信の前に invalid になり、エラーを示す。
form.addEventListener('submit', (event) => {
    event.preventDefault();
    renderAndAnnounce();
});

render();
