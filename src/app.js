import { parseCSV, inferTypes, typedColumns } from './csv.js';
import { numericSummary, histogram, topValues, pearson, linearRegression, groupBy, timeSeries, compileFilter } from './stats.js';

const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
let data = null; // { columns, types, cols (typed), raw rows }
let view = null; // indices of rows passing the filter

const fmt = (x) => {
  if (x === null || x === undefined || Number.isNaN(x)) return '–';
  if (typeof x !== 'number') return String(x);
  const a = Math.abs(x);
  if (a !== 0 && (a >= 1e9 || a < 1e-3)) return x.toExponential(2);
  return x.toLocaleString(undefined, { maximumFractionDigits: a >= 100 ? 0 : a >= 1 ? 2 : 4 });
};
const fmtDate = (t) => (Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : '–');

function svg(w, h) { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', `0 0 ${w} ${h}`); return s; }
function add(parent, name, attrs, text) { const e = document.createElementNS(NS, name); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text !== undefined) e.textContent = text; parent.appendChild(e); return e; }
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); Object.assign(e, props); e.append(...kids); return e; };

function load(text, name) {
  const t0 = performance.now();
  const { columns, rows, delimiter } = parseCSV(text);
  if (!columns.length) { $('meta').textContent = 'That file looks empty.'; return; }
  const types = inferTypes(columns, rows);
  data = { columns, types, cols: typedColumns(types, rows), rows };
  $('meta').textContent = `${name}: ${rows.length.toLocaleString()} rows, ${columns.length} columns, delimiter "${delimiter === '\t' ? 'tab' : delimiter}", read in ${Math.round(performance.now() - t0)} ms.`;
  $('workspace').hidden = false;
  const numeric = types.map((t, i) => [t, i]).filter(([t]) => t.type === 'number').map(([, i]) => i);
  const groupable = types.map((t, i) => [t, i]).filter(([t]) => t.type === 'category' || t.type === 'boolean' || t.type === 'date').map(([, i]) => i);
  fillSelect($('sx'), numeric.concat(types.map((t, i) => [t, i]).filter(([t]) => t.type === 'date').map(([, i]) => i)), 0);
  fillSelect($('sy'), numeric, numeric.length > 1 ? 1 : 0);
  fillSelect($('gk'), groupable, 0);
  fillSelect($('gv'), numeric, numeric.length - 1);
  $('filter').value = '';
  applyFilter();
}

function fillSelect(sel, indices, pick) {
  sel.replaceChildren(...indices.map((i) => el('option', { value: i, textContent: data.columns[i] })));
  if (indices.length) sel.value = indices[Math.min(pick, indices.length - 1)];
}

function applyFilter() {
  const expr = $('filter').value.trim();
  const n = data.rows.length;
  view = null;
  $('filter-msg').textContent = '';
  if (expr) {
    try {
      const f = compileFilter(expr, data.columns);
      const keep = [];
      const row = new Array(data.columns.length);
      for (let r = 0; r < n; r++) { for (let c = 0; c < row.length; c++) row[c] = data.cols[c][r]; if (f(row)) keep.push(r); }
      view = keep;
      $('filter-msg').textContent = `${keep.length.toLocaleString()} of ${n.toLocaleString()} rows match`;
    } catch (e) { $('filter-msg').textContent = e.message; $('filter-msg').className = 'small error'; return; }
  }
  $('filter-msg').className = 'muted small';
  renderAll();
}

const colView = (c) => (view ? view.map((r) => data.cols[c][r]) : data.cols[c]);

function renderAll() { renderColumns(); renderHeatmap(); renderScatter(); renderGroups(); renderPreview(); }

function miniHistogram(values, isDate) {
  const h = histogram(values, 30), s = svg(240, 70);
  const max = Math.max(1, ...h.bins.map((b) => b.count)), w = 240 / Math.max(1, h.bins.length);
  h.bins.forEach((b, i) => add(s, 'rect', { x: i * w + 0.5, y: 60 - (b.count / max) * 56, width: Math.max(1, w - 1), height: (b.count / max) * 56, fill: 'var(--accent)', opacity: 0.8 }));
  if (h.bins.length) {
    const f = isDate ? fmtDate : fmt;
    add(s, 'text', { x: 0, y: 69 }, f(h.bins[0].x0));
    add(s, 'text', { x: 240, y: 69, 'text-anchor': 'end' }, f(h.bins.at(-1).x1));
  }
  return s;
}

function miniBars(top) {
  const s = svg(240, top.length * 16 + 2), max = Math.max(1, ...top.map((t) => t[1]));
  top.forEach(([k, n], i) => {
    add(s, 'rect', { x: 90, y: i * 16 + 2, width: (n / max) * 120, height: 12, fill: 'var(--accent)', opacity: 0.8 });
    add(s, 'text', { x: 86, y: i * 16 + 12, 'text-anchor': 'end' }, String(k).slice(0, 16));
    add(s, 'text', { x: 94 + (n / max) * 120, y: i * 16 + 12 }, n.toLocaleString());
  });
  return s;
}

function renderColumns() {
  const box = $('columns'); box.replaceChildren();
  data.types.forEach((t, c) => {
    const vals = colView(c);
    const card = el('div', { className: 'col' }, el('h3', {}, el('span', { textContent: t.name, title: t.name }), el('span', { className: 'badge', textContent: t.type })));
    const facts = el('div', { className: 'facts' });
    const fact = (k, v) => facts.append(el('span', { textContent: k }), el('b', { textContent: v }));
    if (t.type === 'number' || t.type === 'date') {
      const s = numericSummary(vals);
      const f = t.type === 'date' ? fmtDate : fmt;
      fact('values', s.count.toLocaleString()); fact('missing', s.missing.toLocaleString());
      fact('min', f(s.min)); fact('max', f(s.max));
      if (t.type === 'number') { fact('mean', fmt(s.mean)); fact('median', fmt(s.median)); fact('std dev', fmt(s.std)); fact('sum', fmt(s.sum)); }
      card.append(facts, miniHistogram(vals, t.type === 'date'));
    } else {
      const tv = topValues(vals, 6);
      fact('unique', tv.unique.toLocaleString()); fact('missing', tv.missing.toLocaleString());
      card.append(facts, miniBars(tv.top));
    }
    box.appendChild(card);
  });
}

function renderHeatmap() {
  const idx = data.types.map((t, i) => [t, i]).filter(([t]) => t.type === 'number').map(([, i]) => i).slice(0, 14);
  const box = $('heatmap'); box.replaceChildren();
  if (idx.length < 2) { box.textContent = 'Needs at least two numeric columns.'; return; }
  const n = idx.length, cell = 32, left = 110, top = 6, s = svg(left + n * cell + 4, top + n * cell + 90);
  const cols = idx.map(colView);
  idx.forEach((ci, a) => {
    add(s, 'text', { x: left - 6, y: top + a * cell + cell / 2 + 3, 'text-anchor': 'end' }, data.columns[ci].slice(0, 16));
    const tx = left + a * cell + cell / 2, ty = top + n * cell + 6;
    add(s, 'text', { x: tx, y: ty, transform: `rotate(45 ${tx} ${ty})` }, data.columns[ci].slice(0, 14));
    idx.forEach((cj, b) => {
      const r = a === b ? 1 : pearson(cols[a], cols[b]);
      const color = Number.isNaN(r) ? 'var(--line)' : r >= 0 ? `rgba(37,99,235,${Math.abs(r)})` : `rgba(220,38,38,${Math.abs(r)})`;
      const rect = add(s, 'rect', { x: left + b * cell, y: top + a * cell, width: cell - 2, height: cell - 2, rx: 3, fill: color, style: 'cursor:pointer' });
      add(rect, 'title', {}, `${data.columns[ci]} vs ${data.columns[cj]}: r = ${Number.isNaN(r) ? 'n/a' : r.toFixed(2)}`);
      add(s, 'text', { x: left + b * cell + cell / 2 - 1, y: top + a * cell + cell / 2 + 3, 'text-anchor': 'middle', style: `fill:${Math.abs(r) > 0.5 ? '#fff' : 'var(--muted)'};pointer-events:none` }, Number.isNaN(r) ? '' : r.toFixed(1));
      rect.addEventListener('click', () => { $('sx').value = cj; $('sy').value = ci; renderScatter(); });
    });
  });
  box.appendChild(s);
}

function renderScatter() {
  const box = $('scatter'); box.replaceChildren(); $('reg').textContent = '';
  if (!$('sx').value || !$('sy').value) { box.textContent = 'Needs numeric columns.'; return; }
  const xi = Number($('sx').value), yi = Number($('sy').value);
  const xs = colView(xi), ys = colView(yi), isDate = data.types[xi].type === 'date';
  const pts = [];
  for (let i = 0; i < xs.length; i++) if (Number.isFinite(xs[i]) && Number.isFinite(ys[i])) pts.push([xs[i], ys[i]]);
  const W = 460, H = 280, L = 52, B = 26;
  const s = svg(W, H);
  if (!pts.length) { box.textContent = 'No rows have both values.'; return; }
  const minX = Math.min(...pts.map((p) => p[0])), maxX = Math.max(...pts.map((p) => p[0])), minY = Math.min(...pts.map((p) => p[1])), maxY = Math.max(...pts.map((p) => p[1]));
  const X = (x) => L + ((x - minX) / (maxX - minX || 1)) * (W - L - 8), Y = (y) => H - B - ((y - minY) / (maxY - minY || 1)) * (H - B - 8);
  add(s, 'line', { x1: L, y1: H - B, x2: W, y2: H - B, stroke: 'var(--line)' }); add(s, 'line', { x1: L, y1: 0, x2: L, y2: H - B, stroke: 'var(--line)' });
  for (let k = 0; k <= 4; k++) {
    const yv = minY + ((maxY - minY) * k) / 4, xv = minX + ((maxX - minX) * k) / 4;
    add(s, 'text', { x: L - 4, y: Y(yv) + 3, 'text-anchor': 'end' }, fmt(yv));
    add(s, 'text', { x: X(xv), y: H - 8, 'text-anchor': 'middle' }, isDate ? fmtDate(xv) : fmt(xv));
  }
  const step = Math.max(1, Math.floor(pts.length / 4000)); // draw at most ~4000 points
  for (let i = 0; i < pts.length; i += step) add(s, 'circle', { cx: X(pts[i][0]), cy: Y(pts[i][1]), r: 2.2, fill: 'var(--accent)', opacity: 0.45 });
  const reg = linearRegression(xs, ys);
  if (reg) {
    add(s, 'line', { x1: X(minX), y1: Y(reg.slope * minX + reg.intercept), x2: X(maxX), y2: Y(reg.slope * maxX + reg.intercept), stroke: '#f59e0b', 'stroke-width': 2 });
    const r = pearson(xs, ys);
    $('reg').textContent = `Best-fit line: ${data.columns[yi]} = ${fmt(reg.slope)} × ${data.columns[xi]} + ${fmt(reg.intercept)}. Correlation r = ${r.toFixed(3)}, R² = ${reg.r2.toFixed(3)} (${reg.n.toLocaleString()} rows).`;
  }
  box.appendChild(s);
}

function renderGroups() {
  const box = $('groups'); box.replaceChildren();
  if (!$('gk').value) { box.textContent = 'Needs a category, yes/no or date column to group by.'; return; }
  const ki = Number($('gk').value), agg = $('gagg').value, vi = $('gv').value === '' ? null : Number($('gv').value);
  const vals = vi === null ? null : colView(vi);
  const W = 920;
  if (data.types[ki].type === 'date') {
    const ts = timeSeries(colView(ki), vals, 'auto', agg);
    const pts = ts.points, H = 240, L = 60;
    if (!pts.length) return;
    const s = svg(W, H), max = Math.max(...pts.map((p) => p.value)), min = Math.min(0, ...pts.map((p) => p.value));
    const X = (i) => L + (i / Math.max(1, pts.length - 1)) * (W - L - 10), Y = (v) => H - 24 - ((v - min) / (max - min || 1)) * (H - 34);
    add(s, 'polyline', { points: pts.map((p, i) => `${X(i)},${Y(p.value)}`).join(' '), fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2.5 });
    pts.forEach((p, i) => { const c = add(s, 'circle', { cx: X(i), cy: Y(p.value), r: 3, fill: 'var(--accent)' }); add(c, 'title', {}, `${fmtDate(p.t)}: ${fmt(p.value)}`); });
    for (let k = 0; k <= 4; k++) { const v = min + ((max - min) * k) / 4; add(s, 'text', { x: L - 6, y: Y(v) + 3, 'text-anchor': 'end' }, fmt(v)); }
    const every = Math.ceil(pts.length / 10);
    pts.forEach((p, i) => { if (i % every === 0) add(s, 'text', { x: X(i), y: H - 6, 'text-anchor': 'middle' }, fmtDate(p.t).slice(0, ts.unit === 'year' ? 4 : ts.unit === 'month' ? 7 : 10)); });
    box.appendChild(s);
    return;
  }
  const g = groupBy(colView(ki), vals, vi === null ? 'count' : agg).slice(0, 25);
  const s = svg(W, g.length * 22 + 6), max = Math.max(...g.map((x) => Math.abs(x.value)), 1e-9);
  g.forEach((x, i) => {
    add(s, 'text', { x: 150, y: i * 22 + 16, 'text-anchor': 'end', style: 'font-size:12px' }, String(x.key).slice(0, 24));
    add(s, 'rect', { x: 156, y: i * 22 + 4, width: Math.max(1, (Math.abs(x.value) / max) * (W - 260)), height: 16, rx: 3, fill: 'var(--accent)', opacity: 0.85 });
    add(s, 'text', { x: 162 + (Math.abs(x.value) / max) * (W - 260), y: i * 22 + 16, style: 'font-size:12px' }, `${fmt(x.value)}  (${x.count.toLocaleString()} rows)`);
  });
  box.appendChild(s);
}

function renderPreview() {
  const t = $('preview'); t.replaceChildren();
  t.appendChild(el('thead', {}, el('tr', {}, ...data.columns.map((c) => el('th', { textContent: c })))));
  const tb = el('tbody');
  const idx = view || data.rows.map((_, i) => i);
  for (const r of idx.slice(0, 200)) tb.appendChild(el('tr', {}, ...data.rows[r].map((v, c) => el('td', { textContent: v, className: data.types[c].type === 'number' ? 'num' : '' }))));
  t.appendChild(tb);
  $('rowcount').textContent = `(showing ${Math.min(200, idx.length).toLocaleString()} of ${idx.length.toLocaleString()})`;
}

// A realistic synthetic dataset: a year of orders from a small shop chain in four cities.
function sample() {
  let s = 42; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const cities = ['Lahore', 'Karachi', 'Islamabad', 'Faisalabad'], cats = ['Groceries', 'Electronics', 'Clothing', 'Books', 'Home'];
  const price = { Groceries: 900, Electronics: 18000, Clothing: 3500, Books: 1200, Home: 5000 };
  const lines = ['order_date,city,category,quantity,unit_price,discount_pct,amount,delivery_days,rating,returned'];
  for (let i = 0; i < 3000; i++) {
    const d = new Date(Date.UTC(2024, 0, 1) + Math.floor(r() * 366) * 864e5);
    const month = d.getUTCMonth();
    const city = cities[Math.floor(r() ** 1.3 * 4)], cat = cats[Math.floor(r() * 5)];
    const qty = 1 + Math.floor(r() ** 2 * 6);
    const unit = Math.round(price[cat] * (0.6 + r() * 0.8) * (month === 10 ? 0.85 : 1));
    const disc = r() < 0.3 ? Math.round(5 + r() * 25) : 0;
    const amount = Math.round(qty * unit * (1 - disc / 100) * 100) / 100;
    const days = Math.max(1, Math.round((city === 'Karachi' || city === 'Lahore' ? 2 : 4) + r() * 3 + qty * 0.2));
    const rating = Math.max(1, Math.min(5, Math.round(5.4 - days * 0.35 + (r() - 0.5) * 2)));
    lines.push([d.toISOString().slice(0, 10), city, cat, qty, unit, disc, amount, days, r() < 0.04 ? '' : rating, r() < 0.06 + (rating <= 2 ? 0.2 : 0) ? 'yes' : 'no'].join(','));
  }
  return lines.join('\n');
}

$('sample').onclick = () => load(sample(), 'sample shop sales');
$('file').onchange = async (e) => { const f = e.target.files[0]; if (f) load(await f.text(), f.name); };
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', async (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) load(await f.text(), f.name); });
let ft; $('filter').addEventListener('input', () => { clearTimeout(ft); ft = setTimeout(applyFilter, 250); });
for (const id of ['sx', 'sy']) $(id).onchange = renderScatter;
for (const id of ['gk', 'gagg', 'gv']) $(id).onchange = renderGroups;
