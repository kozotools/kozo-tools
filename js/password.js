// PASSWORD KOZO: パスワードの生成（ES モジュール）。
// 乱数は crypto.getRandomValues だけを使い、偏りなく文字を選ぶ（js/password-gen.js）。
// 作ったパスワードはこのページの中だけにあり、送信も保存もしない。
import { buildCharsets, entropyBits, generatePassword, parseSymbols, strengthLabel } from './password-gen.js';
import { bindFieldFeedback } from './field-feedback.js';
import './copy-button.js';
import './sw-register.js';

const MESSAGES = {
    strength: (label, bits) => `${label}（約 ${bits} ビット）`,
    generated: (length, strength) => `${length} 文字のパスワードを生成しました。強さ: ${strength}`,
    symbolsEmpty: '使う記号を入力してください。',
    symbolsInvalid: (chars) => `ASCII の記号以外は使えません: ${chars}`,
};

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
const result = document.getElementById('pw-result');
const resultBox = result.closest('.pw-result');
const meter = document.getElementById('pw-meter');
const strengthText = document.getElementById('pw-strength-text');
const status = document.getElementById('pw-status');

const SET_BOXES = [upper, lower, digits, symbols];

let announceTimer;

function clearOutput() {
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
    const message = invalid.length ? MESSAGES.symbolsInvalid(invalid.map((char) => (/\s/.test(char) ? '空白' : char)).join(' ')) : '';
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
    for (const box of SET_BOXES) box.setAttribute('aria-invalid', String(!ok));
    return ok;
}

/** 読み上げ。続けて生成したときは最後の 1 回だけを、少し待ってから伝える。 */
function announce(message) {
    clearTimeout(announceTimer);
    status.textContent = '';
    announceTimer = setTimeout(() => {
        status.textContent = message;
    }, 300);
}

/**
 * いまの設定でパスワードを作って表示する。設定に誤りがあれば何も作らず、結果を消す。
 * @param {{ announce?: boolean }} [options]
 * @returns {boolean} 作れたら true
 */
function generate({ announce: speak = true } = {}) {
    const setsOk = validateSets();
    if (!setsOk || !lengthInput.checkValidity() || !symbolList.checkValidity()) {
        clearOutput();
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
    result.value = generatePassword(sets, length, { requireEach: each });
    // 強さは小さい方に丸め、実際より強く見せない。
    const bits = Math.floor(entropyBits(sets, length, each));
    const strength = MESSAGES.strength(strengthLabel(bits), bits);
    meter.value = bits;
    strengthText.textContent = strength;
    resultBox.hidden = false;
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

syncSymbolList();
// 開いたときに 1 つ作っておく（読み上げはしない）。
generate({ announce: false });
