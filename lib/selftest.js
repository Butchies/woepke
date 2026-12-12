'use strict';
// Selbsttest mit eigener Datenbank (data/selftest.db): Ergebnisse und Fehler werden dort dauerhaft protokolliert.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

let sdb = null;
function open(dir) {
  if (sdb) return sdb;
  sdb = new DatabaseSync(path.join(dir, 'selftest.db'));
  sdb.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    create table if not exists runs(id integer primary key, ts text not null, trigger text, ok integer, n_ok integer, n_warn integer, n_fail integer, ms integer);
    create table if not exists checks(id integer primary key, run_id integer not null, grp text, name text, status text, detail text, ms integer);
    create table if not exists errors(id integer primary key, run_id integer, ts text, grp text, name text, status text, detail text);`);
  return sdb;
}
const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
const TEST_LOGIN = 'admin-testkarte', TEST_BALANCE = 100000;

function ensureCard(ctx) {
  const { D, q } = ctx;
  if (!D.getSetting('selftest_secret')) D.setSetting('selftest_secret', crypto.randomBytes(5).toString('hex').toUpperCase());
  let u = q.get('select * from users where login=?', TEST_LOGIN);
  if (!u) q.run("insert into users(login,name,email,pass_hash,role,balance_cents,active,created_at) values(?,?,?,?,?,?,1,?)", TEST_LOGIN, 'Admin-Testkarte (Selbsttest)', '', '-', 'kunde', TEST_BALANCE, stamp());
  else q.run('update users set balance_cents=?, active=1 where id=?', TEST_BALANCE, u.id);
  D.ensureIds();
  return q.get('select * from users where login=?', TEST_LOGIN);
}
const cardCode = ctx => 'W1:SELFTEST-' + ctx.D.getSetting('selftest_secret');
const isSelftestInput = (ctx, input) => String(input || '').trim().toUpperCase().replace(/^W1:/, '') === 'SELFTEST-' + String(ctx.D.getSetting('selftest_secret') || '').toUpperCase();

function checks(ctx) {
  const { D, q, resolveScan, calcPrice, orderCfg } = ctx, L = [];
  const add = (grp, name, fn) => L.push({ grp, name, fn });
  const ok = (detail) => ({ status: 'ok', detail }), warn = (detail) => ({ status: 'warn', detail }), fail = (detail) => ({ status: 'fail', detail });
  const n = (sql, ...p) => Number(q.get(sql, ...p).n);

  // ---- Datenbank
  add('Datenbank', 'Integrität der Datenbank', () => { const r = q.all('pragma integrity_check').map(x => Object.values(x)[0]); return r.length === 1 && r[0] === 'ok' ? ok('Datenbank ist in Ordnung.') : fail('Integritätsprüfung meldet: ' + r.slice(0, 3).join('; ')); });
  add('Datenbank', 'Tabellen vorhanden', () => { const need = ['users', 'order_items', 'dishes', 'weeks', 'groups', 'stations', 'photos', 'ledger', 'scan_log', 'settings']; const have = new Set(q.all("select name from sqlite_master where type='table'").map(x => x.name)); const miss = need.filter(t => !have.has(t)); return miss.length ? fail('Fehlt: ' + miss.join(', ')) : ok(`${need.length} Tabellen gefunden.`); });
  add('Datenbank', 'Datenbankdatei schreibbar', () => { const f = path.join(D.DATA, '.selftest-write'); fs.writeFileSync(f, 'x'); fs.unlinkSync(f); return ok('Datenordner ist beschreibbar.'); });

  // ---- Konten
  add('Konten', 'Kundennummer und PIN vorhanden', () => { const c = n("select count(*) n from users where role='kunde' and active=1 and (kundennr is null or pin is null)"); return c ? fail(`${c} aktive Kunden ohne Kundennummer oder PIN.`) : ok('Alle aktiven Kunden haben Kundennummer und PIN.'); });
  add('Konten', 'Kundennummern eindeutig', () => { const c = n('select count(*) n from (select kundennr from users where kundennr is not null group by kundennr having count(*)>1)'); return c ? fail(`${c} doppelte Kundennummern.`) : ok('Keine doppelten Kundennummern.'); });
  add('Konten', 'Kein negatives Guthaben', () => { const c = n('select count(*) n from users where balance_cents<0'); return c ? fail(`${c} Konten mit negativem Guthaben.`) : ok('Alle Guthaben ≥ 0.'); });
  add('Konten', 'Testzugang 0000', () => { const u = q.get("select * from users where login='0000'"); const weak = u && D.checkPw('0000', u.pass_hash); if (weak && D.getSetting('mode') === 'live') return fail('Live-Betrieb, aber Admin-Passwort ist noch 0000!'); return weak ? warn('Testzugang 0000 ist noch aktiv (nur im Testbetrieb ok). Vor dem Livegang ändern.') : ok('Admin-Passwort wurde geändert.'); });
  add('Konten', 'Admin-Testkarte', () => { const u = q.get('select * from users where login=?', TEST_LOGIN); return u && u.balance_cents === TEST_BALANCE ? ok('Testkarte vorhanden, Guthaben 1.000,00 €.') : fail('Testkarte fehlt oder Guthaben weicht ab.'); });

  // ---- Speiseplan
  add('Speiseplan', 'Veröffentlichte Wochen haben Gerichte', () => { const c = n("select count(*) n from weeks w where status='veroeffentlicht' and not exists(select 1 from dishes d where d.week_key=w.week_key)"); return c ? fail(`${c} veröffentlichte Wochen ohne Gerichte.`) : ok('Alle veröffentlichten Wochen sind befüllt.'); });
  add('Speiseplan', 'Aktuelle oder nächste Woche veröffentlicht', () => { const t = D.today(); const c = n("select count(*) n from weeks where status='veroeffentlicht' and date(monday,'+6 day')>=?", t); return c ? ok(`${c} aktuelle/kommende Wochen veröffentlicht.`) : warn('Keine aktuelle oder kommende Woche veröffentlicht. Kunden können nicht bestellen.'); });
  add('Speiseplan', 'Preise plausibel', () => { const c = n('select count(*) n from dishes where price_cents<=0'); return c ? warn(`${c} Gerichte ohne Preis.`) : ok('Alle Gerichte haben einen Preis.'); });

  // ---- Preise
  add('Preise', 'Preisberechnung ohne Rabatt', () => { const u = { group_id: null }, t = D.today(), c = orderCfg(); const r = calcPrice(u, 590, t, t + ' 08:00:00', 1, null); return c.paket_min_days > 1 && r.final !== 590 ? fail(`Erwartet 5,90 €, berechnet ${(r.final / 100).toFixed(2)} €.`) : ok('Einzelbestellung ohne Rabatt = Listenpreis.'); });
  add('Preise', 'Wochenpaket-Rabatt', () => { const u = { group_id: null }, t = D.today(), c = orderCfg(); if (!(c.paket_pct > 0)) return ok('Kein Wochenpaket-Rabatt eingestellt.'); const r = calcPrice(u, 1000, t, t + ' 08:00:00', c.paket_min_days, null); const exp = Math.round(1000 * c.paket_pct / 100); return r.discount >= exp ? ok(`Ab ${c.paket_min_days} Tagen −${c.paket_pct}% korrekt.`) : fail(`Rabatt ${r.discount} statt mindestens ${exp} Cent.`); });
  add('Preise', 'Rabatt nie über 100 %', () => { const u = { group_id: null }, t = D.today(); const r = calcPrice(u, 1000, t, '2000-01-01 00:00:00', 5, { kind: 'prozent', value: 500, code: 'T' }); return r.final >= 0 && r.final <= 1000 ? ok('Endpreis bleibt zwischen 0 und Listenpreis.') : fail('Endpreis außerhalb des erlaubten Bereichs.'); });

  // ---- Ausgabe-Ablauf (mit Rückgängigmachen)
  add('Ausgabe-Ablauf', 'Testbestellung, Scan, PIN, Bezahlung, Doppelscan', () => {
    const u = q.get('select * from users where login=?', TEST_LOGIN); if (!u) return fail('Testkarte fehlt.');
    const dish = q.get('select * from dishes order by id limit 1'); const t = D.today(); const steps = [];
    D.db.exec('BEGIN');
    try {
      q.run('delete from order_items where user_id=? and date=?', u.id, t);
      const code = D.newCode(); let pin; do { pin = String(100000 + Math.floor(Math.random() * 900000)); } while (q.get('select 1 from order_items where date=? and pin=?', t, pin));
      const price = dish ? dish.price_cents : 590;
      q.run("insert into order_items(user_id,dish_id,week_key,date,code,pin,price_cents,final_cents,created_at) values(?,?,?,?,?,?,?,?,?)", u.id, dish ? dish.id : 0, dish ? dish.week_key : null, t, code, pin, price, price, stamp());
      const a = resolveScan('W1:' + code); if (!a || a.user.id !== u.id || !a.item) throw new Error('QR-Code der Bestellung wird nicht erkannt.'); steps.push('QR');
      const b = resolveScan(pin); if (!b || b.user.id !== u.id) throw new Error('Bestell-PIN wird nicht erkannt.'); steps.push('Bestell-PIN');
      const c = resolveScan(u.kundennr + ' ' + u.pin); if (!c || c.user.id !== u.id) throw new Error('Kundennummer mit PIN wird nicht erkannt.'); steps.push('Kundennr+PIN');
      if (resolveScan(u.kundennr + ' ' + (u.pin === '0000' ? '1111' : '0000'))) throw new Error('Falsche PIN wurde akzeptiert!'); steps.push('falsche PIN abgelehnt');
      const it = q.get('select * from order_items where code=?', code);
      q.run("update order_items set status='abgeholt', paid='guthaben', picked_at=? where id=?", stamp(), it.id);
      q.run('update users set balance_cents=balance_cents-? where id=?', price, u.id);
      const bal = q.get('select balance_cents from users where id=?', u.id).balance_cents; if (bal !== TEST_BALANCE - price) throw new Error('Guthaben falsch abgebucht.'); steps.push('Guthaben −' + (price / 100).toFixed(2) + ' €');
      if (resolveScan(pin)) throw new Error('PIN nach Ausgabe noch gültig (Doppelausgabe möglich)!'); steps.push('Doppelscan blockiert');
    } catch (e) { try { D.db.exec('ROLLBACK'); } catch {} return fail(e.message + (steps.length ? ' (bis dahin ok: ' + steps.join(', ') + ')' : '')); }
    D.db.exec('ROLLBACK');
    const back = q.get('select balance_cents from users where id=?', u.id).balance_cents, left = n('select count(*) n from order_items where user_id=?', u.id);
    if (back !== TEST_BALANCE || left) return fail('Testdaten konnten nicht zurückgesetzt werden.');
    return ok(steps.join(' → ') + '. Alles zurückgesetzt, Guthaben wieder 1.000,00 €.');
  });

  // ---- Abgleich
  add('Abgleich', 'Ausgegebene Bestellungen vollständig', () => { const c = n("select count(*) n from order_items where status='abgeholt' and (picked_at is null or paid='offen')"); return c ? fail(`${c} ausgegebene Bestellungen ohne Zeit oder Zahlart.`) : ok('Alle ausgegebenen Bestellungen haben Zeit und Zahlart.'); });
  add('Abgleich', 'Bestellungen zeigen auf vorhandene Daten', () => { const a = n('select count(*) n from order_items i where not exists(select 1 from users u where u.id=i.user_id)'), b = n('select count(*) n from order_items i where i.dish_id<>0 and not exists(select 1 from dishes d where d.id=i.dish_id)'); return a || b ? fail(`${a} Bestellungen ohne Kunde, ${b} ohne Gericht.`) : ok('Keine verwaisten Bestellungen.'); });
  add('Abgleich', 'Bestell-PINs eindeutig', () => { const m = n('select count(*) n from order_items where pin is null'), d = n('select count(*) n from (select date,pin from order_items group by date,pin having count(*)>1)'); return m || d ? fail(`${m} ohne PIN, ${d} doppelte PINs am selben Tag.`) : ok('Jede Bestellung hat eine eindeutige PIN.'); });
  add('Abgleich', 'Preise stimmen (Preis − Rabatt = Endpreis)', () => { const c = n('select count(*) n from order_items where price_cents-discount_cents<>final_cents'); return c ? fail(`${c} Bestellungen mit falscher Summe.`) : ok('Alle Summen stimmen.'); });
  add('Abgleich', 'Heute: bestellt gegen ausgegeben', () => { const t = D.today(); const o = n("select count(*) n from order_items where date=? and status='bestellt'", t), a = n("select count(*) n from order_items where date=? and status='abgeholt'", t), s = q.get("select coalesce(sum(final_cents),0) s from order_items where date=? and status='abgeholt'", t).s; return ok(`${t}: ${a} ausgegeben (${(s / 100).toFixed(2).replace('.', ',')} €), ${o} noch offen.`); });
  add('Abgleich', 'Nicht abgeholte Bestellungen (Vergangenheit)', () => { const c = n("select count(*) n from order_items where status='bestellt' and date<?", D.today()); return c ? warn(`${c} Bestellungen aus der Vergangenheit wurden nicht abgeholt. Zur Klärung unter „Bestellungen“ → Status „nicht abgeholt“.`) : ok('Keine offenen Altbestellungen.'); });
  add('Abgleich', 'Buchungen (Guthaben) gehören zu Kunden', () => { const c = n('select count(*) n from ledger l where not exists(select 1 from users u where u.id=l.user_id)'); return c ? fail(`${c} Buchungen ohne Kunde.`) : ok('Alle Guthaben-Buchungen sind zuordenbar.'); });

  add('Abgleich', 'Belege: lückenlos und unverändert', () => { const r = ctx.verifyBelege(); return r.ok ? ok(r.detail) : fail(r.detail); });
  add('Abgleich', 'Steuer-Einstellungen', () => { const c = ctx.taxCfg(), miss = []; if (!c.steuernr && !c.ustid) miss.push('Steuernummer/USt-IdNr'); if (!c.anschrift) miss.push('Anschrift'); if (!c.tse_serial) miss.push('TSE'); const lead = `Steuersatz ${c.satz} %`; return miss.length ? warn(`${lead}. Fehlt noch: ${miss.join(', ')}.`) : ok(lead + ', Angaben vollständig.'); });
  // ---- Server
  add('Server', 'Node.js-Version', () => { const [a, b] = process.versions.node.split('.').map(Number); return a > 22 || (a === 22 && b >= 13) ? ok('Node ' + process.version) : fail('Node ' + process.version + ' ist zu alt (mind. 22.13).'); });
  add('Server', 'Freier Speicherplatz', () => { try { const s = fs.statfsSync(D.DATA); const gb = s.bavail * s.bsize / 1073741824; return gb < 1 ? warn(`Nur ${gb.toFixed(1)} GB frei.`) : ok(`${gb.toFixed(0)} GB frei.`); } catch { return ok('Nicht ermittelbar (ok).'); } });
  add('Server', 'Web-Dateien vorhanden', () => { const need = ['index.html', 'app.js', 'app.css', 'admin.html', 'admin.js', 'ausgabe.html', 'manifest.webmanifest', 'sw.js', 'vendor/qrcode.js', 'vendor/jsQR.js', 'icons/icon-192.png']; const miss = need.filter(f => !fs.existsSync(path.join(ctx.PUBLIC, f))); return miss.length ? fail('Fehlt: ' + miss.join(', ')) : ok(`${need.length} Dateien geprüft.`); });
  add('Server', 'Fotos vorhanden und innerhalb der Grenzen', () => { const ph = q.all('select file,kind from photos'); const miss = ph.filter(p => !fs.existsSync(path.join(ctx.UPLOADS, p.file))); const ev = ph.filter(p => p.kind === 'event').length, st = ph.filter(p => p.kind === 'studio').length; if (miss.length) return fail(`${miss.length} Foto-Dateien fehlen.`); return ev > 20 || st > 8 ? warn(`Mehr Fotos als erlaubt (Event ${ev}/20, Studio ${st}/8).`) : ok(`Event ${ev}/20, Studio ${st}/8.`); });
  add('Server', 'Zeit und Zeitmaschine', () => D.getSetting('sim_now') ? warn('Simuliertes Datum ist aktiv! Vor dem Echtbetrieb im Test-Labor zurücksetzen.') : ok('Es gilt die echte Systemzeit.'));
  add('Server', 'Betriebsart', () => ok(D.getSetting('mode') === 'live' ? 'Live-Betrieb.' : 'Testbetrieb.'));
  add('Server', 'App-Download (APK)', () => fs.existsSync(path.join(ctx.PUBLIC, 'downloads', 'woepke-test.apk')) ? ok('APK liegt bereit.') : ok('Keine APK hinterlegt (nur die installierbare Web-App).'));
  add('Server', 'Ausgehende E-Mails', () => { const c = n("select count(*) n from outbox"); return c > 50 ? warn(`${c} E-Mails warten im Postausgang (kein Mailserver eingerichtet).`) : ok(`${c} E-Mails im Postausgang.`); });
  return L;
}

function run(ctx, trigger) {
  const db = open(ctx.D.DATA), t0 = Date.now(), results = [];
  for (const c of checks(ctx)) {
    const s = Date.now(); let r;
    try { r = c.fn(); } catch (e) { r = { status: 'fail', detail: 'Prüfung abgestürzt: ' + e.message }; }
    results.push({ grp: c.grp, name: c.name, status: r.status, detail: r.detail, ms: Date.now() - s });
  }
  const nOk = results.filter(r => r.status === 'ok').length, nWarn = results.filter(r => r.status === 'warn').length, nFail = results.filter(r => r.status === 'fail').length, ts = stamp();
  const id = Number(db.prepare('insert into runs(ts,trigger,ok,n_ok,n_warn,n_fail,ms) values(?,?,?,?,?,?,?)').run(ts, trigger, nFail ? 0 : 1, nOk, nWarn, nFail, Date.now() - t0).lastInsertRowid);
  const ic = db.prepare('insert into checks(run_id,grp,name,status,detail,ms) values(?,?,?,?,?,?)'), ie = db.prepare('insert into errors(run_id,ts,grp,name,status,detail) values(?,?,?,?,?,?)');
  for (const r of results) { ic.run(id, r.grp, r.name, r.status, r.detail, r.ms); if (r.status !== 'ok') ie.run(id, ts, r.grp, r.name, r.status, r.detail); }
  db.exec('delete from checks where run_id<(select coalesce(max(id),0)-200 from runs); delete from runs where id<(select coalesce(max(id),0)-200 from runs);');
  return { id, ts, ok: !nFail, n_ok: nOk, n_warn: nWarn, n_fail: nFail, ms: Date.now() - t0, checks: results };
}
function history(dir) {
  const db = open(dir);
  return { runs: db.prepare('select * from runs order by id desc limit 30').all(), errors: db.prepare('select * from errors order by id desc limit 60').all() };
}
function runChecks(dir, id) { return open(dir).prepare('select grp,name,status,detail,ms from checks where run_id=? order by id').all(id); }
module.exports = { ensureCard, cardCode, isSelftestInput, run, history, runChecks, TEST_LOGIN, TEST_BALANCE };
