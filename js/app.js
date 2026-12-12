// Kartenpate: Pokémon-Karten scannen, Preise sehen, Sammlung verwalten.
import * as DB from './db.js';
import * as AI from './ai.js';
import * as TCG from './tcg.js';
import * as Img from './images.js';
import * as Backup from './backup.js';
import { icon } from './icons.js';
import { esc, fmtMoney, fmtDate, todayISO, toast, openSheet, closeSheet, confirmDialog, viewImage } from './ui.js';

export const APP_VERSION = '1.2.0';

const app = document.getElementById('app');
const tabbar = document.getElementById('tabbar');
const camInput = document.getElementById('cam-input');
const pickInput = document.getElementById('pick-input');
const importInput = document.getElementById('import-input');

// ---------- Einstellungen

const ls = {
  get(k, fallback = '') { try { return localStorage.getItem(k) ?? fallback; } catch { return fallback; } },
  set(k, v) { try { if (v === null || v === undefined || v === '') localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* voll */ } },
};
const prefs = {
  // Zuletzt bei der Suche gewählte Sprache. Beim Scannen erkennt die KI die Sprache selbst.
  get lang() { return ls.get('karten.lang', 'de') || 'de'; },
  set lang(v) { ls.set('karten.lang', v); },
  get hideValue() { return ls.get('karten.hideValue', '') === '1'; },
  set hideValue(v) { ls.set('karten.hideValue', v ? '1' : ''); },
  get sort() { return ls.get('karten.sort', 'new') || 'new'; },
  set sort(v) { ls.set('karten.sort', v); },
  get theme() { return ls.get('karten.theme', ''); },
  set theme(v) { ls.set('karten.theme', v); applyTheme(); },
  get pricesAt() { return ls.get('karten.pricesAt', ''); },
  set pricesAt(v) { ls.set('karten.pricesAt', v); },
  get profile() { try { return JSON.parse(ls.get('karten.profile', '{}')) || {}; } catch { return {}; } },
  set profile(v) { ls.set('karten.profile', JSON.stringify(v || {})); },
};

function applyTheme() {
  const t = prefs.theme;
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}

// ---------- Karten im Speicher

let cards = [];
async function loadCards() { cards = await DB.allCards(); return cards; }
const byId = (id) => cards.find((c) => c.id === id);
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

const urls = new Map();
function blobUrl(card, kind) {
  const b = card?.[kind];
  if (!(b instanceof Blob)) return '';
  const key = `${card.id}:${kind}:${b.size}`;
  if (!urls.has(key)) urls.set(key, URL.createObjectURL(b));
  return urls.get(key);
}
function dropUrls(id) {
  for (const [k, u] of urls) if (k.startsWith(`${id}:`)) { URL.revokeObjectURL(u); urls.delete(k); }
}
const thumbSrc = (c) => blobUrl(c, 'thumb') || TCG.imageUrl(c.image, 'low');
const photoSrc = (c) => blobUrl(c, 'photo') || TCG.imageUrl(c.image, 'high');

function cardImg(src, alt = '', extra = '') {
  return src
    ? `<img class="card-img" src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async" ${extra}>`
    : `<div class="card-img ph" ${alt ? `role="img" aria-label="${esc(alt)}"` : 'aria-hidden="true"'}>${icon.card}</div>`;
}
// Fehlt ein Katalogbild, Platzhalter zeigen
document.addEventListener('error', (e) => {
  const el = e.target;
  if (el instanceof HTMLImageElement && el.classList.contains('card-img')) {
    const ph = document.createElement('div');
    ph.className = 'card-img ph';
    ph.setAttribute('aria-hidden', 'true');
    ph.innerHTML = icon.card;
    el.replaceWith(ph);
  }
}, true);

const value = (c) => (c?.price?.currency === 'EUR' ? c.price.value : null);
const totalValue = (list) => list.reduce((sum, c) => sum + (value(c) || 0), 0);
const numberLabel = (c) => (c.localId ? (c.setTotal ? `${c.localId}/${c.setTotal}` : c.localId) : [c.ai?.number, c.ai?.total].filter(Boolean).join('/'));
const priceShort = (c) => (c.price ? `<b>${esc(fmtMoney(c.price.value, c.price.currency))}</b>` : 'Kein Preis');
const plural = (n, one, many) => `${n.toLocaleString('de-DE')} ${n === 1 ? one : many}`;
// Sprache der Karte selbst (von der KI erkannt), nicht die Sprache der Datenbank-Abfrage
const langOf = (c) => c.language || c.ai?.language || c.lang || '';
const langName = (l) => TCG.LANG_NAMES[l] || '';

// Gesamtwert, auf Wunsch ausgeblendet
const HIDDEN = '•••';
const totalText = (list, { round = false } = {}) => {
  if (prefs.hideValue) return `${HIDDEN} €`;
  const t = fmtMoney(totalValue(list));
  return round ? t.replace(/,\d\d(?=\s)/, '') : t;
};
function valueToggle(list) {
  const hidden = prefs.hideValue;
  return `<button class="value-btn" type="button" data-act="toggle-value" aria-pressed="${hidden}" aria-label="${hidden ? 'Gesamtwert ist ausgeblendet. Anzeigen' : `Gesamtwert ${esc(totalText(list))}. Ausblenden`}">
    <span>${esc(totalText(list))}</span>${hidden ? icon.eyeOff : icon.eye}</button>`;
}

function tile(c) {
  return `<a class="tile" href="#/karte/${esc(c.id)}">${cardImg(thumbSrc(c))}
    <span class="tile-name">${esc(c.name || 'Unbekannte Karte')}</span>
    <span class="tile-price">${priceShort(c)}</span></a>`;
}

// Preis zur gewählten Variante berechnen und in den Verlauf schreiben
function applyPrice(card, { resetHistory = false } = {}) {
  card.price = TCG.priceFor(card.pricing, card.variantsDetailed, card.variant);
  card.priceAt = new Date().toISOString();
  if (resetHistory) card.history = [];
  if (!card.price) return card;
  const h = (card.history ||= []);
  const d = todayISO();
  const last = h[h.length - 1];
  if (last && last.d === d) Object.assign(last, { v: card.price.value, c: card.price.currency });
  else h.push({ d, v: card.price.value, c: card.price.currency });
  if (h.length > 180) h.splice(0, h.length - 180);
  return card;
}

// ---------- Navigation

let routeKey = '';
let navCount = 0;
function parseRoute() {
  const [page = '', arg = ''] = location.hash.replace(/^#\/?/, '').split('/');
  return { page: decodeURIComponent(page), arg: decodeURIComponent(arg) };
}
window.addEventListener('hashchange', () => { navCount += 1; render(); });

function renderTabbar(page) {
  const tabs = [
    { href: '#/', label: 'Scannen', ic: icon.scan, on: page === '' },
    { href: '#/sammlung', label: 'Sammlung', ic: icon.cards, on: page === 'sammlung' || page === 'karte' },
    { href: '#/profil', label: 'Profil', ic: icon.user, on: ['profil', 'einstellungen', 'vitrine'].includes(page) },
  ];
  tabbar.innerHTML = tabs.map((t) => `<a href="${t.href}" ${t.on ? 'aria-current="page"' : ''}>${t.ic}<span>${t.label}</span></a>`).join('');
}

function render() {
  const { page, arg } = parseRoute();
  const key = `${page}/${arg}`;
  const changed = key !== routeKey;
  routeKey = key;
  document.body.classList.toggle('no-tabbar', page === 'scan');
  renderTabbar(page);
  let html;
  if (page === 'sammlung') html = viewCollection();
  else if (page === 'karte') html = viewCard(arg);
  else if (page === 'profil') html = viewProfile();
  else if (page === 'einstellungen') html = viewSettings();
  else if (page === 'vitrine') html = viewShowcaseEdit();
  else if (page === 'scan') html = viewScan();
  else html = viewStart();
  if (html === null) return; // Ansicht hat umgeleitet
  app.innerHTML = html;
  afterRender(page);
  if (changed) window.scrollTo(0, 0);
}

function goBack(fallback) {
  if (navCount > 0) history.back();
  else location.hash = fallback;
}

// ---------- Startseite

function viewStart() {
  document.title = 'Kartenpate';
  const date = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  const recent = cards.slice(0, 12);
  return `
    <header class="page-hero"><div>
      <p class="eyebrow">${esc(date)}</p>
      <h1 class="display">Scannen</h1>
      <p class="hero-sub">${cards.length ? `${plural(cards.length, 'Karte', 'Karten')} in deiner Sammlung` : 'Fotografier eine Karte, den Rest macht die App.'}</p>
    </div></header>

    <button class="scan-slot" type="button" data-act="camera">
      <span class="scan-plus">${icon.plus}</span>
      <span class="scan-label">Karte scannen</span>
      <span class="scan-hint">Karte flach hinlegen, die Nummer unten gut lesbar</span>
    </button>
    <div class="scan-alt">
      <button class="link-btn" type="button" data-act="pick">${icon.image}Foto auswählen</button>
      <button class="link-btn" type="button" data-act="search-new">${icon.search}Ohne Foto suchen</button>
    </div>

    ${AI.hasKey() ? '' : `<div class="notice">${icon.key}<div><p>Zum Erkennen brauchst du einen kostenlosen Gemini-Schlüssel, so wie bei Pflanzpate.</p>
      <button class="link-btn" type="button" data-act="key">Jetzt einrichten</button></div></div>`}

    ${recent.length ? `<h2 class="sub-title">Zuletzt gescannt <a href="#/sammlung">Alle</a></h2>
      <div class="recent-row">${recent.map(tile).join('')}</div>` : ''}`;
}

// ---------- Scannen

let scan = null;

function startScan(file) {
  if (!file) return;
  if (!AI.hasKey()) {
    openKeySheet(() => startScan(file));
    return;
  }
  if (scan?.photoUrl) URL.revokeObjectURL(scan.photoUrl);
  const token = Symbol('scan');
  scan = { token, file, status: 'reading', photoUrl: URL.createObjectURL(file), ai: null, candidates: [], savedId: null };
  if (location.hash !== '#/scan') location.hash = '#/scan';
  else render();
  runScan(token);
}

const alive = (token) => scan && scan.token === token;

async function runScan(token) {
  try {
    if (!scan.aiBlob) scan.aiBlob = await Img.prepareForAi(scan.file);
    if (!alive(token)) return;
    if (!scan.ai) {
      const { card: ai } = await AI.identifyCard(scan.aiBlob);
      if (!alive(token)) return;
      scan.ai = ai;
      if (!ai.isCard) { scan.status = 'notcard'; render(); return; }
      const { full, thumb } = await Img.processPhoto(scan.aiBlob, Img.boxToCrop(ai.box));
      if (!alive(token)) return;
      scan.photo = full;
      scan.thumb = thumb;
      URL.revokeObjectURL(scan.photoUrl);
      scan.photoUrl = URL.createObjectURL(full);
    }
    scan.status = 'matching';
    render();
    const { best, candidates } = await TCG.findCard(scan.ai, prefs.lang);
    if (!alive(token)) return;
    scan.candidates = candidates;
    if (best) await saveScan(best);
    else scan.status = candidates.length ? 'choose' : 'nomatch';
  } catch (ex) {
    if (!alive(token)) return;
    console.error(ex);
    scan.status = 'error';
    scan.error = ex.message || 'Unbekannter Fehler';
  }
  if (alive(token) && parseRoute().page === 'scan') render();
}

// Erkannte (oder ausgewählte) Karte speichern. Beim Korrigieren wird dieselbe Karte überschrieben.
async function saveScan(detail) {
  const existing = scan.savedId ? byId(scan.savedId) : null;
  const card = existing || {
    id: uuid(),
    createdAt: new Date().toISOString(),
    photo: scan.photo || null,
    thumb: scan.thumb || null,
  };
  card.ai = scan.ai ? { name: scan.ai.name, nameEn: scan.ai.nameEn, number: scan.ai.number, total: scan.ai.total, setCode: scan.ai.setCode, language: scan.ai.language } : null;
  card.nameEn = scan.ai?.nameEn || card.nameEn || '';
  // Die Sprache, die die KI auf der Karte erkannt hat, wird mit der Karte gespeichert
  const aiLang = TCG.LANGS.includes(scan.ai?.language) ? scan.ai.language : '';
  card.language = aiLang || card.language || detail?.lang || '';
  // Gefunden auf Englisch, die Karte ist aber z. B. deutsch: Namen und Set in ihrer Sprache holen
  if (detail && aiLang && detail.lang !== aiLang) {
    const own = await TCG.loadCard(detail.id, aiLang).catch(() => null);
    if (own) detail = own;
  }
  if (detail) {
    Object.assign(card, TCG.cardFields(detail));
    card.variant = TCG.defaultVariant(detail, scan.ai?.finish);
    applyPrice(card, { resetHistory: true });
    card.matched = true;
  } else {
    Object.assign(card, {
      tcgId: '', name: scan.ai?.name || 'Unbekannte Karte', setName: scan.ai?.setName || '', localId: '', setTotal: 0,
      image: '', pricing: null, variantsDetailed: [], variants: {}, variant: 'normal', price: null, history: [], matched: false,
    });
  }
  await DB.putCard(card);
  await loadCards();
  scan.savedId = card.id;
  scan.status = 'done';
}

function viewScan() {
  if (!scan) { location.replace('#/'); return null; }
  document.title = 'Scannen · Kartenpate';
  const s = scan;
  const top = `<div class="top-bar"><button class="glass-btn" type="button" data-act="scan-close" aria-label="Schließen">${icon.close}</button></div>`;
  const read = s.ai ? [s.ai.name, [s.ai.number, s.ai.total].filter(Boolean).join('/')].filter(Boolean).join(' · ') : '';

  if (s.status === 'reading' || s.status === 'matching') {
    const reading = s.status === 'reading';
    return `${top}
      <div class="scan-stage working">${cardImg(s.photoUrl, 'Dein Foto')}</div>
      <div class="scan-status">
        <h1>${reading ? 'Karte wird erkannt …' : 'Preis wird gesucht …'}</h1>
        ${reading ? '' : `<p>${esc(read)}</p>`}
      </div>
      <ol class="steps">
        <li class="${reading ? 'active' : 'done'}"><span class="dot">${reading ? '' : icon.check}</span>Name und Nummer lesen</li>
        <li class="${reading ? '' : 'active'}"><span class="dot"></span>Karte und Preis finden</li>
      </ol>`;
  }

  if (s.status === 'done') {
    const c = byId(s.savedId);
    if (!c) { scan = null; location.replace('#/'); return null; }
    return `${top}
      ${c.matched ? `<div class="compare">
        <figure>${cardImg(s.photoUrl, 'Dein Foto')}<figcaption>Dein Foto</figcaption></figure>
        <figure>${cardImg(TCG.imageUrl(c.image, 'low'), 'Katalogbild')}<figcaption>Im Katalog</figcaption></figure>
      </div>` : `<div class="scan-stage">${cardImg(s.photoUrl, 'Dein Foto')}</div>`}
      <div class="result-head"><div>
        <h1>${esc(c.name)}</h1>
        <p class="set-line">${esc([c.setName, numberLabel(c), c.rarity].filter(Boolean).join(' · '))}</p>
        ${langOf(c) ? `<p class="set-line">Sprache: ${esc(langName(langOf(c)))} <button class="link-btn inline" type="button" data-act="set-language" data-id="${esc(c.id)}">Ändern</button></p>` : ''}
        <span class="saved-chip">${icon.check}In der Sammlung gespeichert</span>
      </div></div>
      ${priceBlock(c)}
      ${variantPills(c, 'scan-variant')}
      <div class="btn-col">
        <button class="btn primary block" type="button" data-act="camera">${icon.scan}Nächste Karte scannen</button>
        <div class="btn-row">
          <a class="btn outline" href="#/karte/${esc(c.id)}">Karte ansehen</a>
          <button class="btn outline" type="button" data-act="scan-wrong">Falsche Karte?</button>
        </div>
        <button class="link-btn danger" type="button" data-act="scan-remove">Doch nicht speichern</button>
      </div>`;
  }

  if (s.status === 'choose') {
    return `${top}
      <div class="scan-status"><h1>Welche ist es?</h1>
        <p>${read ? `Gelesen: ${esc(read)}. ` : ''}Mehrere Karten passen, tipp auf die richtige.</p></div>
      <div class="choice-grid">${s.candidates.slice(0, 12).map((d) => choiceBtn(d, 'scan-pick')).join('')}</div>
      <div class="btn-col choice-more">
        <button class="btn outline block" type="button" data-act="scan-search">${icon.search}Nicht dabei? Selbst suchen</button>
        <button class="link-btn quiet" type="button" data-act="scan-plain">Ohne Preis speichern</button>
      </div>`;
  }

  // notcard, nomatch, error
  const texts = {
    notcard: ['Keine Karte erkannt', s.ai?.problem || 'Auf dem Foto war keine Pokémon-Karte zu erkennen. Leg die Karte flach hin und fotografier sie von oben.'],
    nomatch: ['Karte nicht gefunden', `${read ? `Gelesen: ${read}. ` : ''}${s.ai?.problem ? `${s.ai.problem} ` : ''}In der Kartendatenbank gibt es dazu keinen Treffer. Such sie selbst oder fotografier sie noch einmal.`],
    error: ['Das hat nicht geklappt', s.error || ''],
  }[s.status] || ['Das hat nicht geklappt', ''];
  return `${top}
    <div class="scan-stage">${cardImg(s.photoUrl, 'Dein Foto')}</div>
    <div class="scan-status"><h1>${esc(texts[0])}</h1><p>${esc(texts[1])}</p></div>
    <div class="btn-col">
      ${s.status === 'error' ? `<button class="btn primary block" type="button" data-act="scan-retry">${icon.refresh}Nochmal versuchen</button>` : ''}
      <button class="btn ${s.status === 'error' ? 'outline' : 'primary'} block" type="button" data-act="camera">${icon.scan}Neues Foto</button>
      <button class="btn outline block" type="button" data-act="scan-search">${icon.search}Karte suchen</button>
      ${s.ai?.isCard && s.status !== 'notcard' ? '<button class="link-btn quiet" type="button" data-act="scan-plain">Ohne Preis speichern</button>' : ''}
    </div>`;
}

function choiceBtn(d, act) {
  const set = d.set?.name || d.setName || '';
  const total = d.set?.cardCount?.official;
  const num = total ? `${d.localId}/${total}` : d.localId;
  return `<button class="choice" type="button" data-act="${act}" data-id="${esc(d.id)}" data-lang="${esc(d.lang || 'en')}">
    ${cardImg(TCG.imageUrl(d.image, 'low'), '')}
    <span><b>${esc(d.name)}</b>${esc([set, num].filter(Boolean).join(' · '))}</span></button>`;
}

// ---------- Preis anzeigen

function priceBlock(c) {
  const p = c.price;
  if (!p) {
    return `<div class="price-block"><p class="price-none">Kein Preis gefunden</p>
      <p class="price-source">${c.matched === false ? 'Die Karte ist keiner Karte im Katalog zugeordnet. Über „Andere Karte zuordnen“ kannst du sie selbst auswählen.' : 'Für diese Karte gibt es gerade keinen Preis auf Cardmarket oder TCGplayer.'}</p></div>`;
  }
  const cur = p.currency;
  const label = p.source === 'cardmarket' ? 'Trendpreis auf Cardmarket' : 'Marktpreis auf TCGplayer (USA)';
  const facts = p.source === 'cardmarket'
    ? [['Ab', p.low], ['Ø 7 Tage', p.avg7], ['Ø 30 Tage', p.avg30]]
    : [['Niedrig', p.low], ['Mittel', p.mid], ['Hoch', p.high]];
  const hist = (c.history || []).filter((h) => h.c === cur);
  let change = '';
  if (hist.length > 1) {
    const first = hist[0];
    const diff = p.value - first.v;
    if (Math.abs(diff) >= 0.01) {
      change = `<span class="price-change ${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '+' : '−'}${esc(fmtMoney(Math.abs(diff), cur))} seit ${esc(fmtDate(first.d, { day: 'numeric', month: 'numeric' }))}</span>`;
    }
  }
  const stand = fmtDate(p.updated || c.priceAt);
  return `<div class="price-block">
    <div class="price-main"><span class="price-big">${esc(fmtMoney(p.value, cur))}</span>${change}</div>
    <div class="price-label">${label}${c.variant && c.variant !== 'normal' ? ` · ${esc(TCG.VARIANT_NAMES[c.variant])}` : ''}</div>
    <dl class="price-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v ? esc(fmtMoney(v, cur)) : '–'}</dd></div>`).join('')}</dl>
    ${hist.length > 2 ? spark(hist.map((h) => h.v)) : ''}
    <p class="price-source">${stand ? `Stand ${esc(stand)} · ` : ''}${p.source === 'cardmarket' ? 'Cardmarket-Preisführer' : 'TCGplayer'}, über TCGdex</p>
  </div>`;
}

function spark(values) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(2)},${(28 - ((v - min) / span) * 26).toFixed(2)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none" role="img" aria-label="Preisverlauf, von ${esc(fmtMoney(values[0]))} auf ${esc(fmtMoney(values[values.length - 1]))}">
    <polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

function variantPills(c, act) {
  if (!c.matched) return '';
  const list = TCG.availableVariants(c);
  if (list.length < 2) return '';
  return `<div class="pills" role="group" aria-label="Ausführung"><span class="label">Ausführung</span>
    ${list.map((v) => `<button class="pill" type="button" data-act="${act}" data-v="${v}" aria-pressed="${c.variant === v}">${esc(TCG.VARIANT_NAMES[v])}</button>`).join('')}</div>`;
}

async function setVariant(id, v) {
  const c = byId(id);
  if (!c || c.variant === v) return;
  c.variant = v;
  applyPrice(c, { resetHistory: true });
  await DB.putCard(c);
  render();
}

// ---------- Sammlung

let query = '';

function sortCards(list, sort) {
  const out = [...list];
  if (sort === 'value') out.sort((a, b) => (value(b) ?? -1) - (value(a) ?? -1));
  else if (sort === 'name') out.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de'));
  else if (sort === 'set') out.sort((a, b) => (a.setName || 'ü').localeCompare(b.setName || 'ü', 'de') || (parseInt(a.localId, 10) || 0) - (parseInt(b.localId, 10) || 0));
  return out;
}

function filterCards(list, q) {
  const t = q.trim().toLowerCase();
  if (!t) return list;
  return list.filter((c) => [c.name, c.nameEn, c.setName, numberLabel(c), langName(langOf(c))].some((v) => String(v || '').toLowerCase().includes(t)));
}

function gridHtml() {
  const sort = prefs.sort;
  const list = sortCards(filterCards(cards, query), sort);
  if (!list.length) return `<p class="muted">Keine Karte passt zu „${esc(query)}“.</p>`;
  if (sort !== 'set') return `<div class="card-grid">${list.map(tile).join('')}</div>`;
  const groups = new Map();
  for (const c of list) {
    const k = c.setName || 'Ohne Set';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  return [...groups].map(([name, items]) => `<section class="set-group">
    <h2 class="sub-title">${esc(name)} <span class="count">${plural(items.length, 'Karte', 'Karten')}${prefs.hideValue ? '' : ` · ${esc(fmtMoney(totalValue(items)))}`}</span></h2>
    <div class="card-grid">${items.map(tile).join('')}</div></section>`).join('');
}

function viewCollection() {
  document.title = 'Sammlung · Kartenpate';
  const hero = `<header class="page-hero"><div>
      <h1 class="display">Sammlung</h1>
      <p class="hero-sub">${cards.length ? `${plural(cards.length, 'Karte', 'Karten')} · ${valueToggle(cards)}` : 'Hier landen deine gescannten Karten.'}</p>
    </div>
    ${cards.length ? `<div class="hero-actions"><button class="round-btn ${refreshing ? 'spin' : ''}" type="button" data-act="refresh" aria-label="Preise aktualisieren">${icon.refresh}</button></div>` : ''}
  </header>`;
  if (!cards.length) {
    return `${hero}<div class="empty"><div class="ghost-card">${icon.plus}</div>
      <h2>Noch keine Karten</h2><p>Scann deine erste Karte. Sie landet mit Foto und Preis direkt hier.</p>
      <button class="btn primary" type="button" data-act="camera">${icon.scan}Erste Karte scannen</button></div>`;
  }
  const sorts = [['new', 'Neueste'], ['value', 'Wert'], ['name', 'Name'], ['set', 'Set']];
  return `${hero}
    ${cards.length > 5 ? `<label class="search"><span class="visually-hidden">In der Sammlung suchen</span>${icon.search}<input id="coll-search" type="search" placeholder="Name, Set oder Nummer" value="${esc(query)}" autocomplete="off"></label>` : ''}
    <div class="utabs" role="group" aria-label="Sortieren">${sorts.map(([k, l]) => `<button type="button" data-act="sort" data-sort="${k}" aria-pressed="${prefs.sort === k}">${l}</button>`).join('')}</div>
    <div id="grid">${gridHtml()}</div>
    <p class="meta-line"><span>${prefs.pricesAt ? `Preise vom ${esc(fmtDate(prefs.pricesAt))}` : 'Preise vom Scan'}</span>
      <button class="link-btn" type="button" data-act="refresh" ${refreshing ? 'disabled' : ''}>${refreshing ? 'Wird aktualisiert …' : 'Jetzt aktualisieren'}</button></p>`;
}

// Alle Preise neu laden (höchstens 4 Anfragen gleichzeitig)
let refreshing = false;
async function refreshPrices({ silent = false } = {}) {
  if (refreshing) return;
  const list = cards.filter((c) => c.tcgId);
  if (!list.length) return;
  refreshing = true;
  if (!silent) render();
  let done = 0;
  let failed = 0;
  const queue = [...list];
  const worker = async () => {
    while (queue.length) {
      const c = queue.shift();
      try {
        const d = await TCG.loadCard(c.tcgId, c.lang || 'en', { fresh: true });
        if (d) {
          c.pricing = d.pricing || null;
          c.variantsDetailed = TCG.variantsInfo(d);
          applyPrice(c);
          await DB.putCard(c);
        }
      } catch { failed += 1; }
      done += 1;
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  refreshing = false;
  if (failed < done) prefs.pricesAt = new Date().toISOString();
  await loadCards();
  if (parseRoute().page !== 'scan') render();
  if (!silent) toast(failed ? `${done - failed} von ${done} Preisen aktualisiert. Der Rest kommt beim nächsten Mal.` : 'Alle Preise sind aktuell.');
}

// ---------- Kartenseite

let detailView = 'own';

function viewCard(id) {
  const c = byId(id);
  if (!c) {
    return `<div class="top-bar"><a class="glass-btn" href="#/sammlung" aria-label="Zurück">${icon.back}</a></div>
      <div class="empty"><h2>Karte nicht gefunden</h2><p>Vielleicht wurde sie gelöscht.</p></div>`;
  }
  document.title = `${c.name} · Kartenpate`;
  const own = blobUrl(c, 'photo');
  const cat = TCG.imageUrl(c.image, 'high');
  const showOwn = own && (detailView === 'own' || !cat);
  const src = showOwn ? own : (cat || own);
  const rows = [
    ['Set', esc(c.setName)],
    ['Nummer', esc(numberLabel(c))],
    ['Seltenheit', esc(c.rarity)],
    ['Sprache', `<button class="link-btn inline" type="button" data-act="set-language" data-id="${esc(c.id)}" aria-label="Sprache ändern, jetzt ${esc(langName(langOf(c)) || 'unbekannt')}">${esc(langName(langOf(c)) || 'Unbekannt')}${icon.edit}</button>`],
    ['Illustration', esc(c.illustrator)],
    ['Gescannt am', esc(fmtDate(c.createdAt))],
  ].filter(([, v]) => v);
  return `
    <div class="top-bar"><button class="glass-btn" type="button" data-act="back" aria-label="Zurück">${icon.back}</button></div>
    <div class="detail-photo">
      <button type="button" data-act="zoom" data-src="${esc(src)}" style="all:unset;display:block;cursor:zoom-in" aria-label="Bild groß ansehen">${cardImg(src, showOwn ? 'Dein Foto der Karte' : 'Katalogbild der Karte')}</button>
      ${own && cat ? `<div class="utabs" role="group" aria-label="Bild"><button type="button" data-act="view" data-view="own" aria-pressed="${showOwn}">Dein Foto</button><button type="button" data-act="view" data-view="cat" aria-pressed="${!showOwn}">Katalog</button></div>` : ''}
    </div>
    <h1 class="detail-title">${esc(c.name)}</h1>
    <p class="detail-sub">${esc([c.setName, numberLabel(c)].filter(Boolean).join(' · '))}</p>
    ${priceBlock(c)}
    ${variantPills(c, 'variant')}
    <h2 class="sub-title">Angaben</h2>
    <dl class="kv">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>
    <div class="btn-col">
      <button class="btn ${inShowcase(c.id) ? 'outline' : 'ghost'} block" type="button" data-act="sc-toggle" data-id="${esc(c.id)}">${icon.star}${inShowcase(c.id) ? 'Aus der Vitrine nehmen' : 'In die Vitrine stellen'}</button>
      ${c.tcgId ? `<button class="btn outline block" type="button" data-act="refresh-one">${icon.refresh}Preis aktualisieren</button>` : ''}
      <a class="btn outline block" href="${esc(TCG.cardmarketUrl(c))}" target="_blank" rel="noopener">${icon.external}Auf Cardmarket ansehen</a>
      <button class="btn outline block" type="button" data-act="reassign">${icon.edit}Andere Karte zuordnen</button>
      <button class="link-btn danger" type="button" data-act="delete">${icon.trash}Aus der Sammlung entfernen</button>
    </div>`;
}

async function refreshOne(id) {
  const c = byId(id);
  if (!c?.tcgId) return;
  try {
    const d = await TCG.loadCard(c.tcgId, c.lang || 'en', { fresh: true });
    if (!d) throw new Error('Die Karte gibt es in der Datenbank nicht mehr.');
    c.pricing = d.pricing || null;
    c.variantsDetailed = TCG.variantsInfo(d);
    applyPrice(c);
    await DB.putCard(c);
    render();
    toast(c.price ? `Aktueller Preis: ${fmtMoney(c.price.value, c.price.currency)}` : 'Gerade gibt es keinen Preis für diese Karte.');
  } catch (ex) {
    toast(ex.message);
  }
}

async function removeCard(id, { undo = true } = {}) {
  const c = byId(id);
  if (!c) return;
  await DB.deleteCard(id);
  await loadCards();
  if (undo) {
    toast('Karte entfernt', { label: 'Rückgängig', run: async () => { await DB.putCard(c); await loadCards(); render(); } }, 6000);
  } else {
    dropUrls(id);
  }
}

// ---------- Suche ohne Foto

function openSearchSheet({ title = 'Karte suchen', prefill = '', onPick }) {
  const langs = ['de', 'en', 'fr', 'it', 'es', 'ja'];
  openSheet(`
    <h2 class="sheet-title">${esc(title)}</h2>
    <p class="sheet-sub">Name, gern mit Nummer, z. B. „Glurak 4/102“.</p>
    <div class="two">
      <label class="field"><span class="visually-hidden">Name</span><input name="q" type="search" value="${esc(prefill)}" placeholder="Name und Nummer" autocomplete="off" enterkeyhint="search"></label>
      <label class="field"><span class="visually-hidden">Sprache</span><select name="lang">${langs.map((l) => `<option value="${l}" ${l === prefs.lang ? 'selected' : ''}>${TCG.LANG_NAMES[l]}</option>`).join('')}</select></label>
    </div>
    <button class="btn primary block" type="submit">${icon.search}Suchen</button>
    <p class="form-error" data-err></p>
    <div data-results></div>`, (form) => {
    const out = form.querySelector('[data-results]');
    const err = form.querySelector('[data-err]');
    let results = [];
    const run = async () => {
      const q = form.q.value.trim();
      if (!q) return;
      err.textContent = '';
      out.innerHTML = '<p class="muted">Suche …</p>';
      try {
        const lang = form.lang.value;
        const [list, names] = await Promise.all([TCG.searchCards(q, lang), TCG.setNames(lang)]);
        results = list;
        out.innerHTML = list.length
          ? `<p class="muted small">${plural(list.length, 'Treffer', 'Treffer')}</p><div class="choice-grid">${list.map((d) => choiceBtn({ ...d, setName: names.get(TCG.setIdOf(d.id)) || '' }, 'pick')).join('')}</div>`
          : '<p class="muted">Nichts gefunden. Probier den Namen ohne Zusatz oder eine andere Sprache.</p>';
      } catch (ex) {
        out.innerHTML = '';
        err.textContent = ex.message;
      }
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); form.q.blur(); run(); });
    form.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act="pick"]');
      if (!b) return;
      e.preventDefault();
      b.disabled = true;
      try {
        const d = await TCG.loadCard(b.dataset.id, b.dataset.lang);
        if (!d) throw new Error('Die Karte konnte nicht geladen werden.');
        closeSheet();
        await onPick(d);
      } catch (ex) {
        b.disabled = false;
        err.textContent = ex.message;
      }
    });
    if (prefill) run();
    else form.q.focus();
  });
}

async function addWithoutPhoto(d) {
  const card = { id: uuid(), createdAt: new Date().toISOString(), photo: null, thumb: null, ai: null, ...TCG.cardFields(d), language: d.lang || '', matched: true };
  card.variant = TCG.defaultVariant(d);
  applyPrice(card);
  await DB.putCard(card);
  await loadCards();
  location.hash = `#/karte/${card.id}`;
  toast('In der Sammlung gespeichert');
}

async function reassign(id, d) {
  const c = byId(id);
  if (!c) return;
  Object.assign(c, TCG.cardFields(d), { matched: true });
  c.variant = TCG.defaultVariant(d, c.variant);
  applyPrice(c, { resetHistory: true });
  await DB.putCard(c);
  await loadCards();
  render();
  toast('Karte neu zugeordnet');
}

// ---------- Profil und Einstellungen

// ---------- Vitrine (Lieblingskarten in eigener Reihenfolge)

const SHOWCASE_MAX = 12;
function showcaseIds() {
  const ids = Array.isArray(prefs.profile.showcase) ? prefs.profile.showcase : [];
  return ids.filter((id) => byId(id));
}
function setShowcase(ids) {
  prefs.profile = { ...prefs.profile, showcase: ids.slice(0, SHOWCASE_MAX) };
}
const inShowcase = (id) => showcaseIds().includes(id);

function showcaseTile(c, i) {
  return `<a class="tile sc-tile" href="#/karte/${esc(c.id)}"><span class="sc-rank" aria-hidden="true">${i + 1}</span>${cardImg(thumbSrc(c))}
    <span class="tile-name">${esc(c.name || 'Unbekannte Karte')}</span>
    <span class="tile-price">${priceShort(c)}</span></a>`;
}

function viewProfile() {
  document.title = 'Profil · Kartenpate';
  const p = prefs.profile;
  const name = p.name || '';
  const initial = name ? name.trim()[0].toUpperCase() : '';
  const first = cards.length ? cards[cards.length - 1].createdAt : '';
  const sets = new Set(cards.map((c) => c.setId || c.setName).filter(Boolean));
  const show = showcaseIds().map(byId);
  const [star, ...rest] = show;
  let showcase;
  if (!cards.length) {
    showcase = `<div class="empty sc-empty"><div class="ghost-card">${icon.star}</div>
      <p>Hier zeigst du später deine Lieblingskarten. Scann zuerst ein paar Karten.</p></div>`;
  } else if (!show.length) {
    showcase = `<div class="empty sc-empty"><div class="ghost-card">${icon.star}</div>
      <p>Such dir deine Lieblingskarten aus und bring sie in deine Reihenfolge.</p>
      <a class="btn primary" href="#/vitrine">${icon.plus}Vitrine einrichten</a></div>`;
  } else {
    showcase = `
      <a class="sc-star" href="#/karte/${esc(star.id)}">
        <span class="sc-star-img">${cardImg(photoSrc(star), '')}</span>
        <span class="sc-star-name">${esc(star.name)}</span>
        <span class="sc-star-meta">${esc([star.setName, numberLabel(star)].filter(Boolean).join(' · '))}${star.price ? ` · ${esc(fmtMoney(star.price.value, star.price.currency))}` : ''}</span>
      </a>
      ${rest.length ? `<div class="card-grid sc-grid">${rest.map((c, i) => showcaseTile(c, i + 1)).join('')}</div>` : ''}`;
  }
  return `
    <div class="top-bar profile-bar"><span></span>
      <a class="round-btn" href="#/einstellungen" aria-label="Einstellungen">${icon.gear}</a></div>
    <div class="profile-head">
      <button class="avatar" type="button" data-act="name" aria-label="Namen ändern">${initial ? esc(initial) : icon.user}</button>
      <h1>${esc(name || 'Dein Profil')}</h1>
      <p>${first ? `Sammelt seit ${esc(fmtDate(first, { month: 'long', year: 'numeric' }))}` : 'Noch keine Karten gescannt'}</p>
      ${name ? '' : '<button class="link-btn" type="button" data-act="name">Namen eintragen</button>'}
    </div>
    <div class="stats">
      <a class="stat" href="#/sammlung" data-act="open-collection" data-sort="new"><span class="n">${cards.length.toLocaleString('de-DE')}</span><span class="l">Karten</span></a>
      <button class="stat" type="button" data-act="toggle-value" aria-pressed="${prefs.hideValue}" aria-label="${prefs.hideValue ? 'Gesamtwert ist ausgeblendet. Anzeigen' : `Gesamtwert ${esc(totalText(cards))}. Ausblenden`}"><span class="n">${esc(totalText(cards, { round: true }))}</span><span class="l">Wert ${prefs.hideValue ? icon.eyeOff : icon.eye}</span></button>
      <a class="stat" href="#/sammlung" data-act="open-collection" data-sort="set"><span class="n">${sets.size}</span><span class="l">Sets</span></a>
    </div>
    <h2 class="sub-title">Meine Vitrine ${show.length ? '<a href="#/vitrine">Bearbeiten</a>' : ''}</h2>
    ${showcase}`;
}

function viewShowcaseEdit() {
  document.title = 'Vitrine bearbeiten · Kartenpate';
  const ids = showcaseIds();
  const chosen = ids.map(byId);
  const others = [...cards].filter((c) => !ids.includes(c.id)).sort((a, b) => (value(b) ?? -1) - (value(a) ?? -1));
  const full = ids.length >= SHOWCASE_MAX;
  return `
    <div class="top-bar"><button class="glass-btn" type="button" data-act="back-profile" aria-label="Zurück">${icon.back}</button></div>
    <header class="page-hero"><div>
      <h1 class="display">Vitrine</h1>
      <p class="hero-sub">Bis zu ${SHOWCASE_MAX} Lieblingskarten, die erste steht groß oben.</p>
    </div></header>
    <h2 class="sub-title">In der Vitrine <span class="count">${ids.length} von ${SHOWCASE_MAX}</span></h2>
    ${chosen.length ? `<ol class="sc-list">${chosen.map((c, i) => `<li>
      <span class="sc-pos" aria-hidden="true">${i + 1}</span>
      <span class="sc-thumb">${cardImg(thumbSrc(c))}</span>
      <span class="sc-info"><b>${esc(c.name)}</b><span>${esc([c.setName, numberLabel(c)].filter(Boolean).join(' · '))}</span></span>
      <span class="sc-btns">
        <button class="icon-btn" type="button" data-act="sc-up" data-id="${esc(c.id)}" aria-label="${esc(c.name)} nach oben" ${i === 0 ? 'disabled' : ''}>${icon.up}</button>
        <button class="icon-btn" type="button" data-act="sc-down" data-id="${esc(c.id)}" aria-label="${esc(c.name)} nach unten" ${i === chosen.length - 1 ? 'disabled' : ''}>${icon.down}</button>
        <button class="icon-btn" type="button" data-act="sc-remove" data-id="${esc(c.id)}" aria-label="${esc(c.name)} aus der Vitrine nehmen">${icon.close}</button>
      </span></li>`).join('')}</ol>` : '<p class="muted">Noch leer. Tipp unten auf eine Karte, um sie hineinzustellen.</p>'}
    <h2 class="sub-title">Aus deiner Sammlung ${full ? '<span class="count">Vitrine ist voll</span>' : ''}</h2>
    ${others.length ? `<div class="choice-grid">${others.map((c) => `<button class="choice" type="button" data-act="sc-add" data-id="${esc(c.id)}" ${full ? 'disabled' : ''} aria-label="${esc(c.name)} in die Vitrine">
      ${cardImg(thumbSrc(c))}<span><b>${esc(c.name)}</b>${c.price ? esc(fmtMoney(c.price.value, c.price.currency)) : ''}</span></button>`).join('')}</div>`
      : '<p class="muted">Alle Karten stehen schon in der Vitrine.</p>'}
    <div class="btn-col"><button class="btn primary block" type="button" data-act="back-profile">Fertig</button></div>`;
}

function viewSettings() {
  document.title = 'Einstellungen · Kartenpate';
  const themeName = { '': 'Wie das Gerät', light: 'Hell', dark: 'Dunkel' }[prefs.theme] || 'Wie das Gerät';
  return `
    <div class="top-bar"><button class="glass-btn" type="button" data-act="back-profile" aria-label="Zurück">${icon.back}</button></div>
    <header class="page-hero"><div><h1 class="display">Einstellungen</h1></div></header>
    <div class="set-list">
      <button class="set-row" type="button" data-act="key"><span class="k">${icon.key}Gemini-Schlüssel</span><span class="v">${AI.hasKey() ? '<span class="ok-dot"></span>Eingetragen' : '<span class="warn-dot"></span>Fehlt'}${icon.chevron}</span></button>
      <button class="set-row" type="button" data-act="model"><span class="k">${icon.sparkle}KI-Modell</span><span class="v">${esc(AI.modelName(AI.getModel()))}${icon.chevron}</span></button>
      <button class="set-row" type="button" data-act="toggle-value" aria-pressed="${!prefs.hideValue}"><span class="k">${prefs.hideValue ? icon.eyeOff : icon.eye}Gesamtwert anzeigen</span><span class="v">${prefs.hideValue ? 'Aus' : 'An'}</span></button>
      <button class="set-row" type="button" data-act="theme"><span class="k">${icon.moon}Darstellung</span><span class="v">${esc(themeName)}${icon.chevron}</span></button>
    </div>

    <h2 class="sub-title">Daten</h2>
    <div class="set-list">
      <button class="set-row" type="button" data-act="export"><span class="k">${icon.download}Sicherung erstellen</span><span class="v">${icon.chevron}</span></button>
      <button class="set-row" type="button" data-act="import"><span class="k">${icon.upload}Sicherung laden</span><span class="v">${icon.chevron}</span></button>
      <button class="set-row danger" type="button" data-act="wipe"><span class="k">${icon.trash}Alle Karten löschen</span></button>
      <div class="set-row static"><span class="k">${icon.info}Version</span><span class="v">${APP_VERSION}</span></div>
    </div>
    <p class="muted small" style="margin-top:18px">Alle Karten und Fotos bleiben auf diesem Gerät. Zum Erkennen geht nur das eine Foto an Google Gemini. Die Preise kommen aus dem Cardmarket-Preisführer, über die freie Kartendatenbank TCGdex.</p>`;
}

function openKeySheet(afterSave) {
  const fromPflanzpate = AI.pflanzpateKey();
  openSheet(`
    <h2 class="sheet-title">Gemini-Schlüssel</h2>
    <p class="sheet-sub">Damit die App Karten auf Fotos erkennt. Der Schlüssel ist kostenlos und bleibt auf diesem Gerät.</p>
    <ol class="steps-help">
      <li>Öffne <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> und melde dich mit deinem Google-Konto an.</li>
      <li>Tipp auf „API-Schlüssel erstellen“ und kopier ihn.</li>
      <li>Füg ihn hier ein.</li>
    </ol>
    ${fromPflanzpate ? '<button class="btn ghost block" type="button" data-pp>Schlüssel von Pflanzpate übernehmen</button>' : ''}
    <label class="field"><span>Schlüssel</span>
      <input name="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${AI.hasKey() ? 'Gespeichert – zum Ändern neu einfügen' : 'AIza…'}"></label>
    <p class="form-error" data-err></p>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Prüfen und speichern</button></div>
    ${AI.hasKey() ? '<button class="link-btn danger" type="button" data-remove>Schlüssel entfernen</button>' : ''}`, (form) => {
    const err = form.querySelector('[data-err]');
    const submit = form.querySelector('[type="submit"]');
    const save = async (key) => {
      err.textContent = '';
      submit.disabled = true;
      submit.textContent = 'Wird geprüft …';
      try {
        await AI.testKey(key);
        AI.setKey(key);
        closeSheet();
        toast('Schlüssel gespeichert. Los geht’s!');
        render();
        afterSave?.();
      } catch (ex) {
        err.textContent = ex.message;
        submit.disabled = false;
        submit.textContent = 'Prüfen und speichern';
      }
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const key = form.key.value.trim();
      if (!key) { err.textContent = 'Füg zuerst den Schlüssel ein.'; return; }
      save(key);
    });
    form.querySelector('[data-pp]')?.addEventListener('click', () => save(fromPflanzpate));
    form.querySelector('[data-remove]')?.addEventListener('click', () => { AI.setKey(''); closeSheet(); render(); toast('Schlüssel entfernt'); });
  });
}

function openChoiceSheet(title, options, current, onPick, sub = '') {
  openSheet(`
    <h2 class="sheet-title">${esc(title)}</h2>
    ${sub ? `<p class="sheet-sub">${esc(sub)}</p>` : ''}
    <div class="set-list">${options.map(([v, label]) => `<button class="set-row" type="button" data-v="${esc(v)}" aria-pressed="${v === current}"><span class="k">${esc(label)}</span><span class="v">${v === current ? icon.check : ''}</span></button>`).join('')}</div>
    <div class="sheet-actions single"><button class="btn outline" type="button" data-close>Fertig</button></div>`, (form) => {
    form.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      e.preventDefault();
      onPick(b.dataset.v);
      closeSheet();
      render();
    });
  });
}

function openNameSheet() {
  openSheet(`
    <h2 class="sheet-title">Dein Name</h2>
    <label class="field"><span class="visually-hidden">Name</span><input name="name" value="${esc(prefs.profile.name || '')}" placeholder="Name" autocomplete="nickname" maxlength="40"></label>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Speichern</button></div>`, (form) => {
    form.name.focus();
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      prefs.profile = { ...prefs.profile, name: form.name.value.trim() };
      closeSheet();
      render();
    });
  });
}

async function exportData() {
  if (!cards.length) { toast('Noch keine Karten zum Sichern.'); return; }
  toast('Sicherung wird erstellt …');
  try {
    const file = await Backup.createBackup(APP_VERSION);
    const how = await Backup.shareOrDownload(file);
    if (how !== 'aborted') toast(how === 'shared' ? 'Sicherung erstellt' : 'Sicherung heruntergeladen');
  } catch (ex) {
    toast(`Die Sicherung hat nicht geklappt: ${ex.message}`);
  }
}

async function importData(file) {
  try {
    const { added, skipped } = await Backup.importBackup(file);
    await loadCards();
    render();
    toast(`${plural(added, 'Karte', 'Karten')} geladen${skipped ? `, ${skipped} schon vorhanden` : ''}.`);
  } catch (ex) {
    toast(ex.message);
  }
}

// ---------- Klicks

app.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const { page, arg } = parseRoute();
  switch (act) {
    case 'camera': camInput.click(); break;
    case 'pick': pickInput.click(); break;
    case 'key': openKeySheet(); break;
    case 'search-new': openSearchSheet({ onPick: addWithoutPhoto }); break;

    case 'scan-close':
      scan = null;
      location.hash = '#/';
      break;
    case 'scan-retry':
      if (!scan) break;
      scan.status = scan.ai ? 'matching' : 'reading';
      scan.token = Symbol('scan');
      render();
      runScan(scan.token);
      break;
    case 'scan-pick': {
      if (!scan) break;
      el.disabled = true;
      try {
        const d = await TCG.loadCard(el.dataset.id, el.dataset.lang);
        if (!d) throw new Error('Die Karte konnte nicht geladen werden.');
        await saveScan(d);
        render();
      } catch (ex) { el.disabled = false; toast(ex.message); }
      break;
    }
    case 'scan-search':
    case 'scan-wrong':
      if (!scan) break;
      if (act === 'scan-wrong' && scan.candidates.length > 1) {
        scan.status = 'choose';
        render();
        break;
      }
      openSearchSheet({
        title: 'Welche Karte ist es?',
        prefill: [scan.ai?.name, scan.ai?.number && scan.ai.total ? `${scan.ai.number}/${scan.ai.total}` : scan.ai?.number].filter(Boolean).join(' '),
        onPick: async (d) => { await saveScan(d); render(); },
      });
      break;
    case 'scan-plain':
      if (!scan) break;
      await saveScan(null);
      render();
      break;
    case 'scan-remove':
      if (scan?.savedId) {
        await removeCard(scan.savedId, { undo: false });
        scan = null;
        location.hash = '#/';
        toast('Nicht gespeichert');
      }
      break;
    case 'scan-variant':
      if (scan?.savedId) await setVariant(scan.savedId, el.dataset.v);
      break;
    case 'variant':
      if (page === 'karte') await setVariant(arg, el.dataset.v);
      break;

    case 'sort':
      prefs.sort = el.dataset.sort;
      render();
      break;
    case 'open-collection':
      // Von „Karten“ bzw. „Sets“ im Profil in die Sammlung, passend sortiert
      e.preventDefault();
      prefs.sort = el.dataset.sort || prefs.sort;
      query = '';
      location.hash = '#/sammlung';
      break;
    case 'toggle-value':
      prefs.hideValue = !prefs.hideValue;
      render();
      toast(prefs.hideValue ? 'Gesamtwert ausgeblendet' : 'Gesamtwert wird angezeigt');
      break;

    case 'back-profile': goBack('#/profil'); break;
    case 'sc-add':
    case 'sc-remove':
    case 'sc-up':
    case 'sc-down':
    case 'sc-toggle': {
      const id = el.dataset.id || arg;
      const ids = showcaseIds();
      const i = ids.indexOf(id);
      if (act === 'sc-add' || (act === 'sc-toggle' && i < 0)) {
        if (ids.length >= SHOWCASE_MAX) { toast(`In die Vitrine passen ${SHOWCASE_MAX} Karten. Nimm vorher eine heraus.`); break; }
        if (i < 0) ids.push(id);
        if (act === 'sc-toggle') toast('In die Vitrine gestellt', { label: 'Ansehen', run: () => { location.hash = '#/profil'; } });
      } else if (act === 'sc-remove' || act === 'sc-toggle') {
        if (i >= 0) ids.splice(i, 1);
        if (act === 'sc-toggle') toast('Aus der Vitrine genommen');
      } else if (act === 'sc-up' && i > 0) {
        [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
      } else if (act === 'sc-down' && i >= 0 && i < ids.length - 1) {
        [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]];
      }
      setShowcase(ids);
      render();
      // Fokus beim verschobenen Knopf halten, damit man mehrmals tippen kann
      if (act === 'sc-up' || act === 'sc-down') app.querySelector(`[data-act="${act}"][data-id="${CSS.escape(id)}"]:not([disabled])`)?.focus();
      break;
    }
    case 'refresh': refreshPrices(); break;

    case 'back': goBack('#/sammlung'); break;
    case 'view': detailView = el.dataset.view === 'cat' ? 'cat' : 'own'; render(); break;
    case 'zoom': viewImage(el.dataset.src, 'Karte'); break;
    case 'refresh-one': el.disabled = true; await refreshOne(arg); break;
    case 'reassign': {
      const c = byId(arg);
      openSearchSheet({ title: 'Andere Karte zuordnen', prefill: c ? `${c.ai?.name || c.name} ${c.ai?.number || c.localId || ''}`.trim() : '', onPick: (d) => reassign(arg, d) });
      break;
    }
    case 'delete':
      if (await confirmDialog('Diese Karte aus der Sammlung entfernen?', { ok: 'Entfernen', danger: true })) {
        await removeCard(arg);
        location.hash = '#/sammlung';
      }
      break;

    case 'name': openNameSheet(); break;
    case 'model':
      openChoiceSheet('KI-Modell', AI.MODELS.map((m) => [m.id, m.label]), AI.getModel(), (v) => AI.setModel(v), 'Antwortet ein Modell nicht, probiert die App automatisch die anderen.');
      break;
    case 'set-language': {
      const c = byId(el.dataset.id);
      if (!c) break;
      openChoiceSheet('Sprache der Karte', TCG.LANGS.map((l) => [l, TCG.LANG_NAMES[l]]), langOf(c), async (v) => {
        c.language = v;
        await DB.putCard(c);
        // Name, Set und Seltenheit in der neuen Sprache nachladen, falls es die Karte darin gibt
        if (c.tcgId && c.lang !== v) {
          const d = await TCG.loadCard(c.tcgId, v).catch(() => null);
          if (d) {
            Object.assign(c, { lang: v, name: d.name || c.name, setName: d.set?.name || c.setName, rarity: d.rarity || c.rarity, image: d.image || c.image });
            await DB.putCard(c);
          }
        }
        render();
      }, 'Die KI erkennt die Sprache beim Scannen selbst. Hier kannst du sie korrigieren.');
      break;
    }
    case 'theme':
      openChoiceSheet('Darstellung', [['', 'Wie das Gerät'], ['light', 'Hell'], ['dark', 'Dunkel']], prefs.theme, (v) => { prefs.theme = v; });
      break;
    case 'export': exportData(); break;
    case 'import': importInput.click(); break;
    case 'wipe':
      if (!cards.length) { toast('Die Sammlung ist schon leer.'); break; }
      if (await confirmDialog(`Wirklich alle ${cards.length} Karten löschen? Das lässt sich nicht rückgängig machen. Erstell vorher am besten eine Sicherung.`, { ok: 'Alles löschen', danger: true })) {
        await DB.clearAll();
        cards.forEach((c) => dropUrls(c.id));
        await loadCards();
        render();
        toast('Alle Karten gelöscht');
      }
      break;
    default: break;
  }
});

app.addEventListener('input', (e) => {
  if (e.target.id !== 'coll-search') return;
  query = e.target.value;
  const grid = document.getElementById('grid');
  if (grid) grid.innerHTML = gridHtml();
});

function afterRender() { /* Platz für spätere Ergänzungen */ }

const takeFile = (input) => () => {
  const file = input.files?.[0];
  input.value = '';
  if (file) startScan(file);
};
camInput.addEventListener('change', takeFile(camInput));
pickInput.addEventListener('change', takeFile(pickInput));
importInput.addEventListener('change', () => {
  const file = importInput.files?.[0];
  importInput.value = '';
  if (file) importData(file);
});

// ---------- Updates

const updateBanner = document.getElementById('update-banner');
async function checkUpdate() {
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const { version } = await res.json();
    if (version && version !== APP_VERSION) {
      updateBanner.innerHTML = `<span>Neue Version ${esc(version)}</span><button type="button">Jetzt laden</button>`;
      updateBanner.hidden = false;
      updateBanner.querySelector('button').onclick = async () => {
        try { (await navigator.serviceWorker?.getRegistration())?.update(); } catch { /* egal */ }
        location.replace(`${location.pathname}?update=${Date.now()}${location.hash}`);
      };
    }
  } catch { /* offline */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkUpdate(); });

// ---------- Start

async function start() {
  applyTheme();
  if (location.search.includes('update=')) history.replaceState(null, '', location.pathname + location.hash);
  try {
    await loadCards();
  } catch (ex) {
    app.innerHTML = `<div class="empty"><h2>Speicher nicht verfügbar</h2><p>${esc(ex.message || '')}</p></div>`;
    return;
  }
  DB.askPersist();
  if (location.hash === '#/scan') location.replace('#/');
  render();
  checkUpdate();
  // Preise einmal am Tag still im Hintergrund auffrischen
  const last = Date.parse(prefs.pricesAt || '') || 0;
  if (navigator.onLine && cards.some((c) => c.tcgId) && Date.now() - last > 20 * 3600000) refreshPrices({ silent: true });
}

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

start();
