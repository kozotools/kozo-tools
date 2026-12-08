// PASSWORD KOZO: パスワードの生成（ES モジュール）。
// 乱数は crypto.getRandomValues だけを使い、偏りなく文字を選ぶ（js/password-gen.js）。
// 作ったパスワードはこのページの中だけにあり、送信も保存もしない。
import { STRENGTHS, buildCharsets, entropyBits, generatePassword, parseSymbols, strengthLabel } from './password-gen.js';
import { bindFieldFeedback } from './field-feedback.js';
import { resetCopy } from './copy-button.js';
import './sw-register.js';

const MESSAGES = {
    strength: (label, bits) => `${label}（約 ${bits} ビット）`,
    generated: (length, strength) => `${length} 文字のパスワードを生成しました。強さ: ${strength}`,
    symbolsEmpty: '使う記号を入力してください。',
    symbolsInvalid: (chars) => `ASCII の記号以外は使えません: ${chars}`,
    setsEmpty: '使う文字を 1 種類以上選んでください。',
    lengthInvalid: '4〜128 の整数を入力してください。',
};

/** 見えない文字・区別しにくい文字（制御文字、書式文字、空白類、結合文字など）。 */
const HARD_TO_SEE = /^[\p{C}\p{Z}\p{M}]$/u;

/**
 * エラーメッセージに出す文字。見えない・区別しにくい文字は U+XXXX で示す。
 * @param {string} char 1 コードポイント
 */
function describeChar(char) {
    if (!HARD_TO_SEE.test(char)) return char;
    return `U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
}

const form = document.getElementById('pw-form');
const lengthInput = document.getElementById('pw-length');
const upper = document.getElementById('pw-upper');
const lower = document.getElementById('pw-lower');
const digits = document.getElementById('pw-digits');
const symbols = document.getElementById('pw-symbols');
const symbolList = document.getElementById('pw-symbol-list');
const symbolMessage = document.querySelector('.pw-symbol-list-message');
const excludeAmbiguous = document.getElementById('pw-exclude-ambiguous');
const requireEach = document.getElementById('pw-require-each');
const setsError = document.getElementById('pw-sets-error');
const setsGroup = setsError.closest('fieldset');
const result = document.getElementById('pw-result');
const resultBox = result.closest('.pw-result');
const meter = document.getElementById('pw-meter');
const strengthText = document.getElementById('pw-strength-text');
const status = document.getElementById('pw-status');

const SET_BOXES = [upper, lower, digits, symbols];

/** field-sizing: content に対応していなければ、結果の欄の高さを内容に合わせる。 */
const FITS_CONTENT = CSS.supports('field-sizing', 'content');

function fitResult() {
    if (FITS_CONTENT) return;
    result.style.blockSize = 'auto';
    const { borderTopWidth, borderBottomWidth } = getComputedStyle(result);
    const borders = Number.parseFloat(borderTopWidth) + Number.parseFloat(borderBottomWidth);
    result.style.blockSize = `${result.scrollHeight + borders}px`;
}

let announceTimer;

function clearOutput() {
    resetCopy(result);
    resultBox.hidden = true;
    result.value = '';
    strengthText.textContent = '';
    clearTimeout(announceTimer);
    status.textContent = '';
}

const syncLength = bindFieldFeedback(lengthInput, { onInvalid: clearOutput });
const syncSymbols = bindFieldFeedback(symbolList, { onInvalid: clearOutput });

/** 記号の欄の内容を検証し、エラーメッセージを合わせる。 */
function validateSymbols() {
    // 空欄は required で検出する。記号以外の文字（空白を含む）があれば、その文字を示す。
    const { invalid } = parseSymbols(symbolList.value);
    const message = invalid.length ? MESSAGES.symbolsInvalid([...new Set(invalid.map(describeChar))].join(' ')) : '';
    symbolList.setCustomValidity(message);
    symbolMessage.textContent = message || MESSAGES.symbolsEmpty;
}

/**
 * 文字の種類が 1 つも選ばれていなければエラーを表示する。
 * @returns {boolean} 1 つ以上選ばれていれば true
 */
function validateSets() {
    const ok = SET_BOXES.some((box) => box.checked);
    setsError.hidden = ok;
    // 説明（aria-describedby）は、エラーを表示している間だけ付ける。hidden の要素でも参照すると読み上げられる。
    if (ok) {
        setsGroup.removeAttribute('aria-describedby');
    } else {
        setsGroup.setAttribute('aria-describedby', setsError.id);
    }
    for (const box of SET_BOXES) box.setAttribute('aria-invalid', String(!ok));
    return ok;
}

let lastAnnounced = '';

/** 読み上げ。続けて生成したときは最後の 1 回だけを、少し待ってから伝える。 */
function announce(message) {
    clearTimeout(announceTimer);
    status.textContent = '';
    // VoiceOver は直前と同じメッセージを読み上げないため、ノーブレークスペースで変える。
    const text = message === lastAnnounced ? `${message}\u00A0` : message;
    lastAnnounced = text;
    announceTimer = setTimeout(() => {
        status.textContent = text;
    }, 300);
}

/**
 * 設定の誤りのうち、最初のものの説明。誤りがなければ空文字列。
 * フォーカスのある欄の aria-invalid の変化はほとんど読み上げられないため、変更の確定時にこれを読み上げる。
 */
function firstError() {
    if (!SET_BOXES.some((box) => box.checked)) return MESSAGES.setsEmpty;
    if (!lengthInput.checkValidity()) return MESSAGES.lengthInvalid;
    if (!symbolList.checkValidity()) return symbolMessage.textContent;
    return '';
}

/**
 * いまの設定でパスワードを作って表示する。設定に誤りがあれば何も作らず、結果を消す。
 * @param {{ announce?: boolean }} [options]
 * @returns {boolean} 作れたら true
 */
function generate({ announce: speak = true } = {}) {
    validateSets();
    const error = firstError();
    if (error) {
        clearOutput();
        if (speak) announce(error);
        return false;
    }
    const length = lengthInput.valueAsNumber;
    const sets = buildCharsets({
        upper: upper.checked,
        lower: lower.checked,
        digits: digits.checked,
        symbols: symbols.checked ? symbolList.value : null,
        excludeAmbiguous: excludeAmbiguous.checked,
    });
    const each = requireEach.checked;
    resetCopy(result);
    result.value = generatePassword(sets, length, { requireEach: each });
    // 強さは小さい方に丸め、実際より強く見せない。
    const bits = Math.floor(entropyBits(sets, length, each));
    const strength = MESSAGES.strength(strengthLabel(bits), bits);
    meter.value = bits;
    strengthText.textContent = strength;
    resultBox.hidden = false;
    fitResult();
    if (speak) announce(MESSAGES.generated(length, strength));
    return true;
}

form.addEventListener('submit', (event) => {
    // 送信はせず、この端末の中で作る。
    event.preventDefault();
    if (!validateSets()) {
        clearOutput();
        upper.focus();
        return;
    }
    generate();
});

// 記号を使わないときは、記号の欄を無効にする（検証の対象からも外れる）。
// 空のまま使い直すときは、既定の記号に戻す。
function syncSymbolList() {
    symbolList.disabled = !symbols.checked;
    if (symbols.checked && !symbolList.value.trim()) symbolList.value = symbolList.defaultValue;
    validateSymbols();
    syncSymbols();
}

symbolList.addEventListener('input', () => {
    validateSymbols();
    syncSymbols();
});

// 設定を変えたら（入力の確定時）、新しい設定で作り直す。
for (const control of [lengthInput, symbolList, ...SET_BOXES, excludeAmbiguous, requireEach]) {
    control.addEventListener('change', () => {
        if (control === symbols) syncSymbolList();
        syncLength();
        syncSymbols();
        generate();
    });
}

// 強さのメーターの区切りは STRENGTHS から決める（「普通」未満が低、「強い」以上が高、最大は「とても強い」）。
{
    const [best, strong, fair] = STRENGTHS;
    meter.min = 0;
    meter.max = best.min;
    meter.low = fair.min;
    meter.high = strong.min;
    meter.optimum = best.min;
}

syncSymbolList();
// 開いたときに 1 つ作っておく（読み上げはしない）。
generate({ announce: false });
// 幅が変わると折り返しが変わるため、高さを合わせ直す。
if (!FITS_CONTENT) {
    let width = 0;
    new ResizeObserver(([entry]) => {
        if (entry.contentRect.width === width) return;
        width = entry.contentRect.width;
        fitResult();
    }).observe(resultBox);
}
