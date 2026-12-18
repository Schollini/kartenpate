// Willkommen: kurze Einführung beim ersten Öffnen, zum Schluss der Gemini-Schlüssel (ohne ihn erkennt die App nichts).
import * as AI from './ai.js';
import { icon } from './icons.js';
import { esc } from './ui.js';

const DONE_KEY = 'karten.welcomed';
const ls = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* egal */ } },
};
export const welcomed = () => !!ls.get(DONE_KEY);

const badge = (g, ic) => `<span class="gbadge gb-${g}">${ic}</span>`;

// Kleine gezeichnete Ausschnitte der App, damit man weiß, wonach man suchen muss
const art = {
  hello: `<div class="w-art w-hello"><img src="icons/icon-192.png?v=cultor" alt=""><div class="w-games">${badge('pokemon', icon.gamePokemon)}${badge('onepiece', icon.gameOnepiece)}${badge('yugioh', icon.gameYugioh)}</div></div>`,
  scan: `<div class="w-art"><div class="w-actions"><span class="w-sa main">${icon.scan}<b>Karte scannen</b></span><span class="w-sa">${icon.stack}<b>Stapel</b></span><span class="w-sa">${icon.search}<b>Suchen</b></span></div>
    <div class="w-steps"><span>${icon.scan}Foto</span>${icon.chevron}<span>${icon.sparkle}KI liest</span>${icon.chevron}<span>${icon.tag}Preis</span></div></div>`,
  collection: `<div class="w-art"><div class="w-views">
      <span class="on">${icon.cards}Karten</span><span>${icon.viewSets}Sets</span><span>${icon.album}Alben</span><span>${icon.chart}Kurse</span><span>${icon.heart}Wünsche</span></div>
    <div class="w-tools"><span class="w-search">${icon.search}Suchen</span><span class="w-tbtn">${icon.sort}Sortieren</span><span class="w-tbtn">${icon.filter}Filter</span></div></div>`,
  prices: `<div class="w-art w-prices"><div class="w-price"><small>Trendpreis auf Cardmarket</small><b>89,90 €</b><span class="up">▲ 4,1 % seit gestern</span></div>
    <div class="w-chips"><span>${icon.chart}Kurse wie bei Aktien</span><span>${icon.heart}Wunschliste mit Zielpreis</span></div></div>`,
  profile: `<div class="w-art w-profile">
      <div class="w-phone-top"><span>Profil</span><span class="w-gear w-hl">${icon.gear}<i>Einstellungen</i></span></div>
      <div class="w-tabbar"><span>${icon.scan}Scannen</span><span>${icon.cards}Sammlung</span><span class="w-hl">${icon.user}Profil</span></div></div>`,
};

const STEPS = [
  { id: 'hello', title: 'Willkommen bei Cultor\u00a0TCG', text: 'Scann deine Sammelkarten, sieh sofort, was sie wert sind, und behalte deine Sammlung im Blick. Für Pokémon, One Piece und Yu-Gi-Oh!.', extra: 'name' },
  { id: 'scan', title: 'Karte fotografieren', text: 'Auf der Startseite tippst du auf <b>Karte scannen</b>. Die KI liest Name und Nummer, die App sucht die Karte und ihren Preis und legt sie in deine Sammlung. Mit <b>Stapel</b> scannst du viele Karten hintereinander, auch mehrere zusammen auf einem Foto, mit <b>Suchen</b> trägst du eine ohne Foto ein. Booster, Displays und andere versiegelte Produkte sammelst du unter <b>Sammlung → Sealed</b>.' },
  { id: 'collection', title: 'Deine Sammlung', text: 'Unter <b>Sammlung</b> liegen alle Karten, getrennt nach Spiel. Oben wechselst du zwischen Karten, Sets, Alben, Kursen und Wünschen. Mit <b>Sortieren</b> und <b>Filter</b> findest du schnell, was du suchst. Auf jeder Karte trägst du Anzahl, Zustand und Kaufpreis ein.' },
  { id: 'prices', title: 'Preise und Kurse', text: 'Die Preise kommen aus dem Cardmarket-Preisführer, bei One Piece und Yu-Gi-Oh! vom US-Markt, umgerechnet in Euro. Unter <b>Kurse</b> siehst du wie bei Aktien, was gestiegen oder gefallen ist. Karten, die du noch suchst, setzt du auf die <b>Wunschliste</b>.' },
  { id: 'profile', title: 'Profil und Einstellungen', text: 'Unten rechts kommst du zu deinem <b>Profil</b> mit Name, Profilbild und Vitrine für deine Lieblingskarten. Dort oben rechts öffnet das <b>Zahnrad</b> die Einstellungen: Gemini-Schlüssel, Darstellung und <b>Sicherung</b>. Sichere ab und zu, denn deine Karten liegen nur auf diesem Gerät.' },
  { id: 'key', title: 'Gemini-Schlüssel einrichten' },
];

let dlg = null;

export function showWelcome({ onDone, start = 0 } = {}) {
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.className = 'welcome';
    dlg.setAttribute('aria-label', 'Willkommen');
    document.body.append(dlg);
    // Escape soll die Einführung nicht einfach wegklicken, bevor der Schlüssel da ist
    dlg.addEventListener('cancel', (e) => e.preventDefault());
  }
  let i = start;
  let name = '';
  try { name = JSON.parse(localStorage.getItem('karten.profile') || '{}').name || ''; } catch { /* leer */ }
  const flora = AI.pflanzpateKey();

  const finish = () => {
    ls.set(DONE_KEY, new Date().toISOString());
    if (name.trim()) {
      try {
        const p = JSON.parse(localStorage.getItem('karten.profile') || '{}') || {};
        if (!p.name) localStorage.setItem('karten.profile', JSON.stringify({ ...p, name: name.trim() }));
      } catch { /* egal */ }
    }
    dlg.close();
    onDone?.();
  };

  const keyStep = () => {
    if (AI.hasKey()) {
      return `<div class="w-art"><div class="w-ok">${icon.check}</div></div>
        <h2 class="w-title">Alles bereit</h2>
        <p class="w-text">Dein Gemini-Schlüssel ist eingetragen. Du kannst sofort loslegen und deine erste Karte scannen.</p>`;
    }
    return `<div class="w-must">${icon.key}<span>Wichtig: ohne diesen Schritt geht es nicht</span></div>
      <h2 class="w-title">Gemini-Schlüssel einrichten</h2>
      <p class="w-text">Zum Erkennen der Karten nutzt die App Google Gemini. Dafür brauchst du einen eigenen, <b>kostenlosen</b> Schlüssel. Er bleibt nur auf diesem Gerät.</p>
      ${flora ? '<button class="btn ghost block" type="button" data-flora>Schlüssel von Cultor Flora übernehmen</button><p class="w-or">oder neu erstellen:</p>' : ''}
      <ol class="w-howto">
        <li>Öffne <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> und melde dich mit deinem Google-Konto an.</li>
        <li>Tipp auf <b>API-Schlüssel erstellen</b> und kopier ihn.</li>
        <li>Füg ihn hier ein:</li>
      </ol>
      <label class="field"><span class="visually-hidden">Schlüssel</span>
        <input name="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="AIza…"></label>
      <p class="form-error" data-err></p>`;
  };

  const draw = () => {
    const step = STEPS[i];
    const last = i === STEPS.length - 1;
    const hasKey = AI.hasKey();
    dlg.innerHTML = `<form class="w-form" method="dialog" novalidate>
      <div class="w-top">
        <div class="w-dots" aria-hidden="true">${STEPS.map((_, k) => `<i class="${k === i ? 'on' : k < i ? 'done' : ''}"></i>`).join('')}</div>
        ${last ? '' : '<button class="link-btn quiet" type="button" data-skip>Überspringen</button>'}
      </div>
      <div class="w-body" data-step="${step.id}" tabindex="-1" autofocus>
        ${step.id === 'key' ? keyStep() : `${art[step.id]}
          <h2 class="w-title">${esc(step.title)}</h2>
          <p class="w-text">${step.text}</p>
          ${step.extra === 'name' ? `<label class="field w-name"><span>Wie heißt du? <small>(freiwillig, für die Begrüßung)</small></span><input name="name" value="${esc(name)}" placeholder="Name" autocomplete="nickname" maxlength="40"></label>` : ''}`}
      </div>
      <div class="w-nav">
        ${i > 0 ? `<button class="btn outline" type="button" data-back aria-label="Zurück">${icon.back}</button>` : ''}
        ${last
          ? (hasKey ? `<button class="btn primary w-next" type="button" data-done>Los geht’s</button>` : `<button class="btn primary w-next" type="submit" data-save>Prüfen und speichern</button>`)
          : `<button class="btn primary w-next" type="button" data-next>${i === 0 ? 'Kurze Tour starten' : 'Weiter'}</button>`}
      </div>
      ${last && !hasKey ? '<button class="link-btn quiet w-later" type="button" data-later>Später einrichten</button>' : ''}
      <p class="visually-hidden" aria-live="polite">Schritt ${i + 1} von ${STEPS.length}: ${esc(step.title)}</p>
    </form>`;
    const form = dlg.querySelector('form');
    const nameInput = form.querySelector('input[name="name"]');
    nameInput?.addEventListener('input', () => { name = nameInput.value; });
    const err = form.querySelector('[data-err]');
    const save = async (rawKey) => {
      const btn = form.querySelector('[data-save]');
      const keyInput = form.querySelector('input[name="key"]');
      const key = AI.cleanKey(rawKey);
      if (key && keyInput) keyInput.value = key;
      err.textContent = '';
      if (!key) { err.textContent = 'Füg zuerst den Schlüssel ein.'; keyInput?.focus(); return; }
      if (btn) { btn.disabled = true; btn.textContent = 'Wird geprüft …'; }
      try {
        const verified = await AI.testKey(key, {
          onStatus: (n, max) => { if (btn) btn.textContent = `Wird aktiviert … (${n}/${max})`; },
        });
        AI.setKey(verified);
        draw();
      } catch (ex) {
        err.textContent = /ungültig/.test(ex.message) ? 'Dieser Schlüssel ist ungültig. Kopier ihn noch einmal vollständig aus AI Studio.' : ex.message;
        if (btn) { btn.disabled = false; btn.textContent = 'Prüfen und speichern'; }
      }
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); if (last && !AI.hasKey()) save(form.querySelector('input[name="key"]')?.value.trim()); });
    form.addEventListener('click', (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.matches('[data-next]')) { i += 1; draw(); }
      else if (t.matches('[data-back]')) { i -= 1; draw(); }
      else if (t.matches('[data-skip]')) { i = STEPS.length - 1; draw(); }
      else if (t.matches('[data-done]')) finish();
      else if (t.matches('[data-flora]')) save(flora);
      else if (t.matches('[data-later]')) {
        if (t.dataset.sure) { finish(); return; }
        t.dataset.sure = '1';
        t.textContent = 'Wirklich später? Dann erkennt die App noch keine Karten. Nochmal tippen zum Fortfahren.';
        t.classList.add('warn');
      }
    });
    dlg.querySelector('.w-body').focus?.();
  };

  // Wischen nach links oder rechts blättert
  let sx = null;
  dlg.ontouchstart = (e) => { if (!e.target.closest('input, a')) sx = e.touches[0].clientX; };
  dlg.ontouchend = (e) => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx;
    sx = null;
    if (Math.abs(dx) < 60) return;
    if (dx < 0 && i < STEPS.length - 1) { i += 1; draw(); }
    else if (dx > 0 && i > 0) { i -= 1; draw(); }
  };

  draw();
  if (!dlg.open) dlg.showModal();
}
