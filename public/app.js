'use strict';
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = c => (c / 100).toFixed(2).replace('.', ',') + ' €';
  const DN = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag'];
  const fd = d => d.slice(8) + '.' + d.slice(5, 7) + '.';
  const range = w => fd(w.monday) + ' – ' + fd(addDays(w.monday, 4));
  function addDays(d, n) { const t = new Date(d + 'T12:00:00'); t.setDate(t.getDate() + n); return t.toISOString().slice(0, 10); }
  async function api(m, p, body) {
    const r = await fetch('/api' + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch {}
    if (!r.ok) { const e = new Error((j && j.error) || 'Fehler'); e.status = r.status; throw e; }
    return j;
  }
  const S = { pub: null, user: null, paperKey: null, planKey: null, week: null, picks: {}, mine: [], authTab: 'login', cat: 0, code: '', msg: null, photoIdx: 0 };
  const TINTS = ['#b9b6b0', '#d08a55', '#8f9296', '#c9c6c0', '#e0a070', '#a7a9ac', '#cf7a3b', '#9b9ea2'];
  const POS = [[0, 3, 26, -4, '4/3', 2, .1], [12, 38, 19, 6, '3/4', 4, .2], [2, 66, 24, -2, '16/9', 2, .3], [74, 1, 25, 5, '4/3', 2, .15], [70, 34, 21, -6, '3/4', 4, .25], [75, 64, 23, 3, '5/4', 2, .35], [30, -2, 17, -8, '4/3', 1, .4], [50, 78, 18, 7, '4/3', 1, .45]];
  const ICON = p => `<svg width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="#f26a1b" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const IC = {
    fork: ICON('<path d="M14 6v14M10 6v8a4 4 0 0 0 8 0V6M14 20v22"/><path d="M34 6c-5 3-6 10-6 16h6v20"/>'),
    cloche: ICON('<path d="M4 38h40M8 34a16 16 0 0 1 32 0z"/><path d="M24 18v-4M20 14h8"/>'),
    film: ICON('<rect x="6" y="20" width="36" height="20" rx="2"/><path d="M6 20l4-9 32 5-2 4M14 12l4 8M24 14l4 8M34 16l4 8"/>'),
    foto: ICON('<rect x="6" y="10" width="24" height="20" rx="2" transform="rotate(-6 18 20)"/><rect x="18" y="18" width="24" height="20" rx="2" transform="rotate(5 30 28)"/>'),
  };
  function ragged(seed, n = 18, amp = 1.3) {
    let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; const p = [];
    for (let i = 0; i < n; i++) p.push([i / n * 100, rnd() * amp]);
    for (let i = 0; i < n; i++) p.push([100 - rnd() * amp, i / n * 100]);
    for (let i = 0; i < n; i++) p.push([100 - i / n * 100, 100 - rnd() * amp]);
    for (let i = 0; i < n; i++) p.push([rnd() * amp, 100 - i / n * 100]);
    return 'polygon(' + p.map(a => a[0].toFixed(1) + '% ' + a[1].toFixed(1) + '%').join(',') + ')';
  }
  const CLIP = ragged(22);
  const wk = key => S.pub.weeks.find(w => w.key === key);

  // ---------- Laden ----------
  async function load() {
    S.pub = await api('GET', '/public');
    try { S.user = (await api('GET', '/me')).user; } catch { S.user = null; }
    const keys = S.pub.weeks.map(w => w.key).sort();
    const near = keys.includes(S.pub.kwNow) ? S.pub.kwNow : (keys.filter(k => k >= S.pub.kwNow)[0] || keys[keys.length - 1]);
    S.paperKey = near; S.planKey = keys.filter(k => k > S.pub.kwNow)[0] || near;
    try { S.cur = await api('GET', '/week/' + S.pub.kwNow); } catch { S.cur = null; }
    renderStatic(); await renderKarte(); renderCatering(); renderStudio(); await renderPlan(); renderFoot();
  }
  const events = () => S.pub.photos.filter(p => p.kind !== 'studio');
  const studio = () => S.pub.photos.filter(p => p.kind === 'studio');

  function renderStatic() {
    const f = S.pub.firma;
    $('#bn').textContent = f.name; document.title = f.name + ' – ' + f.kantine;
    const tb = $('#testbar');
    if (S.pub.mode === 'test') { tb.hidden = false; tb.innerHTML = 'Testversion mit Beispieldaten' + (S.pub.simulated ? ' · simuliertes Datum ' + esc(fd(S.pub.today)) + '.' : '') + ' · <a href="/admin">Zum Admin-Bereich</a>'; } else tb.hidden = true;
    const kw = S.pub.kwNow.split('-W')[1];
    let day = null; if (S.cur) day = S.cur.days.find(d => d.date >= S.pub.today && d.dishes.length) || null;
    const lbl = day ? (day.date === S.pub.today ? 'Heute' : DN[day.day]) + ' · ' + fd(day.date) : '';
    $('#hero').innerHTML = `<div class="hl"><h1 class="h1"><span class="wd" style="animation-delay:.1s">Kantine.</span><br><span class="wd" style="animation-delay:.3s"><span class="hl-o">Catering.</span></span><br><span class="wd" style="animation-delay:.5s">Filmstudio.</span></h1>
      <p class="lead">${esc(S.pub.content.hero.text)}</p>
      <div class="btns"><a class="go" href="#plan" style="display:inline-flex;align-items:center">Jetzt vorbestellen</a><a class="gh" href="#karte">Wochenkarte ansehen</a></div></div>
      <div class="card today"><div class="tl">${day ? 'Auf der Karte: ' + esc(lbl) : 'Wochenkarte KW ' + esc(kw)}</div>
      ${day ? day.dishes.map(x => `<div class="td"><span>${esc(x.name)}${x.vegetarisch ? ' 🌱' : ''}</span><b>${money(x.price_cents)}</b></div>`).join('') : '<div class="td"><span>Die nächste Karte folgt in Kürze.</span></div>'}
      <a class="go" href="#plan" style="display:inline-flex;align-items:center;margin-top:16px">Bestellen</a></div>`;
  }

  // ---------- Speisekarte (verbranntes Papier) + Foto-Collage ----------
  async function renderKarte() {
    const keys = S.pub.weeks.map(w => w.key).sort(); const i = keys.indexOf(S.paperKey);
    const pills = keys.slice(Math.max(0, i - 1), i + 2);
    let w = null; try { w = await api('GET', '/week/' + S.paperKey); } catch {}
    const ev = events().slice(0, 20);
    const AR = ['4/3', '3/4', '1/1', '4/3', '3/4', '1/1'], RT = [-4, 3, -2, 4, -3, 2];
    const ph = n => { const p = ev[n]; if (!p) return ''; return `<button class="ph" data-act="photo" data-i="${n}" aria-label="Foto ${esc(p.title || n + 1)} öffnen" style="--r:${RT[n]}deg;animation-delay:${(n * .12).toFixed(2)}s,${(n * .12 + .9).toFixed(2)}s;--bd:${6 + n % 3}s"><span class="tape"></span><img src="/uploads/${esc(p.file)}" alt="${esc(p.title || 'Event-Foto')}" loading="lazy" style="aspect-ratio:${AR[n]}">${p.title ? `<span class="cap">${esc(p.title)}</span>` : ''}</button>`; };
    const left = [0, 2, 4].map(ph).join(''), right = [1, 3, 5].map(ph).join('');
    const spot = '<div style="position:absolute;border-radius:50%;background:radial-gradient(circle,#1c0e05 0 38%,rgba(110,52,14,.85) 58%,transparent 72%)';
    const days = w ? w.days.map(d => `<div class="pd"><div class="pdn">${DN[d.day]} <span>${fd(d.date)}</span></div>${d.dishes.length ? d.dishes.map(x => `<div class="pm${x.slot ? ' alt' : ''}">${esc(x.name)}${x.vegetarisch ? ' <small>(vegetarisch)</small>' : ''} <span class="np">· ${money(x.price_cents)}</span></div>`).join('') : '<div class="pm">–</div>'}</div>`).join('') : '<p style="margin-top:30px">Für diese Woche gibt es noch keine Karte.</p>';
    const more = ev.length > 6 ? `<div style="text-align:center;margin-top:30px"><button class="gh lt-btn" data-act="photo" data-i="0">Alle ${ev.length} Event-Fotos ansehen</button></div>` : '';
    $('#karte').innerHTML = `<div class="sech" style="justify-content:center;text-align:center"><div><h2>Speisekarte &amp; Events</h2>${ev.length ? '<p class="sub">Tippe auf ein Foto für die Großansicht.</p>' : ''}</div></div>
      <div class="kgrid${ev.length ? '' : ' nophoto'}"><div class="kcol kl">${left}</div>
      <div class="sheet"><span class="tp tpl"></span><span class="tp tpr"></span>
      <div class="paper" style="clip-path:${CLIP}">${spot};left:30px;top:44px;width:54px;height:54px"></div>${spot};right:46px;bottom:36px;width:72px;height:72px"></div>
      <div class="pk">${esc(S.pub.firma.kantine)}</div><h3 class="pt">Wochenkarte</h3><div class="pr">${w ? `KW ${w.kw} · ${range(w)}` : ''}</div>
      <div class="pills">${pills.map(k => `<button class="kp ${k === S.paperKey ? 'on' : ''}" data-act="paper" data-k="${k}">KW ${+k.split('-W')[1]}</button>`).join('')}</div>
      ${days}${w && w.note ? `<div class="pn">${esc(w.note)}</div>` : ''}</div></div>
      <div class="kcol kr">${right}</div></div>${more}`;
  }

  // ---------- Catering ----------
  function renderCatering() {
    const cats = S.pub.content.catering, c = cats[S.cat] || cats[0] || { t: '', x: '', c: [] }, ev = S.pub.photos;
    const img = ev.length ? `<div style="flex:1 1 240px;min-width:0"><img src="/uploads/${esc(ev[S.cat % ev.length].file)}" alt="" style="width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:12px"></div>` : '';
    $('#catering').innerHTML = `<div class="sech"><h2>Catering aller Art</h2></div>
      <div style="display:flex;flex-wrap:wrap;gap:28px;align-items:flex-start">
      <div style="flex:1 1 280px;max-width:340px;min-width:0;display:flex;flex-direction:column;gap:12px">${cats.map((x, i) => `<button class="cat ${i === S.cat ? 'on' : ''}" data-act="cat" data-i="${i}">${esc(x.t)}</button>`).join('')}</div>
      <div class="card pn ${S.flip ? 'fa' : 'fb'}" style="flex:1 1 520px;min-width:0;display:flex;flex-wrap:wrap;gap:24px">${img}
      <div style="flex:1 1 260px;min-width:0"><div style="font:400 30px/1.1 'Archivo Black',sans-serif;margin-bottom:12px">${esc(c.t)}</div><p style="margin:0 0 16px;font-size:17px;line-height:1.55">${esc(c.x)}</p><div style="display:flex;flex-wrap:wrap;gap:8px">${(c.c || []).map(h => `<span class="chip">${esc(h)}</span>`).join('')}</div></div></div></div>
      <form class="card" id="reqform" style="margin-top:28px"><div style="font:400 30px 'Archivo Black',sans-serif;margin-bottom:14px">Catering anfragen</div>
      <div style="display:flex;flex-wrap:wrap;gap:14px">
      <label style="flex:1 1 220px;display:flex;flex-direction:column;gap:5px;font-size:15px">Name<input class="inp" name="name" required maxlength="80"></label>
      <label style="flex:1 1 220px;display:flex;flex-direction:column;gap:5px;font-size:15px">E-Mail<input class="inp" name="email" type="email" required></label>
      <label style="flex:1 1 220px;display:flex;flex-direction:column;gap:5px;font-size:15px">Art des Caterings<select class="inp" name="art">${cats.map((x, i) => `<option ${i === S.cat ? 'selected' : ''}>${esc(x.t)}</option>`).join('')}</select></label>
      <label style="flex:1 1 160px;display:flex;flex-direction:column;gap:5px;font-size:15px">Datum<input class="inp" name="date" type="date"></label>
      <label style="flex:1 1 140px;display:flex;flex-direction:column;gap:5px;font-size:15px">Personen<input class="inp" name="persons" type="number" min="1" max="9999"></label></div>
      <label style="display:flex;flex-direction:column;gap:5px;font-size:15px;margin-top:14px">Nachricht<textarea class="inp" name="message" rows="3" maxlength="2000" style="height:auto;padding:12px 14px;font-family:inherit"></textarea></label>
      <label style="display:flex;gap:8px;align-items:center;font-size:15px;margin-top:14px"><input type="checkbox" name="dsgvo" required style="width:18px;height:18px;accent-color:#f26a1b">Ich habe die <button type="button" class="link" data-act="legal" data-w="datenschutz">Datenschutzerklärung</button> gelesen*</label>
      <div style="margin-top:16px"><button class="go" type="submit">Anfrage senden</button><div class="msg" id="reqmsg" role="status"></div></div></form>`;
  }

  // ---------- Filmstudio ----------
  function renderStudio() {
    const st = S.pub.content.studio, ph = studio().slice(0, 8);
    const strip = ph.length ? `<div style="background:#1d1e21;border-radius:10px;padding:40px 0;position:relative;box-shadow:0 22px 40px rgba(0,0,0,.35)"><div class="spk" style="top:12px"></div><div class="spk" style="bottom:12px"></div>
      <div class="fstrip">${ph.map(p => `<button class="film" data-act="lightbox" data-i="${S.pub.photos.indexOf(p)}" aria-label="Studio-Foto öffnen"><img src="/uploads/${esc(p.file)}" alt="${esc(p.title || 'Studio')}"></button>`).join('')}</div></div>` : '';
    $('#studio').innerHTML = `<div class="sech" style="margin-bottom:12px"><h2>Filmstudio im KinderMedienZentrum</h2></div>
      <p style="margin:0 0 28px;font-size:19px;line-height:1.5;max-width:720px">${esc(st.text)}</p>${strip}
      <div style="display:flex;flex-wrap:wrap;gap:22px;margin-top:28px">${[['Studio', st.studio], ['Technik', st.technik], ['Buchung', st.buchung]].map(([t, x]) => `<div class="card" style="flex:1 1 240px;min-width:0"><div style="font:400 24px 'Archivo Black',sans-serif;margin-bottom:8px">${t}</div><div style="font-size:16px;line-height:1.5;color:var(--cardmute)">${esc(x)}</div></div>`).join('')}</div>`;
  }

  // ---------- Vorbestellen ----------
  const STAT = i => i.status === 'abgeholt' ? '<span class="badge ok">abgeholt</span>' : i.status === 'storniert' ? '<span class="badge no">storniert</span>' : (i.date < S.pub.today ? '<span class="badge no">nicht abgeholt</span>' : '<span class="badge wait">bestellt</span>');
  function qrImg(code) { try { const q = qrcode(0, 'M'); q.addData('W1:' + code); q.make(); return q.createDataURL(4, 2); } catch { return ''; } }
  const pinv = p => `<span class="pinv" data-pin="${esc(p || '')}"><b class="pd" style="letter-spacing:.2em">${'•'.repeat(String(p || '').length || 4)}</b> <button type="button" class="link" data-act="pinshow">anzeigen</button></span>`;
  function pinToggle(btn) {
    const w = btn.closest('.pinv'), d = w.querySelector('.pd'), show = btn.textContent === 'anzeigen';
    d.textContent = show ? w.dataset.pin : '•'.repeat(w.dataset.pin.length); btn.textContent = show ? 'verbergen' : 'anzeigen';
    clearTimeout(w._t); if (show) w._t = setTimeout(() => { d.textContent = '•'.repeat(w.dataset.pin.length); btn.textContent = 'anzeigen'; }, 8000);
  }
  function qrRaw(text, cell) { try { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createDataURL(cell || 4, 2); } catch { return ''; } }
  function appCard() {
    const url = location.origin + '/', apk = S.pub.apk;
    return `<div class="card" id="app" style="margin-top:24px;scroll-margin-top:90px"><div style="display:flex;flex-wrap:wrap;gap:28px;align-items:center">
      <div style="flex:2 1 320px;min-width:0"><div style="font:400 30px var(--hf);margin-bottom:6px">Die Wöpke-App</div>
      <p style="margin:0 0 14px;font-size:16px;line-height:1.5;color:var(--cardmute)">Bestellen, QR-Code und PIN immer griffbereit auf dem Handy. Ohne Store, in wenigen Sekunden installiert.</p>
      <div style="display:flex;flex-wrap:wrap;gap:10px"><button class="go" data-act="pwa">App installieren</button>
      ${apk ? '<a class="ghost" style="display:inline-flex;align-items:center" href="/downloads/woepke-test.apk" download>Android-APK laden (Test)</a>' : ''}
      <button class="ghost" data-act="appguide" data-t="ios">iPhone / iPad</button><button class="ghost" data-act="appguide" data-t="android">Android</button></div>
      <div class="msg" id="appmsg" role="status" style="min-height:20px"></div></div>
      <div style="flex:1 1 150px;text-align:center"><img src="${qrRaw(url, 5)}" alt="QR-Code zur Webseite" style="width:150px;height:150px;background:#fff;padding:6px;border-radius:8px;image-rendering:pixelated"><div style="font-size:14px;color:var(--cardmute);margin-top:6px">Mit dem Handy scannen</div></div></div></div>`;
  }
  function appGuide(t) {
    const ios = ['Diese Seite in <b>Safari</b> öffnen.', 'Unten auf <b>Teilen</b> (Quadrat mit Pfeil) tippen.', '<b>Zum Home-Bildschirm</b> wählen und mit <b>Hinzufügen</b> bestätigen.', 'Die App liegt jetzt wie jede andere auf dem Startbildschirm.'];
    const and = ['Diese Seite in <b>Chrome</b> öffnen.', 'Auf <b>App installieren</b> tippen oder oben rechts auf ⋮ → <b>App installieren</b> / <b>Zum Startbildschirm hinzufügen</b>.', S.pub.apk ? 'Alternativ die <b>Android-APK</b> laden und öffnen (Installation aus dieser Quelle einmal erlauben).' : 'Eine APK-Datei gibt es, sobald der Betreiber sie bereitstellt.'];
    const l = t === 'ios' ? ios : and;
    modal(`<h3 style="margin:0 0 10px;font:400 28px 'Archivo Black',sans-serif">${t === 'ios' ? 'App auf iPhone / iPad' : 'App auf Android'}</h3><ol style="line-height:1.6;font-size:16px;padding-left:22px">${l.map(x => `<li>${x}</li>`).join('')}</ol>${location.protocol === 'http:' && !/^(localhost|127\.)/.test(location.hostname) ? '<p style="font-size:14px;color:#8a5a00">Hinweis: Im Testbetrieb über http (ohne https) wird die Seite als Verknüpfung auf dem Startbildschirm abgelegt. Die volle App-Installation und Offline-Betrieb funktionieren mit https.</p>' : ''}`, 'width:min(560px,100%)');
  }
  function myCard() {
    const u = S.user; if (!u || !u.kundennr) return;
    modal(`<h3 style="margin:0 0 6px;font:400 28px 'Archivo Black',sans-serif">Meine Kundenkarte</h3><p style="margin:0 0 10px;font-size:15px">Funktioniert der QR-Code einmal nicht, nenne an der Ausgabe deine <b>Kundennummer</b> und <b>PIN</b>.</p>
      <div class="qrbox" style="border:0"><img src="${qrRaw('W1:' + u.kundennr + '-' + u.pin, 5)}" alt="Kunden-QR" style="width:140px;height:140px"><div style="font-size:18px;line-height:1.7">Kundennummer: ${pinv(u.kundennr)}<br>Persönliche PIN: ${pinv(u.pin)}<br><small style="color:var(--cardmute)">${esc(u.name)}</small></div></div>
      <p style="font-size:13px;color:var(--cardmute)">Bitte PIN nicht weitergeben. Für das Essen eines einzelnen Tages gibt es zusätzlich eine 6-stellige Bestell-PIN unter „Meine Bestellungen“.</p>`, 'width:min(560px,100%)');
  }
  function welcome() {
    const u = S.user; if (!u || !u.kundennr) return;
    modal(`<h3 style="margin:0 0 6px;font:400 30px 'Archivo Black',sans-serif">Willkommen, ${esc(u.name.split(' ')[0])}!</h3><p style="margin:0 0 10px;font-size:16px">Dein Konto ist angelegt. Das ist deine Kundenkarte für die Essensausgabe. Der QR-Code ist immer sichtbar, Nummer und PIN zeigst du mit „anzeigen“. Bitte nicht weitergeben.</p>
      <div class="qrbox" style="border:0"><img src="${qrRaw('W1:' + u.kundennr + '-' + u.pin, 5)}" alt="Kunden-QR" style="width:140px;height:140px"><div style="font-size:18px;line-height:1.7">Kundennummer: ${pinv(u.kundennr)}<br>Persönliche PIN: ${pinv(u.pin)}</div></div>
      <p style="font-size:14px;color:var(--cardmute)">Geht der QR-Code nicht, reichen Kundennummer und PIN. Du findest die Karte später unter „Meine Karte“.</p><button class="go" data-act="mclose" style="margin-top:8px">Verstanden, weiter zum Bestellen</button>`, 'width:min(560px,100%)');
  }
  async function renderPlan() {
    const keys = S.pub.weeks.map(w => w.key).sort().filter(k => k >= S.pub.kwNow).slice(0, 4);
    if (!keys.includes(S.planKey)) S.planKey = keys[0] || S.planKey;
    try { S.week = await api('GET', '/week/' + S.planKey); } catch { S.week = null; }
    S.mine = []; S.picks = {};
    if (S.user && S.week) { try { S.mine = (await api('GET', '/my/orders?week=' + S.planKey)).items; } catch {} for (const i of S.mine) S.picks[i.date] = i.dish_id; }
    drawPlan(keys);
  }
  function drawPlan(keys) {
    keys = keys || S.pub.weeks.map(w => w.key).sort().filter(k => k >= S.pub.kwNow).slice(0, 4);
    const w = S.week, o = S.pub.order, past = S.pub.weeks.map(x => x).filter(x => x.key < S.pub.kwNow).slice(0, 8);
    const picked = Object.values(S.picks).filter(Boolean).length;
    const total = S.mine.reduce((s, i) => s + i.final_cents, 0);
    const mine = new Map(S.mine.map(i => [i.date, i]));
    const planCard = !w ? '<div class="card">Für diese Woche ist noch kein Plan veröffentlicht.</div>' : `<div class="card" style="flex:1 1 560px;min-width:0">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:6px"><div style="font:400 28px var(--hf)">Wochenplan KW ${w.kw}</div><div style="display:flex;gap:8px;flex-wrap:wrap">${keys.map(k => `<button class="kw ${k === S.planKey ? 'on' : ''}" data-act="plan" data-k="${k}">KW ${+k.split('-W')[1]}</button>`).join('')}</div></div>
      <div style="font-size:14px;color:var(--cardmute);margin-bottom:6px">${range(w)} · Bestellschluss: ${o.cutoff_days_before} Tag(e) vorher um ${esc(o.cutoff_time)} Uhr</div>
      ${w.days.map(d => `<div class="day"><div class="dayl"><b>${DN[d.day]}</b><span>${fd(d.date)}${d.open ? '' : ' · geschlossen'}</span></div>${d.dishes.length ? d.dishes.map(x => { const on = S.picks[d.date] === x.id; const it = mine.get(d.date); const locked = !d.open || (it && it.status !== 'bestellt'); return `<button class="opt ${on ? 'on' : ''}" data-act="pick" data-d="${d.date}" data-id="${x.id}" ${locked ? 'disabled' : ''} aria-pressed="${on}">${esc(x.name)}${x.vegetarisch ? ' 🌱' : ''}<small>${money(x.price_cents)}</small></button>`; }).join('') : '<span style="color:var(--cardmute)">kein Angebot</span>'}${S.picks[d.date] && d.open ? `<button class="link" data-act="clear" data-d="${d.date}" aria-label="Auswahl für ${DN[d.day]} entfernen">entfernen</button>` : ''}</div>`).join('')}
      <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;margin-top:18px"><span style="font-size:15px;color:var(--cardmute)">${picked} von 5 Tagen gewählt${total ? ' · gespeichert: ' + money(total) : ''}</span>
      ${S.user ? `<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><input class="inp" id="code" placeholder="Rabattcode" value="${esc(S.code)}" style="width:150px;height:44px"><button class="go" data-act="save">Bestellung speichern</button></div>` : '<span style="font-size:15px">Bitte rechts anmelden, dann kannst du bestellen.</span>'}</div>
      <div style="font-size:14px;color:var(--cardmute);margin-top:10px">Rabatte: Wochenpaket ab ${o.paket_min_days} Tagen −${o.paket_pct}% · Frühbucher ab ${o.frueh_days} Tagen Vorlauf −${o.frueh_pct}% · Gruppenrabatt und Codes werden automatisch verrechnet.</div>
      <div class="msg ${S.msg && S.msg.err ? 'err' : 'ok'}" id="planmsg" role="status">${S.msg ? esc(S.msg.t) : ''}</div></div>`;
    const auth = S.user ? `<div class="card"><div style="font:400 26px var(--hf);margin-bottom:6px">Hallo ${esc(S.user.name.split(' ')[0])}</div>
      <div style="font-size:16px;line-height:1.6">${S.user.group ? (S.user.group.top ? `<span class="rank top">★ ${esc(S.user.group.name)}</span>` : `<span class="rank">${esc(S.user.group.name)}</span>`) + `${S.user.group.discount_pct ? ' <small>(−' + S.user.group.discount_pct + '% Rabatt)</small>' : ''}<br>` : ''}Guthaben: <b>${money(S.user.balance_cents)}</b></div>
      ${S.user.kundennr ? `<div class="qrbox" style="margin-top:14px"><img src="${qrRaw('W1:' + S.user.kundennr + '-' + S.user.pin, 5)}" alt="Meine Kundenkarte (QR)" style="width:120px;height:120px"><div style="font-size:16px;line-height:1.6"><b>Meine Karte</b><br>Nr. ${pinv(S.user.kundennr)} · PIN ${pinv(S.user.pin)}${(() => { const t = S.mine.find(i => i.date === S.pub.today && i.status === 'bestellt'); return t ? `<br>Heute bestellt · Bestell-PIN ${pinv(t.pin || '')}` : ''; })()}</div></div>` : ''}
      <div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap"><button class="ghost" data-act="history">Meine Bestellungen</button>${S.user.kundennr ? '<button class="ghost" data-act="mycard">Karte groß</button>' : ''}${S.user.role !== 'kunde' ? '<a class="ghost" style="display:inline-flex;align-items:center" href="/admin">Admin</a><a class="ghost" style="display:inline-flex;align-items:center" href="/ausgabe">Ausgabe</a>' + (S.user.role === 'admin' ? '<a class="ghost" style="display:inline-flex;align-items:center" href="/admin#selftest">Selbsttest</a>' : '') : ''}<button class="ghost" data-act="logout">Abmelden</button></div>${S.user.role === 'kunde' ? '<div style="margin-top:12px"><button class="link" data-act="delacc" style="font-size:13px">Konto löschen</button></div>' : ''}</div>`
      : `<div class="card"><div style="display:flex;gap:6px;margin-bottom:16px"><button class="kw ${S.authTab === 'login' ? 'on' : ''}" style="flex:1" data-act="tab" data-t="login">Anmelden</button><button class="kw ${S.authTab === 'reg' ? 'on' : ''}" style="flex:1" data-act="tab" data-t="reg">Registrieren</button></div>
      <form id="authform" style="display:flex;flex-direction:column;gap:12px">${S.authTab === 'reg' ? '<label style="display:flex;flex-direction:column;gap:5px;font-size:15px">Vor- und Nachname<input class="inp" name="name" required autocomplete="name"></label>' : ''}
      <label style="display:flex;flex-direction:column;gap:5px;font-size:15px">E-Mail<input class="inp" name="login" type="${S.authTab === 'reg' ? 'email' : 'text'}" required autocomplete="username"></label>
      <label style="display:flex;flex-direction:column;gap:5px;font-size:15px">Passwort${S.authTab === 'reg' ? ' (mindestens 6 Zeichen)' : ''}<input class="inp" name="password" type="password" required autocomplete="${S.authTab === 'reg' ? 'new-password' : 'current-password'}" minlength="${S.authTab === 'reg' ? 6 : 1}"></label>
      ${S.authTab === 'reg' ? '<label style="display:flex;flex-direction:column;gap:5px;font-size:15px">Passwort wiederholen<input class="inp" name="password2" type="password" required autocomplete="new-password" minlength="6"></label><label style="display:flex;gap:10px;align-items:flex-start;font-size:14px;line-height:1.4"><input type="checkbox" name="dsgvo" required style="margin-top:3px;width:18px;height:18px;flex:none"><span>Ich habe die <button type="button" class="link" data-act="legal" data-w="datenschutz">Datenschutzerklärung</button> gelesen und bin einverstanden.</span></label><div style="font-size:13px;color:var(--cardmute)">Nach der Anmeldung bekommst du Kundennummer, PIN und QR-Karte für die Essensausgabe.</div>' : ''}
      <button class="go" type="submit">${S.authTab === 'reg' ? 'Konto erstellen' : 'Einloggen'}</button><div class="msg err" id="authmsg" role="alert"></div></form></div>`;
    $('#plan').innerHTML = `<div class="sech"><h2>Online vorbestellen</h2></div><div style="display:flex;flex-wrap:wrap;gap:24px;align-items:flex-start">${planCard}
      <div style="flex:1 1 340px;min-width:0;display:flex;flex-direction:column;gap:24px">${auth}
      <div class="card"><div style="font:400 26px var(--hf);margin-bottom:10px">Archiv nach KW</div><div style="display:flex;flex-direction:column;font-size:16px">${past.length ? past.map(x => `<div class="row2"><span>KW ${x.kw} · ${range(x)}</span><button class="link" data-act="archive" data-k="${x.key}">ansehen</button></div>`).join('') : '<span style="color:var(--cardmute)">Noch keine vergangenen Wochen.</span>'}</div></div></div></div>${appCard()}`;
  }

  // ---------- Fußbereich ----------
  function renderFoot() {
    const f = S.pub.firma;
    $('#kontakt').innerHTML = `<form class="card" id="nlform" style="flex:1 1 420px;min-width:0"><div style="font:400 30px var(--hf);margin-bottom:8px">Tageskarte per E-Mail</div>
      <p style="margin:0 0 14px;font-size:16px;line-height:1.5">Erhalten Sie wöchentlich die Wochenkarte an Ihre Wunschadresse.</p>
      <label style="display:flex;flex-direction:column;gap:5px;font-size:15px;font-weight:700">Ihre E-Mailadresse*<input class="inp" name="email" type="email" required></label>
      <div style="display:flex;gap:18px;margin:12px 0;font-size:16px"><label style="display:flex;gap:6px;align-items:center"><input type="radio" name="action" value="an" checked style="accent-color:#f26a1b">Anmelden</label><label style="display:flex;gap:6px;align-items:center"><input type="radio" name="action" value="ab" style="accent-color:#f26a1b">Abmelden</label></div>
      <label style="display:flex;gap:8px;align-items:center;font-size:15px;margin-bottom:14px"><input type="checkbox" name="dsgvo" required style="width:18px;height:18px;accent-color:#f26a1b">Ich habe die <button type="button" class="link" data-act="legal" data-w="datenschutz">Datenschutzerklärung</button> gelesen*</label>
      <button class="go" type="submit">Absenden</button><div class="msg" id="nlmsg" role="status"></div></form>
      <div class="card" style="flex:1 1 320px;min-width:0"><div style="font:400 30px var(--hf);margin-bottom:10px">Kontakt</div><div style="font-size:17px;line-height:1.8"><div>${esc(f.kantine)}</div><div>E-Mail: <a href="mailto:${esc(f.email)}" style="color:var(--acct);font-weight:700">${esc(f.email)}</a></div><div>Instagram: <b style="color:var(--acct)">${esc(f.instagram)}</b></div>${f.telefon ? `<div>Telefon: ${esc(f.telefon)}</div>` : ''}<div>Öffnungszeiten: ${esc(f.oeffnung)}</div><div>Adresse: ${esc(f.adresse)}</div></div></div>`;
    $('#foot').innerHTML = `<span>© ${esc(f.name)}</span><span><button class="link" style="color:inherit" data-act="legal" data-w="impressum">Impressum</button> · <button class="link" style="color:inherit" data-act="legal" data-w="datenschutz">Datenschutz</button></span>`;
  }

  // ---------- Fenster ----------
  function modal(html, cls) { $('#modal').innerHTML = `<div class="modal" data-act="mclose"><div class="box" role="dialog" aria-modal="true" style="${cls || ''}"><button class="x" data-act="mclose" aria-label="Schließen">✕</button>${html}</div></div>`; const b = $('#modal .x'); if (b) b.focus(); }
  const closeModal = () => { $('#modal').innerHTML = ''; };
  function lightbox(i) {
    const all = S.pub.photos; if (!all.length) return; S.photoIdx = (i + all.length) % all.length; const p = all[S.photoIdx];
    $('#modal').innerHTML = `<div class="modal" data-act="mclose"><div class="box" role="dialog" aria-modal="true" aria-label="Foto" style="background:#f4f1ea;transform:rotate(-1deg);width:min(860px,100%)"><button class="x" data-act="mclose" aria-label="Schließen">✕</button>
      <img src="/uploads/${esc(p.file)}" alt="${esc(p.title || '')}" style="width:100%;max-height:68vh;object-fit:contain;display:block;background:#b9b6b0">
      <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;margin-top:14px"><div><div style="font:400 26px 'Permanent Marker',cursive">${esc(p.title || 'Event')}</div>${p.event_date ? `<div style="font-size:14px;color:#4a4d52">${esc(p.event_date)}</div>` : ''}</div><div style="display:flex;gap:10px"><button class="go" data-act="pprev">‹ Zurück</button><button class="go" data-act="pnext">Weiter ›</button></div></div></div></div>`;
    $('#modal .x').focus();
  }
  async function archive(key) {
    let w; try { w = await api('GET', '/week/' + key); } catch (e) { return; }
    let mine = []; if (S.user) { try { mine = (await api('GET', '/my/orders?week=' + key)).items; } catch {} }
    modal(`<h3 style="margin:0 0 4px;font:400 30px 'Archivo Black',sans-serif">KW ${w.kw} · ${range(w)}</h3><div style="font-size:14px;margin-bottom:10px">Das gab es zu essen:</div>
      ${w.days.map(d => `<div style="padding:8px 0;border-top:1px solid #cfcdc8"><b>${DN[d.day]} ${fd(d.date)}</b>${d.dishes.map(x => `<div>${esc(x.name)}${x.vegetarisch ? ' 🌱' : ''} · ${money(x.price_cents)}</div>`).join('') || '<div>–</div>'}</div>`).join('')}
      ${mine.length ? `<h4 style="margin:18px 0 6px">Meine Bestellungen</h4>${mine.map(i => `<div style="display:flex;justify-content:space-between;gap:10px;padding:4px 0"><span>${fd(i.date)} ${esc(i.dish_name)}</span><span>${STAT(i)}</span></div>`).join('')}` : ''}`, 'width:min(640px,100%)');
  }
  async function history() {
    let items = []; try { items = (await api('GET', '/my/history')).items; } catch {}
    const open = items.filter(i => i.status === 'bestellt' && i.date >= S.pub.today);
    modal(`<h3 style="margin:0 0 10px;font:400 30px 'Archivo Black',sans-serif">Meine Bestellungen</h3>
      ${open.length ? `<p style="margin:0 0 6px;font-size:15px">Zeige den QR-Code bei der Essensausgabe. Geht er nicht, nenne die 6-stellige Bestell-PIN. Du kannst auch deine Karte nutzen.</p>${open.map(i => `<div class="qrbox"><img src="${qrImg(i.code)}" alt="QR-Code"><div><b>${DN[(new Date(i.date + 'T12:00').getDay() + 6) % 7] || ''} ${fd(i.date)}</b><br>${esc(i.dish_name)}<br>${i.discount_cents ? `<span class="old">${money(i.price_cents)}</span>` : ''}<b>${money(i.final_cents)}</b><br><small>Code ${esc(i.code)}</small><br><span style="font-size:15px">Bestell-PIN: ${pinv(i.pin || '')}</span></div></div>`).join('')}` : '<p>Keine offenen Bestellungen.</p>'}
      <h4 style="margin:18px 0 6px">Verlauf</h4>${items.filter(i => !open.includes(i)).map(i => `<div style="display:flex;justify-content:space-between;gap:10px;padding:5px 0;border-top:1px solid #e0ddd6"><span>${fd(i.date)} ${esc(i.dish_name)}</span><span>${STAT(i)}${i.beleg_id ? ` <button class="link" data-act="beleg" data-id="${i.beleg_id}">Beleg</button>` : ''}</span></div>`).join('') || '<p>Noch nichts.</p>'}`, 'width:min(640px,100%)');
  }
  function legal(w) { const t = S.pub.content.recht[w] || ''; modal(`<h3 style="margin:0 0 10px;font:400 30px 'Archivo Black',sans-serif">${w === 'impressum' ? 'Impressum' : 'Datenschutz'}</h3><div style="white-space:pre-wrap;line-height:1.55;font-size:15px">${esc(t) || '[Text im Admin-Bereich unter „Inhalte“ ergänzen]'}</div>`, 'width:min(720px,100%)'); }

  // ---------- Foto-Collage (bei jedem Öffnen anders) ----------
  const C = { list: [], imgs: [], first: 0, zoomed: null };
  const rnd = (a, b) => a + Math.random() * (b - a);
  function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  async function collage(first) {
    const list = events().slice(0, 20); if (!list.length) return;
    C.list = list; C.first = Math.min(first, list.length - 1); C.zoomed = null;
    const el = $('#collage'); el.classList.add('on'); document.body.style.overflow = 'hidden';
    el.innerHTML = `<div class="cbg"></div><div class="cbar"><div><b style="font:400 22px 'Archivo Black',sans-serif">Foto-Collage</b> <span class="cn">${list.length} Foto${list.length === 1 ? '' : 's'} · Tippe auf ein Bild zum Vergrößern</span></div><div style="display:flex;gap:10px"><button class="go sm" data-act="cshuffle">🔀 Neu mischen</button><button class="gh sm" data-act="cclose" aria-label="Schließen">✕ Schließen</button></div></div><div class="cstage" id="cstage" data-act="cunzoom"></div>`;
    C.imgs = await Promise.all(list.map(p => new Promise(r => { const im = new Image(); im.onload = () => r(im); im.onerror = () => r(im); im.src = '/uploads/' + p.file; })));
    layoutCollage(); const b = $('#collage .go'); if (b) b.focus();
  }
  function layoutCollage() {
    const st = $('#cstage'); if (!st) return; C.zoomed = null; st.classList.remove('zm');
    const W = st.clientWidth, H = st.clientHeight, n = C.list.length;
    const nomArea = W * H * 1.15 / n;                     // Gesamtfläche etwas größer als der Bildschirm: überlappt wie hingeworfen
    const order = [C.first, ...shuffle([...Array(n).keys()].filter(i => i !== C.first))];
    const done = [];                                      // bisher gesetzte Mittelpunkte
    const cards = order.map((i, k) => {
      const im = C.imgs[i], ar = (im.naturalWidth && im.naturalHeight) ? im.naturalWidth / im.naturalHeight : 1.33, feat = k === 0;
      const s = feat ? rnd(1.7, 2.1) : rnd(.55, 1.55);    // sehr unterschiedliche Größen
      let wpx = Math.sqrt(nomArea * s * ar); wpx = Math.min(wpx, W * (feat ? .5 : .46), (H * (feat ? .62 : .58)) * ar); wpx = Math.max(wpx, 90);
      const hpx = wpx / ar;
      // beste von mehreren Zufallspositionen: möglichst weit weg von den bisherigen, damit nichts leer bleibt
      let best = null, bestD = -1;
      for (let t = 0; t < (feat ? 1 : 14); t++) {
        const x = feat ? W / 2 + rnd(-.08, .08) * W : rnd(.04 * W, .96 * W), y = feat ? H / 2 + rnd(-.08, .08) * H : rnd(.04 * H, .96 * H);
        const d = done.length ? Math.min(...done.map(p => Math.hypot(p.x - x, p.y - y))) : 1e9;
        if (d > bestD) { bestD = d; best = { x, y }; }
      }
      done.push(best);
      const rot = rnd(-24, 24), ang = rnd(0, Math.PI * 2), dist = Math.max(W, H) * .8, pic = C.list[i];
      const tape = Math.random() < .4 ? `<span class="ctape" style="transform:rotate(${rnd(-12, 12).toFixed(1)}deg)"></span>` : '';
      return `<button class="cp" data-act="czoom" style="left:${(best.x / W * 100).toFixed(2)}%;top:${(best.y / H * 100).toFixed(2)}%;width:${wpx.toFixed(0)}px;--r:${rot.toFixed(1)}deg;--ar:${ar.toFixed(3)};--fx:${(Math.cos(ang) * dist).toFixed(0)}px;--fy:${(Math.sin(ang) * dist).toFixed(0)}px;animation-delay:${(k * .06).toFixed(2)}s;z-index:${feat ? 60 : 1 + Math.floor(rnd(0, 45))}" aria-label="${esc(pic.title || 'Foto')} vergrößern">${tape}<img src="/uploads/${esc(pic.file)}" alt="${esc(pic.title || 'Event-Foto')}" style="aspect-ratio:${ar.toFixed(3)}">${pic.title ? `<span class="ccap">${esc(pic.title)}</span>` : ''}</button>`;
    });
    st.innerHTML = cards.join('');
  }
  function zoomCollage(el) {
    const st = $('#cstage'); if (!st) return; $$('.cp.z', st).forEach(x => x.classList.remove('z'));
    if (!el || C.zoomed === el) { C.zoomed = null; st.classList.remove('zm'); return; }
    el.classList.add('z'); C.zoomed = el; st.classList.add('zm');
  }
  function closeCollage() { const el = $('#collage'); el.classList.remove('on'); el.innerHTML = ''; document.body.style.overflow = ''; C.zoomed = null; }
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if ($('#cstage') && !C.zoomed) layoutCollage(); }, 300); });

  // ---------- Aktionen ----------
  async function action(el) {
    const a = el.dataset.act;
    if (a === 'mclose') { if (el.classList.contains('modal') || el.classList.contains('x') || el.classList.contains('go')) closeModal(); return; }
    if (a === 'photo') return collage(+el.dataset.i);
    if (a === 'lightbox') return lightbox(+el.dataset.i);
    if (a === 'cshuffle') return layoutCollage();
    if (a === 'cclose') return closeCollage();
    if (a === 'czoom') return zoomCollage(el);
    if (a === 'cunzoom') return C.zoomed ? zoomCollage(null) : closeCollage();
    if (a === 'pprev') return lightbox(S.photoIdx - 1);
    if (a === 'pnext') return lightbox(S.photoIdx + 1);
    if (a === 'paper') { S.paperKey = el.dataset.k; return renderKarte(); }
    if (a === 'cat') { S.cat = +el.dataset.i; S.flip = !S.flip; return renderCatering(); }
    if (a === 'legal') return legal(el.dataset.w);
    if (a === 'plan') { S.planKey = el.dataset.k; S.msg = null; return renderPlan(); }
    if (a === 'pick') { const d = el.dataset.d, id = +el.dataset.id; S.picks[d] = S.picks[d] === id ? 0 : id; S.code = ($('#code') || {}).value || S.code; return drawPlan(); }
    if (a === 'clear') { S.picks[el.dataset.d] = 0; return drawPlan(); }
    if (a === 'tab') { S.authTab = el.dataset.t; return drawPlan(); }
    if (a === 'archive') return archive(el.dataset.k);
    if (a === 'history') return history();
    if (a === 'pinshow') return pinToggle(el);
    if (a === 'qrshow') { el.classList.toggle('qrblur'); clearTimeout(el._t); if (!el.classList.contains('qrblur')) el._t = setTimeout(() => el.classList.add('qrblur'), 30000); return; }
    if (a === 'delacc') return modal(`<h3 style="margin:0 0 8px;font:400 26px 'Archivo Black',sans-serif">Konto löschen?</h3><p style="font-size:15px;line-height:1.5">Dein Konto, deine Kundenkarte und alle offenen Vorbestellungen werden gelöscht. Abgeholte Bestellungen bleiben anonym für die Buchführung erhalten. Das lässt sich nicht rückgängig machen.</p><form id="delform" style="display:flex;flex-direction:column;gap:10px"><input class="inp" type="password" name="password" placeholder="Zur Bestätigung dein Passwort" required autocomplete="current-password"><button class="go" type="submit">Ja, Konto endgültig löschen</button><div class="msg err" role="alert"></div></form>`, 'width:min(520px,100%)');
    if (a === 'beleg') return (async () => { try { const b = await api('GET', '/my/beleg/' + el.dataset.id), f = b.firma || {}, d = t => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)} ${t.slice(11, 19)}`, e = c => (c / 100).toFixed(2).replace('.', ',');
      modal(`<h3 style="margin:0 0 6px;font:400 26px 'Archivo Black',sans-serif">Beleg Nr. ${b.id}</h3><div class="bon"><div class="bc"><b>${esc(f.firma || '')}</b><br>${esc(f.anschrift || '')}<br>${f.steuernr ? 'St.-Nr. ' + esc(f.steuernr) : ''}</div><hr><div class="br"><span>Beleg Nr. ${b.id}</span><span>${d(b.ts)}</span></div><hr>${b.lines.map(l => `<div class="br"><span>1 × ${esc(l.n)}</span><span>${e(l.c)} €</span></div>`).join('')}<hr><div class="br"><b>Summe brutto</b><b>${e(b.brutto_cents)} €</b></div><div class="br"><span>Netto</span><span>${e(b.netto_cents)} €</span></div><div class="br"><span>USt ${String(b.satz).replace('.', ',')} %</span><span>${e(b.ust_cents)} €</span></div><hr><div class="br"><span>Zahlart</span><span>${esc(b.zahlart)}</span></div>${b.tse ? '' : '<div class="bw">Kein TSE-gesicherter Beleg</div>'}</div>`, 'width:min(420px,100%)'); } catch (er) { alert(er.message); } })();
    if (a === 'mycard') return myCard();
    if (a === 'appguide') return appGuide(el.dataset.t);
    if (a === 'pwa') { if (S.deferred) { S.deferred.prompt(); S.deferred.userChoice.finally(() => { S.deferred = null; }); } else if (window.matchMedia('(display-mode: standalone)').matches) { const m = $('#appmsg'); if (m) { m.className = 'msg ok'; m.textContent = 'Du nutzt die App bereits.'; } } else appGuide(/iPhone|iPad|iPod/.test(navigator.userAgent) ? 'ios' : 'android'); return; }
    if (a === 'logout') { await api('POST', '/logout'); S.user = null; S.msg = null; return renderPlan(); }
    if (a === 'save') {
      S.code = ($('#code') || {}).value || '';
      try {
        const r = await api('POST', '/my/orders', { week: S.planKey, picks: S.picks, code: S.code });
        S.mine = r.items; S.picks = {}; for (const i of r.items) S.picks[i.date] = i.dish_id;
        S.msg = r.ok ? { t: `Gespeichert. Summe: ${money(r.total_cents)}. Die QR-Codes findest du unter „Meine Bestellungen“.` } : { t: r.errors.join(' '), err: 1 };
      } catch (e) { S.msg = { t: e.message, err: 1 }; }
      drawPlan(); return;
    }
  }
  document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (!el) return; if (el.classList.contains('modal') && e.target !== el) return; e.preventDefault(); action(el); });
  document.addEventListener('keydown', e => {
    if ($('#cstage')) { if (e.key === 'Escape') { if (C.zoomed) zoomCollage(null); else closeCollage(); } else if (e.key === 'n' || e.key === ' ') { e.preventDefault(); layoutCollage(); } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && C.zoomed) { const all = $$('.cp'), i = all.indexOf(C.zoomed); zoomCollage(all[(i + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length]); } return; }
    if (!$('#modal .modal')) return;
    if (e.key === 'Escape') closeModal();
    if ($('#modal [data-act=pnext]')) { if (e.key === 'ArrowRight') lightbox(S.photoIdx + 1); if (e.key === 'ArrowLeft') lightbox(S.photoIdx - 1); }
  });
  document.addEventListener('submit', async e => {
    const f = e.target; e.preventDefault(); const fd0 = Object.fromEntries(new FormData(f));
    try {
      if (f.id === 'authform') {
        if (S.authTab === 'reg' && fd0.password !== fd0.password2) throw new Error('Die beiden Passwörter sind nicht gleich.');
        const r = await api('POST', S.authTab === 'reg' ? '/register' : '/login', S.authTab === 'reg' ? { name: fd0.name, email: fd0.login, password: fd0.password } : { login: fd0.login, password: fd0.password });
        S.user = r.user; S.msg = null; await renderPlan(); if (r.welcome) welcome();
      } else if (f.id === 'delform') {
        await api('POST', '/my/delete', { password: fd0.password }); closeModal(); S.user = null; S.mine = []; await renderPlan();
      } else if (f.id === 'reqform') {
        await api('POST', '/catering-request', fd0); f.reset(); const m = $('#reqmsg'); m.className = 'msg ok'; m.textContent = 'Danke, deine Anfrage ist angekommen. Wir melden uns bei dir.';
      } else if (f.id === 'nlform') {
        const r = await api('POST', '/newsletter', fd0); const m = $('#nlmsg'); m.className = 'msg ok'; m.textContent = r.msg;
      }
    } catch (err) { const m = f.querySelector('.msg'); if (m) { m.className = 'msg err'; m.textContent = err.message; } }
  });
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.deferred = e; });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('/sw.js').catch(() => {});
  load().catch(e => { document.body.insertAdjacentHTML('afterbegin', '<p style="padding:20px;font-weight:700">Die Seite konnte nicht geladen werden. Bitte später erneut versuchen.</p>'); console.error(e); });
})();
