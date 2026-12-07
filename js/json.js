// JSON KOZO: JSON の整形とキーの並べ替え（ES モジュール）。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
import { JSONSyntaxError, formatJSON, lineColumn } from './json-format.js';
import { bindFieldFeedback } from './field-feedback.js';
import './sw-register.js';

const INDENTS = { 2: '  ', 4: '    ', tab: '\t', none: '' };

const MESSAGES = {
    success: '整形しました。',
    successSorted: '整形し、キーを並べ替えました。',
    duplicate: (keys) => `注意: 同じオブジェクトの中に重複したキーがあります（${keys}）。すべてそのまま残しています。`,
    syntax: (line, column, message) => `エラー: ${line} 行 ${column} 列目: ${message}`,
    tooDeep: 'エラー: 入れ子が深すぎるため、整形できません。',
    copied: 'コピーしました',
    copyFailed: 'コピーできませんでした',
};

const form = document.getElementById('json-form');
const input = document.getElementById('json-input');
const indentSelect = document.getElementById('json-indent');
const sortCheckbox = document.getElementById('json-sort');
const status = document.getElementById('json-status');
const result = document.getElementById('json-result');
const resultBox = result.closest('.json-result');

/** 構文エラーを表示している間は true（入力を変えると解除する）。 */
let hasSyntaxError = false;

function showStatus(message, state) {
    status.textContent = message;
    if (state) {
        status.dataset.state = state;
    } else {
        delete status.dataset.state;
    }
}

function clearOutput() {
    resultBox.hidden = true;
    result.value = '';
    showStatus('');
}

const syncAria = bindFieldFeedback(input, {
    onInvalid: clearOutput,
    customError: () => (hasSyntaxError ? status.id : null),
});

/** 構文エラーの位置を選択して、入力欄に戻る。 */
function showSyntaxError(error) {
    const text = input.value;
    const { line, column } = lineColumn(text, error.index);
    showStatus(MESSAGES.syntax(line, column, error.message), 'error');
    hasSyntaxError = true;
    syncAria();
    input.focus();
    const end = error.index < text.length ? error.index + (text.codePointAt(error.index) > 0xffff ? 2 : 1) : error.index;
    input.setSelectionRange(error.index, end);
}

function run() {
    hasSyntaxError = false;
    let formatted;
    try {
        formatted = formatJSON(input.value, {
            indent: INDENTS[indentSelect.value] ?? INDENTS[2],
            sortKeys: sortCheckbox.checked,
        });
    } catch (error) {
        resultBox.hidden = true;
        result.value = '';
        if (error instanceof JSONSyntaxError) {
            showSyntaxError(error);
        } else if (error instanceof RangeError) {
            // 再帰が深すぎる（コールスタックの上限）。
            showStatus(MESSAGES.tooDeep, 'error');
            syncAria();
        } else {
            throw error;
        }
        return;
    }
    syncAria();
    result.value = formatted.output;
    resultBox.hidden = false;
    const done = sortCheckbox.checked ? MESSAGES.successSorted : MESSAGES.success;
    if (formatted.duplicateKeys.length) {
        const keys = formatted.duplicateKeys.map((key) => JSON.stringify(key)).join('、');
        showStatus(`${done}${MESSAGES.duplicate(keys)}`, 'warning');
    } else {
        showStatus(done);
    }
}

form.addEventListener('submit', (event) => {
    // 送信はせず、この端末の中で整形する。
    event.preventDefault();
    run();
});

// Ctrl / ⌘ + Enter でも整形する（IME の確定に使う Enter 単体とは衝突しない。
// Modern Web Guidance: ime-safe-enter-submit）。Enter 単体は改行のまま。
input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        form.requestSubmit();
    }
});

input.addEventListener('input', () => {
    if (!hasSyntaxError) return;
    hasSyntaxError = false;
    syncAria();
});

// 結果を表示している間は、オプションを変えるとすぐに整形し直す。
for (const control of [indentSelect, sortCheckbox]) {
    control.addEventListener('change', () => {
        if (!resultBox.hidden) run();
    });
}

// ---------- コピー（Modern Web Guidance: copy-button） ----------

const copyTimers = new WeakMap();
let lastCopyMessage = '';

function reportCopy(button, ok) {
    const tip = button.nextElementSibling;
    clearTimeout(copyTimers.get(button));
    button.removeAttribute('data-copied');
    button.removeAttribute('data-failed');
    tip.textContent = '';
    let message = ok ? MESSAGES.copied : MESSAGES.copyFailed;
    // VoiceOver は直前と同じメッセージを読み上げないため、ノーブレークスペースで変える。
    if (message === lastCopyMessage) message += ' ';
    lastCopyMessage = message;
    button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
    requestAnimationFrame(() => {
        tip.textContent = message;
    });
    copyTimers.set(
        button,
        setTimeout(() => {
            button.removeAttribute('data-copied');
            button.removeAttribute('data-failed');
            tip.textContent = '';
        }, 2000),
    );
}

async function copy(button, target) {
    const text = target.value;
    if (!text) return;
    try {
        // クリップボードへの書き込みは端末の中だけで完結する（ネットワークには出ない）。
        await navigator.clipboard.writeText(text);
        reportCopy(button, true);
    } catch {
        reportCopy(button, false);
    }
}

// Invoker Commands（command / commandfor）が使えるブラウザではそれを使い、使えなければ click で代替する。
// どちらか一方だけを登録し、1 回のクリックで 2 回コピーしないようにする。
if ('CommandEvent' in window) {
    document.addEventListener(
        'command',
        (event) => {
            if (event.command === '--copy') copy(event.source, event.target);
        },
        true,
    );
} else {
    document.addEventListener('click', (event) => {
        if (event.defaultPrevented) return;
        const button = event.target.closest('button[command="--copy"]');
        if (!button) return;
        const target = document.getElementById(button.getAttribute('commandfor'));
        if (target) copy(button, target);
    });
}
