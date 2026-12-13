// 入力に合わせて結果を出し直す。各ツールで共通。
// 小さな入力はその場で、大きな入力（threshold 文字を超える）は入力が止まってから delay ミリ秒後にまとめて計算し、
// 入力の 1 文字ごとに重い計算をしない。

/**
 * @param {() => void} run 計算して表示する関数
 * @param {{ threshold?: number, delay?: number }} [options]
 * @returns {{ schedule(length: number): void, now(): void, flush(): void }}
 */
export function liveUpdate(run, { threshold = 20000, delay = 250 } = {}) {
    let timer = null;
    const cancel = () => {
        clearTimeout(timer);
        timer = null;
    };
    const fire = () => {
        timer = null;
        run();
    };
    return {
        /** 入力の長さに応じて、すぐに、または少し待ってから run する。 */
        schedule(length) {
            cancel();
            if (length > threshold) {
                timer = setTimeout(fire, delay);
            } else {
                run();
            }
        },
        /** 待っている計算があっても、すぐに run する。 */
        now() {
            cancel();
            run();
        },
        /** 待っている計算があれば、すぐに済ませる（確定したときに古い結果を読み上げないため）。 */
        flush() {
            if (timer !== null) {
                cancel();
                run();
            }
        },
    };
}
