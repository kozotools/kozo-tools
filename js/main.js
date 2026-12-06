// QR KOZO: フォームでの QR 生成（ES モジュール）。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
import { generate } from './vendor/lean-qr.js';
import './sw-register.js';

const MESSAGES = {
    success: 'QR コードを生成しました。',
    tooLong: 'エラー: テキストが長すぎるため、QR コードを生成できません。',
};

// 読み取りアプリとの相性のため、ダークモードでも白地に黒で描く。
const QR_COLORS = { on: [0, 0, 0, 255], off: [255, 255, 255, 255] };
const QUIET_ZONE = 4;

/**
 * text の QR コードを canvas に描く（1 モジュール = 1px。拡大は CSS で行う）。
 * 容量を超えるなどで生成できないときは、lean-qr の例外をそのまま投げる。
 * @param {HTMLCanvasElement} canvas
 * @param {string} text
 */
export function renderQR(canvas, text) {
    generate(text).toCanvas(canvas, { ...QR_COLORS, pad: QUIET_ZONE });
}

const form = document.getElementById('qr-form');
const input = document.getElementById('qr-text');
const canvas = document.getElementById('qr-canvas');
const status = document.getElementById('qr-status');

function showStatus(message, state) {
    status.textContent = message;
    if (state) {
        status.dataset.state = state;
    } else {
        delete status.dataset.state;
    }
}

function clearOutput() {
    canvas.hidden = true;
    showStatus('');
}

// エラーメッセージは、入力欄が無効な間だけ aria-describedby に含める
// （Modern Web Guidance: required-field-feedback）。
function linkError(shown) {
    const errorId = input.dataset.error;
    const ids = (input.getAttribute('aria-describedby') ?? '')
        .split(/\s+/)
        .filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) {
        input.setAttribute('aria-describedby', ids.join(' '));
    } else {
        input.removeAttribute('aria-describedby');
    }
}

// 見た目の :user-invalid と aria-invalid をそろえる。
function syncAria() {
    const invalid = input.matches(':user-invalid');
    input.setAttribute('aria-invalid', String(invalid));
    linkError(invalid);
}

form.addEventListener('submit', (event) => {
    // 送信はせず、この端末の中で生成する。Enter はブラウザ標準の暗黙送信に任せる
    // （IME の変換確定では送信されない。Modern Web Guidance: ime-safe-enter-submit）。
    event.preventDefault();
    syncAria();
    try {
        renderQR(canvas, input.value.trim());
        canvas.hidden = false;
        showStatus(MESSAGES.success);
    } catch {
        canvas.hidden = true;
        showStatus(MESSAGES.tooLong, 'error');
    }
});

input.addEventListener('invalid', () => {
    clearOutput();
    syncAria();
    // 送信を試みた直後は :user-invalid の判定が次のタスクまで遅れることがある。
    setTimeout(syncAria, 0);
});
input.addEventListener('input', syncAria);
input.addEventListener('focusout', syncAria);
