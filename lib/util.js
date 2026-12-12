'use strict';
const pad = n => String(n).padStart(2, '0');
const fmtDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDate = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return fmtDate(d); };
function isoWeek(s) {
  const d = parseDate(s);
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return { year: y, kw: w };
}
const weekKey = (y, k) => `${y}-W${pad(k)}`;
function parseKey(key) { const m = /^(\d{4})-W(\d{2})$/.exec(String(key)); return m ? { year: +m[1], kw: +m[2] } : null; }
function mondayOf(y, k) {
  const j4 = new Date(Date.UTC(y, 0, 4));
  const day = j4.getUTCDay() || 7;
  const m = new Date(j4);
  m.setUTCDate(j4.getUTCDate() - day + 1 + (k - 1) * 7);
  return `${m.getUTCFullYear()}-${pad(m.getUTCMonth() + 1)}-${pad(m.getUTCDate())}`;
}
function keyForDate(s) { const w = isoWeek(s); return weekKey(w.year, w.kw); }
function shiftKey(key, n) { const p = parseKey(key); const mon = mondayOf(p.year, p.kw); return keyForDate(addDays(mon, n * 7)); }
function daysBetween(a, b) { return Math.round((parseDate(b) - parseDate(a)) / 86400000); }
const nowStamp = d => `${fmtDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
module.exports = { pad, fmtDate, parseDate, addDays, isoWeek, weekKey, parseKey, mondayOf, keyForDate, shiftKey, daysBetween, nowStamp };
