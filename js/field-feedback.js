// 入力欄のエラー表示を、見た目（:user-invalid）と支援技術（aria-invalid / aria-describedby）でそろえる。
// Modern Web Guidance: required-field-feedback、accessible-error-announcement。

/**
 * エラーメッセージの要素を、表示している間だけ aria-describedby に含める。
 * @param {HTMLElement} field
 * @param {string} errorId
 * @param {boolean} shown
 */
function linkError(field, errorId, shown) {
    const ids = (field.getAttribute('aria-describedby') ?? '')
        .split(/\s+/)
        .filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) {
        field.setAttribute('aria-describedby', ids.join(' '));
    } else {
        field.removeAttribute('aria-describedby');
    }
}

/**
 * 入力欄の :user-invalid を aria-invalid とエラーメッセージの関連付けに反映し続ける。
 * エラーメッセージの要素は field.dataset.error の id で示す。
 * @param {HTMLInputElement | HTMLTextAreaElement} field
 * @param {{ onInvalid?: () => void, customError?: () => string | null }} [options]
 *   onInvalid: 送信時に入力欄が無効だったとき。
 *   customError: 入力欄の制約以外のエラー（JSON の構文エラーなど）があれば、その説明の要素の id を返す。
 * @returns {() => void} いまの状態を反映する関数（送信時にも呼ぶ）
 */
export function bindFieldFeedback(field, { onInvalid, customError } = {}) {
    let customId = null;
    const sync = () => {
        // 制約のエラーを示すのは :user-invalid のとき。スクリプトが値を入れた欄（ユーザーが操作していない欄）は
        // :user-invalid にならないため、data-show-error 属性があれば無効なだけで示す。
        const native = field.matches(':user-invalid') || (field.hasAttribute('data-show-error') && !field.validity.valid);
        const custom = customError?.() ?? null;
        if (customId && customId !== custom) linkError(field, customId, false);
        customId = custom;
        field.setAttribute('aria-invalid', String(native || !!custom));
        linkError(field, field.dataset.error, native);
        if (custom) linkError(field, custom, true);
    };
    field.addEventListener('invalid', () => {
        onInvalid?.();
        sync();
        // 送信を試みた直後は :user-invalid の判定が次のタスクまで遅れることがある。
        setTimeout(sync, 0);
    });
    field.addEventListener('input', sync);
    field.addEventListener('focusout', sync);
    return sync;
}
