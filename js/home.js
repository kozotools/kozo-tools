// トップページ：ツール名を指したとき（ホバー・フォーカス）だけ、その一行説明を一覧の下に出す。
// 説明は各リンクの aria-describedby でも読み上げられるので、下の段落は見た目だけ（aria-hidden）。
import './sw-register.js';

const desc = document.getElementById('tool-desc');
const links = document.querySelectorAll('.k-words__link');

const show = (link) => {
    desc.textContent = document.getElementById(link.getAttribute('aria-describedby'))?.textContent ?? '';
};
const clear = () => {
    desc.textContent = '';
};

for (const link of links) {
    link.addEventListener('pointerenter', () => show(link));
    link.addEventListener('focus', () => show(link));
    link.addEventListener('pointerleave', () => {
        if (document.activeElement === link) {
            show(link);
        } else {
            clear();
        }
    });
    link.addEventListener('blur', clear);
}
