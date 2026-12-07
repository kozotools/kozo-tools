// コピーボタン（Modern Web Guidance: copy-button）。各ツールで共通。
// <button command="--copy" commandfor="対象の id"> の直後に、確認を表示する <span class="copy-tip" role="status"> を置く。
// 対象（textarea / input）の value を Async Clipboard API でコピーする。クリップボードへの書き込みは端末の中だけで完結する。

const MESSAGES = {
    copied: 'コピーしました',
    copyFailed: 'コピーできませんでした',
};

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
    if (message === lastCopyMessage) message += '\u00A0';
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
