// Ratio: 黄金比・白銀比で長さを計算する（ES モジュール）。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
import { MAX_DIGITS, calculate, parseLength } from '../lib/ratio-calc.js';
import { bindFieldFeedback } from './field-feedback.js';
import { copyText, resetCopyButton } from './copy-button.js';
import './sw-register.js';

const MESSAGES = {
    invalid: '長さは 120 や 12.5 のように、数字と小数点で入力してください。',
    'too-long': `数字は ${MAX_DIGITS} 個までにしてください。`,
    fieldError: (error) => `長さ: ${error}`,
    decimalsError: '小数点以下: 0〜10 の整数を入力してください。',
    summary: (label, r) => `${label}: 長辺 ${r.long}、短辺 ${r.short}。`,
};
const LABELS = { golden: '黄金比', silver: '白銀比' };
const KIND_LABELS = { long: '長辺', short: '短辺' };
// 図の形に使う比（見た目だけなので浮動小数点数でよい。表示する数は calculate の結果）。
const RATIO_VALUES = { golden: (1 + Math.sqrt(5)) / 2, silver: Math.SQRT2 };

const form = document.getElementById('ratio-form');
const input = document.getElementById('ratio-length');
const decimals = document.getElementById('ratio-decimals');
const errorText = document.querySelector('#ratio-length-error .k-error__text');
const table = document.getElementById('ratio-table');
const cells = [...table.querySelectorAll('[data-result]')].map((cell) => {
    const [ratio, kind] = cell.dataset.result.split(' ');
    return { cell, ratio, kind };
});
const figure = document.getElementById('ratio-figure');
const sync = bindFieldFeedback(input);
const syncDecimals = bindFieldFeedback(decimals);

/**
 * いまの入力で結果を表示する。
 * @returns {{ error: string | null } | { summary: string }}
 *   error が null なら小数点以下の桁数の誤り。長さが空なら summary は空文字列。
 */
function render() {
    const length = parseLength(input.value);
    // 空欄（空白だけ）はエラーにしない（結果を出さないだけ）。
    const empty = 'error' in length && length.error === 'empty';
    const error = 'error' in length && !empty ? MESSAGES[length.error] : '';
    input.setCustomValidity(error);
    if (error) errorText.textContent = error;
    sync();
    syncDecimals();
    const decimalsOk = decimals.checkValidity();
    if (empty || error || !decimalsOk) {
        table.dataset.state = 'invalid';
        for (const { cell } of cells) {
            setValue(cell, '—');
            cell.disabled = true;
        }
        shown = null;
        figure.hidden = true;
        if (error) return { error };
        return decimalsOk ? { summary: '' } : { error: null };
    }
    delete table.dataset.state;
    const results = calculate(length, Number(decimals.value));
    for (const { cell, ratio, kind } of cells) {
        setValue(cell, results[ratio][kind]);
        cell.disabled = false;
    }
    shown = { length: formatLength(length), results };
    drawFigure();
    return { summary: Object.entries(LABELS).map(([ratio, label]) => MESSAGES.summary(label, results[ratio])).join('') };
}

/**
 * 結果のボタンに値を書く。値が変わったら「コピーしました」を消す（クリップボードは古い値のまま）。
 * @param {HTMLButtonElement} cell
 * @param {string} value
 */
function setValue(cell, value) {
    if (cell.textContent === value) return;
    resetCopyButton(cell);
    cell.textContent = value;
}

// ---------- 図 ----------
// 結果の数値にマウスを重ねるか、フォーカスするか、押すと、その値を図で示す（最後に選んだものを示し続ける）。
// 押したときは、その数値をコピーもする。
// 比の長方形を長辺を横にして描き、2 辺に入力と結果を置く。形の比率はカスタムプロパティで CSS に渡す。

/** @type {{ length: string, results: ReturnType<typeof calculate> } | null} */
let shown = null;
let active = cells[0];

/**
 * 長さを書き直す（全角や先頭の 0 をそろえる）。
 * @param {import('../lib/ratio-calc.js').Length} length
 */
function formatLength({ digits, scale }) {
    const text = digits.toString().padStart(scale + 1, '0');
    return scale ? `${text.slice(0, -scale)}.${text.slice(-scale)}` : text;
}

const part = (name) => figure.querySelector(name);

function drawFigure() {
    if (!shown) return;
    const { ratio, kind } = active;
    const r = RATIO_VALUES[ratio];
    const values = shown.results[ratio];
    for (const cell of cells) cell.cell.toggleAttribute('data-active', cell === active);
    figure.dataset.kind = kind;
    figure.style.setProperty('--ratio', String(r));
    part('.ratio-figure__caption').textContent = `${LABELS[ratio]}・${KIND_LABELS[kind]}`;
    // 長辺は横、短辺は縦。入力は長辺を求めるなら短辺に、短辺を求めるなら長辺に置く。
    part('.ratio-rect__bottom').textContent = kind === 'long' ? values.long : shown.length;
    part('.ratio-rect__side').textContent = kind === 'long' ? shown.length : values.short;
    figure.hidden = false;
}

/** @param {Event} event */
function pick(event) {
    const button = event.target instanceof Element ? event.target.closest('[data-result]') : null;
    const cell = cells.find((c) => c.cell === button);
    if (!cell || cell === active || cell.cell.disabled) return;
    active = cell;
    drawFigure();
}
table.addEventListener('pointerover', pick);
table.addEventListener('focusin', pick);
// 押すと、その数値をクリップボードにコピーする（Modern Web Guidance: copy-button）。
table.addEventListener('click', (event) => {
    pick(event);
    const button = event.target instanceof Element ? event.target.closest('[data-result]') : null;
    if (!button || button.disabled) return;
    // 「コピーしました」は、いまクリップボードにある 1 つだけに示す。
    for (const { cell } of cells) if (cell !== button) resetCopyButton(cell);
    copyText(button, () => button.textContent);
});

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
    let message = 'summary' in result ? result.summary : MESSAGES.decimalsError;
    if ('error' in result && result.error) message = MESSAGES.fieldError(result.error);
    if (message === pending) return;
    cancelAnnouncement();
    status.textContent = '';
    if (!message) return;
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

for (const field of [input, decimals]) {
    field.addEventListener('input', () => {
        render();
        cancelAnnouncement();
    });
}
input.addEventListener('change', renderAndAnnounce);
decimals.addEventListener('change', renderAndAnnounce);
// 欄が 2 つなので Enter での暗黙の送信は起きない。値を変えずに Enter を押しても確定として扱い、読み上げる。
// IME の変換中は何もしない（Modern Web Guidance: ime-safe-enter-submit。Safari 向けに keyCode 229 も見る）。
for (const field of [input, decimals]) {
    field.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
        renderAndAnnounce();
    });
}
// フォームは送信しない（念のため）。
form.addEventListener('submit', (event) => event.preventDefault());

render();
