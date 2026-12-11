// TIMESTAMP KOZO: Unix タイムスタンプと日時を相互に変換する（ES モジュール）。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
import { LOCAL, UTC, dateTimeToTimestamp, nowTimestamp, timestampToDateTime } from './unix-time.js';
import { bindFieldFeedback } from './field-feedback.js';
import './sw-register.js';

const form = document.getElementById('timestamp-form');
const unit = /** @type {HTMLSelectElement} */ (document.getElementById('timestamp-unit'));
const zone = /** @type {HTMLSelectElement} */ (document.getElementById('timestamp-zone'));
const nowButton = document.getElementById('timestamp-now');
const status = document.getElementById('timestamp-status');

/**
 * 2 つの欄。どちらに入力しても、もう一方をその変換結果にする。
 * @typedef {{ input: HTMLInputElement, label: string, errorText: Element, sync: () => void,
 *   convert: (text: string) => { text: string } | { error: string }, messages: (error: string) => string }} Field
 */

const zoneOf = () => (zone.value === 'utc' ? UTC : LOCAL);

/** @param {string} id */
function field(id, label, convert, messages) {
    const input = /** @type {HTMLInputElement} */ (document.getElementById(id));
    return {
        input,
        label,
        errorText: document.querySelector(`#${id}-error .error-msg__text`),
        sync: bindFieldFeedback(input),
        convert,
        messages,
    };
}

/** @type {Field} */
const timestamp = field(
    'timestamp-value',
    'タイムスタンプ',
    (text) => timestampToDateTime(text, /** @type {'s' | 'ms'} */ (unit.value), zoneOf()),
    (error) =>
        ({
            empty: 'タイムスタンプを入力してください。',
            invalid: 'タイムスタンプは 1700000000 や -1.5 のように数字で入力してください。',
            precision: `小数点以下は ${unit.value === 's' ? 9 : 6} 桁（ナノ秒）までにしてください。`,
            range: '0001〜9999 年の範囲を超えています。',
        })[error],
);
/** @type {Field} */
const date = field(
    'timestamp-date',
    '日時',
    (text) => dateTimeToTimestamp(text, /** @type {'s' | 'ms'} */ (unit.value), zoneOf()),
    (error) =>
        ({
            empty: '日時を入力してください。',
            invalid: '日時は 2026-12-11 15:30:00 のように入力してください。',
            date: '存在しない日時です。',
            precision: '秒の小数点以下は 9 桁（ナノ秒）までにしてください。',
            range: '年は 0001〜9999 にしてください。',
        })[error],
);
const other = (f) => (f === timestamp ? date : timestamp);

// 端末のタイムゾーンの名前を選択肢に示す。
const localName = Intl.DateTimeFormat().resolvedOptions().timeZone;
if (localName) zone.querySelector('option[value="local"]').textContent = localName;

// 入力元: 最後に入力した欄。null は「現在時刻」を入れた直後で、単位とタイムゾーンを変えると、
// 同じ時刻のまま書き直す（入力した欄があれば、その文字列を新しい単位・タイムゾーンで読み直す）。
/** @type {Field | null} */
let source = null;
/** 「現在時刻」を押した時刻（エポックからのミリ秒）。 */
let nowMs = Date.now();

/**
 * 入力元から、もう一方の欄を求める。
 * @returns {{ error: string } | { summary: string }}
 */
function render() {
    if (!source) {
        timestamp.input.value = nowTimestamp(nowMs, /** @type {'s' | 'ms'} */ (unit.value));
        source = timestamp;
        const result = render();
        source = null;
        return 'error' in result ? result : { summary: `${timestamp.label} ${timestamp.input.value}、${result.summary}` };
    }
    const target = other(source);
    const result = source.convert(source.input.value);
    const error = 'error' in result ? source.messages(result.error) : '';
    source.input.setCustomValidity(error);
    if (error) source.errorText.textContent = error;
    target.input.setCustomValidity('');
    target.input.value = error ? '' : /** @type {{ text: string }} */ (result).text;
    source.sync();
    target.sync();
    return error ? { error: `${source.label}: ${error}` } : { summary: `${target.label} ${target.input.value}` };
}

// ---------- 読み上げ（Modern Web Guidance: validate-input-after-interaction） ----------
// 入力中は読み上げず、値が確定したとき（change）と選択肢を変えたとき、「現在時刻」を押したときだけ伝える。
// 次にフォーカスした欄の読み上げと重ならないよう、少し待ってから入れる。

let announceTimer;
let lastAnnouncement = '';

function renderAndAnnounce() {
    const result = render();
    const message = 'error' in result ? result.error : result.summary;
    clearTimeout(announceTimer);
    status.textContent = '';
    // 同じ文が続くと読み上げない支援技術があるため、ノーブレークスペースで変える。
    const text = message === lastAnnouncement ? `${message}\u00A0` : message;
    lastAnnouncement = text;
    announceTimer = setTimeout(() => {
        status.textContent = text;
    }, 500);
}

// ---------- イベント ----------

for (const f of [timestamp, date]) {
    f.input.addEventListener('input', () => {
        source = f;
        render();
        clearTimeout(announceTimer);
    });
    f.input.addEventListener('change', renderAndAnnounce);
}
unit.addEventListener('change', renderAndAnnounce);
zone.addEventListener('change', renderAndAnnounce);
nowButton.addEventListener('click', () => {
    nowMs = Date.now();
    source = null;
    renderAndAnnounce();
});
// テキスト欄が 2 つで送信ボタンがないので、Enter で送信されることはない（確定は change で伝わる）。
form.addEventListener('submit', (event) => event.preventDefault());

render();
