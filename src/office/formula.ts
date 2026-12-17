/**
 * Small spreadsheet formula engine for live results in the Excel editor.
 * Supports arithmetic, comparisons, text joining, cell/range references and the
 * most used functions. Anything else throws `Unsupported`, the editor then keeps
 * Excel's stored result and the file is marked to recalculate when opened.
 */

export type Scalar = number | string | boolean | null;
export type FormulaValue = Scalar | Scalar[];

export class Unsupported extends Error {}
export class FormulaError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

export interface CellSource {
  get(sheet: string | null, row: number, col: number): Scalar;
}

export function colToIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
export function indexToCol(index: number): string {
  let s = '';
  let n = index;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
export const address = (row: number, col: number) => `${indexToCol(col)}${row}`;

type Token =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'ref'; sheet: string | null; r1: number; c1: number; r2?: number; c2?: number }
  | { t: 'name'; v: string }
  | { t: 'op'; v: string }
  | { t: 'paren'; v: '(' | ')' }
  | { t: 'comma' };

const REF = /^(?:(?:'((?:[^']|'')+)'|([A-Za-z0-9_.]+))!)?\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?/;

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if (ch === '"') {
      let j = i + 1;
      let s = '';
      while (j < src.length) {
        if (src[j] === '"' && src[j + 1] === '"') { s += '"'; j += 2; continue; }
        if (src[j] === '"') break;
        s += src[j];
        j += 1;
      }
      out.push({ t: 'str', v: s });
      i = j + 1;
      continue;
    }
    const rest = src.slice(i);
    const ref = REF.exec(rest);
    if (ref && !/^[A-Za-z]+\(/.test(rest.slice(0, ref[0].length + 1))) {
      const sheet = ref[1] ? ref[1].replace(/''/g, "'") : ref[2] ?? null;
      const tok: Token = { t: 'ref', sheet, r1: Number(ref[4]), c1: colToIndex(ref[3]) };
      if (ref[5]) { tok.r2 = Number(ref[6]); tok.c2 = colToIndex(ref[5]); }
      out.push(tok);
      i += ref[0].length;
      continue;
    }
    const num = /^\d+(\.\d+)?([eE][+-]?\d+)?|^\.\d+/.exec(rest);
    if (num) { out.push({ t: 'num', v: Number(num[0]) }); i += num[0].length; continue; }
    const name = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(rest);
    if (name) { out.push({ t: 'name', v: name[0].toUpperCase() }); i += name[0].length; continue; }
    const two = rest.slice(0, 2);
    if (two === '<=' || two === '>=' || two === '<>') { out.push({ t: 'op', v: two }); i += 2; continue; }
    if ('+-*/^&=<>%'.includes(ch)) { out.push({ t: 'op', v: ch }); i += 1; continue; }
    if (ch === '(' || ch === ')') { out.push({ t: 'paren', v: ch }); i += 1; continue; }
    if (ch === ',' || ch === ';') { out.push({ t: 'comma' }); i += 1; continue; }
    throw new Unsupported(`Unexpected "${ch}"`);
  }
  return out;
}

const num = (v: Scalar): number => {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === null || v === '') return 0;
  const n = Number(String(v).replace(/,/g, ''));
  if (Number.isNaN(n)) throw new FormulaError('#VALUE!');
  return n;
};
const str = (v: Scalar) => (v === null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v));
const flat = (args: FormulaValue[]): Scalar[] => args.flatMap((a) => (Array.isArray(a) ? a : [a]));
const numbersOf = (args: FormulaValue[]) => args.flatMap((a) => (Array.isArray(a) ? a.filter((v): v is number => typeof v === 'number') : [num(a)]));

function criteria(test: Scalar): (v: Scalar) => boolean {
  const text = str(test);
  const m = /^(<=|>=|<>|<|>|=)?(.*)$/.exec(text);
  const op = m?.[1] ?? '=';
  const target = m?.[2] ?? '';
  const targetNum = Number(target);
  const numeric = target !== '' && !Number.isNaN(targetNum);
  return (v) => {
    if (numeric && typeof v === 'number') {
      if (op === '=') return v === targetNum;
      if (op === '<>') return v !== targetNum;
      if (op === '<') return v < targetNum;
      if (op === '>') return v > targetNum;
      if (op === '<=') return v <= targetNum;
      return v >= targetNum;
    }
    const a = str(v).toLowerCase();
    const b = target.toLowerCase();
    return op === '<>' ? a !== b : a === b;
  };
}

const FUNCTIONS: Record<string, (args: FormulaValue[]) => Scalar> = {
  SUM: (a) => numbersOf(a).reduce((s, v) => s + v, 0),
  AVERAGE: (a) => { const n = numbersOf(a); if (!n.length) throw new FormulaError('#DIV/0!'); return n.reduce((s, v) => s + v, 0) / n.length; },
  MIN: (a) => { const n = numbersOf(a); return n.length ? Math.min(...n) : 0; },
  MAX: (a) => { const n = numbersOf(a); return n.length ? Math.max(...n) : 0; },
  COUNT: (a) => flat(a).filter((v) => typeof v === 'number').length,
  COUNTA: (a) => flat(a).filter((v) => v !== null && v !== '').length,
  PRODUCT: (a) => numbersOf(a).reduce((s, v) => s * v, 1),
  ROUND: ([v, d]) => { const f = 10 ** num(d as Scalar ?? 0); return Math.round(num(v as Scalar) * f) / f; },
  ROUNDUP: ([v, d]) => { const f = 10 ** num(d as Scalar ?? 0); const x = num(v as Scalar); return (Math.sign(x) * Math.ceil(Math.abs(x) * f)) / f; },
  ROUNDDOWN: ([v, d]) => { const f = 10 ** num(d as Scalar ?? 0); const x = num(v as Scalar); return (Math.sign(x) * Math.floor(Math.abs(x) * f)) / f; },
  INT: ([v]) => Math.floor(num(v as Scalar)),
  ABS: ([v]) => Math.abs(num(v as Scalar)),
  SQRT: ([v]) => { const x = num(v as Scalar); if (x < 0) throw new FormulaError('#NUM!'); return Math.sqrt(x); },
  POWER: ([a, b]) => num(a as Scalar) ** num(b as Scalar),
  MOD: ([a, b]) => { const d = num(b as Scalar); if (!d) throw new FormulaError('#DIV/0!'); const x = num(a as Scalar); return x - d * Math.floor(x / d); },
  IF: ([c, a, b]) => (truthy(c as Scalar) ? (a as Scalar) ?? true : (b as Scalar) ?? false),
  AND: (a) => flat(a).every(truthy),
  OR: (a) => flat(a).some(truthy),
  NOT: ([v]) => !truthy(v as Scalar),
  CONCAT: (a) => flat(a).map(str).join(''),
  CONCATENATE: (a) => flat(a).map(str).join(''),
  LEN: ([v]) => str(v as Scalar).length,
  UPPER: ([v]) => str(v as Scalar).toUpperCase(),
  LOWER: ([v]) => str(v as Scalar).toLowerCase(),
  TRIM: ([v]) => str(v as Scalar).trim().replace(/\s+/g, ' '),
  SUMIF: ([range, test, sumRange]) => {
    const cells = Array.isArray(range) ? range : [range as Scalar];
    const sums = Array.isArray(sumRange) ? sumRange : cells;
    const match = criteria(test as Scalar);
    return cells.reduce<number>((s, v, i) => (match(v) && typeof sums[i] === 'number' ? s + (sums[i] as number) : s), 0);
  },
  COUNTIF: ([range, test]) => {
    const cells = Array.isArray(range) ? range : [range as Scalar];
    const match = criteria(test as Scalar);
    return cells.filter((v) => match(v)).length;
  },
};

const truthy = (v: Scalar) => (typeof v === 'string' ? v.toUpperCase() === 'TRUE' || (v !== '' && v !== 'FALSE' && !Number.isNaN(Number(v)) && Number(v) !== 0) : Boolean(v));

/** Evaluate a formula (without the leading "="). Throws Unsupported or FormulaError. */
export function evaluate(formula: string, cells: CellSource, sheet: string): Scalar {
  const tokens = tokenize(formula);
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  const isOp = (v: string) => peek()?.t === 'op' && (peek() as { v: string }).v === v;

  const rangeValues = (tok: Extract<Token, { t: 'ref' }>): Scalar[] => {
    const r2 = tok.r2 ?? tok.r1;
    const c2 = tok.c2 ?? tok.c1;
    if ((r2 - tok.r1 + 1) * (c2 - tok.c1 + 1) > 200000) throw new Unsupported('Range too large');
    const out: Scalar[] = [];
    for (let r = Math.min(tok.r1, r2); r <= Math.max(tok.r1, r2); r += 1) for (let c = Math.min(tok.c1, c2); c <= Math.max(tok.c1, c2); c += 1) out.push(cells.get(tok.sheet ?? sheet, r, c));
    return out;
  };

  const primary = (): FormulaValue => {
    const tok = next();
    if (!tok) throw new Unsupported('Unexpected end');
    if (tok.t === 'num') return tok.v;
    if (tok.t === 'str') return tok.v;
    if (tok.t === 'ref') return tok.r2 === undefined ? cells.get(tok.sheet ?? sheet, tok.r1, tok.c1) : rangeValues(tok);
    if (tok.t === 'paren' && tok.v === '(') {
      const v = expression();
      if (next()?.t !== 'paren') throw new Unsupported('Missing )');
      return v;
    }
    if (tok.t === 'name') {
      if (tok.v === 'TRUE') return true;
      if (tok.v === 'FALSE') return false;
      const open = next();
      if (!open || open.t !== 'paren' || open.v !== '(') throw new Unsupported(`Unknown name ${tok.v}`);
      const args: FormulaValue[] = [];
      if (!(peek()?.t === 'paren' && (peek() as { v: string }).v === ')')) {
        for (;;) {
          if (tok.v === 'IFERROR' && args.length === 0) {
            const start = pos;
            try {
              args.push(expression());
            } catch (error) {
              if (!(error instanceof FormulaError)) throw error;
              // skip to the next argument
              let depth = 0;
              pos = start;
              while (pos < tokens.length) {
                const t = tokens[pos];
                if (t.t === 'paren') depth += t.v === '(' ? 1 : -1;
                if (depth < 0 || (depth === 0 && t.t === 'comma')) break;
                pos += 1;
              }
              args.push(new FormulaError('#ERR') as unknown as Scalar);
            }
          } else args.push(expression());
          if (peek()?.t === 'comma') { pos += 1; continue; }
          break;
        }
      }
      if (next()?.t !== 'paren') throw new Unsupported('Missing )');
      if (tok.v === 'IFERROR') return args[0] instanceof FormulaError ? (args[1] as Scalar) ?? '' : (args[0] as Scalar);
      const fn = FUNCTIONS[tok.v];
      if (!fn) throw new Unsupported(`Function ${tok.v}`);
      return fn(args);
    }
    if (tok.t === 'op' && (tok.v === '-' || tok.v === '+')) {
      const v = postfix();
      return tok.v === '-' ? -num(v as Scalar) : num(v as Scalar);
    }
    throw new Unsupported('Unexpected token');
  };
  const postfix = (): FormulaValue => {
    let v = primary();
    while (isOp('%')) { pos += 1; v = num(v as Scalar) / 100; }
    return v;
  };
  const power = (): FormulaValue => {
    let v = postfix();
    while (isOp('^')) { pos += 1; v = num(v as Scalar) ** num(postfix() as Scalar); }
    return v;
  };
  const term = (): FormulaValue => {
    let v = power();
    while (isOp('*') || isOp('/')) {
      const op = (next() as { v: string }).v;
      const r = num(power() as Scalar);
      if (op === '/' && r === 0) throw new FormulaError('#DIV/0!');
      v = op === '*' ? num(v as Scalar) * r : num(v as Scalar) / r;
    }
    return v;
  };
  const additive = (): FormulaValue => {
    let v = term();
    while (isOp('+') || isOp('-')) {
      const op = (next() as { v: string }).v;
      const r = num(term() as Scalar);
      v = op === '+' ? num(v as Scalar) + r : num(v as Scalar) - r;
    }
    return v;
  };
  const concat = (): FormulaValue => {
    let v = additive();
    while (isOp('&')) { pos += 1; v = str(v as Scalar) + str(additive() as Scalar); }
    return v;
  };
  const expression = (): FormulaValue => {
    const left = concat();
    const tok = peek();
    if (tok?.t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(tok.v)) {
      pos += 1;
      const right = concat();
      const a = left as Scalar;
      const b = right as Scalar;
      const both = typeof a === 'number' || typeof b === 'number' ? [num(a), num(b)] : [str(a).toLowerCase(), str(b).toLowerCase()];
      const [x, y] = both;
      switch (tok.v) {
        case '=': return x === y;
        case '<>': return x !== y;
        case '<': return x < y;
        case '>': return x > y;
        case '<=': return x <= y;
        default: return x >= y;
      }
    }
    return left;
  };

  const result = expression();
  if (pos < tokens.length) throw new Unsupported('Trailing input');
  if (Array.isArray(result)) return result[0] ?? null;
  return result;
}
