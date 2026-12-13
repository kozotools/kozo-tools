// 結果の読み上げ（画面には出さない role="status"）。各ツールで共通。
// 入力のたびには読み上げず、確定したとき（change など）に、フォーカスの移動と重ならないよう少し待ってから読み上げる。
// 待っている間に入力があれば取り消す。

const DELAY = 500;

/**
 * @param {HTMLElement} region 画面には出さない role="status" の要素
 */
export function createAnnouncer(region) {
    let timer;
    let last = '';
    return {
        /** 少し待ってから message を読み上げる。 */
        later(message) {
            clearTimeout(timer);
            region.textContent = '';
            if (!message) return;
            timer = setTimeout(() => {
                // VoiceOver は直前と同じ文を読み上げないため、ノーブレークスペースで変える。
                const text = message === last ? `${message} ` : message;
                last = text;
                region.textContent = text;
            }, DELAY);
        },
        /** 待っている読み上げを取り消す。 */
        cancel() {
            clearTimeout(timer);
            region.textContent = '';
        },
    };
}
