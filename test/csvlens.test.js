import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, sniffDelimiter, inferTypes, typedColumns, parseNumber, parseDate, isMissing } from '../src/csv.js';
import { numericSummary, quantile, histogram, topValues, pearson, spearman, linearRegression, groupBy, timeSeries, compileFilter } from '../src/stats.js';

const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;

test('RFC 4180: quotes, escaped quotes, embedded delimiters and newlines, CRLF, BOM', () => {
  const text = '\ufeffname,quote,city\r\n"Ali, Jr.","He said ""hi""",Lahore\r\nSara,"line one\nline two",Karachi\r\n';
  const r = parseCSV(text);
  assert.deepEqual(r.columns, ['name', 'quote', 'city']);
  assert.deepEqual(r.rows, [['Ali, Jr.', 'He said "hi"', 'Lahore'], ['Sara', 'line one\nline two', 'Karachi']]);
});

test('ragged rows are padded or trimmed; duplicate and empty headers are renamed', () => {
  const r = parseCSV('a,a,,b\n1,2\n1,2,3,4,5\n');
  assert.deepEqual(r.columns, ['a', 'a_2', 'column_3', 'b']);
  assert.deepEqual(r.rows, [['1', '2', '', ''], ['1', '2', '3', '4']]);
});

test('delimiter sniffing', () => {
  assert.equal(sniffDelimiter('a;b;c\n1;2;3\n4;5;6'), ';');
  assert.equal(sniffDelimiter('a\tb\n1\t2'), '\t');
  assert.equal(sniffDelimiter('a,b\n"x;y",2\n"p;q",3'), ',');
  assert.equal(sniffDelimiter('a|b|c\n1|2|3'), '|');
});

test('number parsing understands currency, thousands separators and accounting negatives', () => {
  for (const [s, v] of [['1,234.5', 1234.5], ['1.234,5', 1234.5], ['$99', 99], ['Rs. 1,500', 1500], ['(250)', -250], ['3,5', 3.5], ['-2e3', -2000], ['12%', 12], ['.5', 0.5]]) assert.equal(parseNumber(s), v, s);
  for (const s of ['abc', '1-2', '', '12abc']) assert.ok(Number.isNaN(parseNumber(s)), s);
});

test('date parsing: ISO, and day/month disambiguation', () => {
  assert.equal(parseDate('2024-03-05'), Date.UTC(2024, 2, 5));
  assert.equal(parseDate('25/12/2024'), Date.UTC(2024, 11, 25));
  assert.equal(parseDate('12/25/2024'), Date.UTC(2024, 11, 25));
  assert.equal(parseDate('2024-03-05T14:30'), Date.UTC(2024, 2, 5, 14, 30));
  assert.ok(Number.isNaN(parseDate('next week')));
});

test('type inference', () => {
  const { columns, rows } = parseCSV(['id,price,when,paid,city,note', ...Array.from({ length: 60 }, (_, i) => `${i},${i * 1.5},2024-01-${String((i % 28) + 1).padStart(2, '0')},${i % 2 ? 'yes' : 'no'},${['Lahore', 'Karachi', 'Islamabad'][i % 3]},note number ${i}`)].join('\n'));
  assert.deepEqual(inferTypes(columns, rows).map((t) => t.type), ['number', 'number', 'date', 'boolean', 'category', 'text']);
  assert.ok(isMissing('N/A') && isMissing('') && !isMissing('0'));
});

test('summary statistics and quartiles (Excel QUARTILE.INC definition)', () => {
  const s = numericSummary([1, 2, 3, 4, 5, 6, 7, 8, NaN]);
  assert.equal(s.count, 8); assert.equal(s.missing, 1); assert.equal(s.mean, 4.5); assert.equal(s.median, 4.5);
  assert.equal(s.q1, 2.75); assert.equal(s.q3, 6.25);
  assert.ok(near(s.std, Math.sqrt(6), 1e-12));
  assert.equal(quantile([10], 0.9), 10);
});

test('histograms count every value exactly once', () => {
  const vals = Array.from({ length: 1000 }, (_, i) => Math.sin(i) * 50 + 50);
  const h = histogram(vals);
  assert.equal(h.bins.reduce((a, b) => a + b.count, 0), 1000);
  assert.ok(h.bins.length > 5 && h.bins.length <= 40);
  assert.deepEqual(histogram([3, 3, 3]).bins, [{ x0: 3, x1: 3, count: 3 }]);
});

test('top values and unique counts', () => {
  const t = topValues(['a', 'b', 'a', null, 'c', 'a', 'b']);
  assert.deepEqual(t.top, [['a', 3], ['b', 2], ['c', 1]]);
  assert.equal(t.unique, 3); assert.equal(t.missing, 1);
});

test('correlation and regression', () => {
  const x = Array.from({ length: 50 }, (_, i) => i), y = x.map((v) => 3 * v + 7);
  assert.ok(near(pearson(x, y), 1));
  assert.ok(near(pearson(x, y.map((v) => -v)), -1));
  const r = linearRegression(x, y);
  assert.ok(near(r.slope, 3) && near(r.intercept, 7) && near(r.r2, 1));
  // Spearman sees a perfect monotonic curve where Pearson does not.
  const cube = x.map((v) => v ** 5);
  assert.ok(near(spearman(x, cube), 1));
  assert.ok(pearson(x, cube) < 0.95);
  assert.ok(Number.isNaN(pearson([1, 1, 1, 1], [1, 2, 3, 4])));
});

test('group by and time series', () => {
  const g = groupBy(['a', 'b', 'a', 'b', 'c'], [1, 10, 3, 20, NaN], 'mean');
  assert.deepEqual(g.map((x) => [x.key, x.value]).slice(0, 2), [['b', 15], ['a', 2]]);
  assert.equal(groupBy(['a', 'a', 'b'], null, 'count')[0].value, 2);
  const days = [Date.UTC(2024, 0, 3), Date.UTC(2024, 0, 20), Date.UTC(2024, 2, 1), Date.UTC(2024, 5, 9)];
  const ts = timeSeries(days, [1, 2, 3, 4], 'month');
  assert.deepEqual(ts.points.map((p) => p.value), [3, 3, 4]);
  assert.equal(timeSeries(days, [1, 2, 3, 4]).unit, 'month');
});

test('filter expressions', () => {
  const cols = ['city', 'price', 'when'];
  const rows = [['Lahore', 120, Date.UTC(2024, 0, 1)], ['Karachi', 80, Date.UTC(2024, 5, 1)], ['lahore', 60, Date.UTC(2024, 8, 1)], ['Quetta', NaN, null]];
  const run = (e) => rows.filter(compileFilter(e, cols)).map((r) => r[0]);
  assert.deepEqual(run('city = lahore'), ['Lahore', 'lahore']);
  assert.deepEqual(run('price > 70 and city != karachi'), ['Lahore']);
  assert.deepEqual(run('(price < 70 or price >= 120) and city contains hor'), ['Lahore', 'lahore']);
  assert.deepEqual(run('when >= 2024-06-01'), ['Karachi', 'lahore']);
  assert.throws(() => compileFilter('colour = red', cols), /unknown column/);
});

test('parses and types 100,000 rows quickly', () => {
  const lines = ['date,city,amount,qty'];
  for (let i = 0; i < 100000; i++) lines.push(`2024-${String((i % 12) + 1).padStart(2, '0')}-15,${['Lahore', 'Karachi', 'Multan', 'Peshawar'][i % 4]},"${(i * 37 % 10000).toLocaleString('en-US')}.25",${i % 9}`);
  const t0 = performance.now();
  const { columns, rows } = parseCSV(lines.join('\n'));
  const types = inferTypes(columns, rows);
  const cols = typedColumns(types, rows);
  const ms = performance.now() - t0;
  assert.equal(rows.length, 100000);
  assert.deepEqual(types.map((t) => t.type), ['date', 'category', 'number', 'number']);
  assert.equal(cols[2][3], 111.25);
  assert.ok(ms < 4000, `${ms} ms`);
});
