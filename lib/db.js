'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const U = require('./util');

const DATA = process.env.WOEPKE_DATA || path.join(__dirname, '..', 'data');
fs.mkdirSync(path.join(DATA, 'uploads'), { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'woepke.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');

db.exec(`
create table if not exists settings(key text primary key, value text);
create table if not exists content(key text primary key, value text);
create table if not exists groups(id integer primary key, name text not null, discount_pct real not null default 0);
create table if not exists stations(id integer primary key, name text not null, ort text);
create table if not exists users(id integer primary key, login text unique not null, name text not null, email text, pass_hash text not null,
  role text not null default 'kunde', group_id integer, station_id integer, card_uid text unique, balance_cents integer not null default 0,
  active integer not null default 1, demo integer not null default 0, created_at text not null);
create table if not exists sessions(token text primary key, user_id integer not null, expires text not null);
create table if not exists weeks(week_key text primary key, year integer, kw integer, monday text, status text not null default 'entwurf', note text, demo integer not null default 0);
create table if not exists dishes(id integer primary key, week_key text not null, day integer not null, slot integer not null default 0, name text not null,
  beschreibung text, price_cents integer not null default 0, vegetarisch integer not null default 0, allergene text);
create table if not exists order_items(id integer primary key, user_id integer not null, dish_id integer not null, week_key text, date text not null, station_id integer,
  code text unique not null, price_cents integer not null default 0, discount_cents integer not null default 0, final_cents integer not null default 0, discount_info text, code_used text,
  status text not null default 'bestellt', paid text not null default 'offen', picked_at text, picked_station integer, created_at text not null, unique(user_id, date));
create table if not exists discount_codes(id integer primary key, code text unique not null, kind text not null default 'prozent', value real not null default 0, active integer not null default 1, note text, valid_to text);
create table if not exists photos(id integer primary key, file text not null, title text, event_date text, kind text not null default 'event', sort integer not null default 0, demo integer not null default 0);
create table if not exists requests(id integer primary key, ts text, name text, email text, art text, date text, persons text, message text, status text not null default 'neu');
create table if not exists newsletter(id integer primary key, email text unique, ts text, active integer not null default 1);
create table if not exists belege(id integer primary key autoincrement, ts text not null, user_id integer, lines text not null, brutto_cents integer not null, netto_cents integer not null, ust_cents integer not null, satz real not null,
  zahlart text, station text, bediener text, storno_von integer, storniert integer not null default 0, payload text not null, prev_hash text, hash text not null);
create table if not exists reports(id integer primary key, kind text not null, period text not null, from_date text, to_date text, ts text, data text not null, csv_journal text, csv_summe text, prev_hash text, hash text, sent integer not null default 0, unique(kind,period));
create table if not exists notifications(id integer primary key, ts text, kind text, text text, link text, read integer not null default 0);
create table if not exists assistant_log(key text primary key, ts text, text text);
create table if not exists offline_sync(cid text primary key, ts text, result text);
create table if not exists outbox(id integer primary key, ts text, to_addr text, subject text, body text);
create table if not exists scan_log(id integer primary key, ts text, input text, result text, user_id integer, station_id integer, by_user integer);
create table if not exists ledger(id integer primary key, user_id integer not null, ts text, amount_cents integer not null, reason text);
create index if not exists idx_items_date on order_items(date);
create index if not exists idx_items_week on order_items(week_key);
create index if not exists idx_dishes_week on dishes(week_key);
`);

const q = {
  all: (sql, ...p) => db.prepare(sql).all(...p),
  get: (sql, ...p) => db.prepare(sql).get(...p),
  run: (sql, ...p) => { const r = db.prepare(sql).run(...p); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; },
  tx(fn) { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; } },
};

// ---- settings ----
const DEFAULTS = {
  firma: { name: 'Wöpke Catering', kantine: 'Kantine im KinderMedienZentrum Erfurt', email: 'kantine@woepke.de', instagram: '@woepkekmz', oeffnung: '[Öffnungszeiten bitte im Admin ergänzen]', adresse: '[Adresse bitte im Admin ergänzen]', telefon: '' },
  order: { cutoff_days_before: 1, cutoff_time: '12:00', weeks_ahead: 3, frueh_days: 3, frueh_pct: 5, paket_min_days: 5, paket_pct: 10, registration: true },
  mode: 'test',
  sim_now: '',
  virtual: { kasse: true, mail: true, kartenleser: true },
};
function getSetting(k) {
  const r = q.get('select value from settings where key=?', k);
  if (!r) return JSON.parse(JSON.stringify(DEFAULTS[k] ?? null));
  try { const v = JSON.parse(r.value); return (v && typeof v === 'object' && !Array.isArray(v) && DEFAULTS[k]) ? { ...DEFAULTS[k], ...v } : v; } catch { return DEFAULTS[k]; }
}
function setSetting(k, v) { q.run('insert into settings(key,value) values(?,?) on conflict(key) do update set value=excluded.value', k, JSON.stringify(v)); }

const CONTENT_DEFAULTS = {
  hero: { text: 'Wöpke Catering im KinderMedienZentrum Erfurt: frisch gekocht für die Kantine, Catering für jeden Anlass und Verpflegung rund ums Filmstudio.' },
  catering: [
    { t: 'Filmcatering am Set', x: 'Verpflegung für Drehtage: Frühstück, Mittagessen und Snacks direkt am Set.', c: ['Frühstück', 'Mittagessen', 'Snacks', 'Getränke'] },
    { t: 'Firmen und Events', x: 'Buffets und Menüs für Meetings, Seminare und Firmenfeiern.', c: ['Buffet', 'Menü', 'Kaffeepause', 'Empfang'] },
    { t: 'Fingerfood und Buffets', x: 'Kleine Häppchen und große Platten für jeden Anlass.', c: ['Fingerfood', 'Platten', 'Salate', 'Desserts'] },
    { t: 'Kinder und Schulen', x: 'Kindgerechte Verpflegung für Workshops, Ferienprojekte und Klassen.', c: ['Mittagessen', 'Pausenversorgung', 'Gruppen', 'Allergiehinweise'] },
    { t: 'Feiern und Familie', x: 'Essen für Geburtstage, Familienfeiern und private Feste.', c: ['Buffet', 'Torte', 'Fingerfood', 'Getränke'] },
  ],
  studio: { text: '[Kurzbeschreibung zum Filmstudio und zum KinderMedienZentrum im Admin ergänzen]', studio: '[Größe und Ausstattung ergänzen]', technik: '[Kamera, Licht, Ton ergänzen]', buchung: '[Ansprechpartner und Ablauf ergänzen]' },
  recht: { impressum: '[Impressum bitte im Admin ergänzen]', datenschutz: 'ENTWURF – bitte rechtlich prüfen und Firmendaten ergänzen.\n\nVerantwortlicher: Wöpke Catering (Adresse siehe Impressum).\n\nWelche Daten wir speichern: Bei der Registrierung Name, E-Mail-Adresse und ein verschlüsseltes Passwort; zusätzlich Kundennummer und PIN für die Essensausgabe sowie deine Vorbestellungen (Gericht, Tag, Preis, Zahlart, Abholung). Bei Catering-Anfragen die Angaben aus dem Formular, beim Newsletter die E-Mail-Adresse.\n\nZweck: Abwicklung der Vorbestellung und der Essensausgabe, Abrechnung. Rechtsgrundlage: Vertragserfüllung (Art. 6 Abs. 1 lit. b DSGVO), beim Newsletter deine Einwilligung (lit. a).\n\nCookies: Es wird nur ein technisch notwendiges Anmelde-Cookie gesetzt. Es gibt kein Tracking und keine Werbe-Dienste. Schriften sind lokal eingebunden, es werden keine Daten an Google oder andere Dritte übertragen.\n\nSpeicherdauer: Bestelldaten werden entsprechend der gesetzlichen Aufbewahrungsfristen (z. B. steuerrechtlich) gespeichert, Kontodaten bis zur Löschung deines Kontos.\n\nDeine Rechte: Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit und Widerspruch. Dein Konto kannst du jederzeit selbst löschen (Bereich „Vorbestellen“, Button „Konto löschen“). Beschwerden sind bei der zuständigen Datenschutz-Aufsichtsbehörde möglich.' },
};
function getContent(k) {
  const r = q.get('select value from content where key=?', k);
  if (!r) return JSON.parse(JSON.stringify(CONTENT_DEFAULTS[k] ?? null));
  try { return JSON.parse(r.value); } catch { return CONTENT_DEFAULTS[k]; }
}
function setContent(k, v) { q.run('insert into content(key,value) values(?,?) on conflict(key) do update set value=excluded.value', k, JSON.stringify(v)); }

// ---- passwords ----
function hashPw(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `scrypt$${salt}$${crypto.scryptSync(String(pw), salt, 32).toString('hex')}`;
}
function checkPw(pw, stored) {
  const [t, salt, h] = String(stored).split('$');
  if (t !== 'scrypt' || !salt || !h) return false;
  const a = crypto.scryptSync(String(pw), salt, 32), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function addCol(t, c, def) { if (!db.prepare(`pragma table_info(${t})`).all().some(r => r.name === c)) db.exec(`alter table ${t} add column ${c} ${def}`); }
addCol('groups', 'rang', 'integer not null default 0'); addCol('order_items', 'pin', 'text'); addCol('order_items', 'beleg_id', 'integer'); addCol('users', 'kundennr', 'text'); addCol('users', 'pin', 'text');
const digits = n => { let s = ''; while (s.length < n) s += crypto.randomInt(0, 10); return s; };
// Kundennummer (K + 5 Ziffern), persönliche PIN (4 Ziffern) und Bestell-PIN (6 Ziffern, pro Tag eindeutig) nachtragen
function ensureIds() {
  for (const u of db.prepare('select id from users where kundennr is null or pin is null').all()) {
    let nr; do { nr = 'K' + digits(5); } while (db.prepare('select 1 from users where kundennr=?').get(nr));
    db.prepare('update users set kundennr=coalesce(kundennr,?), pin=coalesce(pin,?) where id=?').run(nr, digits(4), u.id);
  }
  for (const i of db.prepare('select id,date from order_items where pin is null').all()) {
    let p; do { p = digits(6); } while (db.prepare('select 1 from order_items where date=? and pin=?').get(i.date, p));
    db.prepare('update order_items set pin=? where id=?').run(p, i.id);
  }
}
function newUserPin() { return digits(4); }
const newCode = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const b = crypto.randomBytes(10); let s = ''; for (const x of b) s += A[x % A.length]; return s; };

// ---- time (with virtual time travel) ----
function now() { const s = getSetting('sim_now'); if (s) { const d = new Date(s); if (!isNaN(d)) return d; } return new Date(); }
const today = () => U.fmtDate(now());

// ---- seed ----
const DISHES = [
  ['Gulasch mit Spätzle', 'Gemüselasagne'], ['Hähnchen-Curry mit Reis', 'Kichererbsen-Curry'], ['Kartoffelsuppe mit Würstchen', 'Tomatensuppe mit Brötchen'],
  ['Lachsfilet mit Nudeln', 'Spinat-Quiche'], ['Pasta Bolognese', 'Pasta Pesto'], ['Rinderroulade mit Klößen', 'Kürbis-Risotto'],
  ['Schnitzel mit Kartoffelsalat', 'Gemüsestrudel'], ['Erbsensuppe', 'Linsensuppe'], ['Fischfilet mit Püree', 'Falafel-Bowl'],
  ['Currywurst mit Pommes', 'Gemüsebratling'], ['Bratwurst mit Sauerkraut', 'Käsespätzle'], ['Hühnerfrikassee', 'Reispfanne mit Gemüse'],
  ['Königsberger Klopse', 'Ofenkartoffel mit Quark'], ['Gyros mit Reis', 'Gemüsemoussaka'], ['Nudelauflauf', 'Spinatknödel'],
];
function seedWeek(key, status, demo, offset) {
  const p = U.parseKey(key);
  q.run('insert or ignore into weeks(week_key,year,kw,monday,status,note,demo) values(?,?,?,?,?,?,?)', key, p.year, p.kw, U.mondayOf(p.year, p.kw), status, demo ? 'Beispielwoche' : '', demo ? 1 : 0);
  if (q.get('select count(*) n from dishes where week_key=?', key).n) return;
  for (let d = 0; d < 5; d++) {
    const pair = DISHES[(offset * 5 + d) % DISHES.length];
    q.run('insert into dishes(week_key,day,slot,name,price_cents,vegetarisch) values(?,?,?,?,?,?)', key, d, 0, pair[0], 590 + (d % 2) * 40, 0);
    q.run('insert into dishes(week_key,day,slot,name,price_cents,vegetarisch) values(?,?,?,?,?,?)', key, d, 1, pair[1], 550, 1);
  }
}
function demoSvg(i) {
  const pal = [['#f26a1b', '#2b2d31'], ['#9b9da0', '#26282b'], ['#d08a55', '#3a3d42'], ['#7a7c7f', '#f26a1b'], ['#e0a070', '#2b2d31'], ['#a7a9ac', '#cf7a3b'], ['#cf7a3b', '#26282b'], ['#b9b6b0', '#f26a1b']][i % 8];
  const shapes = [
    `<circle cx="400" cy="300" r="170" fill="${pal[1]}" opacity=".85"/><circle cx="400" cy="300" r="120" fill="#f4efe6"/><circle cx="400" cy="300" r="60" fill="${pal[0]}"/>`,
    `<rect x="170" y="190" width="460" height="260" rx="14" fill="${pal[1]}"/><path d="M170 190l50-90 420 70-10 20z" fill="#f4efe6"/><circle cx="400" cy="320" r="70" fill="${pal[0]}"/>`,
    `<path d="M120 480L400 120l280 360z" fill="${pal[1]}"/><circle cx="560" cy="150" r="60" fill="#f4efe6"/>`,
    `<g fill="${pal[1]}"><rect x="140" y="260" width="90" height="220" rx="10"/><rect x="260" y="200" width="90" height="280" rx="10"/><rect x="380" y="300" width="90" height="180" rx="10"/><rect x="500" y="160" width="90" height="320" rx="10"/></g>`,
  ][i % 4];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${pal[0]}"/><stop offset="1" stop-color="#e9e6e0"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/>${shapes}<text x="400" y="565" font-family="sans-serif" font-size="26" font-weight="700" fill="#16171a" text-anchor="middle">Beispielfoto</text></svg>`;
}
function seedDemo() {
  q.tx(() => {
    if (!q.get('select count(*) n from groups').n) {
      q.run('insert into groups(name,discount_pct) values(?,?)', 'Standard', 0);
      q.run('insert into groups(name,discount_pct) values(?,?)', 'Mitarbeiter', 10);
      q.run('insert into groups(name,discount_pct) values(?,?)', 'Gäste Filmproduktion', 5);
    }
    if (!q.get('select count(*) n from stations').n) {
      q.run('insert into stations(name,ort) values(?,?)', 'Ausgabe Kantine', 'Hauptausgabe');
      q.run('insert into stations(name,ort) values(?,?)', 'Bereich B', 'Nebenstelle');
    }
    if (!q.get('select count(*) n from discount_codes').n) {
      q.run('insert into discount_codes(code,kind,value,note) values(?,?,?,?)', 'WILLKOMMEN10', 'prozent', 10, 'Beispiel: 10 Prozent');
      q.run('insert into discount_codes(code,kind,value,note) values(?,?,?,?)', 'EINEURO', 'betrag', 1, 'Beispiel: 1 Euro pro Tag');
    }
    const cur = U.keyForDate(today());
    for (let i = -6; i <= 3; i++) seedWeek(U.shiftKey(cur, i), 'veroeffentlicht', 1, i + 6);
    // demo photos
    if (!q.get('select count(*) n from photos where demo=1').n) {
      const titles = ['Sommerfest', 'Filmdreh-Tag', 'Kinder-Workshop', 'Buffet am Set', 'Weihnachtsfeier', 'Tag der offenen Tür', 'Kochaktion', 'Preview-Abend'];
      titles.forEach((t, i) => {
        const f = `demo-${i + 1}.svg`;
        fs.writeFileSync(path.join(DATA, 'uploads', f), demoSvg(i));
        q.run('insert into photos(file,title,event_date,kind,sort,demo) values(?,?,?,?,?,1)', f, `${t} (Beispiel)`, U.addDays(today(), -30 - i * 17), 'event', i);
      });
      for (let i = 0; i < 4; i++) {
        const f = `demo-s${i + 1}.svg`;
        fs.writeFileSync(path.join(DATA, 'uploads', f), demoSvg(i + 3));
        q.run('insert into photos(file,title,event_date,kind,sort,demo) values(?,?,?,?,?,1)', f, `Studio (Beispiel) ${i + 1}`, null, 'studio', i);
      }
    }
    // demo users + orders
    const pw = hashPw('demo');
    const names = [['Anna Beispiel', 2], ['Ben Muster', 1], ['Clara Test', 3], ['David Demo', 1], ['Eva Probe', 2]];
    const stations = q.all('select id from stations');
    names.forEach(([n, g], i) => {
      const login = `demo${i + 1}@example.org`;
      if (q.get('select 1 from users where login=?', login)) return;
      q.run('insert into users(login,name,email,pass_hash,role,group_id,station_id,card_uid,balance_cents,demo,created_at) values(?,?,?,?,?,?,?,?,?,1,?)',
        login, n, login, pw, 'kunde', g, stations[i % stations.length].id, `DEMO000${i + 1}`, 2000, U.nowStamp(now()));
    });
    const users = q.all('select * from users where demo=1');
    const t = today();
    const weeks = q.all("select * from weeks where demo=1 and status='veroeffentlicht'");
    for (const w of weeks) {
      for (const u of users) {
        for (let d = 0; d < 5; d++) {
          if ((u.id + d + w.kw) % 3 === 0) continue; // nicht jeder bestellt jeden Tag
          const date = U.addDays(w.monday, d);
          if (q.get('select 1 from order_items where user_id=? and date=?', u.id, date)) continue;
          const dish = q.get('select * from dishes where week_key=? and day=? and slot=?', w.week_key, d, (u.id + d) % 2);
          if (!dish) continue;
          const past = date < t;
          const picked = past && ((u.id + d) % 4 !== 0);
          q.run(`insert into order_items(user_id,dish_id,week_key,date,station_id,code,price_cents,discount_cents,final_cents,status,paid,picked_at,picked_station,created_at)
                 values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, u.id, dish.id, w.week_key, date, u.station_id, newCode(), dish.price_cents, 0, dish.price_cents,
            picked ? 'abgeholt' : 'bestellt', picked ? 'bar' : 'offen', picked ? `${date} 12:15:00` : null, picked ? u.station_id : null, `${U.addDays(date, -3)} 09:00:00`);
        }
      }
    }
  });
}
function clearDemo() {
  q.tx(() => {
    const ids = q.all('select id from users where demo=1').map(r => r.id);
    for (const id of ids) { q.run('delete from order_items where user_id=?', id); q.run('delete from ledger where user_id=?', id); q.run('delete from sessions where user_id=?', id); }
    q.run('delete from users where demo=1');
    for (const p of q.all('select file from photos where demo=1')) { try { fs.unlinkSync(path.join(DATA, 'uploads', p.file)); } catch {} }
    q.run('delete from photos where demo=1');
    for (const w of q.all('select week_key from weeks where demo=1')) {
      if (q.get('select 1 from order_items where week_key=?', w.week_key)) continue;
      q.run('delete from dishes where week_key=?', w.week_key); q.run('delete from weeks where week_key=?', w.week_key);
    }
  });
}
function init() {
  if (!q.get("select 1 from users where role='admin'")) {
    q.run('insert into users(login,name,email,pass_hash,role,created_at) values(?,?,?,?,?,?)', '0000', 'Administrator', '', hashPw('0000'), 'admin', U.nowStamp(new Date()));
  }
  if (!q.get("select 1 from settings where key='seeded'")) {
    setSetting('seeded', 1);
    seedDemo();
  }
  // Gruppen-Stufen: höher = besser, die höchste Stufe sind die Stammkunden
  if (!q.get('select 1 from groups where rang>0')) {
    q.run("update groups set rang=1 where name like 'Gäste%'"); q.run("update groups set rang=2 where name='Mitarbeiter'");
  }
  if (!q.get("select 1 from groups where name='Stammkunden'")) q.run("insert into groups(name,discount_pct,rang) values('Stammkunden',10,4)");
  ensureIds();
  try { const r = getContent('recht'); if (r && /^\[Datenschutz/.test(r.datenschutz || '')) setContent('recht', { ...r, datenschutz: CONTENT_DEFAULTS.recht.datenschutz }); } catch {}
}
module.exports = { ensureIds, newUserPin, db, q, DATA, getSetting, setSetting, getContent, setContent, hashPw, checkPw, newCode, now, today, init, seedDemo, clearDemo, DEFAULTS };
