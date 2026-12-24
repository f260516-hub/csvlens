// RFC 4180 CSV parsing with delimiter sniffing, plus column type inference.

export function sniffDelimiter(text) {
  const sample = text.slice(0, 20000);
  const lines = [];
  let cur = '', q = false;
  for (const ch of sample) {
    if (ch === '"') q = !q;
    if (ch === '\n' && !q) { lines.push(cur); cur = ''; if (lines.length >= 20) break; } else cur += ch;
  }
  if (cur && lines.length < 20) lines.push(cur);
  let best = ',', bestScore = -1;
  for (const d of [',', ';', '\t', '|']) {
    const counts = lines.filter((l) => l.trim()).map((l) => { let n = 0, inq = false; for (const c of l) { if (c === '"') inq = !inq; else if (c === d && !inq) n++; } return n; });
    if (!counts.length || counts[0] === 0) continue;
    const consistent = counts.filter((c) => c === counts[0]).length / counts.length;
    const score = consistent * 10 + Math.min(counts[0], 50) / 50;
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

export function parseCSV(text, delimiter = null) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // byte order mark
  const d = delimiter || sniffDelimiter(text);
  const rows = [];
  let row = [], field = '', i = 0, inQuotes = false, fieldStarted = false;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"' && !fieldStarted) { inQuotes = true; fieldStarted = true; i++; continue; }
    if (c === d) { row.push(field); field = ''; fieldStarted = false; i++; continue; }
    if (c === '\r' || c === '\n') {
      row.push(field); field = ''; fieldStarted = false;
      if (!(row.length === 1 && row[0] === '')) rows.push(row);
      row = [];
      i += c === '\r' && text[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    field += c; fieldStarted = true; i++;
  }
  if (field !== '' || fieldStarted || row.length) { row.push(field); if (!(row.length === 1 && row[0] === '')) rows.push(row); }
  if (!rows.length) return { delimiter: d, columns: [], rows: [] };
  // Header: make names unique and non-empty.
  const seen = new Map();
  const columns = rows[0].map((h, k) => {
    let name = h.trim() || `column_${k + 1}`;
    if (seen.has(name)) { const c = seen.get(name) + 1; seen.set(name, c); name = `${name}_${c}`; } else seen.set(name, 1);
    return name;
  });
  const body = rows.slice(1).map((r) => {
    if (r.length < columns.length) return r.concat(new Array(columns.length - r.length).fill(''));
    return r.slice(0, columns.length);
  });
  return { delimiter: d, columns, rows: body };
}

const MISSING = new Set(['', 'na', 'n/a', 'null', 'none', 'nan', '-', '?']);
export const isMissing = (s) => MISSING.has(String(s).trim().toLowerCase());

export function parseNumber(s) {
  let t = String(s).trim();
  if (!t) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); } // accounting negatives (1,234)
  t = t.replace(/^[$€£¥₹]|^Rs\.?\s?|^PKR\s?/i, '').replace(/[$€£¥₹%]$/, '').trim();
  if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');           // 1,234,567.89
  else if (/^[-+]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.'); // 1.234.567,89
  else if (/^[-+]?\d+,\d+$/.test(t)) t = t.replace(',', '.');                         // 3,5
  if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t)) return NaN;
  const v = Number(t);
  return neg ? -v : v;
}

export function parseDate(s) {
  const t = String(s).trim();
  let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(t))) return Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t))) {
    // Ambiguous d/m vs m/d: if the first part can't be a month, it is a day.
    let a = +m[1], b = +m[2];
    const [day, month] = a > 12 ? [a, b] : b > 12 ? [b, a] : [a, b]; // default day/month (as used in Pakistan, UK, EU)
    return Date.UTC(+m[3], month - 1, day);
  }
  return NaN;
}

// Infer each column's type from its values: number, date, boolean, category or text.
export function inferTypes(columns, rows) {
  return columns.map((name, c) => {
    const vals = rows.map((r) => r[c]).filter((v) => !isMissing(v));
    const n = vals.length;
    if (!n) return { name, type: 'text' };
    const ok = (f) => vals.filter((v) => f(v)).length / n;
    if (ok((v) => /^(true|false|yes|no|y|n|0|1)$/i.test(v.trim())) === 1 && new Set(vals.map((v) => v.trim().toLowerCase())).size <= 2 && !vals.every((v) => /^[01]$/.test(v.trim()))) return { name, type: 'boolean' };
    if (ok((v) => !Number.isNaN(parseNumber(v))) >= 0.95) return { name, type: 'number' };
    if (ok((v) => !Number.isNaN(parseDate(v))) >= 0.95) return { name, type: 'date' };
    const unique = new Set(vals).size;
    if (unique <= Math.max(20, n * 0.05) && unique < n) return { name, type: 'category' };
    return { name, type: 'text' };
  });
}

// Typed column arrays: numbers as Float64Array with NaN for missing, dates as epoch ms.
export function typedColumns(types, rows) {
  return types.map((t, c) => {
    if (t.type === 'number') return Float64Array.from(rows, (r) => (isMissing(r[c]) ? NaN : parseNumber(r[c])));
    if (t.type === 'date') return Float64Array.from(rows, (r) => (isMissing(r[c]) ? NaN : parseDate(r[c])));
    if (t.type === 'boolean') return rows.map((r) => (isMissing(r[c]) ? null : /^(true|yes|y|1)$/i.test(r[c].trim())));
    return rows.map((r) => (isMissing(r[c]) ? null : r[c]));
  });
}
