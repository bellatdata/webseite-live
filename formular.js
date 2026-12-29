/* Kontaktformular der Platzhalterseite. Derselbe Ablauf wie in seite/assets/js/website.js: Änderungen immer an beiden Stellen. */
(() => {
  // Ohne JavaScript bleibt das Formular unsichtbar, dann gibt es die E-Mail-Adresse
  const formular = document.querySelector('.formular');
  const danke = document.querySelector('.danke');
  const meldung = formular.querySelector('.meldung');
  const taste = formular.querySelector('button[type="submit"]');
  // Die lokale Vorschau spricht mit der lokal gestarteten Verwaltung, nie mit der echten
  const lokal = ['localhost', '127.0.0.1'].includes(location.hostname);
  const ziel = lokal ? 'http://localhost:3020/api/public/inquiries' : formular.dataset.ziel;
  const start = performance.now();
  formular.hidden = false;
  const zeigen = (text, angaben) => {
    const link = document.createElement('a');
    link.textContent = 'Als E-Mail senden';
    link.href = `mailto:${formular.dataset.email}?subject=${encodeURIComponent('Projektanfrage')}&body=${encodeURIComponent(`${angaben.message}\n\n${angaben.name}\n${angaben.phone}`.trim().slice(0, 1500))}`;
    meldung.replaceChildren(`${text} Ihre Nachricht steht noch im Formular. `, link);
    meldung.hidden = false;
  };
  formular.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (taste.disabled) return;
    const angaben = Object.fromEntries(new FormData(formular));
    taste.disabled = true;
    meldung.hidden = true;
    try {
      // Die Verwaltung hält sehr schnelles Absenden für ein Programm
      const rest = 3000 - (performance.now() - start);
      if (rest > 0) await new Promise((r) => setTimeout(r, rest));
      const antwort = await fetch(ziel, {
        method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(25000),
        body: JSON.stringify({ ...angaben, elapsed: Math.round(performance.now() - start) }),
      });
      if (antwort.ok) {
        formular.hidden = true;
        formular.reset();
        danke.hidden = false;
        danke.focus();
        return;
      }
      const fehler = await antwort.json().catch(() => ({}));
      zeigen(fehler.error || 'Die Anfrage konnte nicht gesendet werden.', angaben);
    } catch {
      zeigen('Die Anfrage konnte gerade nicht gesendet werden.', angaben);
    } finally { taste.disabled = false; }
  });
})();
