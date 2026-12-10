// コピーボタン（Modern Web Guidance: copy-button）。各ツールで共通。
// <button command="--copy" commandfor="対象の id"> の直後に、確認を表示する <span class="copy-tip" role="status"> を置く。
// 対象（textarea / input）の value を Async Clipboard API でコピーする。クリップボードへの書き込みは端末の中だけで完結する。
// 対象の value を書き換えるときは resetCopy(対象) を呼び、「コピーしました」の表示を消す
// （クリップボードの中身は古い値のままなので、新しい値をコピー済みに見せない）。
// 対象を持たないボタン（RATIO KOZO の結果の数値）は copyText と resetCopyButton を使う。

const MESSAGES = {
    copied: 'コピーしました',
    copyFailed: 'コピーできませんでした',
};

const copyTimers = new WeakMap();
const copyFrames = new WeakMap();
let lastCopyMessage = '';

/**
 * ボタンを、まだコピーしていない状態に戻す。
 * @param {HTMLElement} button 直後に .copy-tip を置いたボタン
 */
export function resetCopyButton(button) {
    clearTimeout(copyTimers.get(button));
    cancelAnimationFrame(copyFrames.get(button));
    button.removeAttribute('data-copied');
    button.removeAttribute('data-failed');
    button.nextElementSibling.textContent = '';
}

/**
 * 対象をコピーするボタンの「コピーしました」「コピーできませんでした」の表示を消す。
 * @param {HTMLElement} target コピーの対象（commandfor で指す要素）
 */
export function resetCopy(target) {
    for (const button of document.querySelectorAll(`button[command="--copy"][commandfor="${CSS.escape(target.id)}"]`)) {
        resetCopyButton(button);
    }
}

function reportCopy(button, ok) {
    const tip = button.nextElementSibling;
    resetCopyButton(button);
    let message = ok ? MESSAGES.copied : MESSAGES.copyFailed;
    // VoiceOver は直前と同じメッセージを読み上げないため、ノーブレークスペースで変える。
    if (message === lastCopyMessage) message += '\u00A0';
    lastCopyMessage = message;
    button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
    copyFrames.set(
        button,
        requestAnimationFrame(() => {
            tip.textContent = message;
        }),
    );
    copyTimers.set(button, setTimeout(() => resetCopyButton(button), 2000));
}

/**
 * read() の文字列をコピーし、結果をボタンの直後の .copy-tip に示す。
 * @param {HTMLElement} button 直後に .copy-tip を置いたボタン
 * @param {() => string} read コピーする文字列を返す（書き込みの後にも呼び、変わっていたら結果を示さない）
 */
export async function copyText(button, read) {
    const text = read();
    if (!text) return;
    let ok = true;
    try {
        // クリップボードへの書き込みは端末の中だけで完結する（ネットワークには出ない）。
        await navigator.clipboard.writeText(text);
    } catch {
        ok = false;
    }
    // 書き込みを待つ間に値が書き換わったら、新しい値をコピー済みに見せない。
    if (read() === text) reportCopy(button, ok);
}

const copy = (button, target) => copyText(button, () => target.value);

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
