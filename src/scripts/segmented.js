// Segmented（2〜4 個から 1 つを選ぶ）。各ツールで共通。
// <div class="k-segmented" role="group" aria-label="…"> の中に <button type="button" data-value="…" data-label="…" aria-pressed="…"> を並べる。
// data-label は表示する文字列の写しで、通常と選ばれたときの両方の太さの幅を CSS で先に取っておくのに使う。
// 文字列は setSegmentLabel で変える。
// 押したボタンだけを aria-pressed="true" にして、onChange(value) を呼ぶ。フォーカスは動かさない。

/**
 * @param {HTMLElement} group
 * @param {(value: string) => void} [onChange] 選択が変わったとき
 * @returns {{ get value(): string, set value(value: string) }} 選択中の値（代入では onChange を呼ばない）
 */
export function bindSegmented(group, onChange) {
    const buttons = [...group.querySelectorAll('button[data-value]')];
    const select = (value) => {
        for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.value === value));
    };
    group.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-value]');
        if (!button || button.getAttribute('aria-pressed') === 'true') return;
        select(button.dataset.value);
        onChange?.(button.dataset.value);
    });
    return {
        get value() {
            return buttons.find((button) => button.getAttribute('aria-pressed') === 'true')?.dataset.value ?? buttons[0].dataset.value;
        },
        set value(value) {
            select(value);
        },
    };
}

/**
 * ボタンの文字列を変える。幅を取っておくための data-label もそろえる。
 * @param {HTMLButtonElement} button
 * @param {string} label
 */
export function setSegmentLabel(button, label) {
    button.textContent = label;
    button.dataset.label = label;
}
