/** Checks for the spreadsheet formula engine used by the Excel editor. Run: npm run test:editor */
import { FormulaError, Unsupported, evaluate, type Scalar } from '../src/office/formula.ts';

const grid: Record<string, Scalar> = { A1: 10, A2: 20, A3: 30, B1: 'North', B2: 'South', B3: 'North', C1: 0 };
const cells = { get: (_sheet: string | null, r: number, c: number) => grid[`${String.fromCharCode(64 + c)}${r}`] ?? null };
const cases: Array<[string, Scalar | 'error' | 'unsupported']> = [
  ['SUM(A1:A3)', 60], ['AVERAGE(A1:A3)', 20], ['A1*2+A2/4', 25], ['(A1+A2)*3', 90], ['2^3', 8], ['50%', 0.5],
  ['IF(A1>5,"big","small")', 'big'], ['ROUND(10/3,2)', 3.33], ['MAX(A1:A3)-MIN(A1:A3)', 20], ['COUNT(A1:B3)', 3],
  ['SUMIF(B1:B3,"North",A1:A3)', 40], ['COUNTIF(A1:A3,">15")', 2], ['B1&" "&B2', 'North South'], ['IFERROR(A1/C1,"n/a")', 'n/a'],
  ['A1/C1', 'error'], ['VLOOKUP(1,A1:A3,1)', 'unsupported'], ['$A$1+Sheet1!A2', 30],
];
let failed = 0;
for (const [formula, expected] of cases) {
  let got: Scalar | 'error' | 'unsupported';
  try { got = evaluate(formula, cells, 'Sheet1'); } catch (e) { got = e instanceof FormulaError ? 'error' : e instanceof Unsupported ? 'unsupported' : 'error'; }
  const ok = typeof expected === 'number' && typeof got === 'number' ? Math.abs(expected - got) < 1e-9 : got === expected;
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} =${formula} -> ${String(got)}`);
}
console.log(failed ? `\n${failed} formula check(s) failed` : '\nAll formula checks passed');
process.exit(failed ? 1 : 0);
