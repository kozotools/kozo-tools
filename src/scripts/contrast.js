// Contrast: 2 色のコントラスト比と WCAG 2.x の判定（ES モジュール）。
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
} from '../lib/contrast-ratio.js';
import { bindFieldFeedback } from './field-feedback.js';
import { createAnnouncer } from './announce.js';
import './sw-register.js';

const MESSAGES = {
    invalid: (label) => `${label}として読み取れません。#1a1a1a や rgb(26 26 26) のように入力してください。`,
    contextual: (label) =>
        `${label}には、環境によって変わらない色を入力してください。var()、currentcolor、light-dark()、システムカラーなどは使えません。`,
    translucent: () => '背景色には不透明な色を入力してください。',
    translucentNote: (color) => `文字色が半透明なので、背景色に重ねた色（${color}）で計算しています。`,
    result: (ratio, summary) => `コントラスト比 ${ratio}。${summary}`,
    fieldError: (label, error) => `${label}: ${error}`,
    pass: '適合',
    fail: '不適合',
};

// 比の下に添える判定（通常の文字の AA と AAA）。
const HEADLINE = [
    { id: 'text-aa', label: '通常の文字 AA' },
    { id: 'text-aaa', label: '通常の文字 AAA' },
];

// ---------- 色の解釈 ----------
// 色の書式の解釈はブラウザに任せる。非表示の要素（probe）に色を指定し、sRGB に変換した算出値を読む。
// 入力した色だけで決まる値に限り、ページや端末の状態（変数、継承、テーマ、color-scheme）で決まる値は受け付けない。

// CSS 全体のキーワード（指定値として受け付けられ、継承などで決まる）。
const CSS_WIDE_KEYWORD = /^(?:inherit|initial|unset|revert|revert-layer)$/i;
// システムカラー（端末のテーマや color-scheme で決まる）。非推奨のものも含む。
const SYSTEM_COLORS = [
    'accentcolor', 'accentcolortext', 'activetext', 'buttonborder', 'buttonface', 'buttontext', 'canvas',
    'canvastext', 'field', 'fieldtext', 'graytext', 'highlight', 'highlighttext', 'linktext', 'mark',
    'marktext', 'selecteditem', 'selecteditemtext', 'visitedtext', 'activeborder', 'activecaption',
    'appworkspace', 'background', 'buttonhighlight', 'buttonshadow', 'captiontext', 'inactiveborder',
    'inactivecaption', 'inactivecaptiontext', 'infobackground', 'infotext', 'menu', 'menutext', 'scrollbar',
    'threeddarkshadow', 'threedface', 'threedhighlight', 'threedlightshadow', 'threedshadow', 'window',
    'windowframe', 'windowtext',
];
// ページや端末の状態で決まる関数・キーワード。ベンダー接頭辞付きのキーワード（-webkit-link など）も含む。
const CONTEXT_DEPENDENT = new RegExp(
    String.raw`(?<![\w-])(?:(?:var|env|attr|if|light-dark)\(|(?:currentcolor|${SYSTEM_COLORS.join('|')})(?![\w-])|-(?:webkit|moz|internal)-)`,
    'i',
);

/**
 * CSS のエスケープ（`\61 `、`\a` など）を元の文字に戻す。`v\61 r(` のように書いた var() も見つけるため。
 * @param {string} text
 */
function unescapeCSS(text) {
    return text.replace(/\\(?:([0-9a-f]{1,6})[ \t\n\r\f]?|([^\n\r\f0-9a-f]))/gi, (_, hex, char) => {
        if (char !== undefined) return char;
        const code = Number.parseInt(hex, 16);
        const valid = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
        return String.fromCodePoint(valid ? code : 0xfffd);
    });
}

// 継承する色と color-scheme を変えた 2 つの probe で解釈し、結果が違えば環境で決まる値とみなす
// （上の正規表現で見逃した値に備える）。強制カラーモードでも色を置き換えさせない（forced-color-adjust は継承する）。
const probes = [
    ['light', '#010203'],
    ['dark', '#fdfcfb'],
].map(([scheme, color]) => {
    const host = document.createElement('div');
    host.hidden = true;
    host.style.colorScheme = scheme;
    host.style.color = color;
    host.style.forcedColorAdjust = 'none';
    const probe = document.createElement('span');
    host.append(probe);
    document.body.append(host);
    return probe;
});

/**
 * 1 つの probe で、色を sRGB にする。
 * @param {HTMLElement} probe
 * @param {string} value
 * @returns {import('../lib/contrast-ratio.js').SRGBColor | null}
 */
function resolveIn(probe, value) {
    // CSSOM で指定する（CSP の style-src の対象外）。解釈できない値は無視され、空のままになる。
    probe.style.color = '';
    probe.style.color = value;
    const specified = probe.style.color;
    if (!specified) return null;
    // 自分自身との color-mix() で、どの色空間の色も color(srgb …) にそろえる。指定値は 1 つの色として
    // 書き出し直されたもの（書き出し直されない var() などを含む値は先に除いている）なので、
    // 入力が color-mix() の別の引数になることはない。
    probe.style.color = `color-mix(in srgb, ${specified}, ${specified})`;
    const color = parseSRGB(getComputedStyle(probe).color);
    probe.style.color = '';
    return color;
}

/**
 * CSS の色の文字列を sRGB の色にする。
 * @param {string} text
 * @returns {{ color: import('../lib/contrast-ratio.js').SRGBColor } | { error: 'invalid' | 'contextual' } | null}
 *   空（空白だけ）なら null。
 */
function resolveColor(text) {
    const value = text.trim();
    if (!value) return null;
    if (!CSS.supports('color', value)) return { error: 'invalid' };
    if (CSS_WIDE_KEYWORD.test(value) || CONTEXT_DEPENDENT.test(unescapeCSS(value))) return { error: 'contextual' };
    const [a, b] = probes.map((probe) => resolveIn(probe, value));
    if (!a || !b) return { error: 'invalid' };
    if (a.r !== b.r || a.g !== b.g || a.b !== b.b || a.alpha !== b.alpha) return { error: 'contextual' };
    return { color: a };
}

// ---------- 入力欄 ----------

/**
 * @typedef {object} ColorField
 * @property {string} label
 * @property {HTMLInputElement} text
 * @property {HTMLInputElement} picker
 * @property {HTMLElement} errorText
 * @property {() => void} sync
 * @property {boolean} opaqueOnly 不透明な色だけを受け付けるか（背景色）
 * @property {import('../lib/contrast-ratio.js').SRGBColor | null} color 計算に使える色（なければ null）
 * @property {string} error いまの値のエラー（なければ空）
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
        errorText: document.querySelector(`#${name}-error .k-error__text`),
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
    if (resolved && 'error' in resolved) {
        error = MESSAGES[resolved.error](field.label);
    } else if (resolved && field.opaqueOnly && !isOpaque(resolved.color)) {
        error = MESSAGES.translucent(field.label);
    }
    field.color = error || !resolved ? null : resolved.color;
    field.error = error;
    // 空欄はエラーにしない（結果を出さないだけ）。それ以外のエラーは独自の検証メッセージで無効にする。
    field.text.setCustomValidity(error);
    if (error) {
        field.errorText.textContent = error;
    } else {
        field.text.removeAttribute('data-show-error');
    }
    if (resolved && 'color' in resolved) field.picker.value = toHex(toRGB8(resolved.color));
    field.sync();
}

// ---------- 結果 ----------

const output = document.querySelector('.contrast-output');
const preview = document.getElementById('contrast-preview');
const ratioText = document.getElementById('contrast-ratio');
const summaryList = document.getElementById('contrast-summary');
const noteTranslucent = document.getElementById('note-translucent');
const noteGamut = document.getElementById('note-gamut');
const verdicts = new Map(
    [...document.querySelectorAll('.verdict[data-criterion]')].map((el) => [el.dataset.criterion, el]),
);

/**
 * いまの 2 色で結果を表示する。
 * @returns {string | null} 結果の文（2 色がそろわなければ null）
 */
function render() {
    const [fg, bg] = fields.map((field) => field.color);
    if (!fg || !bg) {
        output.dataset.state = 'invalid';
        ratioText.textContent = '—';
        summaryList.replaceChildren();
        noteTranslucent.hidden = true;
        noteGamut.hidden = true;
        for (const verdict of verdicts.values()) {
            verdict.textContent = '—';
            delete verdict.dataset.pass;
        }
        return null;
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
    summaryList.replaceChildren(
        ...HEADLINE.map(({ id, label }) => {
            // 適否は記号（読み上げない）と、読み上げる文字で示す（色だけに頼らない）。
            const item = document.createElement('li');
            item.dataset.pass = String(passes[id]);
            const hidden = document.createElement('span');
            hidden.className = 'visually-hidden';
            hidden.textContent = `: ${passes[id] ? MESSAGES.pass : MESSAGES.fail}`;
            item.append(label, hidden);
            return item;
        }),
    );
    noteTranslucent.textContent = MESSAGES.translucentNote(toHex(front));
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
// 入力中やカラーピッカーのドラッグ中は読み上げず、値が確定したとき（change）と入れ替えたときだけ伝える。
// 次にフォーカスした欄の読み上げと重ならないよう、少し待ってから入れる。

const announcer = createAnnouncer(document.getElementById('contrast-status'));

/**
 * 結果を表示し、読み上げる。エラーがあれば、確定した欄（なければ最初の欄）のエラーを読み上げる。
 * @param {ColorField} [committed]
 */
function renderAndAnnounce(committed) {
    const result = render();
    const invalid = [committed, ...fields].find((field) => field?.error);
    announcer.later(invalid ? MESSAGES.fieldError(invalid.label, invalid.error) : result);
}

// ---------- イベント ----------
// 確定はテキスト欄の change（Enter、またはフォーカスが外れたとき）とピッカーの change で行う。
// テキスト欄が 2 つで送信ボタンもないため、Enter でフォームが送信されることはない（submit は扱わない）。

for (const field of fields) {
    field.text.addEventListener('input', () => {
        // ユーザーが編集し始めたら、エラーを示すかどうかは :user-invalid に任せる。
        field.text.removeAttribute('data-show-error');
        readField(field);
        render();
        announcer.cancel();
    });
    field.text.addEventListener('change', () => {
        readField(field);
        renderAndAnnounce(field);
    });
    field.picker.addEventListener('input', () => {
        field.text.value = field.picker.value;
        readField(field);
        render();
        announcer.cancel();
    });
    field.picker.addEventListener('change', () => {
        field.text.value = field.picker.value;
        readField(field);
        renderAndAnnounce(field);
    });
}

document.getElementById('color-swap').addEventListener('click', () => {
    const [fg, bg] = fields;
    [fg.text.value, bg.text.value] = [bg.text.value, fg.text.value];
    for (const field of fields) {
        // スクリプトが入れた値は :user-invalid にならないので、エラーがあればそのまま示す
        // （readField はエラーがなければこの属性を外す）。
        field.text.setAttribute('data-show-error', '');
        readField(field);
    }
    renderAndAnnounce();
});

fields.forEach(readField);
render();
