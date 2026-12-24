// Descriptive statistics, correlation, regression and grouping.

export function numericSummary(arr) {
  const v = Array.from(arr).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  const n = v.length;
  if (!n) return { count: 0, missing: arr.length };
  const mean = v.reduce((a, b) => a + b, 0) / n;
  const variance = n > 1 ? v.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1) : 0;
  return {
    count: n, missing: arr.length - n, mean, std: Math.sqrt(variance), min: v[0], max: v[n - 1],
    q1: quantile(v, 0.25), median: quantile(v, 0.5), q3: quantile(v, 0.75), sum: v.reduce((a, b) => a + b, 0),
  };
}

// Linear interpolation between closest ranks (the R-7 / Excel QUARTILE.INC definition).
export function quantile(sorted, p) {
  if (!sorted.length) return NaN;
  const h = (sorted.length - 1) * p, lo = Math.floor(h), hi = Math.ceil(h);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (h - lo);
}

// Freedman-Diaconis bin width, with a sensible fallback.
export function histogram(arr, maxBins = 40) {
  const v = Array.from(arr).filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return { bins: [], width: 0 };
  const min = v[0], max = v[v.length - 1];
  if (min === max) return { bins: [{ x0: min, x1: max, count: v.length }], width: 0 };
  const iqr = quantile(v, 0.75) - quantile(v, 0.25);
  let width = iqr > 0 ? (2 * iqr) / Math.cbrt(v.length) : (max - min) / Math.ceil(Math.log2(v.length) + 1);
  let k = Math.ceil((max - min) / width);
  if (k > maxBins) { k = maxBins; width = (max - min) / k; }
  k = Math.max(1, k);
  const bins = Array.from({ length: k }, (_, i) => ({ x0: min + i * width, x1: min + (i + 1) * width, count: 0 }));
  for (const x of v) bins[Math.min(k - 1, Math.floor((x - min) / width))].count++;
  return { bins, width };
}

export function topValues(arr, k = 10) {
  const counts = new Map();
  let missing = 0;
  for (const x of arr) { if (x === null || x === undefined) { missing++; continue; } counts.set(x, (counts.get(x) || 0) + 1); }
  return { unique: counts.size, missing, top: [...counts.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, k) };
}

export function pearson(xs, ys) {
  let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i], y = ys[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
  }
  if (n < 3) return NaN;
  const cov = sxy - (sx * sy) / n, vx = sxx - (sx * sx) / n, vy = syy - (sy * sy) / n;
  if (vx <= 0 || vy <= 0) return NaN;
  return cov / Math.sqrt(vx * vy);
}

// Spearman rank correlation: Pearson on ranks (average ranks for ties). Robust to outliers and curves.
export function spearman(xs, ys) {
  const pairs = [];
  for (let i = 0; i < xs.length; i++) if (Number.isFinite(xs[i]) && Number.isFinite(ys[i])) pairs.push([xs[i], ys[i]]);
  const rank = (vals) => {
    const idx = vals.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]), r = new Array(vals.length);
    for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1; i = j + 1; }
    return r;
  };
  return pearson(rank(pairs.map((p) => p[0])), rank(pairs.map((p) => p[1])));
}

export function linearRegression(xs, ys) {
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < xs.length; i++) { const x = xs[i], y = ys[i]; if (!Number.isFinite(x) || !Number.isFinite(y)) continue; n++; sx += x; sy += y; sxx += x * x; sxy += x * y; }
  const denom = n * sxx - sx * sx;
  if (n < 2 || denom === 0) return null;
  const slope = (n * sxy - sx * sy) / denom, intercept = (sy - slope * sx) / n;
  let ssRes = 0, ssTot = 0;
  const my = sy / n;
  for (let i = 0; i < xs.length; i++) { const x = xs[i], y = ys[i]; if (!Number.isFinite(x) || !Number.isFinite(y)) continue; ssRes += (y - (slope * x + intercept)) ** 2; ssTot += (y - my) ** 2; }
  return { slope, intercept, r2: ssTot ? 1 - ssRes / ssTot : 1, n };
}

export function groupBy(keys, values, agg = 'mean') {
  const groups = new Map();
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (k === null || k === undefined || (typeof k === 'number' && Number.isNaN(k))) continue;
    const g = groups.get(k) || { key: k, n: 0, sum: 0, count: 0, min: Infinity, max: -Infinity };
    g.count++;
    const v = values ? values[i] : NaN;
    if (Number.isFinite(v)) { g.n++; g.sum += v; g.min = Math.min(g.min, v); g.max = Math.max(g.max, v); }
    groups.set(k, g);
  }
  return [...groups.values()].map((g) => ({
    key: g.key, count: g.count,
    value: agg === 'count' ? g.count : agg === 'sum' ? g.sum : agg === 'min' ? g.min : agg === 'max' ? g.max : g.n ? g.sum / g.n : NaN,
  })).sort((a, b) => b.value - a.value);
}

// Bucket dates by day, month or year for time-series charts.
export function timeSeries(dates, values, unit = 'auto', agg = 'sum') {
  const finite = Array.from(dates).filter(Number.isFinite);
  if (!finite.length) return { unit, points: [] };
  if (unit === 'auto') {
    const span = (Math.max(...finite) - Math.min(...finite)) / 864e5;
    unit = span > 3 * 365 ? 'year' : span > 90 ? 'month' : 'day';
  }
  const keyOf = (t) => { const d = new Date(t); return unit === 'year' ? Date.UTC(d.getUTCFullYear(), 0, 1) : unit === 'month' ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) : Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
  const g = groupBy(Array.from(dates, (t) => (Number.isFinite(t) ? keyOf(t) : null)), values, values ? agg : 'count');
  return { unit, points: g.sort((a, b) => a.key - b.key).map((p) => ({ t: p.key, value: p.value })) };
}

// Simple filter language: "price > 100 and city = Lahore" (and/or, = != > < >= <=, contains).
export function compileFilter(expr, columns) {
  const tokens = expr.match(/"[^"]*"|'[^']*'|>=|<=|!=|=|>|<|\(|\)|[^\s()=<>!]+/g) || [];
  let pos = 0;
  const peek = () => tokens[pos], next = () => tokens[pos++];
  const unquote = (t) => (t && /^["']/.test(t) ? t.slice(1, -1) : t);
  const colIndex = (name) => {
    const i = columns.findIndex((c) => c.toLowerCase() === unquote(name).toLowerCase());
    if (i < 0) throw new Error(`unknown column "${unquote(name)}"`);
    return i;
  };
  function primary() {
    if (peek() === '(') { next(); const e = or(); if (next() !== ')') throw new Error('missing )'); return e; }
    const c = colIndex(next()), op = next(), raw = unquote(next());
    if (raw === undefined) throw new Error('incomplete condition');
    // Numbers compare numerically; for date columns (epoch milliseconds) a date like 2024-03-01 also works.
    const num = Number.isNaN(Number(raw)) && !Number.isNaN(Date.parse(raw)) ? Date.parse(raw) : Number(raw);
    return (row) => {
      const v = row[c];
      if (op === 'contains') return v !== null && String(v).toLowerCase().includes(raw.toLowerCase());
      const a = typeof v === 'number' ? v : v, b = typeof v === 'number' ? num : raw;
      if (v === null || (typeof v === 'number' && Number.isNaN(v))) return false;
      switch (op) {
        case '=': return typeof v === 'string' ? v.toLowerCase() === raw.toLowerCase() : a === b;
        case '!=': return typeof v === 'string' ? v.toLowerCase() !== raw.toLowerCase() : a !== b;
        case '>': return a > b; case '<': return a < b; case '>=': return a >= b; case '<=': return a <= b;
        default: throw new Error(`unknown operator "${op}"`);
      }
    };
  }
  function and() { let l = primary(); while (peek() && peek().toLowerCase() === 'and') { next(); const r = primary(), a = l; l = (row) => a(row) && r(row); } return l; }
  function or() { let l = and(); while (peek() && peek().toLowerCase() === 'or') { next(); const r = and(), a = l; l = (row) => a(row) || r(row); } return l; }
  const f = or();
  if (pos < tokens.length) throw new Error(`unexpected "${tokens[pos]}"`);
  return f;
}
