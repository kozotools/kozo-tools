// SVG: SVG を Data URL に変換する（ES モジュール）。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
// プレビューは結果の Data URL をそのまま <img> に入れる。画像として読み込まれた SVG では、スクリプトも
// 外部の読み込みも動かない（このページの CSP で img-src に data: を許すのはこのためだけ）。
import { cssURL, svgToDataURL } from '../lib/svg-data-url.js';
import { resetCopy } from './copy-button.js';
import { bindSegmented } from './segmented.js';
import { createAnnouncer } from './announce.js';
import { liveUpdate } from './live-update.js';
import { autoHeight, fitHeight } from './auto-height.js';
import './sw-register.js';

const MESSAGES = {
    success: (length) => `変換しました（${length.toLocaleString('ja-JP')} 文字）。`,
    notImage: '⚠ 画像として表示できませんでした。SVG の内容を確認してください。',
    readFailed: '⚠ ファイルを読み込めませんでした。',
    failed: '⚠ 変換できませんでした。入力が大きすぎる可能性があります。',
};

const form = document.getElementById('svg-form');
const input = document.getElementById('svg-input');
const fileInput = document.getElementById('svg-file');
const status = document.getElementById('svg-status');
const result = document.getElementById('svg-result');
const preview = document.getElementById('svg-preview');
const announcer = createAnnouncer(document.getElementById('svg-announce'));
const encoding = bindSegmented(document.getElementById('svg-encoding'), () => live.now());
const format = bindSegmented(document.getElementById('svg-format'), () => live.now());

/** 表示の番号。プレビューの読み込みを待つ間に次の表示が始まったら、古い結果を捨てる。 */
let generation = 0;
/** プレビューを待っている表示（確定したときの読み上げは、これが済んでから）。 */
let settled = Promise.resolve();

function showStatus(message, state) {
    status.textContent = message;
    if (state) {
        status.dataset.state = state;
    } else {
        delete status.dataset.state;
    }
}

function setResult(value) {
    resetCopy(result);
    result.value = value;
    fitHeight(result);
}

function clearOutput() {
    generation++;
    setResult('');
    preview.hidden = true;
    preview.removeAttribute('src');
    showStatus('');
}

/**
 * いまの入力をいまのオプションで変換して表示する。空（空白だけ）なら何も出さない。
 * 状態の文は、プレビューの読み込みが終わってから 1 回だけ出す。
 */
async function render() {
    const current = ++generation;
    const dataURL = svgToDataURL(input.value, encoding.value === 'base64' ? 'base64' : 'url');
    if (dataURL === null) {
        clearOutput();
        return;
    }
    setResult(format.value === 'css' ? cssURL(dataURL) : dataURL);
    if (preview.getAttribute('src') !== dataURL) preview.src = dataURL;
    let ok = true;
    try {
        await preview.decode();
    } catch {
        ok = false;
    }
    if (current !== generation) return;
    preview.hidden = !ok;
    if (ok) {
        showStatus('');
    } else {
        showStatus(MESSAGES.notImage, 'warning');
    }
}

function update() {
    settled = render().catch((error) => {
        console.error(error);
        clearOutput();
        showStatus(MESSAGES.failed, 'error');
    });
}

const live = liveUpdate(update);

/** いまの結果を一文で（読み上げ用）。 */
function summary() {
    if (!result.value) return status.textContent;
    const done = MESSAGES.success(result.value.length);
    return status.textContent ? `${done}${status.textContent}` : done;
}

async function announceResult() {
    live.flush();
    const current = generation;
    await settled;
    if (current === generation) announcer.later(summary());
}

input.addEventListener('input', () => {
    announcer.cancel();
    live.schedule(input.value.length);
});

// 結果の読み上げは確定したとき（change）だけ。
input.addEventListener('change', announceResult);

// ファイルはこの端末の中で読むだけ。読んだ内容を入力欄に入れて、すぐに変換する。
// 選んだファイルは手放す（同じファイルを選び直しても change が起き、ファイル名も残らない）。
document.getElementById('svg-pick').addEventListener('click', () => fileInput.click());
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
    fitHeight(input);
    live.now();
    announceResult();
});

// フォームは送信しない（ボタンがないので暗黙の送信も起きないが、念のため）。
form.addEventListener('submit', (event) => event.preventDefault());

autoHeight(input, result);
// 戻る操作などで値が残っていれば、その値で変換する。
if (input.value) live.now();
