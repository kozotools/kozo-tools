// 狭い画面の複数行の欄を、内容に合わせて伸ばす（上限は CSS の max-block-size）。
// CSS の field-sizing: content が使えるブラウザでは何もしない（src/styles/site.css が同じことをする）。

const SUPPORTED = typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content');
// src/styles/site.css の「狭い画面の複数行の欄」と同じ条件。
const NARROW = matchMedia('(width < 48rem)');
const fields = new Set();

/**
 * 欄の高さを内容に合わせる。広い画面では、ユーザーが変えられる既定の高さに戻す。
 * スクリプトで値を書き換えたあとにも呼ぶ。
 * @param {HTMLTextAreaElement} field
 */
export function fitHeight(field) {
    if (SUPPORTED || !fields.has(field)) return;
    if (!NARROW.matches) {
        field.style.removeProperty('block-size');
        return;
    }
    field.style.blockSize = 'auto';
    const style = getComputedStyle(field);
    const borders = Number.parseFloat(style.borderBlockStartWidth) + Number.parseFloat(style.borderBlockEndWidth);
    // min-block-size / max-block-size（CSS）が上下限になる。
    field.style.blockSize = `${field.scrollHeight + borders}px`;
}

function fitAll() {
    for (const field of fields) fitHeight(field);
}

/**
 * 欄を、入力と画面幅の変化に合わせて高さを変える対象にする。
 * @param {...HTMLTextAreaElement} list
 */
export function autoHeight(...list) {
    if (SUPPORTED) return;
    if (!fields.size) {
        NARROW.addEventListener('change', fitAll);
        let lastWidth = innerWidth;
        addEventListener('resize', () => {
            // 幅が変わると折り返しが変わる。高さだけの変化（モバイルのツールバーなど）では測り直さない。
            if (innerWidth === lastWidth) return;
            lastWidth = innerWidth;
            fitAll();
        });
    }
    for (const field of list) {
        fields.add(field);
        field.addEventListener('input', () => fitHeight(field));
        fitHeight(field);
    }
}
