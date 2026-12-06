// QR KOZO: フォームでの QR 生成（ES モジュール）。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
import { generate } from './vendor/lean-qr.js';
import './sw-register.js';

const MESSAGES = {
    success: 'QR コードを生成しました。',
    tooLong: 'エラー: テキストが長すぎるため、QR コードを生成できません。',
};

// 読み取りアプリとの相性のため、ダークモードでも白地に黒で描く。
const QR_COLORS = { on: '#000', off: '#fff' };
const QUIET_ZONE = 4;
// 表示サイズの下限（CSS px）。密な QR ほど大きく表示する。
const MIN_DISPLAY_SIZE = 250;

/**
 * text の QR コードを canvas に描く。
 * 1 モジュールを端末の整数ピクセルで描き、表示時の拡大縮小でモジュールの幅がばらつかないようにする
 * （ばらつくと、密な QR が画面越しに読み取れなくなる）。
 * 容量を超えるなどで生成できないときは、lean-qr の例外をそのまま投げる（canvas は変更しない）。
 * @param {HTMLCanvasElement} canvas
 * @param {string} text
 */
export function renderQR(canvas, text) {
    const code = generate(text);
    const modules = code.size + QUIET_ZONE * 2;
    const ratio = window.devicePixelRatio || 1;
    const scale = Math.max(1, Math.ceil((MIN_DISPLAY_SIZE * ratio) / modules));
    const size = modules * scale;

    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    context.fillStyle = QR_COLORS.off;
    context.fillRect(0, 0, size, size);
    context.fillStyle = QR_COLORS.on;
    for (let y = 0; y < code.size; y += 1) {
        for (let x = 0; x < code.size; x += 1) {
            if (code.get(x, y)) {
                context.fillRect((x + QUIET_ZONE) * scale, (y + QUIET_ZONE) * scale, scale, scale);
            }
        }
    }
    // 端末ピクセルと 1 対 1 になる CSS サイズで表示する（CSSOM での指定は CSP の対象外）。
    canvas.style.inlineSize = `${size / ratio}px`;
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
