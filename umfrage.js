/* Umfragen unter /umfrage/<ID>. Die Fragen kommen aus der eigenen Unternehmensverwaltung, die Antworten gehen dorthin zurück, auch Zwischenstände.
   Keine Cookies: Der Stand liegt nur im sessionStorage dieses Fensters, damit beim Neuladen nichts verloren geht.
   Wird hier bearbeitet; „npm run bauen“ kopiert die Datei für die Platzhalterseite nach platzhalter/umfrage.js. */
(() => {
  const app = document.querySelector('.umfrage');
  if (!app) return;
  const suche = new URLSearchParams(location.search);
  const id = (suche.get('id') || location.pathname.replace(/\/+$/, '').split('/').pop() || '').toLowerCase();
  const vorschau = suche.get('vorschau');
  // Schöne Adresse zeigen: /umfrage/<ID> statt /umfrage/?id=<ID> (404.html leitet dorthin um)
  if (suche.has('id') && /^[a-z0-9-]+$/.test(id)) history.replaceState(null, '', `./${id}${vorschau ? `?vorschau=${encodeURIComponent(vorschau)}` : ''}`);
  // Die lokale Vorschau spricht mit der lokal gestarteten Verwaltung, nie mit der echten
  const lokal = ['localhost', '127.0.0.1'].includes(location.hostname);
  const ziel = `${lokal ? 'http://localhost:3020/api/public/surveys' : app.dataset.ziel}/${encodeURIComponent(id)}`;
  const ANDERE = 'andere';
  const PAUSE = 2000; // so lange nach der letzten Eingabe wird zwischengespeichert

  const teileVon = (l) => l.flat(3).filter((x) => x !== null && x !== undefined && x !== false && x !== '');
  // Texte immer als Text einsetzen, nie als HTML
  const el = (name, angaben = {}, ...kinder) => {
    const e = document.createElement(name);
    for (const [k, v] of Object.entries(angaben)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e && k !== 'list' && typeof v !== 'string') e[k] = v; else e.setAttribute(k, v);
    }
    e.append(...teileVon(kinder));
    return e;
  };
  const zeigen = (...teile) => { app.replaceChildren(...teileVon(teile)); app.hidden = false; };
  const absaetze = (text, klasse) => String(text || '').split(/\n{2,}/).filter(Boolean).map((p) => el('p', { class: klasse }, p));
  const kasten = (titel, text, ...mehr) => el('div', { class: 'umf-karte umf-mitte' }, el('h1', { tabindex: '-1' }, titel), ...absaetze(text), ...mehr);

  // ---- Stand dieser Teilnahme ----
  const fach = `umfrage:${id}`;
  let stand = null;
  try { stand = JSON.parse(sessionStorage.getItem(fach)); } catch { /* leer */ }
  if (!stand || typeof stand !== 'object' || !stand.token || vorschau) {
    const zufall = crypto.getRandomValues(new Uint8Array(24));
    stand = { token: btoa(String.fromCharCode(...zufall)).replace(/\+/g, '-').replace(/\//g, '_'), seq: 0, answers: {}, weg: [], folge: {}, beginn: Date.now() };
  }
  const merken = () => { if (!vorschau) try { sessionStorage.setItem(fach, JSON.stringify(stand)); } catch { /* geht auch ohne */ } };
  // Die Verwaltung hält sehr schnelles Absenden für ein Programm
  const seit = () => Date.now() - (stand.beginn || 0);
  const reif = () => new Promise((r) => setTimeout(r, Math.max(0, 3000 - seit())));
  let umfrage = null;

  async function holen(pfad, body, extra = {}) {
    const antwort = await fetch(ziel + pfad, body
      ? { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(body), ...extra }
      : { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(25000) });
    const daten = await antwort.json().catch(() => ({}));
    if (!antwort.ok) throw Object.assign(new Error(daten.error || 'Das hat leider nicht geklappt.'), { status: antwort.status });
    return daten;
  }

  // ---- Zwischenspeichern ----
  let uhr = 0; let offen = false; let fertig = false; let kette = Promise.resolve();
  const paket = (done) => {
    stand.seq += 1; merken();
    return { token: stand.token, seq: stand.seq, section: stand.weg.at(-1) || null, answers: antwortenZumSenden(done), elapsed: seit(), website: falle.value, zugang: stand.zugang, done };
  };
  // Ohne Einwilligung verlassen die Angaben aus diesem Abschnitt den Browser nicht
  function antwortenZumSenden(done) {
    const aus = { ...stand.answers };
    if (!done) for (const s of umfrage.sections) if (s.questions.some((q) => q.type === 'consent' && q.required && aus[q.id] !== true)) s.questions.forEach((q) => delete aus[q.id]);
    return aus;
  }
  const geaendert = () => { offen = true; merken(); clearTimeout(uhr); uhr = setTimeout(sichern, PAUSE); };
  function sichern() {
    clearTimeout(uhr);
    if (!offen || fertig || vorschau || !umfrage) return;
    offen = false;
    kette = kette.then(reif).then(() => holen('/antwort', paket(false), { signal: AbortSignal.timeout(25000) })).catch((e) => { if (!e.status || e.status >= 500) offen = true; });
  }
  // Seite wird geschlossen oder verlassen: letzten Stand noch mitschicken
  const letzterStand = () => {
    if (!offen || fertig || vorschau || !umfrage) return;
    offen = false; clearTimeout(uhr);
    fetch(`${ziel}/antwort`, { method: 'POST', credentials: 'omit', keepalive: true, headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(paket(false)) }).catch(() => { offen = true; });
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') letzterStand(); });
  window.addEventListener('pagehide', letzterStand);
  // Unsichtbares Feld gegen Programme, die alles ausfüllen
  const falle = el('input', { type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off' });

  // ---- Fragen ----
  const leer = (q, v) => v === undefined || v === '' || (v?.o === ANDERE && !v.t?.trim()) || (Array.isArray(v?.o) && (!v.o.length || (v.o.includes(ANDERE) && !v.t?.trim())));
  const setzen = (q, v) => { if (v === undefined || v === '') delete stand.answers[q.id]; else stand.answers[q.id] = v; geaendert(); fehlerWeg(q.id); };
  const fehlerWeg = (qid) => { const f = document.getElementById(`umf-${qid}`); if (!f) return; f.classList.remove('umf-falsch'); f.querySelector('.umf-fehler').hidden = true; };
  // Zufällige Reihenfolge bleibt während der Teilnahme gleich; „allein“-Antworten stehen immer am Ende
  function reihenfolge(q) {
    if (!q.shuffle) return q.options;
    if (!stand.folge[q.id]) {
      const l = q.options.filter((o) => !o.exclusive).map((o) => o.id);
      for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
      stand.folge[q.id] = l;
    }
    const platz = (o) => { const i = stand.folge[q.id].indexOf(o.id); return i < 0 ? 999 : i; };
    return [...q.options].sort((a, b) => platz(a) - platz(b));
  }

  function auswahl(q) {
    const viele = q.type === 'multi';
    const gewaehlt = () => [].concat(stand.answers[q.id]?.o ?? []);
    const text = q.other && el('input', { type: 'text', class: 'umf-text', maxlength: '300', 'aria-label': 'Sonstiges, bitte angeben', placeholder: 'Bitte angeben', value: stand.answers[q.id]?.t || '',
      oninput: () => setzen(q, { ...stand.answers[q.id], t: text.value }) });
    const felder = [...reihenfolge(q), ...(q.other ? [{ id: ANDERE, label: 'Sonstiges' }] : [])].map((o) => {
      const f = el('input', { type: viele ? 'checkbox' : 'radio', name: q.id, value: o.id });
      f.addEventListener('change', () => {
        let l = viele ? gewaehlt().filter((x) => x !== o.id) : [];
        if (f.checked) l = o.exclusive ? [o.id] : [...l.filter((x) => !q.options.find((y) => y.id === x)?.exclusive), o.id];
        const t = l.includes(ANDERE) ? { t: text.value } : {};
        setzen(q, l.length ? { o: viele ? l : l[0], ...t } : undefined);
        abgleichen();
        if (o.id === ANDERE && f.checked) text.focus();
      });
      return { o, f, zeile: el('label', { class: 'umf-wahl' }, f, el('span', {}, o.label)) };
    });
    const abgleichen = () => {
      const l = gewaehlt();
      felder.forEach(({ o, f, zeile }) => {
        f.checked = l.includes(o.id);
        f.disabled = !!(viele && q.max && l.length >= q.max && !f.checked && !o.exclusive);
        zeile.classList.toggle('gewaehlt', f.checked); zeile.classList.toggle('gesperrt', f.disabled);
      });
      if (text) text.hidden = !l.includes(ANDERE);
    };
    abgleichen();
    return [felder.map((x) => x.zeile), text];
  }

  function skala(q) {
    const knoepfe = Array.from({ length: q.scale }, (_, i) => {
      const f = el('input', { type: 'radio', name: q.id, value: String(i + 1), onchange: () => { setzen(q, i + 1); knoepfe.forEach((k) => k.classList.toggle('gewaehlt', k.firstChild.checked)); } });
      f.checked = stand.answers[q.id] === i + 1;
      return el('label', { class: `umf-stufe${f.checked ? ' gewaehlt' : ''}` }, f, el('span', {}, String(i + 1)));
    });
    return [el('div', { class: 'umf-skala' }, knoepfe), (q.low || q.high) && el('div', { class: 'umf-enden' }, el('span', {}, q.low ? `1 = ${q.low}` : ''), el('span', {}, q.high ? `${q.scale} = ${q.high}` : ''))];
  }

  function eingabe(q) {
    const gleich = { 'aria-labelledby': `umf-t-${q.id}`, 'aria-required': q.required ? 'true' : null, class: 'umf-text' };
    if (q.type === 'long') { const f = el('textarea', { ...gleich, rows: '4', maxlength: '5000', oninput: () => setzen(q, f.value) }); f.value = stand.answers[q.id] || ''; return f; }
    const art = { email: ['email', 200, 'email'], number: ['number', null, 'off'], date: ['date', null, 'off'], short: ['text', 300, null] }[q.type];
    const f = el('input', { ...gleich, type: art[0], maxlength: art[1] && String(art[1]), autocomplete: art[2], step: q.type === 'number' ? 'any' : null,
      oninput: () => setzen(q, q.type === 'number' ? (f.value === '' || !Number.isFinite(f.valueAsNumber) ? undefined : f.valueAsNumber) : f.value) });
    f.value = stand.answers[q.id] ?? '';
    return f;
  }

  function frage(q) {
    const fehler = el('p', { class: 'umf-fehler', role: 'alert', hidden: true });
    if (q.type === 'consent') {
      const f = el('input', { type: 'checkbox', onchange: () => setzen(q, f.checked || undefined) });
      f.checked = stand.answers[q.id] === true;
      return el('div', { class: 'umf-frage', id: `umf-${q.id}` }, el('label', { class: 'umf-wahl umf-einwilligung' }, f, el('span', {}, q.title, !q.required && el('small', {}, ' freiwillig'))), q.hint && el('p', { class: 'umf-hinweis' }, q.hint), fehler);
    }
    const gruppe = ['single', 'multi', 'scale'].includes(q.type);
    const hinweise = [q.hint, q.type === 'multi' && (q.max ? `Bis zu ${q.max} Antworten` : 'Mehrere Antworten möglich')].filter(Boolean).join(' · ');
    return el('div', { class: 'umf-frage', id: `umf-${q.id}`, role: gruppe ? (q.type === 'multi' ? 'group' : 'radiogroup') : null, 'aria-labelledby': gruppe ? `umf-t-${q.id}` : null },
      el('h3', { id: `umf-t-${q.id}` }, q.title, !q.required && el('small', {}, ' freiwillig')), hinweise && el('p', { class: 'umf-hinweis' }, hinweise),
      gruppe ? (q.type === 'scale' ? skala(q) : auswahl(q)) : eingabe(q), fehler);
  }

  // ---- Ablauf ----
  function danach(s) {
    let ziel2 = s.next;
    for (const q of s.questions) if (q.type === 'single') ziel2 = q.options.find((o) => o.id === stand.answers[q.id]?.o)?.goto || ziel2;
    if (ziel2 === 'ende') return null;
    const l = umfrage.sections; const i = l.indexOf(s);
    return (ziel2 ? l.find((x) => x.id === ziel2) : l[i + 1]) || null;
  }
  // Längster noch möglicher Weg, damit der Fortschritt nie rückwärts läuft
  const rest = (s, tiefe = 0) => {
    if (!s || tiefe > 40) return 0;
    const l = umfrage.sections; const i = l.indexOf(s);
    const wege = new Set();
    const fest = s.questions.some((q) => q.type === 'single' && q.options.some((o) => o.goto) && stand.answers[q.id]);
    if (fest) wege.add(danach(s)?.id ?? 'ende');
    else { wege.add(s.next || l[i + 1]?.id || 'ende'); s.questions.forEach((q) => q.type === 'single' && q.options.forEach((o) => o.goto && wege.add(o.goto))); }
    return 1 + Math.max(...[...wege].map((w) => (w === 'ende' ? 0 : rest(l.find((x) => x.id === w), tiefe + 1))));
  };

  function pruefen(s) {
    let erste = null;
    for (const q of s.questions) {
      const v = stand.answers[q.id]; let text = '';
      if (q.required && leer(q, v)) text = q.type === 'consent' ? 'Ohne Ihre Einwilligung dürfen wir die Angaben nicht speichern.' : v?.o ? 'Bitte ergänzen Sie „Sonstiges“.' : 'Bitte beantworten Sie diese Frage.';
      else if (q.type === 'email' && v && !/^[^\s@,;:<>()[\]\\"]+@[^\s@]+\.[^\s@.]{2,}$/.test(v.trim())) text = 'Bitte prüfen Sie die E-Mail-Adresse.';
      const f = document.getElementById(`umf-${q.id}`); const m = f.querySelector('.umf-fehler');
      f.classList.toggle('umf-falsch', !!text); m.hidden = !text; m.textContent = text;
      if (text) erste ||= f;
    }
    if (erste) { erste.scrollIntoView({ block: 'center', behavior: 'smooth' }); erste.querySelector('input, textarea')?.focus({ preventScroll: true }); }
    return !erste;
  }

  function abschnitt(s, fokus = true) {
    const vorher = stand.weg.indexOf(s.id);
    stand.weg = vorher >= 0 ? stand.weg.slice(0, vorher + 1) : [...stand.weg, s.id];
    merken();
    const meldung = el('div', { class: 'umf-meldung', role: 'alert', hidden: true });
    const weiter = el('button', { type: 'submit', class: 'umf-knopf' });
    const beschriften = () => { weiter.textContent = danach(s) ? 'Weiter' : 'Absenden'; const da = stand.weg.length - 1; balken.style.width = `${Math.round((da / (da + rest(s))) * 100)}%`; };
    const balken = el('i');
    const formular = el('form', { class: 'umf-karte', novalidate: '', oninput: () => queueMicrotask(beschriften), onchange: () => queueMicrotask(beschriften), onsubmit: async (e) => {
      e.preventDefault();
      if (weiter.disabled || !pruefen(s)) return;
      const n = danach(s);
      if (n) { offen = true; abschnitt(n); sichern(); return; }
      weiter.disabled = true; meldung.hidden = true;
      try { await absenden(); } catch (f) {
        if (f.status === 401) { stand.zugang = null; merken(); return passwort('Bitte geben Sie das Passwort noch einmal ein. Ihre Antworten sind noch da.'); }
        meldung.textContent = f.status ? f.message : 'Die Verbindung ist unterbrochen. Ihre Antworten sind noch da, bitte versuchen Sie es gleich noch einmal.';
        meldung.hidden = false;
      } finally { weiter.disabled = false; }
    } },
    (s.title || s.text) && el('div', { class: 'umf-kopf' }, s.title && el('h2', { tabindex: '-1' }, s.title), absaetze(s.text)),
    s.questions.map(frage), meldung,
    el('div', { class: 'umf-tasten' }, stand.weg.length > 1 && el('button', { type: 'button', class: 'umf-zurueck', onclick: () => { const z = umfrage.sections.find((x) => x.id === stand.weg.at(-2)); if (z) { stand.weg.pop(); abschnitt(z); } } }, 'Zurück'), weiter));
    beschriften();
    zeigen(vorschauHinweis(), el('div', { class: 'umf-balken', 'aria-hidden': 'true' }, balken), formular, el('div', { class: 'umf-falle', 'aria-hidden': 'true' }, el('label', {}, 'Bitte leer lassen', falle)));
    if (fokus) { window.scrollTo(0, 0); formular.querySelector('h2')?.focus({ preventScroll: true }); }
  }
  const vorschauHinweis = () => (vorschau ? el('p', { class: 'umf-vorschau' }, 'Vorschau: Antworten werden nicht gespeichert.') : null);

  async function absenden() {
    clearTimeout(uhr);
    if (!vorschau) {
      await kette;
      await reif();
      await holen('/antwort', paket(true), { signal: AbortSignal.timeout(25000) });
    }
    fertig = true; offen = false;
    if (!vorschau) try { sessionStorage.setItem(fach, JSON.stringify({ token: stand.token, fertig: true, answers: {}, weg: [], folge: {}, seq: 0 })); } catch { /* geht auch ohne */ }
    danke();
  }
  function danke() {
    const text = umfrage.thanks || 'Vielen Dank für Ihre Teilnahme!';
    const [erster, ...mehr] = text.split(/\n{2,}/);
    const m = /^(.{3,60}?[.!])\s+([\s\S]+)$/.exec(erster);
    zeigen(vorschauHinweis(), kasten(m ? m[1] : erster.length < 80 ? erster : 'Vielen Dank!', [m ? m[2] : erster.length < 80 ? '' : erster, ...mehr].filter(Boolean).join('\n\n')));
    window.scrollTo(0, 0);
    app.querySelector('h1').focus({ preventScroll: true });
  }

  function begruessung() {
    const los = () => abschnitt(umfrage.sections.find((s) => s.id === stand.weg.at(-1)) || umfrage.sections[0]);
    zeigen(vorschauHinweis(), el('div', { class: 'umf-karte' }, el('h1', { tabindex: '-1' }, umfrage.title), absaetze(umfrage.intro, 'umf-absatz'),
      el('p', { class: 'umf-hinweis' }, 'Ihre Antworten werden beim Ausfüllen laufend gespeichert, auch wenn Sie die Umfrage nicht beenden. Mehr dazu in der ', el('a', { href: app.dataset.datenschutz, target: '_blank', rel: 'noopener' }, 'Datenschutzerklärung'), '.'),
      el('div', { class: 'umf-tasten' }, el('button', { type: 'button', class: 'umf-knopf', onclick: los }, stand.weg.length ? 'Weiter ausfüllen' : 'Umfrage starten'))));
  }

  function passwort(hinweis) {
    const feld = el('input', { type: 'password', class: 'umf-text', autocomplete: 'off', maxlength: '100', 'aria-label': 'Passwort', required: '' });
    const fehler = el('p', { class: 'umf-fehler', role: 'alert', hidden: true });
    const taste = el('button', { type: 'submit', class: 'umf-knopf' }, 'Weiter');
    zeigen(el('form', { class: 'umf-karte', novalidate: '', onsubmit: async (e) => {
      e.preventDefault();
      if (!feld.value || taste.disabled) return feld.focus();
      taste.disabled = true; fehler.hidden = true;
      try { stand.zugang = (await holen('/passwort', { password: feld.value })).zugang; merken(); await laden(); } catch (f) { fehler.textContent = f.status ? f.message : 'Die Verbindung ist unterbrochen. Bitte versuchen Sie es noch einmal.'; fehler.hidden = false; feld.select(); } finally { taste.disabled = false; }
    } }, el('h1', {}, 'Diese Umfrage ist geschützt'), el('p', {}, hinweis || 'Bitte geben Sie das Passwort ein, das Sie mit dem Link bekommen haben.'), feld, fehler, el('div', { class: 'umf-tasten' }, taste)));
    feld.focus();
  }

  async function laden() {
    let u;
    const frageTeil = vorschau ? `?vorschau=${encodeURIComponent(vorschau)}` : stand.zugang ? `?zugang=${encodeURIComponent(stand.zugang)}` : '';
    try { u = await holen(frageTeil); } catch (e) {
      if (e.status === 404) return zeigen(kasten('Diese Umfrage gibt es nicht.', 'Bitte prüfen Sie, ob der Link vollständig ist.'));
      return zeigen(kasten('Die Umfrage ist gerade nicht erreichbar.', e.status ? e.message : 'Bitte prüfen Sie Ihre Verbindung.', el('div', { class: 'umf-tasten' }, el('button', { type: 'button', class: 'umf-knopf', onclick: laden }, 'Noch einmal versuchen'))));
    }
    if (u.title) document.title = `${u.title} | Bellat Data Solutions`;
    if (u.state === 'passwort') return passwort();
    if (u.state === 'geplant') return zeigen(kasten(u.title || 'Umfrage', `Diese Umfrage öffnet am ${new Date(u.opens_at).toLocaleString('de-DE', { dateStyle: 'long', timeStyle: 'short' })} Uhr.`));
    if (u.state === 'beendet') return zeigen(kasten('Diese Umfrage ist beendet.', 'Vielen Dank für Ihr Interesse.'));
    umfrage = u;
    if (stand.fertig) { fertig = true; return danke(); }
    // Stand passt nicht mehr, wenn der Abschnitt inzwischen gelöscht wurde
    stand.weg = stand.weg.filter((x) => u.sections.some((s) => s.id === x));
    begruessung();
  }
  laden();
})();
