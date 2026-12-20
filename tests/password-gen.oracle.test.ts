/*
この oracle は Password の生成（`src/lib/password-gen.js` の `randomIndex`、`buildCharsets`、
`generatePassword`、`entropyBits`、`strengthLabel`）が、選んだ文字だけで、どのパスワードも同じ確率で出るように
作り、その強さを正しく示すという約束を、画面と同じ呼び方（buildCharsets → generatePassword、
Math.floor(entropyBits) → strengthLabel）の戻り値で確かめる。乱数は fill を差し替えて決まった列にする。

```ts
randomIndex(3, fill) // → fill の値 v のうち最初に 2^32 − (2^32 mod 3) 未満だったものの v mod 3（それ以上の値は引き直す）
generatePassword(buildCharsets(options), 16) // → 長さ 16、選んだ種類の文字だけ（紛らわしい 0Oo1lI は除ける）
generatePassword(sets, L) // → 引いた L 個の値の列ごとに違うパスワード：どのパスワードも同じ確率
generatePassword(sets, L, { requireEach: true }) // → 最初の候補に全種類があればそれ、なければ全体を引き直す
strengthLabel(Math.floor(entropyBits(sets, L, each))) // → log2(作りうる数) の切り捨てと、その目安（<50 弱い、50 普通、80 強い、128 とても強い）
```

「選んだ種類を 1 文字以上含める」を、各種類から 1 文字ずつ選んで残りを引き、混ぜるという作り方で満たすと、
種類の少ないパスワードが出にくくなる。数字だけ 1 文字含むパスワードは、数字を 2 文字以上含むものより
多いので、一様なら一番よく出るはずだが、その作り方ではそうならない。このツールは条件を満たすまで
パスワード全体を引き直すので、条件を満たすパスワードはどれも同じ確率で出る。

仕組みは 3 つある。偏りのない添字（32 ビットの値のうち、n の倍数で収まる範囲を超えたものを捨てる）、
文字の一覧（A–Z、a–z、0–9、ASCII の記号 32 文字のうち選んだもの、紛らわしい文字の除外）、
全体の引き直し（requireEach のとき、候補に欠けた種類があれば次の候補へ）である。

法則は 6 つ。
- 偏りのない添字：1 以上 2^32 以下のどの n と、どの値の列についても、randomIndex は 2^32 以下で最大の n の倍数
  未満の最初の値 v について v mod n を返し、それまでの値だけを使う。n がその範囲外なら RangeError。
- 選んだ文字だけ：どの設定と乱数についても、パスワードは指定した長さで、どの文字も選んだ種類の文字
  （除外のときは 0Oo1lI を除く）で、requireEach のときは選んだ種類をすべて含む。
- どれも同じ確率：一覧の大きさが k のとき、受理される L 個の値の列（k^L 通り）は、requireEach なしでは
  互いに違うパスワードになる。値の列はどれも同じ確率なので、パスワードもどれも同じ確率で出る。
- 全体の引き直し：requireEach のとき、値の列 S の候補（requireEach なしで S から作るもの）に全種類があれば
  それを返し、なければ S の続きの値だけから作ったものを返す。
- 強さ：Math.floor(entropyBits) は、作りうるパスワードの数（requireEach のときは全種類を含むものだけ）の
  log2 の切り捨てで、strengthLabel はその値に docs/tools.md の目安を当てたもの。
- 記号の一覧：parseSymbols は欄の ASCII の記号を symbols に、それ以外の文字を invalid に、重複なしで返す。
根拠は docs/tools.md の `src/lib/password-gen.js` の節と、password-gen.js の JSDoc と冒頭の注記。

oracle は種類の組み合わせ、使う記号の一覧、紛らわしい文字の除外、長さ、requireEach、乱数の値の列、記号の欄の
内容を生成する。モデルは docs/tools.md の文字の一覧と、1 文字ずつ伸ばして数える数え方（包除原理は使わない）から
答えを出し、generatePassword が一覧のどの位置にどの文字を置くかには頼らない。

この oracle が確かめないこと：crypto.getRandomValues そのものの質（既定の fill。Playwright のテストが
それだけを使うことを確かめる）。「どれも同じ確率」は全部を数えられる小さな一覧（記号 1〜4 文字、長さ 4〜5）
だけで確かめる。parseSymbols が返す並び順（決めていない）。

gap check で残る変更（2026-12-08、全 1 件）：作れるパスワードが 0 個の設定（各種類を含めるのに長さが種類の数
より短い）での entropyBits の値（`count > 0n` と `>= 0n`）。画面はその前に止めるので起きず、0 と -Infinity の
どちらを返すべきかは決めていない（法則「strength」の limits）。既定の fill（crypto.getRandomValues）の
2 件は owner がいない（Playwright が確かめる）。
*/
import fc from 'fast-check';
import { differs, oracleProperty, pass, violation } from '@tanstack/oracles';
import type { Verdict } from '@tanstack/oracles';
import { buildCharsets, countPasswords, entropyBits, generatePassword, parseSymbols, randomIndex, strengthLabel } from '../src/lib/password-gen.js';

// ---- 文字の一覧（docs/tools.md：A–Z, a–z, 0–9 and the 32 ASCII symbols / "Exclude ambiguous" removes 0Oo1lI from letters and digits only） ----

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String.fromCharCode(from + i));
const KINDS = {
  upper: range(0x41, 0x5a),
  lower: range(0x61, 0x7a),
  digits: range(0x30, 0x39),
  // ASCII の表示できる文字（! から ~）のうち、英数字でないもの。
  symbols: range(0x21, 0x7e).filter((c) => !/[A-Za-z0-9]/.test(c)),
} as const;
type Kind = keyof typeof KINDS;
const AMBIGUOUS = ['0', 'O', 'o', '1', 'l', 'I'];

type Options = { kinds: Kind[]; symbols: string[]; excludeAmbiguous: boolean; length: number; requireEach: boolean };

/** 選んだ設定で使う文字を、種類ごとに（モデル）。 */
function expectedKinds(o: Options): string[][] {
  return (['upper', 'lower', 'digits', 'symbols'] as const)
    .filter((kind) => o.kinds.includes(kind))
    .map((kind) => (kind === 'symbols' ? [...new Set(o.symbols)] : KINDS[kind].filter((c) => !(o.excludeAmbiguous && AMBIGUOUS.includes(c)))))
    .filter((set) => set.length > 0);
}

const productionSets = (o: Options): string[][] =>
  buildCharsets({
    upper: o.kinds.includes('upper'),
    lower: o.kinds.includes('lower'),
    digits: o.kinds.includes('digits'),
    symbols: o.kinds.includes('symbols') ? o.symbols.join('') : null,
    excludeAmbiguous: o.excludeAmbiguous,
  });

// ---- 乱数の列 ---------------------------------------------------------------

/** 決まった値を順に返し、尽きたら種から作る擬似乱数（mulberry32）を返す fill。引いた回数を数える。 */
function streamFill(values: ReadonlyArray<number>, seed: number, limit = 100_000) {
  let index = 0;
  let state = seed >>> 0;
  const fill = (array: Uint32Array) => {
    if (index >= limit) throw new Error('the random stream ran out');
    let value: number;
    if (index < values.length) value = values[index];
    else {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      value = (t ^ (t >>> 14)) >>> 0;
    }
    array[0] = value;
    index += 1;
  };
  return { fill, draws: () => index };
}

const SYMBOL = fc.constantFrom(...KINDS.symbols);
const optionsArb = (lengths: fc.Arbitrary<number>): fc.Arbitrary<Options> =>
  fc.record({
    kinds: fc.subarray(['upper', 'lower', 'digits', 'symbols'] as Kind[], { minLength: 1 }),
    symbols: fc.array(SYMBOL, { minLength: 1, maxLength: 40 }),
    excludeAmbiguous: fc.boolean(),
    length: lengths,
    requireEach: fc.boolean(),
  });

// ---- 法則 1：偏りのない添字 -------------------------------------------------

type IndexHistory = { n: number; values: number[] };
const UINT32 = fc.integer({ min: 0, max: 2 ** 32 - 1 });
const TWO_32 = 2 ** 32;

oracleProperty({
  id: 'password-gen/random-index',
  law: {
    statement:
      '1 以上 2^32 以下のどの整数 n と、どの 32 ビットの値の列についても、randomIndex(n, fill) は、2^32 以下で最大の n の倍数より小さい最初の値 v について v mod n を返し、fill をその値までしか呼ばない。n がそれ以外の値なら RangeError を投げる。',
    authority:
      'docs/tools.md「src/lib/password-gen.js」の節（Characters are picked by rejection sampling (randomIndex): 32-bit values at or above the largest multiple of n are redrawn, so there is no modulo bias）と、randomIndex の JSDoc（n は 1 以上 2^32 以下）。',
    limits: '値の列が尽きたら、それ以上引かないように fill が例外を投げる（無限に引き直すことはない列だけを試す）。',
  },
  histories: {
    arbitrary: fc.record({
      n: fc.oneof(fc.integer({ min: 1, max: 200 }), fc.integer({ min: 1, max: TWO_32 }), fc.constantFrom(1, 3, 62, 94, 2 ** 31, 2 ** 31 + 1, TWO_32 - 1, TWO_32, 0, -1, TWO_32 + 1, 1.5)),
      values: fc.array(fc.oneof(UINT32, fc.integer({ min: TWO_32 - 300, max: TWO_32 - 1 })), { minLength: 1, maxLength: 6 }),
    }),
    runs: 300,
    fixedSeeds: [1],
    states: ['redrawn', 'largest kept value', 'invalid n'],
    constructed: [
      { name: 'just above the multiple', enters: ['redrawn'], build: (g): IndexHistory => ({ n: 3, values: [TWO_32 - 1, ...g.values.slice(0, 5)] }) },
      { name: 'just below the multiple', enters: ['largest kept value'], build: (g): IndexHistory => ({ n: 3, values: [TWO_32 - 2, ...g.values.slice(0, 5)] }) },
      { name: 'zero', enters: ['invalid n'], build: (g): IndexHistory => ({ ...g, n: 0 }) },
    ],
  },
  model: ({ n, values }) => {
    if (!Number.isInteger(n) || n < 1 || n > TWO_32) return { kind: 'RangeError' as const };
    const multiple = Math.floor(TWO_32 / n) * n;
    const at = values.findIndex((v) => v < multiple);
    if (at === -1) return { kind: 'ran out' as const };
    return { kind: 'index' as const, index: values[at] % n, draws: at + 1, largestKept: values[at] === multiple - 1 };
  },
  reached: (_h, _trace, expected) => {
    const states: string[] = [];
    if (expected.kind === 'RangeError') states.push('invalid n');
    if (expected.kind === 'index' && expected.draws > 1) states.push('redrawn');
    if (expected.kind === 'index' && expected.largestKept) states.push('largest kept value');
    return states;
  },
  driver: ({ n, values }, observe) => {
    const stream = streamFill(values, 0, values.length);
    try {
      observe('result', { kind: 'index', index: randomIndex(n, stream.fill), draws: stream.draws() });
    } catch (error) {
      const message = String((error as Error).message);
      observe('result', { kind: message === 'the random stream ran out' ? 'ran out' : (error as Error).name });
    }
  },
  check: (_h, observations, expected): Verdict => {
    const owed = expected.kind === 'index' ? { kind: 'index', index: expected.index, draws: expected.draws } : { kind: expected.kind };
    return differs('result', 'random index', observations.find((o) => o.checkpoint === 'result')?.value, owed) ?? pass;
  },
  calibrations: [
    {
      name: 'plain modulo',
      law: 'random index',
      history: { constructed: 'just above the multiple' },
      driver: ({ n, values }, observe) => observe('result', { kind: 'index', index: values[0] % n, draws: 1 }),
    },
  ],
  owns: ['src/lib/password-gen.js#randomIndex'],
});

// ---- 法則 2：選んだ文字だけ -------------------------------------------------

type GenHistory = { options: Options; seed: number };

oracleProperty({
  id: 'password-gen/selected-characters',
  law: {
    statement:
      '選んだ種類（1 つ以上）、使う記号の一覧、紛らわしい文字の除外、4〜128 の長さ、requireEach のどの組み合わせと、どの乱数についても、generatePassword(buildCharsets(…), length, { requireEach }) は指定した長さで、どの文字も選んだ種類の文字（除外のときは英数字から 0Oo1lI を除く、記号は一覧にあるものだけ）で、requireEach のときは選んだ種類をすべて 1 文字以上含む。',
    authority:
      'docs/tools.md「src/lib/password-gen.js」の節（Kinds: A–Z, a–z, 0–9 and the 32 ASCII symbols. The symbol list is editable / "Exclude ambiguous" removes 0Oo1lI from letters and digits only / "Each selected kind at least once"）と、src/scripts/password.js の長さの範囲（4–128）。',
    limits: '記号の一覧に ASCII の記号以外が入った設定は画面が受け付けないので試さない。',
  },
  histories: {
    arbitrary: fc.record({ options: optionsArb(fc.integer({ min: 4, max: 128 })), seed: UINT32 }),
    runs: 150,
    fixedSeeds: [1],
    states: ['each kind required', 'ambiguous excluded', 'all four kinds'],
    constructed: [
      { name: 'four kinds, each required', enters: ['each kind required', 'all four kinds'], build: (g): GenHistory => ({ ...g, options: { ...g.options, kinds: ['upper', 'lower', 'digits', 'symbols'], requireEach: true, length: 4 } }) },
      { name: 'digits without ambiguous', enters: ['ambiguous excluded'], build: (g): GenHistory => ({ ...g, options: { ...g.options, kinds: ['digits'], excludeAmbiguous: true, length: 128 } }) },
    ],
  },
  model: ({ options }) => expectedKinds(options),
  reached: ({ options }) => {
    const states: string[] = [];
    if (options.requireEach) states.push('each kind required');
    if (options.excludeAmbiguous && options.kinds.some((k) => k !== 'symbols')) states.push('ambiguous excluded');
    if (options.kinds.length === 4) states.push('all four kinds');
    return states;
  },
  driver: ({ options, seed }, observe) => {
    try {
      const stream = streamFill([], seed);
      observe('password', generatePassword(productionSets(options), options.length, { requireEach: options.requireEach, fill: stream.fill }));
    } catch (error) {
      observe('password', { error: String(error) });
    }
  },
  check: ({ options }, observations, kinds): Verdict => {
    const password = observations.find((o) => o.checkpoint === 'password')?.value;
    if (typeof password !== 'string') return violation('password', 'no password was generated', 'selected characters', { actual: password, expected: 'a string' });
    const chars = [...password];
    if (chars.length !== options.length) return violation('password', 'the password has the wrong length', 'selected characters', { actual: chars.length, expected: options.length });
    const allowed = new Set(kinds.flat());
    const stray = chars.filter((c) => !allowed.has(c));
    if (stray.length) return violation('password', 'the password holds characters that were not selected', 'selected characters', { actual: stray, expected: [...allowed].join('') });
    if (options.requireEach) {
      const missing = kinds.filter((set) => !chars.some((c) => set.includes(c)));
      if (missing.length) return violation('password', 'a selected kind is missing', 'selected characters', { actual: password, expected: `one of ${missing.map((m) => m.join('')).join(' / ')}` });
    }
    return pass;
  },
  calibrations: [
    {
      name: 'ambiguous characters kept',
      law: 'selected characters',
      history: { constructed: 'digits without ambiguous' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'password' ? { ...o, value: `0${String(o.value).slice(1)}` } : o)),
    },
  ],
  owns: ['src/lib/password-gen.js#buildCharsets', 'src/lib/password-gen.js#generatePassword'],
});

// ---- 法則 3：どれも同じ確率 -------------------------------------------------

// 小さな一覧（記号だけ、1〜4 文字）と長さ 4〜5 で、受理される値の列を全部試す（最大 4^5 = 1024 通り）。
type SmallHistory = { symbols: string[]; length: number };

/** 列の番号 i を、k 進数の L 桁（各桁が 0〜k-1 の値）にする。どれも randomIndex(k) で受理される。 */
const digitsOf = (i: number, k: number, length: number) => Array.from({ length }, (_, d) => Math.floor(i / k ** d) % k);

oracleProperty({
  id: 'password-gen/uniform',
  law: {
    statement:
      '一覧の大きさが k のどの文字の選び方と長さ L についても、受理される L 個の値の列（各値が 0〜k-1 の k^L 通り）を requireEach なしで generatePassword に与えると、すべて違うパスワードになる。値の列はどれも同じ確率なので、一覧の文字でできる長さ L のパスワードはどれも同じ確率で出る。',
    authority: 'docs/tools.md「src/lib/password-gen.js」の節（every valid password is equally likely）と、password-gen.js の冒頭の注記（条件を満たすパスワードのどれもが同じ確率で出る）。',
    limits: '全部を数えるので、記号だけの 1〜4 文字の一覧と長さ 4〜5 に限る。大きな一覧では法則「selected characters」が文字の範囲を確かめる。',
  },
  histories: {
    arbitrary: fc.record({ symbols: fc.array(SYMBOL, { minLength: 1, maxLength: 4 }), length: fc.integer({ min: 4, max: 5 }) }),
    runs: 30,
    fixedSeeds: [1],
    states: ['two or more characters'],
    constructed: [{ name: 'three symbols', enters: ['two or more characters'], build: (g): SmallHistory => ({ ...g, symbols: ['!', '#', '%'] }) }],
  },
  model: ({ symbols, length }) => new Set(symbols).size ** length,
  reached: ({ symbols }) => (new Set(symbols).size > 1 ? ['two or more characters'] : []),
  driver: ({ symbols, length }, observe) => {
    const options: Options = { kinds: ['symbols'], symbols, excludeAmbiguous: false, length, requireEach: false };
    const sets = productionSets(options);
    const k = new Set(symbols).size;
    const outputs = new Set<string>();
    try {
      for (let i = 0; i < k ** length; i += 1) {
        outputs.add(generatePassword(sets, length, { fill: streamFill(digitsOf(i, k, length), 0, length).fill }));
      }
      observe('distinct', outputs.size);
    } catch (error) {
      observe('distinct', { error: String(error) });
    }
  },
  check: (_h, observations, sequences): Verdict =>
    differs('distinct', 'equally likely', observations.find((o) => o.checkpoint === 'distinct')?.value, sequences, 'two value sequences gave the same password') ?? pass,
  calibrations: [
    {
      name: 'one character never chosen',
      law: 'equally likely',
      history: { constructed: 'three symbols' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'distinct' ? { ...o, value: 2 ** 5 } : o)),
    },
  ],
  owns: ['src/lib/password-gen.js#generatePassword', 'src/lib/password-gen.js#randomIndex'],
});

// ---- 法則 4：全体の引き直し -------------------------------------------------

type RedrawHistory = { options: Options; first: number[]; seed: number };

oracleProperty({
  id: 'password-gen/redraw-whole',
  law: {
    statement:
      'requireEach のどの設定と、最初の候補になる L 個の受理される値の列 S、その続きの乱数 T についても、S·T から作るパスワードは、S から requireEach なしで作る候補が選んだ種類をすべて含むならその候補、含まないなら T だけから作るパスワードと同じである。requireEach を省いたときは false と同じである。',
    authority: 'docs/tools.md「src/lib/password-gen.js」の節（"Each selected kind at least once" redraws the whole password until it holds every kind）と、generatePassword の JSDoc（requireEach?）。',
    limits: 'S の値は一覧の大きさ未満（どれも受理される）に限る。',
  },
  histories: {
    arbitrary: fc.record({
      options: optionsArb(fc.integer({ min: 4, max: 12 })),
      first: fc.array(fc.nat(), { minLength: 12, maxLength: 12 }),
      seed: UINT32,
    }),
    runs: 150,
    fixedSeeds: [1],
    states: ['first candidate kept', 'first candidate redrawn'],
    constructed: [
      { name: 'one kind', enters: ['first candidate kept'], build: (g): RedrawHistory => ({ ...g, options: { ...g.options, kinds: ['lower'] } }) },
      { name: 'one repeated value', enters: ['first candidate redrawn'], build: (g): RedrawHistory => ({ ...g, options: { ...g.options, kinds: ['upper', 'digits'] }, first: g.first.map(() => 0) }) },
    ],
  },
  resolve: (h: RedrawHistory) => {
    const k = expectedKinds(h.options).flat().length;
    const options = { ...h.options, requireEach: true };
    return { options, first: h.first.slice(0, options.length).map((v) => v % k), seed: h.seed };
  },
  model: ({ options }) => expectedKinds(options),
  reached: (_plan, trace, kinds) => {
    const candidate = trace.find((o) => o.checkpoint === 'runs')?.value as { candidate: string } | undefined;
    if (typeof candidate?.candidate !== 'string') return [];
    const complete = kinds.every((set) => [...candidate.candidate].some((c) => set.includes(c)));
    return [complete ? 'first candidate kept' : 'first candidate redrawn'];
  },
  driver: ({ options, first, seed }, observe) => {
    const sets = productionSets(options);
    try {
      const candidate = generatePassword(sets, options.length, { requireEach: false, fill: streamFill(first, seed).fill });
      // requireEach を省いたときは false と同じ（JSDoc の requireEach?）。
      const omitted = generatePassword(sets, options.length, { fill: streamFill(first, seed).fill });
      const whole = generatePassword(sets, options.length, { requireEach: true, fill: streamFill(first, seed).fill });
      // T だけ：S を飛ばした同じ続き。streamFill は値の列が尽きてから種の乱数を返すので、空の列で同じ続きになる。
      const restOnly = generatePassword(sets, options.length, { requireEach: true, fill: streamFill([], seed).fill });
      observe('runs', { candidate, omitted, whole, restOnly });
    } catch (error) {
      observe('runs', { error: String(error) });
    }
  },
  check: (_plan, observations, kinds): Verdict => {
    const runs = observations.find((o) => o.checkpoint === 'runs')?.value as { candidate?: string; omitted?: string; whole?: string; restOnly?: string; error?: string };
    if (runs.error !== undefined) return violation('runs', 'generation failed', 'redraw whole', { actual: runs.error, expected: 'four passwords' });
    const omitted = differs('runs', 'redraw whole', runs.omitted, runs.candidate, 'leaving out requireEach is not the same as false');
    if (omitted) return omitted;
    const complete = kinds.every((set) => [...runs.candidate!].some((c) => set.includes(c)));
    return differs('runs', 'redraw whole', runs.whole, complete ? runs.candidate : runs.restOnly, complete ? 'a complete first candidate was not kept' : 'an incomplete first candidate was not redrawn as a whole') ?? pass;
  },
  calibrations: [
    {
      name: 'patch the missing kind into the candidate',
      law: 'redraw whole',
      history: { constructed: 'one repeated value' },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== 'runs') return o;
          const runs = o.value as { candidate: string; whole: string; restOnly: string };
          return { ...o, value: { ...runs, whole: `${runs.candidate.slice(0, -1)}7` } };
        }),
    },
  ],
  owns: ['src/lib/password-gen.js#generatePassword'],
});

// ---- 法則 5：強さ -------------------------------------------------------------

/**
 * 作りうるパスワードの数（モデル）。1 文字ずつ伸ばしながら、それまでに現れた種類の組み合わせごとに数える
 * （requireEach のときは全種類が現れたものだけ）。包除原理は使わない。
 */
function countPossible(kinds: string[][], length: number, requireEach: boolean): bigint {
  const full = (1 << kinds.length) - 1;
  let byMask = new Map<number, bigint>([[0, 1n]]);
  for (let step = 0; step < length; step += 1) {
    const next = new Map<number, bigint>();
    for (const [mask, count] of byMask) {
      kinds.forEach((set, i) => {
        const to = mask | (1 << i);
        next.set(to, (next.get(to) ?? 0n) + count * BigInt(set.length));
      });
    }
    byMask = next;
  }
  if (requireEach) return byMask.get(full) ?? 0n;
  return [...byMask.values()].reduce((sum, count) => sum + count, 0n);
}

/** 正の整数の log2 の切り捨て（2 進数の桁数 − 1。浮動小数点を使わない）。 */
const floorLog2 = (count: bigint) => (count > 0n ? count.toString(2).length - 1 : 0);

/** docs/tools.md の目安：<50 弱い、50 普通、80 強い、128 とても強い。 */
const labelOf = (bits: number) => (bits >= 128 ? 'とても強い' : bits >= 80 ? '強い' : bits >= 50 ? '普通' : '弱い');

const BOUNDARY_BITS = [49, 50, 79, 80, 127, 128];
type StrengthHistory = Options;
/** 記号 k 文字（k は 2 の累乗）と長さ L で、ちょうど L × log2(k) ビットになる設定。 */
const exactBits = (g: Options, k: number, length: number): StrengthHistory => ({ ...g, kinds: ['symbols'], symbols: KINDS.symbols.slice(0, k), requireEach: false, length });

oracleProperty({
  id: 'password-gen/strength',
  law: {
    statement:
      '選んだ種類、使う記号、紛らわしい文字の除外、4〜128 の長さ、requireEach のどの組み合わせについても、Math.floor(entropyBits(sets, length, requireEach)) は、作りうるパスワード（requireEach のときは選んだ種類をすべて含むものだけ）の数の log2 を切り捨てた値で、strengthLabel はその値が 128 以上なら「とても強い」、80 以上なら「強い」、50 以上なら「普通」、それ以外は「弱い」を返す。',
    authority:
      'docs/tools.md「src/lib/password-gen.js」の節（Strength is the exact entropy log2(number of possible passwords) (inclusion-exclusion with BigInt for "each kind"), floored. Labels: <50 弱い, 50 普通, 80 強い, 128 とても強い）。',
    limits:
      '作れるパスワードが 0 個の設定（requireEach で長さが種類の数より短い）での entropyBits の値は決めていない（画面はその前に止め、長さ 4 以上・種類 4 つ以下では起きない）。数は BigInt で正確に数え、切り捨ては 2 進数の桁数で求める。',
  },
  histories: {
    arbitrary: optionsArb(fc.integer({ min: 4, max: 128 })),
    runs: 200,
    fixedSeeds: [1],
    states: ['each kind counted', 'kinds of different sizes counted', 'just below a power of two', ...BOUNDARY_BITS.map((b) => `exactly ${b} bits`)],
    constructed: [
      {
        name: 'digits and two symbols, each required',
        enters: ['each kind counted', 'kinds of different sizes counted'],
        build: (g): StrengthHistory => ({ ...g, kinds: ['digits', 'symbols'], symbols: ['!', '?'], excludeAmbiguous: true, requireEach: true, length: 4 }),
      },
      // 数字 8 文字（紛らわしい文字を除く）と記号 8 文字で長さ 48、各種類を含む：2^192 より、どちらかが欠ける
      // 2 × 8^48 = 2^145 だけ少ない。log2 は 192 にとても近いが 192 より小さいので、切り捨てると 191。
      {
        name: 'just below 2^192',
        enters: ['each kind counted', 'just below a power of two'],
        build: (g): StrengthHistory => ({ ...g, kinds: ['digits', 'symbols'], symbols: KINDS.symbols.slice(0, 8), excludeAmbiguous: true, requireEach: true, length: 48 }),
      },
      // 2^49 = 2 文字で長さ 49、2^50 = 32 文字で長さ 10、2^79 = 2 文字で長さ 79、2^80 = 16 文字で長さ 20、
      // 2^127 = 2 文字で長さ 127、2^128 = 16 文字で長さ 32。
      { name: '49 bits', enters: ['exactly 49 bits'], build: (g): StrengthHistory => exactBits(g, 2, 49) },
      { name: '50 bits', enters: ['exactly 50 bits'], build: (g): StrengthHistory => exactBits(g, 32, 10) },
      { name: '79 bits', enters: ['exactly 79 bits'], build: (g): StrengthHistory => exactBits(g, 2, 79) },
      { name: '80 bits', enters: ['exactly 80 bits'], build: (g): StrengthHistory => exactBits(g, 16, 20) },
      { name: '127 bits', enters: ['exactly 127 bits'], build: (g): StrengthHistory => exactBits(g, 2, 127) },
      { name: '128 bits', enters: ['exactly 128 bits'], build: (g): StrengthHistory => exactBits(g, 16, 32) },
    ],
  },
  model: (options) => {
    const kinds = expectedKinds(options);
    const count = countPossible(kinds, options.length, options.requireEach);
    const bits = floorLog2(count);
    const next = 1n << BigInt(bits + 1);
    // count / 2^bits（1 以上 2 未満）。entropyBits の小数部分は log2 of this になるはず。
    const scale = 60n;
    const mantissa = Number((count << scale) >> BigInt(bits)) / 2 ** 60;
    return { count: String(count), bits, label: labelOf(bits), mantissa, exactPower: count === 1n << BigInt(bits), nearNext: count > 0n && next - count <= next >> 40n };
  },
  reached: (options, _trace, expected) => {
    const states: string[] = [];
    const kinds = expectedKinds(options);
    if (options.requireEach && kinds.length > 1) states.push('each kind counted');
    if (options.requireEach && new Set(kinds.map((set) => set.length)).size > 1) states.push('kinds of different sizes counted');
    if (expected.exactPower && BOUNDARY_BITS.includes(expected.bits)) states.push(`exactly ${expected.bits} bits`);
    if (expected.nearNext) states.push('just below a power of two');
    return states;
  },
  driver: (options, observe) => {
    try {
      const sets = productionSets(options);
      // 画面と同じ呼び方。requireEach なしのときは、引数を省いた呼び方（既定値）も同じ答えになるはず。
      const entropy = entropyBits(sets, options.length, options.requireEach);
      const bits = Math.floor(entropy);
      const defaults = options.requireEach ? null : { entropy: entropyBits(sets, options.length), count: String(countPasswords(sets, options.length)) };
      observe('strength', { bits, label: strengthLabel(bits), entropy, count: String(countPasswords(sets, options.length, options.requireEach)), defaults });
    } catch (error) {
      observe('strength', { error: String(error) });
    }
  },
  check: (_options, observations, expected): Verdict => {
    const shown = observations.find((o) => o.checkpoint === 'strength')?.value as
      | { bits: number; label: string; entropy: number; count: string; defaults: { entropy: number; count: string } | null; error?: string }
      | undefined;
    if (!shown || shown.error !== undefined) return violation('strength', 'the strength could not be computed', 'strength', { actual: shown, expected });
    const owed = differs('strength', 'strength', { bits: shown.bits, label: shown.label, count: shown.count }, { bits: expected.bits, label: expected.label, count: expected.count });
    if (owed) return owed;
    // 小数部分：2^(entropy − bits) は count / 2^bits と相対 1e-12 以内で一致する。
    const fraction = 2 ** (shown.entropy - shown.bits);
    if (!(Math.abs(fraction - expected.mantissa) <= expected.mantissa * 1e-12)) {
      return violation('strength', 'the entropy is not log2 of the number of passwords', 'strength', { actual: shown.entropy, expected: `${expected.bits} + log2(${expected.mantissa})` });
    }
    if (shown.defaults) {
      return differs('strength', 'strength', shown.defaults, { entropy: shown.entropy, count: shown.count }, 'leaving out requireEach is not the same as false') ?? pass;
    }
    return pass;
  },
  calibrations: [
    {
      name: 'counts strings that miss a kind',
      law: 'strength',
      history: { constructed: 'digits and two symbols, each required' },
      corrupt: (trace, options) =>
        trace.map((o) => {
          if (o.checkpoint !== 'strength') return o;
          const count = countPossible(expectedKinds(options), options.length, false);
          const bits = floorLog2(count);
          return { ...o, value: { ...(o.value as object), bits, label: labelOf(bits), count: String(count) } };
        }),
    },
    {
      name: 'label boundary exclusive',
      law: 'strength',
      history: { constructed: '80 bits' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'strength' ? { ...o, value: { ...(o.value as object), label: '普通' } } : o)),
    },
  ],
  owns: ['src/lib/password-gen.js#entropyBits', 'src/lib/password-gen.js#countPasswords', 'src/lib/password-gen.js#log2BigInt', 'src/lib/password-gen.js#strengthLabel'],
});

// ---- 法則 6：記号の一覧 -----------------------------------------------------

// 記号の欄に入りうる文字：ASCII の記号、英数字、空白、全角の記号、見えない文字、サロゲートペア。
const SYMBOL_FIELD_CHAR = fc.oneof(SYMBOL, SYMBOL, fc.constantFrom('a', 'Z', '5', ' ', '\t', '！', '　', '​', 'é', 'é', '\u{1F600}', '¥'));

oracleProperty({
  id: 'password-gen/symbol-list',
  law: {
    statement:
      '記号の欄のどの内容についても、parseSymbols は、欄にある ASCII の記号（英数字以外の ! から ~ の 32 文字）を重複なしで symbols に、それ以外の文字（コードポイント単位）を重複なしで invalid に返す。',
    authority: 'docs/tools.md「src/lib/password-gen.js」の節（The symbol list is editable (ASCII symbols only)）と、parseSymbols の JSDoc（重複は 1 つにまとめる、ASCII の記号以外の文字があれば invalid にその文字を入れて返す）。',
    limits: '並び順は決めていないので、symbols と invalid は集合として比べる。',
  },
  histories: {
    arbitrary: fc.array(SYMBOL_FIELD_CHAR, { maxLength: 12 }),
    runs: 200,
    fixedSeeds: [1],
    states: ['invalid characters', 'repeated symbol', 'surrogate pair'],
    constructed: [
      { name: 'repeats and an emoji', enters: ['invalid characters', 'repeated symbol', 'surrogate pair'], build: (g): string[] => ['!', '\u{1F600}', '!', ...g.slice(0, 9)] },
    ],
  },
  model: (chars) => {
    const text = chars.join('');
    const all = [...new Set(text)];
    return { symbols: all.filter((c) => KINDS.symbols.includes(c)).sort(), invalid: all.filter((c) => !KINDS.symbols.includes(c)).sort() };
  },
  reached: (chars, _trace, expected) => {
    const states: string[] = [];
    if (expected.invalid.length) states.push('invalid characters');
    const symbols = chars.filter((c) => KINDS.symbols.includes(c));
    if (new Set(symbols).size < symbols.length) states.push('repeated symbol');
    if (chars.some((c) => c.length === 2 && [...c].length === 1)) states.push('surrogate pair');
    return states;
  },
  driver: (chars, observe) => {
    try {
      const { symbols, invalid } = parseSymbols(chars.join(''));
      observe('parsed', { symbols: [...symbols].sort(), invalid: [...invalid].sort(), symbolCount: symbols.length, invalidCount: invalid.length });
    } catch (error) {
      observe('parsed', { error: String(error) });
    }
  },
  check: (_chars, observations, expected): Verdict =>
    differs(
      'parsed',
      'symbol list',
      observations.find((o) => o.checkpoint === 'parsed')?.value,
      { ...expected, symbolCount: expected.symbols.length, invalidCount: expected.invalid.length },
    ) ?? pass,
  calibrations: [
    {
      name: 'surrogate halves reported',
      law: 'symbol list',
      history: { constructed: 'repeats and an emoji' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'parsed' ? { ...o, value: { ...(o.value as object), invalid: ['\uD83D', '\uDE00'], invalidCount: 2 } } : o)),
    },
  ],
  owns: ['src/lib/password-gen.js#parseSymbols'],
});

// ---- 法則 7：種類ごとの文字の一覧 -------------------------------------------

type CharsetHistory = { options: Pick<Options, 'kinds' | 'symbols' | 'excludeAmbiguous'>; extra: string[] };

oracleProperty({
  id: 'password-gen/charsets',
  law: {
    statement:
      '種類の選び方（0 個以上）、記号の欄の内容（ASCII の記号以外が混ざっていても）、紛らわしい文字の除外のどの組み合わせについても、buildCharsets は、選んだ種類ごとに使う文字（英数字は除外のとき 0Oo1lI を除く、記号は欄にある ASCII の記号を重複なしで）を、大文字・小文字・数字・記号の順に返し、文字が 1 つもない種類は含めない。',
    authority: 'buildCharsets の JSDoc（種類ごとの文字の配列、空になった種類は含めない、symbols が null や空文字列なら記号を使わない）と、docs/tools.md「src/lib/password-gen.js」の節（Kinds / "Exclude ambiguous" removes 0Oo1lI from letters and digits only）。',
    limits: '種類の中の文字の並び順は決めていないので、種類ごとに集合として比べる。',
  },
  histories: {
    arbitrary: fc.record({
      options: fc.record({
        kinds: fc.subarray(['upper', 'lower', 'digits', 'symbols'] as Kind[]),
        symbols: fc.array(SYMBOL, { maxLength: 40 }),
        excludeAmbiguous: fc.boolean(),
      }),
      extra: fc.array(SYMBOL_FIELD_CHAR, { maxLength: 4 }),
    }),
    runs: 200,
    fixedSeeds: [1],
    states: ['symbol field without symbols', 'no kind'],
    constructed: [
      { name: 'only invalid characters', enters: ['symbol field without symbols'], build: (g): CharsetHistory => ({ options: { ...g.options, kinds: ['digits', 'symbols'], symbols: [] }, extra: ['a', '　'] }) },
      { name: 'nothing selected', enters: ['no kind'], build: (g): CharsetHistory => ({ ...g, options: { ...g.options, kinds: [] } }) },
    ],
  },
  model: ({ options, extra }) => {
    const symbols = [...new Set([...options.symbols, ...extra].join(''))].filter((c) => KINDS.symbols.includes(c));
    return expectedKinds({ ...options, symbols, length: 16, requireEach: false }).map((set) => [...set].sort());
  },
  reached: ({ options, extra }) => {
    const states: string[] = [];
    if (options.kinds.includes('symbols') && ![...options.symbols, ...extra].some((c) => KINDS.symbols.includes(c))) states.push('symbol field without symbols');
    if (!options.kinds.length) states.push('no kind');
    return states;
  },
  driver: ({ options, extra }, observe) => {
    try {
      const sets = buildCharsets({
        upper: options.kinds.includes('upper'),
        lower: options.kinds.includes('lower'),
        digits: options.kinds.includes('digits'),
        symbols: options.kinds.includes('symbols') ? [...options.symbols, ...extra].join('') : null,
        excludeAmbiguous: options.excludeAmbiguous,
      });
      observe('sets', sets.map((set) => [...set].sort()));
    } catch (error) {
      observe('sets', { error: String(error) });
    }
  },
  check: (_h, observations, kinds): Verdict => differs('sets', 'charsets', observations.find((o) => o.checkpoint === 'sets')?.value, kinds) ?? pass,
  calibrations: [
    {
      name: 'empty kind kept',
      law: 'charsets',
      history: { constructed: 'only invalid characters' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'sets' ? { ...o, value: [...(o.value as string[][]), []] } : o)),
    },
  ],
  owns: ['src/lib/password-gen.js#buildCharsets'],
});

// ---- 法則 8：作れない設定 ---------------------------------------------------

type ImpossibleHistory = { kinds: number; length: number; requireEach: boolean };

oracleProperty({
  id: 'password-gen/impossible-settings',
  law: {
    statement:
      '種類の数（0〜4）、長さ（整数でない値や 0 以下を含む）、requireEach のどの組み合わせについても、generatePassword は、長さが 1 以上の整数でないとき、種類が 1 つもないとき、requireEach で長さが種類の数より短いときに RangeError を投げ、それ以外のときは指定した長さのパスワードを返す。',
    authority: 'tests/unit/password-gen.test.mjs（generatePassword([], 8) / generatePassword([[\'a\']], 0) / requireEach で 3 種類・長さ 2 が RangeError）と、generatePassword の JSDoc（length、requireEach）。',
    limits: '画面は長さを 4〜128 に、種類を 1 つ以上に限るので、この法則の多くは画面からは起きない（モジュールとしての約束）。',
  },
  histories: {
    arbitrary: fc.record({
      kinds: fc.integer({ min: 0, max: 4 }),
      length: fc.oneof(fc.integer({ min: -1, max: 6 }), fc.constantFrom(0.5, 1.5, 3.5, Number.NaN, Number.POSITIVE_INFINITY)),
      requireEach: fc.boolean(),
    }),
    runs: 200,
    fixedSeeds: [1],
    states: ['length 1', 'non-integer length', 'no kind', 'length equals kinds'],
    constructed: [
      { name: 'one character', enters: ['length 1'], build: (g): ImpossibleHistory => ({ ...g, kinds: 1, length: 1 }) },
      { name: 'one and a half', enters: ['non-integer length'], build: (g): ImpossibleHistory => ({ ...g, kinds: 2, length: 1.5 }) },
      { name: 'no kind', enters: ['no kind'], build: (g): ImpossibleHistory => ({ ...g, kinds: 0, length: 4 }) },
      { name: 'three kinds, length three', enters: ['length equals kinds'], build: (g): ImpossibleHistory => ({ kinds: 3, length: 3, requireEach: true }) },
    ],
  },
  model: ({ kinds, length, requireEach }) => {
    if (!Number.isInteger(length) || length < 1 || kinds === 0 || (requireEach && length < kinds)) return { error: 'RangeError' };
    return { length };
  },
  reached: ({ kinds, length, requireEach }) => {
    const states: string[] = [];
    if (length === 1) states.push('length 1');
    if (!Number.isInteger(length) && length > 1) states.push('non-integer length');
    if (kinds === 0) states.push('no kind');
    if (requireEach && length === kinds) states.push('length equals kinds');
    return states;
  },
  driver: ({ kinds, length, requireEach }, observe) => {
    const sets = [['A'], ['b'], ['3'], ['!']].slice(0, kinds);
    try {
      observe('result', { length: [...generatePassword(sets, length, { requireEach, fill: streamFill([], 7).fill })].length });
    } catch (error) {
      observe('result', { error: (error as Error).name });
    }
  },
  check: (_h, observations, expected): Verdict => differs('result', 'impossible settings', observations.find((o) => o.checkpoint === 'result')?.value, expected) ?? pass,
  calibrations: [
    {
      name: 'rounds a fractional length',
      law: 'impossible settings',
      history: { constructed: 'one and a half' },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === 'result' ? { ...o, value: { length: 2 } } : o)),
    },
  ],
  owns: ['src/lib/password-gen.js#generatePassword'],
});
