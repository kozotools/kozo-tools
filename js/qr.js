// QR: 入力に合わせた QR コードの生成（ES モジュール）。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
import { generate } from './vendor/lean-qr.js';
import './sw-register.js';

const MESSAGES = {
    success: 'QR コードを作りました。',
    tooLong: '⚠ テキストが長すぎるため、QR コードを作れません。',
};

// 読み取りアプリとの相性のため、いつも白地に黒で描く。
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
const announcer = document.getElementById('qr-announce');

let announceTimer;

function showError(message) {
    status.textContent = message;
    if (message) {
        status.dataset.state = 'error';
    } else {
        delete status.dataset.state;
    }
    input.setAttribute('aria-invalid', String(!!message));
}

/**
 * 入力に合わせて QR コードを描き直す。空（空白だけ）なら何も出さない（エラーにもしない）。
 * @returns {boolean} QR コードを表示したら true
 */
function update() {
    const text = input.value.trim();
    if (!text) {
        canvas.hidden = true;
        showError('');
        return false;
    }
    try {
        renderQR(canvas, text);
        canvas.hidden = false;
        showError('');
        return true;
    } catch {
        canvas.hidden = true;
        showError(MESSAGES.tooLong);
        return false;
    }
}

input.addEventListener('input', () => {
    clearTimeout(announceTimer);
    announcer.textContent = '';
    update();
});

// 結果の読み上げは確定したとき（change）だけ、少し待ってから（入力のたびには読み上げない）。
input.addEventListener('change', () => {
    clearTimeout(announceTimer);
    if (!update()) return;
    announceTimer = setTimeout(() => {
        announcer.textContent = MESSAGES.success;
    }, 500);
});

// フォームは送信しない（Enter の暗黙送信も、この端末の中で描き直すだけにする）。
form.addEventListener('submit', (event) => {
    event.preventDefault();
    update();
});

// 戻る操作などで値が残っていれば、その値で描く。
update();
