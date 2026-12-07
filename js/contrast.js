// CONTRAST KOZO: 2 色のコントラスト比と WCAG 2.x の判定（ES モジュール）。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
import {
    CRITERIA,
    contrastRatio,
    evaluate,
    formatRatio,
    isOpaque,
    isOutOfGamut,
    parseSRGB,
    summarize,
    toHex,
    toRGB8,
} from './contrast-ratio.js';
import { bindFieldFeedback } from './field-feedback.js';
import './sw-register.js';

const MESSAGES = {
    empty: (label) => `${label}を入力してください。`,
    invalid: (label) => `${label}として読み取れません。#1a1a1a や rgb(26 26 26) のように入力してください。`,
    translucent: '背景色には不透明な色を入力してください。',
    colors: (fg, bg) => `計算に使った色: 文字色 ${fg}、背景色 ${bg}`,
    result: (ratio, summary) => `コントラスト比 ${ratio}。${summary}`,
    pass: '適合',
    fail: '不適合',
};

// 色として受け付けても、このページの外の状態で決まる値（変数、currentcolor、CSS 全体のキーワード）は扱わない。
const CONTEXT_DEPENDENT = /\b(?:var|env|attr)\(|currentcolor|^(?:inherit|initial|unset|revert|revert-layer)$/i;

const output = document.querySelector('.contrast-output');
const preview = document.getElementById('contrast-preview');
const ratioText = document.getElementById('contrast-ratio');
const summaryText = document.getElementById('contrast-summary');
const colorsText = document.getElementById('contrast-colors');
const noteTranslucent = document.getElementById('note-translucent');
const noteGamut = document.getElementById('note-gamut');
const status = document.getElementById('contrast-status');
const verdicts = new Map(
    [...document.querySelectorAll('.verdict[data-criterion]')].map((el) => [el.dataset.criterion, el]),
);

// 色の書式の解釈はブラウザに任せる。非表示の要素に色を指定し、sRGB に変換した算出値を読む。
const probe = document.createElement('span');
probe.hidden = true;
document.body.append(probe);

/**
 * CSS の色の文字列を sRGB の色にする。
 * @param {string} text
 * @returns {{ color: import('./contrast-ratio.js').SRGBColor } | { error: 'empty' | 'invalid' }}
 */
function resolveColor(text) {
    const value = text.trim();
    if (!value) return { error: 'empty' };
    // CSSOM で指定する（CSP の style-src の対象外）。解釈できない値は無視され、空のままになる。
    probe.style.color = '';
    probe.style.color = value;
    const specified = probe.style.color;
    if (!specified || CONTEXT_DEPENDENT.test(specified)) {
        probe.style.color = '';
        return { error: 'invalid' };
    }
    // 自分自身との color-mix() で、どの色空間の色も color(srgb …) にそろえる。
    // 指定値は 1 つの色として書き出し直されたものなので、入力がそのまま関数の引数に入ることはない。
    probe.style.color = `color-mix(in srgb, ${specified}, ${specified})`;
    const color = parseSRGB(getComputedStyle(probe).color);
    probe.style.color = '';
    return color ? { color } : { error: 'invalid' };
}

/**
 * @typedef {object} ColorField
 * @property {string} label
 * @property {HTMLInputElement} text
 * @property {HTMLInputElement} picker
 * @property {HTMLElement} errorText
 * @property {() => void} sync
 * @property {boolean} opaqueOnly 不透明な色だけを受け付けるか（背景色）
 * @property {import('./contrast-ratio.js').SRGBColor | null} color 計算に使える色（なければ null）
 * @property {string} error 表示中のエラー（なければ空）
 */

/**
 * @param {string} name
 * @param {string} label
 * @param {boolean} opaqueOnly
 * @returns {ColorField}
 */
function colorField(name, label, opaqueOnly) {
    const text = document.getElementById(`${name}-text`);
    return {
        label,
        text,
        picker: document.getElementById(`${name}-picker`),
        errorText: document.querySelector(`#${name}-error .error-msg__text`),
        sync: bindFieldFeedback(text),
        opaqueOnly,
        color: null,
        error: '',
    };
}

const fields = [colorField('fg', '文字色', false), colorField('bg', '背景色', true)];

/**
 * 入力欄の値を読み直し、検証の状態とカラーピッカーを合わせる。
 * @param {ColorField} field
 */
function readField(field) {
    const resolved = resolveColor(field.text.value);
    let error = '';
    // 空欄は required が、それ以外は独自の検証メッセージ（setCustomValidity）が :user-invalid にする。
    let customValidity = '';
    if ('error' in resolved) {
        error = MESSAGES[resolved.error](field.label);
        if (resolved.error !== 'empty') customValidity = error;
    } else if (field.opaqueOnly && !isOpaque(resolved.color)) {
        error = MESSAGES.translucent;
        customValidity = error;
    }
    field.color = error ? null : resolved.color;
    field.error = error;
    field.text.setCustomValidity(customValidity);
    if (error) field.errorText.textContent = error;
    if ('color' in resolved) field.picker.value = toHex(toRGB8(resolved.color));
    field.sync();
}

/**
 * いまの 2 色で結果を表示する。
 * @returns {string} 読み上げる文（結果、または最初のエラー）
 */
function render() {
    const [fg, bg] = fields.map((field) => field.color);
    if (!fg || !bg) {
        output.dataset.state = 'invalid';
        ratioText.textContent = '—';
        summaryText.textContent = '';
        colorsText.textContent = '';
        noteTranslucent.hidden = true;
        noteGamut.hidden = true;
        for (const verdict of verdicts.values()) {
            verdict.textContent = '—';
            delete verdict.dataset.pass;
        }
        const invalid = fields.find((field) => field.error);
        return invalid ? `${invalid.label}: ${invalid.error}` : '';
    }

    delete output.dataset.state;
    const back = toRGB8(bg);
    const front = toRGB8(fg, bg);
    const ratio = contrastRatio(front, back);
    const passes = evaluate(ratio);
    const formatted = formatRatio(ratio);
    const summary = summarize(ratio);

    preview.style.setProperty('--preview-fg', toHex(front));
    preview.style.setProperty('--preview-bg', toHex(back));
    ratioText.textContent = formatted;
    summaryText.textContent = summary;
    colorsText.textContent = MESSAGES.colors(toHex(front), toHex(back));
    noteTranslucent.hidden = isOpaque(fg);
    noteGamut.hidden = !isOutOfGamut(fg) && !isOutOfGamut(bg);
    for (const { id } of CRITERIA) {
        const verdict = verdicts.get(id);
        verdict.textContent = passes[id] ? MESSAGES.pass : MESSAGES.fail;
        verdict.dataset.pass = String(passes[id]);
    }
    return MESSAGES.result(formatted, summary);
}

// ---------- 読み上げ（Modern Web Guidance: validate-input-after-interaction） ----------
// 入力中やカラーピッカーのドラッグ中は読み上げず、値が確定したとき（change）だけ伝える。
// 次にフォーカスした欄の読み上げと重ならないよう、少し待ってから入れる。

let announceTimer;
let lastAnnouncement = '';

function announce(message) {
    clearTimeout(announceTimer);
    status.textContent = '';
    if (!message) return;
    // 同じ文が続くと読み上げない支援技術があるため、ノーブレークスペースで変える。
    const text = message === lastAnnouncement ? `${message} ` : message;
    lastAnnouncement = text;
    announceTimer = setTimeout(() => {
        status.textContent = text;
    }, 500);
}

for (const field of fields) {
    field.text.addEventListener('input', () => {
        readField(field);
        render();
    });
    field.text.addEventListener('change', () => {
        readField(field);
        announce(render());
    });
    field.picker.addEventListener('input', () => {
        field.text.value = field.picker.value;
        readField(field);
        render();
    });
    field.picker.addEventListener('change', () => {
        field.text.value = field.picker.value;
        readField(field);
        announce(render());
    });
}

document.getElementById('color-swap').addEventListener('click', () => {
    const [fg, bg] = fields;
    [fg.text.value, bg.text.value] = [bg.text.value, fg.text.value];
    fields.forEach(readField);
    announce(render());
});

document.getElementById('contrast-form').addEventListener('submit', (event) => {
    // 送信はせず、この端末の中で計算する。
    event.preventDefault();
    fields.forEach(readField);
    announce(render());
});

fields.forEach(readField);
render();
