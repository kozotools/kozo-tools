// Timestamp: Unix タイムスタンプと日時を相互に変換する（ES モジュール）。
// タイムスタンプの単位（秒・ミリ秒）は、整数部の桁数から見分ける（src/lib/unix-time.js の detectUnit）。
// 入力内容はこのページの中だけで扱い、送信も保存もしない。
import { LOCAL, UTC, dateTimeToTimestamp, detectUnit, nowTimestamp, timestampToDateTime } from '../lib/unix-time.js';
import { bindFieldFeedback } from './field-feedback.js';
import { bindSegmented, setSegmentLabel } from './segmented.js';
import { createAnnouncer } from './announce.js';
import './sw-register.js';

const UNIT_LABELS = { s: '秒', ms: 'ミリ秒' };

const form = document.getElementById('timestamp-form');
const unitText = document.getElementById('timestamp-unit');
const nowButton = document.getElementById('timestamp-now');
const announcer = createAnnouncer(document.getElementById('timestamp-status'));
const zone = bindSegmented(document.getElementById('timestamp-zone'), renderAndAnnounce);

/** タイムスタンプの単位。タイムスタンプの欄から見分け、日時から求めるときはこの単位で書く。 */
let unit = /** @type {'s' | 'ms'} */ ('s');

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
        errorText: document.querySelector(`#${id}-error .k-error__text`),
        sync: bindFieldFeedback(input),
        convert,
        messages,
    };
}

/** @type {Field} */
const timestamp = field(
    'timestamp-value',
    'タイムスタンプ',
    (text) => {
        const detected = detectUnit(text);
        if (detected === 'unknown') return { error: 'unit' };
        if (detected) unit = detected;
        return timestampToDateTime(text, unit, zoneOf());
    },
    (error) =>
        ({
            invalid: 'タイムスタンプは 1700000000 や -1.5 のように数字で入力してください。',
            unit: '桁が多すぎて、秒かミリ秒かを見分けられません（整数部は 14 桁まで）。',
            precision: `小数点以下は ${unit === 's' ? 9 : 6} 桁（ナノ秒）までにしてください。`,
            range: '0001〜9999 年の範囲を超えています。',
        })[error],
);
/** @type {Field} */
const date = field(
    'timestamp-date',
    '日時',
    (text) => dateTimeToTimestamp(text, unit, zoneOf()),
    (error) =>
        ({
            invalid: '日時は 2026-12-11 15:30:00 のように入力してください。',
            date: '存在しない日時です。',
            precision: '秒の小数点以下は 9 桁（ナノ秒）までにしてください。',
            range: '年は 0001〜9999 にしてください。',
        })[error],
);
const other = (f) => (f === timestamp ? date : timestamp);

// 端末のタイムゾーンの名前を選択肢に示す。
const localName = Intl.DateTimeFormat().resolvedOptions().timeZone;
if (localName) setSegmentLabel(document.querySelector('#timestamp-zone [data-value="local"]'), `この端末（${localName}）`);

// 入力元: 最後に入力した欄。null は「現在時刻」を入れた直後で、タイムゾーンを変えると、
// 同じ時刻のまま書き直す（入力した欄があれば、その文字列を新しいタイムゾーンで読み直す）。
/** @type {Field | null} */
let source = null;
/** 「現在時刻」を押した時刻（エポックからのミリ秒）。 */
let nowMs = Date.now();

/** 単位の表示（タイムスタンプの欄が空か、読めないときは出さない）。 */
function showUnit() {
    const shown = timestamp.input.value.trim() && timestamp.input.validity.valid;
    unitText.textContent = shown ? UNIT_LABELS[unit] : '';
}

/**
 * 入力元から、もう一方の欄を求める。入力元が空なら、もう一方も空にする（エラーにはしない）。
 * @returns {{ error: string } | { summary: string }}
 */
function render() {
    if (!source) {
        timestamp.input.value = nowTimestamp(nowMs, unit);
        source = timestamp;
        const result = render();
        source = null;
        return 'error' in result
            ? result
            : { summary: `${timestamp.label} ${timestamp.input.value} ${UNIT_LABELS[unit]}、${result.summary}` };
    }
    const target = other(source);
    const empty = !source.input.value.trim();
    const result = empty ? { text: '' } : source.convert(source.input.value);
    const error = 'error' in result ? source.messages(result.error) : '';
    source.input.setCustomValidity(error);
    if (error) source.errorText.textContent = error;
    target.input.setCustomValidity('');
    target.input.value = error ? '' : /** @type {{ text: string }} */ (result).text;
    source.sync();
    target.sync();
    showUnit();
    if (error) return { error: `${source.label}: ${error}` };
    if (empty) return { summary: '' };
    const suffix = target === timestamp ? ` ${UNIT_LABELS[unit]}` : '';
    return { summary: `${target.label} ${target.input.value}${suffix}` };
}

// ---------- 読み上げ（Modern Web Guidance: validate-input-after-interaction） ----------
// 入力中は読み上げず、値が確定したとき（change）と選択肢を変えたとき、「現在時刻」を押したときだけ伝える。

function renderAndAnnounce() {
    const result = render();
    announcer.later('error' in result ? result.error : result.summary);
}

// ---------- イベント ----------

for (const f of [timestamp, date]) {
    f.input.addEventListener('input', () => {
        source = f;
        render();
        announcer.cancel();
    });
    f.input.addEventListener('change', renderAndAnnounce);
}
nowButton.addEventListener('click', () => {
    nowMs = Date.now();
    source = null;
    renderAndAnnounce();
});
// テキスト欄が 2 つで送信ボタンがないので、Enter で送信されることはない（確定は change で伝わる）。
form.addEventListener('submit', (event) => event.preventDefault());

render();
