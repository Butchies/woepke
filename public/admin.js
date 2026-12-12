'use strict';
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = c => (c / 100).toFixed(2).replace('.', ',') + ' €';
  const DN = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag'];
  const fd = d => d ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' : '';
  const TERM = !!window.TERMINAL;
  async function api(m, p, body) {
    const r = await fetch('/api' + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch {}
    if (!r.ok) { const e = new Error((j && j.error) || 'Fehler'); e.status = r.status; throw e; }
    return j;
  }
  let tt; function toast(t, err) { const e = $('#toast'); e.textContent = t; e.className = 'show' + (err ? ' err' : ''); clearTimeout(tt); tt = setTimeout(() => e.className = '', err ? 5000 : 2600); }
  async function run(fn) { try { return await fn(); } catch (e) { if (e.status === 401) { U = null; return boot(); } toast(e.message, 1); } }
  // ISO-Wochen
  const mondayOf = (y, kw) => { const j4 = new Date(Date.UTC(y, 0, 4)); const d = new Date(j4); d.setUTCDate(j4.getUTCDate() - ((j4.getUTCDay() + 6) % 7) + (kw - 1) * 7); return d.toISOString().slice(0, 10); };
  const keyOf = date => { const d = new Date(date + 'T12:00:00Z'); const t = new Date(d); t.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)); const y = t.getUTCFullYear(); const j1 = new Date(Date.UTC(y, 0, 4)); const kw = 1 + Math.round(((t - j1) / 86400000 - 3 + ((j1.getUTCDay() + 6) % 7)) / 7); return y + '-W' + String(kw).padStart(2, '0'); };
  const addD = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const parseKey = k => { const m = /^(\d{4})-W(\d{2})$/.exec(k); return { y: +m[1], kw: +m[2] }; };
  const shiftKey = (k, n) => { const p = parseKey(k); return keyOf(addD(mondayOf(p.y, p.kw), 7 * n)); };
  const kwLabel = k => 'KW ' + +k.split('-W')[1] + ' / ' + k.slice(0, 4);
  const val = id => ($('#' + id) || {}).value;
  const chk = id => !!($('#' + id) || {}).checked;
  const cents = s => Math.round(parseFloat(String(s).replace(',', '.')) * 100) || 0;
  const eur = c => (c / 100).toFixed(2).replace('.', ',');
  const badge = i => i.status === 'abgeholt' ? '<span class="badge ok">abgeholt</span>' : i.status === 'storniert' ? '<span class="badge no">storniert</span>' : (i.date < ST.today ? '<span class="badge no">nicht abgeholt</span>' : '<span class="badge wait">bestellt</span>');
  function dialog(html) { $('#dlg').innerHTML = `<div class="mo" data-a="dclose"><div class="bx" role="dialog" aria-modal="true">${html}</div></div>`; const f = $('#dlg input,#dlg select,#dlg textarea'); if (f) f.focus(); }
  const dclose = () => { $('#dlg').innerHTML = ''; };

  let U = null, ST = { today: '' }, cur = 'start', S = {};
  const NAV = [
    ['Übersicht', [['start', 'Übersicht'], ['bericht', 'Tagesbericht'], ['meldungen', 'Meldungen'], ['assistent', 'KI-Assistent']]],
    ['Kantine', [['plan', 'Speiseplan'], ['archiv', 'Archiv nach KW'], ['orders', 'Bestellungen'], ['kueche', 'Küchenliste'], ['ausgabe', 'Ausgabe-Terminal']]],
    ['Verwaltung', [['kunden', 'Kunden und Karten'], ['steuer', 'Steuerberater-Export und Belege'], ['qr', 'QR-Generator und PIN'], ['rabatt', 'Gruppen und Rabatte'], ['stationen', 'Stationen']]],
    ['Webseite', [['fotos', 'Events und Fotos'], ['inhalt', 'Texte und Firma'], ['anfragen', 'Anfragen und Post']]],
    ['System', [['selftest', 'Selbsttest und Fehlerlog'], ['app', 'App (APK) und Download'], ['labor', 'Test-Labor (virtuell)'], ['hilfe', 'Anleitungen'], ['settings', 'Einstellungen']]],
  ];

  async function boot() {
    try { U = (await api('GET', '/me')).user; } catch { U = null; }
    if (!U || (TERM ? !['admin', 'ausgabe'].includes(U.role) : U.role !== 'admin' && U.role !== 'ausgabe')) return loginView();
    if (U.role === 'ausgabe' && !TERM) { location.replace('/ausgabe'); return; }
    if (TERM) return termShell();
    shell(); route(); startFlow();
  }
  function loginView(msg) {
    $('#app').innerHTML = `<form class="login" id="lf"><div class="lg">W</div><h1>${TERM ? 'Essensausgabe' : 'Admin-Bereich'}</h1><p class="mut">Wöpke Catering · bitte anmelden</p>
      <label class="f">Name<input id="l1" autocomplete="username" required autofocus></label><label class="f" style="margin-top:10px">Passwort<input id="l2" type="password" autocomplete="current-password" required></label>
      <p class="mut" id="lm" style="color:#b3261e;min-height:20px;font-weight:700">${esc(msg || '')}</p><button class="btn" style="width:100%;justify-content:center">Anmelden</button>
      <p class="mut" style="margin-top:14px">Test-Zugang: Name <b>0000</b>, Passwort <b>0000</b>.<br>Vor dem Live-Betrieb unbedingt ändern.</p></form>`;
    $('#lf').onsubmit = async e => { e.preventDefault(); try { await api('POST', '/login', { login: val('l1'), password: val('l2') }); boot(); } catch (er) { $('#lm').textContent = er.message; } };
  }
  function shell() {
    $('#app').innerHTML = `<div class="shell"><aside class="side" id="side"><div class="lg"><b>W</b><span>Wöpke<br>Admin</span></div><div class="gsw"><input id="gs" placeholder="Suchen: Kunde, Bestellung, Gericht, Seite …" autocomplete="off" aria-label="Suche"><div id="gsr"></div></div><a class="bell" href="#meldungen" id="bell">🔔 Meldungen <span id="bn"></span></a>${NAV.map(([g, it]) => `<div class="grp">${g}</div>${it.map(([k, t]) => `<a class="n" href="#${k}" data-k="${k}">${t}</a>`).join('')}`).join('')}
      <div class="who">Angemeldet: ${esc(U.name)}<br><a href="/" style="color:#f7a46b">Webseite ansehen</a> · <a href="#" data-a="logout" style="color:#f7a46b">Abmelden</a></div></aside><main class="main" id="main"></main></div>`;
  }
  async function route() {
    cur = (location.hash || '#start').slice(1).split('/')[0]; if (!VIEWS[cur]) cur = 'start';
    $$('.side a.n').forEach(a => a.classList.toggle('on', a.dataset.k === cur));
    $('#side').classList.remove('open');
    const m = $('#main'); m.innerHTML = '<p class="mut">Lade …</p>';
    await run(async () => { ST = { ...ST, ...(await api('GET', '/admin/stats')) }; m.innerHTML = '<button class="btn sec menu-t" data-a="menu">☰ Menü</button>' + await VIEWS[cur](); if (AFTER[cur]) AFTER[cur](); });
  }
  window.addEventListener('hashchange', () => { if (!TERM && U) route(); });
  const reload = () => route();
  const T = (title, extra = '') => `<div class="bar"><h1>${title}</h1><div>${extra}</div></div>`;
  const tag = t => `<span class="test">${t}</span>`;

  const VIEWS = {}, AFTER = {};
  // ---------- Übersicht ----------
  VIEWS.start = async () => {
    const s = ST, mx = Math.max(1, ...s.week.map(d => d.bestellt));
    return T('Übersicht') +
      (s.weak_pw ? `<div class="warn red"><b>Testzugang aktiv.</b> Name und Passwort 0000 sind nur zum Ausprobieren. Ändere das Passwort unter <a href="#settings">Einstellungen</a>, bevor die Seite im Internet erreichbar ist.</div>` : '') +
      (s.mode === 'test' ? `<div class="info"><b>Testmodus:</b> Es sind Beispieldaten vorhanden, Kasse, Kartenleser und E-Mail sind virtuell. Im <a href="#labor">Test-Labor</a> kannst du alles ausprobieren, in den <a href="#hilfe">Anleitungen</a> steht der Weg zum Live-Betrieb.</div>` : '') +
      (s.simulated ? `<div class="warn">Simuliertes Datum aktiv: <b>${esc(s.simulated)}</b>. <a href="#labor">Im Test-Labor zurücksetzen</a></div>` : '') +
      `<div class="cards"><div class="card"><div class="mut">Heute bestellt</div><div class="big">${s.heute.bestellt + s.heute.abgeholt}</div><div class="mut">${s.heute.abgeholt} schon abgeholt</div></div>
      <div class="card"><div class="mut">Heute noch offen</div><div class="big">${s.heute.bestellt}</div><div class="mut"><a href="#ausgabe">Zur Ausgabe</a></div></div>
      <div class="card"><div class="mut">Nicht abgeholt (7 Tage)</div><div class="big">${s.nicht_abgeholt_7}</div><div class="mut"><a href="#orders">Anzeigen</a></div></div>
      <div class="card"><div class="mut">Kunden</div><div class="big">${s.kunden}</div><div class="mut">${s.newsletter} Newsletter</div></div>
      <div class="card"><div class="mut">Neue Anfragen</div><div class="big">${s.requests_neu}</div><div class="mut"><a href="#anfragen">Öffnen</a></div></div></div>
      <div class="card"><h2>Diese Woche (${kwLabel(s.key)})</h2><div class="mut">Orange = bestellt, grün = abgeholt. Umsatz laut Vorbestellung: <b>${money(s.umsatz_woche)}</b></div>
      <div class="bars">${s.week.map((d, i) => `<div class="b"><span>${d.bestellt}</span><span class="bar" style="height:${d.bestellt / mx * 100}%"></span><span class="bar g" style="height:${d.abgeholt / mx * 100}%;margin-top:-2px"></span><span>${DN[i].slice(0, 2)} ${fd(d.date)}</span></div>`).join('')}</div></div>
      <div class="card"><h2>Schnellstart</h2><div class="row"><a class="btn" href="#plan">Speiseplan bearbeiten</a><a class="btn sec" href="#ausgabe">Ausgabe öffnen</a><a class="btn sec" href="#kunden">Kunde anlegen</a><a class="btn sec" href="#fotos">Fotos hochladen</a><a class="btn sec" href="/" target="_blank" rel="noopener">Webseite ansehen</a></div></div>`;
  };
  // ---------- Speiseplan ----------
  VIEWS.plan = async () => {
    const key = S.wk || (location.hash.split('/')[1]) || shiftKey(ST.key, 1); S.wk = key;
    const w = await api('GET', '/admin/week/' + key);
    const byDS = {}; w.dishes.forEach(d => byDS[d.day + '-' + d.slot] = d);
    S.weekData = w;
    return T('Speiseplan', `<button class="btn sec" data-a="wk" data-n="-1">‹ Woche</button> <b style="margin:0 8px">${kwLabel(key)}</b> <button class="btn sec" data-a="wk" data-n="1">Woche ›</button>`) +
      `<div class="card"><div class="row" style="margin-bottom:12px"><div class="mut">Montag ${fd(w.monday)} bis Freitag ${fd(addD(w.monday, 4))}${w.n_items ? ` · <b>${w.n_items}</b> Bestellungen vorhanden` : ''}</div></div>
      <div class="row" style="margin-bottom:14px"><label class="f">Status<select id="wstat"><option value="entwurf" ${w.status === 'entwurf' ? 'selected' : ''}>Entwurf (nur Admin sichtbar)</option><option value="veroeffentlicht" ${w.status === 'veroeffentlicht' ? 'selected' : ''}>Veröffentlicht (auf der Webseite)</option></select></label>
      <label class="f grow">Hinweis auf der Karte (optional)<input id="wnote" maxlength="300" value="${esc(w.note || '')}"></label>
      <button class="btn sec" data-a="copyprev">Vorwoche kopieren</button></div>
      <div class="wk"><div></div><div class="hd">Hauptgericht</div><div class="hd">Alternative / vegetarisch</div><div class="hd">Zusatz (Suppe, Dessert)</div>
      ${[0, 1, 2, 3, 4].map(d => `<div class="dh">${DN[d]}<br><span class="mut">${fd(addD(w.monday, d))}</span></div>${[0, 1, 2].map(s => { const x = byDS[d + '-' + s] || {}; return `<div class="cell" data-d="${d}" data-s="${s}" data-id="${x.id || ''}"><input placeholder="Gericht" data-f="name" maxlength="120" value="${esc(x.name || '')}"><div class="row" style="gap:8px;align-items:center"><input data-f="price" inputmode="decimal" placeholder="Preis €" style="width:90px" value="${x.price_cents != null ? eur(x.price_cents) : ''}"><label style="display:flex;gap:5px;align-items:center;font-size:14px"><input type="checkbox" data-f="veg" ${x.vegetarisch ? 'checked' : ''}>vegetarisch</label></div></div>`; }).join('')}`).join('')}</div>
      <div class="row" style="margin-top:16px"><button class="btn" data-a="saveweek">Speichern</button>${w.n_items ? '' : '<button class="btn red" data-a="delweek">Woche löschen</button>'}</div>
      <p class="mut">Leere Felder werden nicht gespeichert. Gerichte mit Bestellungen bleiben erhalten. Preisänderungen gelten auch für noch offene Bestellungen.</p></div>`;
  };
  // ---------- Archiv ----------
  VIEWS.archiv = async () => {
    const ws = await api('GET', '/admin/weeks');
    return T('Archiv nach KW', `<a class="btn sec" href="/api/admin/export">Alle Bestellungen als CSV</a>`) + `<div class="card tw"><table><tr><th>Woche</th><th>Zeitraum</th><th>Status</th><th>Gerichte</th><th>Bestellt</th><th>Abgeholt</th><th>Nicht abgeholt</th><th>Summe</th><th></th></tr>
      ${ws.map(w => `<tr><td><b>${kwLabel(w.week_key)}</b></td><td>${fd(w.monday)} – ${fd(addD(w.monday, 4))}</td><td>${w.status === 'veroeffentlicht' ? '<span class="badge ok">veröffentlicht</span>' : '<span class="badge">Entwurf</span>'}</td><td>${w.n_dishes}</td><td>${w.n_items}</td><td>${w.n_picked}</td><td>${w.n_missed}</td><td>${money(w.sum_cents)}</td><td style="white-space:nowrap"><button class="btn sm sec" data-a="openweek" data-k="${w.week_key}">Karte</button> <a class="btn sm sec" href="/api/admin/export?week=${w.week_key}">CSV</a></td></tr>`).join('')}</table></div>`;
  };
  // ---------- Bestellungen ----------
  VIEWS.orders = async () => {
    const f = S.of || (S.of = { week: ST.key, date: '', status: '', q: '' });
    const ws = await api('GET', '/admin/weeks');
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
    const items = await api('GET', '/admin/orders?' + qs);
    S.items = items;
    return T('Bestellungen') + `<div class="card"><div class="row"><label class="f">Woche<select id="of-week"><option value="">alle</option>${ws.map(w => `<option value="${w.week_key}" ${f.week === w.week_key ? 'selected' : ''}>${kwLabel(w.week_key)}</option>`).join('')}</select></label>
      <label class="f">Tag<input type="date" id="of-date" value="${esc(f.date)}"></label><label class="f">Status<select id="of-status">${[['', 'alle'], ['bestellt', 'bestellt'], ['abgeholt', 'abgeholt'], ['nicht', 'nicht abgeholt'], ['storniert', 'storniert']].map(([v, t]) => `<option value="${v}" ${f.status === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="f grow">Suche Name<input id="of-q" value="${esc(f.q)}"></label><button class="btn" data-a="ofilter">Filtern</button><a class="btn sec" href="/api/admin/export${f.week ? '?week=' + f.week : ''}">CSV</a></div></div>
      <div class="card tw"><div class="mut" style="margin-bottom:6px">${items.length} Einträge${items.length === 500 ? ' (Anzeige auf 500 begrenzt)' : ''}</div><table><tr><th>Datum</th><th>Name</th><th>Gruppe</th><th>Gericht</th><th>Station</th><th>Preis</th><th>Status</th><th>Zahlart</th><th></th></tr>
      ${items.map(i => `<tr><td>${fd(i.date)}</td><td>${esc(i.user_name)}</td><td>${esc(i.group_name || '')}</td><td>${esc(i.dish_name)}</td><td>${esc(i.station_name || '')}</td><td>${i.discount_cents ? `<span class="mut" style="text-decoration:line-through">${money(i.price_cents)}</span> ` : ''}${money(i.final_cents)}</td><td>${badge(i)}</td><td>${esc(i.paid || '')}</td><td style="white-space:nowrap">${i.status === 'bestellt' ? `<button class="btn sm sec" data-a="ostat" data-id="${i.id}" data-s="abgeholt">abgeholt</button> ` : `<button class="btn sm sec" data-a="ostat" data-id="${i.id}" data-s="bestellt">zurück</button> `}<button class="btn sm red" data-a="odel" data-id="${i.id}">löschen</button></td></tr>`).join('')}</table></div>`;
  };
  // ---------- Küche ----------
  VIEWS.kueche = async () => {
    const date = S.kd || ST.today; const k = await api('GET', '/admin/kitchen?date=' + date);
    return T('Küchenliste', `<input type="date" id="kd" value="${date}"> <button class="btn" data-a="kday">Anzeigen</button> <button class="btn sec" data-a="print">Drucken</button>`) +
      `<div class="card"><h2>${DN[(new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7] || ''} ${fd(date)} · ${k.total} Essen</h2>${k.rows.length ? `<table><tr><th>Gericht</th><th>Station</th><th>Anzahl</th><th>Davon abgeholt</th></tr>${k.rows.map(r => `<tr><td>${esc(r.dish)}${r.vegetarisch ? ' 🌱' : ''}</td><td>${esc(r.station)}</td><td><b style="font-size:20px">${r.n}</b></td><td>${r.picked || 0}</td></tr>`).join('')}</table>` : '<p class="mut">Keine Bestellungen für diesen Tag.</p>'}</div>`;
  };
  // ---------- Kunden ----------
  VIEWS.kunden = async () => {
    const [us, gs, sts] = await Promise.all([api('GET', '/admin/users'), api('GET', '/admin/groups'), api('GET', '/admin/stations')]); S.users = us; S.groups = gs; S.stations = sts;
    const q = (S.uq || '').toLowerCase();
    const list = us.filter(u => !q || (u.name + u.login + u.email).toLowerCase().includes(q));
    return T('Kunden und Karten', '<button class="btn" data-a="uedit" data-id="0">+ Neu</button>') + `<div class="card"><div class="row"><label class="f grow">Suche<input id="uq" value="${esc(S.uq || '')}" placeholder="Name, Login oder E-Mail"></label><button class="btn" data-a="usearch">Suchen</button></div></div>
      <div class="card tw"><table><tr><th>Name</th><th>Login</th><th>Rolle</th><th>Gruppe</th><th>Karte</th><th>Kundennr / PIN</th><th>Guthaben</th><th>Best.</th><th></th></tr>${list.map(u => `<tr style="${u.active ? '' : 'opacity:.5'}"><td><b>${esc(u.name)}</b>${u.demo ? tag('Demo') : ''}</td><td>${esc(u.login)}</td><td>${u.role}</td><td>${(() => { const g = gs.find(x => x.id === u.group_id); if (!g) return ''; const top = g.rang > 0 && g.rang >= Math.max(...gs.map(x => x.rang)); return `<span class="rank ${top ? 'top' : ''}">${top ? '★ ' : ''}${esc(g.name)}</span>`; })()}</td><td>${esc(u.card_uid || '–')}</td><td>${esc(u.kundennr || '–')} / ••••</td><td>${money(u.balance_cents)}</td><td>${u.n_items}</td><td style="white-space:nowrap"><button class="btn sm sec" data-a="uedit" data-id="${u.id}">Bearbeiten</button> <button class="btn sm sec" data-a="utop" data-id="${u.id}">Guthaben</button></td></tr>`).join('')}</table></div>`;
  };
  // ---------- Rabatte ----------
  VIEWS.rabatt = async () => {
    const [gs, ds, set] = await Promise.all([api('GET', '/admin/groups'), api('GET', '/admin/discounts'), api('GET', '/admin/settings')]); S.groups = gs; S.disc = ds; const o = set.order;
    return T('Gruppen und Rabatte') + `<div class="info">Alle Rabatte werden addiert (höchstens 100 %): Gruppenrabatt + Wochenpaket + Frühbucher + Rabattcode. Die Preise werden bei jeder Bestellung automatisch neu berechnet.</div>
      <div class="card"><h2>Bestellregeln und automatische Rabatte</h2><div class="row"><label class="f">Bestellschluss: Tage vorher<input id="o1" type="number" min="0" style="width:90px" value="${o.cutoff_days_before}"></label><label class="f">Uhrzeit<input id="o2" style="width:90px" value="${esc(o.cutoff_time)}"></label>
      <label class="f">Wochenpaket ab Tagen<input id="o3" type="number" min="1" max="5" style="width:90px" value="${o.paket_min_days}"></label><label class="f">Rabatt %<input id="o4" type="number" min="0" step="0.5" style="width:90px" value="${o.paket_pct}"></label>
      <label class="f">Frühbucher ab Tagen Vorlauf<input id="o5" type="number" min="0" style="width:90px" value="${o.frueh_days}"></label><label class="f">Rabatt %<input id="o6" type="number" min="0" step="0.5" style="width:90px" value="${o.frueh_pct}"></label>
      <label style="display:flex;gap:6px;align-items:center;font-weight:700"><input type="checkbox" id="o7" ${o.registration ? 'checked' : ''}>Registrierung offen</label><button class="btn" data-a="saveorder">Speichern</button></div></div>
      <div class="card"><h2>Kundengruppen</h2><p class="mut">Die <b>Stufe</b> legt die Rangfolge fest: Die höchste Stufe (standardmäßig <b>Stammkunden</b>) wird beim Kunden und im Ausgabe-Terminal mit ★ hervorgehoben. Der Rabatt gilt für alle Mitglieder.</p><table><tr><th>Name</th><th>Rabatt %</th><th>Stufe (0–5)</th><th></th></tr>${[...gs].sort((a, b) => b.rang - a.rang).map(g => `<tr><td><input data-g="${g.id}" data-f="name" value="${esc(g.name)}"></td><td><input data-g="${g.id}" data-f="discount_pct" type="number" min="0" max="100" step="0.5"  style="width:90px" value="${g.discount_pct}"></td><td><input data-g="${g.id}" data-f="rang" type="number" min="0" max="5" style="width:70px" value="${g.rang}"> <span class="rank ${g.rang > 0 && g.rang >= Math.max(...gs.map(x => x.rang)) ? 'top' : ''}">${g.rang > 0 && g.rang >= Math.max(...gs.map(x => x.rang)) ? '★ höchste Stufe' : 'Stufe ' + g.rang}</span></td><td><button class="btn sm" data-a="gsave" data-id="${g.id}">Speichern</button> <button class="btn sm red" data-a="gdel" data-id="${g.id}">Löschen</button></td></tr>`).join('')}
      <tr><td><input id="gn" placeholder="Neue Gruppe"></td><td><input id="gp" type="number" min="0" max="100" step="0.5" style="width:90px" value="0"></td><td><input id="gr" type="number" min="0" max="5" style="width:70px" value="0"></td><td><button class="btn sm" data-a="gadd">Hinzufügen</button></td></tr></table></div>
      <div class="card"><h2>Rabattcodes</h2><table><tr><th>Code</th><th>Art</th><th>Wert</th><th>Gültig bis</th><th>Aktiv</th><th>Notiz</th><th></th></tr>${ds.map(d => `<tr><td><b>${esc(d.code)}</b></td><td>${d.kind === 'prozent' ? 'Prozent' : 'Betrag €'}</td><td>${d.value}</td><td>${esc(d.valid_to || '–')}</td><td><input type="checkbox" data-dc="${d.id}" ${d.active ? 'checked' : ''}></td><td>${esc(d.note || '')}</td><td><button class="btn sm red" data-a="ddel" data-id="${d.id}">Löschen</button></td></tr>`).join('')}
      <tr><td><input id="dc" placeholder="CODE" style="width:130px"></td><td><select id="dk"><option value="prozent">Prozent</option><option value="betrag">Betrag €</option></select></td><td><input id="dv" type="number" min="0" step="0.5" style="width:90px"></td><td><input id="dt" type="date"></td><td></td><td><input id="dn" placeholder="Notiz"></td><td><button class="btn sm" data-a="dadd">Anlegen</button></td></tr></table></div>`;
  };
  // ---------- QR-Generator und PIN ----------
  const qrData = (text, cell) => { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createDataURL(cell || 8, 3); };
  VIEWS.qr = async () => {
    const us = (await api('GET', '/admin/users')).filter(u => u.role === 'kunde'); S.users = us;
    return T('QR-Generator und PIN') + `<div class="info"><b>So klappt die Ausgabe auch ohne QR-Code:</b> Jede Tagesbestellung hat eine <b>6-stellige Bestell-PIN</b> (sichtbar beim Kunden unter „Meine Bestellungen“). Jeder Kunde hat außerdem eine <b>Kundennummer</b> (K12345) und eine <b>persönliche 4-stellige PIN</b>. Im Ausgabe-Terminal einfach die 6 Ziffern tippen oder <code>K12345 4711</code> eingeben.</div>
      <div class="card"><h2>QR-Generator</h2><div class="row"><label class="f grow">Text, Link oder Code<input id="qt" placeholder="z. B. W1:K12345-4711 oder https://…" value="${esc(location.origin)}"></label><label class="f">Größe<select id="qs"><option value="6">klein</option><option value="8" selected>mittel</option><option value="12">groß</option></select></label><button class="btn" data-a="qrgen">QR erzeugen</button></div><div id="qrout" style="margin-top:14px"></div></div>
      <div class="card"><h2>Kundenkarte drucken</h2><div class="row"><label class="f grow">Kunde<select id="qu"><option value="">Kunde wählen …</option>${us.map(u => `<option value="${u.id}">${esc(u.name)} (${esc(u.kundennr || '')})</option>`).join('')}</select></label><button class="btn" data-a="qrcard">Karte anzeigen</button></div><div id="qrcardout" style="margin-top:14px"></div></div>`;
  };
  VIEWS.app = async () => {
    const pub = await api('GET', '/public'), url = location.origin + '/downloads/woepke-test.apk', has = pub.apk;
    return T('App (APK) und Download') + `<div class="info"><b>Es gibt nur eine App-Version für alle.</b> Kunden sehen Bestellen, Karte und PIN. Meldet sich ein Admin oder ein Ausgabe-Mitarbeiter in der App an, erscheinen zusätzlich die Buttons <b>Admin</b>, <b>Ausgabe</b> und <b>Selbsttest</b>. Dort funktionieren Terminal, Kamera-Scan und der Selbsttest wie am PC. Die Rechte hängen am Konto, nicht an der App.</div>
      <div class="card"><h2>Android-APK</h2>${has ? `<div style="display:flex;flex-wrap:wrap;gap:18px;align-items:center"><img src="${qrData(url, 6)}" alt="QR zum Download" style="background:#fff;padding:8px;border-radius:8px;width:170px;image-rendering:pixelated"><div style="line-height:1.8">Die APK liegt bereit.<br><a class="btn" href="/downloads/woepke-test.apk" download>APK herunterladen</a><br><span class="mut">Mit dem Handy den QR-Code scannen oder die Adresse öffnen:<br><code>${esc(url)}</code></span></div></div>` : `<p>Noch keine APK hinterlegt. Auf dem PC im Ordner <code>app-bauen</code> die Datei <code>bauen.bat</code> ausführen (Anleitung dort in der README). Sie legt die Datei automatisch nach <code>public/downloads/woepke-test.apk</code>, danach erscheint sie hier und auf der Webseite.</p>`}</div>
      <div class="card"><h2>Installieren auf dem Handy</h2><ol style="line-height:1.7"><li>APK-Datei auf dem Android-Handy öffnen (oder per QR-Code laden).</li><li>Einmalig „Installation aus dieser Quelle zulassen“ bestätigen.</li><li>App öffnen, mit dem eigenen Konto anmelden. Admin-Konten sehen die zusätzlichen Buttons.</li></ol><p class="mut">iPhone: Webseite in Safari öffnen → Teilen → „Zum Home-Bildschirm“. Eine echte iOS-App braucht einen Mac mit Xcode und ein Apple-Entwicklerkonto.</p></div>`;
  };
  // ---------- Kassenbon / Beleg ----------
  const dEu = c => (c / 100).toFixed(2).replace('.', ',');
  const fdt = t => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)} ${t.slice(11, 19)}`;
  function bonHtml(b) {
    const f = b.firma || {}, sto = !!b.storno_von;
    return `<div class="bon"><div class="bc"><b>${esc(f.firma || 'Wöpke Catering')}</b><br>${esc(f.anschrift || '[Anschrift im Admin eintragen]')}<br>${f.steuernr ? 'St.-Nr. ' + esc(f.steuernr) : ''}${f.ustid ? ' · USt-IdNr ' + esc(f.ustid) : ''}</div><hr>
      <div class="br"><span>${sto ? 'STORNO-BELEG' : 'Beleg'} Nr. ${b.id}</span><span>${fdt(b.ts)}</span></div>${sto ? `<div>Storno zu Beleg Nr. ${b.storno_von}</div>` : ''}<hr>
      ${b.lines.map(l => `<div class="br"><span>1 × ${esc(l.n)}</span><span>${dEu(l.c)} €</span></div>`).join('')}<hr>
      <div class="br"><b>Summe brutto</b><b>${dEu(b.brutto_cents)} €</b></div>
      <div class="br"><span>Netto (${String(b.satz).replace('.', ',')} % USt)</span><span>${dEu(b.netto_cents)} €</span></div><div class="br"><span>Umsatzsteuer ${String(b.satz).replace('.', ',')} %</span><span>${dEu(b.ust_cents)} €</span></div><hr>
      <div class="br"><span>Zahlart</span><span>${esc({ bar: 'Bar', karte: 'Karte', guthaben: 'Guthaben', rechnung: 'Rechnung', bezahlt: 'Vorab bezahlt' }[b.zahlart] || b.zahlart)}</span></div>
      <div class="br"><span>Station</span><span>${esc(b.station || '–')}</span></div><div class="br"><span>Bediener</span><span>${esc(b.bediener || '')}</span></div>
      <div class="br"><span>Kasse</span><span>${esc(f.kasse_serial || '')}</span></div><div class="br"><span>TSE-Seriennr.</span><span>${esc(b.tse || 'nicht angebunden')}</span></div>
      ${b.tse ? '' : '<div class="bw">Kein TSE-gesicherter Beleg (Testbetrieb / TSE nicht angebunden)</div>'}<div class="bc">Vielen Dank!</div></div>`;
  }
  async function showBon(id) {
    const b = await api('GET', '/ausgabe/beleg/' + id);
    dialog(`<h2>Beleg Nr. ${b.id}</h2>${bonHtml(b)}<div class="row" style="margin-top:12px"><button class="btn" data-a="bonprint" data-id="${b.id}">Drucken</button><button class="btn sec" data-a="dclose">Schließen</button></div>`);
  }
  function printBon() {
    const el = $('#dlg .bon'); if (!el) return; const w = window.open('', '_blank'); if (!w) return toast('Pop-up wurde blockiert', 1);
    w.document.write(`<title>Beleg</title><style>body{font:13px monospace;width:300px;margin:10px auto}.br{display:flex;justify-content:space-between;gap:8px}.bc{text-align:center}hr{border:0;border-top:1px dashed #000}.bw{margin:8px 0;padding:4px;border:1px solid #000;text-align:center;font-weight:bold}</style>${el.outerHTML}`); w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
  }
  // ---------- Tagesbericht ----------
  const cardR = (t, v, sub) => `<div class="card"><div class="mut">${t}</div><div class="big">${v}</div><div class="mut">${sub || ''}</div></div>`;
  const tbl = (head, rows) => `<table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${head.length}">–</td></tr>`}</table>`;
  const PAYN = { bar: 'Bar', karte: 'Karte', guthaben: 'Guthaben', rechnung: 'Rechnung', bezahlt: 'Vorab bezahlt' };
  function reportHtml(r) {
    return `<div class="info"><b>Zusammenfassung des Assistenten:</b> ${esc(r.text_llm || r.text)}</div>
      <div class="cards">${cardR('Essen bestellt', r.total, `${r.ausgegeben} ausgegeben · ${r.offen} offen`)}${cardR('Einnahmen (erwartet)', money(r.expected_cents), `davon kassiert: ${money(r.collected_cents)}`)}${cardR('Rabatte gewährt', money(r.discount_cents), 'in den Preisen schon abgezogen')}${cardR('Nächster Tag', r.next.total, `${esc(r.next.label)}${r.next.avg_weekday ? ' · üblich ca. ' + r.next.avg_weekday : ''}`)}</div>
      <div class="card tw"><h2>Was wurde bestellt</h2>${tbl(['Gericht', 'Anzahl', 'Summe'], r.by_dish.map(d => [esc(d.name), d.n, money(d.cents)]))}</div>
      <div class="card tw"><h2>Nach Station</h2>${tbl(['Station', 'Anzahl', 'Summe'], r.by_station.map(d => [esc(d.name), d.n, money(d.cents)]))}</div>
      <div class="card tw"><h2>Nach Gruppe</h2>${tbl(['Gruppe', 'Anzahl', 'Summe'], r.by_group.map(d => [esc(d.name), d.n, money(d.cents)]))}</div>
      <div class="card tw"><h2>Kassiert nach Zahlart</h2>${tbl(['Zahlart', 'Summe'], Object.entries(r.paid).map(([k, v]) => [PAYN[k] || k, money(v)]))}<p class="mut">Die Einnahmen sind eine Schätzung aus den Bestellungen. Maßgeblich ist die Kasse.</p></div>
      ${r.next.total ? `<div class="card tw"><h2>Vorschau ${esc(r.next.label)}</h2>${tbl(['Gericht', 'Anzahl'], r.next.by_dish.map(d => [esc(d.name), d.n]))}</div>` : ''}`;
  }
  VIEWS.bericht = async () => {
    const r = await api('GET', '/admin/tagesbericht' + (S.rdate ? '?date=' + S.rdate : '')); S.rdate = r.date;
    return T('Tagesbericht ' + esc(r.label), `<input type="date" id="rd" value="${esc(S.rdate)}"> <button class="btn sm" data-a="rgo">Anzeigen</button> <button class="btn sm sec" data-a="rprint">Drucken</button>`) + reportHtml(r);
  };
  VIEWS.meldungen = async () => {
    const r = await api('GET', '/admin/notifications'); await api('POST', '/admin/notifications/read'); bellUpdate(0);
    return T('Meldungen', '<button class="btn sm" data-a="notifperm">Browser-Benachrichtigung erlauben</button>') + `<div class="info">Bei jeder neuen Bestellung, zum Bestellschluss (Küchenzettel), morgens (Tageszusammenfassung) und nachmittags (Abgleich nicht abgeholt) gibt es hier eine Meldung. Zusätzlich geht eine E-Mail an die Firmenadresse (im Testbetrieb im Postausgang). Bei geöffnetem Admin-Bereich ertönt ein Signal.</div><div class="card tw">${tbl(['Zeit', 'Art', 'Meldung'], r.items.map(x => [esc(x.ts), esc({ bestellung: 'Neue Bestellung', kueche: 'Küchenzettel', tag: 'Tagesstart', abgleich: 'Abgleich' }[x.kind] || x.kind), esc(x.text)]))}</div>`;
  };
  VIEWS.assistent = async () => {
    const r = await api('GET', '/admin/assistant');
    return T('KI-Assistent') + `<div class="info"><b>Der Assistent arbeitet automatisch im Hintergrund</b> (jede Minute): Er schließt die Bestellung zum Bestellschluss ab und schickt den <b>Küchenzettel</b> mit allen Gerichten und Mengen, meldet jede <b>neue Bestellung</b>, fasst morgens den <b>Tag</b> zusammen (Mengen, Einnahmen, Vergleich mit dem Durchschnitt des Wochentags) und gleicht nachmittags die <b>nicht abgeholten</b> Bestellungen ab. Das sind feste Regeln und Statistik, keine Sprach-KI. Wer möchte, kann unten einen eigenen KI-Server (OpenAI-kompatibel, z. B. lokal im Haus) eintragen, der die Zusammenfassungen verständlicher formuliert. Die Zahlen bleiben dabei immer die aus der Datenbank.</div>
      <div class="card tw"><h2>Vorausschau</h2>${tbl(['Tag', 'Bestellt', 'Üblich (Ø)', 'Einnahmen (erw.)', 'Bestellschluss'], r.days.map(d => [esc(d.label), d.total, d.avg ?? '–', money(d.expected_cents), d.open ? 'noch offen' : 'abgeschlossen']))}</div>
      <div class="card"><h2>Optionaler KI-Server</h2><div class="row"><label class="f grow">Adresse (bis /v1)<input id="al" value="${esc(r.config.llm_url)}" placeholder="http://192.168.178.32:8000/v1"></label><label class="f">Modell<input id="am" value="${esc(r.config.llm_model)}" placeholder="optional"></label><label class="f">Schlüssel<input id="ak" type="password" placeholder="${r.config.has_key ? 'gespeichert' : 'optional'}"></label><button class="btn" data-a="assave">Speichern</button></div><p class="mut">Ohne Eintrag arbeitet der Assistent mit seinen festen Regeln. Funktioniert der KI-Server nicht, wird automatisch der Regeltext verwendet. Die Anbindung ist noch nicht mit einem echten KI-Server getestet.</p></div>
      <div class="card tw"><h2>Letzte automatische Aktionen</h2>${tbl(['Zeit', 'Aktion'], r.log.map(x => [esc(x.ts), esc(x.text)]))}</div>`;
  };
  // ---------- Suche, Meldungen, Start-Ablauf ----------
  const bellUpdate = n => { const b = $('#bn'); if (b) b.textContent = n ? `(${n})` : ''; const l = $('#bell'); if (l) l.classList.toggle('new', !!n); };
  let lastUnread = 0, ntTimer = null;
  function beep() { try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain(); o.connect(g); g.connect(a.destination); o.frequency.value = 880; g.gain.value = 0.08; o.start(); o.stop(a.currentTime + 0.18); } catch {} }
  async function notifPoll() {
    if (!U || U.role !== 'admin' || TERM) return;
    try { const r = await api('GET', '/admin/notifications'); if (cur === 'meldungen') { bellUpdate(0); } else { if (r.unread > lastUnread) { const n = r.items[0]; toast('🔔 ' + n.text); beep(); try { if (window.Notification && Notification.permission === 'granted') new Notification('Wöpke', { body: n.text }); } catch {} } bellUpdate(r.unread); lastUnread = r.unread; } } catch {}
  }
  function startFlow() {
    if (ntTimer || TERM || !U || U.role !== 'admin') return; ntTimer = setInterval(notifPoll, 20000); notifPoll();
    const gs = $('#gs'); let gt;
    gs.oninput = () => { clearTimeout(gt); gt = setTimeout(doSearch, 250); }; gs.onkeydown = e => { if (e.key === 'Escape') { gs.value = ''; $('#gsr').innerHTML = ''; } };
    document.addEventListener('click', e => { if (!e.target.closest('.gsw')) { const r = $('#gsr'); if (r) r.innerHTML = ''; } });
    run(async () => {
      const si = await api('GET', '/admin/start-info');
      if (si.firstrun) await new Promise(res => { FIRSTRES = res; firstRunDialog(); });
      if (si.report_due) { const r = await api('GET', '/admin/tagesbericht'); await new Promise(res => { REPRES = res; dialog(`<h2>Tagesbericht ${esc(r.label)}</h2><div class="stl" style="max-height:62vh">${reportHtml(r)}</div><div class="row" style="margin-top:12px"><button class="btn" data-a="repok">Danke, weiter</button><button class="btn sec" data-a="repgo">Ganzer Bericht</button></div>`); }); }
    });
  }
  let FIRSTRES = null, REPRES = null;
  async function firstRunDialog() {
    let sys = {}; try { sys = await api('GET', '/admin/system'); } catch {}
    dialog(`<h2>Willkommen! Kurzanleitung für den Start</h2><div class="stl" style="max-height:60vh"><ol style="line-height:1.7;padding-left:20px">
      <li><b>Passwort ändern:</b> Einstellungen → Passwort. Der Testzugang 0000 ist nur zum Ausprobieren.</li>
      <li><b>Firma und Texte:</b> „Texte und Firma“: Öffnungszeiten, Adresse, E-Mail, Impressum, Datenschutz.</li>
      <li><b>Speiseplan:</b> „Speiseplan“: Woche anlegen, Gerichte mit Preis eintragen, <b>veröffentlichen</b>.</li>
      <li><b>Stationen und Gruppen:</b> „Stationen“ und „Gruppen und Rabatte“ prüfen (Stammkunden = höchste Stufe).</li>
      <li><b>Ausgabe testen:</b> „Selbsttest und Fehlerlog“: QR-Code ausdrucken und vor jedem Start am Terminal scannen.</li>
      <li><b>Erreichbarkeit:</b> Im Heimnetz unter <code>http://${esc((sys.ips && sys.ips[0]) || 'IP-DES-PCS')}:${esc(sys.port || 8080)}</code>, für das Internet siehe „Anleitungen“.</li>
      <li><b>Live schalten:</b> Demo-Daten löschen (Test-Labor), dann in den Einstellungen auf Live-Betrieb stellen.</li>
      <li><b>Meldungen und Tagesbericht:</b> Neue Bestellungen erscheinen unter 🔔 Meldungen. Beim ersten Login jedes Tages kommt der Tagesbericht. Mit der Suche links findest du Kunden, Bestellungen, Gerichte und Seiten.</li></ol></div>
      <div class="row" style="margin-top:12px"><button class="btn" data-a="firstok">Los geht's</button></div>`);
  }
  async function doSearch() {
    const v = $('#gs').value.trim(), box = $('#gsr'); if (v.length < 2) { box.innerHTML = ''; return; }
    const pages = NAV.flatMap(([, it]) => it).filter(([, t]) => t.toLowerCase().includes(v.toLowerCase())).slice(0, 4);
    let r = { customers: [], orders: [], dishes: [] }; try { r = await api('GET', '/admin/search?q=' + encodeURIComponent(v)); } catch {}
    const sec = (t, items) => items.length ? `<div class="gsh">${t}</div>${items.join('')}` : '';
    box.innerHTML = sec('Seiten', pages.map(([k, t]) => `<a href="#${k}" data-a="gsgo">${esc(t)}</a>`)) + sec('Kunden', r.customers.map(c => `<a href="#kunden" data-a="gsgo" data-q="${esc(c.name)}">${esc(c.name)} <small>${esc(c.kundennr || c.email || '')}</small></a>`)) +
      sec('Bestellungen', r.orders.map(o => `<a href="#orders" data-a="gsgo">${fd(o.date)} · ${esc(o.user_name)} · ${esc(o.dish_name)} <small>${o.status}</small></a>`)) + sec('Gerichte', r.dishes.map(d => `<a href="#plan" data-a="gsgo">${esc(d.name)} <small>${esc(d.week_key)} · ${money(d.price_cents)}</small></a>`)) || '<div class="gsh">Nichts gefunden</div>';
  }
  AFTER.hilfe = () => { const f = $('#hs'); if (f) f.oninput = () => { const v = f.value.toLowerCase(); $$('.acc details').forEach(d => { const hit = !v || d.textContent.toLowerCase().includes(v); d.style.display = hit ? '' : 'none'; if (v && hit) d.open = true; else if (!v) d.open = false; }); }; };
  function stReportHtml(r) {
    return `<div class="info">${esc(r.firma.name)} · ${esc(r.from)} bis ${esc(r.to)}${r.firma.steuernr ? ' · St.-Nr. ' + esc(r.firma.steuernr) : ''}</div>
      <div class="cards">${cardR('Belege', r.n_belege, r.n_storno ? r.n_storno + ' Storno(s)' : 'keine Stornos')}${cardR('Brutto', dEu(r.brutto) + ' €', 'Netto ' + dEu(r.netto) + ' €')}${cardR('Umsatzsteuer', dEu(r.ust) + ' €', r.by_satz.map(x => String(x.satz).replace('.', ',') + ' %').join(' / '))}${cardR('Rabatte', dEu(r.rabatt) + ' €', 'Listenpreise ' + dEu(r.listenpreis) + ' €')}</div>
      <div class="card tw"><h2>Nach Steuersatz</h2>${tbl(['Satz', 'Brutto', 'Netto', 'USt'], r.by_satz.map(x => [String(x.satz).replace('.', ',') + ' %', dEu(x.brutto) + ' €', dEu(x.netto) + ' €', dEu(x.ust) + ' €']))}</div>
      <div class="card tw"><h2>Nach Zahlart</h2>${tbl(['Zahlart', 'Belege', 'Brutto'], Object.entries(r.by_zahlart).map(([k, v]) => [PAYN[k] || k, v.n, dEu(v.brutto) + ' €']))}</div>
      <div class="card tw"><h2>Weitere Angaben (kein Umsatz)</h2>${tbl(['Angabe', 'Wert'], [['Guthaben-Aufladungen', dEu(r.aufladungen) + ' €'], ['Nicht abgeholte Bestellungen', r.nicht_abgeholt.n + ' / ' + dEu(r.nicht_abgeholt.s) + ' €']])}</div>
      <div class="card"><h2>Plausibilitätsprüfung</h2>${r.notes.length ? '<ul>' + r.notes.map(n => `<li>${esc(n)}</li>`).join('') + '</ul>' : '<p>Keine Auffälligkeiten.</p>'}<p class="mut">Belegkette: ${esc(r.chain)}</p></div>`;
  }
  VIEWS.steuer = async () => {
    const [r, bl] = await Promise.all([api('GET', '/admin/steuer'), api('GET', '/admin/belege')]); const c = r.cfg, KN = { tag: 'Tag', woche: 'Woche', monat: 'Monat' };
    const today = new Date().toISOString().slice(0, 10);
    return T('Steuerberater-Export und Belege') + `<div class="warn"><b>Wichtig, bitte lesen:</b> Dieses Programm erzeugt Belege, Tages-, Wochen- und Monatsabschlüsse und CSV-Dateien für den Steuerberater. Es ist <b>keine zertifizierte Registrierkasse</b> und hat <b>keine TSE</b>. Wer Barzahlungen oder Kartenzahlungen mit einem elektronischen System erfasst, braucht dafür nach § 146a AO in der Regel eine zertifizierte Kasse mit TSE (Belegausgabepflicht, Einzelaufzeichnung, DSFinV-K). Bitte mit dem Steuerberater klären, ob Barverkäufe über eine Fremdkasse laufen. Die Belege hier tragen deshalb den Vermerk „Kein TSE-gesicherter Beleg“.</div>
      <div class="info">Steuersatz: Speisen in der Gastronomie und Gemeinschaftsverpflegung gelten seit 1.1.2026 mit <b>7 %</b>, Getränke mit 19 %. Dieses Programm rechnet mit einem Satz für alle Essen (hier einstellbar). Getränke oder andere Satzarten bitte mit dem Steuerberater abstimmen.</div>
      <div class="card"><h2>Angaben auf dem Beleg und für den Steuerberater</h2><div class="row"><label class="f grow">Firma<input id="t-firma" value="${esc(c.firma)}"></label><label class="f grow">Anschrift<input id="t-adr" value="${esc(c.anschrift)}" placeholder="Straße, PLZ Ort"></label></div>
      <div class="row"><label class="f">Steuernummer<input id="t-nr" value="${esc(c.steuernr)}"></label><label class="f">USt-IdNr<input id="t-ust" value="${esc(c.ustid)}"></label><label class="f">Steuersatz %<select id="t-satz">${[7, 19, 0].map(x => `<option ${+c.satz === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label><label class="f grow">E-Mail Steuerberater<input id="t-mail" value="${esc(c.steuerberater)}" placeholder="name@kanzlei.de"></label></div>
      <div class="row"><label class="f">Kassen-Seriennummer<input id="t-kasse" value="${esc(c.kasse_serial)}"></label><label class="f">TSE-Seriennummer<input id="t-tse" value="${esc(c.tse_serial)}" placeholder="leer = keine TSE"></label><label style="display:flex;gap:6px;align-items:center;font-weight:700"><input type="checkbox" id="t-auto" ${c.auto_mail ? 'checked' : ''}>Abschlüsse automatisch senden</label><button class="btn" data-a="stsave">Speichern</button></div></div>
      <div class="info"><b>Automatik:</b> Der Assistent erstellt nach Tagesende den <b>Tagesabschluss</b>, nach Wochenende den <b>Wochenabschluss</b> und nach Monatsende den <b>Monatsabschluss</b> (Summen nach Steuersatz und Zahlart, Rabatte, Stornos, Einzelbeleg-Journal, Plausibilitätsprüfung) und sendet sie an die Steuerberater-Adresse (im Testbetrieb in den Postausgang). Fertige Abschlüsse sind in einer Kette gesichert und werden nicht mehr verändert. Das ist kein Lernen einer Sprach-KI, sondern feste Regeln und Rechnungen. Belegkette: <b>${esc(r.chain.detail)}</b></div>
      <div class="card"><h2>Vorschau oder Abschluss nachträglich erstellen</h2><div class="row"><label class="f">Art<select id="sp-kind"><option value="tag">Tag</option><option value="woche">Woche</option><option value="monat">Monat</option></select></label><label class="f">Zeitraum<input id="sp-per" value="${today}" placeholder="2026-12-11 · 2026-W50 · 2026-12"></label><button class="btn sec" data-a="stprev">Vorschau</button><button class="btn" data-a="stmake">Abschluss erstellen</button></div><p class="mut">Format: Tag 2026-12-11, Woche 2026-W50, Monat 2026-12. Abschlüsse gibt es erst, wenn der Zeitraum vorbei ist.</p></div>
      <div class="card tw"><h2>Fertige Abschlüsse</h2><table><tr><th>Art</th><th>Zeitraum</th><th>Erstellt</th><th>Gesendet</th><th></th></tr>${r.reports.map(x => `<tr><td>${KN[x.kind]}</td><td>${esc(x.period)}</td><td>${esc(x.ts)}</td><td>${x.sent ? 'ja' : 'nein'}</td><td style="white-space:nowrap"><button class="btn sm sec" data-a="strep" data-id="${x.id}">Ansehen</button> <a class="btn sm" href="/api/admin/steuer/download/${x.id}?type=journal">Journal CSV</a> <a class="btn sm" href="/api/admin/steuer/download/${x.id}?type=summe">Summen CSV</a> <button class="btn sm sec" data-a="stsend" data-id="${x.id}">Senden</button></td></tr>`).join('') || '<tr><td colspan="5">Noch keine Abschlüsse. Sie entstehen automatisch nach Tages-, Wochen- und Monatsende.</td></tr>'}</table></div>
      <div class="card tw"><h2>Letzte Belege</h2><table><tr><th>Nr.</th><th>Zeit</th><th>Brutto</th><th>USt</th><th>Zahlart</th><th>Station</th><th></th></tr>${bl.items.map(b => `<tr style="${b.storniert ? 'opacity:.55' : ''}"><td>${b.id}${b.storno_von ? ' (Storno zu ' + b.storno_von + ')' : b.storniert ? ' (storniert)' : ''}</td><td>${esc(b.ts)}</td><td>${dEu(b.brutto_cents)} €</td><td>${dEu(b.ust_cents)} €</td><td>${esc(b.zahlart || '')}</td><td>${esc(b.station || '')}</td><td style="white-space:nowrap"><button class="btn sm sec" data-a="bonshow" data-id="${b.id}">Bon</button>${b.storno_von || b.storniert ? '' : ` <button class="btn sm red" data-a="bstorno" data-id="${b.id}">Storno</button>`}</td></tr>`).join('') || '<tr><td colspan="7">Noch keine Belege.</td></tr>'}</table></div>`;
  };
  VIEWS.selftest = async () => {
    const r = await api('GET', '/admin/selftest'); const img = qrData(r.card.code, 8);
    return T('Selbsttest und Fehlerlog', '<button class="btn" data-a="stopen">Selbsttest jetzt starten</button>') + `<div class="info"><b>So geht es:</b> Vor jedem Start den Selbsttest-QR-Code am Ausgabe-Terminal oder am PC-Terminal scannen. Es öffnet sich automatisch ein Fenster, das alles durchläuft: Datenbank, Konten, Speiseplan, Preise, einen kompletten Testablauf (Bestellung, QR, PIN, Bezahlung, Doppelscan) und den Abgleich der Bestellungen. Die Testbestellung wird danach vollständig zurückgesetzt, es bleiben keine Daten übrig. Ergebnisse und Fehler stehen in einer <b>eigenen Datenbank</b> (<code>data/selftest.db</code>). Beim Programmstart läuft der Test ebenfalls automatisch.</div>
      <div class="card"><h2>Admin-Testkarte</h2><div style="display:flex;flex-wrap:wrap;gap:18px;align-items:center"><img src="${img}" alt="Selbsttest-QR" style="background:#fff;padding:8px;border-radius:8px;width:200px;image-rendering:pixelated"><div style="line-height:1.8"><b>${esc(r.card.name)}</b><br>Guthaben: <b>${money(r.card.balance_cents)}</b> (nur zum Test, wird nach jedem Lauf wieder auf 1.000 € gesetzt)<br><span class="mut">Der Code startet nur den Selbsttest. Er bucht kein echtes Essen aus.</span><div class="row" style="margin-top:8px"><button class="btn sm sec" data-a="qrprint" data-src="${img}" data-cap="Selbsttest · Wöpke Ausgabe">Drucken</button><button class="btn sm red" data-a="stnew">Neuen Code erzeugen</button></div></div></div></div>
      <div class="card tw"><h2>Letzte Testläufe</h2><table><tr><th>Zeit</th><th>Auslöser</th><th>Ergebnis</th><th>OK</th><th>Hinweise</th><th>Fehler</th><th></th></tr>${r.runs.map(x => `<tr><td>${esc(x.ts)}</td><td>${esc(x.trigger || '')}</td><td>${x.ok ? (x.n_warn ? '<span class="badge wait">mit Hinweisen</span>' : '<span class="badge ok">bestanden</span>') : '<span class="badge no">Fehler</span>'}</td><td>${x.n_ok}</td><td>${x.n_warn}</td><td>${x.n_fail}</td><td><button class="btn sm sec" data-a="stdetail" data-id="${x.id}">Protokoll</button></td></tr>`).join('') || '<tr><td colspan="7">Noch kein Lauf.</td></tr>'}</table></div>
      <div class="card tw"><h2>Fehlerlog (Hinweise und Fehler)</h2><table><tr><th>Zeit</th><th>Bereich</th><th>Prüfung</th><th>Stufe</th><th>Meldung</th></tr>${r.errors.map(x => `<tr><td>${esc(x.ts)}</td><td>${esc(x.grp)}</td><td>${esc(x.name)}</td><td>${x.status === 'fail' ? '<span class="badge no">Fehler</span>' : '<span class="badge wait">Hinweis</span>'}</td><td>${esc(x.detail)}</td></tr>`).join('') || '<tr><td colspan="5">Keine Fehler protokolliert.</td></tr>'}</table></div>`;
  };
  VIEWS.stationen = async () => {
    const sts = await api('GET', '/admin/stations');
    return T('Stationen') + `<div class="info">Stationen sind Ausgabeorte oder Bereiche (z. B. Kantine, Bereich 2, Filmstudio). Bestellungen und Küchenliste werden danach getrennt.</div><div class="card"><table><tr><th>Name</th><th>Ort / Hinweis</th><th></th></tr>${sts.map(s => `<tr><td><input data-s="${s.id}" data-f="name" value="${esc(s.name)}"></td><td><input data-s="${s.id}" data-f="ort" value="${esc(s.ort || '')}"></td><td><button class="btn sm" data-a="ssave" data-id="${s.id}">Speichern</button> <button class="btn sm red" data-a="sdel" data-id="${s.id}">Löschen</button></td></tr>`).join('')}
      <tr><td><input id="sn" placeholder="Neue Station"></td><td><input id="so" placeholder="Ort"></td><td><button class="btn sm" data-a="sadd">Hinzufügen</button></td></tr></table></div>`;
  };
  // ---------- Fotos ----------
  VIEWS.fotos = async () => {
    const ph = (await api('GET', '/public')).photos;
    return T('Events und Fotos') + `<div class="info"><b>Automatische Bildoptimierung:</b> Beim Hochladen analysiert das Programm jedes Bild und verbessert es selbst (Ausrichtung, Farbstich, Kontrast, Helligkeit, Farben, Schärfe). Danach wird es als JPG auf etwa 300 KB verkleinert, damit die Seite schnell bleibt. Du kannst mehrere Bilder auf einmal wählen, auch PNG oder WebP. Erlaubt sind <b>höchstens 20 Event-Fotos</b> (Klick auf ein Foto öffnet eine immer neu gemischte Collage) und 8 Studio-Fotos. <b>Event-Fotos aktuell: ${ph.filter(p => p.kind !== 'studio').length} von 20</b>.</div>${S.upLog && S.upLog.length ? `<div class="card"><h3>Ergebnis der letzten Optimierung</h3>${S.upLog.map(l => `<div class="mut">${esc(l)}</div>`).join('')}</div>` : ''}
      <div class="card"><div class="row"><label class="f grow">Titel (optional)<input id="pt" maxlength="120" placeholder="z. B. Sommerfest 2026"></label><label class="f">Datum<input id="pd" type="date"></label><label class="f">Bereich<select id="pk"><option value="event">Event</option><option value="studio">Filmstudio</option></select></label>
      <label class="btn" style="cursor:pointer">Bilder wählen<input type="file" id="pf" accept="image/*" multiple style="display:none"></label></div></div>
      <div class="card"><div style="display:flex;flex-wrap:wrap;gap:14px">${ph.map(p => `<div style="width:210px"><img src="/uploads/${esc(p.file)}" alt="" style="width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px;background:#ddd"><input data-p="${p.id}" data-f="title" value="${esc(p.title || '')}" placeholder="Titel" style="width:100%;margin-top:6px"><div class="row" style="gap:6px;margin-top:6px"><input data-p="${p.id}" data-f="event_date" type="date" value="${esc(p.event_date || '')}" style="flex:1"><select data-p="${p.id}" data-f="kind"><option value="event" ${p.kind !== 'studio' ? 'selected' : ''}>Event</option><option value="studio" ${p.kind === 'studio' ? 'selected' : ''}>Studio</option></select></div><div class="row" style="gap:6px;margin-top:6px"><button class="btn sm" data-a="psave" data-id="${p.id}">Speichern</button><button class="btn sm red" data-a="pdel" data-id="${p.id}">Löschen</button></div></div>`).join('') || '<p class="mut">Noch keine Fotos.</p>'}</div></div>`;
  };
  AFTER.fotos = () => {
    $('#pf').onchange = async e => {
      const files = [...e.target.files]; let ok = 0; S.upLog = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i]; toast(`Bild ${i + 1} von ${files.length} wird analysiert und verbessert …`);
        try { const r = await enhance(f); await api('POST', '/admin/photos', { dataUrl: r.dataUrl, title: val('pt'), event_date: val('pd'), kind: val('pk') }); ok++; S.upLog.push(`${f.name}: ${kb(r.before)} → ${kb(r.after)} (${r.w}×${r.h}) · ${r.notes.join(', ')}`); }
        catch (er) { S.upLog.push(`${f.name}: ${er.message}`); if (er.status === 401) return run(async () => { throw er; }); }
      }
      toast(ok + ' Bild(er) hochgeladen und optimiert'); reload();
    };
  };
  // Automatische Bildverbesserung (Bildanalyse im Browser): Ausrichtung, Weißabgleich, Kontrast, Helligkeit, Farbe, Schärfe, JPG-Größe
  async function loadBitmap(file) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {}
    return new Promise((res, rej) => { const img = new Image(), u = URL.createObjectURL(file); img.onload = () => { URL.revokeObjectURL(u); res(img); }; img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Bild konnte nicht gelesen werden.')); }; img.src = u; });
  }
  const toBlob = (cv, q) => new Promise(r => cv.toBlob(r, 'image/jpeg', q));
  const toDataUrl = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
  async function enhance(file) {
    const bmp = await loadBitmap(file), W0 = bmp.width, H0 = bmp.height, MAX = 1600, TARGET = 320 * 1024;
    const k = Math.min(1, MAX / Math.max(W0, H0)); let w = Math.round(W0 * k), h = Math.round(H0 * k);
    let cv = document.createElement('canvas'); cv.width = w; cv.height = h; const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h); cx.imageSmoothingQuality = 'high'; cx.drawImage(bmp, 0, 0, w, h);
    const id = cx.getImageData(0, 0, w, h), d = id.data, n = w * h;
    // 1) Analyse: Helligkeitsverteilung gesamt und je Farbkanal
    const hl = new Uint32Array(256), hc = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]; let sat = 0, cnt = 0;
    for (let i = 0; i < n; i += 5) { const p = i * 4, r = d[p], g = d[p + 1], b = d[p + 2]; hl[(r * 299 + g * 587 + b * 114) / 1000 | 0]++; hc[0][r]++; hc[1][g]++; hc[2][b]++; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); sat += mx ? (mx - mn) / mx : 0; cnt++; }
    const pct = (h, f) => { let a = 0; const t = cnt * f; for (let i = 0; i < 256; i++) { a += h[i]; if (a >= t) return i; } return 255; };
    let lo = Math.min(pct(hl, .005), 50), hi = Math.max(pct(hl, .995), 170); if (hi - lo < 60) { lo = 0; hi = 255; }
    const meanSat = sat / cnt, MIX = meanSat < .45 ? .75 : .3;           // Farbstich je Kanal ausgleichen, bei sehr bunten Bildern vorsichtiger
    const cl = [0, 1, 2].map(c => Math.round(lo + MIX * (Math.min(pct(hc[c], .005), 55) - lo))), ch = [0, 1, 2].map(c => Math.round(hi + MIX * (Math.max(pct(hc[c], .995), 160) - hi)));
    const meanL = Math.min(.95, Math.max(.05, (pct(hl, .5) - lo) / Math.max(1, hi - lo)));
    let gamma = Math.log(.47) / Math.log(meanL); gamma = 1 + (Math.min(1.4, Math.max(.5, gamma)) - 1) * .9; if (Math.abs(meanL - .47) < .05) gamma = 1;
    const satBoost = meanSat < .22 ? 1.22 : meanSat < .38 ? 1.1 : 1.03, wbOK = true;
    const gain = [0, 1, 2].map(c => (ch[c] - cl[c]) ? 1 : 1);
    // 2) Anwenden (Lookup-Tabellen je Farbkanal)
    const lut = [0, 1, 2].map(c => { const t = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) { let x = (v - cl[c]) / Math.max(1, ch[c] - cl[c]); x = Math.min(1, Math.max(0, x)); t[v] = Math.round(255 * Math.pow(x, gamma)); } return t; });
    for (let i = 0; i < n; i++) { const p = i * 4; let r = lut[0][d[p]], g = lut[1][d[p + 1]], b = lut[2][d[p + 2]]; const l = .299 * r + .587 * g + .114 * b; d[p] = l + (r - l) * satBoost; d[p + 1] = l + (g - l) * satBoost; d[p + 2] = l + (b - l) * satBoost; }
    // 3) leichtes Schärfen (Unsharp-Mask, 3x3)
    const src = new Uint8ClampedArray(d), AMT = .45;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = (y * w + x) * 4; for (let c = 0; c < 3; c++) { const q = p + c; const bl = (src[q - 4] + src[q + 4] + src[q - w * 4] + src[q + w * 4] + src[q] * 4) / 8; d[q] = src[q] + AMT * (src[q] - bl); } }
    cx.putImageData(id, 0, 0);
    // 4) Kleine Dateigröße: Qualität und bei Bedarf Größe anpassen
    let q = .86, blob = await toBlob(cv, q), tries = 0;
    while (blob.size > TARGET && tries < 8) { tries++; if (q > .6) q -= .06; else { w = Math.round(w * .88); h = Math.round(h * .88); const c2 = document.createElement('canvas'); c2.width = w; c2.height = h; c2.getContext('2d').drawImage(cv, 0, 0, w, h); cv = c2; } blob = await toBlob(cv, q); }
    const notes = []; if (hi - lo < 235) notes.push('Kontrast'); if (gamma < .97) notes.push('aufgehellt'); else if (gamma > 1.03) notes.push('abgedunkelt'); if (Math.max(...cl) - Math.min(...cl) > 8 || Math.max(...ch) - Math.min(...ch) > 18) notes.push('Farbstich'); if (satBoost > 1.05) notes.push('Farben'); notes.push('geschärft');
    return { dataUrl: await toDataUrl(blob), before: file.size, after: blob.size, w, h, notes };
  }
  const kb = b => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB';

  // ---------- Inhalte ----------
  VIEWS.inhalt = async () => {
    const [c, set] = await Promise.all([api('GET', '/admin/content'), api('GET', '/admin/settings')]); const f = set.firma; S.cat = c.catering;
    return T('Texte und Firma') + `<div class="card"><h2>Firmendaten</h2><div class="row">${[['name', 'Firmenname'], ['kantine', 'Name der Kantine'], ['email', 'E-Mail'], ['instagram', 'Instagram'], ['telefon', 'Telefon'], ['oeffnung', 'Öffnungszeiten'], ['adresse', 'Adresse']].map(([k, t]) => `<label class="f grow" style="flex-basis:260px">${t}<input id="fi-${k}" value="${esc(f[k])}"></label>`).join('')}</div><div style="margin-top:12px"><button class="btn" data-a="savefirma">Speichern</button></div></div>
      <div class="card"><h2>Startseite</h2><label class="f">Einleitungstext<textarea id="c-hero" rows="3">${esc(c.hero.text)}</textarea></label></div>
      <div class="card"><h2>Catering-Angebote</h2>${c.catering.map((x, i) => `<div class="row" style="margin-bottom:10px;border-bottom:1px solid var(--line);padding-bottom:10px"><label class="f" style="flex:1 1 200px">Titel<input id="ct${i}" value="${esc(x.t)}"></label><label class="f" style="flex:2 1 300px">Beschreibung<input id="cx${i}" value="${esc(x.x)}"></label><label class="f" style="flex:1 1 200px">Stichworte (Komma)<input id="cc${i}" value="${esc((x.c || []).join(', '))}"></label></div>`).join('')}</div>
      <div class="card"><h2>Filmstudio</h2><div class="row"><label class="f grow" style="flex-basis:100%">Kurzbeschreibung<textarea id="s-text" rows="3">${esc(c.studio.text)}</textarea></label><label class="f grow">Studio<textarea id="s-studio" rows="3">${esc(c.studio.studio)}</textarea></label><label class="f grow">Technik<textarea id="s-technik" rows="3">${esc(c.studio.technik)}</textarea></label><label class="f grow">Buchung<textarea id="s-buchung" rows="3">${esc(c.studio.buchung)}</textarea></label></div></div>
      <div class="card"><h2>Impressum und Datenschutz</h2><div class="warn">Diese Texte müssen vollständig und korrekt sein. Bitte vom Betreiber bzw. einer fachkundigen Stelle prüfen lassen. Die Platzhalter ersetzen keine Rechtsberatung.</div><label class="f">Impressum<textarea id="r-imp" rows="8">${esc(c.recht.impressum)}</textarea></label><label class="f" style="margin-top:10px">Datenschutzerklärung<textarea id="r-dat" rows="10">${esc(c.recht.datenschutz)}</textarea></label></div>
      <button class="btn" data-a="savecontent">Texte speichern</button>`;
  };
  // ---------- Anfragen ----------
  VIEWS.anfragen = async () => {
    const [rq, nl, ob] = await Promise.all([api('GET', '/admin/requests'), api('GET', '/admin/newsletter'), api('GET', '/admin/outbox')]);
    return T('Anfragen und Post') + `<div class="card tw"><h2>Catering-Anfragen</h2>${rq.length ? `<table><tr><th>Eingang</th><th>Name</th><th>Art</th><th>Datum</th><th>Pers.</th><th>Nachricht</th><th>Status</th><th></th></tr>${rq.map(r => `<tr><td>${esc(r.ts.slice(0, 16))}</td><td>${esc(r.name)}<br><a href="mailto:${esc(r.email)}">${esc(r.email)}</a></td><td>${esc(r.art)}</td><td>${esc(r.date)}</td><td>${esc(r.persons)}</td><td style="max-width:260px">${esc(r.message)}</td><td><select data-r="${r.id}">${['neu', 'bearbeitet', 'erledigt'].map(s => `<option ${r.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></td><td><button class="btn sm red" data-a="rdel" data-id="${r.id}">×</button></td></tr>`).join('')}</table>` : '<p class="mut">Noch keine Anfragen.</p>'}</div>
      <div class="card"><div class="bar"><h2>Newsletter „Tageskarte per E-Mail“ (${nl.filter(n => n.active).length} aktiv)</h2><button class="btn" data-a="nlsend">Aktuelle Wochenkarte versenden ${tag('virtuell')}</button></div><p class="mut">${nl.map(n => (n.active ? '' : '(abgemeldet) ') + esc(n.email)).join(' · ') || 'Noch keine Anmeldungen.'}</p></div>
      <div class="card tw"><div class="bar"><h2>Postausgang ${tag('virtuell')}</h2><button class="btn sm sec" data-a="obclear">Leeren</button></div><p class="mut">Echter E-Mail-Versand ist noch nicht angeschlossen (siehe Anleitungen). Hier siehst du, welche Mails verschickt würden.</p>${ob.length ? `<table><tr><th>Zeit</th><th>An</th><th>Betreff</th><th>Text</th></tr>${ob.map(m => `<tr><td>${esc(m.ts.slice(0, 16))}</td><td>${esc(m.to_addr)}</td><td>${esc(m.subject)}</td><td style="white-space:pre-wrap;max-width:360px">${esc(m.body).slice(0, 300)}</td></tr>`).join('')}</table>` : ''}</div>`;
  };
  // ---------- Test-Labor ----------
  VIEWS.labor = async () => {
    const s = await api('GET', '/admin/settings'), v = s.virtual, log = await api('GET', '/admin/scanlog');
    return T('Test-Labor', `<span class="badge ${s.mode === 'test' ? 'wait' : 'ok'}">Modus: ${s.mode}</span>`) + `<div class="info">Hier probierst du alles aus, ohne echte Hardware: virtuelle Kasse, virtueller Kartenleser, virtueller E-Mail-Versand, Demo-Daten und eine Zeitmaschine. Nichts davon verlässt den Rechner.</div>
      <div class="card"><h2>Virtuelle Geräte</h2><div class="row" style="flex-direction:column;align-items:flex-start;gap:8px">
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="v-kasse" ${v.kasse ? 'checked' : ''}><span><b>Virtuelle Kasse</b> – Zahlarten (bar, Karte, Guthaben, Rechnung) werden nur gebucht, es wird nichts abgebucht.</span></label>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="v-karte" ${v.kartenleser ? 'checked' : ''}><span><b>Virtueller Kartenleser</b> – im Ausgabe-Terminal erscheinen Knöpfe „Karte auflegen“ für die Kunden mit offener Bestellung.</span></label>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="v-mail" ${v.mail ? 'checked' : ''}><span><b>Virtuelle E-Mail</b> – Mails landen im Postausgang unter „Anfragen und Post“.</span></label></div><div style="margin-top:12px"><button class="btn" data-a="savevirtual">Speichern</button></div></div>
      <div class="card"><h2>Zeitmaschine</h2><p class="mut">Setze ein anderes „Jetzt“, um Bestellschluss, Frühbucher und Ausgabe zu testen. Aktuell: <b>${esc(s.sim_now || 'echte Zeit')}</b> (Heute = ${fd(ST.today)})</p><div class="row"><label class="f">Datum und Uhrzeit<input type="datetime-local" id="sim" value="${esc((s.sim_now || '').slice(0, 16))}"></label><button class="btn" data-a="sim">Übernehmen</button><button class="btn sec" data-a="simreset">Echte Zeit</button></div></div>
      <div class="card"><h2>Demo-Daten</h2><p class="mut">Beispielwochen, Fotos, Kunden (Login <code>demo1@example.org</code>, Passwort <code>demo</code>, Karten <code>DEMO0001</code> bis <code>DEMO0005</code>) und Bestellungen.</p><div class="row"><button class="btn" data-a="demo" data-x="seed">Demo-Daten anlegen</button><button class="btn red" data-a="demo" data-x="clear">Alle Demo-Daten löschen</button></div></div>
      <div class="card"><h2>Ablauf zum Ausprobieren</h2><ol><li>Zeitmaschine auf einen Montag stellen, z. B. ${fd(ST.key ? mondayOf(parseKey(ST.key).y, parseKey(ST.key).kw) : '')}.</li><li>Auf der <a href="/" target="_blank" rel="noopener">Webseite</a> mit <code>demo1@example.org</code> / <code>demo</code> anmelden und für die nächste Woche bestellen.</li><li>Unter „Meine Bestellungen“ den QR-Code öffnen (oder den Code notieren).</li><li>Im <a href="#ausgabe">Ausgabe-Terminal</a> den Code eintippen oder „Karte auflegen“ wählen, Zahlart wählen und bestätigen.</li><li>Zweiter Scan zeigt „schon ausgegeben“.</li></ol></div>
      <div class="card tw"><h2>Scan-Protokoll</h2><table><tr><th>Zeit</th><th>Eingabe</th><th>Ergebnis</th><th>Kunde</th></tr>${log.map(l => `<tr><td>${esc(l.ts.slice(0, 19))}</td><td>${esc(l.input)}</td><td>${esc(l.result)}</td><td>${esc(l.user_name || '')}</td></tr>`).join('')}</table></div>`;
  };
  // ---------- Einstellungen ----------
  VIEWS.settings = async () => {
    const [s, sys] = await Promise.all([api('GET', '/admin/settings'), api('GET', '/admin/system')]);
    return T('Einstellungen') + `<div class="card"><h2>Passwort ändern</h2>${s.weak_pw ? '<div class="warn red">Das Testpasswort 0000 ist noch aktiv.</div>' : ''}<form class="row" id="pwf"><label class="f">Altes Passwort<input type="password" id="pw0" autocomplete="current-password" required></label><label class="f">Neues Passwort (min. 8 Zeichen)<input type="password" id="pw1" autocomplete="new-password" minlength="8" required></label><button class="btn">Ändern</button></form></div>
      <div class="card"><h2>Betriebsart</h2><p>Aktuell: <b>${s.mode === 'test' ? 'Testbetrieb' : 'Live-Betrieb'}</b>. Im Live-Betrieb ist der Zugang 0000 aus dem Internet gesperrt, die Zeitmaschine wird abgeschaltet und die Webseite zeigt keinen Test-Hinweis.</p><div class="row">${s.mode === 'test' ? '<button class="btn" data-a="mode" data-m="live">Auf Live-Betrieb umstellen</button>' : '<button class="btn sec" data-a="mode" data-m="test">Zurück in den Testbetrieb</button>'}</div><p class="mut">Vor dem Umschalten: Passwort ändern, Demo-Daten löschen, Impressum und Datenschutz prüfen.</p></div>
      <div class="card"><h2>Datensicherung</h2><p>Die komplette Datenbank (Kunden, Bestellungen, Speisepläne) als eine Datei. Die Fotos liegen im Ordner <code>data/uploads</code>.</p><a class="btn" href="/api/admin/backup">Datenbank herunterladen</a></div>
      <div class="card"><h2>System</h2><table><tr><td>Node.js</td><td>${esc(sys.node)}</td></tr><tr><td>System</td><td>${esc(sys.platform)} · ${esc(sys.host)}</td></tr><tr><td>Port</td><td>${sys.port}</td></tr><tr><td>Adressen im Netzwerk</td><td>${sys.ips.map(i => `http://${esc(i)}:${sys.port}`).join('<br>') || '–'}</td></tr><tr><td>Datenordner</td><td>${esc(sys.data_dir)}</td></tr><tr><td>Datenbankgröße</td><td>${(sys.db_bytes / 1048576).toFixed(2)} MB</td></tr><tr><td>Laufzeit</td><td>${Math.round(sys.uptime_s / 60)} Minuten</td></tr><tr><td>Datensätze</td><td>${sys.counts.users} Nutzer · ${sys.counts.items} Bestellungen · ${sys.counts.photos} Fotos</td></tr></table></div>`;
  };
  AFTER.settings = () => { $('#pwf').onsubmit = e => { e.preventDefault(); run(async () => { await api('POST', '/my/password', { old: val('pw0'), new: val('pw1') }); toast('Passwort geändert'); reload(); }); }; };
  // ---------- Anleitungen ----------
  VIEWS.hilfe = async () => {
    const sys = await api('GET', '/admin/system'); const ip = sys.ips[0] || 'IP-DES-PCS', port = sys.port;
    const D = (t, body) => `<details><summary>${t}</summary><div class="bd">${body}</div></details>`;
    return T('Anleitungen') + `<div class="card"><label class="f">In den Anleitungen suchen<input id="hs" placeholder="z. B. PIN, Drucker, Router, Backup …" autocomplete="off"></label></div><div class="info">Schritt für Schritt vom Testaufbau bis zum Live-Betrieb. Alles hier lässt sich ohne Spezialwissen nachvollziehen. Offene Punkte sind als <b>Prüfen</b> markiert.</div><div class="acc">
    ${D('1. Start auf dem Mini-PC (Windows)', `<ol><li>Node.js installieren (Version <b>22.13 oder neuer</b>, LTS) von nodejs.org, Standard-Einstellungen.</li><li>Den Ordner <code>woepke-portal</code> irgendwohin entpacken, zum Beispiel <code>C:\\woepke-portal</code>.</li><li>Datei <code>start.bat</code> doppelklicken. Es öffnet sich ein schwarzes Fenster mit den Adressen. <b>Fenster offen lassen</b>, solange der Server laufen soll.</li><li>Im Browser auf dem Mini-PC: <code>http://localhost:${port}</code> (Webseite) und <code>http://localhost:${port}/admin</code> (Admin, Test: 0000 / 0000).</li><li>Windows fragt beim ersten Start nach der Firewall: <b>Privates Netzwerk zulassen</b>.</li></ol>`)}
    ${D('2. Von iPad und Handy im Heimnetz erreichen', `<ol><li>Mini-PC und iPad im selben WLAN/LAN.</li><li>Adresse des Servers (aktuell erkannt): <code>http://${esc(ip)}:${port}</code>. Auf dem Mini-PC zeigt <code>ipconfig</code> die IPv4-Adresse.</li><li>Im Router (Fritzbox) dem Mini-PC eine <b>feste IP</b> geben (Heimnetz, Netzwerkgeräte, Gerät, „Diesem Netzwerkgerät immer die gleiche IPv4-Adresse zuweisen“).</li><li>iPad: Safari, Adresse <code>/ausgabe</code> öffnen. Teilen-Menü, „Zum Home-Bildschirm“ erzeugt eine App-Kachel.</li></ol><p><b>Wichtig:</b> Die Kamera-Funktion für QR-Codes verlangt in Safari eine <b>https-Adresse</b> (oder localhost). Im reinen Heimnetz über <code>http://IP</code> geht die Kamera nicht. Lösung: Zugriff über die https-Adresse aus Punkt 3, oder einen USB-Kartenleser/Scanner mit Tastatur-Funktion benutzen (Punkt 5).</p>`)}
    ${D('3. Ins Internet bringen (doppeltes NAT beachten)', `<p>Im Heimnetz hängt die Fritzbox hinter einem vorgeschalteten Internet-Hub. Eine normale Portfreigabe müsste an <b>beiden</b> Geräten eingerichtet werden und scheitert oft, wenn der Anbieter keine eigene öffentliche IP vergibt.</p><p><b>Empfohlener Weg: Tunnel (Cloudflare Tunnel).</b> Der Mini-PC baut selbst eine ausgehende Verbindung auf, es werden keine Ports am Router geöffnet und https kommt automatisch.</p><ol><li>Kostenloses Konto bei Cloudflare, die Domain (oder eine Subdomain wie <code>kantine.woepke.de</code>) dort verwalten lassen. <b>Prüfen:</b> Wer verwaltet die Domain woepke.de heute und darf die DNS-Einträge ändern? Die bestehende Webseite darf dabei nicht ausfallen. Sicherer: eine <b>zweite, neue Domain</b> oder eine Subdomain nur für das Portal.</li><li><code>cloudflared</code> für Windows installieren, Tunnel anlegen, als Dienst installieren (Start mit Windows).</li><li>Im Tunnel als Ziel <code>http://localhost:${port}</code> eintragen.</li><li>Seite über die https-Adresse testen, dann im Admin Passwort ändern und auf Live umstellen.</li></ol><p><b>Alternativen:</b> Tailscale Funnel (ähnlich einfach), oder ein günstiger Server im Internet (VPS), auf dem dieselbe Software läuft. Ein VPS ist robuster, weil er nicht von Strom, WLAN und dem Heim-Router abhängt. Für den echten Kantinenbetrieb empfehle ich auf Dauer den VPS.</p>`)}
    ${D('4. Live-Betrieb: Checkliste', `<ol><li>Passwort von 0000 ändern (Einstellungen). Weitere Admin-/Ausgabe-Konten unter „Kunden“ mit eigenem Namen anlegen.</li><li>Test-Labor: Demo-Daten löschen.</li><li>Firmendaten, Öffnungszeiten, Adresse, Filmstudio-Texte, Impressum und Datenschutz ausfüllen und prüfen lassen.</li><li>Echte Speisepläne anlegen und veröffentlichen, Gruppen und Rabatte festlegen.</li><li>Einstellungen: auf <b>Live-Betrieb</b> umstellen.</li><li>Autostart: Verknüpfung auf <code>start.bat</code> in den Ordner <code>shell:startup</code> legen, Mini-PC so einstellen, dass er nicht in den Ruhezustand geht.</li><li>Backup-Plan festlegen (Punkt 9).</li></ol>`)}
    ${D('Online-Anzeige und Offline-Betrieb am Terminal', `<ol><li>Oben im Terminal zeigt ein Balken: <b>grün „Online“</b> (Server erreichbar) oder <b>rot „OFFLINE“</b> mit Fehlermeldung.</li><li>Bei Offline auf <b>„Offline-Modus bestätigen“</b> tippen. Dann geht die Ausgabe weiter: QR-Code, Bestell-PIN, Kundennummer + PIN und Karten werden mit dem Datenstand von heute geprüft (wird online alle 60 Sekunden aktualisiert).</li><li>Offline ist die Zahlart „Guthaben“ gesperrt. Doppelte Ausgaben werden auch offline erkannt.</li><li>Sobald der Server wieder erreichbar ist, werden alle offline erfassten Ausgaben <b>automatisch abgeglichen</b> (mit der echten Uhrzeit der Ausgabe). Konflikte, z. B. wenn dieselbe Bestellung inzwischen an einem anderen Terminal ausgegeben wurde, werden angezeigt und protokolliert.</li><li>Wichtig: Das Terminal muss einmal online geladen worden sein und die Seite darf offline nicht neu geladen werden (außer über https mit installierter App).</li></ol>`)}
    ${D('Kassenbon, Steuerberater und Abschlüsse', `<ol><li>Bei jeder Ausgabe wird ein <b>Beleg</b> mit fortlaufender Nummer erzeugt (Bon anzeigen und drucken am Terminal, Kunden sehen ihn in „Meine Bestellungen“).</li><li>Unter „Steuerberater-Export und Belege“ Firma, Anschrift, Steuernummer, Steuersatz und die E-Mail des Steuerberaters eintragen.</li><li>Tages-, Wochen- und Monatsabschlüsse entstehen automatisch und gehen per E-Mail an den Steuerberater (Mailversand nur mit eingerichtetem Mailserver, im Testbetrieb im Postausgang). Download als CSV ist jederzeit möglich.</li><li>Fehlbuchungen werden per <b>Storno</b> mit Gegenbeleg korrigiert, nicht gelöscht.</li><li><b>Wichtig:</b> Ohne zertifizierte TSE ist das keine gesetzeskonforme Kasse. Klärung mit dem Steuerberater nötig.</li></ol>`)}
    ${D('Selbsttest vor jedem Start', `<ol><li>Unter „Selbsttest und Fehlerlog“ den <b>Selbsttest-QR-Code</b> ausdrucken (Admin-Testkarte mit 1.000 € Testguthaben).</li><li>Vor Öffnung der Ausgabe den Code am Terminal oder am PC scannen (oder die Zeichenfolge <code>W1:SELFTEST-…</code> eintippen). Das Selbsttest-Fenster öffnet sich automatisch.</li><li>Grün = alles gut. Orange = Hinweis (z. B. Testzugang 0000 noch aktiv). Rot = Fehler, bitte erst beheben und dann Ausgabe starten.</li><li>Der Test prüft Datenbank, Konten, Speiseplan, Preise, einen vollständigen Testablauf mit Zurücksetzen und gleicht Bestellungen ab. Alle Läufe und Fehler stehen in der eigenen Datenbank <code>data/selftest.db</code> und im Admin unter „Fehlerlog“.</li><li>Beim Programmstart läuft derselbe Test automatisch, das Ergebnis steht im Startfenster.</li></ol>`)}
    ${D('QR-Code geht nicht? PIN, Kundennummer und App', `<ol><li><b>Bestell-PIN:</b> Jede Tagesbestellung hat 6 Ziffern. Der Kunde sieht sie unter „Meine Bestellungen“. Im Ausgabe-Terminal die 6 Ziffern tippen, fertig. Sie gilt nur am Tag der Bestellung.</li><li><b>Kundennummer + PIN:</b> Der Kunde nennt <code>K12345</code> und seine 4-stellige PIN. Im Terminal tippen Sie <code>K12345 4711</code>. Die Kundenkarte lässt sich unter „QR-Generator und PIN“ ausdrucken, dort kann auch eine neue PIN vergeben werden.</li><li><b>App:</b> Auf der Webseite im Bereich „Die Wöpke-App“ installieren die Kunden die App. Eine Android-APK wird angeboten, sobald die Datei <code>public/downloads/woepke-test.apk</code> existiert (Anleitung im Ordner <code>app-bauen</code>).</li></ol>`)}
    ${D('5. NFC-Kartenleser und Kundenkarten', `<ol><li>Geeignet sind USB-Leser, die sich wie eine <b>Tastatur</b> melden (HID/Keyboard-Emulation) und die Karten-ID tippen und mit Enter abschließen. Sie funktionieren am Mini-PC und, über Adapter, am iPad.</li><li>Im Ausgabe-Terminal steht der Cursor immer im Scanfeld. Karte auflegen, der Leser tippt die ID, das Terminal findet den Kunden und seine heutige Bestellung.</li><li>Karte zuordnen: Kunden öffnen, Feld „Kartennummer“ anklicken, Karte auflegen. Es werden nur Buchstaben und Ziffern gespeichert.</li><li><b>Prüfen:</b> Der Leser muss bei jedem Auflegen dasselbe Format liefern (z. B. immer Hex). Mit dem vorhandenen Leser testen, bevor Karten verteilt werden.</li><li>Das iPad kann in Safari kein Web-NFC. Darum der externe Leser oder die Kamera (QR) am iPad.</li></ol>`)}
    ${D('6. iPad als Ausgabe-Terminal', `<ol><li>Adresse <code>/ausgabe</code> öffnen, mit einem Ausgabe-Konto anmelden (Rolle „ausgabe“ unter Kunden anlegen).</li><li>Station wählen, falls es mehrere Ausgabeorte gibt.</li><li>Scannen: Kundenkarte, QR-Code vom Handy oder Code eintippen. Danach Zahlart wählen und bestätigen. Doppelte Ausgabe wird abgewiesen.</li><li>Für Kamera-Scan: https-Adresse (Punkt 3) und Kamerazugriff erlauben.</li></ol>`)}
    ${D('7. Kasse und Bezahlung', `<p>Das Portal steuert <b>Vorbestellung und Abholkontrolle</b>. Bezahlt wird weiter an der vorhandenen Kasse (bar/Karte). Das Feld „Zahlart“ im Terminal dient nur der Auswertung und ersetzt keine Kasse.</p><ul><li><b>Prüfen:</b> Bei Barzahlung können Pflichten zur Kassensicherung (z. B. TSE, Belegausgabe) gelten. Bitte vom Steuerberater klären lassen, bevor Zahlungen über das Portal laufen.</li><li>Das Guthaben im Portal ist rein virtuell. Echtes Aufladen oder Online-Zahlung bräuchte einen Zahlungsdienstleister und ist ein späterer Schritt.</li></ul>`)}
    ${D('8. E-Mail-Versand', `<p>Aktuell landen alle Mails (Cateringanfragen, Newsletter) im <b>virtuellen Postausgang</b>. Für echten Versand wird ein SMTP-Zugang benötigt (z. B. vom Postfach <code>kantine@woepke.de</code>). Das ist ein kleiner nächster Schritt, wenn die Zugangsdaten vorliegen.</p>`)}
    ${D('9. Datensicherung', `<ul><li>Einstellungen, „Datenbank herunterladen“ (am besten wöchentlich, auf einen USB-Stick oder in die Cloud).</li><li>Zusätzlich den Ordner <code>data/uploads</code> mitsichern (Fotos).</li><li>Wiederherstellen: Server beenden, die Datei <code>data/woepke.db</code> durch die Sicherung ersetzen, Server starten.</li></ul>`)}
    ${D('10. Datenschutz (DSGVO)', `<ul><li>Gespeichert werden Name, E-Mail, Bestellungen, Kartennummer, Guthaben. Daten von Kindern sind besonders sensibel, bitte auf Einwilligung der Eltern achten.</li><li>Datenschutzerklärung, Auftragsverarbeitung (bei externem Server), Aufbewahrung und Löschkonzept müssen zum Betrieb passen. Das ist <b>keine Rechtsberatung</b>, bitte fachlich prüfen lassen.</li><li>Schriften sind lokal eingebunden, es werden keine Daten an Google o. ä. gesendet.</li><li>Löschen eines Kunden: im Kundendialog (hat er Bestellungen, wird er deaktiviert).</li></ul>`)}
    ${D('11. Probleme lösen', `<ul><li><b>Seite nicht erreichbar:</b> läuft das schwarze Fenster noch? Firewall-Frage mit „Privates Netzwerk“ bestätigt?</li><li><b>Port belegt:</b> in <code>start.bat</code> die Zeile <code>set PORT=8080</code> ändern.</li><li><b>Karte wird nicht erkannt:</b> Scanfeld im Terminal anklicken, Leser tippen lassen, im Scan-Protokoll (Test-Labor) die empfangene ID ansehen und beim Kunden eintragen.</li><li><b>Falsche Uhrzeit/Bestellschluss:</b> Test-Labor, Zeitmaschine auf „Echte Zeit“.</li></ul>`)}
    </div>`;
  };
  // ---------- Ausgabe-Terminal ----------
  const TM = { station: '', stream: null, last: '', lastAt: 0 };
  // ---------- Online-Anzeige und Offline-Betrieb ----------
  function sha256(str) {
    const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    const b = new TextEncoder().encode(str), l = b.length, n = ((l + 9 + 63) >> 6) << 6, m = new Uint8Array(n); m.set(b); m[l] = 0x80;
    const dv = new DataView(m.buffer); dv.setUint32(n - 4, (l * 8) >>> 0); dv.setUint32(n - 8, Math.floor(l * 8 / 4294967296));
    let H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]; const w = new Uint32Array(64), rr = (x, k) => (x >>> k) | (x << (32 - k));
    for (let o = 0; o < n; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
      for (let i = 16; i < 64; i++) { const a = rr(w[i-15], 7) ^ rr(w[i-15], 18) ^ (w[i-15] >>> 3), c = rr(w[i-2], 17) ^ rr(w[i-2], 19) ^ (w[i-2] >>> 10); w[i] = (w[i-16] + a + w[i-7] + c) >>> 0; }
      let [a, b2, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) { const t1 = (h + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0, t2 = ((rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & b2) ^ (a & c) ^ (b2 & c))) >>> 0; h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b2; b2 = a; a = (t1 + t2) >>> 0; }
      H = H.map((x, i) => (x + [a, b2, c, d, e, f, g, h][i]) >>> 0);
    }
    return H.map(x => x.toString(16).padStart(8, '0')).join('');
  }
  const LS = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const Net = { on: true, off: false, fails: 0, ms: 0, q: LS.get('woepke_q', []), snap: LS.get('woepke_snap', null), msg: '', started: false, syncing: false };
  const localStamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
  function drawNet() {
    const el = $('#netbar'); if (!el) return;
    let h;
    if (Net.on && !Net.off) h = `<div class="net on">● Online <span style="font-weight:400">· Verbindung zum Server in Ordnung (${Net.ms} ms)</span>${Net.q.length ? ` · ${Net.q.length} Ausgaben warten auf Abgleich` : ''}${Net.msg ? ` · ${esc(Net.msg)}` : ''}</div>`;
    else if (!Net.on && !Net.off) h = `<div class="net off">● OFFLINE – keine Verbindung zum Server. Live-Prüfung nicht möglich.<button class="btn sm" data-a="netoffline">Offline-Modus bestätigen</button></div>`;
    else if (!Net.on) h = `<div class="net mode">● Offline-Modus aktiv – Ausgaben werden hier zwischengespeichert (${Net.q.length}) und automatisch abgeglichen, sobald der Server wieder erreichbar ist. Zahlart „Guthaben“ ist offline nicht möglich.${Net.snap && Net.snap.date ? ` Datenstand: ${esc(Net.snap.date)}` : ' <b>Kein Datenstand gespeichert!</b>'}</div>`;
    else h = `<div class="net mode">● Server wieder erreichbar – Abgleich läuft …</div>`;
    el.innerHTML = h;
  }
  async function loadSnap() { if (!Net.on) return; try { const s = await api('GET', '/ausgabe/offline-snapshot'); Net.snap = s; LS.set('woepke_snap', s); } catch {} }
  async function netPing() {
    const ctl = new AbortController(), t0 = Date.now(), to = setTimeout(() => ctl.abort(), 3500);
    try { const r = await fetch('/api/ping', { cache: 'no-store', signal: ctl.signal }); if (!r.ok) throw new Error('x'); Net.ms = Date.now() - t0; Net.fails = 0; if (!Net.on) { Net.on = true; await netBack(); } }
    catch { Net.fails++; if (Net.fails >= 2) Net.on = false; }
    finally { clearTimeout(to); }
    drawNet();
  }
  async function netBack() {
    if (Net.syncing) return; Net.syncing = true; drawNet();
    try {
      if (Net.q.length) {
        const r = await api('POST', '/ausgabe/sync', { entries: Net.q });
        const okN = r.results.filter(x => x.ok).length, bad = r.results.filter(x => !x.ok);
        const names = new Map(Net.q.map(e => [e.cid, e.name]));
        Net.q = []; LS.set('woepke_q', Net.q);
        Net.msg = `${okN} Offline-Ausgaben abgeglichen${bad.length ? `, ${bad.length} Konflikt(e)` : ''}`;
        if (bad.length) dialog(`<h2>Abgleich: ${bad.length} Konflikt(e)</h2><p>Diese Offline-Ausgaben konnten nicht übernommen werden:</p><div class="stl">${bad.map(x => `<div class="sti fail"><b>✗</b><span><b>${esc(names.get(x.cid) || x.cid)}</b><br><small>${esc(x.message)}</small></span></div>`).join('')}</div><div class="row"><button class="btn" data-a="dclose">Verstanden</button></div>`);
        else toast(Net.msg);
      } else Net.msg = '';
    } catch (e) { Net.msg = 'Abgleich fehlgeschlagen, neuer Versuch folgt'; }
    Net.off = false; Net.syncing = false; await loadSnap(); drawNet(); if ($('#today')) refreshToday().catch(() => {});
    setTimeout(() => { Net.msg = ''; drawNet(); }, 12000);
  }
  function offlineScan(input) {
    const snap = Net.snap; if (!snap || snap.date !== localStamp().slice(0, 10)) return { ok: false, message: 'Offline: Kein aktueller Datenstand von heute gespeichert. Terminal bitte einmal online laden.' };
    let s = String(input).trim().replace(/^W1:/i, ''), hit = null;
    if (/^\d{6}$/.test(s)) { const h = sha256('p:' + s); hit = snap.items.find(i => i.ph === h && i.status === 'bestellt'); }
    else if (/^K\d{5}\s*[-:.\s]\s*\d{4}$/i.test(s)) { const m = /^(K\d{5})\s*[-:.\s]\s*(\d{4})$/i.exec(s), h = sha256('k:' + m[1].toUpperCase() + ' ' + m[2]); hit = snap.items.find(i => i.kh === h); }
    else { const up = s.toUpperCase(), uid = up.replace(/[^0-9A-Z]/g, ''); hit = snap.items.find(i => i.code === up) || (uid && snap.items.find(i => i.uid && i.uid.toUpperCase() === uid)); }
    if (!hit) return { ok: false, message: 'Offline: Code oder PIN nicht erkannt (oder keine Bestellung für heute).' };
    const items = snap.items.filter(i => i.user_id === hit.user_id);
    const open = items.filter(i => i.status === 'bestellt');
    if (!open.length) return { ok: false, message: 'Schon ausgegeben (offline erfasst).' };
    return { ok: true, offline: true, user: { id: hit.user_id, name: hit.user_name, group: hit.group_name || '', balance_cents: hit.balance_cents }, items: items.map(i => ({ id: i.id, dish_name: i.dish_name, vegetarisch: i.vegetarisch, final_cents: i.final_cents, status: i.status })), due_cents: open.reduce((a, i) => a + i.final_cents, 0) };
  }
  function netStart() { if (Net.started) return; Net.started = true; if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('/sw.js').catch(() => {}); loadSnap(); setInterval(netPing, 5000); setInterval(loadSnap, 60000); window.addEventListener('offline', () => { Net.fails = 2; Net.on = false; drawNet(); }); window.addEventListener('online', netPing); }
  function stopCam() { if (TM.stream) { TM.stream.getTracks().forEach(t => t.stop()); TM.stream = null; } const v = $('#cam'); if (v) v.remove(); }
  VIEWS.ausgabe = async () => {
    const [info, td] = await Promise.all([api('GET', '/ausgabe/info'), api('GET', '/ausgabe/today')]); TM.info = info; ST.today = info.today;
    return T(TERM ? 'Essensausgabe' : 'Ausgabe-Terminal', `<select id="tstation" aria-label="Station"><option value="">Station wählen</option>${info.stations.map(s => `<option value="${s.id}" ${String(TM.station) === String(s.id) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>${TERM ? ` <span class="mut">${esc(U.name)}</span> <a href="#" class="btn sm sec" data-a="logout">Abmelden</a>` : ''}`) +
      (info.simulated ? `<div class="warn">Simuliertes Datum: ${fd(info.today)}</div>` : '') +
      `<div id="netbar"></div><div class="card"><label class="f">Karte auflegen, QR-Code scannen oder Code bzw. PIN eingeben<input class="scanin" id="scan" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="hier scannen oder PIN tippen …"></label>
      <div class="row" style="margin-top:10px"><button class="btn dk" data-a="cam">📷 Kamera zum Scannen</button><span class="mut">Der Cursor bleibt im Feld, ein Leser mit Tastatur-Funktion funktioniert direkt.</span></div><div id="camwrap"></div>
      ${info.virtual.kartenleser ? `<div id="vcards" style="margin-top:12px"></div>` : ''}</div><div id="res"></div><div class="card tw" id="today"></div>`;
  };
  function drawToday(td) {
    $('#today').innerHTML = `<h2>Heute: ${td.abgeholt} abgeholt, ${td.bestellt} offen</h2>${td.items.length ? `<table><tr><th>Name</th><th>Gericht</th><th>Station</th><th>Status</th></tr>${td.items.map(i => `<tr><td>${esc(i.user_name)}</td><td>${esc(i.dish_name)}</td><td>${esc(i.station_name || '')}</td><td>${badge(i)}</td></tr>`).join('')}</table>` : '<p class="mut">Für heute gibt es keine Bestellungen.</p>'}`;
    const v = $('#vcards');
    if (v) { const open = td.items.filter(i => i.status === 'bestellt'); v.innerHTML = `<div class="mut">Virtueller Kartenleser ${tag('virtuell')}</div><div class="row" style="gap:8px;margin-top:6px">${open.length ? open.map(i => `<button class="btn sm sec" data-a="vcard" data-l="${esc(i.user_login)}">🪪 ${esc(i.user_name)}</button>`).join('') : '<span class="mut">Keine offenen Bestellungen für heute.</span>'}</div>`; }
  }
  async function refreshToday() { const td = await api('GET', '/ausgabe/today'); drawToday(td); }
  AFTER.ausgabe = async () => {
    const sc = $('#scan'); sc.focus(); netStart(); drawNet();
    sc.onkeydown = e => { if (e.key === 'Enter') { const v = sc.value.trim(); sc.value = ''; if (v) doScan(v); } };
    $('#tstation').onchange = e => { TM.station = e.target.value; sc.focus(); };
    drawToday(await api('GET', '/ausgabe/today'));
  };
  setInterval(() => { if ((TERM || cur === 'ausgabe') && U && $('#today') && !$('#res .res')) refreshToday().catch(() => {}); }, 15000);
  // ---------- Selbsttest ----------
  const ICON = { ok: '✓', warn: '!', fail: '✗' };
  async function openSelftest() {
    dialog(`<h2>Selbsttest läuft …</h2><div id="stl" class="stl"></div><div id="sts"></div>`);
    let r; try { r = await api('POST', '/ausgabe/selftest'); } catch (e) { $('#stl').innerHTML = `<div class="sti fail"><b>✗</b><span>Selbsttest nicht möglich: ${esc(e.message)}</span></div>`; return; }
    let grp = '';
    for (const c of r.checks) {
      if (!$('#stl')) return;
      if (c.grp !== grp) { grp = c.grp; $('#stl').insertAdjacentHTML('beforeend', `<div class="stg">${esc(grp)}</div>`); }
      $('#stl').insertAdjacentHTML('beforeend', `<div class="sti ${c.status}"><b>${ICON[c.status]}</b><span><b>${esc(c.name)}</b><br><small>${esc(c.detail)}</small></span></div>`);
      const box = $('#stl'); box.scrollTop = box.scrollHeight; await new Promise(res => setTimeout(res, 90));
    }
    if (!$('#sts')) return;
    $('#dlg h2').textContent = r.ok ? (r.n_warn ? 'Selbsttest bestanden, mit Hinweisen' : 'Selbsttest bestanden ✓') : 'Selbsttest: FEHLER gefunden';
    $('#sts').innerHTML = `<div class="stsum ${r.ok ? (r.n_warn ? 'warn' : 'ok') : 'fail'}">${r.n_ok} in Ordnung · ${r.n_warn} Hinweise · ${r.n_fail} Fehler · ${r.ms} ms<br><small>Protokoll Nr. ${r.id} ist in der Selbsttest-Datenbank gespeichert.</small></div><div class="row" style="margin-top:12px"><button class="btn" data-a="stagain">Nochmal</button><button class="btn sec" data-a="dclose">Schließen</button></div>`;
  }
  async function doScan(input) {
    await run(async () => {
      let r;
      if (!Net.on) { if (!Net.off) { $('#res').innerHTML = `<div class="res bad"><h2>Keine Verbindung zum Server</h2><p>Bitte oben „Offline-Modus bestätigen“ wählen, um weiter auszugeben.</p><button class="btn" data-a="clear">OK</button></div>`; return; } r = offlineScan(input); }
      else { try { r = await api('POST', '/ausgabe/scan', { input, station_id: TM.station }); } catch (e) { if (e instanceof TypeError) { Net.fails = 2; Net.on = false; drawNet(); $('#res').innerHTML = `<div class="res bad"><h2>Keine Verbindung zum Server</h2><p>Bitte „Offline-Modus bestätigen“ wählen und den Scan wiederholen.</p><button class="btn" data-a="clear">OK</button></div>`; return; } throw e; } }
      if (r.selftest) return openSelftest();
      TM.r = r; const R = $('#res');
      if (!r.ok) { R.innerHTML = `<div class="res bad"><h2>${esc(r.message)}</h2>${r.user ? `<p>${esc(r.user.name)}</p>` : ''}<button class="btn" data-a="clear">OK</button></div>`; return; }
      R.innerHTML = `<div class="res ok"><h2>${esc(r.user.name)}${r.user.group ? ` <span class="rank ${r.group_top || r.user.group_top ? 'top' : ''}">${r.user.group_top ? '★ ' : ''}${esc(r.user.group)}</span>` : ''}</h2><p class="mut">Guthaben ${money(r.user.balance_cents)}</p>
        ${r.items.map(i => `<label style="display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid #b6d9bb;font-size:19px"><input type="checkbox" data-it="${i.id}" data-c="${i.final_cents}" ${i.status === 'bestellt' ? 'checked' : 'disabled'}><span style="flex:1">${esc(i.dish_name)}${i.vegetarisch ? ' 🌱' : ''}</span>${i.status === 'bestellt' ? `<b>${money(i.final_cents)}</b>` : badge(i)}</label>`).join('')}
        <p style="font-size:22px"><b>Zu zahlen: <span id="due">${money(r.due_cents)}</span></b></p><div class="pay">${[['bar', 'Bar'], ['karte', 'Karte'], ['guthaben', 'Guthaben'], ['rechnung', 'Rechnung'], ['bezahlt', 'Vorab bezahlt']].map(([k, t]) => `<button class="btn" data-a="pay" data-p="${k}">${t}</button>`).join('')}<button class="btn sec" data-a="clear">Abbrechen</button></div>
        <p class="mut" style="margin-top:8px">${TM.info.virtual.kasse ? 'Virtuelle Kasse: es wird nichts wirklich abgebucht (nur Guthaben wird intern verrechnet).' : 'Die Zahlart dient nur der Auswertung. Bezahlt wird an der Kasse.'}</p></div>`;
      $$('#res [data-it]').forEach(c => c.onchange = () => { $('#due').textContent = money($$('#res [data-it]:checked').reduce((s, x) => s + +x.dataset.c, 0)); });
      if (!r.items.some(i => i.status === 'bestellt')) $('#res .pay').remove();
      if (r.offline) { const g = $('#res [data-p=guthaben]'); if (g) g.remove(); }
    });
  }
  async function doPay(p) {
    const ids = $$('#res [data-it]:checked').map(c => +c.dataset.it);
    if (TM.r && TM.r.offline) {
      const e = { cid: 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), item_ids: ids, paid: p, station_id: TM.station, ts: localStamp(), name: TM.r.user.name };
      Net.q.push(e); LS.set('woepke_q', Net.q);
      if (Net.snap) { Net.snap.items.forEach(i => { if (ids.includes(i.id)) i.status = 'abgeholt'; }); LS.set('woepke_snap', Net.snap); }
      $('#res').innerHTML = `<div class="res done"><div class="big">✓</div><h2 style="color:#fff">${esc(TM.r.user.name)}</h2><p>Offline gespeichert (${p}) – wird automatisch abgeglichen</p></div>`; drawNet();
      setTimeout(() => { if ($('#res .done')) { $('#res').innerHTML = ''; const s = $('#scan'); if (s) s.focus(); } }, 2500); return;
    }
    await run(async () => {
      const r = await api('POST', '/ausgabe/confirm', { item_ids: ids, paid: p, station_id: TM.station });
      $('#res').innerHTML = `<div class="res done"><div class="big">✓</div><h2 style="color:#fff">${esc(TM.r.user.name)}</h2><p>Ausgegeben · ${money(r.sum_cents)} (${p})</p>${r.beleg_id ? `<button class="btn" data-a="bonshow" data-id="${r.beleg_id}">Beleg / Bon anzeigen</button>` : ''}</div>`;
      if (!r.beleg_id) setTimeout(() => { if ($('#res .done')) { $('#res').innerHTML = ''; const s = $('#scan'); if (s) s.focus(); refreshToday().catch(() => {}); } }, 2500);
    });
  }
  async function toggleCam() {
    if (TM.stream) return stopCam();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.isSecureContext) { toast('Die Kamera braucht eine https-Adresse oder localhost (siehe Anleitungen, Punkt 3).', 1); return; }
    try { TM.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); } catch { toast('Kamera nicht erlaubt oder nicht vorhanden.', 1); return; }
    const v = document.createElement('video'); v.id = 'cam'; v.className = 'cam'; v.setAttribute('playsinline', ''); v.muted = true; v.srcObject = TM.stream; $('#camwrap').appendChild(v); await v.play();
    const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
    const tick = () => { if (!TM.stream) return; if (v.readyState === v.HAVE_ENOUGH_DATA) { cv.width = v.videoWidth; cv.height = v.videoHeight; cx.drawImage(v, 0, 0); const d = cx.getImageData(0, 0, cv.width, cv.height); const c = window.jsQR && jsQR(d.data, d.width, d.height); if (c && c.data && (c.data !== TM.last || Date.now() - TM.lastAt > 4000)) { TM.last = c.data; TM.lastAt = Date.now(); doScan(c.data); } } requestAnimationFrame(tick); };
    tick();
  }
  function termShell() { $('#app').innerHTML = '<main class="main" id="main"></main>'; cur = 'ausgabe'; run(async () => { $('#main').innerHTML = await VIEWS.ausgabe(); AFTER.ausgabe(); }); }

  // ---------- Dialoge ----------
  let PEND = null;
  function ask(text, fn, yes) { PEND = fn; dialog(`<h2>${esc(text)}</h2><div class="row"><button class="btn red" data-a="yes">${yes || 'Ja, ausführen'}</button><button class="btn sec" data-a="dclose">Abbrechen</button></div>`); }
  function userDialog(id) {
    const u = id ? S.users.find(x => x.id === id) : { role: 'kunde', active: 1, balance_cents: 0 };
    dialog(`<h2>${id ? 'Kunde bearbeiten' : 'Neuer Kunde'}</h2><div class="row"><label class="f grow">Name<input id="u-name" value="${esc(u.name || '')}"></label><label class="f grow">Login / E-Mail<input id="u-login" value="${esc(u.login || '')}" ${id ? 'disabled' : ''}></label>
      <label class="f grow">E-Mail<input id="u-email" type="email" value="${esc(u.email || '')}"></label><label class="f grow">${id ? 'Neues Passwort (leer = unverändert)' : 'Passwort (min. 6 Zeichen)'}<input id="u-pw" type="password" autocomplete="new-password"></label>
      <label class="f">Rolle<select id="u-role">${[['kunde', 'Kunde'], ['ausgabe', 'Ausgabe-Personal'], ['admin', 'Administrator']].map(([k, t]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="f">Gruppe<select id="u-group"><option value="">–</option>${S.groups.map(g => `<option value="${g.id}" ${u.group_id === g.id ? 'selected' : ''}>${esc(g.name)}${g.discount_pct ? ' (−' + g.discount_pct + '%)' : ''}</option>`).join('')}</select></label>
      <label class="f">Station<select id="u-st"><option value="">–</option>${S.stations.map(g => `<option value="${g.id}" ${u.station_id === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
      <label class="f grow">Kartennummer (Karte auflegen)<input id="u-card" value="${esc(u.card_uid || '')}" autocomplete="off"></label>
      ${id ? `<label style="display:flex;gap:6px;align-items:center;font-weight:700"><input type="checkbox" id="u-act" ${u.active ? 'checked' : ''}>aktiv</label>` : `<label class="f">Startguthaben €<input id="u-bal" inputmode="decimal" value="0"></label>`}</div>
      <div class="row" style="margin-top:14px"><button class="btn" data-a="usave" data-id="${id}">Speichern</button>${id ? `<button class="btn red" data-a="udel" data-id="${id}">Löschen</button>` : ''}<button class="btn sec" data-a="dclose">Abbrechen</button></div>`);
  }
  async function topDialog(id) {
    const u = S.users.find(x => x.id === id), led = await api('GET', '/admin/ledger/' + id);
    dialog(`<h2>Guthaben: ${esc(u.name)}</h2><p>Aktuell <b>${money(u.balance_cents)}</b> ${tag('virtuell')}</p><div class="row"><label class="f">Betrag € (negativ = abziehen)<input id="t-amt" inputmode="decimal" value="10,00"></label><label class="f grow">Grund<input id="t-why" placeholder="z. B. Einzahlung bar"></label><button class="btn" data-a="tsave" data-id="${id}">Buchen</button><button class="btn sec" data-a="dclose">Schließen</button></div>
      <table style="margin-top:12px"><tr><th>Zeit</th><th>Betrag</th><th>Grund</th></tr>${led.map(l => `<tr><td>${esc(l.ts.slice(0, 16))}</td><td>${money(l.amount_cents)}</td><td>${esc(l.reason)}</td></tr>`).join('')}</table>`);
  }

  // ---------- Aktionen ----------
  const A = {
    stagain: () => openSelftest(),
    bonshow: el => run(() => showBon(el.dataset.id)), bonprint: () => printBon(),
    stsave: () => run(async () => { await api('POST', '/admin/steuer/cfg', { satz: val('t-satz'), firma: val('t-firma'), anschrift: val('t-adr'), steuernr: val('t-nr'), ustid: val('t-ust'), steuerberater: val('t-mail'), tse_serial: val('t-tse'), kasse_serial: val('t-kasse'), auto_mail: chk('t-auto') }); toast('Gespeichert'); reload(); }),
    strep: el => run(async () => { const r = await api('GET', '/admin/steuer/report/' + el.dataset.id); dialog(`<h2>${esc(r.label)}</h2><div class="stl" style="max-height:62vh">${stReportHtml(r)}</div><div class="row" style="margin-top:12px"><a class="btn" href="/api/admin/steuer/download/${r.id}?type=journal">Journal (CSV)</a><a class="btn" href="/api/admin/steuer/download/${r.id}?type=summe">Summen (CSV)</a><button class="btn sec" data-a="dclose">Schließen</button></div>`); }),
    stprev: () => run(async () => { const k = val('sp-kind'), per = val('sp-per'); if (!per) return toast('Bitte Zeitraum wählen', 1); const r = await api('GET', '/admin/steuer/preview?kind=' + k + '&period=' + encodeURIComponent(per)); dialog(`<h2>Vorschau: ${esc(r.label)}</h2><div class="stl" style="max-height:62vh">${stReportHtml(r)}</div><div class="row" style="margin-top:12px"><button class="btn sec" data-a="dclose">Schließen</button></div>`); }),
    stmake: () => run(async () => { await api('POST', '/admin/steuer/make', { kind: val('sp-kind'), period: val('sp-per') }); toast('Abschluss erstellt'); reload(); }),
    stsend: el => run(async () => { await api('POST', '/admin/steuer/send/' + el.dataset.id); toast('An den Steuerberater gesendet (Postausgang)'); reload(); }),
    bstorno: el => ask('Beleg ' + el.dataset.id + ' stornieren? Es wird ein Gegenbeleg erzeugt, die Essen werden als storniert markiert.', () => run(async () => { await api('POST', '/admin/belege/' + el.dataset.id + '/storno'); dclose(); toast('Storniert'); reload(); }), 'Ja, stornieren'),
    gsgo: el => { if (el.dataset.q) S.uq = el.dataset.q; const h = el.getAttribute('href'); $('#gsr').innerHTML = ''; $('#gs').value = ''; if (location.hash === h) reload(); else location.hash = h; },
    repgo: () => run(async () => { await api('POST', '/admin/start-info', { report: true }); dclose(); if (REPRES) { REPRES(); REPRES = null; } S.rdate = ''; if (location.hash === '#bericht') reload(); else location.hash = '#bericht'; }),
    rgo: () => { S.rdate = val('rd') || ''; reload(); }, rprint: () => window.print(),
    assave: () => run(async () => { await api('POST', '/admin/assistant', { llm_url: val('al'), llm_model: val('am'), llm_key: val('ak') }); toast('Gespeichert'); reload(); }),
    notifperm: () => { try { Notification.requestPermission().then(p => toast(p === 'granted' ? 'Benachrichtigungen erlaubt' : 'Nicht erlaubt', p !== 'granted')); } catch { toast('Vom Browser nicht unterstützt', 1); } },
    firstok: () => run(async () => { await api('POST', '/admin/start-info', { firstrun: true }); dclose(); if (FIRSTRES) { FIRSTRES(); FIRSTRES = null; } }),
    repok: () => run(async () => { await api('POST', '/admin/start-info', { report: true }); dclose(); if (REPRES) { REPRES(); REPRES = null; } }),
    netoffline: () => { Net.off = true; drawNet(); const s = $('#scan'); if (s) s.focus(); },
    stnew: () => ask('Neuen Selbsttest-Code erzeugen? Der alte QR-Code funktioniert danach nicht mehr.', () => run(async () => { await api('POST', '/admin/selftest/newcode'); dclose(); reload(); }), 'Ja, neuer Code'),
    stdetail: el => run(async () => { const r = await api('GET', '/admin/selftest/' + el.dataset.id); dialog(`<h2>Protokoll ${el.dataset.id}</h2><div class="stl">${r.checks.map(c => `<div class="sti ${c.status}"><b>${ICON[c.status]}</b><span><b>${esc(c.grp)}: ${esc(c.name)}</b><br><small>${esc(c.detail)}</small></span></div>`).join('')}</div><div class="row" style="margin-top:12px"><button class="btn sec" data-a="dclose">Schließen</button></div>`); }),
    stopen: () => openSelftest(),
    qrgen: () => run(async () => { const t = val('qt').trim(); if (!t) return toast('Bitte Text eingeben', 1); const u = qrData(t, +val('qs')); $('#qrout').innerHTML = `<img src="${u}" alt="QR-Code" style="background:#fff;padding:10px;border-radius:8px;image-rendering:pixelated;max-width:100%"><div class="row" style="margin-top:10px"><a class="btn sm" href="${u}" download="qr-code.png">Als PNG speichern</a><button class="btn sm sec" data-a="qrprint" data-src="${u}" data-cap="${esc(t)}">Drucken</button></div>`; }),
    qrcard: () => run(async () => { const u = S.users.find(x => String(x.id) === val('qu')); if (!u) return toast('Bitte Kunde wählen', 1); const img = qrData('W1:' + u.kundennr + '-' + u.pin, 8);
      $('#qrcardout').innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:18px;align-items:center"><img src="${img}" alt="Kunden-QR" style="background:#fff;padding:8px;border-radius:8px;width:200px;image-rendering:pixelated"><div style="font-size:18px;line-height:1.8"><b>${esc(u.name)}</b><br>Kundennummer: <b>${esc(u.kundennr)}</b><br>PIN: <b style="letter-spacing:.2em">${esc(u.pin)}</b> <span class="mut">(nur für Kartendruck sichtbar)</span><div class="row" style="margin-top:8px"><button class="btn sm sec" data-a="qrprint" data-src="${img}" data-cap="${esc(u.name + ' · ' + u.kundennr + ' · PIN ' + u.pin)}">Drucken</button><button class="btn sm red" data-a="newpin" data-id="${u.id}">Neue PIN vergeben</button></div></div></div>`; }),
    newpin: el => ask('Neue persönliche PIN vergeben? Die alte PIN gilt dann nicht mehr.', () => run(async () => { await api('POST', '/admin/users/' + el.dataset.id + '/newpin'); dclose(); toast('Neue PIN gespeichert'); reload(); }), 'Ja, neue PIN'),
    qrprint: el => { const w = window.open('', '_blank'); if (!w) return toast('Pop-up wurde blockiert', 1); w.document.write(`<title>QR drucken</title><body style="font-family:sans-serif;text-align:center;padding:30px"><img src="${el.dataset.src}" style="width:320px;image-rendering:pixelated"><p style="font-size:20px">${esc(el.dataset.cap)}</p>`); w.document.close(); w.focus(); setTimeout(() => w.print(), 300); },
    logout: async () => { await api('POST', '/logout'); stopCam(); boot(); },
    menu: () => $('#side').classList.toggle('open'),
    dclose, yes: async () => { const f = PEND; PEND = null; dclose(); if (f) await run(f); },
    wk: el => { S.wk = shiftKey(S.wk, +el.dataset.n); reload(); },
    copyprev: () => ask('Alle Gerichte der Vorwoche in diese Woche kopieren? Vorhandene Einträge dieser Woche werden ersetzt.', async () => { await api('POST', '/admin/week/' + S.wk + '/copy', { from: shiftKey(S.wk, -1) }); toast('Kopiert'); reload(); }, 'Kopieren'),
    saveweek: () => run(async () => {
      const dishes = $$('.cell').map(c => ({ day: +c.dataset.d, slot: +c.dataset.s, id: c.dataset.id || undefined, name: c.querySelector('[data-f=name]').value.trim(), price_cents: cents(c.querySelector('[data-f=price]').value), vegetarisch: c.querySelector('[data-f=veg]').checked })).filter(d => d.name);
      await api('PUT', '/admin/week/' + S.wk, { status: val('wstat'), note: val('wnote'), dishes }); toast('Gespeichert'); reload();
    }),
    delweek: () => ask('Diese Woche endgültig löschen?', async () => { await api('DELETE', '/admin/week/' + S.wk); toast('Gelöscht'); S.wk = null; reload(); }),
    openweek: el => { S.wk = el.dataset.k; location.hash = '#plan'; },
    ofilter: () => { S.of = { week: val('of-week'), date: val('of-date'), status: val('of-status'), q: val('of-q') }; reload(); },
    ostat: el => run(async () => { await api('PUT', '/admin/order/' + el.dataset.id, { status: el.dataset.s }); reload(); }),
    odel: el => ask('Diese Bestellung löschen?', async () => { await api('DELETE', '/admin/order/' + el.dataset.id); reload(); }),
    kday: () => { S.kd = val('kd'); reload(); }, print: () => window.print(),
    usearch: () => { S.uq = val('uq'); reload(); },
    uedit: el => userDialog(+el.dataset.id),
    utop: el => topDialog(+el.dataset.id),
    usave: el => run(async () => {
      const id = +el.dataset.id, b = { name: val('u-name'), email: val('u-email'), role: val('u-role'), group_id: val('u-group'), station_id: val('u-st'), card_uid: val('u-card') };
      if (id) { b.active = chk('u-act'); if (val('u-pw')) b.password = val('u-pw'); await api('PUT', '/admin/users/' + id, b); }
      else { b.login = val('u-login') || val('u-email'); b.password = val('u-pw'); b.balance_cents = cents(val('u-bal')); await api('POST', '/admin/users', b); }
      dclose(); toast('Gespeichert'); reload();
    }),
    udel: el => { const id = +el.dataset.id; dclose(); ask('Kunde löschen? Mit Bestellungen wird er nur deaktiviert.', async () => { const r = await api('DELETE', '/admin/users/' + id); toast(r.msg || 'Gelöscht'); reload(); }); },
    tsave: el => run(async () => { await api('POST', '/admin/users/' + el.dataset.id + '/topup', { amount_cents: cents(val('t-amt')), reason: val('t-why') }); dclose(); toast('Gebucht'); reload(); }),
    saveorder: () => run(async () => { await api('PUT', '/admin/settings', { order: { cutoff_days_before: +val('o1'), cutoff_time: val('o2'), paket_min_days: +val('o3'), paket_pct: +val('o4'), frueh_days: +val('o5'), frueh_pct: +val('o6'), registration: chk('o7'), weeks_ahead: 3 } }); toast('Gespeichert'); }),
    gsave: el => run(async () => { const g = el.dataset.id, b = {}; $$(`[data-g="${g}"]`).forEach(i => b[i.dataset.f] = i.value); await api('PUT', '/admin/groups/' + g, b); toast('Gespeichert'); }),
    gdel: el => ask('Gruppe löschen? Mitglieder bleiben ohne Gruppe.', async () => { await api('DELETE', '/admin/groups/' + el.dataset.id); reload(); }),
    gadd: () => run(async () => { await api('POST', '/admin/groups', { name: val('gn'), discount_pct: val('gp'), rang: val('gr') }); reload(); }),
    ddel: el => ask('Rabattcode löschen?', async () => { await api('DELETE', '/admin/discounts/' + el.dataset.id); reload(); }),
    dadd: () => run(async () => { await api('POST', '/admin/discounts', { code: val('dc'), kind: val('dk'), value: val('dv'), valid_to: val('dt'), note: val('dn'), active: true }); reload(); }),
    ssave: el => run(async () => { const g = el.dataset.id, b = {}; $$(`[data-s="${g}"]`).forEach(i => b[i.dataset.f] = i.value); await api('PUT', '/admin/stations/' + g, b); toast('Gespeichert'); }),
    sdel: el => ask('Station löschen?', async () => { await api('DELETE', '/admin/stations/' + el.dataset.id); reload(); }),
    sadd: () => run(async () => { await api('POST', '/admin/stations', { name: val('sn'), ort: val('so') }); reload(); }),
    psave: el => run(async () => { const g = el.dataset.id, b = {}; $$(`[data-p="${g}"]`).forEach(i => b[i.dataset.f] = i.value); await api('PUT', '/admin/photos/' + g, b); toast('Gespeichert'); }),
    pdel: el => ask('Foto löschen?', async () => { await api('DELETE', '/admin/photos/' + el.dataset.id); reload(); }),
    savefirma: () => run(async () => { const f = {}; ['name', 'kantine', 'email', 'instagram', 'telefon', 'oeffnung', 'adresse'].forEach(k => f[k] = val('fi-' + k)); await api('PUT', '/admin/settings', { firma: f }); toast('Gespeichert'); }),
    savecontent: () => run(async () => {
      await api('PUT', '/admin/content', { hero: { text: val('c-hero') }, catering: S.cat.map((_, i) => ({ t: val('ct' + i), x: val('cx' + i), c: val('cc' + i).split(',').map(s => s.trim()).filter(Boolean) })), studio: { text: val('s-text'), studio: val('s-studio'), technik: val('s-technik'), buchung: val('s-buchung') }, recht: { impressum: val('r-imp'), datenschutz: val('r-dat') } }); toast('Gespeichert');
    }),
    rdel: el => ask('Anfrage löschen?', async () => { await api('DELETE', '/admin/requests/' + el.dataset.id); reload(); }),
    nlsend: () => ask('Wochenkarte an alle aktiven Abonnenten (virtuell) versenden?', async () => { const r = await api('POST', '/admin/newsletter/send'); toast(r.sent + ' Mails im Postausgang'); reload(); }, 'Senden'),
    obclear: () => run(async () => { await api('DELETE', '/admin/outbox'); reload(); }),
    savevirtual: () => run(async () => { await api('PUT', '/admin/settings', { virtual: { kasse: chk('v-kasse'), kartenleser: chk('v-karte'), mail: chk('v-mail') } }); toast('Gespeichert'); }),
    sim: () => run(async () => { await api('PUT', '/admin/settings', { sim_now: val('sim') ? val('sim') + ':00' : '' }); toast('Zeit gesetzt'); reload(); }),
    simreset: () => run(async () => { await api('PUT', '/admin/settings', { sim_now: '' }); toast('Echte Zeit'); reload(); }),
    demo: el => el.dataset.x === 'clear' ? ask('Alle Demo-Daten (Kunden, Fotos, Beispielwochen, Bestellungen) löschen?', async () => { await api('POST', '/admin/demo', { action: 'clear' }); toast('Demo-Daten gelöscht'); reload(); }) : run(async () => { await api('POST', '/admin/demo', { action: 'seed' }); toast('Demo-Daten angelegt'); reload(); }),
    mode: el => ask(el.dataset.m === 'live' ? 'Auf Live-Betrieb umstellen? Der Zugang 0000 wird aus dem Internet gesperrt.' : 'Zurück in den Testbetrieb?', async () => { await api('PUT', '/admin/settings', { mode: el.dataset.m }); toast('Umgestellt'); reload(); }, 'Umstellen'),
    cam: () => toggleCam(), clear: () => { $('#res').innerHTML = ''; $('#scan').focus(); },
    pay: el => doPay(el.dataset.p), vcard: el => doScan(el.dataset.l),
  };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-a]'); if (!el) return;
    if (el.classList.contains('mo') && e.target !== el) return;
    e.preventDefault(); const f = A[el.dataset.a]; if (f) { const r = f(el); if (r && r.catch) r.catch(er => toast(er.message, 1)); }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.dc) run(async () => { await api('PUT', '/admin/discounts/' + t.dataset.dc, { active: t.checked }); toast('Gespeichert'); });
    if (t.dataset.r) run(async () => { await api('PUT', '/admin/requests/' + t.dataset.r, { status: t.value }); toast('Gespeichert'); });
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') dclose(); });
  // beim Wechsel der Ansicht Kamera aus
  window.addEventListener('hashchange', stopCam);
  boot();
})();
