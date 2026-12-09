// SVG KOZO: SVG を Data URL に変換する（ES モジュール）。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
// プレビューは結果の Data URL をそのまま <img> に入れる。画像として読み込まれた SVG では、スクリプトも
// 外部の読み込みも動かない（このページの CSP で img-src に data: を許すのはこのためだけ）。
import { cssURL, svgToDataURL } from './svg-data-url.js';
import { bindFieldFeedback } from './field-feedback.js';
import { resetCopy } from './copy-button.js';
import './sw-register.js';

const MESSAGES = {
    success: (length) => `変換しました（${length.toLocaleString('ja-JP')} 文字）。`,
    notImage: '注意: 画像として表示できませんでした。SVG の内容を確認してください。',
    blank: 'エラー: SVG を入力してください。',
    readFailed: 'エラー: ファイルを読み込めませんでした。',
    failed: 'エラー: 変換できませんでした。入力が大きすぎる可能性があります。',
};

const form = document.getElementById('svg-form');
const input = document.getElementById('svg-input');
const fileInput = document.getElementById('svg-file');
const encodingSelect = document.getElementById('svg-encoding');
const formatSelect = document.getElementById('svg-format');
const status = document.getElementById('svg-status');
const result = document.getElementById('svg-result');
const resultBox = result.closest('.json-result');
const preview = document.getElementById('svg-preview');
const previewBox = preview.closest('.svg-preview');

/** 入力のエラー（空白だけの入力など）を表示している間は true。入力を変えると解除する。 */
let hasInputError = false;
/** @type {string | null} 表示中の結果の元の入力（オプションの変更で変換し直す）。 */
let shown = null;
/** 表示の番号。プレビューの読み込みを待つ間に次の表示が始まったら、古い結果を捨てる。 */
let generation = 0;

function showStatus(message, state) {
    status.textContent = message;
    if (state) {
        status.dataset.state = state;
    } else {
        delete status.dataset.state;
    }
}

function clearPreview() {
    previewBox.hidden = true;
    preview.removeAttribute('src');
}

function clearOutput() {
    generation++;
    resetCopy(result);
    shown = null;
    resultBox.hidden = true;
    result.value = '';
    clearPreview();
    showStatus('');
}

const syncAria = bindFieldFeedback(input, {
    onInvalid: clearOutput,
    customError: () => (hasInputError ? status.id : null),
});

/** 入力のエラーを表示し、入力欄に戻る。 */
function showInputError(message) {
    clearOutput();
    showStatus(message, 'error');
    hasInputError = true;
    syncAria();
    input.focus();
}

/**
 * 表示中の入力を、いまのオプションで変換して表示する。
 * 状態の文は、プレビューの読み込みが終わってから 1 回だけ出す（読み上げが 2 回続かないように）。
 */
async function render() {
    const current = ++generation;
    const dataURL = svgToDataURL(shown, encodingSelect.value === 'base64' ? 'base64' : 'url');
    if (dataURL === null) {
        // 空白だけの入力（空の入力は required が止める）。
        showInputError(MESSAGES.blank);
        return;
    }
    const output = formatSelect.value === 'css' ? cssURL(dataURL) : dataURL;
    resetCopy(result);
    result.value = output;
    resultBox.hidden = false;
    const done = MESSAGES.success(output.length);
    if (preview.getAttribute('src') !== dataURL) preview.src = dataURL;
    let ok = true;
    try {
        await preview.decode();
    } catch {
        ok = false;
    }
    if (current !== generation) return;
    previewBox.hidden = !ok;
    if (ok) {
        showStatus(done);
    } else {
        showStatus(`${done}${MESSAGES.notImage}`, 'warning');
    }
}

function show() {
    render().catch((error) => {
        console.error(error);
        clearOutput();
        showStatus(MESSAGES.failed, 'error');
    });
}

function run() {
    hasInputError = false;
    shown = input.value;
    show();
    syncAria();
}

form.addEventListener('submit', (event) => {
    // 送信はせず、この端末の中で変換する。
    event.preventDefault();
    run();
});

// Ctrl / ⌘ + Enter でも変換する。Enter 単体は改行のまま。
// IME の変換中は何もしない（Modern Web Guidance: ime-safe-enter-submit。Safari 向けに keyCode 229 も見る）。
input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
    if (event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    form.requestSubmit();
});

// 入力を変えたら、前の入力に対するエラーは消す。
input.addEventListener('input', () => {
    if (!hasInputError) return;
    hasInputError = false;
    showStatus('');
    syncAria();
});

// ファイルはこの端末の中で読むだけ。読んだ内容を入力欄に入れて、すぐに変換する。
// 選んだファイルは手放す（同じファイルを選び直しても change が起き、ファイル名も残らない）。
fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    let text;
    try {
        text = await file.text();
    } catch {
        fileInput.value = '';
        clearOutput();
        showStatus(MESSAGES.readFailed, 'error');
        return;
    }
    fileInput.value = '';
    input.value = text;
    run();
});

// 結果を表示している間は、オプションを変えるとすぐに変換し直す。
// 変換するのは表示中の結果の元の入力なので、編集途中の入力の影響を受けず、フォーカスも動かない。
for (const control of [encodingSelect, formatSelect]) {
    control.addEventListener('change', () => {
        if (shown !== null) show();
    });
}
