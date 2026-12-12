'use strict';
// Wöpke Catering – Kantine, Bestellportal und Admin. Keine externen Abhängigkeiten (Node 22.13+).
const _emit = process.emitWarning;
process.emitWarning = function (w, ...a) { if (String(w && w.message || w).includes('SQLite')) return; return _emit.call(process, w, ...a); };
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const D = require('./lib/db');
const U = require('./lib/util');
const { q } = D;

const PORT = +process.env.PORT || 8080;
const PUBLIC = path.join(__dirname, 'public');
const UPLOADS = path.join(D.DATA, 'uploads');
D.init();

// ---------- helpers ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.apk': 'application/vnd.android.package-archive', '.ipa': 'application/octet-stream', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };
const HDR = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; connect-src 'self'; media-src 'self' blob:; frame-ancestors 'self'",
};
class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const bad = (m) => new HttpError(400, m);
function send(res, code, body, headers = {}) { res.writeHead(code, { ...HDR, ...headers }); res.end(body); }
function json(res, code, obj) { send(res, code, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); }
function readBody(req, limit = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > limit) { reject(new HttpError(413, 'Datei zu groß')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { if (!n) return resolve({}); try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(bad('Ungültige Daten')); } });
    req.on('error', reject);
  });
}
const parseCookies = h => Object.fromEntries(String(h || '').split(';').map(s => s.trim().split('=')).filter(a => a[0]).map(a => [a[0], decodeURIComponent(a.slice(1).join('='))]));
const isLocal = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const clientIp = req => req.socket.remoteAddress || '';
const money = c => (c / 100).toFixed(2).replace('.', ',') + ' €';
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const int = (v, d = 0) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : d; };
const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

// ---------- sessions ----------
function startSession(req, res, user) {
  const token = crypto.randomBytes(32).toString('hex');
  const days = user.role === 'kunde' ? 30 : 3;
  const exp = new Date(Date.now() + days * 86400000);
  q.run('insert into sessions(token,user_id,expires) values(?,?,?)', token, user.id, exp.toISOString());
  const secure = (req.headers['x-forwarded-proto'] === 'https') ? '; Secure' : '';
  res.setHeader('Set-Cookie', `wsid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${days * 86400}${secure}`);
}
function sessionUser(req) {
  const t = parseCookies(req.headers.cookie).wsid;
  if (!t) return null;
  const s = q.get('select * from sessions where token=?', t);
  if (!s || new Date(s.expires) < new Date()) { if (s) q.run('delete from sessions where token=?', t); return null; }
  const u = q.get('select * from users where id=? and active=1', s.user_id);
  return u ? { ...u, _token: t } : null;
}
setInterval(() => { try { q.run('delete from sessions where expires < ?', new Date().toISOString()); } catch {} }, 3600000).unref();
const fails = new Map();
function throttled(ip) { const f = fails.get(ip); return f && f.n >= 10 && Date.now() < f.until; }
function failed(ip) { const f = fails.get(ip) || { n: 0, until: 0 }; f.n++; f.until = Date.now() + 10 * 60000; fails.set(ip, f); }
const weakAdmin = () => { const u = q.get("select * from users where login='0000'"); return !!(u && D.checkPw('0000', u.pass_hash)); };
function publicUser(u) {
  if (!u) return null;
  const g0 = u.group_id ? q.get('select name,discount_pct,rang from groups where id=?', u.group_id) : null;
  const g = g0 && { ...g0, top: g0.rang > 0 && g0.rang >= q.get('select max(rang) m from groups').m };
  return { id: u.id, login: u.login, name: u.name, email: u.email, role: u.role, group: g, balance_cents: u.balance_cents, card_uid: u.card_uid, kundennr: u.kundennr, pin: u.pin, station_id: u.station_id, weak_pw: u.login === '0000' && D.checkPw('0000', u.pass_hash) };
}

// ---------- ordering logic ----------
const orderCfg = () => D.getSetting('order');
function dayOpen(date) {
  const c = orderCfg();
  const [hh, mm] = String(c.cutoff_time || '12:00').split(':').map(Number);
  const d = U.parseDate(date); d.setDate(d.getDate() - int(c.cutoff_days_before, 1)); d.setHours(hh || 0, mm || 0, 0, 0);
  return D.now() < d;
}
function calcPrice(user, dishPrice, date, createdAt, n, codeRow) {
  const c = orderCfg(); let pct = 0; const info = [];
  const g = user.group_id ? q.get('select * from groups where id=?', user.group_id) : null;
  if (g && g.discount_pct > 0) { pct += g.discount_pct; info.push(`${g.name} −${g.discount_pct}%`); }
  if (n >= c.paket_min_days && c.paket_pct > 0) { pct += c.paket_pct; info.push(`Wochenpaket −${c.paket_pct}%`); }
  if (c.frueh_pct > 0 && U.daysBetween(String(createdAt).slice(0, 10), date) >= c.frueh_days) { pct += c.frueh_pct; info.push(`Frühbucher −${c.frueh_pct}%`); }
  if (codeRow && codeRow.kind === 'prozent') { pct += codeRow.value; info.push(`Code ${codeRow.code} −${codeRow.value}%`); }
  pct = Math.min(pct, 100);
  let disc = Math.round(dishPrice * pct / 100);
  if (codeRow && codeRow.kind === 'betrag') { const b = Math.min(Math.round(codeRow.value * 100), dishPrice - disc); disc += b; info.push(`Code ${codeRow.code} −${money(b)}`); }
  return { discount: disc, final: dishPrice - disc, info: info.join(' · ') };
}
function repriceWeek(userId, weekKey) {
  const user = q.get('select * from users where id=?', userId);
  const items = q.all("select * from order_items where user_id=? and week_key=? and status='bestellt'", userId, weekKey);
  for (const it of items) {
    const dish = q.get('select price_cents from dishes where id=?', it.dish_id);
    const cr = it.code_used ? q.get('select * from discount_codes where code=?', it.code_used) : null;
    const r = calcPrice(user, dish.price_cents, it.date, it.created_at, items.length, cr);
    q.run('update order_items set price_cents=?, discount_cents=?, final_cents=?, discount_info=? where id=?', dish.price_cents, r.discount, r.final, r.info, it.id);
  }
}
const ITEM_SQL = `select i.*, d.name dish_name, d.vegetarisch, d.slot, s.name station_name, u.name user_name, u.login user_login, g.name group_name
  from order_items i join dishes d on d.id=i.dish_id join users u on u.id=i.user_id left join stations s on s.id=i.station_id left join groups g on g.id=u.group_id`;
function myItems(userId, where = '', ...p) { return q.all(`${ITEM_SQL} where i.user_id=? ${where} order by i.date`, userId, ...p); }
function loadWeek(key, allowDraft) {
  const w = q.get('select * from weeks where week_key=?', key);
  if (!w || (w.status !== 'veroeffentlicht' && !allowDraft)) return null;
  const dishes = q.all('select * from dishes where week_key=? order by day, slot', key);
  const days = [];
  for (let d = 0; d < 5; d++) { const date = U.addDays(w.monday, d); days.push({ day: d, date, open: dayOpen(date), dishes: dishes.filter(x => x.day === d) }); }
  return { key: w.week_key, kw: w.kw, year: w.year, monday: w.monday, status: w.status, note: w.note, days };
}

// ---------- ausgabe (Abholkontrolle) ----------
function resolveScan(input) {
  let s = str(input, 80); if (!s) return null;
  s = s.replace(/^W1:/i, '');
  // Ersatz, wenn der QR-Code nicht geht: 6-stellige Bestell-PIN (nur heute) ...
  if (/^\d{6}$/.test(s)) {
    const it = q.get("select * from order_items where pin=? and date=? and status='bestellt'", s, D.today());
    return it ? { user: q.get('select * from users where id=?', it.user_id), item: it } : null;
  }
  // ... oder Kundennummer + persönliche PIN, z. B. K12345 4711 (auch als Kunden-QR)
  const km = /^(K\d{5})\s*[-:.\s]\s*(\d{4})$/i.exec(s);
  if (km) { const u = q.get('select * from users where kundennr=? and active=1', km[1].toUpperCase()); return u && u.pin === km[2] ? { user: u } : null; }
  const item = q.get('select * from order_items where code=?', s.toUpperCase());
  if (item) return { user: q.get('select * from users where id=?', item.user_id), item };
  const uid = s.replace(/[^0-9a-zA-Z]/g, '').toUpperCase();
  let user = uid ? q.get('select * from users where upper(card_uid)=?', uid) : null;
  if (!user) user = q.get('select * from users where upper(login)=? or upper(email)=?', s.toUpperCase(), s.toUpperCase());
  return user ? { user } : null;
}
function scanLog(input, result, userId, stationId, by) { q.run('insert into scan_log(ts,input,result,user_id,station_id,by_user) values(?,?,?,?,?,?)', U.nowStamp(D.now()), str(input, 80), result, userId || null, stationId || null, by); }

// ---------- Selbsttest (eigene Datenbank selftest.db) ----------
const ST = require('./lib/selftest');
const stCtx = () => ({ D, q, resolveScan, calcPrice, orderCfg, PUBLIC, UPLOADS, verifyBelege, taxCfg });
// ---------- routes ----------
const routes = [];
const strip = o => JSON.parse(JSON.stringify(o, (k, v) => k === 'pin' ? undefined : v));
function R(method, pattern, auth, fn) {
  // Datenschutz: PINs der Kunden werden dem Personal (Ausgabe, Bestellliste) nie angezeigt
  if (pattern.startsWith('/api/ausgabe/') || pattern === '/api/admin/orders') { const f0 = fn; fn = (c) => strip(f0(c)); }
  const keys = []; const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, auth, fn });
}
const ROLE_OK = { any: () => true, user: u => !!u, staff: u => u && (u.role === 'admin' || u.role === 'ausgabe'), admin: u => u && u.role === 'admin' };

// ----- public -----
R('GET', '/api/public', 'any', () => {
  const cur = U.keyForDate(D.today());
  const weeks = q.all("select week_key key, kw, year, monday from weeks where status='veroeffentlicht' order by week_key desc");
  const o = orderCfg();
  return {
    firma: D.getSetting('firma'), apk: fs.existsSync(path.join(PUBLIC, 'downloads', 'woepke-test.apk')), today: D.today(), kwNow: cur, mode: D.getSetting('mode'), simulated: !!D.getSetting('sim_now'),
    content: { hero: D.getContent('hero'), catering: D.getContent('catering'), studio: D.getContent('studio'), recht: D.getContent('recht') },
    photos: q.all('select id,file,title,event_date,kind from photos order by sort, id'), weeks,
    order: { registration: !!o.registration, cutoff_days_before: o.cutoff_days_before, cutoff_time: o.cutoff_time, frueh_days: o.frueh_days, frueh_pct: o.frueh_pct, paket_min_days: o.paket_min_days, paket_pct: o.paket_pct },
  };
});
R('GET', '/api/week/:key', 'any', (c) => {
  const w = loadWeek(c.params.key, c.user && c.user.role === 'admin');
  if (!w) throw new HttpError(404, 'Diese Woche ist nicht veröffentlicht.');
  return w;
});
R('POST', '/api/register', 'any', (c) => {
  if (!orderCfg().registration) throw new HttpError(403, 'Registrierung ist zurzeit geschlossen.');
  const name = str(c.body.name, 80), email = str(c.body.email, 120).toLowerCase(), pw = String(c.body.password || '');
  if (name.length < 2) throw bad('Bitte Namen angeben.');
  if (!emailOk(email)) throw bad('Bitte gültige E-Mail angeben.');
  if (pw.length < 6) throw bad('Das Passwort braucht mindestens 6 Zeichen.');
  if (q.get('select 1 from users where login=? or lower(email)=?', email, email)) throw bad('Diese E-Mail ist schon registriert.');
  const g = q.get("select id from groups where name='Standard'");
  const r = q.run('insert into users(login,name,email,pass_hash,role,group_id,created_at) values(?,?,?,?,?,?,?)', email, name, email, D.hashPw(pw), 'kunde', g ? g.id : null, U.nowStamp(D.now()));
  D.ensureIds();
  const u = q.get('select * from users where id=?', r.id);
  startSession(c.req, c.res, u);
  return { user: publicUser(u), welcome: true };
});
R('POST', '/api/login', 'any', (c) => {
  const ip = clientIp(c.req);
  if (throttled(ip)) throw new HttpError(429, 'Zu viele Versuche. Bitte in 10 Minuten erneut probieren.');
  const l = str(c.body.login, 120).toLowerCase(), pw = String(c.body.password || '');
  const u = l ? q.get('select * from users where (lower(login)=? or lower(email)=?) and active=1', l, l) : null;
  if (!u || !D.checkPw(pw, u.pass_hash)) { failed(ip); throw new HttpError(401, 'Name oder Passwort stimmt nicht.'); }
  if (D.getSetting('mode') === 'live' && u.login === '0000' && D.checkPw('0000', u.pass_hash) && !isLocal(c.req))
    throw new HttpError(403, 'Testzugang im Live-Betrieb gesperrt. Bitte am Mini-PC selbst anmelden und das Passwort ändern.');
  fails.delete(ip);
  startSession(c.req, c.res, u);
  return { user: publicUser(u) };
});
R('POST', '/api/logout', 'any', (c) => { if (c.user) q.run('delete from sessions where token=?', c.user._token); c.res.setHeader('Set-Cookie', 'wsid=; HttpOnly; Path=/; Max-Age=0'); return { ok: true }; });
R('GET', '/api/me', 'any', (c) => ({ user: publicUser(c.user) }));
R('POST', '/api/my/delete', 'user', (c) => {
  if (c.user.role !== 'kunde') throw bad('Nur Kundenkonten können hier gelöscht werden.');
  if (!D.checkPw(String(c.body.password || ''), c.user.pass_hash)) throw bad('Das Passwort stimmt nicht.');
  q.tx(() => {
    q.run("delete from order_items where user_id=? and status='bestellt'", c.user.id);
    q.run('delete from sessions where user_id=?', c.user.id);
    q.run("update users set name='Gelöschter Kunde', email=null, login='geloescht-'||id, pass_hash='-', card_uid=null, pin=null, kundennr=null, active=0 where id=?", c.user.id);
  });
  return { ok: true };
});
R('POST', '/api/my/password', 'user', (c) => {
  const oldp = String(c.body.old || ''), np = String(c.body.new || '');
  if (!D.checkPw(oldp, c.user.pass_hash)) throw bad('Das alte Passwort stimmt nicht.');
  if (np.length < (D.getSetting('mode') === 'live' && c.user.role !== 'kunde' ? 8 : 6)) throw bad('Das neue Passwort ist zu kurz (Live-Betrieb: mindestens 8 Zeichen für Mitarbeiter).');
  if (np === '0000') throw bad('Bitte nicht 0000 verwenden.');
  q.run('update users set pass_hash=? where id=?', D.hashPw(np), c.user.id);
  return { ok: true };
});
R('GET', '/api/my/orders', 'user', (c) => {
  const w = c.query.get('week');
  return { items: myItems(c.user.id, 'and i.week_key=?', w) };
});
R('GET', '/api/my/history', 'user', (c) => ({ items: q.all(`${ITEM_SQL} where i.user_id=? order by i.date desc limit 80`, c.user.id) }));
R('POST', '/api/my/orders', 'user', (c) => {
  const key = str(c.body.week, 10), picks = c.body.picks && typeof c.body.picks === 'object' ? c.body.picks : {};
  const w = q.get('select * from weeks where week_key=?', key);
  if (!w || (w.status !== 'veroeffentlicht' && c.user.role !== 'admin')) throw bad('Diese Woche ist nicht veröffentlicht.');
  let codeRow = null; const codeIn = str(c.body.code, 40);
  if (codeIn) {
    codeRow = q.get('select * from discount_codes where upper(code)=upper(?) and active=1', codeIn);
    if (!codeRow || (codeRow.valid_to && codeRow.valid_to < D.today())) throw bad('Dieser Rabattcode ist ungültig.');
  }
  const errors = []; let newN = 0, newSum = 0;
  q.tx(() => {
    for (let d = 0; d < 5; d++) {
      const date = U.addDays(w.monday, d);
      if (!(date in picks)) continue;
      const want = picks[date] ? int(picks[date]) : 0;
      const ex = q.get('select * from order_items where user_id=? and date=?', c.user.id, date);
      const label = `${['Mo', 'Di', 'Mi', 'Do', 'Fr'][d]} ${date.slice(8)}.${date.slice(5, 7)}.`;
      if (ex && ex.status !== 'bestellt') { if (ex.dish_id !== want) errors.push(`${label}: schon ausgegeben, nicht mehr änderbar.`); continue; }
      if (ex && ex.dish_id === want) continue;
      if (!want) { if (ex) { if (!dayOpen(date) && c.user.role !== 'admin') errors.push(`${label}: Bestellschluss vorbei, nicht mehr stornierbar.`); else q.run('delete from order_items where id=?', ex.id); } continue; }
      const dish = q.get('select * from dishes where id=? and week_key=? and day=?', want, key, d);
      if (!dish) { errors.push(`${label}: Gericht nicht gefunden.`); continue; }
      if (!dayOpen(date) && c.user.role !== 'admin') { errors.push(`${label}: Bestellschluss vorbei.`); continue; }
      if (ex) q.run('update order_items set dish_id=? where id=?', dish.id, ex.id);
      else { q.run('insert into order_items(user_id,dish_id,week_key,date,station_id,code,price_cents,final_cents,created_at) values(?,?,?,?,?,?,?,?,?)',
        c.user.id, dish.id, key, date, int(c.body.station_id) || c.user.station_id || null, D.newCode(), dish.price_cents, dish.price_cents, U.nowStamp(D.now())); newN++; newSum += dish.price_cents; }
    }
    D.ensureIds();
    if (newN && c.user.login !== 'admin-testkarte') notify('bestellung', `Neue Bestellung: ${c.user.name} hat ${newN} Tag${newN > 1 ? 'e' : ''} bestellt (ca. ${money(newSum)})`, 'orders');
    if (codeRow) q.run("update order_items set code_used=? where user_id=? and week_key=? and status='bestellt'", codeRow.code, c.user.id, key);
    repriceWeek(c.user.id, key);
  });
  const items = myItems(c.user.id, 'and i.week_key=?', key);
  return { ok: !errors.length, errors, items, total_cents: items.reduce((s, i) => s + i.final_cents, 0) };
});
R('DELETE', '/api/my/orders/:id', 'user', (c) => {
  const it = q.get('select * from order_items where id=? and user_id=?', +c.params.id, c.user.id);
  if (!it) throw new HttpError(404, 'Nicht gefunden.');
  if (it.status !== 'bestellt') throw bad('Schon ausgegeben.');
  if (!dayOpen(it.date)) throw bad('Bestellschluss vorbei.');
  q.run('delete from order_items where id=?', it.id); repriceWeek(c.user.id, it.week_key);
  return { ok: true };
});
R('POST', '/api/catering-request', 'any', (c) => {
  const b = c.body; const name = str(b.name, 80), email = str(b.email, 120);
  if (name.length < 2 || !emailOk(email)) throw bad('Bitte Name und gültige E-Mail angeben.');
  q.run('insert into requests(ts,name,email,art,date,persons,message) values(?,?,?,?,?,?,?)', U.nowStamp(D.now()), name, email, str(b.art, 80), str(b.date, 20), str(b.persons, 10), str(b.message, 2000));
  q.run('insert into outbox(ts,to_addr,subject,body) values(?,?,?,?)', U.nowStamp(D.now()), D.getSetting('firma').email, `Neue Cateringanfrage von ${name}`, `${name} <${email}>\nArt: ${str(b.art, 80)}\nDatum: ${str(b.date, 20)}\nPersonen: ${str(b.persons, 10)}\n\n${str(b.message, 2000)}`);
  return { ok: true };
});
R('POST', '/api/newsletter', 'any', (c) => {
  const email = str(c.body.email, 120).toLowerCase();
  if (!emailOk(email)) throw bad('Bitte gültige E-Mail angeben.');
  if (c.body.action === 'ab') { q.run('update newsletter set active=0 where email=?', email); return { ok: true, msg: 'Du wurdest abgemeldet.' }; }
  q.run('insert into newsletter(email,ts,active) values(?,?,1) on conflict(email) do update set active=1', email, U.nowStamp(D.now()));
  q.run('insert into outbox(ts,to_addr,subject,body) values(?,?,?,?)', U.nowStamp(D.now()), email, 'Anmeldung Tageskarte per E-Mail', 'Du bekommst ab jetzt jede Woche die Wochenkarte der Kantine.');
  return { ok: true, msg: 'Danke, du bist angemeldet.' };
});

// ----- ausgabe terminal (admin + ausgabe) -----
R('GET', '/api/ausgabe/info', 'staff', () => ({ stations: q.all('select * from stations order by id'), today: D.today(), simulated: !!D.getSetting('sim_now'), virtual: D.getSetting('virtual') }));
R('POST', '/api/ausgabe/scan', 'staff', (c) => {
  const input = str(c.body.input, 80), station = int(c.body.station_id) || null;
  if (ST.isSelftestInput(stCtx(), input)) { scanLog('SELFTEST', 'Selbsttest gestartet', null, station, c.user.id); return { ok: true, selftest: true, message: 'Selbsttest' }; }
  const r = resolveScan(input);
  if (!r) { scanLog(input, 'unbekannt', null, station, c.user.id); return { ok: false, message: 'Unbekannter Code, falsche PIN oder unbekannte Karte.' }; }
  const t = D.today();
  const items = q.all(`${ITEM_SQL} where i.user_id=? and i.date=? order by i.id`, r.user.id, t);
  let message = '', ok = true;
  if (r.item && r.item.date !== t) { ok = false; message = `Dieser Code gilt für den ${r.item.date.slice(8)}.${r.item.date.slice(5, 7)}., nicht für heute.`; }
  else if (!items.length) { ok = false; message = 'Für heute ist keine Vorbestellung vorhanden.'; }
  else if (items.every(i => i.status === 'abgeholt')) { ok = false; message = `Schon ausgegeben um ${String(items[0].picked_at || '').slice(11, 16)} Uhr.`; }
  scanLog(input, ok ? 'ok' : message, r.user.id, station, c.user.id);
  const due = items.filter(i => i.status === 'bestellt').reduce((s, i) => s + i.final_cents, 0);
  return { ok, message, user: { id: r.user.id, name: r.user.name, group: r.user.group_id ? q.get('select name from groups where id=?', r.user.group_id).name : '', group_top: !!(r.user.group_id && q.get('select 1 from groups where id=? and rang>0 and rang>=(select max(rang) from groups)', r.user.group_id)), balance_cents: r.user.balance_cents, card_uid: r.user.card_uid }, items, due_cents: due };
});
R('POST', '/api/ausgabe/confirm', 'staff', (c) => {
  const ids = (Array.isArray(c.body.item_ids) ? c.body.item_ids : []).map(int).filter(Boolean);
  const paid = str(c.body.paid, 20), station = int(c.body.station_id) || null;
  if (!ids.length) throw bad('Nichts ausgewählt.');
  if (!['bar', 'karte', 'guthaben', 'rechnung', 'bezahlt'].includes(paid)) throw bad('Bitte Zahlart wählen.');
  return q.tx(() => {
    const items = ids.map(id => q.get('select * from order_items where id=?', id)).filter(Boolean);
    if (!items.length || new Set(items.map(i => i.user_id)).size !== 1) throw bad('Ungültige Auswahl.');
    if (items.some(i => i.status !== 'bestellt')) throw bad('Eine Bestellung wurde schon ausgegeben.');
    if (items.some(i => i.date !== D.today()) && c.user.role !== 'admin') throw bad('Nur Bestellungen von heute.');
    const sum = items.reduce((s, i) => s + i.final_cents, 0);
    if (paid === 'guthaben') {
      const u = q.get('select * from users where id=?', items[0].user_id);
      if (u.balance_cents < sum) throw bad(`Guthaben reicht nicht (${money(u.balance_cents)} von ${money(sum)}).`);
      q.run('update users set balance_cents=balance_cents-? where id=?', sum, u.id);
      q.run('insert into ledger(user_id,ts,amount_cents,reason) values(?,?,?,?)', u.id, U.nowStamp(D.now()), -sum, 'Essen abgeholt');
    }
    for (const i of items) q.run("update order_items set status='abgeholt', paid=?, picked_at=?, picked_station=? where id=?", paid, U.nowStamp(D.now()), station, i.id);
    scanLog('confirm:' + ids.join(','), 'ausgegeben ' + paid, items[0].user_id, station, c.user.id);
    const bid = createBeleg(items, paid, station, c.user.name, U.nowStamp(D.now()));
    return { ok: true, sum_cents: sum, beleg_id: bid };
  });
});
// ----- Online-Anzeige und Offline-Betrieb des Terminals -----
R('GET', '/api/ping', 'any', () => ({ ok: true, t: Date.now(), today: D.today() }));
R('GET', '/api/ausgabe/offline-snapshot', 'staff', () => {
  const sha = x => require('node:crypto').createHash('sha256').update(x).digest('hex'), t = D.today();
  const rows = q.all(`select i.id,i.code,i.pin,i.user_id,i.final_cents,i.status,d.name dish_name,d.vegetarisch,u.name user_name,u.kundennr,u.pin upin,u.card_uid,u.balance_cents,g.name group_name
    from order_items i join dishes d on d.id=i.dish_id join users u on u.id=i.user_id left join groups g on g.id=u.group_id where i.date=?`, t);
  return { date: t, made: Date.now(), items: rows.map(r => ({ id: r.id, code: r.code, ph: sha('p:' + r.pin), kh: r.kundennr ? sha('k:' + r.kundennr + ' ' + r.upin) : null, uid: r.card_uid, user_id: r.user_id, user_name: r.user_name, group_name: r.group_name, dish_name: r.dish_name, vegetarisch: r.vegetarisch, final_cents: r.final_cents, status: r.status, balance_cents: r.balance_cents })) };
});
R('POST', '/api/ausgabe/sync', 'staff', (c) => {
  const entries = (Array.isArray(c.body.entries) ? c.body.entries : []).slice(0, 500), out = [];
  for (const e of entries) {
    const cid = str(e.cid, 60); if (!cid) { out.push({ cid, ok: false, message: 'Ungültiger Eintrag.' }); continue; }
    const done = q.get('select result from offline_sync where cid=?', cid);
    if (done) { out.push({ cid, ok: true, message: 'Schon synchronisiert.', dup: true }); continue; }
    let res;
    try {
      const ids = (Array.isArray(e.item_ids) ? e.item_ids : []).map(int).filter(Boolean), paid = str(e.paid, 20);
      if (!ids.length || !['bar', 'karte', 'guthaben', 'rechnung', 'bezahlt'].includes(paid)) throw new Error('Ungültige Angaben.');
      const when = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(String(e.ts)) ? e.ts : U.nowStamp(D.now());
      res = q.tx(() => {
        const items = ids.map(id => q.get('select * from order_items where id=?', id)).filter(Boolean);
        if (!items.length || new Set(items.map(i => i.user_id)).size !== 1) throw new Error('Bestellung nicht gefunden.');
        if (items.some(i => i.status !== 'bestellt')) throw new Error('Konflikt: war am Server schon ausgegeben.');
        const sum = items.reduce((s, i) => s + i.final_cents, 0);
        if (paid === 'guthaben') { const u = q.get('select * from users where id=?', items[0].user_id); if (u.balance_cents < sum) throw new Error('Konflikt: Guthaben reicht nicht.'); q.run('update users set balance_cents=balance_cents-? where id=?', sum, u.id); q.run('insert into ledger(user_id,ts,amount_cents,reason) values(?,?,?,?)', u.id, when, -sum, 'Essen abgeholt (offline)'); }
        for (const i of items) q.run("update order_items set status='abgeholt', paid=?, picked_at=?, picked_station=? where id=?", paid, when, int(e.station_id) || null, i.id);
        scanLog('offline:' + ids.join(','), 'offline ausgegeben ' + paid, items[0].user_id, int(e.station_id) || null, c.user.id);
        createBeleg(items, paid, int(e.station_id) || null, c.user.name + ' (offline)', when);
        return 'ok';
      });
      q.run('insert into offline_sync(cid,ts,result) values(?,?,?)', cid, U.nowStamp(D.now()), res);
      out.push({ cid, ok: true, message: 'Übernommen.' });
    } catch (err) {
      q.run('insert or ignore into offline_sync(cid,ts,result) values(?,?,?)', cid, U.nowStamp(D.now()), 'konflikt: ' + err.message);
      scanLog('offline-sync', 'Sync-Konflikt: ' + err.message, null, null, c.user.id);
      out.push({ cid, ok: false, message: err.message });
    }
  }
  return { results: out };
});
R('POST', '/api/ausgabe/selftest', 'staff', (c) => ST.run(stCtx(), 'Scan/Terminal von ' + c.user.name));
R('GET', '/api/admin/selftest', 'admin', () => { const u = ST.ensureCard(stCtx()); return { card: { code: ST.cardCode(stCtx()), name: u.name, kundennr: u.kundennr, balance_cents: u.balance_cents }, ...ST.history(D.DATA) }; });
R('GET', '/api/admin/selftest/:id', 'admin', (c) => ({ checks: ST.runChecks(D.DATA, +c.params.id) }));
R('POST', '/api/admin/selftest/newcode', 'admin', () => { D.setSetting('selftest_secret', require('node:crypto').randomBytes(5).toString('hex').toUpperCase()); return { ok: true, code: ST.cardCode(stCtx()) }; });
R('GET', '/api/ausgabe/today', 'staff', () => {
  const t = D.today();
  const rows = q.all(`${ITEM_SQL} where i.date=? order by i.status, u.name`, t);
  return { date: t, bestellt: rows.filter(r => r.status === 'bestellt').length, abgeholt: rows.filter(r => r.status === 'abgeholt').length, items: rows };
});

// ----- admin -----
R('GET', '/api/admin/stats', 'admin', () => {
  const t = D.today(), key = U.keyForDate(t), mon = U.addDays(U.mondayOf(...Object.values(U.parseKey(key))), 0);
  const cnt = (where, ...p) => q.get(`select count(*) n from order_items where ${where}`, ...p).n;
  const week = [];
  for (let d = 0; d < 5; d++) { const date = U.addDays(mon, d); week.push({ date, bestellt: cnt('date=?', date), abgeholt: cnt("date=? and status='abgeholt'", date) }); }
  return {
    today: t, key, mode: D.getSetting('mode'), weak_pw: weakAdmin(), simulated: D.getSetting('sim_now'),
    heute: { bestellt: cnt("date=? and status='bestellt'", t), abgeholt: cnt("date=? and status='abgeholt'", t) },
    nicht_abgeholt_7: cnt("status='bestellt' and date<? and date>=?", t, U.addDays(t, -7)),
    kunden: q.get("select count(*) n from users where role='kunde'").n, requests_neu: q.get("select count(*) n from requests where status='neu'").n,
    newsletter: q.get('select count(*) n from newsletter where active=1').n, weeks_pub: q.get("select count(*) n from weeks where status='veroeffentlicht'").n, week,
    umsatz_woche: q.get("select coalesce(sum(final_cents),0) s from order_items where week_key=? and status!='storniert'", key).s,
  };
});
R('GET', '/api/admin/weeks', 'admin', () => q.all(`select w.*, (select count(*) from dishes where week_key=w.week_key) n_dishes,
  (select count(*) from order_items where week_key=w.week_key) n_items, (select count(*) from order_items where week_key=w.week_key and status='abgeholt') n_picked,
  (select count(*) from order_items where week_key=w.week_key and status='bestellt' and date<?) n_missed,
  (select coalesce(sum(final_cents),0) from order_items where week_key=w.week_key) sum_cents,
  (select group_concat(distinct name) from dishes where week_key=w.week_key and slot=0) names0
  from weeks w order by week_key desc`, D.today()));
R('GET', '/api/admin/week/:key', 'admin', (c) => {
  const p = U.parseKey(c.params.key); if (!p) throw bad('Ungültige Woche.');
  if (!q.get('select 1 from weeks where week_key=?', c.params.key)) q.run("insert into weeks(week_key,year,kw,monday,status) values(?,?,?,?,'entwurf')", c.params.key, p.year, p.kw, U.mondayOf(p.year, p.kw));
  const w = q.get('select * from weeks where week_key=?', c.params.key);
  return { ...w, dishes: q.all('select * from dishes where week_key=? order by day, slot', c.params.key), n_items: q.get('select count(*) n from order_items where week_key=?', c.params.key).n };
});
R('PUT', '/api/admin/week/:key', 'admin', (c) => {
  const key = c.params.key; if (!U.parseKey(key)) throw bad('Ungültige Woche.');
  const w = q.get('select * from weeks where week_key=?', key); if (!w) throw new HttpError(404, 'Woche fehlt.');
  const dishes = Array.isArray(c.body.dishes) ? c.body.dishes : [];
  q.tx(() => {
    if (c.body.status) q.run('update weeks set status=? where week_key=?', c.body.status === 'veroeffentlicht' ? 'veroeffentlicht' : 'entwurf', key);
    if (typeof c.body.note === 'string') q.run('update weeks set note=? where week_key=?', str(c.body.note, 300), key);
    const keep = [];
    for (const d of dishes) {
      const day = int(d.day), slot = int(d.slot), name = str(d.name, 120);
      if (day < 0 || day > 4 || slot < 0 || slot > 3) continue;
      const price = Math.max(0, int(d.price_cents));
      const ex = d.id ? q.get('select * from dishes where id=? and week_key=?', int(d.id), key) : q.get('select * from dishes where week_key=? and day=? and slot=?', key, day, slot);
      if (!name) { continue; }
      if (ex) { q.run('update dishes set day=?,slot=?,name=?,beschreibung=?,price_cents=?,vegetarisch=?,allergene=? where id=?', day, slot, name, str(d.beschreibung, 300), price, d.vegetarisch ? 1 : 0, str(d.allergene, 120), ex.id); keep.push(ex.id); }
      else keep.push(q.run('insert into dishes(week_key,day,slot,name,beschreibung,price_cents,vegetarisch,allergene) values(?,?,?,?,?,?,?,?)', key, day, slot, name, str(d.beschreibung, 300), price, d.vegetarisch ? 1 : 0, str(d.allergene, 120)).id);
    }
    for (const old of q.all('select id from dishes where week_key=?', key)) if (!keep.includes(old.id) && !q.get('select 1 from order_items where dish_id=?', old.id)) q.run('delete from dishes where id=?', old.id);
    // Preise der offenen Bestellungen neu rechnen
    for (const u of q.all("select distinct user_id from order_items where week_key=? and status='bestellt'", key)) repriceWeek(u.user_id, key);
  });
  return { ok: true };
});
R('POST', '/api/admin/week/:key/copy', 'admin', (c) => {
  const to = c.params.key, from = str(c.body.from, 10);
  if (!U.parseKey(to) || !U.parseKey(from)) throw bad('Ungültige Woche.');
  const p = U.parseKey(to);
  q.tx(() => {
    q.run("insert or ignore into weeks(week_key,year,kw,monday,status) values(?,?,?,?,'entwurf')", to, p.year, p.kw, U.mondayOf(p.year, p.kw));
    if (q.get('select count(*) n from order_items where week_key=?', to).n) throw bad('In dieser Woche gibt es schon Bestellungen.');
    q.run('delete from dishes where week_key=?', to);
    for (const d of q.all('select * from dishes where week_key=?', from)) q.run('insert into dishes(week_key,day,slot,name,beschreibung,price_cents,vegetarisch,allergene) values(?,?,?,?,?,?,?,?)', to, d.day, d.slot, d.name, d.beschreibung, d.price_cents, d.vegetarisch, d.allergene);
  });
  return { ok: true };
});
R('DELETE', '/api/admin/week/:key', 'admin', (c) => {
  if (q.get('select 1 from order_items where week_key=?', c.params.key)) throw bad('Diese Woche hat Bestellungen und wird archiviert, nicht gelöscht.');
  q.run('delete from dishes where week_key=?', c.params.key); q.run('delete from weeks where week_key=?', c.params.key); return { ok: true };
});
R('GET', '/api/admin/orders', 'admin', (c) => {
  const w = [], p = []; const g = k => c.query.get(k);
  if (g('week')) { w.push('i.week_key=?'); p.push(g('week')); }
  if (g('date')) { w.push('i.date=?'); p.push(g('date')); }
  if (g('station')) { w.push('i.station_id=?'); p.push(+g('station')); }
  if (g('status') === 'nicht') { w.push("i.status='bestellt' and i.date<?"); p.push(D.today()); } else if (g('status')) { w.push('i.status=?'); p.push(g('status')); }
  if (g('q')) { w.push('(u.name like ? or u.login like ?)'); p.push('%' + g('q') + '%', '%' + g('q') + '%'); }
  return q.all(`${ITEM_SQL} ${w.length ? 'where ' + w.join(' and ') : ''} order by i.date desc, u.name limit 500`, ...p);
});
R('PUT', '/api/admin/order/:id', 'admin', (c) => {
  const it = q.get('select * from order_items where id=?', +c.params.id); if (!it) throw new HttpError(404, 'Nicht gefunden.');
  const st = str(c.body.status, 20), paid = str(c.body.paid, 20);
  if (st && ['bestellt', 'abgeholt', 'storniert'].includes(st)) q.run('update order_items set status=?, picked_at=case when ?=\'abgeholt\' then coalesce(picked_at,?) else null end where id=?', st, st, U.nowStamp(D.now()), it.id);
  if (paid && ['offen', 'bar', 'karte', 'guthaben', 'rechnung', 'bezahlt'].includes(paid)) q.run('update order_items set paid=? where id=?', paid, it.id);
  return { ok: true };
});
R('DELETE', '/api/admin/order/:id', 'admin', (c) => { q.run('delete from order_items where id=?', +c.params.id); return { ok: true }; });
R('GET', '/api/admin/kitchen', 'admin', (c) => {
  const date = c.query.get('date') || D.today();
  const rows = q.all(`select d.name dish, d.vegetarisch, coalesce(s.name,'ohne Station') station, count(*) n, sum(i.status='abgeholt') picked from order_items i join dishes d on d.id=i.dish_id left join stations s on s.id=i.station_id
    where i.date=? and i.status!='storniert' group by d.id, s.id order by d.slot, d.name`, date);
  return { date, rows, total: rows.reduce((s, r) => s + r.n, 0) };
});
R('GET', '/api/admin/export', 'admin', (c) => {
  const key = c.query.get('week');
  const rows = q.all(`${ITEM_SQL} ${key ? 'where i.week_key=?' : ''} order by i.date, u.name`, ...(key ? [key] : []));
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = ['Datum;Woche;Name;Gruppe;Gericht;Station;Preis;Rabatt;Endpreis;Status;Zahlart;Abgeholt um'].concat(rows.map(r =>
    [r.date, r.week_key, r.user_name, r.group_name, r.dish_name, r.station_name, (r.price_cents / 100).toFixed(2), (r.discount_cents / 100).toFixed(2), (r.final_cents / 100).toFixed(2), r.status, r.paid, r.picked_at].map(esc).join(';'))).join('\r\n');
  c.raw(200, '﻿' + csv, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="bestellungen-${key || 'alle'}.csv"` });
});
// einfache CRUD-Tabellen
const CRUD = {
  groups: { table: 'groups', fields: { name: 'text', discount_pct: 'num', rang: 'rank' } },
  stations: { table: 'stations', fields: { name: 'text', ort: 'text' } },
  discounts: { table: 'discount_codes', fields: { code: 'code', kind: 'kind', value: 'num', active: 'bool', note: 'text', valid_to: 'text' } },
};
const conv = { rank: v => Math.max(0, Math.min(5, Math.round(Number(v)) || 0)), text: v => str(v, 200), num: v => Number(v) || 0, bool: v => (v ? 1 : 0), code: v => str(v, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, ''), kind: v => (['prozent', 'betrag'].includes(v) ? v : 'prozent') };
for (const [name, cfg] of Object.entries(CRUD)) {
  const cols = Object.keys(cfg.fields);
  R('GET', `/api/admin/${name}`, 'admin', () => q.all(`select * from ${cfg.table} order by id`));
  R('POST', `/api/admin/${name}`, 'admin', (c) => {
    const vals = cols.map(k => conv[cfg.fields[k]](c.body[k]));
    if (!vals[0] && vals[0] !== 0) throw bad('Bitte ausfüllen.');
    try { return { id: q.run(`insert into ${cfg.table}(${cols.join(',')}) values(${cols.map(() => '?').join(',')})`, ...vals).id }; } catch (e) { throw bad('Eintrag gibt es schon.'); }
  });
  R('PUT', `/api/admin/${name}/:id`, 'admin', (c) => {
    const sets = cols.filter(k => k in c.body); if (!sets.length) return { ok: true };
    try { q.run(`update ${cfg.table} set ${sets.map(k => k + '=?').join(',')} where id=?`, ...sets.map(k => conv[cfg.fields[k]](c.body[k])), +c.params.id); } catch (e) { throw bad('Speichern nicht möglich.'); }
    return { ok: true };
  });
  R('DELETE', `/api/admin/${name}/:id`, 'admin', (c) => {
    if (name === 'groups') q.run('update users set group_id=null where group_id=?', +c.params.id);
    if (name === 'stations') { q.run('update users set station_id=null where station_id=?', +c.params.id); q.run('update order_items set station_id=null where station_id=?', +c.params.id); }
    q.run(`delete from ${cfg.table} where id=?`, +c.params.id); return { ok: true };
  });
}
R('GET', '/api/admin/users', 'admin', () => q.all(`select u.id,u.login,u.name,u.email,u.role,u.group_id,u.station_id,u.card_uid,u.kundennr,u.pin,u.balance_cents,u.active,u.demo,u.created_at,
  (select count(*) from order_items where user_id=u.id) n_items from users u order by role, name`));
R('POST', '/api/admin/users/:id/newpin', 'admin', (c) => {
  if (!q.get('select 1 from users where id=?', +c.params.id)) throw new HttpError(404, 'Kunde nicht gefunden.');
  q.run('update users set pin=? where id=?', D.newUserPin(), +c.params.id); return { ok: true, pin: q.get('select pin from users where id=?', +c.params.id).pin };
});
R('POST', '/api/admin/users', 'admin', (c) => {
  const b = c.body, login = str(b.login || b.email, 120).toLowerCase(), name = str(b.name, 80), pw = String(b.password || '');
  if (!login || name.length < 2 || pw.length < 6) throw bad('Name, Login und Passwort (mind. 6 Zeichen) angeben.');
  if (q.get('select 1 from users where login=?', login)) throw bad('Login gibt es schon.');
  const role = ['kunde', 'ausgabe', 'admin'].includes(b.role) ? b.role : 'kunde';
  const uid = str(b.card_uid, 40).replace(/[^0-9a-zA-Z]/g, '').toUpperCase() || null;
  if (uid && q.get('select 1 from users where card_uid=?', uid)) throw bad('Diese Karte ist schon vergeben.');
  return { id: (() => { const r = q.run('insert into users(login,name,email,pass_hash,role,group_id,station_id,card_uid,balance_cents,created_at) values(?,?,?,?,?,?,?,?,?,?)', login, name, str(b.email, 120), D.hashPw(pw), role, int(b.group_id) || null, int(b.station_id) || null, uid, int(b.balance_cents), U.nowStamp(D.now())); D.ensureIds(); return r.id; })() };
});
R('PUT', '/api/admin/users/:id', 'admin', (c) => {
  const id = +c.params.id, b = c.body, u = q.get('select * from users where id=?', id); if (!u) throw new HttpError(404, 'Nicht gefunden.');
  const uid = 'card_uid' in b ? (str(b.card_uid, 40).replace(/[^0-9a-zA-Z]/g, '').toUpperCase() || null) : u.card_uid;
  if (uid && q.get('select 1 from users where card_uid=? and id!=?', uid, id)) throw bad('Diese Karte ist schon vergeben.');
  const role = ['kunde', 'ausgabe', 'admin'].includes(b.role) ? b.role : u.role;
  if (u.role === 'admin' && role !== 'admin' && q.get("select count(*) n from users where role='admin' and active=1").n < 2) throw bad('Es muss mindestens ein Admin bleiben.');
  q.run('update users set name=?, email=?, role=?, group_id=?, station_id=?, card_uid=?, active=? where id=?', str(b.name ?? u.name, 80), str(b.email ?? u.email, 120), role, 'group_id' in b ? (int(b.group_id) || null) : u.group_id, 'station_id' in b ? (int(b.station_id) || null) : u.station_id, uid, 'active' in b ? (b.active ? 1 : 0) : u.active, id);
  if (b.password) { if (String(b.password).length < 6) throw bad('Passwort zu kurz.'); q.run('update users set pass_hash=? where id=?', D.hashPw(b.password), id); q.run('delete from sessions where user_id=?', id); }
  return { ok: true };
});
R('DELETE', '/api/admin/users/:id', 'admin', (c) => {
  const id = +c.params.id; if (id === c.user.id) throw bad('Du kannst dich nicht selbst löschen.');
  if (q.get('select 1 from order_items where user_id=?', id)) { q.run('update users set active=0 where id=?', id); return { ok: true, msg: 'Hat Bestellungen: wurde nur deaktiviert.' }; }
  q.run('delete from sessions where user_id=?', id); q.run('delete from users where id=?', id); return { ok: true };
});
R('POST', '/api/admin/users/:id/topup', 'admin', (c) => {
  const id = +c.params.id, amt = int(c.body.amount_cents); if (!amt) throw bad('Betrag fehlt.');
  q.tx(() => { q.run('update users set balance_cents=balance_cents+? where id=?', amt, id); q.run('insert into ledger(user_id,ts,amount_cents,reason) values(?,?,?,?)', id, U.nowStamp(D.now()), amt, str(c.body.reason, 80) || 'Aufladung (virtuell)'); });
  return { ok: true };
});
R('GET', '/api/admin/ledger/:id', 'admin', (c) => q.all('select * from ledger where user_id=? order by id desc limit 50', +c.params.id));
R('GET', '/api/admin/content', 'admin', () => ({ hero: D.getContent('hero'), catering: D.getContent('catering'), studio: D.getContent('studio'), recht: D.getContent('recht') }));
R('PUT', '/api/admin/content', 'admin', (c) => {
  const b = c.body;
  if (b.hero) D.setContent('hero', { text: str(b.hero.text, 600) });
  if (Array.isArray(b.catering)) D.setContent('catering', b.catering.slice(0, 8).map(x => ({ t: str(x.t, 60), x: str(x.x, 400), c: (Array.isArray(x.c) ? x.c : String(x.c || '').split(',')).map(s => str(s, 30)).filter(Boolean).slice(0, 8) })).filter(x => x.t));
  if (b.studio) D.setContent('studio', Object.fromEntries(['text', 'studio', 'technik', 'buchung'].map(k => [k, str(b.studio[k], 800)])));
  if (b.recht) D.setContent('recht', { impressum: str(b.recht.impressum, 8000), datenschutz: str(b.recht.datenschutz, 20000) });
  return { ok: true };
});
R('POST', '/api/admin/photos', 'admin', (c) => {
  const m = /^data:image\/jpeg;base64,(.+)$/s.exec(String(c.body.dataUrl || '')); if (!m) throw bad('Es werden nur JPG-Bilder angenommen (der Admin-Bereich wandelt automatisch um).');
  const buf = Buffer.from(m[1], 'base64'); if (buf.length > 3 * 1024 * 1024) throw bad('Bild ist größer als 3 MB.');
  if (!(buf[0] === 0xff && buf[1] === 0xd8)) throw bad('Das ist kein gültiges JPG.');
  const kind = c.body.kind === 'studio' ? 'studio' : 'event';
  const n = q.get('select count(*) n from photos where kind=?', kind).n;
  if (kind === 'event' && n >= 20) throw bad('Es sind höchstens 20 Event-Fotos erlaubt. Bitte zuerst eines löschen.');
  if (kind === 'studio' && n >= 8) throw bad('Es sind höchstens 8 Studio-Fotos erlaubt. Bitte zuerst eines löschen.');
  const file = `p${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}.jpg`;
  fs.writeFileSync(path.join(UPLOADS, file), buf);
  const sort = (q.get('select coalesce(max(sort),0)+1 s from photos').s);
  return { id: q.run('insert into photos(file,title,event_date,kind,sort) values(?,?,?,?,?)', file, str(c.body.title, 120), str(c.body.event_date, 12), kind, sort).id, bytes: buf.length };
});
R('PUT', '/api/admin/photos/:id', 'admin', (c) => { q.run('update photos set title=?, event_date=?, kind=?, sort=coalesce(?,sort) where id=?', str(c.body.title, 120), str(c.body.event_date, 12), c.body.kind === 'studio' ? 'studio' : 'event', c.body.sort == null ? null : int(c.body.sort), +c.params.id); return { ok: true }; });
R('DELETE', '/api/admin/photos/:id', 'admin', (c) => { const p = q.get('select * from photos where id=?', +c.params.id); if (p) { try { fs.unlinkSync(path.join(UPLOADS, p.file)); } catch {} q.run('delete from photos where id=?', p.id); } return { ok: true }; });
R('GET', '/api/admin/requests', 'admin', () => q.all('select * from requests order by id desc limit 200'));
R('PUT', '/api/admin/requests/:id', 'admin', (c) => { q.run('update requests set status=? where id=?', ['neu', 'bearbeitet', 'erledigt'].includes(c.body.status) ? c.body.status : 'neu', +c.params.id); return { ok: true }; });
R('DELETE', '/api/admin/requests/:id', 'admin', (c) => { q.run('delete from requests where id=?', +c.params.id); return { ok: true }; });
R('GET', '/api/admin/newsletter', 'admin', () => q.all('select * from newsletter order by id desc'));
R('DELETE', '/api/admin/newsletter/:id', 'admin', (c) => { q.run('delete from newsletter where id=?', +c.params.id); return { ok: true }; });
R('POST', '/api/admin/newsletter/send', 'admin', () => {
  const key = U.keyForDate(D.today()), w = loadWeek(key, true); if (!w) throw bad('Keine Wochenkarte vorhanden.');
  const names = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag'];
  const body = `Wochenkarte KW ${w.kw}\n\n` + w.days.map(d => `${names[d.day]}: ` + d.dishes.map(x => `${x.name} (${money(x.price_cents)})`).join(' / ')).join('\n') + '\n\nOnline vorbestellen auf der Webseite.';
  const subs = q.all('select email from newsletter where active=1');
  q.tx(() => { for (const s of subs) q.run('insert into outbox(ts,to_addr,subject,body) values(?,?,?,?)', U.nowStamp(D.now()), s.email, `Wochenkarte KW ${w.kw}`, body); });
  return { ok: true, sent: subs.length };
});
R('GET', '/api/admin/outbox', 'admin', () => q.all('select * from outbox order by id desc limit 100'));
R('DELETE', '/api/admin/outbox', 'admin', () => { q.run('delete from outbox'); return { ok: true }; });
R('GET', '/api/admin/scanlog', 'admin', () => q.all('select l.*, u.name user_name from scan_log l left join users u on u.id=l.user_id order by l.id desc limit 100'));
R('GET', '/api/admin/settings', 'admin', () => ({ firma: D.getSetting('firma'), order: D.getSetting('order'), mode: D.getSetting('mode'), sim_now: D.getSetting('sim_now'), virtual: D.getSetting('virtual'), weak_pw: weakAdmin() }));
R('PUT', '/api/admin/settings', 'admin', (c) => {
  const b = c.body;
  if (b.firma) D.setSetting('firma', Object.fromEntries(Object.keys(D.DEFAULTS.firma).map(k => [k, str(b.firma[k], 200)])));
  if (b.order) { const o = b.order; D.setSetting('order', { cutoff_days_before: Math.max(0, int(o.cutoff_days_before, 1)), cutoff_time: /^\d{1,2}:\d{2}$/.test(o.cutoff_time) ? o.cutoff_time : '12:00', weeks_ahead: Math.max(0, int(o.weeks_ahead, 3)), frueh_days: Math.max(0, int(o.frueh_days, 3)), frueh_pct: Math.max(0, Number(o.frueh_pct) || 0), paket_min_days: Math.max(1, int(o.paket_min_days, 5)), paket_pct: Math.max(0, Number(o.paket_pct) || 0), registration: !!o.registration }); }
  if (b.virtual) D.setSetting('virtual', { kasse: !!b.virtual.kasse, mail: !!b.virtual.mail, kartenleser: !!b.virtual.kartenleser });
  if ('sim_now' in b) { const s = str(b.sim_now, 30); if (s && isNaN(new Date(s))) throw bad('Datum ungültig.'); D.setSetting('sim_now', s); }
  if (b.mode) {
    if (!['test', 'live'].includes(b.mode)) throw bad('Modus ungültig.');
    if (b.mode === 'live' && weakAdmin()) throw bad('Vor dem Live-Betrieb bitte das Testpasswort 0000 ändern.');
    D.setSetting('mode', b.mode); if (b.mode === 'live') D.setSetting('sim_now', '');
  }
  return { ok: true };
});
R('POST', '/api/admin/demo', 'admin', (c) => {
  if (c.body.action === 'clear') D.clearDemo(); else if (c.body.action === 'seed') { D.seedDemo(); D.ensureIds(); } else throw bad('Unbekannte Aktion.');
  return { ok: true };
});
R('GET', '/api/admin/system', 'admin', () => {
  const ips = []; for (const l of Object.values(os.networkInterfaces())) for (const a of l || []) if (a.family === 'IPv4' && !a.internal) ips.push(a.address);
  let size = 0; try { size = fs.statSync(path.join(D.DATA, 'woepke.db')).size; } catch {}
  return { node: process.version, platform: `${os.platform()} ${os.release()}`, host: os.hostname(), port: PORT, ips, db_bytes: size, uptime_s: Math.round(process.uptime()), data_dir: D.DATA, counts: { users: q.get('select count(*) n from users').n, items: q.get('select count(*) n from order_items').n, photos: q.get('select count(*) n from photos').n } };
});
R('GET', '/api/admin/backup', 'admin', (c) => {
  const tmp = path.join(os.tmpdir(), `woepke-backup-${Date.now()}.db`);
  D.db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
  const buf = fs.readFileSync(tmp); try { fs.unlinkSync(tmp); } catch {}
  c.raw(200, buf, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="woepke-backup-${D.today()}.db"` });
});


// ---------- Meldungen, Tagesbericht, Assistent, Suche ----------
function notify(kind, text, link) {
  q.run('insert into notifications(ts,kind,text,link) values(?,?,?,?)', U.nowStamp(D.now()), kind, text, link || '');
  const to = (D.getSetting('firma') || {}).email;
  if (to) q.run('insert into outbox(ts,to_addr,subject,body) values(?,?,?,?)', U.nowStamp(D.now()), to, 'Wöpke: ' + text.slice(0, 80), text);
}
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
function dayReport(date) {
  const rows = q.all(`select i.*, d.name dish_name, s.name station_name, g.name group_name from order_items i join dishes d on d.id=i.dish_id join users u on u.id=i.user_id
    left join stations s on s.id=i.station_id left join groups g on g.id=u.group_id where i.date=? and i.status<>'storniert'`, date);
  const grp = (key, name) => { const m = new Map(); for (const r of rows) { const k = r[key] || name; const e = m.get(k) || { name: k, n: 0, cents: 0 }; e.n++; e.cents += r.final_cents; m.set(k, e); } return [...m.values()].sort((a, b) => b.n - a.n); };
  const done = rows.filter(r => r.status === 'abgeholt'), paid = {};
  for (const r of done) paid[r.paid] = (paid[r.paid] || 0) + r.final_cents;
  const sameWd = q.all("select date, count(*) n from order_items where date<? and status<>'storniert' group by date order by date desc limit 60", date).filter(r => U.parseDate(r.date).getDay() === U.parseDate(date).getDay()).slice(0, 8);
  const avg = sameWd.length ? Math.round(sameWd.reduce((a, r) => a + r.n, 0) / sameWd.length) : null;
  return { date, label: `${WD[U.parseDate(date).getDay()]} ${date.slice(8)}.${date.slice(5, 7)}.`, total: rows.length, by_dish: grp('dish_name'), by_station: grp('station_name', 'ohne Station'), by_group: grp('group_name', 'ohne Gruppe'),
    ausgegeben: done.length, offen: rows.length - done.length, expected_cents: rows.reduce((a, r) => a + r.final_cents, 0), collected_cents: done.reduce((a, r) => a + r.final_cents, 0), paid, discount_cents: rows.reduce((a, r) => a + r.discount_cents, 0), avg_weekday: avg };
}
function nextWorkday(date) { let d = U.addDays(date, 1); while ([0, 6].includes(U.parseDate(d).getDay())) d = U.addDays(d, 1); return d; }
const eur = c => (c / 100).toFixed(2).replace('.', ',') + ' €';
function briefText(t, n) {
  const L = [];
  L.push(t.total ? `Für ${t.label} sind ${t.total} Essen bestellt (ca. ${eur(t.expected_cents)} Einnahmen).` : `Für ${t.label} liegen noch keine Bestellungen vor.`);
  if (t.total) L.push(`${t.ausgegeben} sind schon ausgegeben (${eur(t.collected_cents)} kassiert), ${t.offen} noch offen.`);
  if (t.by_dish.length) L.push(`Am häufigsten bestellt: ${t.by_dish.slice(0, 3).map(d => `${d.name} (${d.n}×)`).join(', ')}.`);
  if (t.avg_weekday && t.total) { const r = t.total / t.avg_weekday; if (r < 0.7) L.push(`Das ist deutlich weniger als üblich (Ø ${t.avg_weekday} an diesem Wochentag).`); else if (r > 1.3) L.push(`Das ist deutlich mehr als üblich (Ø ${t.avg_weekday}), bitte genug Zutaten einplanen.`); else L.push(`Das entspricht dem Durchschnitt (Ø ${t.avg_weekday}).`); }
  if (t.discount_cents) L.push(`Gewährte Rabatte: ${eur(t.discount_cents)}.`);
  if (n) L.push(`Nächster Tag (${n.label}): ${n.total} Bestellungen${n.avg_weekday ? `, üblich ca. ${n.avg_weekday}` : ''}.`);
  return L.join(' ');
}
async function llmPolish(text) {
  const a = D.getSetting('assistant') || {}; if (!a.llm_url) return null;
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(a.llm_url.replace(/\/$/, '') + '/chat/completions', { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', ...(a.llm_key ? { Authorization: 'Bearer ' + a.llm_key } : {}) },
      body: JSON.stringify({ model: a.llm_model || 'local', messages: [{ role: 'system', content: 'Du bist der Assistent einer Kantine. Fasse die Tagesdaten in 3 bis 4 kurzen, freundlichen deutschen Sätzen für die Küche zusammen. Erfinde keine Zahlen.' }, { role: 'user', content: text }] }) });
    const j = await r.json(); return (j.choices && j.choices[0] && j.choices[0].message.content || '').trim() || null;
  } catch { return null; } finally { clearTimeout(to); }
}
R('GET', '/api/admin/tagesbericht', 'admin', async (c) => {
  const date = /^\d{4}-\d\d-\d\d$/.test(c.query.get('date') || '') ? c.query.get('date') : D.today();
  const t = dayReport(date), n = dayReport(nextWorkday(date)), base = briefText(t, n);
  return { ...t, next: { label: n.label, total: n.total, avg_weekday: n.avg_weekday, expected_cents: n.expected_cents, by_dish: n.by_dish.slice(0, 6) }, text: base, text_llm: await llmPolish(base) };
});
R('GET', '/api/admin/start-info', 'admin', (c) => {
  const seen = D.getSetting('report_seen_' + c.user.id);
  return { firstrun: !D.getSetting('firstrun_done'), report_due: seen !== D.today(), today: D.today() };
});
R('POST', '/api/admin/start-info', 'admin', (c) => { if (c.body.firstrun) D.setSetting('firstrun_done', 1); if (c.body.report) D.setSetting('report_seen_' + c.user.id, D.today()); return { ok: true }; });
R('GET', '/api/admin/notifications', 'admin', () => ({ unread: q.get('select count(*) n from notifications where read=0').n, items: q.all('select * from notifications order by id desc limit 60') }));
R('POST', '/api/admin/notifications/read', 'admin', () => { q.run('update notifications set read=1'); return { ok: true }; });
R('GET', '/api/admin/search', 'admin', (c) => {
  const s = str(c.query.get('q'), 60); if (s.length < 2) return { customers: [], orders: [], dishes: [] }; const like = '%' + s.toLowerCase().replace(/[%_]/g, '') + '%';
  return {
    customers: q.all("select id,name,email,kundennr,role from users where lower(name) like ? or lower(coalesce(email,'')) like ? or lower(login) like ? or lower(coalesce(kundennr,'')) like ? order by name limit 8", like, like, like, like),
    orders: q.all("select i.id,i.date,i.status,i.final_cents,u.name user_name,d.name dish_name from order_items i join users u on u.id=i.user_id join dishes d on d.id=i.dish_id where lower(u.name) like ? or lower(d.name) like ? or lower(i.code) like ? order by i.date desc limit 8", like, like, like),
    dishes: q.all("select d.id,d.name,d.week_key,d.price_cents from dishes d where lower(d.name) like ? order by d.week_key desc limit 8", like),
  };
});
R('GET', '/api/admin/assistant', 'admin', () => {
  const t = D.today(), days = [], a = D.getSetting('assistant') || {};
  let d = t; for (let i = 0; i < 5; i++) { const r = dayReport(d); days.push({ date: d, label: r.label, total: r.total, avg: r.avg_weekday, open: dayOpen(d), expected_cents: r.expected_cents }); d = nextWorkday(d); }
  return { config: { llm_url: a.llm_url || '', llm_model: a.llm_model || '', has_key: !!a.llm_key }, days, log: q.all('select * from assistant_log order by ts desc limit 40') };
});
R('POST', '/api/admin/assistant', 'admin', (c) => { const o = D.getSetting('assistant') || {}; D.setSetting('assistant', { llm_url: str(c.body.llm_url, 200), llm_model: str(c.body.llm_model, 80), llm_key: c.body.llm_key ? str(c.body.llm_key, 200) : o.llm_key || '' }); return { ok: true }; });
// Automatik (alle 60 s, nutzt die Zeitmaschine): Küchenzettel zum Bestellschluss, Morgenmeldung, Auffälligkeiten
function assistantTick() {
  const once = (key, fn) => { if (q.get('select 1 from assistant_log where key=?', key)) return; const text = fn(); if (text) q.run('insert into assistant_log(key,ts,text) values(?,?,?)', key, U.nowStamp(D.now()), text); };
  try { autoReports(); } catch (e) { console.error('Berichte:', e.message); }
  const t = D.today();
  let d = t; for (let i = 0; i < 6; i++, d = nextWorkday(d)) {
    if (!dayOpen(d)) once('kueche_' + d, () => { const r = dayReport(d); if (!r.total) return `Bestellschluss für ${r.label}: keine Bestellungen.`; const txt = `Bestellschluss für ${r.label}: ${r.total} Essen (${r.by_dish.map(x => `${x.n}× ${x.name}`).join(', ')}). Ca. ${eur(r.expected_cents)} Einnahmen.`; notify('kueche', txt, 'kueche'); return txt; });
  }
  const hh = D.now().getHours();
  if (hh >= 7) once('morgen_' + t, () => { const r = dayReport(t); if (!r.total) return null; const txt = (D.now().getHours() < 11 ? 'Guten Morgen! ' : 'Tagesübersicht: ') + briefText(r, null); notify('tag', txt, 'bericht'); return txt; });
  if (hh >= 14) once('abgleich_' + t, () => { const r = dayReport(t); if (!r.total || !r.offen) return null; const txt = `Abgleich ${r.label}: ${r.offen} von ${r.total} Bestellungen wurden nicht abgeholt (${eur(r.expected_cents - r.collected_cents)} offen).`; notify('abgleich', txt, 'orders'); return txt; });
}
setInterval(() => { try { assistantTick(); } catch (e) { console.error('Assistent:', e.message); } }, 60000).unref();
setTimeout(() => { try { assistantTick(); } catch {} }, 4000).unref();


// ---------- Belege (Kassenbon) und Steuerberater-Berichte ----------
const TAX_DEF = { satz: 7, firma: 'Wöpke Catering', anschrift: '', steuernr: '', ustid: '', steuerberater: '', tse_serial: '', kasse_serial: 'WOEPKE-PORTAL-1', auto_mail: true };
const taxCfg = () => ({ ...TAX_DEF, ...(D.getSetting('steuer') || {}) });
const shaH = x => crypto.createHash('sha256').update(x).digest('hex');
function splitTax(brutto, satz) { const netto = Math.round(brutto / (1 + satz / 100)); return { netto, ust: brutto - netto }; }
function createBeleg(items, paid, stationId, by, when, stornoOf) {
  const cfg = taxCfg(), sign = stornoOf ? -1 : 1;
  const lines = items.map(i => ({ n: (q.get('select name from dishes where id=?', i.dish_id) || { name: 'Essen' }).name, c: sign * i.final_cents }));
  const brutto = lines.reduce((a, l) => a + l.c, 0), t = splitTax(Math.abs(brutto), cfg.satz), st = stationId ? (q.get('select name from stations where id=?', stationId) || {}).name || '' : '';
  const prev = q.get('select hash from belege order by id desc limit 1'), prevHash = prev ? prev.hash : '';
  const payload = JSON.stringify({ ts: when, user: items[0].user_id, lines, brutto, satz: cfg.satz, paid, by, storno: stornoOf || null });
  const id = q.run('insert into belege(ts,user_id,lines,brutto_cents,netto_cents,ust_cents,satz,zahlart,station,bediener,storno_von,payload,prev_hash,hash) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    when, items[0].user_id, JSON.stringify(lines), brutto, sign * t.netto, sign * t.ust, cfg.satz, paid, st, by, stornoOf || null, payload, prevHash, shaH(prevHash + payload)).id;
  if (!stornoOf) for (const i of items) q.run('update order_items set beleg_id=? where id=?', id, i.id);
  return id;
}
function verifyBelege() {
  let prev = '', n = 0, lastId = 0;
  for (const b of q.all('select * from belege order by id')) {
    n++; if (lastId && b.id !== lastId + 1) return { ok: false, n, detail: `Lücke in der Belegnummer vor Nr. ${b.id}.` };
    if (b.prev_hash !== prev || shaH(prev + b.payload) !== b.hash) return { ok: false, n, detail: `Beleg Nr. ${b.id} wurde verändert oder die Kette ist unterbrochen.` };
    let pl; try { pl = JSON.parse(b.payload); } catch { return { ok: false, n, detail: `Beleg Nr. ${b.id}: Inhalt beschädigt.` }; }
    const t = splitTax(Math.abs(pl.brutto), pl.satz), sg = pl.brutto < 0 ? -1 : 1;
    if (pl.brutto !== b.brutto_cents || pl.ts !== b.ts || b.lines !== JSON.stringify(pl.lines) || b.netto_cents !== sg * t.netto || b.ust_cents !== sg * t.ust || pl.satz !== b.satz || pl.paid !== b.zahlart || pl.by !== b.bediener) return { ok: false, n, detail: `Beleg Nr. ${b.id} stimmt nicht mehr mit seiner Sicherung überein (verändert).` };
    prev = b.hash; lastId = b.id;
  }
  return { ok: true, n, detail: n ? `${n} Belege, lückenlos nummeriert und unverändert.` : 'Noch keine Belege.' };
}
function belegOut(b) { return { ...b, lines: JSON.parse(b.lines), payload: undefined, firma: taxCfg(), tse: taxCfg().tse_serial || '' }; }
function backfillDemoBelege() {
  if (D.getSetting('mode') === 'live') return;
  const rows = q.all("select i.* from order_items i join users u on u.id=i.user_id where u.demo=1 and i.status='abgeholt' and i.beleg_id is null order by i.picked_at, i.id");
  const by = new Map(); for (const r of rows) { const k = r.user_id + '|' + r.date; (by.get(k) || by.set(k, []).get(k)).push(r); }
  for (const items of by.values()) createBeleg(items, items[0].paid || 'bar', items[0].picked_station, 'Demo', items[0].picked_at || (items[0].date + ' 12:00:00'));
}
const dEUR = c => (c / 100).toFixed(2).replace('.', ',');
const csvQ = v => { const t = String(v ?? ''); return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
function periodRange(kind, period) {
  if (kind === 'tag') return [period, period];
  if (kind === 'woche') { const p = U.parseKey(period); const m = U.mondayOf(p.year, p.kw); return [m, U.addDays(m, 6)]; }
  const [y, m] = period.split('-').map(Number); return [`${y}-${String(m).padStart(2, '0')}-01`, `${y}-${String(m).padStart(2, '0')}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`];
}
function periodLabel(kind, period) { return kind === 'tag' ? 'Tagesabschluss ' + period.slice(8) + '.' + period.slice(5, 7) + '.' + period.slice(0, 4) : kind === 'woche' ? 'Wochenabschluss ' + period.replace('-W', ' KW ') : 'Monatsabschluss ' + period.slice(5) + '/' + period.slice(0, 4); }
function buildReport(kind, period) {
  const [from, to] = periodRange(kind, period), cfg = taxCfg();
  const rows = q.all('select * from belege where substr(ts,1,10) between ? and ? order by id', from, to);
  const sum = { n_belege: 0, n_storno: 0, brutto: 0, netto: 0, ust: 0 }, bySatz = {}, byPay = {}; let positions = 0;
  for (const b of rows) {
    if (b.storno_von) sum.n_storno++; else { sum.n_belege++; positions += JSON.parse(b.lines).length; }
    sum.brutto += b.brutto_cents; sum.netto += b.netto_cents; sum.ust += b.ust_cents;
    const k = String(b.satz); bySatz[k] = bySatz[k] || { satz: b.satz, brutto: 0, netto: 0, ust: 0 }; bySatz[k].brutto += b.brutto_cents; bySatz[k].netto += b.netto_cents; bySatz[k].ust += b.ust_cents;
    byPay[b.zahlart] = byPay[b.zahlart] || { n: 0, brutto: 0 }; byPay[b.zahlart].n++; byPay[b.zahlart].brutto += b.brutto_cents;
  }
  const ids = rows.filter(b => !b.storno_von && !b.storniert).map(b => b.id);
  const disc = ids.length ? q.get(`select coalesce(sum(price_cents),0) l, coalesce(sum(discount_cents),0) d from order_items where beleg_id in (${ids.join(',')})`) : { l: 0, d: 0 };
  const today = D.today(), upto = to < today ? to : U.addDays(today, -1);
  const offen = q.get("select count(*) n, coalesce(sum(final_cents),0) s from order_items where status='bestellt' and date between ? and ?", from, upto);
  const auf = q.get('select coalesce(sum(amount_cents),0) s, count(*) n from ledger where amount_cents>0 and substr(ts,1,10) between ? and ?', from, to);
  const notes = [], noBeleg = q.get("select count(*) n from order_items where status='abgeholt' and beleg_id is null and substr(picked_at,1,10) between ? and ?", from, to).n;
  if (noBeleg) notes.push(`${noBeleg} ausgegebene Essen ohne Beleg (vermutlich vor Einführung der Belege ausgegeben).`);
  if (sum.n_belege && sum.n_storno / sum.n_belege > 0.1) notes.push(`Auffällig viele Stornos (${sum.n_storno} bei ${sum.n_belege} Belegen).`);
  if (sum.brutto < 0) notes.push('Negative Gesamtsumme: Stornos übersteigen die Verkäufe.');
  if (offen.n) notes.push(`${offen.n} bestellte Essen wurden nicht abgeholt (${dEUR(offen.s)} €). Sie sind kein Umsatz, bitte mit der Küche klären.`);
  if (byPay.guthaben) notes.push('Zahlungen per Guthaben: Aufladungen und Verrechnung getrennt betrachten (Gutschein-Regeln mit dem Steuerberater klären).');
  if (!cfg.tse_serial) notes.push('Keine TSE angebunden: Diese Auswertung ersetzt keine TSE-gesicherten Kassenaufzeichnungen.');
  const chain = verifyBelege(); if (!chain.ok) notes.push('BELEGKETTE FEHLERHAFT: ' + chain.detail);
  const data = { kind, period, label: periodLabel(kind, period), from, to, firma: { name: cfg.firma, anschrift: cfg.anschrift, steuernr: cfg.steuernr, ustid: cfg.ustid }, satz: cfg.satz, ...sum, positions, by_satz: Object.values(bySatz), by_zahlart: byPay, listenpreis: disc.l, rabatt: disc.d, aufladungen: auf.s, nicht_abgeholt: offen, notes, chain: chain.detail };
  const head = 'BelegNr;Datum;Uhrzeit;Art;Positionen;Brutto EUR;Netto EUR;USt EUR;Steuersatz %;Zahlart;Station;Bediener;Storno zu Beleg';
  const journal = [head].concat(rows.map(b => [b.id, b.ts.slice(8, 10) + '.' + b.ts.slice(5, 7) + '.' + b.ts.slice(0, 4), b.ts.slice(11, 19), b.storno_von ? 'Storno' : 'Verkauf', JSON.parse(b.lines).map(l => l.n).join(' + '), dEUR(b.brutto_cents), dEUR(b.netto_cents), dEUR(b.ust_cents), String(b.satz).replace('.', ','), b.zahlart, b.station, b.bediener, b.storno_von || ''].map(csvQ).join(';'))).join('\r\n');
  const summe = ['Auswertung;' + data.label, 'Zeitraum;' + from + ' bis ' + to, 'Unternehmen;' + csvQ(cfg.firma), 'Steuernummer;' + csvQ(cfg.steuernr), 'USt-IdNr;' + csvQ(cfg.ustid), '', 'Position;Betrag EUR', 'Belege (Verkäufe);' + sum.n_belege, 'Stornos;' + sum.n_storno, 'Brutto gesamt;' + dEUR(sum.brutto), 'Netto gesamt;' + dEUR(sum.netto), 'Umsatzsteuer gesamt;' + dEUR(sum.ust)]
    .concat(data.by_satz.map(x => `Steuersatz ${String(x.satz).replace('.', ',')} %: Brutto/Netto/USt;${dEUR(x.brutto)}/${dEUR(x.netto)}/${dEUR(x.ust)}`)).concat(Object.entries(byPay).map(([k, v]) => `Zahlart ${k} (${v.n} Belege);${dEUR(v.brutto)}`))
    .concat(['Listenpreise vor Rabatt;' + dEUR(disc.l), 'Gewährte Rabatte;' + dEUR(disc.d), 'Guthaben-Aufladungen (kein Umsatz);' + dEUR(auf.s), 'Nicht abgeholte Bestellungen (kein Umsatz);' + offen.n + ' / ' + dEUR(offen.s)]).concat(['', 'Hinweise']).concat(notes.map(csvQ)).join('\r\n');
  return { data, journal: '﻿' + journal, summe: '﻿' + summe };
}
function reportText(d) {
  const pay = Object.entries(d.by_zahlart).map(([k, v]) => `${k} ${dEUR(v.brutto)} €`).join(', ');
  return `${d.label}: ${d.n_belege} Belege${d.n_storno ? ` und ${d.n_storno} Storno(s)` : ''}, Brutto ${dEUR(d.brutto)} €, Netto ${dEUR(d.netto)} €, Umsatzsteuer ${dEUR(d.ust)} €${d.by_satz.length ? ' (' + d.by_satz.map(x => `${String(x.satz).replace('.', ',')} %: ${dEUR(x.ust)} €`).join(', ') + ')' : ''}.${pay ? ' Zahlarten: ' + pay + '.' : ''}${d.notes.length ? ' Hinweise: ' + d.notes.length + ' (siehe Bericht).' : ''}`;
}
function storeReport(kind, period) {
  const ex = q.get('select id from reports where kind=? and period=?', kind, period); if (ex) return ex.id;
  const r = buildReport(kind, period), prev = q.get('select hash from reports order by id desc limit 1'), ph = prev ? prev.hash : '', js = JSON.stringify(r.data);
  const id = q.run('insert into reports(kind,period,from_date,to_date,ts,data,csv_journal,csv_summe,prev_hash,hash) values(?,?,?,?,?,?,?,?,?,?)', kind, period, r.data.from, r.data.to, U.nowStamp(D.now()), js, r.journal, r.summe, ph, shaH(ph + js)).id;
  notify('steuer', 'Neuer Abschluss für den Steuerberater: ' + reportText(r.data), 'steuer');
  const cfg = taxCfg(); if (cfg.steuerberater && cfg.auto_mail) { q.run('insert into outbox(ts,to_addr,subject,body) values(?,?,?,?)', U.nowStamp(D.now()), cfg.steuerberater, `${cfg.firma}: ${r.data.label}`, reportText(r.data) + '\n\nSummen (CSV):\n' + r.summe + '\n\nDas Einzelbeleg-Journal (CSV) und der druckbare Bericht liegen im Admin-Bereich unter „Steuerberater-Export“.'); q.run('update reports set sent=1 where id=?', id); }
  return id;
}
function autoReports() {
  const today = D.today(), first = q.get('select min(substr(ts,1,10)) d from belege').d; if (!first) return;
  let n = 0;
  for (let d = first; d < today && n < 40; d = U.addDays(d, 1)) if (q.get('select 1 from belege where substr(ts,1,10)=? limit 1', d) && !q.get("select 1 from reports where kind='tag' and period=?", d)) { storeReport('tag', d); n++; }
  const weeks = new Set(); for (let d = first; d < today; d = U.addDays(d, 7)) weeks.add(U.keyForDate(d)); weeks.add(U.keyForDate(U.addDays(today, -1)));
  for (const k of weeks) { const [, to] = periodRange('woche', k); if (to < today && q.get('select 1 from belege where substr(ts,1,10) between ? and ? limit 1', ...periodRange('woche', k)) && !q.get("select 1 from reports where kind='woche' and period=?", k)) storeReport('woche', k); }
  const months = new Set(); for (let d = first; d < today; d = U.addDays(d, 20)) months.add(d.slice(0, 7)); months.add(U.addDays(today, -1).slice(0, 7));
  for (const m of months) { const [f, to] = periodRange('monat', m); if (to < today && q.get('select 1 from belege where substr(ts,1,10) between ? and ? limit 1', f, to) && !q.get("select 1 from reports where kind='monat' and period=?", m)) storeReport('monat', m); }
}
R('GET', '/api/ausgabe/beleg/:id', 'staff', (c) => { const b = q.get('select * from belege where id=?', +c.params.id); if (!b) throw new HttpError(404, 'Beleg nicht gefunden.'); return belegOut(b); });
R('GET', '/api/my/beleg/:id', 'user', (c) => { const b = q.get('select * from belege where id=? and user_id=?', +c.params.id, c.user.id); if (!b) throw new HttpError(404, 'Beleg nicht gefunden.'); return belegOut(b); });
R('GET', '/api/admin/belege', 'admin', (c) => ({ items: q.all('select id,ts,brutto_cents,netto_cents,ust_cents,satz,zahlart,station,bediener,storno_von,storniert from belege order by id desc limit 60'), chain: verifyBelege() }));
R('POST', '/api/admin/belege/:id/storno', 'admin', (c) => {
  const b = q.get('select * from belege where id=?', +c.params.id); if (!b) throw new HttpError(404, 'Beleg nicht gefunden.');
  if (b.storno_von || b.storniert) throw bad('Dieser Beleg ist schon storniert oder selbst ein Storno.');
  return q.tx(() => {
    const items = q.all('select * from order_items where beleg_id=?', b.id);
    const nid = createBeleg(items.length ? items : [{ user_id: b.user_id, dish_id: 0, final_cents: b.brutto_cents }], b.zahlart, null, c.user.name, U.nowStamp(D.now()), b.id);
    q.run('update belege set storniert=1 where id=?', b.id);
    for (const i of items) q.run("update order_items set status='storniert' where id=?", i.id);
    if (b.zahlart === 'guthaben' && b.user_id) { q.run('update users set balance_cents=balance_cents+? where id=?', b.brutto_cents, b.user_id); q.run('insert into ledger(user_id,ts,amount_cents,reason) values(?,?,?,?)', b.user_id, U.nowStamp(D.now()), b.brutto_cents, 'Storno Beleg ' + b.id); }
    return { ok: true, storno_id: nid };
  });
});
R('GET', '/api/admin/steuer', 'admin', () => ({ cfg: taxCfg(), reports: q.all('select id,kind,period,from_date,to_date,ts,sent from reports order by id desc limit 80'), chain: verifyBelege() }));
R('POST', '/api/admin/steuer/cfg', 'admin', (c) => {
  const b = c.body, o = taxCfg(), satz = Number(b.satz); if (![0, 7, 19].includes(satz)) throw bad('Steuersatz: bitte 7 oder 19 (Prozent) wählen.');
  if (b.steuerberater && !emailOk(str(b.steuerberater, 120))) throw bad('E-Mail des Steuerberaters ist ungültig.');
  D.setSetting('steuer', { ...o, satz, firma: str(b.firma, 120), anschrift: str(b.anschrift, 200), steuernr: str(b.steuernr, 40), ustid: str(b.ustid, 40), steuerberater: str(b.steuerberater, 120), tse_serial: str(b.tse_serial, 80), kasse_serial: str(b.kasse_serial, 80), auto_mail: !!b.auto_mail }); return { ok: true };
});
R('GET', '/api/admin/steuer/preview', 'admin', (c) => { const kind = ['tag', 'woche', 'monat'].includes(c.query.get('kind')) ? c.query.get('kind') : 'tag', per = str(c.query.get('period'), 10); if (!per) throw bad('Zeitraum fehlt.'); return buildReport(kind, per).data; });
R('POST', '/api/admin/steuer/make', 'admin', (c) => { const kind = c.body.kind, per = str(c.body.period, 10); if (!['tag', 'woche', 'monat'].includes(kind) || !per) throw bad('Angaben fehlen.'); if (periodRange(kind, per)[1] >= D.today()) throw bad('Der Zeitraum ist noch nicht abgeschlossen. Abschlüsse sind erst danach unveränderbar möglich (bis dahin gibt es die Vorschau).'); return { id: storeReport(kind, per) }; });
R('GET', '/api/admin/steuer/report/:id', 'admin', (c) => { const r = q.get('select * from reports where id=?', +c.params.id); if (!r) throw new HttpError(404, 'Nicht gefunden.'); return { ...JSON.parse(r.data), id: r.id, created: r.ts, hash: r.hash, sent: r.sent }; });
R('GET', '/api/admin/steuer/download/:id', 'admin', (c) => {
  const r = q.get('select * from reports where id=?', +c.params.id); if (!r) throw new HttpError(404, 'Nicht gefunden.'); const j = c.query.get('type') !== 'summe';
  c.raw(200, j ? r.csv_journal : r.csv_summe, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${(j ? 'journal-' : 'summen-') + r.kind + '-' + r.period}.csv"` });
});
R('POST', '/api/admin/steuer/send/:id', 'admin', (c) => {
  const r = q.get('select * from reports where id=?', +c.params.id), cfg = taxCfg(); if (!r) throw new HttpError(404, 'Nicht gefunden.'); if (!cfg.steuerberater) throw bad('Bitte zuerst die E-Mail des Steuerberaters eintragen.');
  const d = JSON.parse(r.data); q.run('insert into outbox(ts,to_addr,subject,body) values(?,?,?,?)', U.nowStamp(D.now()), cfg.steuerberater, `${cfg.firma}: ${d.label}`, reportText(d) + '\n\nSummen (CSV):\n' + r.csv_summe); q.run('update reports set sent=1 where id=?', r.id); return { ok: true };
});

// ---------- HTTP server ----------
function serveStatic(req, res, urlPath) {
  const map = { '/': 'index.html', '/admin': 'admin.html', '/ausgabe': 'ausgabe.html' };
  let rel = map[urlPath] || decodeURIComponent(urlPath).replace(/^\/+/, '');
  let base = PUBLIC;
  if (rel.startsWith('uploads/')) { base = UPLOADS; rel = rel.slice(8); if (!/^[A-Za-z0-9._-]+$/.test(rel)) return send(res, 404, 'Nicht gefunden'); }
  const file = path.normalize(path.join(base, rel));
  if (!file.startsWith(base + path.sep) && file !== base) return send(res, 403, 'Verboten');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Nicht gefunden', { 'Content-Type': 'text/plain; charset=utf-8' });
    const ext = path.extname(file).toLowerCase();
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': base === UPLOADS || ext === '.woff2' ? 'public, max-age=86400' : 'no-cache' };
    if (ext === '.svg' && base === UPLOADS) headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'";
    res.writeHead(200, { ...HDR, ...headers, ...(headers['Content-Security-Policy'] ? {} : {}) });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x'); const p = u.pathname;
    if (!p.startsWith('/api/')) { if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Nicht erlaubt'); return serveStatic(req, res, p); }
    const route = routes.map(r => ({ r, m: r.re.exec(p) })).find(x => x.m && x.r.method === req.method);
    if (!route) return json(res, 404, { error: 'Nicht gefunden' });
    const user = sessionUser(req);
    if (!ROLE_OK[route.r.auth](user)) return json(res, user ? 403 : 401, { error: user ? 'Keine Berechtigung' : 'Bitte anmelden' });
    const params = {}; route.r.keys.forEach((k, i) => params[k] = decodeURIComponent(route.m[i + 1]));
    const body = (req.method === 'GET' || req.method === 'DELETE') ? {} : await readBody(req);
    let raw = null;
    const ctx = { req, res, user, params, body, query: u.searchParams, raw: (code, data, h) => { raw = true; send(res, code, data, h); } };
    const out = await route.r.fn(ctx);
    if (!raw) json(res, 200, out ?? { ok: true });
  } catch (e) {
    if (e instanceof HttpError) return json(res, e.code, { error: e.message });
    console.error(e); json(res, 500, { error: 'Interner Fehler' });
  }
});
if (!D.getSetting('firstrun_done')) console.log('\n  ERSTER START: Bitte im Browser /admin öffnen (Name 0000, Passwort 0000). Dort erscheint eine Kurzanleitung für die Einrichtung.');
try { backfillDemoBelege(); } catch (e) { console.error('Demo-Belege:', e.message); }
try { ST.ensureCard(stCtx()); const r = ST.run(stCtx(), 'Serverstart'); console.log(`  Selbsttest beim Start: ${r.n_ok} ok, ${r.n_warn} Hinweise, ${r.n_fail} Fehler${r.n_fail ? ' (Details im Admin unter „Selbsttest“)' : ''}`); } catch (e) { console.error('Selbsttest beim Start fehlgeschlagen:', e.message); }
server.listen(PORT, process.env.HOST || '0.0.0.0', () => {
  const ips = []; for (const l of Object.values(os.networkInterfaces())) for (const a of l || []) if (a.family === 'IPv4' && !a.internal) ips.push(a.address);
  console.log(`\n  Wöpke Catering Portal läuft.\n  Auf diesem PC:   http://localhost:${PORT}\n` + ips.map(i => `  Im Netzwerk:     http://${i}:${PORT}`).join('\n') + `\n  Admin:           /admin   (Test: 0000 / 0000)\n  Ausgabe-Tablet:  /ausgabe\n  Daten:           ${D.DATA}\n`);
});
process.on('SIGINT', () => { try { D.db.close(); } catch {} process.exit(0); });
