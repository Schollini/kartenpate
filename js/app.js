// Cultor TCG: Pokémon-Karten scannen, Preise sehen, Sammlung verwalten.
import * as DB from './db.js';
import * as AI from './ai.js';
import * as TCG from './tcg.js';
import * as Img from './images.js';
import * as Backup from './backup.js';
import { icon } from './icons.js';
import { esc, fmtMoney, fmtDate, todayISO, toast, openSheet, closeSheet, confirmDialog, viewImage } from './ui.js';
import { lineChart, dailyDeltaBars, bindCharts } from './charts.js';
import * as Games from './games.js';
import * as Sealed from './sealed.js';
import { showWelcome, welcomed } from './welcome.js';
import * as FriendsNet from './friends-net.js';
import * as FriendsUI from './friends-ui.js';
import * as Trade from './trade.js';
import * as Sales from './sales.js';
import * as Badges from './badges.js';
import * as CM from './cm-prices.js';
import * as Deals from './deals.js';
import * as Offers from './offers.js';

export const APP_VERSION = '2.21.1';

const app = document.getElementById('app');
const tabbar = document.getElementById('tabbar');
const camInput = document.getElementById('cam-input');
const pickInput = document.getElementById('pick-input');
const batchInput = document.getElementById('batch-input');
const importInput = document.getElementById('import-input');
const avatarInput = document.getElementById('avatar-input');
const ownInput = document.getElementById('own-input');
const sealedInput = document.getElementById('sealed-input');
let ownTarget = '';
ownInput.addEventListener('change', () => {
  const file = ownInput.files?.[0];
  ownInput.value = '';
  const id = ownTarget;
  ownTarget = '';
  if (file && id && byId(id)) ownPhotoFromFile(id, file);
});

// ---------- Einstellungen

const ls = {
  get(k, fallback = '') { try { return localStorage.getItem(k) ?? fallback; } catch { return fallback; } },
  set(k, v) { try { if (v === null || v === undefined || v === '') localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* voll */ } },
};
// Welcher Cardmarket-Preis als Wert gilt; der erste ist der Standard
const PRICE_KINDS = [
  ...(Offers.enabled() ? [['exact', 'Sprache + Zustand', 'Günstigstes Angebot in der Sprache und im Zustand deiner Karte, Standard']] : []),
  ['trend', 'Trendpreis', `Cardmarket-Preistrend über alle Sprachen und Zustände${Offers.enabled() ? '' : ', Standard'}`],
  ['avg7', 'Ø 7 Tage', 'Durchschnitt der letzten 7 Tage'],
  ['avg30', 'Ø 30 Tage', 'Durchschnitt der letzten 30 Tage, ruhiger'],
  ['low', 'Ab-Preis', 'Der niedrigste Preis überhaupt, egal welche Sprache und welcher Zustand'],
];
const STANDARD_KIND = PRICE_KINDS[0][0];
const kindName = (k) => PRICE_KINDS.find(([x]) => x === k)?.[1] || PRICE_KINDS[0][1];
const prefs = {
  // Zuletzt bei der Suche gewählte Sprache. Beim Scannen erkennt die KI die Sprache selbst.
  get lang() { return ls.get('karten.lang', 'de') || 'de'; },
  set lang(v) { ls.set('karten.lang', v); },
  get hideValue() { return ls.get('karten.hideValue', '') === '1'; },
  set hideValue(v) { ls.set('karten.hideValue', v ? '1' : ''); },
  // Welcher Cardmarket-Wert zählt (für alle Karten, pro Karte änderbar) und ob Sealed im Gesamtwert steckt
  get priceKind() { const k = ls.get('karten.priceKind', ''); return PRICE_KINDS.some(([x]) => x === k) ? k : STANDARD_KIND; },
  set priceKind(v) { ls.set('karten.priceKind', v === STANDARD_KIND ? '' : v); },
  get countSealed() { return ls.get('karten.countSealed', '1') !== '0'; },
  set countSealed(v) { ls.set('karten.countSealed', v ? '' : '0'); },
  // Welches Spiel die Sammlung gerade zeigt
  get game() { const g = ls.get('karten.game', 'pokemon'); return Games.GAMES.some((x) => x.id === g) ? g : 'pokemon'; },
  set game(v) { ls.set('karten.game', v); },
  get sort() { const v = ls.get('karten.sort', 'new') || 'new'; return v === 'dups' || v === 'set' ? 'new' : v; },
  set sort(v) { ls.set('karten.sort', v); },
  get theme() { return ls.get('karten.theme', ''); },
  set theme(v) { ls.set('karten.theme', v); applyTheme(); },
  get pricesAt() { return ls.get('karten.pricesAt', ''); },
  set pricesAt(v) { ls.set('karten.pricesAt', v); },
  get profile() { try { return JSON.parse(ls.get('karten.profile', '{}')) || {}; } catch { return {}; } },
  set profile(v) { ls.set('karten.profile', JSON.stringify(v || {})); scheduleFriendsPublish(); },
};

function applyTheme() {
  const t = prefs.theme;
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}

// ---------- Karten im Speicher

let cards = [];
let badgeFilter = 'all';
let appStarted = false;
async function loadCards({ silentBadges = false } = {}) {
  cards = await DB.allCards();
  scheduleFriendsPublish();
  if (appStarted && !silentBadges) notifyNewBadges();
  return cards;
}
const byId = (id) => cards.find((c) => c.id === id);
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

// Bilder: normalerweise das Katalogbild aus der Datenbank. Fehlt es (oft bei japanischen Karten),
// kann man ein eigenes Bild hinterlegen; das liegt als Bild-Text im Speicher.
// Fotos aus älteren Versionen (bis 1.4.1, anderes Format) werden beim ersten Start einmal gelöscht.
async function removeOldPhotos() {
  if (ls.get('karten.photosRemoved', '') === '1') return;
  try {
    await DB.clearPhotos();
    for (const c of cards) {
      if ('photo' in c || 'thumb' in c) await DB.putCard(c);
    }
    ls.set('karten.photosRemoved', '1');
  } catch { /* beim nächsten Start noch einmal */ }
}
const ownPhotos = new Map(); // Karten-ID → { full, thumb } als data:-Text
async function loadOwnPhotos() {
  ownPhotos.clear();
  try {
    for (const r of await DB.allPhotos()) {
      if (typeof r.full === 'string' && r.full.startsWith('data:image/')) ownPhotos.set(r.id, { full: r.full, thumb: r.thumb || r.full });
    }
  } catch { /* ohne eigene Bilder weiter */ }
}
async function setOwnPhoto(id, full, thumb) {
  await DB.putPhoto(id, full, thumb);
  ownPhotos.set(id, { full, thumb: thumb || full });
}
async function removeOwnPhoto(id) {
  await DB.deletePhoto(id);
  ownPhotos.delete(id);
}
// Bildquellen je nach Spiel; Objekte aus der Suche (ohne eigene ID) gehen auch
function imagesOf(c, quality) {
  if (c.id && ownPhotos.has(c.id)) return [ownPhotos.get(c.id)[quality === 'high' ? 'full' : 'thumb']];
  if (c.kind === 'sealed' || gameOf(c) !== 'pokemon') return [quality === 'high' ? c.image || c.imageSmall : c.imageSmall || c.image].filter(Boolean);
  return TCG.imageCandidates(c.image, 'tcgId' in c ? c.tcgId : c.id, quality, c.lang);
}
const thumbSrc = (c) => imagesOf(c, 'low');
const photoSrc = (c) => imagesOf(c, 'high');

// Findet sich für eine gescannte Karte kein Bild (keine Adresse oder keins lädt, z. B. bei ganz
// neuen Sets), wird automatisch das eigene Foto zum Kartenbild, bei Mappenfotos der Ausschnitt.
function imageLoads(url, ms = 8000) {
  return new Promise((resolve) => {
    const img = new Image();
    const t = setTimeout(() => { img.src = ''; resolve(false); }, ms);
    img.onload = () => { clearTimeout(t); resolve(img.naturalWidth > 1); };
    img.onerror = () => { clearTimeout(t); resolve(false); };
    img.src = url;
  });
}
async function autoOwnPhoto(cardId, blob, ai) {
  try {
    const c = byId(cardId);
    if (!c || !blob || ownPhotos.has(cardId)) return;
    for (const url of imagesOf({ ...c, id: undefined }, 'low')) if (await imageLoads(url)) return;
    const out = await Img.cardPhotoData(blob, ai);
    if (!byId(cardId) || ownPhotos.has(cardId)) return;
    await setOwnPhoto(cardId, out.full, out.thumb);
    render();
  } catch { /* dann bleibt der Platzhalter */ }
}

// Bilder, die in dieser Sitzung nicht geladen werden konnten, nicht noch einmal versuchen
const badImages = new Set();

// Fertig geladene Bilder merken und beim Seitenwechsel wiederverwenden.
// Ein neues <img> mit derselben Adresse müsste erst wieder laden und dekodieren, das ruckelt kurz;
// das alte Element ist sofort da.
const imgPool = new Map(); // erste Adresse (data-src0) → geladenes <img>
const imgPoolKeys = new WeakMap(); // <img> → aktueller Schlüssel in imgPool
const IMG_POOL_MAX = 260;
const seenImages = new Set(); // Adressen, die in dieser Sitzung schon einmal geladen wurden
function poolImage(el) {
  const key = el.dataset.src0;
  if (!key || !el.complete || !el.naturalWidth) return;
  const prevKey = imgPoolKeys.get(el);
  if (prevKey && prevKey !== key && imgPool.get(prevKey) === el) imgPool.delete(prevKey);
  seenImages.add(key);
  imgPool.delete(key);
  imgPool.set(key, el);
  imgPoolKeys.set(el, key);
  if (imgPool.size > IMG_POOL_MAX) {
    // Älteste, gerade nicht angezeigte Bilder zuerst vergessen
    for (const [k, v] of imgPool) {
      if (imgPool.size <= IMG_POOL_MAX) break;
      if (!v.isConnected) imgPool.delete(k);
    }
  }
}
const KEEP_ATTRS = new Set(['src', 'data-fb', 'loading', 'decoding']);
function reuseImage(img) {
  const key = img.dataset.src0;
  const old = key ? imgPool.get(key) : null;
  if (!old || old === img || old.isConnected || !old.complete || !old.naturalWidth) return;
  if (old.dataset.src0 !== key) { imgPool.delete(key); return; }
  for (const { name } of [...old.attributes]) if (!KEEP_ATTRS.has(name) && !img.hasAttribute(name)) old.removeAttribute(name);
  for (const { name, value } of [...img.attributes]) if (!KEEP_ATTRS.has(name)) old.setAttribute(name, value);
  old.classList.remove('fresh');
  img.replaceWith(old);
}
// Neue Kartenbilder sofort gegen schon geladene tauschen, noch bevor der Browser zeichnet
new MutationObserver((records) => {
  for (const r of records) {
    for (const n of r.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.matches('img.card-img[data-src0]')) reuseImage(n);
      else n.querySelectorAll('img.card-img[data-src0]').forEach(reuseImage);
    }
  }
}).observe(document.body, { childList: true, subtree: true });
document.addEventListener('load', (e) => {
  const el = e.target;
  if (!(el instanceof HTMLImageElement) || !el.classList.contains('card-img')) return;
  el.classList.add('on');
  poolImage(el);
}, true);

// Bilder schon im Hintergrund laden, damit die Sammlung und die Vitrine sofort voll da sind
function warmImage(list) {
  const urls = list.filter((u) => u && !badImages.has(u));
  if (!urls.length || imgPool.has(urls[0])) return;
  const img = new Image();
  img.className = 'card-img';
  img.decoding = 'async';
  img.dataset.src0 = urls[0];
  let k = 0;
  img.onload = () => { (img.decode ? img.decode() : Promise.resolve()).catch(() => {}).then(() => poolImage(img)); };
  img.onerror = () => {
    badImages.add(urls[k]);
    k += 1;
    if (k < urls.length) img.src = urls[k];
  };
  img.src = urls[0];
}
function warmImages() {
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 400));
  const jobs = [];
  for (const g of Games.GAMES) for (const n of SHOWCASE_NUMBERS) for (const id of showcaseIds(g.id, n)) jobs.push(photoSrc(byId(id)));
  for (const c of cards.slice(0, 120)) jobs.push(thumbSrc(c));
  const step = () => {
    jobs.splice(0, 6).forEach(warmImage);
    if (jobs.length) idle(step);
  };
  idle(step);
}

// src: eine Adresse oder eine Liste; schlägt eine fehl, kommt die nächste dran
function cardImg(src, alt = '', extra = '') {
  const list = (Array.isArray(src) ? src : [src]).filter((u) => u && !badImages.has(u));
  // Noch nie geladene Bilder blenden kurz ein, statt hart aufzuploppen
  const fresh = list.length && !seenImages.has(list[0]) ? ' fresh' : '';
  return list.length
    ? `<img class="card-img${fresh}" src="${esc(list[0])}" data-src0="${esc(list[0])}" ${list.length > 1 ? `data-fb="${esc(list.slice(1).join(' '))}"` : ''} alt="${esc(alt)}"${fresh ? ' loading="lazy"' : ''} decoding="async" ${extra}>`
    : `<div class="card-img ph" ${alt ? `role="img" aria-label="${esc(alt)}"` : 'aria-hidden="true"'}>${icon.card}</div>`;
}
function nextSetLogo(el) {
  const [next, ...more] = (el.dataset.fb || '').split(' ').filter(Boolean);
  if (next) { el.dataset.fb = more.join(' '); el.src = next; return; }
  const b = document.createElement('span');
  b.className = `set-badge ${el.dataset.cls || ''}`;
  b.textContent = el.dataset.code || '';
  el.replaceWith(b);
}
// Die Pokémon TCG API liefert für unbekannte Sets eine Kartenrückseite (640 × 892) statt eines Fehlers
document.addEventListener('load', (e) => {
  const el = e.target;
  if (el instanceof HTMLImageElement && el.classList.contains('set-logo') && el.src.includes('images.pokemontcg.io') && el.naturalWidth === 640 && el.naturalHeight === 892) nextSetLogo(el);
}, true);
// Fehlt ein Bild, die nächste Quelle versuchen, zuletzt Platzhalter zeigen
document.addEventListener('error', (e) => {
  const el = e.target;
  // Set-Logos: nächste Quelle, sonst das Kürzel als Abzeichen
  if (el instanceof HTMLImageElement && el.classList.contains('set-logo')) { nextSetLogo(el); return; }
  if (!(el instanceof HTMLImageElement) || !el.classList.contains('card-img')) return;
  badImages.add(el.getAttribute('src'));
  const rest = (el.dataset.fb || '').split(' ').filter((u) => u && !badImages.has(u));
  if (rest.length) {
    el.dataset.fb = rest.slice(1).join(' ');
    el.src = rest[0];
    return;
  }
  const ph = document.createElement('div');
  ph.className = 'card-img ph';
  ph.setAttribute('aria-hidden', 'true');
  ph.innerHTML = icon.card;
  el.replaceWith(ph);
}, true);

// Wert in Euro; Dollar-Preise (One Piece, Yu-Gi-Oh!) werden zum aktuellen Kurs umgerechnet
// Sealed: Ein selbst eingetragener Wert geht vor (z. B. ohne Cardmarket-Preis)
// Welcher Wert einer Karte zählt: die Preisart der Karte, sonst die allgemeine Einstellung. Fehlt der Wert, gilt der Trendpreis.
// Nur Cardmarket-Preise kennen mehrere Werte, bei TCGplayer und Sealed bleibt es beim Marktpreis.
const kindOf = (c) => (c?.priceKind && PRICE_KINDS.some(([x]) => x === c.priceKind) ? c.priceKind : prefs.priceKind);
function unitPrice(c) {
  const k = kindOf(c);
  const x = k === 'exact' ? exactOf(c) : null;
  if (x?.value > 0) return { value: x.value, currency: 'EUR', kind: 'exact' };
  const p = c?.price;
  if (!p?.value) return null;
  const v = p.source === 'cardmarket' && !isSealed(c) && k !== 'trend' ? p[k] : null;
  return { value: v > 0 ? v : p.value, currency: p.currency, kind: v > 0 ? k : 'trend' };
}
const value = (c) => {
  if (c?.ownValue > 0) return c.ownValue;
  const u = unitPrice(c);
  return u ? Games.toEur(u.value, u.currency) : null;
};
const isSealed = (c) => c?.kind === 'sealed';
const gameOf = Games.gameOf;
// Betrag anzeigen: Euro direkt, Dollar als „≈ … €“
const fmtPrice = (v, cur) => (cur === 'USD' ? `≈ ${fmtMoney(Games.toEur(v, 'USD'))}` : fmtMoney(v, cur));
// Mehrere Exemplare derselben Karte: Anzahl zählt beim Wert und bei der Kartenzahl mit
const qtyOf = (c) => Math.max(1, Math.round(Number(c?.qty) || 1));
const lineValue = (c) => { const v = value(c); return v == null ? null : v * qtyOf(c); };
const countOf = (list) => list.reduce((n, c) => n + qtyOf(c), 0);
const totalValue = (list) => list.reduce((sum, c) => sum + (!prefs.countSealed && isSealed(c) ? 0 : lineValue(c) || 0), 0);

// Zustand nach der Cardmarket-Skala; die KI schätzt ihn beim Scannen, man kann ihn ändern
const CONDITIONS = [
  ['MT', 'Mint', 'Wie neu, ohne jede Spur'],
  ['NM', 'Near Mint', 'Fast neu, höchstens winzige Spuren'],
  ['EX', 'Excellent', 'Leichte Spuren an Kanten oder Ecken'],
  ['GD', 'Good', 'Deutliche Spuren, kleine Kratzer'],
  ['LP', 'Light Played', 'Sichtbar bespielt, weiße Kanten'],
  ['PL', 'Played', 'Starke Gebrauchsspuren'],
  ['PO', 'Poor', 'Beschädigt: Knick, Riss oder Wasserschaden'],
];
const conditionName = (k) => CONDITIONS.find(([c]) => c === k)?.[1] || '';
// Kaufpreis pro Stück in Euro; Gewinn = (heutiger Wert − Kaufpreis) × Anzahl
const buyOf = (c) => (Number.isFinite(c?.buy?.price) && c.buy.price >= 0 ? c.buy.price : null);
function gainOf(c) {
  const v = value(c);
  const b = buyOf(c);
  if (v == null || b == null) return null;
  const n = qtyOf(c);
  return { invest: b * n, now: v * n, diff: (v - b) * n, pct: b > 0 ? (v - b) / b : null };
}
const parseEuro = (t) => {
  const n = Number(String(t || '').replace(/[€\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};

// Gleiche Karte mehrfach eingetragen? Gleiche Datenbank-Karte, Ausführung und Sprache
const dupKey = (c) => (c?.tcgId ? `${gameOf(c)}|${c.tcgId}|${c.variant || ''}|${langOf(c)}` : '');
const dupsOf = (c) => { const k = dupKey(c); return k ? cards.filter((x) => x.id !== c.id && dupKey(x) === k) : []; };
function dupGroups(game = prefs.game) {
  const m = new Map();
  for (const c of gameCards(game)) {
    const k = dupKey(c);
    if (!k) continue;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(c);
  }
  return [...m.values()].filter((g) => g.length > 1).map((g) => g.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))));
}
// Einträge zu einem zusammenlegen: Anzahl addieren, Alben, Vitrine und eigenes Bild mitnehmen
async function mergeCards(target, others) {
  const all = [target, ...others];
  const withBuy = all.filter((c) => buyOf(c) != null);
  if (withBuy.length) {
    const n = withBuy.reduce((s2, c) => s2 + qtyOf(c), 0);
    const sum = withBuy.reduce((s2, c) => s2 + buyOf(c) * qtyOf(c), 0);
    const date = withBuy.map((c) => c.buy.date).filter(Boolean).sort()[0] || '';
    target.buy = { price: Math.round((sum / n) * 100) / 100, date };
  }
  if (target.conditionBy !== 'user') {
    const userSet = others.find((c) => c.conditionBy === 'user' && c.condition);
    if (userSet) Object.assign(target, { condition: userSet.condition, conditionBy: 'user', conditionNote: '' });
    else if (!target.condition) {
      const any = others.find((c) => c.condition);
      if (any) Object.assign(target, { condition: any.condition, conditionBy: any.conditionBy, conditionNote: any.conditionNote || '' });
    }
  }
  target.qty = all.reduce((s2, c) => s2 + qtyOf(c), 0);
  target.createdAt = all.map((c) => c.createdAt).filter(Boolean).sort()[0] || target.createdAt;
  const gone = new Set(others.map((c) => c.id));
  const swap = (ids) => [...new Set((ids || []).map((id) => (gone.has(id) ? target.id : id)))];
  saveAlbums(albums().map((a) => ({ ...a, cardIds: swap(a.cardIds) })));
  const sc = showcaseMap();
  const more = Object.entries(showcaseMoreMap()).map(([g, rows]) => [g, (Array.isArray(rows) ? rows : []).map(swap)]);
  prefs.profile = { ...prefs.profile, showcase: Object.fromEntries(Object.entries(sc).map(([g, ids]) => [g, swap(ids)])), showcaseMore: Object.fromEntries(more) };
  if (!ownPhotos.has(target.id)) {
    const withPhoto = others.find((c) => ownPhotos.has(c.id));
    if (withPhoto) { const o = ownPhotos.get(withPhoto.id); await setOwnPhoto(target.id, o.full, o.thumb); }
  }
  await DB.putCard(target);
  for (const c of others) {
    await DB.deleteCard(c.id);
    if (ownPhotos.has(c.id)) await removeOwnPhoto(c.id).catch(() => {});
  }
  await loadCards();
  return byId(target.id);
}
const numberLabel = (c) => (gameOf(c) !== 'pokemon' ? c.localId || c.code || c.ai?.cardCode || '' : numberLabelPokemon(c));
const numberLabelPokemon = (c) => (c.localId ? (c.setTotal ? `${c.localId}/${c.setTotal}` : c.localId) : [c.ai?.number, c.ai?.total].filter(Boolean).join('/'));
// Der Preis, der für die Karte zählt, als Text ('' = kein Preis)
const priceText = (c) => { const u = unitPrice(c); return u ? fmtPrice(u.value, u.currency) : ''; };
const priceShort = (c) => (c.ownValue > 0 ? `<b>${esc(fmtMoney(c.ownValue))}</b>` : priceText(c) ? `<b>${esc(priceText(c))}</b>` : 'Kein Preis');
// Kleine Prozentangabe neben dem Preis: heutiger Trend gegenüber dem 7-Tage-Schnitt auf Cardmarket,
// beim Angebot in Sprache und Zustand gegenüber dem vorigen Ablesen
function tileMove(c) {
  const p = c.price;
  let pct;
  let than = 'dem 7-Tage-Schnitt';
  if (isExact(c)) {
    const m = exactChange(c);
    if (!m) return '';
    pct = m.pct;
    than = `dem ${fmtDate(m.since, { day: 'numeric', month: 'numeric' })}`;
  } else {
    if (!p?.value || !Number.isFinite(p.avg7) || p.avg7 <= 0) return '';
    pct = (p.value - p.avg7) / p.avg7;
  }
  const dir = Math.abs(pct) < 0.0005 ? 'flat' : pct > 0 ? 'up' : 'down';
  const num = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(Math.abs(pct) * 100);
  const word = dir === 'up' ? 'gestiegen' : dir === 'down' ? 'gefallen' : 'unverändert';
  return ` <span class="tile-move ${dir}" title="Gegenüber ${esc(than)}"><span aria-hidden="true">${dir === 'up' ? '▲' : dir === 'down' ? '▼' : '●'}</span>${dir === 'flat' ? '0 %' : `${num} %`}<span class="visually-hidden"> ${word} gegenüber ${esc(than)}</span></span>`;
}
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
  const n = qtyOf(c);
  const src = thumbSrc(c);
  const img = isSealed(c) && !src.length ? `<span class="sealed-ph" aria-hidden="true">${icon.box}</span>` : cardImg(src);
  return `<a class="tile${isSealed(c) ? ' sealed' : ''}" href="#/karte/${esc(c.id)}"><span class="tile-img">${img}${n > 1 ? `<span class="tile-qty" aria-label="${n} Exemplare">×${n}</span>` : ''}</span>
    <span class="tile-name">${esc(c.name || 'Unbekannte Karte')}</span>
    <span class="tile-price">${priceShort(c)}${tileMove(c)}</span></a>`;
}

// Preis zur gewählten Variante berechnen und in den Verlauf schreiben
function applyPrice(card, { resetHistory = false, track = false } = {}) {
  // Beim Aktualisieren den bisherigen Preis merken, für „seit letztem Mal“ in den Kursen
  if (track && card.price) card.prev = { v: card.price.value, c: card.price.currency, at: card.priceAt || '' };
  if (resetHistory) card.prev = null;
  card.price = gameOf(card) === 'pokemon' && !isSealed(card) ? TCG.priceFor(card.pricing, card.variantsDetailed, card.variant) : (card.priceData || null);
  card.priceAt = new Date().toISOString();
  if (resetHistory) card.history = [];
  if (card.price) noteToday(card, { v: card.price.value, c: card.price.currency });
  return card;
}
// Verlauf der Karte: ein Eintrag pro Tag
function noteToday(card, fields) {
  const h = (card.history ||= []);
  const d = todayISO();
  if (h[h.length - 1]?.d !== d) h.push({ d });
  Object.assign(h[h.length - 1], fields);
  if (h.length > 180) h.splice(0, h.length - 180);
}

// ---------- Preis nach Sprache und Zustand (js/offers.js)

const cmIdOf = (c) => (gameOf(c) === 'pokemon' ? TCG.cardmarketProductId(c) : Games.cardmarketProductId(c)) || 0;
const offerKey = (c) => (isSealed(c) ? '' : Offers.keyOf({ game: gameOf(c), cm: cmIdOf(c), lang: TCG.cardmarketLangId(c), reverse: TCG.cardmarketReverse(c) }));
// Günstigstes Angebot in Sprache, Zustand und Ausführung der Karte, null = noch nicht abgelesen
const exactOf = (c) => (Offers.enabled() && c?.offers ? Offers.best(c.offers, offerKey(c), c.condition) : null);
// Zählt bei dieser Karte das Angebot in Sprache und Zustand?
const isExact = (c) => unitPrice(c)?.kind === 'exact';

// Im Verlauf steht der Preis (x) mit dem, wofür er galt (k): Verglichen wird nur Gleiches mit Gleichem
const jobFor = (c) => Offers.jobOf(offerKey(c), c.condition);
const exactHistory = (c) => { const k = jobFor(c); return (c.history || []).filter((h) => h.x > 0 && h.k === k); };
// Veränderung gegenüber dem vorigen Ablesen, mit first gegenüber dem ersten
function exactChange(c, { first = false } = {}) {
  if (!isExact(c)) return null;
  const { value: now, at } = exactOf(c);
  const past = exactHistory(c).filter((h) => h.d < localDay(at));
  const h = first ? past[0] : past.pop();
  return h ? { from: h.x, to: now, diff: now - h.x, pct: (now - h.x) / h.x, since: h.d, currency: 'EUR' } : null;
}

// Karten, für die das Angebot in Sprache und Zustand zählen soll
const wantsExact = (c) => Offers.enabled() && !isSealed(c) && !(c.ownValue > 0) && kindOf(c) === 'exact';
// Was noch fehlt oder älter als eine Woche ist, die wertvollsten Karten zuerst und jede nur einmal
function duePrices() {
  const list = [...cards, ...wishes()].filter((c) => wantsExact(c) && Offers.isDue(c.offers, offerKey(c), c.condition));
  return [...new Set(list.sort((a, b) => (value(b) || 0) - (value(a) || 0)).map(jobFor))];
}
// Abgelesene Preise zu den Karten legen. Gibt die Karten zurück, für die etwas dabei war.
async function applyPrices(list) {
  const take = (c) => {
    const k = offerKey(c);
    const mine = list.filter((r) => r.k === k);
    if (!mine.length) return false;
    c.offers = mine.reduce(Offers.merge, c.offers);
    const x = exactOf(c);
    if (x?.value > 0) noteToday(c, { x: x.value, k: jobFor(c) });
    return true;
  };
  const mine = cards.filter(take);
  await Promise.all(mine.map((c) => DB.putCard(c)));
  const wl = wishes();
  const wanted = wl.filter(take);
  if (wanted.length) saveWishes(wl);
  const seen = scan?.preview && take(scan.preview) ? [scan.preview] : [];
  return [...mine, ...wanted, ...seen];
}

// ---------- Navigation

let lastPage = '';
let routeKey = '';
let navCount = 0;
function parseRoute() {
  const [page = '', arg = ''] = location.hash.replace(/^#\/?/, '').split('/');
  return { page: decodeURIComponent(page), arg: decodeURIComponent(arg) };
}
window.addEventListener('hashchange', () => { navCount += 1; render(); });

function friendsCtx() {
  return {
    cards,
    albums: albums(),
    wishes: wishes(),
    profile: prefs.profile,
    equippedBadges: equippedBadges(),
    showcaseIds,
    showcaseNumbers: SHOWCASE_NUMBERS,
    selectedShowcase,
    showcaseTabs,
    qtyOf,
    gameOf,
    value,
    cardImg,
    fmtPrice,
    gameBadge,
    fanShowHtml,
    conditionName,
    wishDupOf,
    cardmarketLinks: cardmarketLinkInfo,
    addWishFromFriend,
    addFriendCardToTrade: (friend, card) => {
      const eur = card?.price?.value != null ? Games.toEur(card.price.value, card.price.currency) : null;
      Trade.addFriendCardToTrade(friend, card, eur);
      location.hash = friend?.id ? `#/tausch/${encodeURIComponent(friend.id)}` : '#/tausch';
    },
    openSheet,
    closeSheet,
    toast,
    render,
  };
}
function tradeCtx() {
  return {
    cards,
    albums: albums(),
    qtyOf,
    gameOf,
    value,
    thumbSrc,
    cardImg,
    fmtMoney,
    fmtDate,
    parseEuro,
    openSheet,
    closeSheet,
    toast,
    render,
  };
}
function salesCtx() {
  return {
    ls,
    byId,
    value,
    buyOf,
    qtyOf,
    gameOf,
    isSealed,
    esc,
    fmtDate,
    todayISO,
    parseEuro,
    openSheet,
    closeSheet,
    toast,
    render,
    icon,
    applySaleInventory: async (id, sellQty) => {
      const c = byId(id);
      if (!c) return;
      const avail = qtyOf(c);
      if (sellQty >= avail) {
        await removeCard(id, { undo: false });
        location.hash = '#/sammlung';
      } else {
        c.qty = avail - sellQty;
        await DB.putCard(c);
        await loadCards();
        scheduleFriendsPublish();
        render();
      }
    },
  };
}
function setStatsForBadges() {
  const started = new Set(cards.map((c) => `${gameOf(c)}:${c.setId || c.setName}`).filter((k) => !k.endsWith(':')));
  let bestSetPct = 0;
  let completeSets = 0;
  for (const gm of Games.GAMES) {
    for (const g of setGroups(gm.id)) {
      if (!g.total) continue;
      const pct = Math.min(100, Math.round((g.unique / g.total) * 100));
      if (pct > bestSetPct) bestSetPct = pct;
      if (g.unique >= g.total) completeSets += 1;
    }
  }
  return { setsStarted: started.size, bestSetPct, completeSets };
}
function evalAllBadges() {
  return Badges.evaluateBadges({
    cards,
    trades: Trade.getTradeHistory(),
    sales: Sales.getSales(ls),
    totalEur: totalValue(cards),
    ...setStatsForBadges(),
    qtyOf,
    isSealed,
    holdingInfo: Sales.holdingInfo,
  });
}
function equippedBadges(evaluated = evalAllBadges()) {
  return Badges.normalizeEquipped(prefs.profile.badges || [], evaluated);
}
function setEquippedBadges(ids) {
  prefs.profile = { ...prefs.profile, badges: Badges.normalizeEquipped(ids) };
}
function notifyNewBadges() {
  const fresh = Badges.checkNewUnlocks(evalAllBadges(), ls);
  if (!fresh.length) return;
  const top = fresh.slice().sort((a, b) => b.tier - a.tier)[0];
  const extra = fresh.length > 1 ? ` (+${fresh.length - 1} weitere)` : '';
  toast(`Neues Abzeichen: ${top.name} (${top.tierLabel})${extra}`, { label: 'Ansehen', run: () => { location.hash = '#/abzeichen'; } }, 5000);
}
function scheduleFriendsPublish() {
  if (FriendsNet.hasFriends()) FriendsNet.schedulePublish((f) => FriendsUI.buildSnapshotFor(f, friendsCtx()));
}

function renderTabbar(page) {
  const tabs = [
    { href: '#/', label: 'Scannen', ic: icon.scan, on: page === '' || page === 'stapel' || page === 'schnaeppchen' },
    { href: '#/sammlung', label: 'Sammlung', ic: icon.cards, on: ['sammlung', 'karte', 'set', 'pokemon', 'album', 'wunsch'].includes(page) },
    { href: '#/freunde', label: 'Freunde', ic: icon.users, on: ['freunde', 'freund', 'tausch'].includes(page) },
    { href: '#/profil', label: 'Profil', ic: icon.user, on: ['profil', 'einstellungen', 'vitrine', 'verkaeufe', 'abzeichen'].includes(page) },
  ];
  tabbar.innerHTML = tabs.map((t) => `<a href="${t.href}" ${t.on ? 'aria-current="page"' : ''}>${t.ic}<span>${t.label}</span></a>`).join('');
}

function render() {
  const { page, arg } = parseRoute();
  const key = `${page}/${arg}`;
  const changed = key !== routeKey;
  routeKey = key;
  document.body.classList.toggle('no-tabbar', page === 'scan' || page === 'sealed-scan');
  renderTabbar(page);
  // Scan-Ansicht anders verlassen (z. B. Zurück-Wischen): Der Scan läuft im Hintergrund weiter
  if (page !== 'scan' && scan?.viewed) { scan.viewed = false; sendScanToBackground(scan); }
  // Stapel verlassen, während er noch arbeitet: sagen, dass nichts verloren geht
  if (lastPage === 'stapel' && page !== 'stapel' && batch && !batch.stopped
    && batch.items.some((x) => ['wait', 'reading', 'matching', 'reread'].includes(x.status))) {
    toast('Der Stapel läuft im Hintergrund weiter. Unten antippen, um ihn wieder zu öffnen.', { label: 'Öffnen', run: () => { location.hash = '#/stapel'; } }, 5000);
  }
  lastPage = page;
  updateJobsPill();
  let html;
  if (page === 'sammlung') html = viewCollection();
  else if (page === 'karte') html = viewCard(arg);
  else if (page === 'freunde') html = FriendsUI.viewFriends(friendsCtx());
  else if (page === 'freund') html = FriendsUI.viewFriendDetail(arg, friendsCtx());
  else if (page === 'tausch') html = Trade.viewTrade(arg, tradeCtx());
  else if (page === 'verkaeufe') html = Sales.viewSales(salesCtx());
  else if (page === 'abzeichen') {
    const ev = evalAllBadges();
    html = Badges.viewBadges(ev, { filter: badgeFilter, equipped: equippedBadges(ev), icon });
  }
  else if (page === 'profil') html = viewProfile();
  else if (page === 'einstellungen') html = viewSettings();
  else if (page === 'schnaeppchen') html = viewDeals();
  else if (page === 'preise') html = viewPrices();
  else if (page === 'set') html = viewSet(arg);
  else if (page === 'pokemon') html = viewDex(arg);
  else if (page === 'album') html = viewAlbum(arg);
  else if (page === 'vitrine') html = viewShowcaseEdit(arg);
  else if (page === 'scan') html = viewScan();
  else if (page === 'wunsch') html = viewWish(arg);
  else if (page === 'stapel') html = viewBatch();
  else if (page === 'sealed-scan') html = viewSealedScan();
  else html = viewStart();
  if (html === null) return; // Ansicht hat umgeleitet
  if (changed) {
    app.innerHTML = html;
  } else {
    // Gleiche Seite: nur ändern, was sich geändert hat, damit Bilder nicht neu laden und flackern
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    morphChildren(app, tpl.content);
  }
  afterRender(page);
  if (changed) window.scrollTo(0, 0);
}

// Kleiner DOM-Abgleich: gleiche Knoten bleiben stehen, nur Text und Attribute werden angepasst
function morph(a, b) {
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.replaceWith(b); return; }
  if (a.nodeType === Node.TEXT_NODE || a.nodeType === Node.COMMENT_NODE) {
    if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue;
    return;
  }
  if (a.nodeType !== Node.ELEMENT_NODE) return;
  // Kartenbilder nie in-place auf eine andere URL umhängen (sonst zeigt imgPool ein falsches Bild)
  if (a.nodeName === 'IMG') {
    if (a.dataset.src0 && a.dataset.src0 === b.dataset.src0) return;
    a.replaceWith(b);
    return;
  }
  if (a.isEqualNode(b)) return;
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  if (a === document.activeElement && (a.nodeName === 'INPUT' || a.nodeName === 'TEXTAREA')) return;
  morphChildren(a, b);
}
function morphChildren(a, b) {
  const ac = [...a.childNodes];
  const bc = [...b.childNodes];
  if (ac.length !== bc.length) {
    // Unterschiedlich viele Kinder: so viele wie möglich abgleichen, Rest anhängen oder entfernen
    const n = Math.min(ac.length, bc.length);
    for (let i = 0; i < n; i += 1) morph(ac[i], bc[i]);
    for (let i = n; i < bc.length; i += 1) a.appendChild(bc[i]);
    for (let i = n; i < ac.length; i += 1) ac[i].remove();
    return;
  }
  for (let i = 0; i < ac.length; i += 1) morph(ac[i], bc[i]);
}

function goBack(fallback) {
  if (navCount > 0) history.back();
  else location.hash = fallback;
}

// ---------- Startseite

function viewStart() {
  document.title = 'Cultor TCG';
  const date = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  const name = (prefs.profile.name || '').trim().split(/\s+/)[0];
  const running = batch?.items.length ? `${batch.items.filter((x) => x.status === 'done').length}/${batch.items.length}` : '';
  const games = Games.GAMES.filter((g) => gameAll(g.id).length);
  const weekAgo = new Date(Date.now() - 7 * DAY).toISOString();
  return `
    <header class="start-head">
      <p class="eyebrow">${esc(date)}</p>
      <h1 class="display">${name ? `Hallo ${esc(name)}` : 'Hallo!'}</h1>
      ${cards.length ? '' : '<p class="hero-sub">Fotografier eine Karte, den Rest macht die App.</p>'}
    </header>
    ${cards.length ? valueCard() : ''}
    <div class="start-actions">
      <button class="sa main" type="button" data-act="camera">${icon.scan}<b>Karte scannen</b><span>Pokémon, One Piece, Yu-Gi-Oh!</span></button>
      <button class="sa" type="button" data-act="price-check">${icon.tag}<b>Preis checken</b><span>nicht speichern</span></button>
      <a class="sa" href="#/stapel">${icon.stack}<b>Stapel</b><span>${running ? `läuft · ${running}` : 'mehrere'}</span></a>
      <button class="sa" type="button" data-act="search-new">${icon.search}<b>Suchen</b><span>ohne Foto</span></button>
    </div>
    <p class="start-pick"><button class="link-btn quiet" type="button" data-act="pick">${icon.image}Foto aus der Mediathek wählen</button></p>

    ${AI.hasKey() ? '' : `<div class="notice">${icon.key}<div><p>Zum Erkennen brauchst du einen kostenlosen Gemini-Schlüssel, so wie bei Cultor Flora.</p>
      <button class="link-btn" type="button" data-act="key">Jetzt einrichten</button></div></div>`}
    ${duePricesNotice()}
    ${wishHitsNotice()}
    ${dealsSection()}
    ${backupNotice()}

    ${games.map((g) => {
      const list = gameAll(g.id);
      const week = list.filter((c) => (c.createdAt || '') >= weekAgo).length;
      return `<section class="start-sec">
        <h2 class="sec-head">${gameBadge(g.id, 'sm')}<span>Neu bei ${esc(g.name)}</span>${week ? `<small>· ${week} diese Woche</small>` : ''}
          <a href="#/sammlung" data-act="open-game" data-game="${g.id}">Alle</a></h2>
        <div class="recent-row">${list.slice(0, 10).map(tile).join('')}</div></section>`;
    }).join('')}
    ${moversStrip()}`;
}

// Cardmarket verlangt, dass Nutzer offen erfahren, woher die Preise kommen
const PRICE_NOTE = Offers.enabled()
  ? 'Preise: günstigstes Cardmarket-Angebot in Sprache und Zustand deiner Karte. Wo es noch fehlt, der Trendpreis von heute.'
  : 'Preise: Cardmarket, einmal am Tag abgeglichen (bei manchen Karten TCGplayer).';
const priceNote = (cls = '') => `<p class="muted small price-note ${cls}">${PRICE_NOTE}</p>`;

// Wertkarte oben auf der Startseite: Gesamtwert und Veränderung
function dayChange() {
  const today = todayISO();
  let then = 0;
  let now = 0;
  let since = '';
  let read = false;
  for (const c of cards) {
    const p = c.price;
    // Zählt das Angebot in Sprache und Zustand, ändert sich der Wert nur an dem Tag, an dem es abgelesen wurde
    if (isExact(c)) {
      const x = unitPrice(c).value;
      const m = localDay(exactOf(c).at) === today ? exactChange(c) : null;
      then += (m ? m.from : x) * qtyOf(c);
      now += x * qtyOf(c);
      read ||= !!m;
      continue;
    }
    if (!p?.value) continue;
    const h = (c.history || []).filter((x) => x.c === p.currency && x.d < today && Number.isFinite(x.v));
    const last = h[h.length - 1];
    if (!last) continue;
    then += Games.toEur(last.v, p.currency) * qtyOf(c);
    now += Games.toEur(p.value, p.currency) * qtyOf(c);
    if (last.d > since) since = last.d;
  }
  if (!then || !(since || read)) return null;
  return { diff: now - then, pct: (now - then) / then, label: read ? 'seit dem letzten Stand' : sinceText(since) };
}
const sinceText = (d) => (d === localDay(Date.now() - DAY) ? 'seit gestern' : `seit ${fmtDate(d, { day: 'numeric', month: 'numeric' })}`);
function valueCard() {
  const hidden = prefs.hideValue;
  const ch = dayChange();
  const dir = ch && Math.abs(ch.pct) >= 0.0005 ? (ch.pct > 0 ? 'up' : 'down') : 'flat';
  const nGames = Games.GAMES.filter((g) => gameAll(g.id).length).length;
  const nSealed = countOf(cards.filter(isSealed));
  return `<div class="value-card" data-act="value-history">
    <div class="vc-top"><span>Deine Sammlung</span>
      <button class="vc-eye" type="button" data-act="toggle-value" aria-pressed="${hidden}" aria-label="${hidden ? 'Wert anzeigen' : 'Wert ausblenden'}">${hidden ? icon.eyeOff : icon.eye}</button></div>
    <button class="vc-value" type="button" data-act="value-history" aria-label="${hidden ? 'Wertverlauf, Wert ist ausgeblendet' : `Gesamtwert ${esc(fmtMoney(totalValue(cards)))}. Wertverlauf ansehen`}"><span>${hidden ? `${HIDDEN} €` : esc(fmtMoney(totalValue(cards)))}</span><small>Verlauf ${icon.chevron}</small></button>
    <div class="vc-bottom"><span>${plural(countOf(onlyCards()), 'Karte', 'Karten')}${nSealed ? ` · ${nSealed} Sealed` : ''}${nGames > 1 ? ` in ${nGames} Spielen` : ''}</span>
      ${ch ? `<a class="vc-move ${dir}" href="#/sammlung" data-act="open-collection" data-view="kurse"><span aria-hidden="true">${dir === 'up' ? '▲' : dir === 'down' ? '▼' : '●'}</span> ${esc(fmtPct(ch.pct).replace(/^[+−-]/, ''))} ${esc(ch.label)}</a>` : ''}</div>
  </div>${priceNote('vc-note')}`;
}

// Größter Gewinner und Verlierer
function moversStrip() {
  const moves = cards.map((c) => ({ c, m: isExact(c) ? exactChange(c) : priceChange(c, '1') || priceChange(c, 'last') || priceChange(c, '7') })).filter((x) => x.m && Math.abs(x.m.pct) >= 0.005);
  if (!moves.length) return '';
  moves.sort((a, b) => b.m.pct - a.m.pct);
  const top = moves[0].m.pct > 0 ? moves[0] : null;
  const low = moves[moves.length - 1].m.pct < 0 ? moves[moves.length - 1] : null;
  const item = (x) => {
    const up = x.m.pct > 0;
    const eurDiff = Games.toEur(x.m.diff, x.m.currency);
    return `<a class="mv-card" href="#/karte/${esc(x.c.id)}"><span class="mv-img">${cardImg(thumbSrc(x.c))}</span>
      <span class="mv-info"><b>${esc(x.c.name)}</b><span class="move ${up ? 'up' : 'down'}"><span aria-hidden="true">${up ? '▲' : '▼'}</span> ${esc(fmtPct(x.m.pct))} · ${esc(signMoney(eurDiff, 'EUR'))}</span><small>${esc(fmtPrice(x.m.to, x.m.currency))}</small></span></a>`;
  };
  return `<section class="start-sec"><h2 class="sec-head"><span>Zuletzt bewegt</span><a href="#/sammlung" data-act="open-collection" data-view="kurse">Kurse</a></h2>
    <div class="mv-row">${[top, low].filter(Boolean).map(item).join('')}</div></section>`;
}

// ---------- Preise holen und einfügen (js/offers.js, ablesen/cultor-preise.js)

const minutes = (n) => { const m = Math.round((n * 4) / 60); return !m ? 'ein paar Sekunden' : m === 1 ? 'etwa eine Minute' : `etwa ${m} Minuten`; };
const HOW = (n) => [
  'Auf der Cardmarket-Seite auf Teilen tippen (Quadrat mit Pfeil, manchmal hinter den drei Punkten), dann auf „Cultor Preise“. Steht es nicht gleich da, hilft „Mehr anzeigen“.',
  n > 1 ? `Warten, bis „Fertig“ dasteht, das dauert ${minutes(n)}. Dann „Kopieren“.` : 'Kurz warten, dann „Kopieren“.',
  'Zurück in Cultor TCG auf „Einfügen“ tippen und „Einsetzen“ bestätigen.',
];
const PASTE_KEY = 'karten.ablesenOffen'; // Startet das iPhone die App zwischendurch neu, liegt das Blatt wieder bereit
// n: Karten in diesem Durchgang, 0 = der Text wird von Hand eingesetzt
function openPasteSheet(n) {
  ls.set(PASTE_KEY, n ? String(n) : '');
  openSheet(`
    <h2 class="sheet-title">${n === 1 ? 'Preis einfügen' : 'Preise einfügen'}</h2>
    ${n ? `<ol class="steps-help">${HOW(n).map((t) => `<li>${esc(t)}</li>`).join('')}</ol>` : '<p class="sheet-sub">Halte das Feld gedrückt und tipp auf „Einsetzen“.</p>'}
    <label class="field" data-manual ${n ? 'hidden' : ''}><span>Kopierter Text</span><textarea name="text" rows="3" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea></label>
    <p class="form-error" data-err></p>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Einfügen</button></div>`, (form) => {
    form.closest('dialog').addEventListener('close', () => ls.set(PASTE_KEY, ''), { once: true });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = form.querySelector('[data-err]');
      const manual = form.querySelector('[data-manual]');
      let text = form.text.value;
      if (manual.hidden) {
        try { text = await navigator.clipboard.readText(); } catch {
          manual.hidden = false;
          err.textContent = 'Die App durfte nicht nachsehen. Halte das Feld gedrückt und tipp auf „Einsetzen“.';
          return;
        }
      }
      try { await takePrices(text); } catch (ex) { err.textContent = ex.message; }
    });
  });
}
async function takePrices(text) {
  const list = Offers.read(text);
  const got = await applyPrices(list);
  if (!got.length) throw new Error('Diese Preise gehören zu keiner Karte in deiner Sammlung.');
  closeSheet();
  render();
  const c = list.length === 1 ? got[0] : null;
  const left = duePrices().length;
  toast(c ? (isExact(c) ? `${c.name}: ${priceText(c)}` : `${c.name}: gerade kein Angebot auf ${langName(langOf(c))} ab ${conditionName(Offers.condOf(c.condition))}`)
    : `${plural(list.length, 'Preis', 'Preise')} übernommen.${left ? ` ${plural(left, 'Karte fehlt', 'Karten fehlen')} noch.` : ''}`,
  !c && left ? { label: 'Weiter', run: () => { location.hash = '#/preise'; } } : null, 6000);
}

// Hinweis auf der Startseite, solange Preise fehlen oder älter als eine Woche sind
function duePricesNotice() {
  const jobs = Offers.enabled() ? duePrices() : [];
  if (!jobs.length) return '';
  return `<div class="notice">${icon.tag}<div><p>${jobs.length === 1 ? 'Bei einer Karte fehlt der aktuelle Preis' : `Bei ${jobs.length} Karten fehlt der aktuelle Preis`} nach Sprache und Zustand.</p>
    ${pricesLink(jobs, jobs.length > Offers.MAX ? `Die ersten ${Offers.MAX} holen` : 'Jetzt holen', 'link-btn')}</div></div>`;
}

let priceScript = ''; // vorher laden: Kopieren klappt auf dem iPhone nur direkt nach dem Tipp
function viewPrices() {
  document.title = 'Genaue Preise · Cultor TCG';
  if (!priceScript) fetch('./ablesen/cultor-preise.js').then((r) => (r.ok ? r.text() : '')).then((t) => { priceScript = t; }).catch(() => {});
  const setup = `<ol class="setup">
      <li><b>Code kopieren</b><button class="btn ghost small" type="button" data-act="prices-copy">Kopieren</button></li>
      <li><b>Kurzbefehl anlegen</b><span>Der Knopf öffnet einen neuen Kurzbefehl. Such dort „JavaScript auf Webseite ausführen“ und tipp darauf. Lösch den Beispieltext und setz den Code ein.</span>
        <a class="btn ghost small" href="shortcuts://create-shortcut">Neuer Kurzbefehl</a></li>
      <li><b>Ins Teilen-Menü holen</b><span>Tipp oben auf den Namen und nenn ihn „Cultor Preise“. Tipp dann auf das kleine i und schalte „Im Share-Sheet anzeigen“ ein.</span></li>
      <li><b>Skripte erlauben</b><span>iPhone-Einstellungen, Apps, Kurzbefehle, Erweitert: „Ausführen von Skripten erlauben“ einschalten.</span></li>
    </ol>
    <p class="muted small">Beim ersten Mal fragt das iPhone, ob der Kurzbefehl auf Cardmarket zugreifen darf: „Immer erlauben“. Anmelden musst du dich dort nicht.</p>
    <p class="muted small">Gut zu wissen: Cardmarket hat dem Ablesen nicht ausdrücklich zugestimmt. Im schlimmsten Fall sperrt es dein Konto dort. Fragt Cardmarket nach oder bittet um eine Pause, hört der Kurzbefehl sofort auf.</p>`;
  const top = `<div class="top-bar"><button class="glass-btn" type="button" data-act="back-profile" aria-label="Zurück">${icon.back}</button></div>
    <header class="page-hero"><div><h1 class="display">Genaue Preise</h1>
      <p class="muted">Das günstigste Angebot auf Cardmarket in Sprache und Zustand deiner Karte. Dein iPhone liest es dort ab, kostenlos und ohne Konto.</p></div></header>`;
  if (!Offers.enabled()) {
    return `${top}
    <h2 class="sub-title">Einmal einrichten, etwa 5 Minuten</h2>
    ${setup}
    <div class="btn-col"><button class="btn primary block" type="button" data-act="prices-on">Fertig, einschalten</button></div>`;
  }
  const all = [...cards, ...wishes()].filter((c) => wantsExact(c) && offerKey(c));
  const fresh = all.filter((c) => !Offers.isDue(c.offers, offerKey(c), c.condition)).length;
  const jobs = duePrices();
  const now = Math.min(jobs.length, Offers.MAX);
  const noLang = cards.filter((c) => wantsExact(c) && !langOf(c)).length;
  return `${top}
    <p>${!all.length ? 'Noch keine Karte mit Sprache und Cardmarket-Seite.' : jobs.length ? `<b>${fresh} von ${all.length}</b> Karten haben einen genauen Preis, der höchstens 7 Tage alt ist.` : `Alle ${all.length} Karten haben einen aktuellen genauen Preis.`}</p>
    ${jobs.length ? `<ol class="steps-help">${['„Preise holen“ tippen, Cardmarket geht auf.', ...HOW(now)].map((t) => `<li>${esc(t)}</li>`).join('')}</ol>` : ''}
    <div class="btn-col">
      ${jobs.length ? pricesLink(jobs, now === 1 ? 'Preis holen' : `Preise holen (${now} ${jobs.length > now ? `von ${jobs.length} ` : ''}Karten)`) : ''}
      <button class="btn outline block" type="button" data-act="prices-paste">Einfügen</button>
    </div>
    ${jobs.length > now ? `<p class="muted small">Pro Durchgang sind es höchstens ${Offers.MAX} Karten, die wertvollsten zuerst.</p>` : ''}
    ${noLang ? `<p class="muted small">Bei ${plural(noLang, 'Karte', 'Karten')} fehlt die Sprache, dort bleibt es beim Trendpreis.</p>` : ''}
    <details class="privacy-box"><summary><span class="priv-k">${icon.info}<span>Kurzbefehl neu einrichten</span></span>${icon.chevron}</summary><div class="privacy-body">${setup}</div></details>
    <div class="btn-col"><button class="link-btn danger" type="button" data-act="prices-off">Ausschalten, wieder Trendpreise zeigen</button></div>`;
}

// ---------- Schnäppchen-Alarm (auffällige Angebote über alle Karten, js/deals.js)

let dealsRequested = false;
let dealsShown = 60;
function ensureDeals() {
  if (dealsRequested || Deals.loaded()) return;
  dealsRequested = true;
  Deals.load().then((d) => { if (d && ['', 'schnaeppchen'].includes(parseRoute().page)) render(); });
}
const pctOff = (d) => `−${Math.round(d.off * 100)} %`;
function dealRow(d, p) {
  return `<a class="deal" href="${esc(Deals.cardmarketUrl(d, p))}" target="_blank" rel="noopener">
    ${gameBadge(d.game)}
    <span class="deal-info"><span class="deal-top"><b>${esc(d.name)}</b><span class="deal-pct">${esc(pctOff(d))}</span></span>
      <small>${esc([d.exp, Games.gameName(d.game)].filter(Boolean).join(' · '))}</small>
      <span class="deal-price">ab <b>${esc(fmtMoney(d.low))}</b> · üblich <s>${esc(fmtMoney(d.usual))}</s></span>
      <small>${d.fresh ? `Gestern noch ab ${esc(fmtMoney(d.before))}` : 'Schon länger günstig'}</small></span>
    ${icon.external}</a>`;
}
function dealsSection() {
  const p = Deals.getPrefs();
  if (!p.on) return '';
  ensureDeals();
  const list = Deals.matches(p);
  const data = Deals.loaded();
  // Auch ohne Treffer sichtbar, damit man die Einstellungen findet
  const empty = !data ? 'Schnäppchen werden geladen …'
    : data.deals?.length === 0 && !Object.values(data.cardmarket || {}).some(Boolean) ? 'Die ersten Schnäppchen kommen mit dem nächsten Preisabgleich am Morgen.'
      : 'Heute ist nichts auffällig günstig.';
  return `<section class="start-sec deals-sec"><h2 class="sec-head"><span>Schnäppchen heute</span>${list.length ? `<small>· ${list.length} auffällig</small>` : ''}
      <a href="#/schnaeppchen">${list.length ? 'Alle' : 'Einstellungen'}</a></h2>
    ${list.length ? `<div class="deal-list">${list.slice(0, 3).map((d) => dealRow(d, p)).join('')}</div>` : `<a class="deal deal-empty" href="#/schnaeppchen">${icon.tag}<span class="deal-info"><span>${esc(empty)}</span><small>Antippen für Einstellungen</small></span>${icon.chevron}</a>`}</section>`;
}
function viewDeals() {
  document.title = 'Schnäppchen · Cultor TCG';
  ensureDeals();
  const p = Deals.getPrefs();
  const data = Deals.loaded();
  const list = p.on ? Deals.matches(p) : [];
  const gamesTxt = p.games.length === Games.GAMES.length ? 'Alle' : p.games.length ? p.games.map((g) => Games.gameName(g)).join(', ') : 'Keins';
  const when = data?.updated ? fmtDate(data.updated) : '';
  let body;
  if (!p.on) body = '<p class="muted">Der Schnäppchen-Alarm ist aus.</p>';
  else if (!data) body = '<p class="muted">Schnäppchen werden geladen …</p>';
  else if (!list.length) body = `<p class="muted">Heute ist nichts auffällig${p.level === 'strict' || p.min >= 50 ? '. Mit lockereren Einstellungen findest du mehr' : ''}.</p>`;
  else body = `<div class="deal-list">${list.slice(0, dealsShown).map((d) => dealRow(d, p)).join('')}</div>${list.length > dealsShown ? `<button class="set-row" type="button" data-act="deals-more"><span class="k">Mehr anzeigen</span><span class="v">${list.length - dealsShown} weitere${icon.chevron}</span></button>` : ''}`;
  return `
    <div class="top-bar"><button class="glass-btn" type="button" data-act="back-home" aria-label="Zurück">${icon.back}</button></div>
    <header class="page-hero"><div><h1 class="display">Schnäppchen</h1>
      <p class="muted">Auffällige Angebote über alle Karten auf Cardmarket${when ? `, Stand ${esc(when)}` : ''}.</p></div></header>
    <div class="set-list">
      <button class="set-row" type="button" data-act="deals-refresh"><span class="k">${icon.refresh || icon.sparkle}Jetzt aktualisieren</span><span class="v">${when ? esc(when) : ''}${icon.chevron}</span></button>
      <button class="set-row" type="button" data-act="deals-toggle" aria-pressed="${p.on}"><span class="k">${icon.tag}Schnäppchen-Alarm</span><span class="v">${p.on ? 'An' : 'Aus'}</span></button>
      ${p.on ? `<button class="set-row" type="button" data-act="deals-games"><span class="k">${icon.cards}Spiele</span><span class="v">${esc(gamesTxt)}${icon.chevron}</span></button>
      <button class="set-row" type="button" data-act="deals-min"><span class="k">${icon.star}Karten ab Wert</span><span class="v">${p.min} €${icon.chevron}</span></button>
      <button class="set-row" type="button" data-act="deals-level"><span class="k">${icon.filter}Wie streng</span><span class="v">${esc(Deals.levelName(p.level))}${icon.chevron}</span></button>
      <button class="set-row" type="button" data-act="deals-cond"><span class="k">${icon.sparkle}Mindestzustand</span><span class="v">${esc(Deals.condName(p.cond))}${icon.chevron}</span></button>
      <button class="set-row" type="button" data-act="deals-lang"><span class="k">${icon.globe}Sprache</span><span class="v">${esc(Deals.langName(p.lang))}${icon.chevron}</span></button>` : ''}
    </div>
    ${p.on && list.length ? `<h2 class="sub-title">${plural(list.length, 'Treffer', 'Treffer')}</h2>` : ''}
    ${body}
    <p class="muted small deals-note">So entsteht die Liste: Cardmarket veröffentlicht seine Preise einmal am Tag (nachts), morgens prüft die App alle Karten. Gezeigt wird, was seit gestern deutlich günstiger angeboten wird als üblich. Mit „Alles Günstige“ kommen auch Karten dazu, die schon länger weit unter dem üblichen Preis stehen (dort kann auch mal ein beschädigtes oder fremdsprachiges Angebot dabei sein). „Jetzt aktualisieren“ holt den neuesten Stand, falls er schon da ist.
      „ab“ ist das günstigste Angebot, egal in welchem Zustand oder welcher Sprache. Ein Tipp öffnet Cardmarket schon gefiltert auf deinen Mindestzustand und deine Sprache: Dort siehst du, ob das Schnäppchen für dich wirklich da ist.</p>`;
}

// Wünsche unter dem Zielpreis
function wishHitsNotice() {
  const hits = wishes().filter(wishHit);
  if (!hits.length) return '';
  const w = hits[0];
  return `<div class="notice wish-notice">${icon.heart}<div><p>${hits.length === 1
    ? `<b>${esc(w.name)}</b> ist unter deinem Zielpreis: ${esc(fmtMoney(value(w)))} statt höchstens ${esc(fmtMoney(wishTarget(w)))}.`
    : `${hits.length} Karten auf deiner Wunschliste sind unter deinem Zielpreis.`}</p>
    <a class="link-btn" href="${hits.length === 1 ? `#/wunsch/${esc(w.id)}` : '#/sammlung'}" ${hits.length === 1 ? '' : `data-act="open-wishes" data-game="${esc(gameOf(w))}"`}>Ansehen</a></div></div>`;
}

// Backup-Ampel & Erinnerung: Die Sammlung liegt nur auf diesem Gerät
const DAY = 86400000;
function backupStatus() {
  const total = countOf(cards);
  const atIso = ls.get('karten.backupAt', '');
  const at = Date.parse(atIso) || 0;
  const savedCount = Number(ls.get('karten.backupCount', '0')) || 0;
  const days = at ? Math.max(0, Math.floor((Date.now() - at) / DAY)) : null;
  const createdAfter = at ? cards.filter((c) => Date.parse(c.createdAt || '') > at).length : total;
  const newCount = at ? Math.max(createdAfter, Math.max(0, total - savedCount)) : total;
  if (!total) return { level: 'empty', days, newCount: 0, at: '', short: 'Noch keine Karten' };
  if (!at) return { level: total >= 3 ? 'bad' : 'warn', days: null, newCount: total, at: '', short: 'Noch nie' };
  let level = 'ok';
  if (days >= 30 || newCount >= 15) level = 'bad';
  else if (days >= 14 || newCount >= 5) level = 'warn';
  const datePart = fmtDate(atIso, { day: 'numeric', month: 'numeric' });
  const short = level === 'ok'
    ? `Aktuell (${datePart})`
    : newCount >= 5
      ? `${newCount} neu seit ${datePart}`
      : `Vor ${days} Tagen`;
  return { level, days, newCount, at: atIso, short };
}
function backupDue() {
  if (countOf(cards) < 3) return false;
  const snooze = Date.parse(ls.get('karten.backupSnooze', '')) || 0;
  if (Date.now() - snooze < 7 * DAY) return false;
  const st = backupStatus();
  return !st.at || st.days >= 30 || st.newCount >= 15;
}
function backupNotice() {
  if (!backupDue()) return '';
  const st = backupStatus();
  const reason = !st.at
    ? 'Du hast noch keine Sicherung.'
    : st.days >= 30 && st.newCount > 0
      ? `Letzte Sicherung vor ${st.days} Tagen (${st.newCount} neue Einträge).`
      : st.days >= 30
        ? `Letzte Sicherung vor ${st.days} Tagen.`
        : `${st.newCount} neue Einträge seit der letzten Sicherung.`;
  return `<div class="notice backup-notice">${icon.shield}<div><p>Deine ${plural(countOf(cards), 'Karte', 'Karten')} liegen nur auf diesem Gerät. ${esc(reason)} Mit 1 Tipp sichern.</p>
    <div class="notice-btns"><button class="link-btn" type="button" data-act="export">Jetzt sichern</button><button class="link-btn quiet" type="button" data-act="backup-later">Später</button></div></div></div>`;
}

// ---------- Scannen

let scan = null;
let nextPriceOnly = false; // „Preis checken“: das nächste Kamerafoto nur ansehen, nicht speichern

function startScan(file, { priceOnly = false } = {}) {
  if (!file) return;
  if (!AI.hasKey()) {
    openKeySheet(() => startScan(file, { priceOnly }));
    return;
  }
  // Läuft der vorige Scan noch (oder wartet er auf Hilfe), arbeitet er im Hintergrund weiter
  if (scan) sendScanToBackground(scan);
  scan = { file, status: 'reading', photoUrl: URL.createObjectURL(file), ai: null, candidates: [], savedId: null, priceOnly };
  if (location.hash !== '#/scan') location.hash = '#/scan';
  else render();
  runScan(scan);
}

// ---------- Scannen im Hintergrund (wie der Link-Import in Culina)
// Das X oder „Im Hintergrund weitermachen“ schließt nur die Ansicht. Der Scan läuft weiter, unten zeigt
// eine kleine Leiste den Stand, und ist die Karte fertig, kommt ein Hinweis mit „Ansehen“.
const bgScans = []; // Scans, die gerade nicht angezeigt werden: noch in Arbeit oder warten auf Hilfe
const scanBusy = (s) => s?.status === 'reading' || s?.status === 'matching';
const scanNeedsHelp = (s) => ['choose', 'nomatch', 'notcard', 'error'].includes(s?.status);
const viewingScan = (s) => !!s && scan === s && parseRoute().page === 'scan';
const alive = (s) => !!s && !s.cancelled;
function dropScan(s) {
  if (!s) return;
  s.cancelled = true;
  const i = bgScans.indexOf(s);
  if (i >= 0) bgScans.splice(i, 1);
  if (s.photoUrl) URL.revokeObjectURL(s.photoUrl);
  if (scan === s) scan = null;
  updateJobsPill();
}
function sendScanToBackground(s) {
  if (!s) return;
  if (scan === s) scan = null;
  if (scanBusy(s) || scanNeedsHelp(s)) { if (!bgScans.includes(s)) bgScans.push(s); } else dropScan(s);
  updateJobsPill();
}
function openBgScan(s) {
  if (!s || s.cancelled) return;
  if (scan && scan !== s) sendScanToBackground(scan);
  const i = bgScans.indexOf(s);
  if (i >= 0) bgScans.splice(i, 1);
  s.viewed = false;
  scan = s;
  if (location.hash !== '#/scan') location.hash = '#/scan';
  else render();
}
// Fertig, während man woanders in der App war: Bescheid geben
function notifyBgScan(s) {
  if (s.status === 'done') {
    const i = bgScans.indexOf(s);
    if (i >= 0) bgScans.splice(i, 1);
    const c = byId(s.savedId);
    const price = priceText(c) ? ` · ${priceText(c)}` : '';
    toast(`${c?.name || 'Karte'} ${s.merged ? 'als weiteres Exemplar gezählt' : 'gespeichert'}${price}`, { label: 'Ansehen', run: () => openBgScan(s) }, 7000);
  } else if (s.status === 'priced' || s.status === 'pricedMany') {
    const i = bgScans.indexOf(s);
    if (i >= 0) bgScans.splice(i, 1);
    const text = s.status === 'priced'
      ? `${s.preview?.name || 'Karte'} · ${priceText(s.preview) || 'kein Preis'}`
      : `${s.list.length} Karten · zusammen ${fmtMoney(s.list.reduce((t, x) => t + (value(x.c) || 0), 0))}`;
    toast(text, { label: 'Ansehen', run: () => openBgScan(s) }, 7000);
  } else if (s.status === 'later') {
    const i = bgScans.indexOf(s);
    if (i >= 0) bgScans.splice(i, 1);
    toast('Die Gratis-Scans für heute sind verbraucht. Das Foto wird morgen von selbst erkannt.', null, 7000);
  } else if (scanNeedsHelp(s)) {
    toast(s.status === 'error' ? 'Eine Karte konnte nicht erkannt werden' : 'Eine Karte braucht deine Hilfe', { label: 'Öffnen', run: () => openBgScan(s) }, 7000);
  }
  updateJobsPill();
}

// Kleine Leiste über der Menüleiste: was im Hintergrund läuft oder Hilfe braucht
const jobsPill = document.createElement('button');
jobsPill.type = 'button';
jobsPill.className = 'jobs-pill';
jobsPill.hidden = true;
document.body.appendChild(jobsPill);
let jobsPillRun = null;
jobsPill.addEventListener('click', () => jobsPillRun?.());
function updateJobsPill() {
  const page = parseRoute().page;
  const busy = bgScans.filter(scanBusy);
  const help = bgScans.filter(scanNeedsHelp);
  const showBatch = !!batch && page !== 'stapel';
  const parked = showBatch && batch.stopped && batch.daily ? batch.items.filter((x) => x.status === 'wait').length : 0;
  const bOpen = showBatch && !parked ? batch.items.filter((x) => ['wait', 'reading', 'matching', 'reread'].includes(x.status)).length : 0;
  const bHelp = showBatch ? batch.items.filter((x) => ['check', 'choose', 'nomatch', 'notcard', 'error', 'sealed'].includes(x.status)).length : 0;
  const n = busy.length + bOpen;
  let text = '';
  let spin = false;
  if (n) {
    text = n === 1 ? 'Karte wird erkannt …' : `${n} Karten werden erkannt …`;
    spin = true;
    jobsPillRun = busy.length && !bOpen ? () => openBgScan(busy[0]) : bOpen && !busy.length ? () => { location.hash = '#/stapel'; } : () => openBgScan(busy[0]);
  } else if (help.length) {
    text = help.length === 1 ? 'Eine Karte braucht deine Hilfe' : `${help.length} Karten brauchen deine Hilfe`;
    jobsPillRun = () => openBgScan(help[0]);
  } else if (parked) {
    text = `${plural(parked, 'Foto wartet', 'Fotos warten')} auf morgen`;
    jobsPillRun = () => { location.hash = '#/stapel'; };
  } else if (bHelp) {
    text = bHelp === 1 ? 'Stapel: 1 Karte bitte prüfen' : `Stapel: ${bHelp} Karten bitte prüfen`;
    jobsPillRun = () => { location.hash = '#/stapel'; };
  }
  const hide = !text || page === 'scan' || page === 'sealed-scan';
  jobsPill.hidden = hide;
  if (!hide) jobsPill.innerHTML = `${spin ? '<span class="jobs-spin" aria-hidden="true"></span>' : icon.info}<span>${esc(text)}</span>`;
}

async function runScan(s) {
  try {
    if (!s.aiBlob) s.aiBlob = await Img.prepareForAi(s.file, Img.FULL_PHOTO_SIDE);
    if (!alive(s)) return;
    if (!s.ai) {
      const { cards: found, sealed } = await AI.identifyCards(s.aiBlob);
      if (!alive(s)) return;
      // Versiegeltes Produkt statt Karte: gleich im Sealed-Katalog weitersuchen, ohne zweites Lesen
      if (!found.length && sealed.length === 1) { sealedFromScan(s, sealed[0]); return; }
      if (sealed.length && found.length !== 1) {
        const show = viewingScan(s);
        const { file } = s;
        dropScan(s);
        await addCutCards(file, found, { navigate: show, sealed });
        toast(`${found.length + sealed.length} Produkte auf dem Foto gefunden. Sie stehen im Stapel.`, show ? null : { label: 'Stapel öffnen', run: () => { location.hash = '#/stapel'; } }, 7000);
        return;
      }
      if (!found.length) { s.ai = { isCard: false, problem: '' }; s.status = 'notcard'; }
      // Mehrere Karten auf dem Foto: jede ausschneiden und im Stapel einzeln erkennen
      else if (found.length > 1 && s.priceOnly) {
        // Preis checken mit mehreren Karten (z. B. Mappe eines Freundes): nur Preise zeigen, nichts speichern
        s.found = found;
        s.status = 'matching';
        if (viewingScan(s)) render(); else updateJobsPill();
        s.list = await Promise.all(found.map(async (ai) => {
          try {
            const m = await matchAi(ai);
            const d = m.best || m.guess || (m.candidates.length === 1 ? m.candidates[0] : null);
            const c = d ? await buildScanCard(ai, d, { id: `preview-${uuid()}`, qty: 1 }) : null;
            return { ai, c, sure: !!(m.sure && m.best) };
          } catch { return { ai, c: null, sure: false }; }
        }));
        if (!alive(s)) return;
        s.status = 'pricedMany';
      } else if (found.length > 1) {
        const { file } = s;
        const show = viewingScan(s);
        dropScan(s);
        await addCutCards(file, found, { navigate: show });
        if (show) toast(`${found.length} Karten auf dem Foto gefunden. Sie werden jetzt einzeln erkannt.`);
        else toast(`${found.length} Karten auf dem Foto gefunden. Sie werden im Stapel erkannt.`, { label: 'Stapel öffnen', run: () => { location.hash = '#/stapel'; } }, 7000);
        return;
      } else [s.ai] = found;
    }
    if (s.status !== 'notcard' && s.status !== 'pricedMany') {
      s.status = 'matching';
      if (viewingScan(s)) render(); else updateJobsPill();
      let m = await matchAi(s.ai);
      if (!alive(s)) return;
      // Nichts gefunden, oder Name und Nummer passen nicht zusammen: die Karte vergrößert noch einmal lesen
      if (!m.best && (!m.candidates.length || m.mismatch) && !s.reread) {
        s.reread = true;
        const again = await secondLook(s).catch(() => null);
        if (!alive(s)) return;
        if (again) { s.ai = again.ai; m = again.m; }
      }
      const { best, candidates } = m;
      s.candidates = candidates;
      s.guess = m.guess || null;
      if (best) await saveScan(best, s);
      else s.status = candidates.length ? 'choose' : 'nomatch';
    }
  } catch (ex) {
    if (!alive(s)) return;
    if (ex instanceof AI.AiError && ex.daily && s.priceOnly) {
      s.status = 'error';
      s.error = dailyLimitText();
    } else if (ex instanceof AI.AiError && ex.daily) {
      // Tageslimit: Foto merken und morgen von selbst erkennen (im Stapel)
      s.status = 'later';
      await parkScanPhoto(s.file).catch(() => {});
    } else {
      console.error(ex);
      s.status = 'error';
      s.error = ex.message || 'Unbekannter Fehler';
    }
  }
  if (!alive(s)) return;
  if (viewingScan(s)) render();
  else notifyBgScan(s);
}

// Zweiter Blick auf eine einzelne Karte: ausgeschnitten und vergrößert. Liefert { ai, m }, wenn es besser passt.
async function secondLook(s) {
  const crop = await Img.cutForReread(s.file, s.ai).catch(() => null);
  if (!crop) return null;
  const { card: ai2 } = await AI.identifyCard(await Img.prepareForAi(crop), { strong: true });
  if (!ai2.isCard) return null;
  const m = await matchAi(ai2);
  // box und corners gehören zum ganzen Foto, nicht zum Ausschnitt
  const ai = { ...ai2, box: s.ai.box, corners: s.ai.corners, rotation: s.ai.rotation };
  return m.best || m.guess || (m.candidates.length && !m.mismatch) ? { ai, m } : null;
}

// Vom normalen Scan (oder aus dem Stapel) in die Sealed-Erkennung: Das Produkt ist schon gelesen
function sealedFromScan(s, ai) {
  const show = viewingScan(s);
  const { file, priceOnly } = s;
  const open = () => startSealedScan(file, { ai, priceOnly });
  dropScan(s);
  if (show) open();
  else toast(`${ai.nameEn || ai.name || 'Sealed-Produkt'} erkannt`, { label: 'Ansehen', run: open }, 9000);
}

// Gelesene Karte in der passenden Datenbank suchen. Liefert { best, candidates, sure }:
// best = klarer Favorit, sure = so sicher, dass er ohne Nachfrage gespeichert werden darf.
function matchAi(ai) {
  const game = ai.game || 'pokemon';
  return game === 'onepiece' ? Games.findOnePiece(ai)
    : game === 'yugioh' ? Games.findYugioh(ai)
      : TCG.findCard(ai, prefs.lang);
}

// Felder einer gefundenen Karte übernehmen, je nach Spiel
function assignDetail(card, d, finish) {
  if (d.game && d.game !== 'pokemon') {
    const prevNameEn = card.nameEn || '';
    Object.assign(card, Games.cardFields(d));
    if (!card.nameEn && prevNameEn) card.nameEn = prevNameEn;
  } else {
    Object.assign(card, TCG.cardFields(d), { game: 'pokemon', priceData: null });
    card.variant = TCG.defaultVariant(d, finish || card.variant);
  }
  card.matched = true;
}

// Erkannte (oder ausgewählte) Karte speichern. Beim Korrigieren wird dieselbe Karte überschrieben.
async function saveScan(detail, s = scan) {
  if (s.priceOnly) {
    // Nur Preis ansehen: nichts speichern
    s.detail = detail;
    s.preview = await buildScanCard(s.ai, detail, { id: `preview-${uuid()}`, createdAt: new Date().toISOString(), qty: 1 });
    s.status = 'priced';
    return;
  }
  const card = await storeScanResult(s.ai, detail, s.savedId);
  s.savedId = card.id;
  s.status = 'done';
  autoOwnPhoto(card.id, s.aiBlob || s.file, s.ai);
}

// Gemeinsam für einzelnes Scannen und Stapel: aus KI-Ergebnis und Datenbank-Treffer eine Karte machen
async function storeScanResult(ai, detail, existingId = null) {
  const existing = existingId ? byId(existingId) : null;
  const card = existing || { id: uuid(), createdAt: new Date().toISOString(), qty: 1 };
  await buildScanCard(ai, detail, card);
  await DB.putCard(card);
  await loadCards();
  return byId(card.id) || card;
}
// Karte aus KI-Ergebnis und Datenbank-Treffer zusammenbauen, ohne sie zu speichern
// (auch für „Preis checken“, wo nichts in die Sammlung soll)
async function buildScanCard(ai, detail, card) {
  card.ai = ai ? { game: ai.game, name: ai.name, nameEn: ai.nameEn, number: ai.number, total: ai.total, setCode: ai.setCode, cardCode: ai.cardCode, language: ai.language } : null;
  const game = detail?.game || ai?.game || 'pokemon';
  card.nameEn = ai?.nameEn || card.nameEn || '';
  // Zustand: Schätzung der KI, solange man ihn nicht selbst festgelegt hat
  if (card.conditionBy !== 'user' && ai?.condition) Object.assign(card, { condition: ai.condition, conditionBy: ai.conditionBy || 'ai', conditionNote: ai.conditionNote || '' });
  // Die Sprache, die die KI auf der Karte erkannt hat, wird mit der Karte gespeichert
  const aiLang = TCG.LANGS.includes(ai?.language) ? ai.language : '';
  card.language = aiLang || card.language || detail?.lang || '';
  // Gefunden auf Englisch, die Karte ist aber z. B. deutsch: Namen und Set in ihrer Sprache holen
  if (detail && game === 'pokemon' && aiLang && detail.lang !== aiLang) {
    const own = await TCG.loadCard(detail.id, aiLang).catch(() => null);
    if (own) detail = own;
  }
  if (detail) {
    assignDetail(card, detail, ai?.finish);
    applyPrice(card, { resetHistory: true });
  } else {
    Object.assign(card, {
      game, tcgId: '', name: ai?.name || 'Unbekannte Karte', setName: ai?.setName || '', localId: '', setTotal: 0,
      image: '', pricing: null, variantsDetailed: [], variants: {}, variant: 'normal', price: null, history: [], matched: false,
    });
  }
  return card;
}

function viewScan() {
  if (!scan) { location.replace('#/'); return null; }
  document.title = 'Scannen · Cultor TCG';
  const s = scan;
  s.viewed = true;
  const top = `<div class="top-bar"><button class="glass-btn" type="button" data-act="scan-close" aria-label="Schließen">${icon.close}</button></div>`;
  const read = s.ai ? [s.ai.name, s.ai.cardCode || [s.ai.number, s.ai.total].filter(Boolean).join('/')].filter(Boolean).join(' · ') : '';

  if (s.status === 'reading' || s.status === 'matching') {
    const reading = s.status === 'reading';
    return `${top}
      <div class="scan-stage working">${cardImg(s.photoUrl, 'Dein Foto')}</div>
      <div class="scan-status">
        <h1>${reading ? 'Karte wird erkannt …' : 'Preis wird gesucht …'}</h1>
        ${reading ? '' : `<p>${esc(read)}</p>`}
        ${s.priceOnly ? '<p class="muted small">Nur Preis checken, es wird nichts gespeichert.</p>' : ''}
      </div>
      <ol class="steps">
        <li class="${reading ? 'active' : 'done'}"><span class="dot">${reading ? '' : icon.check}</span>Name und Nummer lesen</li>
        <li class="${reading ? '' : 'active'}"><span class="dot"></span>Karte und Preis finden</li>
      </ol>
      <div class="btn-col"><button class="btn outline block" type="button" data-act="scan-bg">Im Hintergrund weitermachen</button></div>`;
  }

  if (s.status === 'done') {
    const c = byId(s.savedId);
    if (!c) { scan = null; location.replace('#/'); return null; }
    return `${top}
      <div class="scan-stage">${cardImg(photoSrc(c), c.name)}</div>
      ${!ownPhotos.has(c.id) && s.aiBlob ? ownHint('scan-own', 'Mein Foto als Bild verwenden') : ''}
      ${c.matched ? imageNote(c) : ''}
      ${!ownPhotos.has(c.id) && s.aiBlob ? '<p class="own-offer"><button class="link-btn quiet" type="button" data-act="scan-own">Lieber mein Foto als Bild verwenden</button></p>' : ''}
      <div class="result-head"><div>
        <h1>${esc(c.name)}</h1>
        <p class="set-line">${esc([c.setName, numberLabel(c), c.rarity].filter(Boolean).join(' · '))}</p>
        ${langOf(c) ? `<p class="set-line">Sprache: ${esc(langName(langOf(c)))} <button class="link-btn inline" type="button" data-act="set-language" data-id="${esc(c.id)}">Ändern</button></p>` : ''}
        ${gameOf(c) === 'yugioh' && c.rarity && (c.code || c.localId) ? `<p class="set-line">Seltenheit: ${esc(c.rarity)} <button class="link-btn inline" type="button" data-act="set-rarity" data-id="${esc(c.id)}">Ändern</button></p>` : ''}
        ${c.condition ? `<p class="set-line">Zustand${c.conditionBy === 'ai' ? ' (geschätzt)' : ''}: ${esc(conditionName(c.condition))} <button class="link-btn inline" type="button" data-act="condition" data-id="${esc(c.id)}">Ändern</button></p>` : ''}
        <span class="saved-chip">${icon.check}${s.merged ? `Als weiteres Exemplar gezählt · jetzt ×${qtyOf(c)}` : 'In der Sammlung gespeichert'}</span>
      </div></div>
      ${!s.merged && dupsOf(c).length ? `<div class="notice dup-notice">${icon.stack}<div><p>Diese Karte hast du schon${qtyOf(dupsOf(c)[0]) > 1 ? ` (×${qtyOf(dupsOf(c)[0])})` : ''}.</p>
        <button class="link-btn" type="button" data-act="scan-merge">Als weiteres Exemplar zählen</button></div></div>` : ''}
      ${priceBlock(c)}
      ${s.merged ? '' : variantPills(c, 'scan-variant')}
      <div class="btn-col">
        <button class="btn primary block" type="button" data-act="camera">${icon.scan}Nächste Karte scannen</button>
        <div class="btn-row">
          <a class="btn outline" href="#/karte/${esc(c.id)}">Karte ansehen</a>
          ${s.merged ? '' : '<button class="btn outline" type="button" data-act="scan-wrong">Falsche Karte?</button>'}
        </div>
        ${!s.merged && c.matched ? `<button class="link-btn quiet" type="button" data-act="scan-wish">${icon.heart}Lieber auf die Wunschliste</button>` : ''}
        <button class="link-btn danger" type="button" data-act="scan-remove">${s.merged ? 'Doch nicht mitzählen' : 'Doch nicht speichern'}</button>
      </div>`;
  }

  if (s.status === 'choose') {
    return `${top}
      <div class="scan-status"><h1>${s.candidates.length === 1 ? 'Ist es diese?' : s.ai?.game === 'onepiece' && new Set(s.candidates.map((d) => d.code)).size === 1 ? 'Welche Version ist es?' : 'Welche ist es?'}</h1>
        <p>${read ? `Gelesen: ${esc(read)}. ` : ''}${s.ai?.game === 'onepiece' ? opText(s.candidates) : ygoRarityChoice(s.candidates) ? `Diesen Set-Code gibt es in ${s.candidates.length} Seltenheiten (${esc(s.candidates.map((d) => d.rarity).join(', '))}). Das Bild ist gleich, achte auf den Glanz deiner Karte und tipp auf die richtige.` : s.candidates.length === 1 ? 'Nicht ganz sicher. Tipp sie an, wenn sie stimmt.' : 'Mehrere Karten passen, tipp auf die richtige.'}</p></div>
      <div class="choice-grid">${s.candidates.slice(0, 24).map((d, k) => choiceBtn(d, 'scan-pick', k, d === s.guess)).join('')}</div>
      <div class="btn-col choice-more">
        <button class="btn outline block" type="button" data-act="scan-search">${icon.search}Nicht dabei? Selbst suchen</button>
        ${s.priceOnly ? '' : '<button class="link-btn quiet" type="button" data-act="scan-plain">Ohne Preis speichern</button>'}
      </div>`;
  }

  if (s.status === 'priced' && s.preview) {
    const c = s.preview;
    return `${top}
      <div class="scan-stage">${cardImg(photoSrc(c), c.name)}</div>
      <div class="result-head"><div>
        <h1>${esc(c.name)}</h1>
        <p class="set-line">${esc([c.setName, numberLabel(c), c.rarity].filter(Boolean).join(' · '))}</p>
        <span class="saved-chip look-chip">${icon.eye}Nur angesehen, nicht gespeichert</span>
      </div></div>
      ${priceBlock(c)}
      <div class="btn-col">
        <button class="btn primary block" type="button" data-act="price-check">${icon.scan}Nächste Karte prüfen</button>
        <div class="btn-row">
          <button class="btn outline" type="button" data-act="scan-keep">${icon.plus}In meine Sammlung</button>
          <button class="btn outline" type="button" data-act="scan-wrong">Falsche Karte?</button>
        </div>
      </div>`;
  }

  if (s.status === 'pricedMany') {
    const sum = s.list.reduce((t, x) => t + (value(x.c) || 0), 0);
    const unsure = s.list.filter((x) => !x.sure).length;
    return `${top}
      <div class="scan-status"><h1>${s.list.length} Karten</h1>
        <p>Zusammen etwa <b>${esc(fmtMoney(sum))}</b>. Nur angesehen, nicht gespeichert.${unsure ? ` ${plural(unsure, 'Treffer ist', 'Treffer sind')} nicht ganz sicher (markiert).` : ''}</p></div>
      <ol class="b-list">${s.list.map((x) => `<li class="b-row${x.sure ? '' : ' b-check'}"><span class="b-main">
        <span class="b-thumb">${cardImg(x.c ? thumbSrc(x.c) : s.photoUrl, '')}</span>
        <span class="b-info"><b>${esc(x.c?.name || x.ai.name || 'Nicht gefunden')}</b><span>${esc(x.c ? [x.c.setName, numberLabel(x.c)].filter(Boolean).join(' · ') : [x.ai.number, x.ai.total].filter(Boolean).join('/'))}</span>${x.sure ? '' : '<span class="b-note">Nicht ganz sicher</span>'}</span></span>
        <span class="b-actions"><span class="b-price">${esc(priceText(x.c) || 'Kein Preis')}</span></span></li>`).join('')}</ol>
      <div class="btn-col">
        <button class="btn primary block" type="button" data-act="price-check">${icon.scan}Nächstes Foto prüfen</button>
        <button class="btn outline block" type="button" data-act="scan-keep-all">${icon.plus}Alle in meine Sammlung</button>
      </div>`;
  }

  if (s.status === 'later') {
    return `${top}
      <div class="scan-stage">${cardImg(s.photoUrl, 'Dein Foto')}</div>
      <div class="scan-status"><h1>Foto wartet auf morgen</h1><p>${esc(dailyLimitText())}</p></div>
      <div class="btn-col">
        <button class="btn primary block" type="button" data-act="search-new">${icon.search}Karte selbst suchen</button>
        <button class="btn outline block" type="button" data-act="scan-close">Fertig</button>
      </div>`;
  }

  // notcard, nomatch, error
  const texts = {
    notcard: ['Keine Karte erkannt', s.ai?.problem || 'Auf dem Foto war keine Pokémon-, One-Piece- oder Yu-Gi-Oh!-Karte zu erkennen. Leg die Karte flach hin und fotografier sie von oben.'],
    nomatch: ['Karte nicht gefunden', `${read ? `Gelesen: ${read}. ` : ''}${s.ai?.problem ? `${s.ai.problem} ` : ''}In der Kartendatenbank gibt es dazu keinen Treffer. Such sie selbst oder fotografier sie noch einmal.`],
    error: ['Das hat nicht geklappt', s.error || ''],
  }[s.status] || ['Das hat nicht geklappt', ''];
  return `${top}
    <div class="scan-stage">${cardImg(s.photoUrl, 'Dein Foto')}</div>
    <div class="scan-status"><h1>${esc(texts[0])}</h1><p>${esc(texts[1])}</p></div>
    <div class="btn-col">
      ${s.status === 'error' ? `<button class="btn primary block" type="button" data-act="scan-retry">${icon.refresh}Nochmal versuchen</button>` : ''}
      <button class="btn ${s.status === 'error' ? 'outline' : 'primary'} block" type="button" data-act="${s.priceOnly ? 'price-check' : 'camera'}">${icon.scan}Neues Foto</button>
      <button class="btn outline block" type="button" data-act="scan-search">${icon.search}Karte suchen</button>
      ${s.status === 'notcard' ? `<button class="btn outline block" type="button" data-act="scan-as-sealed">${icon.box}Ist ein Sealed-Produkt</button>` : ''}
      ${s.ai?.isCard && s.status !== 'notcard' && !s.priceOnly ? '<button class="link-btn quiet" type="button" data-act="scan-plain">Ohne Preis speichern</button>' : ''}
    </div>`;
}

// Hinweis zur Auswahl bei One Piece: mehrere Ausgaben einer Nummer oder verschiedene Karten?
function opText(list) {
  if (new Set(list.map((d) => d.code)).size > 1) return 'Die Nummer war nicht sicher zu lesen. Vergleich die Nummer unten rechts und tipp auf deine Karte.';
  if (list.length === 1) return 'Schau kurz, ob es die richtige ist, und tipp sie an.';
  return 'Diese Karte gibt es in mehreren Versionen. Vergleich das Bild und tipp auf deine.';
}
function detailLine(d) {
  const set = d.set?.name || d.setName || '';
  const total = d.set?.cardCount?.official;
  const num = d.game && d.game !== 'pokemon' ? [d.code, d.rarity].filter(Boolean).join(' ') : total ? `${d.localId}/${total}` : d.localId;
  return [set, num].filter(Boolean).join(' · ');
}
// Mehrere Treffer, die nur die Seltenheit unterscheidet (gleiche Karte, gleicher Set-Code)
function ygoRarityChoice(list) {
  return list?.length > 1 && list.every((d) => d.game === 'yugioh' && d.code && d.code === list[0].code && d.ygoId === list[0].ygoId);
}
function choiceBtn(d, act, idx, likely = false) {
  const price = d.price?.value ? ` · ${fmtPrice(d.price.value, d.price.currency)}` : '';
  // One Piece: Die Ausgabe steht in Klammern hinter dem Namen und wäre sonst abgeschnitten
  const extra = d.game === 'onepiece' && d.code ? (d.name.match(/[([][^)\]]+[)\]]/g) || []).map((x) => x.slice(1, -1)).filter((x) => !/^\d+$/.test(x) && x !== d.code) : [];
  const version = extra.join(', ');
  const name = d.game === 'onepiece' && d.code ? d.name.replace(/\s*[([][^)\]]+[)\]]/g, '').trim() || d.name : d.name;
  return `<button class="choice" type="button" data-act="${act}" data-idx="${idx}">
    ${cardImg(thumbSrc(d), '')}
    <span>${likely ? '<em class="likely">Wahrscheinlich diese</em>' : ''}<b>${esc(name)}</b>${version ? `<em class="ver">${esc(version)}</em>` : ''}${esc(detailLine(d) + price)}</span></button>`;
}

// ---------- Preis anzeigen

function priceMomentumBlock(c, overrideCurVal = null, { range = true } = {}) {
  const p = c?.price;
  if (!p || !Number.isFinite(p.value)) return '';
  const cur = p.currency;
  const wins = [
    ['1 Tag', priceChange(c, '1')],
    ['7 Tage', priceChange(c, '7')],
    ['30 Tage', priceChange(c, '30')],
    ['Verlauf', priceChange(c, 'scan')],
  ].filter(([, m]) => m);

  const cardsHtml = wins.length ? `<div class="momentum-row">${wins.map(([lbl, m]) => {
    const dir = Math.abs(m.pct) < 0.0005 ? 'flat' : m.pct > 0 ? 'up' : 'down';
    const arrow = dir === 'up' ? '▲' : dir === 'down' ? '▼' : '●';
    const eurDiff = Games.toEur(m.diff, m.currency);
    return `<div class="mom-card ${dir}">
      <span class="mom-lbl">${esc(lbl)}</span>
      <span class="mom-val">${arrow} ${esc(signMoney(eurDiff, 'EUR'))}</span>
      <span class="mom-pct">${esc(fmtPct(m.pct))}</span>
    </div>`;
  }).join('')}</div>` : '';

  if (!range) return cardsHtml;
  const curVal = overrideCurVal ?? p.value;
  const pool = [p.low, p.avg30, p.avg7, p.avg1, p.mid, p.high, curVal].filter((v) => Number.isFinite(v) && v > 0);
  let rangeHtml = '';
  if (pool.length >= 2) {
    const min = Math.min(...pool);
    const max = Math.max(...pool);
    if (max - min >= 0.02) {
      const pctPos = Math.max(3, Math.min(97, Math.round(((curVal - min) / (max - min)) * 100)));
      const day = priceChange(c, '1') || priceChange(c, '7') || priceChange(c, '30');
      const barCls = day ? (day.pct > 0.0005 ? 'up' : day.pct < -0.0005 ? 'down' : '') : '';
      rangeHtml = `<div class="range-box" aria-label="Preisspanne von ${esc(fmtPrice(min, cur))} bis ${esc(fmtPrice(max, cur))}">
        <div class="range-labels"><span>Tief ${esc(fmtPrice(min, cur))}</span><span>Spanne</span><span>Hoch ${esc(fmtPrice(max, cur))}</span></div>
        <div class="range-track"><span class="range-fill ${barCls}" style="width:${pctPos}%"></span><span class="range-dot ${barCls}" style="left:${pctPos}%"></span></div>
      </div>`;
    }
  }
  return cardsHtml + rangeHtml;
}

const ownValueNote = (c) => (c.ownValue > 0 ? `<p class="price-source"><b>Dein eigener Wert: ${esc(fmtMoney(c.ownValue))}.</b> Er zählt in deinen Summen statt des Marktpreises.</p>` : '');
const changeHtml = (m, label = '') => (m && Math.abs(m.pct) >= 0.0005 ? `<span class="price-change ${m.diff > 0 ? 'up' : 'down'}">${m.diff > 0 ? '▲ +' : '▼ −'}${esc(fmtMoney(Math.abs(m.diff)))} (${esc(fmtPct(m.pct))})${label ? ` ${esc(label)}` : ''}</span>` : '');

// Was gesucht ist, in Worten: „Deutsch · ab Near Mint · Reverse Holo“
const exactWords = (c) => [langName(langOf(c)), `ab ${conditionName(Offers.condOf(c.condition))}`, c.variant && c.variant !== 'normal' ? TCG.VARIANT_NAMES[c.variant] : ''].filter(Boolean).join(' · ');
// Link zu Cardmarket mit dem Auftrag für den Kurzbefehl; das Blatt zum Einfügen liegt bereit, wenn man zurückkommt
const pricesLink = (jobs, label, cls = 'btn primary block') => `<a class="${cls}" href="${esc(Offers.startUrl(jobs))}" target="_blank" rel="noopener" data-act="prices-fetch" data-n="${Math.min(jobs.length, Offers.MAX)}">${icon.refresh}${esc(label)}</a>`;
// Günstigstes Angebot in Sprache und Zustand der Karte, darunter die besseren Zustände, soweit abgelesen
function exactPriceBlock(c, x) {
  const p = c.price;
  const has = x.value > 0;
  const cond = Offers.condOf(c.condition);
  const steps = Offers.ladder(c.offers, offerKey(c)).filter(([, v]) => v !== undefined);
  const lang = langName(langOf(c));
  const m = exactChange(c);
  const stand = new Date(x.at).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  const old = Offers.isOld(x.at);
  const none = `Auf ${lang} ab ${conditionName(cond)} gibt es gerade kein Angebot.${p ? ' Deshalb zählt der Trendpreis über alle Sprachen und Zustände.' : ''}`;
  const hint = c.wish ? '' : !c.condition ? 'Der Zustand fehlt noch, gerechnet wird mit Near Mint.' : c.conditionBy === 'ai' ? 'Zustand von der KI geschätzt.' : '';
  const facts = p?.source === 'cardmarket' ? [['Trend', p.trend ?? p.value], ['Ab', p.low], ['Ø 30 Tage', p.avg30]] : p ? [['TCGplayer (USA)', p.value]] : [];
  return `<div class="price-block exact">
    <div class="price-label">${has ? 'Günstigstes Angebot auf Cardmarket' : p ? 'Trendpreis auf Cardmarket' : 'Gerade kein Angebot'}</div>
    <div class="price-main"><span class="price-big">${has || p ? esc(has ? fmtMoney(x.value) : fmtPrice(p.value, p.currency)) : '–'}</span>${m ? changeHtml(m, sinceText(m.since)) : ''}</div>
    <div class="price-label strong">${esc(exactWords(c))}</div>
    ${has ? '' : `<p class="price-source">${esc(none)}</p>`}
    ${steps.filter(([, v]) => v > 0).length > 1 ? `<div class="ladder" role="group" aria-label="Preis je Zustand auf ${esc(lang)}">${steps.map(([k, v]) => `<button type="button" data-act="ladder" data-id="${esc(c.id)}" data-v="${k}" aria-pressed="${k === cond}"><span>${esc(conditionName(k))}</span><b>${v > 0 ? esc(fmtMoney(v)) : '–'}</b></button>`).join('')}</div>` : ''}
    ${hint ? `<p class="price-source">${esc(hint)} <button class="link-btn inline" type="button" data-act="condition" data-id="${esc(c.id)}">${c.condition ? 'Ändern' : 'Eintragen'}</button></p>` : ''}
    ${ownValueNote(c)}
    <p class="price-source">Abgelesen am ${esc(stand)} Uhr${old ? ' (schon älter)' : ''}${has ? ` · ${plural(x.count, 'Angebot', 'Angebote')}` : ''} ${pricesLink([jobFor(c)], 'Neu holen', 'link-btn inline')}</p>
    ${facts.some(([, v]) => v > 0) ? `<div class="price-market"><p>Alle Sprachen und Zustände zusammen</p>
      <dl class="price-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v > 0 ? esc(fmtPrice(v, p.currency)) : '–'}</dd></div>`).join('')}</dl>
      ${priceMomentumBlock(c, null, { range: false })}</div>` : ''}
  </div>`;
}
// Warum hier noch nicht der Preis nach Sprache und Zustand steht, mit dem Weg dorthin
function exactMissing(c) {
  if (!wantsExact(c)) return '';
  if (!langOf(c)) return `<p class="price-source">Für den genauen Preis fehlt die Sprache der Karte. ${byId(c.id) ? `<button class="link-btn inline" type="button" data-act="set-language" data-id="${esc(c.id)}">Eintragen</button>` : ''}</p>`;
  if (!offerKey(c)) return '<p class="price-source">Einen Preis nach Sprache und Zustand gibt es hier nicht, die App kennt die Cardmarket-Seite dieser Karte nicht.</p>';
  return `<p class="price-source">Noch nicht abgelesen: <b>${esc(exactWords(c))}</b></p>${pricesLink([jobFor(c)], 'Genauen Preis holen')}`;
}

function priceBlock(c) {
  const p = c.price;
  const x = kindOf(c) === 'exact' ? exactOf(c) : null;
  if (x) return exactPriceBlock(c, x);
  const missing = exactMissing(c);
  if (!p) {
    return `<div class="price-block"><p class="price-none">Kein Preis gefunden</p>
      <p class="price-source">${c.matched === false ? 'Die Karte ist keiner Karte im Katalog zugeordnet. Über „Andere Karte zuordnen“ kannst du sie selbst auswählen.' : 'Für diese Karte gibt es gerade keinen Preis.'}</p>${missing}</div>`;
  }
  const cur = p.currency;
  const game = gameOf(c);
  const label = p.source === 'cardmarket'
    ? (game === 'yugioh' && !p.productId ? 'Günstigste Ausgabe auf Cardmarket' : 'Trendpreis auf Cardmarket')
    : 'Marktpreis auf TCGplayer (USA)';
  // Feste Kennzahlen aus dem Cardmarket-Preisführer oder was die Datenbank liefert
  const facts = p.facts
    ? p.facts.filter(([, v]) => v)
    : p.source === 'cardmarket'
      ? [['Ab', p.low, cur], ['Ø 7 Tage', p.avg7, cur], ['Ø 30 Tage', p.avg30, cur]]
      : [['Niedrig', p.low, cur], ['Mittel', p.mid, cur], ['Hoch', p.high, cur]];
  const dayM = priceChange(c, '1') || priceChange(c, 'scan');
  const change = dayM ? changeHtml({ diff: Games.toEur(dayM.diff, dayM.currency), pct: dayM.pct }) : '';
  const stand = fmtDate(p.updated || c.priceAt);
  const source = game === 'pokemon' ? `${p.source === 'cardmarket' ? 'Cardmarket-Preisführer' : 'TCGplayer'}, über TCGdex`
    : p.source === 'cardmarket' && p.productId
      ? `Cardmarket-Preisliste (täglich abgeglichen)${p.cmExp ? ` · ${p.cmExp}` : ''}`
      : game === 'onepiece' ? 'TCGplayer, über optcgapi.com' : 'TCGplayer und Cardmarket, über YGOPRODeck';
  const fxNote = cur === 'USD' ? ` · ${fmtMoney(p.value, 'USD')}, umgerechnet mit 1 $ = ${Games.usdToEur().toLocaleString('de-DE', { maximumFractionDigits: 4 })} €` : '';
  return `<div class="price-block">
    <div class="price-main"><span class="price-big">${esc(fmtPrice(unitPrice(c).value, cur))}</span>${change}</div>
    <div class="price-label">${unitPrice(c).kind !== 'trend' ? `${esc(kindName(unitPrice(c).kind))} auf Cardmarket` : label}${c.variant && c.variant !== 'normal' ? ` · ${esc(TCG.VARIANT_NAMES[c.variant])}` : ''}</div>
    ${missing}
    ${ownValueNote(c)}
    ${priceMomentumBlock(c)}
    ${facts.length ? `<dl class="price-facts">${facts.map(([k, v, fc]) => `<div><dt>${esc(k)}</dt><dd>${v ? esc(fmtPrice(v, fc || cur)) : '–'}</dd></div>`).join('')}</dl>` : ''}
    <p class="price-source">${stand ? `Stand ${esc(stand)} · ` : ''}${esc(source)}${esc(fxNote)}</p>
  </div>`;
}

function cmEditionButton(c) {
  const game = gameOf(c);
  if ((game !== 'onepiece' && game !== 'yugioh') || isSealed(c) || !c.tcgId) return '';
  const exp = c.price?.cmExp || c.cmExp || '';
  return `<button class="link-btn cm-pick-btn" type="button" data-act="cm-edition" data-id="${esc(c.id)}"${c.wish ? ' data-wish="1"' : ''}>${icon.edit}Cardmarket-Ausgabe wählen${exp ? ` (${esc(exp)})` : ''}</button>`;
}

function cardmarketLinkInfo(c) {
  if (isSealed(c)) {
    const id = Number(c?.cmId);
    return {
      mainUrl: Sealed.cardmarketUrl(c),
      searchUrl: '',
      hasDirect: Number.isSafeInteger(id) && id > 0,
    };
  }
  const isPkm = gameOf(c) === 'pokemon';
  const hasDirect = isPkm ? !!TCG.cardmarketProductId(c) : !!Games.cardmarketProductId(c);
  const mainUrl = isPkm ? TCG.cardmarketUrl(c) : Games.cardmarketUrl(c);
  const searchUrl = isPkm ? TCG.cardmarketSearchUrl(c) : Games.cardmarketArtworkSearch(c);
  return { mainUrl, searchUrl, hasDirect };
}

function cardmarketLinksHtml(c) {
  const { mainUrl, searchUrl, hasDirect } = cardmarketLinkInfo(c);
  const filter = [/[?&]language=/.test(mainUrl) ? langName(langOf(c)) : '', /[?&]minCondition=/.test(mainUrl) ? `ab ${conditionName(c.condition)}` : ''].filter(Boolean).join(', ');
  return `<a class="btn outline block" href="${esc(mainUrl)}" target="_blank" rel="noopener">${icon.external}Auf Cardmarket ansehen${filter ? ` (${esc(filter)})` : ''}</a>
    ${hasDirect && searchUrl ? `<a class="link-btn" href="${esc(searchUrl)}" target="_blank" rel="noopener">${icon.search}Ähnliche Karten &amp; Artworks suchen</a>` : ''}`;
}

async function openCmEditionSheet(c, isWish = false) {
  const { candidates } = await CM.candidatesFor(c);
  if (!candidates.length) {
    toast('Für diese Karte gibt es keinen Eintrag im Cardmarket-Katalog.');
    return;
  }
  const showFilter = candidates.length > 10;
  const rowsHtml = (list) => list.map((x) => {
    const active = c.cmId === x.id;
    const sub = [`Cardmarket #${x.id}`, x.price.low ? `Ab ${fmtMoney(x.price.low)}` : ''].filter(Boolean).join(' · ');
    return `<button class="cm-ed-row${active ? ' active' : ''}" type="button" data-cmid="${x.id}">
      <span class="cm-ed-info"><b>${esc(x.expName || 'Sonstige Ausgabe')}</b><span>${esc(sub)}</span></span>
      <span class="cm-ed-price">${esc(fmtMoney(x.price.value))}</span>
    </button>`;
  }).join('');
  openSheet(`
    <h2 class="sheet-title">Cardmarket-Ausgabe</h2>
    <p class="sheet-sub">${esc(c.name)} hat ${candidates.length === 1 ? 'einen Eintrag' : `${candidates.length} Ausgaben`} auf Cardmarket (z. B. Normal, Parallel oder Reprint).</p>
    ${showFilter ? '<input type="search" name="filter" class="cm-ed-filter" placeholder="Set oder Preis filtern …" autocomplete="off">' : ''}
    <div class="cm-ed-list" data-edlist>${rowsHtml(candidates)}</div>`, (form) => {
    const listEl = form.querySelector('[data-edlist]');
    const filterInput = form.querySelector('[name="filter"]');
    filterInput?.addEventListener('input', () => {
      const q = filterInput.value.trim().toLowerCase();
      const filtered = q
        ? candidates.filter((x) => x.expName.toLowerCase().includes(q) || String(x.id).includes(q) || String(x.price.value).includes(q.replace(',', '.')))
        : candidates;
      listEl.innerHTML = filtered.length ? rowsHtml(filtered) : '<p class="muted small">Keine passende Ausgabe.</p>';
    });
    listEl.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-cmid]');
      if (!btn) return;
      const cmId = Number(btn.dataset.cmid);
      const chosen = candidates.find((x) => x.id === cmId);
      if (!chosen) return;
      if (isWish) {
        updateWish(c.id, (w) => {
          w.cmId = chosen.id;
          w.cmExp = chosen.expName;
          w.priceData = chosen.price;
          applyPrice(w, { resetHistory: true });
        });
      } else {
        c.cmId = chosen.id;
        c.cmExp = chosen.expName;
        c.priceData = chosen.price;
        applyPrice(c, { resetHistory: true });
        await DB.putCard(c);
        await loadCards();
      }
      closeSheet();
      render();
      toast('Cardmarket-Ausgabe übernommen');
    });
  });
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

// ---------- Spiele: eigene Farbe und eigenes Symbol (keine offiziellen Logos)

const GAME_ICON = { pokemon: icon.gamePokemon, onepiece: icon.gameOnepiece, yugioh: icon.gameYugioh };
const gameBadge = (g, cls = '') => `<span class="gbadge gb-${g} ${cls}" aria-hidden="true">${GAME_ICON[g] || icon.cards}</span>`;
function gameSwitch() {
  return `<div class="games" role="group" aria-label="Spiel">${Games.GAMES.map((g) => `<button class="g" type="button" data-act="set-game" data-game="${g.id}" aria-pressed="${g.id === prefs.game}">
    ${gameBadge(g.id)}<span class="g-name">${esc(g.name)}</span><span class="g-n">${plural(countOf(gameCards(g.id)), 'Karte', 'Karten')}</span></button>`).join('')}</div>`;
}

// ---------- Sammlung: alle Karten, nach Sets oder in eigenen Alben

let query = '';

// Ansicht der Sammlung: alle Karten, Sets oder Alben (früher war „Set“ eine Sortierung)
function collView() {
  const v = ls.get('karten.view', '');
  if (['all', 'sets', 'dex', 'sealed', 'albums', 'kurse', 'wishes'].includes(v)) return v;
  return prefs.sort === 'set' ? 'sets' : 'all';
}
function setCollView(v) {
  ls.set('karten.view', v);
  if (prefs.sort === 'set') prefs.sort = 'new';
}

const byNumber = (a, b) => {
  const na = parseInt(String(a.localId).replace(/\D/g, ''), 10);
  const nb = parseInt(String(b.localId).replace(/\D/g, ''), 10);
  return (Number.isFinite(na) && Number.isFinite(nb) ? na - nb : 0) || String(a.localId).localeCompare(String(b.localId), 'de', { numeric: true });
};

const CARD_SORTS = [
  ['new', 'Neueste zuerst', 'Neueste'],
  ['old', 'Älteste zuerst', 'Älteste'],
  ['value', 'Höchster Wert', 'Wert'],
  ['valueAsc', 'Niedrigster Wert', 'Wert ↑'],
  ['name', 'Name A bis Z', 'A–Z'],
  ['number', 'Nach Set und Nummer', 'Set'],
  ['move', 'Größter Anstieg', 'Anstieg'],
];
const sortShort = (k) => CARD_SORTS.find(([x]) => x === k)?.[2] || 'Neueste';
const moveOf = (c) => (isExact(c) ? exactChange(c) : priceChange(c, '7') || priceChange(c, 'last'))?.pct ?? -Infinity;
function sortCards(list, sort) {
  const out = [...list];
  if (sort === 'value') out.sort((a, b) => (value(b) ?? -1) - (value(a) ?? -1));
  else if (sort === 'valueAsc') out.sort((a, b) => (value(a) ?? Infinity) - (value(b) ?? Infinity));
  else if (sort === 'name') out.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de'));
  else if (sort === 'old') out.reverse();
  else if (sort === 'number') out.sort((a, b) => (a.setName || '').localeCompare(b.setName || '', 'de') || byNumber(a, b));
  else if (sort === 'move') out.sort((a, b) => moveOf(b) - moveOf(a));
  return out;
}

// ---------- Filter je Spiel (Sprache, Seltenheit, Zustand, Ausführung, Preis, Doppelte, Kaufpreis)

const FILTER0 = { langs: [], rarities: [], conds: [], variants: [], min: null, max: null, dups: false, buy: false };
function allFilters() { try { return JSON.parse(ls.get('karten.filters', '{}')) || {}; } catch { return {}; } }
function filters(game = prefs.game) {
  const f = { ...FILTER0, ...(allFilters()[game] || {}) };
  for (const k of ['langs', 'rarities', 'conds', 'variants']) if (!Array.isArray(f[k])) f[k] = [];
  return f;
}
function setFilters(f, game = prefs.game) {
  const all = allFilters();
  if (filterCount(f)) all[game] = f; else delete all[game];
  ls.set('karten.filters', Object.keys(all).length ? JSON.stringify(all) : '');
}
const filterCount = (f) => f.langs.length + f.rarities.length + f.conds.length + f.variants.length + (f.min != null ? 1 : 0) + (f.max != null ? 1 : 0) + (f.dups ? 1 : 0) + (f.buy ? 1 : 0);
function applyFilters(list, f = filters()) {
  if (!filterCount(f)) return list;
  return list.filter((c) => (!f.langs.length || f.langs.includes(langOf(c) || ''))
    && (!f.rarities.length || f.rarities.includes(c.rarity || ''))
    && (!f.conds.length || f.conds.includes(c.condition || ''))
    && (!f.variants.length || f.variants.includes(c.variant || 'normal'))
    && (f.min == null || (value(c) ?? -1) >= f.min)
    && (f.max == null || (value(c) ?? Infinity) <= f.max)
    && (!f.buy || buyOf(c) != null)
    && (!f.dups || qtyOf(c) > 1 || dupsOf(c).length > 0));
}
function filterChips(f) {
  const chips = [];
  f.langs.forEach((v) => chips.push(['langs', v, langName(v) || v]));
  f.rarities.forEach((v) => chips.push(['rarities', v, v]));
  f.conds.forEach((v) => chips.push(['conds', v, conditionName(v) || v]));
  f.variants.forEach((v) => chips.push(['variants', v, TCG.VARIANT_NAMES[v] || v]));
  if (f.min != null) chips.push(['min', '', `ab ${fmtMoney(f.min)}`]);
  if (f.max != null) chips.push(['max', '', `bis ${fmtMoney(f.max)}`]);
  if (f.dups) chips.push(['dups', '', 'Nur Doppelte']);
  if (f.buy) chips.push(['buy', '', 'Mit Kaufpreis']);
  if (!chips.length) return '';
  return `<div class="fchips">${chips.map(([k, v, l]) => `<button class="fchip" type="button" data-act="filter-off" data-k="${k}" data-v="${esc(v)}" aria-label="Filter ${esc(l)} entfernen">${esc(l)}${icon.close}</button>`).join('')}
    ${chips.length > 1 ? '<button class="fchip clear" type="button" data-act="filter-reset">Alle entfernen</button>' : ''}</div>`;
}
function filterOff(k, v) {
  const f = filters();
  if (Array.isArray(f[k])) f[k] = f[k].filter((x) => x !== v);
  else if (k === 'min' || k === 'max') f[k] = null;
  else f[k] = false;
  setFilters(f);
}

function openFilterSheet() {
  const game = prefs.game;
  const f = filters(game);
  const base = gameCards(game);
  const uniqSorted = (arr) => [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  const langs = uniqSorted(base.map(langOf)).map((v) => [v, langName(v) || v]);
  const rarities = uniqSorted(base.map((c) => c.rarity)).map((v) => [v, v]);
  const conds = CONDITIONS.filter(([k]) => base.some((c) => c.condition === k)).map(([k, n]) => [k, n]);
  const variants = game === 'pokemon' ? ['normal', 'holo', 'reverse'].filter((v) => base.some((c) => (c.variant || 'normal') === v)).map((v) => [v, TCG.VARIANT_NAMES[v]]) : [];
  const seg = (k, list) => `<div class="seg" data-k="${k}">${list.map(([v, l]) => `<button type="button" class="segb" data-v="${esc(v)}" aria-pressed="${f[k].includes(v)}">${esc(l)}</button>`).join('')}</div>`;
  const money = (v) => (v != null ? v.toLocaleString('de-DE', { maximumFractionDigits: 2 }) : '');
  openSheet(`
    <h2 class="sheet-title">Filter</h2>
    <p class="sheet-sub">${gameBadge(game, 'inline')}${esc(Games.gameName(game))}</p>
    ${langs.length > 1 ? `<p class="lbl">Sprache</p>${seg('langs', langs)}` : ''}
    ${rarities.length > 1 ? `<p class="lbl">Seltenheit</p>${seg('rarities', rarities)}` : ''}
    ${variants.length > 1 ? `<p class="lbl">Ausführung</p>${seg('variants', variants)}` : ''}
    ${conds.length ? `<p class="lbl">Zustand</p>${seg('conds', conds)}` : ''}
    <p class="lbl">Preis pro Karte</p>
    <div class="two two-eq"><label class="field"><span class="visually-hidden">Ab</span><input name="min" inputmode="decimal" placeholder="ab … €" value="${esc(money(f.min))}" autocomplete="off"></label>
      <label class="field"><span class="visually-hidden">Bis</span><input name="max" inputmode="decimal" placeholder="bis … €" value="${esc(money(f.max))}" autocomplete="off"></label></div>
    <p class="lbl">Besonderes</p>
    <div class="seg" data-k="flags"><button type="button" class="segb" data-v="dups" aria-pressed="${f.dups}">${icon.stack}Nur Doppelte</button><button type="button" class="segb" data-v="buy" aria-pressed="${f.buy}">${icon.tag}Mit Kaufpreis</button></div>
    <div class="sheet-actions"><button class="btn outline" type="button" data-reset>Zurücksetzen</button><button class="btn primary" type="submit" data-show></button></div>`, (form) => {
    const show = form.querySelector('[data-show]');
    const update = () => {
      setFilters(f, game);
      const n = countOf(applyFilters(filterCards(base, query), f));
      show.textContent = n ? `${plural(n, 'Karte', 'Karten')} zeigen` : 'Keine Karte passt';
    };
    form.addEventListener('click', (e) => {
      const b = e.target.closest('.segb');
      if (b) {
        e.preventDefault();
        const k = b.closest('[data-k]').dataset.k;
        const v = b.dataset.v;
        if (k === 'flags') f[v] = !f[v];
        else f[k] = f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v];
        b.setAttribute('aria-pressed', String(k === 'flags' ? f[v] : f[k].includes(v)));
        update();
        return;
      }
      if (e.target.closest('[data-reset]')) {
        e.preventDefault();
        Object.assign(f, structuredClone(FILTER0));
        form.querySelectorAll('.segb').forEach((x) => x.setAttribute('aria-pressed', 'false'));
        form.min.value = '';
        form.max.value = '';
        update();
      }
    });
    const money2 = (inp, k) => inp.addEventListener('input', () => { f[k] = inp.value.trim() ? parseEuro(inp.value) : null; update(); });
    money2(form.min, 'min');
    money2(form.max, 'max');
    form.addEventListener('submit', (e) => { e.preventDefault(); closeSheet(); });
    update();
  });
  document.getElementById('sheet').addEventListener('close', () => render(), { once: true });
}

function openSortSheet() {
  openSheet(`
    <h2 class="sheet-title">Sortieren</h2>
    <div class="set-list">${CARD_SORTS.map(([k, l]) => `<button class="set-row" type="button" data-v="${k}" aria-pressed="${prefs.sort === k}"><span class="k">${esc(l)}</span><span class="v">${prefs.sort === k ? icon.check : ''}</span></button>`).join('')}</div>
    <p class="muted small">„Größter Anstieg“: heutiger Preis gegenüber dem 7-Tage-Schnitt, sonst seit der letzten Aktualisierung.</p>`, (form) => {
    form.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      e.preventDefault();
      prefs.sort = b.dataset.v;
      closeSheet();
      render();
    });
  });
}

// ---------- Sets: Erscheinungsdatum, Serie und Logo (einmal geladen und gemerkt)

let setMetaCache = null;
const setMetaAll = () => {
  if (!setMetaCache) { try { setMetaCache = JSON.parse(ls.get('karten.setMeta', '{}')) || {}; } catch { setMetaCache = {}; } }
  return setMetaCache;
};
const saveSetMeta = () => ls.set('karten.setMeta', JSON.stringify(setMetaCache || {}));
function metaOf(g, game) {
  if (game === 'onepiece') {
    const op = Games.opSetInfo(g.setId);
    return { serie: op.serie, order: op.order, date: '' };
  }
  return setMetaAll()[g.key] || null;
}
const setLoading = new Set();
async function ensureSetMeta(game) {
  if (game === 'onepiece') return;
  const all = setMetaAll();
  // Ohne Logo nach zwei Wochen noch einmal nachsehen (neue Sets bekommen ihr Logo oft erst später)
  const stale = (m) => game === 'pokemon' && (m.v !== 2 || (!m.logo && Date.now() - (m.at || 0) > 14 * 86400000));
  const missing = setGroups(game).filter((g) => g.setId && (!all[g.key] || stale(all[g.key])) && !setLoading.has(g.key));
  if (!missing.length) return;
  missing.forEach((g) => setLoading.add(g.key));
  try {
    if (game === 'yugioh') {
      const map = await Games.ygoSets();
      for (const g of missing) {
        const [date = '', image = ''] = map.get(g.setId) || [];
        all[g.key] = { date, logo: image, serie: date ? date.slice(0, 4) : 'Ohne Datum' };
      }
    } else {
      const queue = [...missing];
      const worker = async () => {
        while (queue.length) {
          const g = queue.shift();
          const info = await TCG.setInfo(g.setId, g.lang || 'de').catch(() => null);
          all[g.key] = info ? { date: info.date, serie: info.serie, logo: info.logo, symbol: info.symbol, v: 2, at: Date.now() } : { ...(all[g.key] || { date: '', serie: '' }), v: 2, at: Date.now() };
        }
      };
      await Promise.all([worker(), worker(), worker()]);
    }
    saveSetMeta();
  } catch { /* offline: später noch einmal */ }
  missing.forEach((g) => setLoading.delete(g.key));
  const { page } = parseRoute();
  if ((page === 'sammlung' && collView() === 'sets') || page === 'set') render();
}

const SET_SORTS = [
  ['release', 'Erscheinung (neu → alt)', 'Neueste'],
  ['releaseOld', 'Erscheinung (alt → neu)', 'Älteste'],
  ['name', 'A bis Z', 'A–Z'],
  ['complete', 'Am vollständigsten', 'Vollständig'],
  ['value', 'Höchster Wert', 'Wert'],
  ['recent', 'Zuletzt ergänzt', 'Zuletzt'],
];
const setSort = () => { const v = ls.get('karten.setSort', 'release'); return SET_SORTS.some(([k]) => k === v) ? v : 'release'; };
const setSerie = (game = prefs.game) => ls.get(`karten.setSerie.${game}`, '');
let setQuery = '';
const setDateKey = (g) => g.meta?.date || (g.meta?.order != null ? `~${String(g.meta.order).padStart(6, '0')}` : '');
const setYear = (g) => (g.meta?.date ? g.meta.date.slice(0, 4) : '');
const setCode = (g, game) => (game === 'pokemon' ? String(g.setId || '').toUpperCase().replace(/^([A-Z]+)0*(\d)/, '$1$2') : String(g.setId || '').toUpperCase()).slice(0, 6) || '?';

function sortedSetGroups(game = prefs.game) {
  let list = setGroups(game).map((g) => ({ ...g, meta: metaOf(g, game) }));
  const t = setQuery.trim().toLowerCase();
  if (t) list = list.filter((g) => g.name.toLowerCase().includes(t) || String(g.setId).toLowerCase().includes(t));
  const serie = setSerie(game);
  if (serie) list = list.filter((g) => (g.meta?.serie || '') === serie);
  const sort = setSort();
  const pct = (g) => (g.total ? g.unique / g.total : -1);
  const cmpDate = (a, b) => {
    const da = setDateKey(a);
    const db = setDateKey(b);
    if (!da && !db) return a.name.localeCompare(b.name, 'de');
    if (!da) return 1;
    if (!db) return -1;
    return sort === 'releaseOld' ? da.localeCompare(db) : db.localeCompare(da);
  };
  if (sort === 'release' || sort === 'releaseOld') list.sort(cmpDate);
  else if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  else if (sort === 'complete') list.sort((a, b) => pct(b) - pct(a) || b.unique - a.unique);
  else if (sort === 'value') list.sort((a, b) => totalValue(b.cards) - totalValue(a.cards));
  else list.sort((a, b) => b.latest.localeCompare(a.latest));
  return list;
}

function setLogoHtml(g, game) {
  const code = setCode(g, game);
  const logo = g.meta?.logo;
  const sym = g.meta?.symbol;
  // Pokémon: TCGdex-Logo, dann Logo der Pokémon TCG API, dann das Set-Symbol, zuletzt das Kürzel
  const srcs = game === 'pokemon'
    ? [...(logo ? [`${logo}.webp`, `${logo}.png`] : []), ...(g.setId && g.meta ? [TCG.ptcgLogoUrl(g.setId)] : []), ...(sym ? [`${sym}.webp`, `${sym}.png`] : [])].filter(Boolean)
    : (logo ? [logo] : []);
  if (!srcs.length) return `<span class="set-badge gb-${game}">${esc(code)}</span>`;
  return `<img class="set-logo" src="${esc(srcs[0])}" data-fb="${esc(srcs.slice(1).join(' '))}" data-code="${esc(code)}" data-cls="gb-${game}" alt="" loading="lazy" decoding="async">`;
}

function setRow(g, game) {
  const total = setTotalOf(g);
  const pct = total ? Math.min(100, Math.round((g.unique / total) * 100)) : 0;
  const sub = [setYear(g), total ? `${g.unique} von ${total} · ${pct} %` : plural(countOf(g.cards), 'Karte', 'Karten'), prefs.hideValue ? '' : fmtMoney(totalValue(g.cards))].filter(Boolean).join(' · ');
  return `<a class="set-item" href="#/set/${encodeURIComponent(g.key)}">
    <span class="set-logo-box">${setLogoHtml(g, game)}</span>
    <span class="set-info"><b>${esc(g.name)}</b><span>${esc(sub)}</span>
      ${total ? `<span class="set-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>` : ''}</span>
    ${icon.chevron}</a>`;
}

function setListHtml() {
  const game = prefs.game;
  const list = sortedSetGroups(game);
  if (!list.length) return `<p class="muted">${setQuery ? `Kein Set passt zu „${esc(setQuery)}“.` : 'Keine Sets in dieser Auswahl.'}</p>`;
  const sort = setSort();
  if (sort !== 'release' && sort !== 'releaseOld') return `<div class="set-items">${list.map((g) => setRow(g, game)).join('')}</div>`;
  // Nach Erscheinung: unter der Serie gruppiert
  const blocks = [];
  for (const g of list) {
    const serie = g.meta?.serie || (game === 'yugioh' ? 'Ohne Datum' : 'Weitere Sets');
    const last = blocks[blocks.length - 1];
    if (last && last.serie === serie) last.items.push(g); else blocks.push({ serie, items: [g] });
  }
  return blocks.map((b) => {
    const years = b.items.map(setYear).filter(Boolean).sort();
    const range = years.length ? (years[0] === years[years.length - 1] ? years[0] : `${years[0]}–${years[years.length - 1]}`) : '';
    return `<h3 class="serie-head"><span>${esc(b.serie)}</span>${range && range !== b.serie ? `<small>${esc(range)}</small>` : ''}</h3>
      <div class="set-items">${b.items.map((g) => setRow(g, game)).join('')}</div>`;
  }).join('');
}

function openSetSortSheet() {
  const game = prefs.game;
  const series = [...new Set(setGroups(game).map((g) => metaOf(g, game)?.serie).filter(Boolean))];
  const cur = setSerie(game);
  openSheet(`
    <h2 class="sheet-title">Sets sortieren</h2>
    <div class="set-list">${SET_SORTS.map(([k, l]) => `<button class="set-row" type="button" data-v="${k}" aria-pressed="${setSort() === k}"><span class="k">${esc(l)}</span><span class="v">${setSort() === k ? icon.check : ''}</span></button>`).join('')}</div>
    ${series.length > 1 ? `<p class="lbl">Zeigen</p><div class="seg" data-k="serie">
      <button type="button" class="segb" data-s="" aria-pressed="${!cur}">${game === 'yugioh' ? 'Alle Jahre' : 'Alle Serien'}</button>
      ${series.map((x) => `<button type="button" class="segb" data-s="${esc(x)}" aria-pressed="${cur === x}">${esc(x)}</button>`).join('')}</div>` : ''}
    <div class="sheet-actions single"><button class="btn primary" type="button" data-close>Fertig</button></div>`, (form) => {
    form.addEventListener('click', (e) => {
      const o = e.target.closest('[data-v]');
      if (o) {
        e.preventDefault();
        ls.set('karten.setSort', o.dataset.v);
        form.querySelectorAll('[data-v]').forEach((x) => { const on = x === o; x.setAttribute('aria-pressed', String(on)); x.querySelector('.v').innerHTML = on ? icon.check : ''; });
        return;
      }
      const sb = e.target.closest('[data-s]');
      if (sb) {
        e.preventDefault();
        ls.set(`karten.setSerie.${game}`, sb.dataset.s);
        form.querySelectorAll('[data-s]').forEach((x) => x.setAttribute('aria-pressed', String(x === sb)));
      }
    });
  });
  document.getElementById('sheet').addEventListener('close', () => render(), { once: true });
}

function filterCards(list, q) {
  const t = q.trim().toLowerCase();
  if (!t) return list;
  return list.filter((c) => [c.name, c.nameEn, c.setName, numberLabel(c), langName(langOf(c))].some((v) => String(v || '').toLowerCase().includes(t)));
}

// Karten des Spiels, das die Sammlung gerade zeigt
// Karten eines Spiels (ohne Sealed), Sealed-Produkte eines Spiels, alles zusammen
const gameCards = (game = prefs.game) => cards.filter((c) => gameOf(c) === game && !isSealed(c));
const gameSealed = (game = prefs.game) => cards.filter((c) => gameOf(c) === game && isSealed(c));
const gameAll = (game = prefs.game) => cards.filter((c) => gameOf(c) === game);
const onlyCards = () => cards.filter((c) => !isSealed(c));

function gridHtml() {
  const f = filters();
  const base = applyFilters(filterCards(gameCards(), query), f);
  if (f.dups) return dupsHtml(base);
  const list = sortCards(base, prefs.sort);
  if (!list.length) return `<div class="empty album-empty"><p>${query ? `Keine Karte passt zu „${esc(query)}“.` : 'Keine Karte passt zu den Filtern.'}</p>${filterCount(f) ? '<button class="link-btn" type="button" data-act="filter-reset">Filter zurücksetzen</button>' : ''}</div>`;
  return `<div class="card-grid">${list.map(tile).join('')}</div>`;
}

// Doppelte zum Tauschen: Karten mit mehr als einem Exemplar, dazu einzeln doppelt Eingetragene
function dupsHtml(base = filterCards(gameCards(), query)) {
  const multi = base.filter((c) => qtyOf(c) > 1).sort((a, b) => qtyOf(b) - qtyOf(a) || (value(b) ?? -1) - (value(a) ?? -1));
  const inBase = new Set(base.map((c) => c.id));
  const groups = dupGroups().filter((g) => g.some((c) => inBase.has(c.id)));
  const spare = multi.reduce((n, c) => n + qtyOf(c) - 1, 0);
  const spareValue = multi.reduce((v, c) => v + (value(c) || 0) * (qtyOf(c) - 1), 0);
  let out = '';
  if (groups.length) {
    out += `<div class="notice dup-notice">${icon.stack}<div><p>${plural(groups.length, 'Karte ist', 'Karten sind')} mehrmals einzeln eingetragen. Zusammengeführt zählen sie als Exemplare einer Karte.</p>
      <button class="link-btn" type="button" data-act="merge-all">Alle zusammenführen</button></div></div>
      <div class="card-grid dup-grid">${groups.map((g) => tile(g[0]).replace('</a>', `<span class="tile-dup">${g.length}× eingetragen</span></a>`)).join('')}</div>`;
  }
  if (multi.length) {
    out += `<p class="muted small dup-sum">${plural(spare, 'Karte', 'Karten')} übrig zum Tauschen${prefs.hideValue || !spareValue ? '' : ` · ${esc(fmtMoney(spareValue))}`}</p>
      <div class="card-grid">${multi.map(tile).join('')}</div>`;
  }
  if (!out) out = '<div class="empty album-empty"><p>Keine doppelten Karten. Hast du eine Karte mehrmals, stell auf ihrer Seite unter „Meine Karte“ die Anzahl ein.</p></div>';
  return out;
}

// Sets aus den Karten bilden: Schlüssel, Name, Karten, wie viele verschiedene Nummern
const setKey = (c) => `${gameOf(c)}:${c.setId || (c.setName ? `name:${c.setName}` : 'ohne')}`;
function setGroups(game = prefs.game) {
  const groups = new Map();
  for (const c of gameCards(game)) {
    const k = setKey(c);
    if (!groups.has(k)) groups.set(k, { key: k, name: c.setName || 'Ohne Set', total: c.setTotal || 0, setId: c.setId || '', lang: c.lang || '', cards: [] });
    const g = groups.get(k);
    g.cards.push(c);
    if (!g.total && c.setTotal) g.total = c.setTotal;
  }
  for (const g of groups.values()) {
    g.cards.sort(byNumber);
    g.unique = new Set(g.cards.map((c) => c.localId || c.id)).size;
    g.latest = g.cards.reduce((m, c) => (c.createdAt > m ? c.createdAt : m), '');
  }
  return [...groups.values()].sort((a, b) => b.latest.localeCompare(a.latest));
}

// Bis zu drei Karten fächerartig als Titelbild
function fan(list) {
  const top = list.slice(0, 3);
  return `<span class="fan" aria-hidden="true">${top.length ? top.map((c) => `<span>${cardImg(thumbSrc(c))}</span>`).join('') : `<span class="fan-empty">${icon.cards}</span>`}</span>`;
}

function groupRow(href, title, list, sub) {
  return `<a class="group-row" href="${href}">${fan(list)}
    <span class="group-info"><b>${esc(title)}</b><span>${sub}</span></span>${icon.chevron}</a>`;
}

const valuePart = (list) => (prefs.hideValue ? '' : ` · ${esc(fmtMoney(totalValue(list)))}`);

function setsHtml() {
  const n = setGroups().length;
  const serie = setSerie();
  return `<div class="tools">
      ${n > 4 ? `<label class="search tool-search"><span class="visually-hidden">Set suchen</span>${icon.search}<input id="set-search" type="search" placeholder="Set suchen" value="${esc(setQuery)}" autocomplete="off"></label>` : '<span class="tools-note">' + plural(n, 'Set', 'Sets') + '</span>'}
      <button class="tbtn" type="button" data-act="set-sort-sheet">${icon.sort}<span>${esc(SET_SORTS.find(([k]) => k === setSort())[2])}</span></button>
    </div>
    ${serie ? `<div class="fchips"><button class="fchip" type="button" data-act="set-serie-off" aria-label="Filter ${esc(serie)} entfernen">${esc(serie)}${icon.close}</button></div>` : ''}
    <div id="setlist">${setListHtml()}</div>`;
}

// ---------- Schnellknopf „Hab ich“ (Kästchen neben dem Namen): antippen legt die Karte in die Sammlung, nochmal antippen fragt, ob sie gelöscht werden soll
const quickBusy = new Set();
function quickBox(tcgId, have) {
  return `<button class="quick-have" type="button" data-act="quick-have" data-tid="${esc(tcgId)}" aria-pressed="${have}" aria-label="${have ? 'Habe ich. Antippen zum Entfernen' : 'Fehlt mir. Antippen, wenn ich sie habe'}">${have ? icon.check : ''}</button>`;
}
const withQuick = (html, tcgId, have) => `<div class="tile-wrap">${html}${quickBox(tcgId, have)}</div>`;
async function quickHave(tcgId) {
  if (!tcgId || quickBusy.has(tcgId)) return;
  quickBusy.add(tcgId);
  try {
    const own = gameCards('pokemon').filter((c) => c.tcgId === tcgId);
    if (!own.length) {
      let d = null;
      try { d = await TCG.loadCard(tcgId, 'en'); } catch { d = null; }
      if (!d) { toast('Die Karte konnte gerade nicht geladen werden. Prüf deine Internetverbindung.'); return; }
      await addWithoutPhoto(d, { stay: true });
      render();
      return;
    }
    const qty = own.reduce((n, c) => n + qtyOf(c), 0);
    const ids = new Set(own.map((c) => c.id));
    const inAlbums = albums().filter((a) => (a.cardIds || []).some((x) => ids.has(x))).length;
    const parts = [
      `„${own[0].name || 'Karte'}“ (${[own[0].setName, own[0].localId].filter(Boolean).join(' · ')}) aus der Sammlung löschen?`,
      qty > 1 ? `Du hast ${qty} Exemplare${own.length > 1 ? ` in ${own.length} Einträgen` : ''}, alle werden gelöscht.` : '',
      own.some((c) => ownPhotos.has(c.id)) ? 'Dein eigenes Foto der Karte wird mit gelöscht.' : '',
      own.some((c) => c.condition) ? 'Der eingetragene Zustand geht verloren.' : '',
      inAlbums ? `Sie steckt in ${plural(inAlbums, 'Album', 'Alben')}.` : '',
    ].filter(Boolean);
    if (!(await confirmDialog(parts.join(' '), { ok: 'Löschen', danger: true }))) return;
    const saved = own.map((c) => ({ c, photo: ownPhotos.get(c.id) }));
    for (const { c } of saved) { await DB.deleteCard(c.id); ownPhotos.delete(c.id); }
    await loadCards();
    render();
    toast('Karte entfernt', { label: 'Rückgängig', run: async () => {
      for (const { c, photo } of saved) { await DB.putCard(c); if (photo) await setOwnPhoto(c.id, photo.full, photo.thumb); }
      await loadCards();
      render();
    } }, 6000);
  } finally { quickBusy.delete(tcgId); }
}

// ---------- Pokémon: Sammlung nach Pokédex-Nummer, mit allen je gedruckten Karten (jede Karte aus jedem Set zählt einzeln)

const DEX_OF = 'karten.dexOf';
const DEX_LISTS = 'karten.dexLists';
const DEX_MAX_AGE = 14 * 86400000;
let dexOfMem = null;
let dexListsMem = null;
let dexRunning = false;
let dexInfo = { done: 0, total: 0, failed: false };
let dexFilter = 'all';
let dexQuery = '';
let dexNum = 0;
let dexSetInfo = null;
const dexSave = (key, obj) => { try { ls.set(key, JSON.stringify(obj)); } catch { /* voll: bleibt im Speicher */ } };
function dexOfStore() {
  if (!dexOfMem) { try { dexOfMem = JSON.parse(ls.get(DEX_OF, '{}')) || {}; } catch { dexOfMem = {}; } }
  return dexOfMem;
}
function dexListsStore() {
  if (!dexListsMem) { try { dexListsMem = JSON.parse(ls.get(DEX_LISTS, '{}')) || {}; } catch { dexListsMem = {}; } }
  return dexListsMem;
}
// Gespeichert wird kurz: [Kennung, Nummer, Name, Bildpfad ohne Adresse]
const DEX_IMG = 'https://assets.tcgdex.net/';
const dexItem = (r) => ({ id: r[0], num: r[1], name: r[2], image: r[3] ? DEX_IMG + r[3] : '', lang: 'en' });
const dexSetOf = (id) => TCG.setIdOf(id);

// Eigene Pokémon-Karten je Pokédex-Nummer: Nummer → Karten
function dexOwned() {
  const store = dexOfStore();
  const by = new Map();
  let unknown = 0;
  for (const c of gameCards('pokemon')) {
    if (!c.tcgId) { unknown += 1; continue; }
    const nums = store[c.tcgId];
    if (!nums) { unknown += 1; continue; }
    for (const n of nums) { if (!by.has(n)) by.set(n, []); by.get(n).push(c); }
  }
  return { by, unknown };
}

async function dexPool(items, worker, size = 4) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) { const it = items[i]; i += 1; await worker(it); }
  }));
}

// Lädt im Hintergrund: erst zu jeder eigenen Karte die Pokédex-Nummer, dann zu jedem Pokémon alle Karten
const dexTried = new Set(); // pro Sitzung nur einmal versuchen, sonst läuft es bei Fehlern endlos
async function ensureDex() {
  if (dexRunning) return;
  {
    const lists0 = dexListsStore();
    const store0 = dexOfStore();
    const todoIds = gameCards('pokemon').some((c) => c.tcgId && !store0[c.tcgId] && !dexTried.has(c.tcgId));
    const todoNums = [...dexOwned().by.keys()].some((n) => (!lists0[n] || Date.now() - lists0[n].at > DEX_MAX_AGE) && !dexTried.has(`n${n}`));
    if (!todoIds && !todoNums) return;
  }
  dexRunning = true;
  dexInfo = { done: 0, total: 0, failed: false };
  const refresh = () => {
    const { page, arg } = parseRoute();
    if ((page === 'sammlung' && collView() === 'dex') || (page === 'pokemon' && String(arg) === String(dexNum))) render();
  };
  try {
    const store = dexOfStore();
    const ids = [...new Set(gameCards('pokemon').map((c) => c.tcgId).filter((id) => id && !store[id] && !dexTried.has(id)))];
    ids.forEach((id) => dexTried.add(id));
    const lists = dexListsStore();
    const lang = prefs.lang || 'de';
    const needNums = () => [...dexOwned().by.keys()].filter((n) => (!lists[n] || Date.now() - lists[n].at > DEX_MAX_AGE) && !dexTried.has(`n${n}`));
    dexInfo.total = ids.length + needNums().length;
    let sinceRender = 0;
    const tick = () => { dexInfo.done += 1; sinceRender += 1; if (sinceRender >= 8) { sinceRender = 0; refresh(); } };
    await dexPool(ids, async (id) => {
      try { store[id] = await TCG.dexOfCard(id); } catch { dexInfo.failed = true; }
      tick();
    });
    dexSave(DEX_OF, store);
    const nums = needNums();
    nums.forEach((n) => dexTried.add(`n${n}`));
    dexInfo.total = dexInfo.done + nums.length;
    await dexPool(nums, async (n) => {
      try {
        const en = await TCG.dexCards(n);
        if (en.length) {
          const name = await TCG.dexName(n, lang, en);
          lists[n] = { at: Date.now(), name, list: en.map((c) => [c.id, c.num, c.name, c.image.startsWith(DEX_IMG) ? c.image.slice(DEX_IMG.length) : c.image]) };
        }
      } catch { dexInfo.failed = true; }
      tick();
    });
    dexSave(DEX_LISTS, lists);
    if (!dexSetInfo) {
      const [order, de, en] = await Promise.all([TCG.setOrder(), TCG.setNames('de'), TCG.setNames('en')]);
      dexSetInfo = { order, name: (id) => de.get(id) || en.get(id) || id };
    }
  } catch { dexInfo.failed = true; }
  dexRunning = false;
  refresh();
}

function dexSort() { return ls.get('karten.dexSort', 'nr') || 'nr'; }
const dexPct = (have, total) => (total ? Math.min(100, Math.round((have / total) * 100)) : 0);

function dexStats(n, owned) {
  const e = dexListsStore()[n];
  if (!e) return null;
  const ids = new Set(e.list.map((r) => r[0]));
  const have = new Set(owned.map((c) => c.tcgId).filter((id) => ids.has(id)));
  return { name: e.name, total: e.list.length, have: have.size };
}

function dexRowsHtml() {
  const { by } = dexOwned();
  const q = dexQuery.trim().toLowerCase();
  let rows = [...by.entries()].map(([n, owned]) => ({ n, owned, st: dexStats(n, owned) }));
  if (q) rows = rows.filter((r) => String(r.st?.name || '').toLowerCase().includes(q) || String(r.n) === q);
  const sort = dexSort();
  rows.sort((a, b) => {
    if (sort === 'name') return String(a.st?.name || '').localeCompare(String(b.st?.name || ''), 'de') || a.n - b.n;
    if (sort === 'pct') return dexPct(b.st?.have, b.st?.total) - dexPct(a.st?.have, a.st?.total) || a.n - b.n;
    return a.n - b.n;
  });
  if (!rows.length) return `<p class="muted">${q ? `Kein Pokémon passt zu „${esc(dexQuery)}“.` : 'Noch keine Pokémon in der Sammlung.'}</p>`;
  return `<div class="set-items">${rows.map(({ n, owned, st }) => {
    const pct = st ? dexPct(st.have, st.total) : 0;
    const sub = st ? `${st.have} von ${st.total} Karten · ${pct} %` : plural(owned.length, 'Karte', 'Karten');
    return `<a class="set-item" href="#/pokemon/${n}">
      <span class="set-logo-box dex-thumb">${cardImg(thumbSrc(owned[0]))}</span>
      <span class="set-info"><b>${esc(st?.name || owned[0].name)}</b><span>Nr. ${String(n).padStart(3, '0')} · ${esc(sub)}</span>
        ${st ? `<span class="set-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>` : ''}</span>
      ${icon.chevron}</a>`;
  }).join('')}</div>`;
}

function dexListHtml() {
  const { by, unknown } = dexOwned();
  const loading = dexRunning && dexInfo.total ? `<p class="muted small set-miss-note">Alle Karten der Pokémon werden geladen … (${Math.min(dexInfo.done, dexInfo.total)} von ${dexInfo.total})</p>` : '';
  const failed = !dexRunning && dexInfo.failed ? '<p class="muted small set-miss-note">Einiges konnte gerade nicht geladen werden. Mit Internet klappt es beim nächsten Öffnen.</p>' : '';
  const sorts = [['nr', 'Nummer'], ['name', 'Name'], ['pct', 'Fortschritt']];
  return `<div class="tools">
      <label class="search tool-search"><span class="visually-hidden">Pokémon suchen</span>${icon.search}<input id="dex-search" type="search" placeholder="Pokémon suchen" value="${esc(dexQuery)}" autocomplete="off"></label>
    </div>
    <div class="pills sort-pills" role="group" aria-label="Sortieren">${sorts.map(([k, l]) => `<button class="pill" type="button" data-act="dex-sort" data-s="${k}" aria-pressed="${dexSort() === k}">${esc(l)}</button>`).join('')}</div>
    ${loading}${failed}
    <div id="dexlist">${dexRowsHtml()}</div>
    ${by.size ? '' : '<p class="muted small">Die Pokémon werden gerade zugeordnet.</p>'}
    ${unknown && !dexRunning ? `<p class="muted small">${plural(unknown, 'Karte', 'Karten')} ohne Zuordnung zu einem Pokémon (z. B. Trainer, Energie oder selbst eingetragen).</p>` : ''}`;
}

function dexMissTile(m, setName) {
  return `<button class="tile miss-tile" type="button" data-act="dex-miss" data-id="${esc(m.id)}" aria-label="${esc(m.name)}, ${esc(setName)}, fehlt dir noch">
    <span class="tile-img">${cardImg(TCG.imageCandidates(m.image, m.id, 'low', 'en'))}<span class="miss-badge" aria-hidden="true">Fehlt</span></span>
    <span class="tile-name">${esc(m.name || 'Karte')}</span>
    <span class="tile-price">${esc(setName)} · ${esc(m.num)}</span></button>`;
}

function viewDex(arg) {
  const n = parseInt(arg, 10);
  const top = `<div class="top-bar"><button class="glass-btn" type="button" data-act="back-collection" aria-label="Zurück">${icon.back}</button></div>`;
  const owned = dexOwned().by.get(n) || [];
  const e = dexListsStore()[n];
  if (dexNum !== n) { dexFilter = 'all'; dexNum = n; }
  if (!e) {
    document.title = 'Pokémon · Cultor TCG';
    return `${top}<header class="page-hero"><div><p class="eyebrow">Pokédex Nr. ${String(n).padStart(3, '0')}</p><h1 class="display">${esc(owned[0]?.name || 'Pokémon')}</h1></div></header>
      <p class="muted small set-miss-note">${dexRunning || !dexInfo.failed ? 'Alle Karten dieses Pokémon werden geladen …' : 'Die Karten konnten gerade nicht geladen werden. Mit Internet klappt es beim nächsten Öffnen.'}</p>`;
  }
  document.title = `${e.name} · Cultor TCG`;
  const list = e.list.map(dexItem);
  const ownedIds = new Set(owned.map((c) => c.tcgId));
  const st = dexStats(n, owned);
  const pct = dexPct(st.have, st.total);
  const missing = list.filter((m) => !ownedIds.has(m.id));
  const order = dexSetInfo?.order;
  const setName = (id) => (dexSetInfo ? dexSetInfo.name(dexSetOf(id)) : dexSetOf(id));
  const rank = (id) => (order?.get(dexSetOf(id)) ?? 9999);
  const byRelease = (a, b) => rank(a.id) - rank(b.id) || String(a.num).localeCompare(String(b.num), 'de', { numeric: true });
  const haveRows = owned.filter((c) => list.some((m) => m.id === c.tcgId)).map((c) => ({ id: c.tcgId, num: c.localId || '', html: withQuick(tile(c), c.tcgId, true) }));
  const missRows = missing.map((m) => ({ id: m.id, num: m.num, html: withQuick(dexMissTile(m, setName(m.id)), m.id, false) }));
  const sortRows = (rows) => rows.sort(byRelease);
  const filter = dexFilter;
  const rows = filter === 'have' ? sortRows(haveRows) : filter === 'miss' ? sortRows(missRows) : sortRows([...haveRows, ...missRows]);
  const note = filter === 'miss' && !missing.length ? '<div class="empty album-empty"><p>Dir fehlt keine Karte von diesem Pokémon. Glückwunsch!</p></div>' : '';
  return `${top}
    <header class="page-hero"><div>
      <p class="eyebrow">${gameBadge('pokemon', 'inline')}Pokédex Nr. ${String(n).padStart(3, '0')}</p>
      <h1 class="display">${esc(e.name)}</h1>
      <p class="hero-sub">${plural(countOf(owned), 'Karte', 'Karten')}${valuePart(owned)}</p>
    </div></header>
    <div class="progress"><div class="progress-text"><b>${st.have} von ${st.total}</b> Karten dieses Pokémon gesammelt · ${pct} %</div>
      <div class="progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${st.total}" aria-valuenow="${st.have}" aria-label="Fortschritt bei diesem Pokémon"><span style="width:${pct}%"></span></div></div>
    <p class="muted small set-miss-note">Jede Karte aus jedem Set zählt einzeln, auch Nachdrucke.</p>
    <div class="pills sort-pills set-filter" role="group" aria-label="Karten zeigen">${[['all', 'Alle'], ['have', `Habe ich (${st.have})`], ['miss', `Fehlt mir (${missing.length})`]].map(([k, l]) => `<button class="pill" type="button" data-act="dex-filter" data-f="${k}" aria-pressed="${filter === k}">${esc(l)}</button>`).join('')}</div>
    ${note}
    <div class="card-grid">${rows.map((r) => r.html).join('')}</div>`;
}

// ---------- Alben (eigene Zusammenstellungen; eine Karte kann in mehreren stecken)

function albums() {
  try {
    const list = JSON.parse(ls.get('karten.albums', '[]'));
    return Array.isArray(list) ? list.filter((a) => a && a.id) : [];
  } catch { return []; }
}
function saveAlbums(list) { ls.set('karten.albums', JSON.stringify(list)); scheduleFriendsPublish(); }
const albumCards = (a) => (a.cardIds || []).map(byId).filter(Boolean);
const albumById = (id) => albums().find((a) => a.id === id);
function updateAlbum(id, fn) {
  const list = albums();
  const a = list.find((x) => x.id === id);
  if (!a) return null;
  fn(a);
  saveAlbums(list);
  return a;
}

const albumGame = (a) => a.game || 'pokemon';
function albumsHtml() {
  const list = albums().filter((a) => albumGame(a) === prefs.game);
  return `<button class="btn outline block" type="button" data-act="album-new">${icon.plus}Neues Album</button>
    ${list.length ? `<div class="group-list">${list.map((a) => {
      const items = albumCards(a);
      return groupRow(`#/album/${encodeURIComponent(a.id)}`, a.name, items, `${plural(countOf(items), 'Karte', 'Karten')}${items.length ? valuePart(items) : ''}`);
    }).join('')}</div>`
    : `<div class="empty album-empty"><p>Leg eigene Alben an, z. B. „Tauschordner“, „Lieblings-Holos“ oder „Für Max“. Eine Karte kann in mehreren Alben stecken.</p></div>`}`;
}

function viewCollection() {
  document.title = 'Sammlung · Cultor TCG';
  const own = gameAll();
  const ownCards = gameCards();
  const ownSealed = gameSealed();
  const gname = Games.gameName(prefs.game);
  const counts = [ownCards.length ? plural(countOf(ownCards), 'Karte', 'Karten') : '', ownSealed.length ? `${countOf(ownSealed)} Sealed` : ''].filter(Boolean).join(' · ');
  const hero = `<header class="page-hero"><div>
      <h1 class="display">Sammlung</h1>
      <p class="hero-sub">${own.length ? `${counts} · ${valueToggle(own)}` : cards.length ? `Noch keine ${esc(gname)}-Karten` : 'Hier landen deine gescannten Karten.'}</p>
    </div>
    ${cards.length ? `<div class="hero-actions"><button class="round-btn ${refreshing ? 'spin' : ''}" type="button" data-act="refresh" aria-label="Preise aktualisieren">${icon.refresh}</button></div>` : ''}
  </header>
  ${own.length ? priceNote() : ''}
  ${gameSwitch()}`;
  const view = own.length ? (collView() === 'dex' && prefs.game !== 'pokemon' ? 'all' : collView()) : ['wishes', 'sealed'].includes(collView()) ? collView() : '';
  const nWish = gameWishes().length;
  if (!view) {
    return `${hero}<div class="empty"><div class="ghost-card">${icon.plus}</div>
      <h2>Noch keine ${esc(gname)}-Karten</h2><p>Scann eine ${esc(gname)}-Karte, die App erkennt das Spiel selbst. Oder trag eine ohne Foto ein.</p>
      <button class="btn primary" type="button" data-act="camera">${icon.scan}Karte scannen</button>
      <button class="link-btn" type="button" data-act="search-new">${icon.search}Ohne Foto suchen</button>
      <button class="link-btn" type="button" data-act="coll-view" data-view="sealed">${icon.box}Sealed-Produkte</button>
      <button class="link-btn" type="button" data-act="coll-view" data-view="wishes">${icon.heart}Wunschliste${nWish ? ` (${nWish})` : ''}</button></div>`;
  }
  const views = [['all', 'Karten', icon.cards], ['sets', 'Sets', icon.viewSets], ...(prefs.game === 'pokemon' ? [['dex', 'Pokémon', icon.pokemon]] : []), ['sealed', 'Sealed', icon.box, ownSealed.length], ['albums', 'Alben', icon.album], ['kurse', 'Kurse', icon.chart], ['wishes', 'Wünsche', icon.heart, nWish]];
  let body;
  if (view === 'sets') body = setsHtml();
  else if (view === 'dex' && prefs.game === 'pokemon') body = dexListHtml();
  else if (view === 'sealed') body = sealedHtml();
  else if (view === 'albums') body = albumsHtml();
  else if (view === 'kurse') body = moversHtml();
  else if (view === 'wishes') body = wishesHtml();
  else {
    const f = filters();
    const nf = filterCount(f);
    body = `<div class="tools">
        <label class="search tool-search"><span class="visually-hidden">In der Sammlung suchen</span>${icon.search}<input id="coll-search" type="search" placeholder="Suchen" value="${esc(query)}" autocomplete="off"></label>
        <button class="tbtn" type="button" data-act="sort-sheet" aria-label="Sortieren, jetzt ${esc(CARD_SORTS.find(([k]) => k === prefs.sort)?.[1] || 'Neueste zuerst')}">${icon.sort}<span>${esc(sortShort(prefs.sort))}</span></button>
        <button class="tbtn ${nf ? 'on' : ''}" type="button" data-act="filter-sheet" aria-label="Filter${nf ? `, ${nf} aktiv` : ''}">${icon.filter}<span>Filter</span>${nf ? `<span class="badge">${nf}</span>` : ''}</button>
      </div>
      ${filterChips(f)}
      <div id="grid">${gridHtml()}</div>`;
  }
  return `${hero}
    <div class="views" role="group" aria-label="Ansicht">${views.map(([k, l, ic, n]) => `<button class="v" type="button" data-act="coll-view" data-view="${k}" aria-pressed="${view === k}">${ic}<span>${l}</span>${n ? `<span class="v-n">${n}</span>` : ''}</button>`).join('')}</div>
    ${body}
    ${(view === 'all' || view === 'sealed') && (view === 'all' ? ownCards : ownSealed).length && !ls.get('karten.swipeHint') ? `<p class="swipe-hint muted small">${icon.info}Tipp: Wisch eine ${view === 'all' ? 'Karte' : 'Kachel'} zur Seite, um sie aus der Sammlung zu nehmen.</p>` : ''}
    ${view === 'kurse' || (view === 'wishes' && !nWish) || (view === 'sealed' && !ownSealed.length) ? '' : `<p class="meta-line"><span>${prefs.pricesAt ? `Preise vom ${esc(fmtDate(prefs.pricesAt))}` : 'Preise vom Scan'}</span>
      <button class="link-btn" type="button" data-act="refresh" ${refreshing ? 'disabled' : ''}>${refreshing ? 'Wird aktualisiert …' : 'Jetzt aktualisieren'}</button></p>`}`;
}

// Ein Set mit allen Karten, nach Nummer sortiert; fehlende Karten ausgegraut dazwischen
function viewSet(key) {
  const keyGame = key.split(':')[0];
  const g = setGroups(Games.GAMES.some((x) => x.id === keyGame) ? keyGame : 'pokemon').find((x) => x.key === key);
  const top = `<div class="top-bar"><button class="glass-btn" type="button" data-act="back-collection" aria-label="Zurück">${icon.back}</button></div>`;
  if (!g) return `${top}<div class="empty"><h2>Set nicht gefunden</h2><p>Vielleicht sind die Karten daraus gelöscht.</p></div>`;
  document.title = `${g.name} · Cultor TCG`;
  const sg = keyGame && Games.GAMES.some((x) => x.id === keyGame) ? keyGame : 'pokemon';
  if (lastSetKey !== key) { setFilter = 'all'; lastSetKey = key; }
  ensureSetCards(g, sg);
  const total = setTotalOf(g);
  const pct = total ? Math.min(100, Math.round((g.unique / total) * 100)) : 0;
  const meta = metaOf(g, sg);
  const missing = missingOf(g, sg);
  const filter = missing ? setFilter : 'all';
  let grid;
  const q = sg === 'pokemon';
  const ownT = (c) => (q && c.tcgId ? withQuick(tile(c), c.tcgId, true) : tile(c));
  const missT = (m) => (q && m.id ? withQuick(missTile(m, g), m.id, false) : missTile(m, g));
  if (filter === 'have') grid = g.cards.map(ownT).join('');
  else if (filter === 'miss') grid = missing.map(missT).join('');
  else {
    const rows = [...g.cards.map((c) => ({ localId: c.localId || c.code || '', html: ownT(c) })), ...(missing || []).map((m) => ({ localId: m.num, html: missT(m) }))];
    grid = rows.sort(byNumber).map((r) => r.html).join('');
  }
  let note = '';
  if (!missing && setCardsLoading.has(g.key)) note = '<p class="muted small set-miss-note">Fehlende Karten werden geladen …</p>';
  else if (!missing && setCardsFailed.has(g.key)) note = '<p class="muted small set-miss-note">Die fehlenden Karten konnten gerade nicht geladen werden. Mit Internet klappt es beim nächsten Öffnen.</p>';
  else if (missing && filter === 'miss' && !missing.length) note = '<div class="empty album-empty"><p>Dir fehlt keine Karte aus diesem Set. Glückwunsch!</p></div>';
  return `${top}
    ${meta?.logo ? `<div class="set-hero-logo">${setLogoHtml({ ...g, meta }, sg)}</div>` : ''}
    <header class="page-hero"><div>
      <p class="eyebrow">${gameBadge(sg, 'inline')}${esc([meta?.serie, meta?.date ? meta.date.slice(0, 4) : ''].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ') || 'Set')}</p>
      <h1 class="display">${esc(g.name)}</h1>
      <p class="hero-sub">${plural(countOf(g.cards), 'Karte', 'Karten')}${valuePart(g.cards)}</p>
    </div></header>
    ${total ? `<div class="progress"><div class="progress-text"><b>${g.unique} von ${total}</b> Karten des Sets gesammelt · ${pct} %</div>
      <div class="progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${g.unique}" aria-label="Fortschritt im Set"><span style="width:${pct}%"></span></div></div>` : ''}
    ${missing ? `<div class="pills sort-pills set-filter" role="group" aria-label="Karten zeigen">${[['all', 'Alle'], ['have', `Habe ich (${g.cards.length})`], ['miss', `Fehlt mir (${missing.length})`]].map(([k, l]) => `<button class="pill" type="button" data-act="set-filter" data-f="${k}" aria-pressed="${filter === k}">${esc(l)}</button>`).join('')}</div>` : ''}
    ${note}
    <div class="card-grid">${grid}</div>`;
}

// ---------- Fehlende Karten im Set (Kartenliste des Sets aus der Datenbank, eine Woche gemerkt)

const SET_CARDS = 'karten.setCards';
const SET_CARDS_MAX = 12;
let setCardsMem = null;
let setFilter = 'all';
let lastSetKey = '';
const setCardsLoading = new Set();
const setCardsFailed = new Set();
function setCardsStore() {
  if (!setCardsMem) { try { setCardsMem = JSON.parse(ls.get(SET_CARDS, '{}')) || {}; } catch { setCardsMem = {}; } }
  return setCardsMem;
}
const setCardsOf = (g) => setCardsStore()[g.key]?.list || null;
// Bei One Piece und Yu-Gi-Oh! kennt die Karte die Größe des Sets nicht: dann zählt die geladene Liste
const setTotalOf = (g) => g.total || setCardsOf(g)?.length || 0;
async function ensureSetCards(g, game) {
  const e = setCardsStore()[g.key];
  if ((e && Date.now() - e.at < 7 * 86400000) || setCardsLoading.has(g.key)) return;
  if (game === 'pokemon' ? !g.setId : game === 'yugioh' ? !g.name : !g.setId) return;
  if (!e && setCardsFailed.has(g.key)) return;
  setCardsLoading.add(g.key);
  try {
    const list = game === 'pokemon' ? await TCG.setCards(g.setId, g.lang || 'de') : await Games.setCardList(game, { setId: g.setId, setName: g.name, lang: g.lang });
    if (list.length) {
      const all = setCardsStore();
      all[g.key] = { at: Date.now(), list };
      for (const k of Object.keys(all).sort((a, b) => all[b].at - all[a].at).slice(SET_CARDS_MAX)) delete all[k];
      ls.set(SET_CARDS, JSON.stringify(all));
    } else if (!e) setCardsFailed.add(g.key);
  } catch { if (!e) setCardsFailed.add(g.key); }
  setCardsLoading.delete(g.key);
  const { page, arg } = parseRoute();
  if (page === 'set' && arg === g.key) render();
}
const ownNum = (game, v) => {
  const t = String(v || '').toUpperCase().trim();
  if (game === 'yugioh') return Games.normYgoCode(t) || t;
  if (game === 'onepiece') return Games.normOpCode(t) || t;
  return TCG.normNum(t);
};
function missingOf(g, game) {
  const list = setCardsOf(g);
  if (!list) return null;
  const have = new Set();
  for (const c of g.cards) for (const v of [c.localId, c.code]) if (v) have.add(ownNum(game, v));
  return list.filter((m) => m.num && !have.has(ownNum(game, m.num)));
}
function missTile(m, g) {
  const src = m.d ? thumbSrc(m.d) : TCG.imageCandidates(m.image, m.id, 'low', m.lang);
  const num = m.d ? m.num : (g.total ? `${m.num}/${g.total}` : m.num);
  return `<button class="tile miss-tile" type="button" data-act="set-miss" data-key="${esc(g.key)}" data-num="${esc(m.num)}" aria-label="${esc(m.name)}, ${esc(num)}, fehlt dir noch">
    <span class="tile-img">${cardImg(src)}<span class="miss-badge" aria-hidden="true">Fehlt</span></span>
    <span class="tile-name">${esc(m.name || 'Karte')}</span>
    <span class="tile-price">${esc(num)}</span></button>`;
}
// Fehlende Karte antippen: Preis, Cardmarket, Wunschliste oder doch in die Sammlung
function openMissingSheet(key, num) {
  const game = key.split(':')[0];
  const g = setGroups(game).find((x) => x.key === key);
  const m = g && setCardsOf(g)?.find((x) => x.num === num);
  if (m) openMissingFor(m, game);
}
function openMissingFor(m, game) {
  openSheet(`
    <h2 class="sheet-title">Fehlt dir noch</h2>
    <div data-body><p class="muted">Preis wird geladen …</p></div>`, async (form) => {
    const body = form.querySelector('[data-body]');
    let d = null;
    try {
      d = game === 'pokemon' ? await TCG.loadCard(m.id, m.lang || 'en') : (await CM.enrichList([{ ...m.d }], { usdToEur: Games.usdToEur }))[0];
    } catch { d = null; }
    if (!d) { body.innerHTML = '<p class="form-error">Die Karte konnte gerade nicht geladen werden. Prüf deine Internetverbindung.</p>'; return; }
    const draft = wishDraft(d);
    const wish = wishDupOf(draft);
    const isPkm = game === 'pokemon';
    const cmUrl = isPkm ? TCG.cardmarketUrl(draft) : Games.cardmarketUrl(draft);
    body.innerHTML = `<div class="pick-preview">
        <div class="pp-img">${cardImg(photoSrc(draft), draft.name)}</div>
        <div class="pp-info"><b>${esc(draft.name)}</b><span>${esc(detailLine(d))}</span><span class="pp-price">${priceShort(draft)}</span></div>
      </div>
      <div class="btn-col">
        <a class="btn primary block" href="${esc(cmUrl)}" target="_blank" rel="noopener">${icon.external}Auf Cardmarket kaufen</a>
        ${wish ? `<a class="btn outline block" href="#/wunsch/${esc(wish.id)}" data-close-nav>${icon.heart}Steht auf der Wunschliste · Ansehen</a>`
          : `<button class="btn outline block" type="button" data-wish>${icon.heart}Auf die Wunschliste</button>`}
        <button class="btn outline block" type="button" data-own>${icon.check}Hab ich doch · hinzufügen</button>
      </div>`;
    body.addEventListener('click', async (e) => {
      if (e.target.closest('[data-close-nav]')) { closeSheet(); return; }
      if (e.target.closest('[data-wish]')) { e.preventDefault(); closeSheet(); await addWish(d); return; }
      const own = e.target.closest('[data-own]');
      if (own) {
        e.preventDefault();
        own.disabled = true;
        await addWithoutPhoto(d, { stay: true });
        closeSheet();
        render();
      }
    });
  });
}

function viewAlbum(id) {
  const a = albumById(id);
  const top = `<div class="top-bar"><button class="glass-btn" type="button" data-act="back-collection" aria-label="Zurück">${icon.back}</button>
    ${a ? `<button class="glass-btn" type="button" data-act="album-menu" data-id="${esc(a.id)}" aria-label="Album umbenennen oder löschen">${icon.edit}</button>` : ''}</div>`;
  if (!a) return `${top}<div class="empty"><h2>Album nicht gefunden</h2><p>Vielleicht wurde es gelöscht.</p></div>`;
  document.title = `${a.name} · Cultor TCG`;
  const items = albumCards(a);
  return `${top}
    <header class="page-hero"><div>
      <p class="eyebrow">Album</p>
      <h1 class="display">${esc(a.name)}</h1>
      <p class="hero-sub">${plural(countOf(items), 'Karte', 'Karten')}${items.length ? valuePart(items) : ''}</p>
    </div></header>
    <button class="btn ghost block" type="button" data-act="album-pick" data-id="${esc(a.id)}">${icon.plus}Karten auswählen</button>
    ${items.length ? `<div class="card-grid album-grid">${items.map(tile).join('')}</div>`
      : '<div class="empty album-empty"><p>Noch leer. Tipp auf „Karten auswählen“ und such dir Karten aus deiner Sammlung aus.</p></div>'}`;
}

function openAlbumNameSheet({ title = 'Neues Album', name = '', ok = 'Anlegen', onSave }) {
  openSheet(`
    <h2 class="sheet-title">${esc(title)}</h2>
    <label class="field"><span>Name</span><input name="name" value="${esc(name)}" placeholder="z. B. Tauschordner" maxlength="40" autocomplete="off"></label>
    <p class="form-error" data-err></p>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">${esc(ok)}</button></div>`, (form) => {
    form.name.focus();
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = form.name.value.trim();
      if (!v) { form.querySelector('[data-err]').textContent = 'Gib dem Album einen Namen.'; return; }
      closeSheet();
      onSave(v);
    });
  });
}

function createAlbum(name, firstCardId = null, game = prefs.game) {
  const a = { id: uuid(), name, game, cardIds: firstCardId ? [firstCardId] : [], createdAt: new Date().toISOString() };
  saveAlbums([...albums(), a]);
  return a;
}

// Karten für ein Album an- und abwählen
function openAlbumPicker(albumId) {
  const a = albumById(albumId);
  if (!a) return;
  const chosen = new Set(a.cardIds || []);
  const list = gameAll(albumGame(a));
  const grid = (q = '') => filterCards(list, q).map((c) => `<button class="choice pick" type="button" data-id="${esc(c.id)}" aria-pressed="${chosen.has(c.id)}">
      <span class="pick-img">${cardImg(thumbSrc(c))}<span class="pick-mark" aria-hidden="true">${icon.check}</span></span>
      <span><b>${esc(c.name)}</b>${esc([c.setName, numberLabel(c)].filter(Boolean).join(' · '))}</span></button>`).join('');
  openSheet(`
    <h2 class="sheet-title">${esc(a.name)}</h2>
    <p class="sheet-sub">Tipp Karten an, um sie ins Album zu legen oder wieder herauszunehmen.</p>
    ${list.length > 6 ? `<label class="search"><span class="visually-hidden">Karten suchen</span>${icon.search}<input name="q" type="search" placeholder="Name, Set oder Nummer" autocomplete="off"></label>` : ''}
    <div class="choice-grid" data-grid>${grid()}</div>
    <div class="sheet-actions single sticky-actions"><button class="btn primary" type="submit" data-done>Fertig · ${chosen.size} ausgewählt</button></div>`, (form) => {
    const g = form.querySelector('[data-grid]');
    const done = form.querySelector('[data-done]');
    const save = () => {
      updateAlbum(albumId, (x) => {
        // Reihenfolge behalten, neue Karten hinten anhängen
        const keep = (x.cardIds || []).filter((id) => chosen.has(id));
        x.cardIds = [...keep, ...[...chosen].filter((id) => !keep.includes(id))];
      });
      done.textContent = `Fertig · ${chosen.size} ausgewählt`;
    };
    form.addEventListener('click', (e) => {
      const b = e.target.closest('.pick');
      if (!b) return;
      e.preventDefault();
      const id = b.dataset.id;
      if (chosen.has(id)) chosen.delete(id); else chosen.add(id);
      b.setAttribute('aria-pressed', String(chosen.has(id)));
      save();
    });
    form.q?.addEventListener('input', () => { g.innerHTML = grid(form.q.value); });
    form.addEventListener('submit', (e) => { e.preventDefault(); closeSheet(); render(); });
  });
  document.getElementById('sheet').addEventListener('close', () => render(), { once: true });
}

// Auf der Kartenseite: in welchen Alben steckt die Karte?
function openCardAlbumsSheet(cardId) {
  const cardGame = gameOf(byId(cardId));
  const rows = () => albums().filter((a) => albumGame(a) === cardGame).map((a) => {
    const on = (a.cardIds || []).includes(cardId);
    return `<button class="set-row" type="button" data-album="${esc(a.id)}" aria-pressed="${on}"><span class="k">${esc(a.name)}</span><span class="v">${on ? icon.check : ''}</span></button>`;
  }).join('');
  openSheet(`
    <h2 class="sheet-title">Alben</h2>
    <p class="sheet-sub">Tipp ein Album an, um die Karte hineinzulegen oder herauszunehmen.</p>
    <div class="set-list" data-rows>${rows() || '<p class="muted">Noch keine Alben.</p>'}</div>
    <div class="two"><label class="field"><span class="visually-hidden">Neues Album</span><input name="name" placeholder="Neues Album" maxlength="40" autocomplete="off"></label>
      <button class="btn outline" type="button" data-new>${icon.plus}Anlegen</button></div>
    <div class="sheet-actions single"><button class="btn primary" type="button" data-close>Fertig</button></div>`, (form) => {
    const box = form.querySelector('[data-rows]');
    form.addEventListener('click', (e) => {
      const r = e.target.closest('[data-album]');
      if (r) {
        e.preventDefault();
        updateAlbum(r.dataset.album, (a) => {
          const ids = a.cardIds || [];
          a.cardIds = ids.includes(cardId) ? ids.filter((x) => x !== cardId) : [...ids, cardId];
        });
        box.innerHTML = rows();
        return;
      }
      if (e.target.closest('[data-new]')) {
        e.preventDefault();
        const v = form.name.value.trim();
        if (!v) { form.name.focus(); return; }
        createAlbum(v, cardId, cardGame);
        form.name.value = '';
        box.innerHTML = rows();
      }
    });
    form.addEventListener('submit', (e) => { e.preventDefault(); form.querySelector('[data-new]').click(); });
  });
  document.getElementById('sheet').addEventListener('close', () => render(), { once: true });
}

// ---------- Wunschliste (Karten, die man noch sucht; Preise werden mit aktualisiert)

function wishes() {
  try {
    const list = JSON.parse(ls.get('karten.wishlist', '[]'));
    return Array.isArray(list) ? list.filter((w) => w && w.id) : [];
  } catch { return []; }
}
function saveWishes(list) { ls.set('karten.wishlist', list.length ? JSON.stringify(list) : ''); scheduleFriendsPublish(); }
const wishById = (id) => wishes().find((w) => w.id === id);
function updateWish(id, fn) {
  const list = wishes();
  const w = list.find((x) => x.id === id);
  if (!w) return null;
  fn(w);
  saveWishes(list);
  return w;
}
const wishTarget = (w) => (Number.isFinite(w?.target) && w.target > 0 ? w.target : null);
const wishHit = (w) => { const v = value(w); const t = wishTarget(w); return v != null && t != null && v <= t + 0.004; };
const gameWishes = (game = prefs.game) => wishes().filter((w) => gameOf(w) === game);

function wishTile(w) {
  const m = isExact(w) ? exactChange(w, { first: true }) : priceChange(w, 'scan');
  const dir = m && Math.abs(m.pct) >= 0.0005 ? (m.pct > 0 ? 'up' : 'down') : '';
  return `<a class="tile" href="#/wunsch/${esc(w.id)}"><span class="tile-img">${cardImg(thumbSrc(w))}${wishHit(w) ? '<span class="tile-qty hit">Ziel erreicht</span>' : ''}</span>
    <span class="tile-name">${esc(w.name || 'Unbekannte Karte')}</span>
    <span class="tile-price">${priceShort(w)}${dir ? ` <span class="tile-move ${dir}" title="Seit du sie dir wünschst"><span aria-hidden="true">${dir === 'up' ? '▲' : '▼'}</span>${esc(fmtPct(Math.abs(m.pct)).replace('+', ''))}<span class="visually-hidden"> ${dir === 'up' ? 'teurer' : 'günstiger'} seit du sie dir wünschst</span></span>` : ''}</span></a>`;
}

function wishesHtml() {
  const list = gameWishes();
  const hits = list.filter(wishHit);
  return `<button class="btn outline block" type="button" data-act="wish-add">${icon.plus}Karte auf die Wunschliste</button>
    ${list.length ? `${hits.length ? `<p class="muted small wish-hits">${icon.heart}${plural(hits.length, 'Karte ist', 'Karten sind')} unter deinem Zielpreis.</p>` : ''}
      <div class="card-grid wish-grid">${list.map(wishTile).join('')}</div>
      <p class="muted small" style="margin-top:16px">Die Preise (Cardmarket, einmal am Tag, bei manchen Karten TCGplayer) werden zusammen mit deiner Sammlung aktualisiert. Leg auf der Karte einen Zielpreis fest, dann sagt dir die App, wenn sie darunter fällt.</p>`
    : `<div class="empty album-empty"><p>Hier sammelst du Karten, die du noch suchst. Die App beobachtet ihren Preis und sagt dir, wenn eine günstiger wird.</p></div>`}`;
}

// Wunsch aus einem Suchtreffer, noch nicht gespeichert (für die Vorschau vor dem Hinzufügen)
function wishDraft(d) {
  const w = { id: `w-${uuid()}`, wish: true, createdAt: new Date().toISOString(), language: d.lang || '', target: null };
  assignDetail(w, d);
  applyPrice(w, { resetHistory: true });
  return w;
}
const wishDupOf = (w) => wishes().find((x) => dupKey(x) && dupKey(x) === dupKey(w));

async function addWish(d, { target = null } = {}) {
  const w = wishDraft(d);
  if (target > 0) w.target = target;
  const dup = wishDupOf(w);
  if (dup) { location.hash = `#/wunsch/${dup.id}`; toast('Die Karte steht schon auf deiner Wunschliste'); return; }
  saveWishes([...wishes(), w]);
  prefs.game = gameOf(w);
  location.hash = `#/wunsch/${w.id}`;
  toast('Auf der Wunschliste');
}

async function addWishFromFriend(c) {
  if (!c) return;
  if (wishDupOf(c)) { toast('Die Karte steht schon auf deiner Wunschliste'); return; }
  if (gameOf(c) === 'pokemon' && c.tcgId) {
    const d = await TCG.loadCard(c.tcgId, prefs.lang).catch(() => null);
    if (d) { await addWish(d); return; }
  }
  const w = {
    id: `w-${uuid()}`, wish: true, createdAt: new Date().toISOString(), target: null,
    game: gameOf(c), tcgId: c.tcgId || '', ygoId: c.ygoId || null, code: c.code || '',
    name: c.name || 'Karte', setName: c.setName || '', localId: c.localId || '', rarity: c.rarity || '',
    image: c.image || '', imageSmall: c.imageSmall || '', priceData: c.price || null,
    price: c.price || null, priceAt: c.price ? new Date().toISOString() : '', history: [],
  };
  saveWishes([...wishes(), w]);
  toast('Auf die Wunschliste gesetzt');
  render();
}

function viewWish(id) {
  const w = wishById(id);
  const top = `<div class="top-bar"><button class="glass-btn" type="button" data-act="back-collection" aria-label="Zurück">${icon.back}</button></div>`;
  if (!w) return `${top}<div class="empty"><h2>Nicht mehr auf der Wunschliste</h2><p>Vielleicht hast du sie schon in die Sammlung übernommen.</p></div>`;
  document.title = `${w.name} · Wunschliste · Cultor TCG`;
  const src = photoSrc(w);
  const t = wishTarget(w);
  const v = value(w);
  const owned = cards.filter((c) => dupKey(c) && dupKey(c) === dupKey(w));
  return `${top}
    <div class="detail-photo">${src.length ? `<button type="button" data-act="zoom" style="all:unset;display:block;cursor:zoom-in" aria-label="Bild groß ansehen">${cardImg(src, w.name)}</button>` : cardImg('', w.name)}</div>
    <p class="eyebrow wish-eyebrow">${icon.heart}Wunschliste</p>
    <h1 class="detail-title">${esc(w.name)}</h1>
    <p class="detail-sub">${esc([w.setName, numberLabel(w), w.rarity].filter(Boolean).join(' · '))}</p>
    ${owned.length ? `<p class="muted small">Davon hast du schon ${plural(countOf(owned), 'Exemplar', 'Exemplare')} in der Sammlung.</p>` : ''}
    ${priceBlock(w)}
    ${cmEditionButton(w)}
    ${variantPills(w, 'wish-variant')}
    <div class="set-list mine">
      ${wantsExact(w) ? `<button class="set-row" type="button" data-act="condition" data-id="${esc(w.id)}"><span class="k">${icon.sparkle}Mindestzustand</span><span class="v">${esc(conditionName(Offers.condOf(w.condition)))}${icon.chevron}</span></button>` : ''}
      <button class="set-row" type="button" data-act="wish-target"><span class="k">${icon.tag}Zielpreis</span>
        <span class="v">${t != null ? `${esc(fmtMoney(t))}${wishHit(w) ? '<span class="ai-chip hit">erreicht</span>' : v != null ? ` · noch ${esc(fmtMoney(v - t))} drüber` : ''}` : 'Festlegen'}${icon.chevron}</span></button>
    </div>
    ${priceHistoryBlock(w, { since: 'Seit du sie dir wünschst', start: 'Der Verlauf beginnt am' })}
    <div class="btn-col">
      <button class="btn primary block" type="button" data-act="wish-own">${icon.check}Hab ich jetzt · in die Sammlung</button>
      ${w.tcgId && !(wantsExact(w) && offerKey(w)) ? `<button class="btn outline block" type="button" data-act="wish-refresh">${icon.refresh}Preis aktualisieren</button>` : ''}
      ${cardmarketLinksHtml(w)}
      <button class="link-btn danger" type="button" data-act="wish-remove">${icon.trash}Von der Wunschliste nehmen</button>
    </div>`;
}

function openWishTargetSheet(id) {
  const w = wishById(id);
  if (!w) return;
  const t = wishTarget(w);
  const v = value(w);
  openSheet(`
    <h2 class="sheet-title">Zielpreis</h2>
    <p class="sheet-sub">Fällt der Preis auf diesen Betrag oder darunter, zeigt dir die App das nach dem Aktualisieren an.${v != null ? ` Gerade: ${esc(fmtMoney(v))}.` : ''}</p>
    <label class="field"><span>Höchstens</span><input name="price" inputmode="decimal" autocomplete="off" placeholder="${v != null ? esc((Math.floor(v * 0.9 * 100) / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })) : 'z. B. 20,00'}" value="${t != null ? esc(t.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) : ''}"></label>
    <p class="form-error" data-err></p>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Speichern</button></div>
    ${t != null ? '<button class="link-btn danger" type="button" data-remove>Zielpreis entfernen</button>' : ''}`, (form) => {
    form.price.focus();
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const n = parseEuro(form.price.value);
      if (!n) { form.querySelector('[data-err]').textContent = 'Gib einen Betrag ein, z. B. 20,00.'; return; }
      updateWish(id, (x) => { x.target = n; x.hitAt = ''; });
      closeSheet();
      render();
      if (wishHit(wishById(id))) toast('Der Preis liegt schon jetzt unter deinem Ziel');
    });
    form.querySelector('[data-remove]')?.addEventListener('click', () => { updateWish(id, (x) => { x.target = null; x.hitAt = ''; }); closeSheet(); render(); });
  });
}

async function wishToCollection(id) {
  const w = wishById(id);
  if (!w) return;
  const { wish, target, hitAt, condition, ...rest } = w; // Der gewünschte Mindestzustand ist nicht der Zustand deiner Karte
  const card = { ...rest, id: uuid(), createdAt: new Date().toISOString(), qty: 1 };
  applyPrice(card, { resetHistory: true });
  await DB.putCard(card);
  saveWishes(wishes().filter((x) => x.id !== id));
  await loadCards();
  location.hash = `#/karte/${card.id}`;
  toast('In der Sammlung. Trag gern noch den Kaufpreis ein.');
}

// ---------- Stapel: mehrere Karten nacheinander scannen

// Ein Foto kann mehrere Karten zeigen: Die KI findet sie, die App schneidet jede in voller Auflösung aus
// (cut: true) und sucht sie einzeln. Gespeichert wird ohne Nachfrage nur, was sicher passt; der Rest
// steht als „Bitte prüfen“ (check) mit dem eigenen Foto neben dem Katalogbild da.
let batch = null; // { items: [...], running, pauseUntil, quotaHits, stopped }
const batchItem = (file, extra = {}) => ({ id: uuid(), file, url: URL.createObjectURL(file), status: 'wait', ai: null, candidates: [], cardId: '', error: '', guess: null, cut: false, reread: false, ...extra });
function addToBatch(files) {
  if (!AI.hasKey()) { openKeySheet(() => addToBatch(files)); return; }
  if (!batch) batch = { items: [], running: false };
  // Wartet der Stapel aufs Tageslimit, ist aber inzwischen wieder ein Modell frei: weitermachen
  if (batch.stopped && batch.daily && !AI.freeAt()) Object.assign(batch, { stopped: false, daily: false, quotaHits: 0, pauseUntil: 0 });
  for (const file of files) batch.items.push(batchItem(file));
  if (parseRoute().page !== 'stapel') location.hash = '#/stapel';
  else render();
  runBatch();
}

// Aus einem Foto mit mehreren Karten je Karte einen Eintrag machen (ersetzt den Eintrag des Fotos)
async function splitBatchItem(b, it, found, sealed = []) {
  const blobs = await Img.cutCards(it.file, found).catch(() => found.map(() => null));
  const group = uuid(); // Karten aus einem Foto: unsichere bekommen zusammen EINEN zweiten Blick
  const fresh = found.map((ai, k) => (blobs[k]
    ? batchItem(blobs[k], { ai: { ...ai, corners: null, box: null }, cut: true, group })
    // Umriss unbrauchbar: mit dem ganzen Foto weiter, ohne zweiten Blick
    : batchItem(it.file, { ai, reread: true })));
  for (const x of sealed) fresh.push(batchItem(it.file, { status: 'sealed', sealed: x }));
  const idx = b.items.indexOf(it);
  if (it.url) URL.revokeObjectURL(it.url);
  if (idx >= 0) b.items.splice(idx, 1, ...fresh);
  else b.items.push(...fresh);
}

// Vom Einzel-Scan: ein Foto mit mehreren Karten in den Stapel übernehmen
async function addCutCards(file, found, { navigate = true, sealed = [] } = {}) {
  if (!batch) batch = { items: [], running: false };
  const it = batchItem(file, { status: 'reading' });
  batch.items.push(it);
  await splitBatchItem(batch, it, found, sealed);
  if (!navigate) updateJobsPill();
  else if (parseRoute().page !== 'stapel') location.hash = '#/stapel';
  else render();
  runBatch();
}
const batchAlive = (b) => batch === b;
function renderBatch() { if (parseRoute().page === 'stapel') render(); else updateJobsPill(); }

// Bis zu drei Karten gleichzeitig: Während eine Karte auf die KI wartet, sucht die nächste schon
// in der Kartendatenbank. Jede Karte wird genauso geprüft wie vorher, nur nicht mehr streng nacheinander.
const BATCH_WORKERS = 3;
function runBatch() {
  const b = batch;
  if (!b) return;
  b.workers = b.workers || 0;
  while (b.workers < BATCH_WORKERS) {
    b.workers += 1;
    b.running = true;
    batchWorker(b).finally(() => {
      b.workers -= 1;
      if (!b.workers) { b.running = false; renderBatch(); }
    });
  }
}
async function batchWorker(b) {
  let it;
  while (batchAlive(b) && !b.stopped) {
    if (b.pauseUntil > Date.now()) { await waitForQuota(b); continue; }
    it = b.items.find((x) => x.status === 'wait');
    if (it) {
      await processBatchItem(b, it); // setzt it.status sofort, bevor es wartet: kein anderer Arbeiter nimmt dieselbe Karte
      if (it.status !== 'wait') unpend(it);
      renderBatch();
      continue;
    }
    const g = readyGroup(b);
    if (!g) break;
    await rereadGroup(b, g);
    renderBatch();
  }
  if (b.stopped && b.daily) await parkForTomorrow(b);
}
// Eine Gruppe ist bereit für den gesammelten zweiten Blick, wenn alle ihre Karten einmal gesucht wurden
function readyGroup(b) {
  const waiting = b.items.filter((x) => x.status === 'reread');
  for (const x of waiting) {
    if (!b.items.some((y) => y.group === x.group && !y.firstPassDone && ['wait', 'reading', 'matching'].includes(y.status))) return x.group;
  }
  return null;
}
async function rereadGroup(b, group) {
  const items = b.items.filter((x) => x.group === group && x.status === 'reread');
  if (!items.length) return;
  for (const x of items) x.status = 'reading'; // sofort, damit kein anderer Arbeiter dieselbe Gruppe nimmt
  renderBatch();
  let left = items;
  try {
    const blobs = await Promise.all(items.map((x) => Img.prepareForAi(x.file)));
    // Mehrere Karten: eine Anfrage für alle. Passt die Antwort nicht genau, einzeln nachfragen.
    const each = items.length > 1 ? (await AI.identifyEach(blobs, { strong: true })).cards : null;
    if (!batchAlive(b)) return;
    b.quotaHits = 0;
    for (let k = 0; k < items.length; k += 1) {
      const x = items[k];
      const ai2 = each ? each[k] : (await AI.identifyCard(blobs[k], { strong: true })).card;
      if (!batchAlive(b)) return;
      x.reread = true;
      let m = x.m;
      if (ai2?.isCard) {
        x.status = 'matching';
        const m2 = await matchAi(ai2);
        if (!batchAlive(b)) return;
        const better = betterMatch(m2, m);
        if (better) { x.ai = ai2; m = m2; }
      }
      await finishBatchItem(x, m);
      unpend(x);
      left = left.filter((y) => y !== x);
    }
  } catch (ex) {
    batchError(b, left, ex);
  }
}
// Ist der zweite Blick besser als der erste?
const betterMatch = (m2, m) => m2.sure || (m2.best && !m.best) || (m2.candidates.length && (!m.candidates.length || (m.mismatch && !m2.mismatch)));
async function finishBatchItem(it, m) {
  it.candidates = m.candidates;
  if (m.sure && m.best) await saveBatchItem(it, m.best);
  else if (m.best || m.guess || m.candidates.length === 1) { it.guess = m.best || m.guess || m.candidates[0]; it.status = 'check'; }
  else it.status = m.candidates.length ? 'choose' : 'nomatch';
}
function batchError(b, items, ex) {
  if (ex instanceof AI.AiError && ex.status === 429) {
    // Kontingent aufgebraucht: Die Karten kommen zurück in die Warteschlange
    for (const x of items) Object.assign(x, { status: 'wait', firstPassDone: false });
    // Laufen mehrere Karten gleichzeitig, melden oft mehrere dasselbe Warten: nur einmal zählen
    if (b.pauseUntil > Date.now()) return;
    // Tageslimit aller Modelle aufgebraucht: Warten bringt heute nichts mehr
    if (ex.daily) { b.stopped = true; b.daily = true; return; }
    b.quotaHits = (b.quotaHits || 0) + 1;
    if (b.quotaHits >= 4) b.stopped = true;
    else b.pauseUntil = Date.now() + Math.min(120, Math.max(15, ex.retryAfter || 40)) * 1000;
    return;
  }
  console.error(ex);
  for (const x of items) Object.assign(x, { status: 'error', error: ex.message || 'Unbekannter Fehler', firstPassDone: true });
}

// ---------- Tageslimit: wartende Fotos auf dem Gerät speichern und später von selbst weitermachen
const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});
// Ohne fetch: Die Sicherheitsregeln der App erlauben keine Abrufe von data:-Adressen
function dataUrlToBlob(url) {
  const [head, b64] = String(url).split(',');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: (head.match(/data:([^;]+)/) || [])[1] || 'image/jpeg' });
}
function unpend(it) {
  if (!it?.pendingSaved) return;
  it.pendingSaved = false;
  DB.deletePending(it.id).catch(() => {});
}
async function parkScanPhoto(file) {
  if (!batch) batch = { items: [], running: false };
  batch.items.push(batchItem(file));
  Object.assign(batch, { stopped: true, daily: true });
  await parkForTomorrow(batch);
}
async function parkForTomorrow(b) {
  // Karten, die noch auf ihren gesammelten zweiten Blick warteten, kommen mit in die Warteschlange
  for (const x of b.items) if (x.status === 'reread') Object.assign(x, { status: 'wait', firstPassDone: false });
  for (const x of b.items) {
    if (x.status !== 'wait' || x.pendingSaved) continue;
    try {
      const img = await blobToDataUrl(await Img.prepareForAi(x.file, x.cut ? 1600 : Img.FULL_PHOTO_SIDE));
      await DB.putPending({ id: x.id, img, ai: x.ai || null, cut: !!x.cut, group: x.group || null, createdAt: new Date().toISOString() });
      x.pendingSaved = true;
    } catch { /* Speicher voll: bleibt nur bis zum Schließen */ }
  }
  scheduleResume();
  renderBatch();
}
let resumeTimer = null;
function scheduleResume() {
  clearTimeout(resumeTimer);
  const at = AI.freeAt({ strong: true });
  if (at) resumeTimer = setTimeout(resumePending, Math.min(2 ** 31 - 1, Math.max(5000, at - Date.now() + 5000)));
}
// Beim Öffnen der App und wenn sie wieder in den Vordergrund kommt: gespeicherte Fotos weiter erkennen
async function resumePending() {
  if (!AI.hasKey()) return;
  const free = !AI.freeAt({ strong: true });
  let recs = [];
  try { recs = await DB.allPending(); } catch { return; }
  if (!recs.length && !(batch?.stopped && batch.daily)) return;
  if (!batch) batch = { items: [], running: false };
  const have = new Set(batch.items.map((x) => x.id));
  let added = 0;
  for (const r of recs) {
    if (have.has(r.id)) continue;
    try {
      const file = dataUrlToBlob(r.img);
      batch.items.push(batchItem(file, { id: r.id, ai: r.ai || null, cut: !!r.cut, group: r.group || undefined, pendingSaved: true }));
      added += 1;
    } catch { DB.deletePending(r.id).catch(() => {}); }
  }
  if (free) {
    const wasWaiting = batch.stopped && batch.daily;
    Object.assign(batch, { stopped: false, daily: false, quotaHits: 0, pauseUntil: 0 });
    if (added || wasWaiting) {
      const n = batch.items.filter((x) => x.status === 'wait').length;
      if (n && parseRoute().page !== 'stapel') toast(`${plural(n, 'wartendes Foto wird', 'wartende Fotos werden')} jetzt erkannt`, { label: 'Stapel öffnen', run: () => { location.hash = '#/stapel'; } }, 6000);
    }
    runBatch();
  } else {
    Object.assign(batch, { stopped: true, daily: true });
    scheduleResume();
  }
  renderBatch();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resumePending(); });

// Kostenloses Kontingent kurz aufgebraucht: warten (Anzeige mit Restzeit), dann mit demselben Modell weiter
async function waitForQuota(b) {
  while (batchAlive(b) && b.pauseUntil > Date.now()) {
    renderBatch();
    await new Promise((r) => { setTimeout(r, Math.min(5000, Math.max(200, b.pauseUntil - Date.now()))); });
  }
  b.pauseUntil = 0;
}

// Gefundene Karte speichern; gibt es sie schon, zählt sie als weiteres Exemplar
// Speichern läuft immer nacheinander, auch wenn mehrere Karten gleichzeitig erkannt werden:
// So zählt eine doppelte Karte sicher als weiteres Exemplar statt zweimal angelegt zu werden.
let batchSaveChain = Promise.resolve();
function saveBatchItem(it, detail) {
  const run = batchSaveChain.then(() => saveBatchItemNow(it, detail));
  batchSaveChain = run.catch(() => {});
  return run;
}
async function saveBatchItemNow(it, detail) {
  const card = await storeScanResult(it.ai, detail, null);
  const dups = detail ? dupsOf(card) : [];
  if (dups.length) {
    const target = await mergeCards(dups[0], [card]);
    Object.assign(it, { cardId: target.id, merged: true });
  } else Object.assign(it, { cardId: card.id, merged: false });
  it.status = 'done';
  autoOwnPhoto(it.cardId, it.cut ? it.file : (it.aiBlob || it.file), it.cut ? null : it.ai);
}

async function processBatchItem(b, it) {
  try {
    it.status = 'reading';
    renderBatch();
    if (!it.ai) {
      if (!it.aiBlob) it.aiBlob = await Img.prepareForAi(it.file, it.cut ? 1600 : Img.FULL_PHOTO_SIDE);
      const { cards: found, sealed } = await AI.identifyCards(it.aiBlob, { strong: true });
      if (!batchAlive(b)) return;
      b.quotaHits = 0;
      if (!found.length && sealed.length === 1) { [it.sealed] = sealed; it.status = 'sealed'; return; }
      if (sealed.length && found.length !== 1) { await splitBatchItem(b, it, found, sealed); return; }
      if (!found.length) { it.ai = { isCard: false, problem: '' }; it.status = 'notcard'; return; }
      if (found.length > 1) { await splitBatchItem(b, it, found); return; }
      [it.ai] = found;
    }
    if (!it.ai.isCard) { it.status = 'notcard'; return; }
    it.status = 'matching';
    renderBatch();
    let m = await matchAi(it.ai);
    if (!batchAlive(b)) return;
    it.m = m;
    it.firstPassDone = true;
    // Zweiter Blick, wenn es nicht sicher passt: die Karte vergrößert noch einmal lesen lassen.
    // (Bei One Piece mit gelesener Nummer nicht: dort wählt man ohnehin die Version.
    // Bei Yu-Gi-Oh! auch nicht, wenn nur die Seltenheit offen ist: Die steht nicht auf der Karte.)
    const versions = (it.ai.game === 'onepiece' && it.ai.cardCode && m.candidates.length && !m.mismatch) || m.rarityChoice;
    // Karte aus einem Foto mit mehreren: erst sammeln, dann alle unsicheren zusammen in EINER Anfrage
    if (!m.sure && !it.reread && !versions && it.group && it.cut) { it.status = 'reread'; return; }
    if (!m.sure && !it.reread && !versions) {
      const crop = it.cut ? it.file : await Img.cutForReread(it.file, it.ai).catch(() => null);
      if (crop) {
        it.status = 'reading';
        renderBatch();
        const { card: ai2 } = await AI.identifyCard(await Img.prepareForAi(crop), { strong: true });
        if (!batchAlive(b)) return;
        b.quotaHits = 0;
        it.reread = true;
        if (ai2.isCard) {
          it.status = 'matching';
          renderBatch();
          const m2 = await matchAi(ai2);
          if (!batchAlive(b)) return;
          const better = betterMatch(m2, m);
          if (better) { it.ai = ai2; m = m2; }
        }
      } else it.reread = true;
    }
    await finishBatchItem(it, m);
  } catch (ex) {
    batchError(b, [it], ex);
  }
}

function batchRow(it) {
  const c = it.cardId ? byId(it.cardId) : null;
  const read = it.ai ? [it.ai.name, it.ai.cardCode || [it.ai.number, it.ai.total].filter(Boolean).join('/')].filter(Boolean).join(' · ') : '';
  let title;
  let sub;
  let actions = '';
  if (it.status === 'wait') { title = 'Wartet …'; sub = ''; }
  else if (it.status === 'reading' || it.status === 'reread') { title = 'Wird erkannt …'; sub = it.status === 'reread' ? 'Wird noch einmal genauer angesehen …' : ''; }
  else if (it.status === 'matching') { title = it.ai?.name || 'Wird gesucht …'; sub = 'Preis wird gesucht …'; }
  else if (it.status === 'done' && c) {
    title = c.name;
    sub = [c.setName, numberLabel(c)].filter(Boolean).join(' · ');
    actions = `<span class="b-price">${esc(priceText(c) || 'Kein Preis')}</span>`;
  } else if (it.status === 'done') { title = 'Entfernt'; sub = ''; }
  else if (it.status === 'check' && it.guess) {
    title = it.guess.name;
    sub = detailLine(it.guess);
    actions = `<button class="btn primary small" type="button" data-act="b-ok" data-id="${esc(it.id)}">Stimmt</button>
      <button class="btn ghost small" type="button" data-act="b-choose" data-id="${esc(it.id)}">Andere</button>`;
  } else if (it.status === 'choose') {
    title = it.ai?.name || 'Mehrere Treffer';
    sub = it.ai?.game === 'onepiece' ? 'Welche Version? Bitte auswählen.' : ygoRarityChoice(it.candidates) ? `Welche Seltenheit? ${it.candidates.map((d) => d.rarity).join(' oder ')}` : 'Mehrere Karten passen.';
    actions = `<button class="btn ghost small" type="button" data-act="b-choose" data-id="${esc(it.id)}">Auswählen</button>`;
  } else if (it.status === 'sealed') {
    title = it.sealed?.nameEn || it.sealed?.name || 'Sealed-Produkt';
    sub = `Sealed · ${Sealed.typeName(it.sealed?.type)}`;
    actions = `<button class="btn primary small" type="button" data-act="b-sealed" data-id="${esc(it.id)}">Zuordnen</button>`;
  } else {
    title = { notcard: 'Keine Karte erkannt', nomatch: 'Nicht gefunden', error: 'Fehler' }[it.status] || 'Fehler';
    sub = it.status === 'error' ? it.error : it.status === 'nomatch' ? `${read ? `Gelesen: ${read}` : ''}` : (it.ai?.problem || '');
    actions = `${it.status === 'error' ? `<button class="btn ghost small" type="button" data-act="b-retry" data-id="${esc(it.id)}">Nochmal</button>` : ''}
      ${it.status !== 'notcard' ? `<button class="btn ghost small" type="button" data-act="b-search" data-id="${esc(it.id)}">Suchen</button>` : ''}`;
  }
  const busy = it.status === 'reading' || it.status === 'matching' || it.status === 'reread';
  const note = it.status === 'done' && c ? [it.merged ? `Weiteres Exemplar · jetzt ×${qtyOf(c)}` : '', c.condition ? `Zustand ${conditionName(c.condition)}${c.conditionBy === 'ai' ? ' (geschätzt)' : ''}` : ''].filter(Boolean).join(' · ')
    : it.status === 'check' ? 'Bitte prüfen: links dein Foto, rechts der Treffer' : '';
  const thumb = it.status === 'check' && it.guess
    ? `<span class="b-thumb b-pair">${cardImg(it.url, 'Dein Foto')}${cardImg(thumbSrc(it.guess), 'Treffer')}</span>`
    : `<span class="b-thumb ${busy ? 'busy' : ''}">${cardImg(c ? thumbSrc(c) : it.url, '')}</span>`;
  const inner = `${thumb}
    <span class="b-info"><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}${note ? `<span class="b-note">${esc(note)}</span>` : ''}</span>`;
  return `<li class="b-row b-${it.status}">
    ${it.status === 'done' && c ? `<a class="b-main" href="#/karte/${esc(c.id)}">${inner}</a>` : `<span class="b-main">${inner}</span>`}
    <span class="b-actions">${actions}${!busy && !(it.status === 'done' && !c) ? `<button class="icon-btn" type="button" data-act="b-remove" data-id="${esc(it.id)}" aria-label="${it.status === 'done' ? 'Wieder aus der Sammlung nehmen' : 'Foto verwerfen'}">${icon.close}</button>` : ''}</span>
  </li>`;
}

function viewBatch() {
  document.title = 'Stapel scannen · Cultor TCG';
  const items = batch?.items || [];
  const done = items.filter((x) => x.status === 'done' && x.cardId && byId(x.cardId));
  const open = items.filter((x) => ['wait', 'reading', 'matching', 'reread'].includes(x.status)).length;
  const todo = items.filter((x) => ['check', 'choose', 'nomatch', 'notcard', 'error', 'sealed'].includes(x.status)).length;
  const checks = items.filter((x) => x.status === 'check').length;
  const sum = done.reduce((s2, x) => s2 + (value(byId(x.cardId)) || 0), 0);
  const errors = items.filter((x) => x.status === 'error').length;
  const waitSec = batch?.pauseUntil > Date.now() ? Math.ceil((batch.pauseUntil - Date.now()) / 1000) : 0;
  const quota = batch?.stopped && batch.daily
    ? `<div class="notice">${icon.info}<div><p><b>${plural(open, 'Foto wartet', 'Fotos warten')} auf morgen</b></p><p>${esc(dailyLimitText())}</p>
      <div class="notice-btns"><button class="link-btn" type="button" data-act="search-new">Karte selbst suchen</button></div></div></div>`
    : batch?.stopped
    ? `<div class="notice">${icon.info}<div><p>Das kostenlose Kontingent für die KI ist aufgebraucht. ${plural(open, 'Foto wartet', 'Fotos warten')} noch. Versuch es später wieder, oft reicht eine Viertelstunde, manchmal erst am nächsten Tag.</p>
      <div class="notice-btns"><button class="link-btn" type="button" data-act="b-resume">Weiter versuchen</button></div></div></div>`
    : waitSec ? `<p class="b-wait muted small">Kostenloses Kontingent kurz aufgebraucht. Es geht in etwa ${waitSec} Sekunden von selbst weiter.</p>` : '';
  return `
    <div class="top-bar"><button class="glass-btn" type="button" data-act="b-close" aria-label="Schließen">${icon.close}</button></div>
    <header class="page-hero"><div>
      <p class="eyebrow">Mehrere Karten</p>
      <h1 class="display">Stapel</h1>
      <p class="hero-sub">${items.length ? `${done.length} von ${items.length} gespeichert${checks ? ` · ${checks} zu prüfen` : ''}${open ? ` · ${open} in Arbeit` : ''}${done.length && !prefs.hideValue ? ` · ${esc(fmtMoney(sum))}` : ''}` : 'Fotografier die Karten einzeln oder mehrere zusammen auf einem Foto. Die App erkennt jede Karte im Hintergrund.'}</p>
    </div></header>
    <div class="btn-row batch-add">
      <button class="btn primary" type="button" data-act="camera">${icon.scan}Foto machen</button>
      <button class="btn outline" type="button" data-act="batch-pick">${icon.image}Fotos wählen</button>
    </div>
    ${quota}
    ${items.length ? `<ol class="b-list">${[...items].reverse().map(batchRow).join('')}</ol>` : `<div class="empty album-empty"><p>Tipp: Leg die Karten mit etwas Abstand nebeneinander auf einen ruhigen, einfarbigen Untergrund, am besten bis zu 9 auf einmal, und fotografier sie von oben. Die App schneidet jede Karte aus und erkennt sie einzeln. Du kannst währenddessen schon das nächste Foto machen.</p></div>`}
    ${todo ? `<p class="muted small" style="margin-top:12px">${plural(todo, 'Foto braucht', 'Fotos brauchen')} noch deine Hilfe.</p>` : ''}
    ${errors > 1 ? `<button class="link-btn" type="button" data-act="b-retry-all">${icon.refresh}Alle Fehler nochmal versuchen</button>` : ''}
    ${items.length ? `<div class="btn-col"><button class="btn ${open ? 'outline' : 'primary'} block" type="button" data-act="b-close">${open ? 'Beenden' : 'Fertig'}</button></div>` : ''}`;
}

// „Die Gratis-Scans für heute sind verbraucht. Ab etwa 9:00 Uhr geht es von selbst weiter.“
function dailyLimitText() {
  const at = AI.freeAt({ strong: true });
  const when = at ? new Date(at).toLocaleTimeString('de-DE', { hour: 'numeric', minute: '2-digit' }) : '';
  return `Die Gratis-Scans für heute sind verbraucht. ${when ? `Ab etwa ${when} Uhr geht es von selbst weiter.` : 'Morgen geht es von selbst weiter.'}`;
}

function openBatchChoice(it) {
  openSheet(`
    <h2 class="sheet-title">${it.ai?.game === 'onepiece' ? 'Welche Version ist es?' : 'Welche ist es?'}</h2>
    <p class="sheet-sub">${esc([it.ai?.name, it.ai?.cardCode || [it.ai?.number, it.ai?.total].filter(Boolean).join('/')].filter(Boolean).join(' · '))}</p>
    ${it.cut ? `<div class="b-own">${cardImg(it.url, 'Dein Foto')}<span>Dein Foto</span></div>` : ''}
    <div class="choice-grid">${it.candidates.slice(0, 24).map((d, k) => choiceBtn(d, 'pick', k, d === it.guess)).join('')}</div>
    <div class="sheet-actions"><button class="btn outline" type="button" data-search>${icon.search}Selbst suchen</button><button class="btn outline" type="button" data-plain>Ohne Preis speichern</button></div>`, (form) => {
    form.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act="pick"]');
      if (b) {
        e.preventDefault();
        b.disabled = true;
        try { await saveBatchItem(it, it.candidates[Number(b.dataset.idx)]); closeSheet(); renderBatch(); } catch (ex) { b.disabled = false; toast(ex.message); }
        return;
      }
      if (e.target.closest('[data-search]')) { e.preventDefault(); closeSheet(); setTimeout(() => openBatchSearch(it), 60); }
      if (e.target.closest('[data-plain]')) { e.preventDefault(); await saveBatchItem(it, null); closeSheet(); renderBatch(); }
    });
  });
}
function openBatchSearch(it) {
  openSearchSheet({
    title: 'Welche Karte ist es?',
    game: it.ai?.game || prefs.game,
    prefill: it.ai?.cardCode || [it.ai?.name, it.ai?.number && it.ai.total ? `${it.ai.number}/${it.ai.total}` : it.ai?.number].filter(Boolean).join(' '),
    onPick: async (d) => { await saveBatchItem(it, d); renderBatch(); },
  });
}
async function removeBatchItem(it) {
  const c = it.cardId ? byId(it.cardId) : null;
  if (c && it.merged && qtyOf(c) > 1) {
    c.qty = qtyOf(c) - 1;
    await DB.putCard(c);
    await loadCards();
  } else if (c) await removeCard(c.id, { undo: false });
  unpend(it);
  if (it.url) URL.revokeObjectURL(it.url);
  batch.items = batch.items.filter((x) => x !== it);
}
function closeBatch() {
  for (const it of batch?.items || []) if (it.url) URL.revokeObjectURL(it.url);
  batch = null;
}

// Alle Preise neu laden (höchstens 4 Anfragen gleichzeitig)
let refreshing = false;
// Neuen Preis einer Karte holen, je nach Spiel aus der passenden Datenbank
async function fetchFresh(c, { force = false } = {}) {
  if (isSealed(c)) {
    const f = await Sealed.freshPrice(c, { force });
    if (!f?.price) return false;
    c.priceData = f.price;
    if (f.image && !c.image) Object.assign(c, { image: f.imageLarge, imageSmall: f.image });
  } else if (gameOf(c) === 'pokemon') {
    const d = await TCG.loadCard(c.tcgId, c.lang || 'en', { fresh: true });
    if (!d) return false;
    c.pricing = d.pricing || null;
    c.variantsDetailed = TCG.variantsInfo(d);
  } else {
    const res = await Games.freshPrice(c, { force });
    const p = res?.price ?? res;
    if (!p) return false;
    c.priceData = p;
    if (res?.cmId) c.cmId = res.cmId;
    if (res?.cmExp !== undefined) c.cmExp = res.cmExp;
    if (res?.nameEn && !c.nameEn) c.nameEn = res.nameEn;
  }
  applyPrice(c, { track: true });
  return true;
}

async function refreshPrices({ silent = false } = {}) {
  if (refreshing) return;
  Games.refreshFx();
  const wl = wishes().filter((w) => w.tcgId);
  const list = [...cards.filter((c) => c.tcgId || (isSealed(c) && c.cmId)), ...wl];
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
        if (await fetchFresh(c) && !c.wish) await DB.putCard(c);
      } catch { failed += 1; }
      done += 1;
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  // Wunschliste: neue Preise übernehmen (ohne zwischendurch geänderte Zielpreise zu überschreiben)
  const fresh = new Map(wl.map((w) => [w.id, w]));
  const hitsNow = [];
  saveWishes(wishes().map((w) => {
    const f = fresh.get(w.id);
    if (!f) return w;
    const next = { ...w, pricing: f.pricing, variantsDetailed: f.variantsDetailed, cmId: f.cmId ?? w.cmId, cmExp: f.cmExp ?? w.cmExp, nameEn: f.nameEn || w.nameEn, priceData: f.priceData, price: f.price, priceAt: f.priceAt, history: f.history, prev: f.prev };
    if (wishHit(next)) { if (!next.hitAt) { next.hitAt = new Date().toISOString(); hitsNow.push(next); } } else next.hitAt = '';
    return next;
  }));
  refreshing = false;
  if (failed < done) prefs.pricesAt = new Date().toISOString();
  await loadCards();
  if (parseRoute().page !== 'scan') render();
  if (!silent) {
    const moves = cards.map((c) => priceChange(c, 'last')).filter(Boolean);
    const up = moves.filter((m) => m.diff >= 0.005).length;
    const down = moves.filter((m) => m.diff <= -0.005).length;
    let msg = failed ? `${done - failed} von ${done} Preisen aktualisiert.` : `${Offers.enabled() ? 'Trendpreise' : 'Alle Preise'} aktuell: ${up} gestiegen, ${down} gefallen.`;
    if (hitsNow.length) {
      toast(hitsNow.length === 1 ? `Wunschliste: ${hitsNow[0].name} ist jetzt unter deinem Zielpreis.` : `Wunschliste: ${hitsNow.length} Karten sind jetzt unter deinem Zielpreis.`, { label: 'Ansehen', run: () => { location.hash = hitsNow.length === 1 ? `#/wunsch/${hitsNow[0].id}` : '#/sammlung'; if (hitsNow.length > 1) { prefs.game = gameOf(hitsNow[0]); setCollView('wishes'); render(); } } }, 8000);
      return;
    }
    toast(msg, collView() === 'kurse' && parseRoute().page === 'sammlung' ? null : { label: 'Kurse', run: () => { setCollView('kurse'); movePeriod = 'last'; location.hash = '#/sammlung'; render(); } }, 6000);
  }
}

// ---------- Kursbewegungen (wie bei Aktien)

const pctFmt = new Intl.NumberFormat('de-DE', { style: 'percent', maximumFractionDigits: 1, minimumFractionDigits: 1, signDisplay: 'exceptZero' });
const fmtPct = (v) => pctFmt.format(v).replace('-', '−');
const signMoney = (v, cur) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${fmtMoney(Math.abs(v), cur)}`;

// Vergleichszeiträume: Vortag (avg1/Verlauf), letzte Aktualisierung oder Cardmarket-Durchschnitte
const PERIODS = [
  ['1', 'Heute / 1T'],
  ['last', 'Seit letztem Mal'],
  ['7', '7 Tage'],
  ['30', '30 Tage'],
  ['scan', 'Seit Scan'],
];
let movePeriod = ls.get('karten.movePeriod', '') || '30';

function priceChange(c, period) {
  const p = c.price;
  if (!p?.value) return null;
  let from = null;
  if (period === '1') {
    if (Number.isFinite(p.avg1) && p.avg1 > 0) from = p.avg1;
    else {
      const h = (c.history || []).filter((x) => x.c === p.currency && Number.isFinite(x.v));
      if (h.length >= 2) from = h[h.length - 2].v;
    }
  } else if (period === 'last') from = c.prev?.c === p.currency ? c.prev.v : null;
  else if (period === 'scan') {
    const h = (c.history || []).filter((x) => x.c === p.currency);
    from = h.length > 1 ? h[0].v : null;
  } else if (period === '7') from = p.avg7;
  else if (period === '30') from = p.avg30;
  if (!from || !Number.isFinite(from)) return null;
  const diff = p.value - from;
  return { from, to: p.value, diff, pct: diff / from, currency: p.currency };
}

// ▲/▼ mit Vorzeichen, damit es nicht nur an der Farbe hängt
function movePill(m) {
  if (!m) return '<span class="move flat">–</span>';
  const dir = Math.abs(m.pct) < 0.0005 ? 'flat' : m.pct > 0 ? 'up' : 'down';
  const arrow = dir === 'up' ? '▲' : dir === 'down' ? '▼' : '●';
  return `<span class="move ${dir}"><span aria-hidden="true">${arrow}</span> ${esc(fmtPct(m.pct))}</span>`;
}

function periodNote(period) {
  return {
    1: 'Heutiger Trendpreis im Vergleich zum Vortages-Schnitt oder deinem vorherigen Verlaufspunkt.',
    last: 'Vergleich mit dem Preis vor deiner letzten Aktualisierung.',
    7: 'Heutiger Trendpreis gegenüber dem Durchschnitt der letzten 7 Tage auf Cardmarket.',
    30: 'Heutiger Trendpreis gegenüber dem Durchschnitt der letzten 30 Tage auf Cardmarket.',
    scan: 'Vergleich mit dem Preis am Tag, an dem du die Karte gescannt hast.',
  }[period];
}

function moverRow(c, m, maxAbsPct = 0.05) {
  const eurDiff = Games.toEur(m.diff, m.currency);
  const dir = Math.abs(m.pct) < 0.0005 ? 'flat' : m.pct > 0 ? 'up' : 'down';
  const barW = dir === 'flat' ? 0 : Math.max(10, Math.min(100, Math.round((Math.abs(m.pct) / Math.max(0.01, maxAbsPct)) * 100)));
  return `<a class="mover" href="#/karte/${esc(c.id)}">
    <span class="mover-img">${cardImg(thumbSrc(c))}</span>
    <span class="mover-info"><b>${esc(c.name)}</b><span>${esc([c.setName, numberLabel(c)].filter(Boolean).join(' · '))}</span>
      ${dir !== 'flat' ? `<span class="mover-bar-wrap"><span class="mover-bar-track"><span class="mover-bar ${dir}" style="width:${barW}%"></span></span><span class="mover-diff ${dir}">${esc(signMoney(eurDiff, 'EUR'))}</span></span>` : ''}
    </span>
    <span class="mover-num"><b>${esc(fmtPrice(m.to, m.currency))}</b>${movePill(m)}</span></a>`;
}

// ---------- Wertverlauf der Sammlung

const localDay = (v) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
// Wert je Tag, aus den gemerkten Preisen berechnet. Eine Karte zählt erst ab dem Tag, an dem sie dazukam.
// Entfernte oder verkaufte Karten sind nicht mehr gespeichert und fehlen deshalb auch rückwirkend.
function valueHistory(list) {
  const today = todayISO();
  const items = list.map((c) => {
    const own = c.ownValue > 0;
    const exact = !own && isExact(c);
    const hist = own ? [] : (c.history || []).filter((h) => h.d && (Number.isFinite(h.v) || (exact && h.x > 0)));
    const read = exact ? hist.filter((h) => h.x > 0) : [];
    // Ab diesem Tag zählt das Angebot in Sprache und Zustand, davor galt der Trendpreis
    const since = exact ? read[0]?.d || today : '';
    return { c, hist, read, since, added: localDay(c.createdAt) || hist[0]?.d || today };
  }).filter((x) => value(x.c) != null);
  const dates = new Set([today]);
  for (const x of items) {
    dates.add(x.added);
    for (const h of x.hist) if (h.d > x.added) dates.add(h.d);
  }
  const lastAt = (list, d) => { let hit = null; for (const h of list) { if (h.d > d) break; hit = h; } return hit; };
  const trendAt = (x, d) => { const h = lastAt(x.hist, d) || x.hist[0]; return h && Number.isFinite(h.v) ? Games.toEur(h.v, h.c || 'EUR') : null; };
  const valueAt = (x, d) => (d >= today ? value(x.c) : lastAt(x.read, d)?.x ?? trendAt(x, d) ?? value(x.c)) * qtyOf(x.c);
  return [...dates].filter((d) => d <= today).sort().map((d) => {
    let v = 0;
    let added = 0; // Anteil durch Karten, die an diesem Tag dazukamen
    let switched = 0; // Anteil durch die Umstellung vom Trendpreis auf Sprache + Zustand, keine echte Preisänderung
    for (const x of items) {
      if (x.added > d) continue;
      const now = valueAt(x, d);
      v += now;
      if (x.added === d) added += now;
      else if (x.since === d) switched += now - (trendAt(x, d) ?? now / qtyOf(x.c)) * qtyOf(x.c);
    }
    return { d, v: +v.toFixed(2), added, switched };
  });
}
const dayPoint = (p, from, span) => ({
  v: p.v,
  label: fmtDate(p.d, { day: 'numeric', month: 'numeric', year: '2-digit' }),
  short: fmtDate(p.d, { day: 'numeric', month: 'numeric' }),
  x: span ? (Date.parse(p.d) - from) / span : undefined,
});
function valueChart(days) {
  const from = Date.parse(days[0].d);
  const span = Date.parse(days[days.length - 1].d) - from;
  return lineChart(days.map((p) => dayPoint(p, from, span)), { currency: 'EUR', aria: 'Sammlungswert im Verlauf' });
}

const VALUE_RANGES = [[7, '7 Tage'], [30, '30 Tage'], [0, 'Alles']];
let valueRange = 0;
function valueHistoryBody() {
  const all = valueHistory(cards);
  let days = all;
  if (valueRange && all.length) {
    const start = localDay(Date.now() - valueRange * DAY);
    const before = all.filter((p) => p.d <= start).pop();
    days = [...(before ? [{ ...before, d: start }] : []), ...all.filter((p) => p.d > start)];
  }
  const pills = `<div class="pills sort-pills" role="group" aria-label="Zeitraum">${VALUE_RANGES.map(([k, l]) => `<button class="pill" type="button" data-range="${k}" aria-pressed="${valueRange === k}">${l}</button>`).join('')}</div>`;
  if (days.length < 2) return `${pills}<p class="muted">Noch zu wenig Werte für einen Verlauf. Ab morgen siehst du hier eine Linie.</p>`;
  const diff = days[days.length - 1].v - days[0].v;
  const added = days.slice(1).reduce((sum, p) => sum + p.added, 0);
  const switched = days.slice(1).reduce((sum, p) => sum + p.switched, 0);
  const row = (label, v) => `<div class="set-row static"><span class="k">${label}</span><span class="v gain ${v > 0.004 ? 'up' : v < -0.004 ? 'down' : ''}">${esc(signMoney(v, 'EUR'))}</span></div>`;
  return `${pills}
    ${valueChart(days)}
    <div class="set-list">
      ${row(`Veränderung seit ${esc(fmtDate(days[0].d, { day: 'numeric', month: 'numeric' }))}`, diff)}
      ${row('davon neue Karten', added)}
      ${Math.abs(switched) > 0.004 ? row('davon Umstellung auf Sprache + Zustand', switched) : ''}
      ${row('davon Preisänderungen', diff - added - switched)}
    </div>
    <p class="muted small">Berechnet aus den Preisen, die die App an einzelnen Tagen gespeichert hat. Verkaufte oder entfernte Karten sind nicht mehr eingerechnet.</p>`;
}
function openValueSheet() {
  if (prefs.hideValue) { toast('Der Wert ist ausgeblendet. Tipp auf das Auge, um ihn zu sehen.'); return; }
  openSheet(`<h2 class="sheet-title">Wertverlauf</h2>
    <p class="sheet-sub">Deine Sammlung: <b>${esc(fmtMoney(totalValue(cards)))}</b></p>
    <div class="vh-body">${valueHistoryBody()}</div>`, (form) => {
    form.addEventListener('click', (e) => {
      const b = e.target.closest('[data-range]');
      if (!b) return;
      valueRange = Number(b.dataset.range);
      form.querySelector('.vh-body').innerHTML = valueHistoryBody();
    });
  });
}

function portfolioChartHtml(own) {
  if (!own.length || prefs.hideValue) return '';
  const days = valueHistory(own);
  if (days.length < 2) return '';
  const first = days[0].v;
  const pct = first > 0 ? (days[days.length - 1].v - first - days.slice(1).reduce((s, p) => s + p.added + p.switched, 0)) / first : 0;
  return `<div class="hist-block">
    <div class="hist-head"><span>Depot-Verlauf</span>${movePill({ pct })}</div>
    ${valueChart(days)}
  </div>`;
}

function moversHtml() {
  const own = gameAll();
  const rows = own.map((c) => ({ c, m: priceChange(c, movePeriod) })).filter((x) => x.m);
  const up = rows.filter((x) => x.m.pct >= 0.0005).sort((a, b) => b.m.pct - a.m.pct);
  const down = rows.filter((x) => x.m.pct <= -0.0005).sort((a, b) => a.m.pct - b.m.pct);
  const maxAbs = Math.max(0.05, ...rows.map((x) => Math.abs(x.m.pct)));
  const flat = rows.length - up.length - down.length;
  const missing = own.length - rows.length;
  const from = rows.reduce((s, x) => s + Games.toEur(x.m.from, x.m.currency) * qtyOf(x.c), 0);
  const to = rows.reduce((s, x) => s + Games.toEur(x.m.to, x.m.currency) * qtyOf(x.c), 0);
  const total = from ? { from, to, diff: to - from, pct: (to - from) / from, currency: 'EUR' } : null;
  const stand = prefs.pricesAt ? new Date(prefs.pricesAt).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  const salesSum = Sales.salesSummary(Sales.getSales(ls));
  const salesProfitCls = salesSum.totalProfit > 0.005 ? 'up' : salesSum.totalProfit < -0.005 ? 'down' : 'flat';
  return `
    <div class="move-head">
      <button class="btn primary" type="button" data-act="refresh" ${refreshing ? 'disabled' : ''}>${icon.refresh}${refreshing ? 'Wird aktualisiert …' : 'Kurse aktualisieren'}</button>
      <span class="muted small">${stand ? `Stand ${esc(stand)} Uhr` : 'Noch nicht aktualisiert'}</span>
    </div>
    <div class="pills sort-pills" role="group" aria-label="Zeitraum">${PERIODS.map(([k, l]) => `<button class="pill" type="button" data-act="move-period" data-period="${k}" aria-pressed="${movePeriod === k}">${l}</button>`).join('')}</div>
    ${total ? `<div class="move-total">
      <span class="muted small">Deine Sammlung</span>
      <div class="move-total-main">${prefs.hideValue ? '' : `<span class="move-total-val">${esc(signMoney(total.diff, 'EUR'))}</span>`}${movePill(total)}</div>
    </div>` : ''}
    ${salesSum.count ? `<a class="move-total buy-total" href="#/verkaeufe" style="display:block;text-decoration:none;color:inherit">
      <span class="muted small">Realisiert aus Verkäufen · ${plural(salesSum.count, 'Verkauf', 'Verkäufe')} (${salesSum.longTermCount} × ≥ 1 Jahr)</span>
      <div class="move-total-main">${prefs.hideValue ? '' : `<span class="move-total-val">${esc(signMoney(salesSum.totalProfit, 'EUR'))}</span>`}<span class="move ${salesProfitCls}">Ansehen ${icon.chevron}</span></div>
    </a>` : ''}
    ${portfolioChartHtml(own)}
    <p class="muted small move-note">${prefs.priceKind === 'exact' ? 'Kurse zeigen, wie sich der Trendpreis über alle Sprachen und Zustände bewegt. ' : ''}${esc(periodNote(movePeriod))}${prefs.game !== 'pokemon' && (movePeriod === '7' || movePeriod === '30') ? ' Für One Piece und Yu-Gi-Oh! gibt es keine Durchschnittspreise, dort klappen „Heute / 1T“, „Seit letztem Mal“ und „Seit Scan“.' : ''}</p>
    ${!rows.length ? `<div class="empty album-empty"><p>${movePeriod === 'last' ? 'Noch kein Vergleich möglich. Tipp auf „Kurse aktualisieren“, dann siehst du hier, was sich seitdem getan hat.' : movePeriod === 'scan' || movePeriod === '1' ? 'Noch kein Vergleich möglich. Ab dem nächsten Aktualisieren siehst du hier die Veränderung pro Tag.' : 'Für deine Karten gibt es noch keine Cardmarket-Durchschnitte.'}</p></div>` : ''}
    ${up.length ? `<h2 class="sub-title">Gestiegen <span class="count">${up.length}</span></h2><div class="mover-list">${up.map((x) => moverRow(x.c, x.m, maxAbs)).join('')}</div>` : ''}
    ${down.length ? `<h2 class="sub-title">Gefallen <span class="count">${down.length}</span></h2><div class="mover-list">${down.map((x) => moverRow(x.c, x.m, maxAbs)).join('')}</div>` : ''}
    ${flat || missing ? `<p class="muted small" style="margin-top:14px">${[flat ? `${plural(flat, 'Karte', 'Karten')} unverändert` : '', missing ? `${plural(missing, 'Karte', 'Karten')} ohne Vergleichswert` : ''].filter(Boolean).join(', ')}.</p>` : ''}`;
}

// ---------- Meine Karte: Anzahl, Zustand, Kaufpreis, Gewinn

function mineBlock(c) {
  const n = qtyOf(c);
  const g = gainOf(c);
  const cond = conditionName(c.condition);
  const b = buyOf(c);
  const unit = value(c);
  const hold = c.buy?.date ? Sales.holdingInfo(c.buy.date) : null;
  return `<h2 class="sub-title">Meine Karte</h2>
    <div class="set-list mine">
      <div class="set-row static"><span class="k">${icon.stack}Anzahl</span>
        <span class="stepper" role="group" aria-label="Anzahl">
          <button class="icon-btn" type="button" data-act="qty" data-d="-1" data-id="${esc(c.id)}" aria-label="Ein Exemplar weniger" ${n <= 1 ? 'disabled' : ''}>${icon.minus}</button>
          <output aria-live="polite">${n}</output>
          <button class="icon-btn" type="button" data-act="qty" data-d="1" data-id="${esc(c.id)}" aria-label="Ein Exemplar mehr">${icon.plus}</button>
        </span></div>
      ${n > 1 && unit != null && !prefs.hideValue ? `<div class="set-row static"><span class="k">${icon.tag}Wert zusammen</span><span class="v">${n} × ${esc(fmtMoney(unit))} = <b>${esc(fmtMoney(unit * n))}</b></span></div>` : ''}
      <button class="set-row" type="button" data-act="condition" data-id="${esc(c.id)}"><span class="k">${icon.sparkle}Zustand</span>
        <span class="v">${cond ? `${esc(cond)}${c.conditionBy === 'ai' ? '<span class="ai-chip">geschätzt</span>' : ''}` : 'Eintragen'}${icon.chevron}</span></button>
      <button class="set-row" type="button" data-act="own-value" data-id="${esc(c.id)}"><span class="k">${icon.edit}Eigener Wert</span>
        <span class="v">${c.ownValue > 0 ? esc(fmtMoney(c.ownValue)) : 'Optional'}${icon.chevron}</span></button>
      ${(c.price?.source === 'cardmarket' || exactOf(c)) && !c.ownValue ? `<button class="set-row" type="button" data-act="price-kind" data-id="${esc(c.id)}"><span class="k">${icon.filter}Preisart</span>
        <span class="v">${esc(c.priceKind ? kindName(c.priceKind) : `Standard (${kindName(prefs.priceKind)})`)}${icon.chevron}</span></button>` : ''}
      <button class="set-row" type="button" data-act="buy" data-id="${esc(c.id)}"><span class="k">${icon.tag}Kaufpreis</span>
        <span class="v">${b != null ? `${esc(fmtMoney(b))}${n > 1 ? ' pro Stück' : ''}` : 'Eintragen'}${icon.chevron}</span></button>
      ${g ? `<div class="set-row static"><span class="k">${icon.up}${g.diff >= 0 ? 'Gewinn' : 'Verlust'}</span><span class="v gain ${g.diff > 0.004 ? 'up' : g.diff < -0.004 ? 'down' : ''}">${esc(signMoney(g.diff, 'EUR'))}${g.pct != null ? ` (${esc(fmtPct(g.pct))})` : ''}</span></div>` : ''}
      ${hold?.days !== null && hold ? `<div class="set-row static"><span class="k">${icon.shield}Haltefrist</span><span class="v"><span class="hold-tag ${hold.longTerm ? 'ok' : ''}">${esc(hold.label)}</span></span></div>` : ''}
    </div>
    ${c.conditionBy === 'ai' && cond ? `<p class="muted small mine-note">Zustand von der KI nach dem Foto geschätzt${c.conditionNote ? `: ${esc(c.conditionNote)}` : '.'} Rückseite und feine Kratzer sieht sie nicht.</p>` : ''}`;
}

function openConditionSheet(id) {
  const c = byId(id) || wishById(id) || (scan?.preview?.id === id ? scan.preview : null);
  if (!c) return;
  const steps = exactOf(c) ? Object.fromEntries(Offers.ladder(c.offers, offerKey(c))) : {};
  openSheet(`
    <h2 class="sheet-title">Zustand</h2>
    <p class="sheet-sub">Nach der Skala von Cardmarket.${c.conditionBy === 'ai' && c.condition ? ` Die KI hat ${esc(conditionName(c.condition))} geschätzt${c.conditionNote ? ` (${esc(c.conditionNote)})` : ''}.` : ''}</p>
    <div class="set-list">${CONDITIONS.map(([k, name, desc]) => `<button class="set-row" type="button" data-v="${k}" aria-pressed="${c.condition === k}">
      <span class="k cond-k"><b>${esc(name)}</b><small>${esc(desc)}</small></span><span class="v">${steps[k] > 0 ? esc(fmtMoney(steps[k])) : ''}${c.condition === k ? icon.check : ''}</span></button>`).join('')}
      <button class="set-row" type="button" data-v="" aria-pressed="${!c.condition}"><span class="k">Weiß ich nicht</span><span class="v">${!c.condition ? icon.check : ''}</span></button>
    </div>
    <div class="sheet-actions single"><button class="btn outline" type="button" data-close>Abbrechen</button></div>`, (form) => {
    form.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      e.preventDefault();
      closeSheet();
      await setCondition(id, b.dataset.v);
    });
  });
}
// Zustand festlegen (Sammlung, Wunschliste oder nur angesehene Karte). Der Preis geht sofort mit.
async function setCondition(id, v) {
  const c = byId(id);
  if (c) {
    const { condition = '', conditionBy = '', conditionNote = '' } = c;
    if (condition === v && conditionBy === 'user') return;
    const apply = async (fields) => { Object.assign(c, fields); await DB.putCard(c); render(); };
    await apply({ condition: v, conditionBy: v ? 'user' : '', conditionNote: '' });
    if (isExact(c) && condition !== v) toast(`${conditionName(v) || 'Ohne Zustand'}: ${priceText(c)}`, { label: 'Rückgängig', run: () => apply({ condition, conditionBy, conditionNote }) }, 5000);
  } else if (wishById(id)) {
    updateWish(id, (w) => { w.condition = v; });
    render();
  } else if (scan?.preview?.id === id) {
    Object.assign(scan.preview, { condition: v, conditionBy: 'user', conditionNote: '' });
    // Kommt die Karte doch in die Sammlung, gilt der gewählte Zustand
    if (scan.ai) Object.assign(scan.ai, { condition: v, conditionBy: 'user', conditionNote: '' });
    render();
  }
}

function openBuySheet(id) {
  const c = byId(id);
  if (!c) return;
  const n = qtyOf(c);
  const cur = buyOf(c);
  openSheet(`
    <h2 class="sheet-title">Kaufpreis</h2>
    <p class="sheet-sub">Was hast du für ${n > 1 ? 'ein Exemplar' : 'die Karte'} bezahlt? Daraus rechnet die App deinen Gewinn oder Verlust.</p>
    <div class="two">
      <label class="field"><span>Preis${n > 1 ? ' pro Stück' : ''}</span><input name="price" inputmode="decimal" autocomplete="off" placeholder="z. B. 12,50" value="${cur != null ? esc(cur.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) : ''}"></label>
      <label class="field"><span>Gekauft am</span><input name="date" type="date" value="${esc(c.buy?.date || String(c.createdAt || '').slice(0, 10) || todayISO())}"></label>
    </div>
    <p class="form-error" data-err></p>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Speichern</button></div>
    ${cur != null ? '<button class="link-btn danger" type="button" data-remove>Kaufpreis entfernen</button>' : ''}`, (form) => {
    form.price.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = parseEuro(form.price.value);
      if (v == null) { form.querySelector('[data-err]').textContent = 'Gib einen Betrag ein, z. B. 12,50.'; return; }
      c.buy = { price: v, date: form.date.value || '' };
      await DB.putCard(c);
      closeSheet();
      render();
      notifyNewBadges();
    });
    form.querySelector('[data-remove]')?.addEventListener('click', async () => {
      delete c.buy;
      await DB.putCard(c);
      closeSheet();
      render();
    });
  });
}

// ---------- Preisentwicklung auf der Kartenseite

function priceHistoryBlock(c, { since = 'Seit du die Karte hast', start = 'Dein eigener Verlauf beginnt am' } = {}) {
  const p = c.price;
  const exact = isExact(c) ? exactHistory(c) : [];
  if (!p && !exact.length) return '';
  let out = '<h2 class="sub-title">Preisentwicklung</h2>';
  if (exact.length >= 2) {
    const span = Date.parse(exact[exact.length - 1].d) - Date.parse(exact[0].d);
    const from = exact[0].x;
    out += `<div class="hist-block">
      <div class="hist-head"><span>${esc(exactWords(c))}</span>${movePill({ pct: (exact[exact.length - 1].x - from) / from })}</div>
      ${lineChart(exact.map((h) => dayPoint({ d: h.d, v: h.x }, Date.parse(exact[0].d), span)), { currency: 'EUR', aria: `Günstigstes Angebot seit ${fmtDate(exact[0].d)}` })}
      <p class="muted small">Günstigstes Angebot auf Cardmarket seit ${esc(fmtDate(exact[0].d))}.</p>
    </div>`;
  } else if (exact.length) out += `<p class="muted small hist-empty">Der Verlauf für ${esc(exactWords(c))} beginnt am ${esc(fmtDate(exact[0].d))}. Jedes Mal, wenn du den Preis holst, kommt ein Punkt dazu.</p>`;
  if (!p) return out;
  const cur = p.currency;
  // Aus Cardmarket sofort verfügbar: Durchschnitte über 30, 7 und 1 Tag und der heutige Trend
  if (p.source === 'cardmarket' && [p.avg30, p.avg7, p.avg1, p.trend].filter(Number.isFinite).length >= 3) {
    const m = priceChange(c, '30');
    const pts = [['Ø 30 Tage', p.avg30], ['Ø 7 Tage', p.avg7], ['Gestern', p.avg1], ['Heute', p.trend ?? p.value]]
      .filter(([, v]) => Number.isFinite(v)).map(([label, v]) => ({ label, short: label, v }));
    out += `<div class="hist-block">
      <div class="hist-head"><span>${exact.length ? 'Trendpreis, alle Sprachen und Zustände' : 'Laut Cardmarket'}</span>${m ? movePill(m) : ''}</div>
      ${lineChart(pts, { currency: cur, axis: 'all', aria: `Preis laut Cardmarket: ${pts.map((x) => `${x.label} ${fmtMoney(x.v, cur)}`).join(', ')}` })}
      <p class="muted small">${m ? `Heute ${esc(fmtPct(m.pct))} gegenüber dem 30-Tage-Schnitt.` : ''} Die ersten Punkte sind Durchschnitte, kein Tageskurs.</p>
    </div>`;
  }
  if (exact.length) return out;
  // Eigene Aufzeichnung: ein Punkt pro Tag, an dem aktualisiert wurde
  const hist = (c.history || []).filter((h) => h.c === cur && Number.isFinite(h.v));
  if (hist.length >= 2) {
    const t0 = Date.parse(hist[0].d);
    const t1 = Date.parse(hist[hist.length - 1].d);
    const span = Math.max(1, t1 - t0);
    const pts = hist.map((h) => {
      const label = fmtDate(h.d, { day: 'numeric', month: 'numeric', year: '2-digit' });
      return { label, short: fmtDate(h.d, { day: 'numeric', month: 'numeric' }), v: Games.toEur(h.v, cur), x: (Date.parse(h.d) - t0) / span };
    });
    const m = priceChange(c, 'scan');
    out += `<div class="hist-block">
      <div class="hist-head"><span>${esc(since)}</span>${m ? movePill(m) : ''}</div>
      ${lineChart(pts, { currency: 'EUR', aria: `Dein Preisverlauf vom ${pts[0].label} bis ${pts[pts.length - 1].label}` })}
      ${dailyDeltaBars(hist, { currency: cur, maxDays: 8 })}
      ${m ? `<p class="muted small">${esc(signMoney(Games.toEur(m.diff, cur), 'EUR'))} seit ${esc(fmtDate(hist[0].d))}${cur === 'USD' ? ' (umgerechnet aus Dollar)' : ''}</p>` : ''}
    </div>`;
  } else {
    out += `<p class="muted small hist-empty">${esc(start)} ${esc(fmtDate(hist[0]?.d || c.createdAt))}. Jedes Mal, wenn du die Preise aktualisierst, kommt ein Punkt dazu (einer pro Tag).</p>`;
  }
  return out;
}

// Hinweis unter dem Kartenbild: Es ist das Bild aus der Datenbank, nicht dein Foto
function imageNote(c) {
  if (ownPhotos.has(c.id)) return `<p class="img-note">${icon.image}<span>Dein eigenes Bild dieser Karte.</span></p>`;
  return `<p class="img-note" data-img-note data-lang="${esc(langOf(c))}">${icon.info}<span>Bild aus der Kartendatenbank. Deine Karte kann anders aussehen, z. B. in einer anderen Sprache.</span></p>`;
}
// Erscheint nur, wenn statt eines Bildes der Platzhalter zu sehen ist (per CSS :has)
function ownHint(act, text) {
  return `<div class="own-hint"><p>Für diese Karte gibt es kein Bild in der Datenbank.</p>
    <button class="btn ghost" type="button" data-act="${act}">${icon.image}${text}</button></div>`;
}
// Welche Sprache zeigt das tatsächlich geladene Bild?
function imageLangOf(src) {
  const m = String(src).match(/assets\.tcgdex\.net\/([a-z-]+)\//);
  if (m) return m[1];
  return /pokemontcg\.io|ygoprodeck\.com|optcgapi\.com/.test(src) ? 'en' : '';
}
document.addEventListener('load', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.classList.contains('card-img')) return;
  const note = img.closest('.detail-photo, .scan-stage')?.parentElement?.querySelector('[data-img-note]');
  if (!note) return;
  const want = note.dataset.lang;
  const have = imageLangOf(img.currentSrc || img.src);
  if (want && have && want !== have && TCG.LANG_NAMES[want] && TCG.LANG_NAMES[have]) {
    note.classList.add('warn');
    note.querySelector('span').textContent = `Bild aus der Kartendatenbank in ${TCG.LANG_NAMES[have]}. Deine Karte ist auf ${TCG.LANG_NAMES[want]} und sieht deshalb etwas anders aus.`;
  }
}, true);

// ---------- Kartenseite

function viewCard(id) {
  const c = byId(id);
  if (!c) {
    return `<div class="top-bar"><a class="glass-btn" href="#/sammlung" aria-label="Zurück">${icon.back}</a></div>
      <div class="empty"><h2>Karte nicht gefunden</h2><p>Vielleicht wurde sie gelöscht.</p></div>`;
  }
  if (isSealed(c)) return viewSealed(c);
  document.title = `${c.name} · Cultor TCG`;
  const src = photoSrc(c);
  const rows = [
    ['Spiel', esc(Games.gameName(gameOf(c)))],
    ['Set', esc(c.setName)],
    ['Nummer', esc(numberLabel(c))],
    ['Seltenheit', gameOf(c) === 'yugioh' && (c.code || c.localId) ? `<button class="link-btn inline" type="button" data-act="set-rarity" data-id="${esc(c.id)}" aria-label="Seltenheit ändern, jetzt ${esc(c.rarity || 'unbekannt')}">${esc(c.rarity || 'Unbekannt')}${icon.edit}</button>` : esc(c.rarity)],
    ['Sprache', `<button class="link-btn inline" type="button" data-act="set-language" data-id="${esc(c.id)}" aria-label="Sprache ändern, jetzt ${esc(langName(langOf(c)) || 'unbekannt')}">${esc(langName(langOf(c)) || 'Unbekannt')}${icon.edit}</button>`],
    ['Alben', (() => {
      const names = albums().filter((a) => (a.cardIds || []).includes(c.id)).map((a) => a.name);
      return `<button class="link-btn inline" type="button" data-act="card-albums" data-id="${esc(c.id)}" aria-label="Alben ändern, jetzt ${esc(names.join(', ') || 'in keinem Album')}">${esc(names.join(', ') || 'Zu Album hinzufügen')}${icon.edit}</button>`;
    })()],
    ['Illustration', esc(c.illustrator)],
    ['Gescannt am', esc(fmtDate(c.createdAt))],
  ].filter(([, v]) => v);
  return `
    <div class="top-bar"><button class="glass-btn" type="button" data-act="back" aria-label="Zurück">${icon.back}</button></div>
    <div class="detail-photo">
      ${src.length ? `<button type="button" data-act="zoom" style="all:unset;display:block;cursor:zoom-in" aria-label="Bild groß ansehen">${cardImg(src, c.name)}</button>` : cardImg('', c.name)}
    </div>
    ${ownPhotos.has(c.id) ? '' : ownHint('own-photo', ownBusy === c.id ? 'Bild wird zugeschnitten …' : 'Eigenes Bild einfügen')}
    ${src.length ? imageNote(c) : ''}
    <h1 class="detail-title">${esc(c.name)}</h1>
    <p class="detail-sub">${esc([c.setName, numberLabel(c)].filter(Boolean).join(' · '))}</p>
    ${priceBlock(c)}
    ${cmEditionButton(c)}
    ${variantPills(c, 'variant')}
    ${mineBlock(c)}
    ${dupsOf(c).length ? `<div class="notice dup-notice">${icon.stack}<div><p>Diese Karte ist noch ${dupsOf(c).length === 1 ? 'ein weiteres Mal' : `${dupsOf(c).length} weitere Male`} einzeln eingetragen.</p>
      <button class="link-btn" type="button" data-act="merge-card" data-id="${esc(c.id)}">Zu einem Eintrag zusammenführen</button></div></div>` : ''}
    ${priceHistoryBlock(c)}
    <h2 class="sub-title">Angaben</h2>
    <dl class="kv">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>
    <div class="btn-col">
      <button class="btn primary block" type="button" data-act="sell" data-id="${esc(c.id)}">${icon.tag}Als verkauft markieren</button>
      ${showcasePicker(c)}
      ${c.tcgId && !(wantsExact(c) && offerKey(c)) ? `<button class="btn outline block" type="button" data-act="refresh-one">${icon.refresh}Preis aktualisieren</button>` : ''}
      ${cardmarketLinksHtml(c)}
      <button class="btn outline block" type="button" data-act="own-photo" ${ownBusy === c.id ? 'disabled' : ''}>${icon.image}${ownBusy === c.id ? 'Bild wird zugeschnitten …' : ownPhotos.has(c.id) ? 'Eigenes Bild ersetzen' : 'Eigenes Bild einfügen'}</button>
      ${ownPhotos.has(c.id) ? `<button class="btn outline block" type="button" data-act="own-remove">${icon.cards}Wieder Katalogbild verwenden</button>` : ''}
      <button class="btn outline block" type="button" data-act="reassign">${icon.edit}Andere Karte zuordnen</button>
      <button class="link-btn danger" type="button" data-act="delete">${icon.trash}Aus der Sammlung entfernen</button>
    </div>`;
}

async function refreshOne(id) {
  const c = byId(id);
  if (!c?.tcgId && !(isSealed(c) && c.cmId)) return;
  try {
    if (!(await fetchFresh(c, { force: true }))) throw new Error(isSealed(c) ? 'Für dieses Produkt gibt es gerade keinen neuen Preis.' : 'Für diese Karte gibt es gerade keinen neuen Preis.');
    await DB.putCard(c);
    render();
    toast(priceText(c) ? `Aktueller Preis: ${priceText(c)}` : 'Gerade gibt es keinen Preis für diese Karte.');
  } catch (ex) {
    toast(ex.message);
  }
}

async function removeCard(id, { undo = true } = {}) {
  const c = byId(id);
  if (!c) return;
  const own = ownPhotos.get(id);
  await DB.deleteCard(id);
  ownPhotos.delete(id);
  await loadCards();
  if (undo) {
    toast(isSealed(c) ? 'Produkt entfernt' : 'Karte entfernt', { label: 'Rückgängig', run: async () => {
      await DB.putCard(c);
      if (own) await setOwnPhoto(id, own.full, own.thumb);
      await loadCards();
      render();
    } }, 6000);
  }
}

// ---------- Zur Seite wischen entfernt (nur in der Sammlung: Karten und Sealed)
// Waagerecht wischen; senkrecht scrollt wie gewohnt. Bei mehreren Exemplaren eins weniger, sonst ganz entfernen.
// Immer mit „Rückgängig“.
async function swipeRemove(id) {
  const c = byId(id);
  if (!c) return;
  ls.set('karten.swipeHint', '1');
  if (qtyOf(c) > 1) {
    const before = qtyOf(c);
    c.qty = before - 1;
    await DB.putCard(c);
    await loadCards();
    render();
    toast(`Ein Exemplar entfernt, jetzt ×${c.qty}`, { label: 'Rückgängig', run: async () => {
      c.qty = before;
      await DB.putCard(c);
      await loadCards();
      render();
    } }, 6000);
    return;
  }
  await removeCard(id);
  render();
}

(() => {
  let st = null; // { tile, id, x, y, dx, locked, pid }
  let justSwiped = 0;
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const reset = (tile, animate = true) => {
    tile.style.transition = animate && !reduce() ? 'transform .2s ease, opacity .2s ease' : '';
    tile.style.transform = '';
    tile.style.opacity = '';
    tile.classList.remove('swiping', 'armed');
    tile.querySelector('.swipe-del')?.remove();
  };
  document.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    const tile = e.target.closest?.('#app .card-grid .tile');
    if (!tile || parseRoute().page !== 'sammlung') return;
    const id = decodeURIComponent((tile.getAttribute('href') || '').split('/').pop() || '');
    if (!byId(id)) return;
    st = { tile, id, x: e.clientX, y: e.clientY, dx: 0, locked: false, pid: e.pointerId };
  }, { passive: true });
  document.addEventListener('pointermove', (e) => {
    if (!st || e.pointerId !== st.pid) return;
    const dx = e.clientX - st.x;
    const dy = e.clientY - st.y;
    if (!st.locked) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { st = null; return; } // scrollt
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      st.locked = true;
      st.tile.classList.add('swiping');
      st.tile.style.transition = '';
      try { st.tile.setPointerCapture(e.pointerId); } catch { /* egal */ }
      const c = byId(st.id);
      st.tile.insertAdjacentHTML('beforeend', `<span class="swipe-del" aria-hidden="true">${icon.trash}<b>${qtyOf(c) > 1 ? '−1' : 'Entfernen'}</b></span>`);
    }
    st.dx = dx;
    const w = st.tile.offsetWidth || 100;
    const armed = Math.abs(dx) > Math.min(90, w * 0.45);
    st.tile.style.transform = `translateX(${dx}px) rotate(${dx / w * 4}deg)`;
    st.tile.style.opacity = String(Math.max(0.35, 1 - Math.abs(dx) / (w * 2.2)));
    st.tile.classList.toggle('armed', armed);
  });
  const end = (e) => {
    if (!st || e.pointerId !== st.pid) return;
    const { tile, id, dx, locked } = st;
    st = null;
    if (!locked) return;
    justSwiped = Date.now();
    const w = tile.offsetWidth || 100;
    if (e.type === 'pointerup' && Math.abs(dx) > Math.min(90, w * 0.45)) {
      tile.style.transition = reduce() ? '' : 'transform .18s ease-in, opacity .18s ease-in';
      tile.style.transform = `translateX(${Math.sign(dx) * w * 1.6}px)`;
      tile.style.opacity = '0';
      setTimeout(() => { swipeRemove(id); }, reduce() ? 0 : 170);
    } else reset(tile);
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  // Nach dem Wischen keinen Tipp auf die Karte auslösen
  document.addEventListener('click', (e) => {
    if (Date.now() - justSwiped < 400 && e.target.closest?.('.card-grid .tile')) { e.preventDefault(); e.stopPropagation(); }
  }, true);
})();

// Eigenes Bild aus einem Foto machen: mit Schlüssel liefert die KI die Ecken zum Ausschneiden
let ownBusy = '';
async function ownPhotoFromFile(id, file) {
  ownBusy = id;
  render();
  try {
    const blob = await Img.prepareForAi(file);
    let ai = null;
    if (AI.hasKey() && !isSealed(byId(id))) ai = (await AI.identifyCard(blob).catch(() => ({ card: null }))).card;
    const out = await Img.cardPhotoData(blob, ai);
    await setOwnPhoto(id, out.full, out.thumb);
    toast(out.straightened ? 'Eigenes Bild gespeichert, zugeschnitten und gerade gezogen' : 'Eigenes Bild gespeichert');
  } catch (ex) {
    toast(ex.message || 'Das Bild konnte nicht gespeichert werden.');
  }
  ownBusy = '';
  render();
}

// ---------- Sealed-Produkte (Booster, Displays, Elite-Trainer-Boxen, Tins, Decks …)
// Liegen wie Karten in der Sammlung (kind: 'sealed'), mit Preis aus dem täglichen Cardmarket-Abgleich.

function sealedHtml() {
  const list = gameSealed();
  const gname = Games.gameName(prefs.game);
  return `<div class="sealed-actions">
      <button class="btn primary" type="button" data-act="sealed-photo">${icon.scan}Foto machen</button>
      <button class="btn outline" type="button" data-act="sealed-search">${icon.search}Suchen</button>
    </div>
    ${list.length ? `<div class="card-grid sealed-grid">${list.map(tile).join('')}</div>`
      : `<div class="empty album-empty"><p>Hier sammelst du versiegelte ${esc(gname)}-Produkte: Booster, Displays${prefs.game === 'pokemon' ? ', Elite-Trainer-Boxen' : ''}, Tins und Decks. Fotografier die Verpackung oder such im Katalog. Die Preise kommen einmal am Tag von Cardmarket, du kannst aber auch deinen eigenen Wert eintragen.</p></div>`}`;
}

// Ein Katalog-Eintrag als Zeile: voller Name (bricht um), Art und Preis, Bild wenn vorhanden
function sealedChoice(x, act, idx, extra = '') {
  const price = Sealed.priceOf(x);
  const img = Sealed.imageOf(x);
  return `<button class="sealed-row ${extra}" type="button" data-act="${act}" data-idx="${idx}">
    <span class="sr-img">${img ? cardImg(img, '') : `<span class="sealed-ph" aria-hidden="true">${icon.box}</span>`}</span>
    <span class="sr-text"><b>${esc(x.n)}</b><span>${esc([Sealed.typeName(x.t), price ? fmtMoney(price.value) : 'ohne Preis'].join(' · '))}</span></span></button>`;
}

// Suche im Sealed-Katalog. onPick(eintrag | null, suchtext): null = ohne Katalog anlegen
function openSealedSearch({ game = prefs.game, prefill = '', title = 'Sealed-Produkt suchen', onPick }) {
  let type = '';
  let results = [];
  let timer = 0;
  openSheet(`
    <h2 class="sheet-title">${esc(title)}</h2>
    <p class="sheet-sub">${esc(Games.gameName(game))}: Name der Erweiterung und Art, z. B. „Paldea Evolved Display“ oder „151 Elite Trainer Box“. Deutsch geht auch.</p>
    <label class="search"><span class="visually-hidden">Suchen</span>${icon.search}<input name="q" type="search" autocomplete="off" placeholder="Suchen" value="${esc(prefill)}"></label>
    <div class="pills sealed-types" role="group" aria-label="Art">${[['', 'Alle'], ...Sealed.TYPES.filter(([k]) => k !== 'other')].map(([k, l]) => `<button class="pill" type="button" data-type="${k}" aria-pressed="${k === type}">${esc(l)}</button>`).join('')}</div>
    <div class="sealed-list sealed-results" data-results><p class="muted">Katalog wird geladen …</p></div>
    <button class="link-btn" type="button" data-plain>Nicht dabei? Ohne Katalog anlegen</button>`, (form) => {
    const box = form.querySelector('[data-results]');
    const run = async () => {
      try {
        results = await Sealed.search(game, form.q.value, { type });
        box.innerHTML = results.length ? results.map((x, k) => sealedChoice(x, 'sp-pick', k)).join('')
          : `<p class="muted">Nichts gefunden. Versuch es mit weniger Wörtern oder auf Englisch.</p>`;
      } catch (ex) {
        box.innerHTML = `<p class="muted">${esc(ex.message)}</p>`;
      }
    };
    form.q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 160); });
    form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
    form.querySelector('.sealed-types').addEventListener('click', (e) => {
      const b = e.target.closest('[data-type]');
      if (!b) return;
      type = b.dataset.type;
      form.querySelectorAll('[data-type]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      run();
    });
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act="sp-pick"]');
      if (!b) return;
      e.stopPropagation();
      const x = results[Number(b.dataset.idx)];
      closeSheet();
      onPick?.(x, form.q.value.trim());
    });
    form.querySelector('[data-plain]').addEventListener('click', () => { const q = form.q.value.trim(); closeSheet(); onPick?.(null, q); });
    run();
  });
}

// Ein Produkt in die Sammlung legen. Gleiches Produkt im gleichen Zustand: Anzahl erhöhen.
async function addSealed(x, game, extra = {}) {
  const cond = extra.condition || 'sealed';
  const same = x ? cards.find((c) => isSealed(c) && c.cmId === x.i && gameOf(c) === game && (c.condition || 'sealed') === cond) : null;
  if (same) {
    same.qty = qtyOf(same) + 1;
    await DB.putCard(same);
    await loadCards();
    return { item: same, merged: true };
  }
  const item = { id: uuid(), createdAt: new Date().toISOString(), ...Sealed.fromCatalog(x, game, extra), condition: cond };
  applyPrice(item, { resetHistory: true });
  await DB.putCard(item);
  await loadCards();
  return { item, merged: false };
}

async function pickSealed(x, game, { name = '' } = {}) {
  if (!x && !name) { toast('Gib zuerst einen Namen ein.'); return; }
  const { item, merged } = await addSealed(x, game, x ? {} : { name });
  if (merged) toast(`Schon in der Sammlung, jetzt ×${qtyOf(item)}`);
  location.hash = `#/karte/${item.id}`;
}

// Foto einer Verpackung: KI liest Produkt und Art, die App sucht passende Einträge im Katalog
let sealedScan = null; // { token, file, url, status, ai, candidates, error }
// ai: schon gelesen (vom normalen Scan). batchId: Eintrag im Stapel, der danach erledigt ist.
function startSealedScan(file, { ai = null, priceOnly = false, batchId = '' } = {}) {
  if (!AI.hasKey()) { openKeySheet(() => startSealedScan(file, { ai, priceOnly, batchId })); return; }
  if (sealedScan?.url) URL.revokeObjectURL(sealedScan.url);
  const token = uuid();
  sealedScan = { token, file, url: URL.createObjectURL(file), status: ai ? 'matching' : 'reading', ai, candidates: [], error: '', priceOnly, batchId };
  if (parseRoute().page === 'sealed-scan') render();
  else location.hash = '#/sealed-scan';
  runSealedScan(token);
}
async function runSealedScan(token) {
  const s = sealedScan;
  try {
    s.blob = await Img.prepareForAi(s.file);
    const ai = s.ai || await AI.identifySealed(s.blob);
    if (sealedScan?.token !== token) return;
    s.ai = ai;
    if (!ai.isSealed) { s.status = 'none'; render(); return; }
    s.status = 'matching';
    render();
    // 1. Breite Vorauswahl aus dem Katalog, 2. die KI sucht mit dem Foto das passende Produkt heraus
    const list = await Sealed.shortlist(ai);
    let pick = { best: -1, others: [], sure: false };
    let picked = false;
    if (list.length) pick = await AI.pickSealed(s.blob, ai, list.map((x) => x.n)).then((r) => { picked = true; return r; }, () => pick);
    if (sealedScan?.token !== token) return;
    const chosen = [pick.best, ...pick.others].filter((i) => i >= 0).map((i) => list[i]);
    const rest = (await Sealed.matchAi(ai)).filter((x) => !chosen.includes(x));
    // Antwortet die KI beim Aussuchen nicht (überlastet), den besten Namens-Treffer vorschlagen
    if (!picked && rest.length) chosen.push(rest.shift());
    s.best = pick.best >= 0 ? list[pick.best] : !picked ? chosen[0] || null : null;
    s.candidates = [...chosen, ...rest].slice(0, 12);
    s.status = 'choose';
  } catch (ex) {
    if (sealedScan?.token !== token) return;
    s.status = 'error';
    s.error = ex.message || 'Unbekannter Fehler';
  }
  if (parseRoute().page === 'sealed-scan') render();
}
async function finishSealedScan(x) {
  const s = sealedScan;
  if (!s?.ai) return;
  const game = s.ai.game || 'pokemon';
  const extra = { condition: s.ai.condition || 'sealed', language: s.ai.language || '', ai: { name: s.ai.name, nameEn: s.ai.nameEn, type: s.ai.type } };
  if (!x) Object.assign(extra, { name: s.ai.nameEn || s.ai.name || 'Sealed-Produkt', sealedType: s.ai.type || 'other' });
  try {
    const { item, merged } = await addSealed(x, game, extra);
    if (!merged) {
      // Das eigene Foto wird das Bild des Produkts (der Katalog hat nicht für alles ein Bild)
      const out = await Img.cardPhotoData(s.blob || s.file, { box: s.ai.box }).catch(() => null);
      if (out) await setOwnPhoto(item.id, out.full, out.thumb);
    } else toast(`Schon in der Sammlung, jetzt ×${qtyOf(item)}`);
    prefs.game = game;
    const fromBatch = batch?.items.find((y) => y.id === s.batchId);
    closeSealedScan(false);
    if (fromBatch) {
      Object.assign(fromBatch, { status: 'done', cardId: item.id, merged });
      location.hash = '#/stapel';
    } else location.hash = `#/karte/${item.id}`;
  } catch (ex) {
    toast(ex.message || 'Speichern hat nicht geklappt.');
  }
}
function closeSealedScan(go = true) {
  if (sealedScan?.url) URL.revokeObjectURL(sealedScan.url);
  const fromBatch = !!sealedScan?.batchId && !!batch;
  sealedScan = null;
  if (go && fromBatch) location.hash = '#/stapel';
  else if (go) { setCollView('sealed'); location.hash = '#/sammlung'; }
}

function viewSealedScan() {
  const s = sealedScan;
  if (!s) { location.replace('#/sammlung'); return null; }
  document.title = 'Sealed erkennen · Cultor TCG';
  const top = `<div class="top-bar"><button class="glass-btn" type="button" data-act="ss-close" aria-label="Schließen">${icon.close}</button></div>`;
  const stage = `<div class="scan-stage sealed-stage">${cardImg(s.url, 'Dein Foto')}</div>`;
  if (s.status === 'reading' || s.status === 'matching') {
    return `${top}${stage}<div class="scan-status busy-status"><h1>${s.status === 'reading' ? 'Verpackung wird gelesen …' : 'Suche im Katalog …'}</h1><p>Das dauert ein paar Sekunden.</p></div>`;
  }
  if (s.status === 'choose') {
    const seen = [s.ai.name || s.ai.nameEn, Sealed.typeName(s.ai.type)].filter(Boolean).join(' · ');
    const list = s.candidates;
    const start = s.best ? 1 : 0;
    const more = list.slice(start, s.showAll ? 12 : start + 4);
    return `${top}${stage}
      <div class="scan-status"><h1>${s.best ? 'Ist es das?' : list.length ? 'Nicht sicher gefunden' : 'Nicht im Katalog gefunden'}</h1>
        <p>Auf der Verpackung: ${esc(seen)}${s.ai.language ? ` · ${esc(langName(s.ai.language) || s.ai.language)}` : ''}</p>${s.priceOnly ? '<p class="muted small">Nur Preis checken: Es wird nichts gespeichert, solange du nichts antippst.</p>' : ''}</div>
      ${s.best ? `<div class="sealed-list">${sealedChoice(s.best, 'ss-pick', 0, 'best')}</div>
        <button class="btn primary block ss-yes" type="button" data-act="ss-pick" data-idx="0">${icon.check}${s.priceOnly ? 'Stimmt, in meine Sammlung' : 'Ja, das ist es'}</button>` : ''}
      ${more.length ? `<h2 class="sub-title">${s.best ? 'Oder eins davon?' : 'Vielleicht eins davon?'}</h2>
        <div class="sealed-list">${more.map((x) => sealedChoice(x, 'ss-pick', list.indexOf(x))).join('')}</div>
        ${!s.showAll && list.length > start + 4 ? '<button class="link-btn" type="button" data-act="ss-more">Mehr anzeigen</button>' : ''}` : ''}
      <div class="btn-col">
        <button class="btn ${s.best ? 'outline' : 'primary'} block" type="button" data-act="ss-search">${icon.search}Selbst im Katalog suchen</button>
        <button class="link-btn quiet" type="button" data-act="ss-plain">Ohne Katalog speichern (eigener Wert)</button>
      </div>`;
  }
  const texts = s.status === 'none'
    ? ['Kein Sealed-Produkt erkannt', s.ai?.problem || 'Fotografier die Vorderseite der Verpackung, so dass der Name gut lesbar ist.']
    : ['Das hat nicht geklappt', s.error];
  return `${top}${stage}<div class="scan-status"><h1>${esc(texts[0])}</h1><p>${esc(texts[1])}</p></div>
    <div class="btn-col">
      ${s.status === 'error' ? `<button class="btn primary block" type="button" data-act="ss-retry">${icon.refresh}Nochmal versuchen</button>` : ''}
      <button class="btn ${s.status === 'error' ? 'outline' : 'primary'} block" type="button" data-act="sealed-photo">${icon.scan}Neues Foto</button>
      <button class="btn outline block" type="button" data-act="ss-search">${icon.search}Im Katalog suchen</button>
    </div>`;
}

function sealedPriceBlock(c) {
  const p = c.price;
  const own = c.ownValue > 0 ? c.ownValue : null;
  if (!p && !own) {
    return `<div class="price-block"><p class="price-none">Kein Preis</p>
      <p class="price-source">${c.cmId ? 'Cardmarket hat für dieses Produkt gerade keinen Preis.' : 'Dieses Produkt ist keinem Eintrag im Katalog zugeordnet.'} Du kannst deinen eigenen Wert eintragen.</p>
      <button class="btn outline small" type="button" data-act="own-value" data-id="${esc(c.id)}">${icon.tag}Eigenen Wert eintragen</button></div>`;
  }
  const facts = p ? [['Ab', p.low], ['Ø 7 Tage', p.avg7], ['Ø 30 Tage', p.avg30]] : [];
  const dayM = p ? (priceChange(c, '1') || priceChange(c, 'scan')) : null;
  let change = '';
  if (dayM && Math.abs(dayM.pct) >= 0.0005) {
    const dir = dayM.pct > 0 ? 'up' : 'down';
    change = `<span class="price-change ${dir}">${dayM.pct > 0 ? '▲ +' : '▼ −'}${esc(fmtMoney(Math.abs(dayM.diff)))} (${esc(fmtPct(dayM.pct))})</span>`;
  }
  return `<div class="price-block">
    <div class="price-main"><span class="price-big">${esc(fmtMoney(own ?? p.value))}</span>${change}</div>
    <div class="price-label">${own ? 'Dein eigener Wert' : 'Trendpreis auf Cardmarket'}</div>
    ${own && p ? `<p class="price-source">Cardmarket-Trend: ${esc(fmtMoney(p.value))}</p>` : ''}
    ${p ? priceMomentumBlock(c, own ?? p.value) : ''}
    ${p ? `<dl class="price-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v ? esc(fmtMoney(v)) : '–'}</dd></div>`).join('')}</dl>` : ''}
    <p class="price-source">${p ? `Stand ${esc(fmtDate(c.priceAt))} · Cardmarket-Preisliste, einmal am Tag abgeglichen. Gilt für das Produkt in allen Sprachen.` : 'Kein automatischer Preis.'}</p>
  </div>`;
}

function viewSealed(c) {
  document.title = `${c.name} · Cultor TCG`;
  const src = photoSrc(c);
  const n = qtyOf(c);
  const g = gainOf(c);
  const b = buyOf(c);
  const unit = value(c);
  const rows = [
    ['Spiel', esc(Games.gameName(gameOf(c)))],
    ['Art', esc(Sealed.typeName(c.sealedType))],
    ['Sprache', esc(langName(c.language) || '')],
    ['Alben', (() => {
      const names = albums().filter((a) => (a.cardIds || []).includes(c.id)).map((a) => a.name);
      return `<button class="link-btn inline" type="button" data-act="card-albums" data-id="${esc(c.id)}">${esc(names.join(', ') || 'Zu Album hinzufügen')}${icon.edit}</button>`;
    })()],
    ['Hinzugefügt am', esc(fmtDate(c.createdAt))],
  ].filter(([, v]) => v);
  return `
    <div class="top-bar"><button class="glass-btn" type="button" data-act="back" aria-label="Zurück">${icon.back}</button></div>
    <div class="detail-photo sealed-photo">
      ${src.length ? `<button type="button" data-act="zoom" style="all:unset;display:block;cursor:zoom-in" aria-label="Bild groß ansehen">${cardImg(src, c.name)}</button>` : `<span class="sealed-ph big" aria-hidden="true">${icon.box}</span>`}
    </div>
    ${src.length && !ownPhotos.has(c.id) ? `<p class="img-note">${icon.info}<span>Bild von TCGplayer. Deine Ausgabe kann anders aussehen.</span></p>` : ''}
    <h1 class="detail-title">${esc(c.name)}</h1>
    <p class="detail-sub">${esc([Sealed.typeName(c.sealedType), Games.gameName(gameOf(c))].join(' · '))}</p>
    ${sealedPriceBlock(c)}
    <h2 class="sub-title">Mein Produkt</h2>
    <div class="set-list mine">
      <div class="set-row static"><span class="k">${icon.stack}Anzahl</span>
        <span class="stepper" role="group" aria-label="Anzahl">
          <button class="icon-btn" type="button" data-act="qty" data-d="-1" data-id="${esc(c.id)}" aria-label="Eins weniger" ${n <= 1 ? 'disabled' : ''}>${icon.minus}</button>
          <output aria-live="polite">${n}</output>
          <button class="icon-btn" type="button" data-act="qty" data-d="1" data-id="${esc(c.id)}" aria-label="Eins mehr">${icon.plus}</button>
        </span></div>
      ${n > 1 && unit != null && !prefs.hideValue ? `<div class="set-row static"><span class="k">${icon.tag}Wert zusammen</span><span class="v">${n} × ${esc(fmtMoney(unit))} = <b>${esc(fmtMoney(unit * n))}</b></span></div>` : ''}
      <button class="set-row" type="button" data-act="sealed-condition" data-id="${esc(c.id)}"><span class="k">${icon.sparkle}Zustand</span>
        <span class="v">${esc(Sealed.conditionName(c.condition) || 'Eintragen')}${icon.chevron}</span></button>
      <button class="set-row" type="button" data-act="buy" data-id="${esc(c.id)}"><span class="k">${icon.tag}Kaufpreis</span>
        <span class="v">${b != null ? `${esc(fmtMoney(b))}${n > 1 ? ' pro Stück' : ''}` : 'Eintragen'}${icon.chevron}</span></button>
      <button class="set-row" type="button" data-act="own-value" data-id="${esc(c.id)}"><span class="k">${icon.edit}Eigener Wert</span>
        <span class="v">${c.ownValue > 0 ? esc(fmtMoney(c.ownValue)) : 'Optional'}${icon.chevron}</span></button>
      ${g ? `<div class="set-row static"><span class="k">${icon.up}${g.diff >= 0 ? 'Gewinn' : 'Verlust'}</span><span class="v gain ${g.diff > 0.004 ? 'up' : g.diff < -0.004 ? 'down' : ''}">${esc(signMoney(g.diff, 'EUR'))}${g.pct != null ? ` (${esc(fmtPct(g.pct))})` : ''}</span></div>` : ''}
      ${c.buy?.date ? (() => { const hold = Sales.holdingInfo(c.buy.date); return hold.days !== null ? `<div class="set-row static"><span class="k">${icon.shield}Haltefrist</span><span class="v"><span class="hold-tag ${hold.longTerm ? 'ok' : ''}">${esc(hold.label)}</span></span></div>` : ''; })() : ''}
    </div>
    ${c.price ? priceHistoryBlock(c, { since: 'Seit du es hast', start: 'Dein eigener Verlauf beginnt am' }) : ''}
    <h2 class="sub-title">Angaben</h2>
    <dl class="kv">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>
    <div class="btn-col">
      <button class="btn primary block" type="button" data-act="sell" data-id="${esc(c.id)}">${icon.tag}Als verkauft markieren</button>
      ${showcasePicker(c)}
      ${c.cmId ? `<button class="btn outline block" type="button" data-act="refresh-one">${icon.refresh}Preis aktualisieren</button>` : ''}
      <a class="btn outline block" href="${esc(Sealed.cardmarketUrl(c))}" target="_blank" rel="noopener">${icon.external}Auf Cardmarket ansehen</a>
      <button class="btn outline block" type="button" data-act="own-photo" ${ownBusy === c.id ? 'disabled' : ''}>${icon.image}${ownBusy === c.id ? 'Bild wird gespeichert …' : ownPhotos.has(c.id) ? 'Eigenes Foto ersetzen' : 'Eigenes Foto einfügen'}</button>
      ${ownPhotos.has(c.id) && c.image ? `<button class="btn outline block" type="button" data-act="own-remove">${icon.cards}Wieder Katalogbild verwenden</button>` : ''}
      <button class="btn outline block" type="button" data-act="sealed-assign" data-id="${esc(c.id)}">${icon.edit}${c.cmId ? 'Anderes Produkt zuordnen' : 'Im Katalog zuordnen'}</button>
      <button class="link-btn danger" type="button" data-act="delete">${icon.trash}Aus der Sammlung entfernen</button>
    </div>`;
}

function openSealedConditionSheet(id) {
  const c = byId(id);
  if (!c) return;
  openChoiceSheet('Zustand', Sealed.CONDITIONS.map(([k, name, hint]) => [k, `${name}: ${hint}`]), c.condition || 'sealed', (v) => {
    c.condition = v;
    DB.putCard(c);
  });
}

function openOwnValueSheet(id) {
  const c = byId(id);
  if (!c) return;
  const cur = c.ownValue > 0 ? c.ownValue : null;
  openSheet(`
    <h2 class="sheet-title">Eigener Wert</h2>
    <p class="sheet-sub">Was ist ${qtyOf(c) > 1 ? 'ein Stück' : isSealed(c) ? 'das Produkt' : 'die Karte'} für dich wert? Dieser Wert zählt dann statt des Cardmarket-Preises für deine Summen.</p>
    <label class="field"><span>Wert${qtyOf(c) > 1 ? ' pro Stück' : ''}</span><input name="v" inputmode="decimal" autocomplete="off" placeholder="z. B. 149,90" value="${cur != null ? esc(cur.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) : ''}"></label>
    <p class="form-error" data-err></p>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Speichern</button></div>
    ${cur != null ? `<button class="link-btn danger" type="button" data-remove>${c.price ? 'Wieder den Cardmarket-Preis nehmen' : 'Eigenen Wert entfernen'}</button>` : ''}`, (form) => {
    form.v.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = parseEuro(form.v.value);
      if (!v) { form.querySelector('[data-err]').textContent = 'Gib einen Betrag ein, z. B. 149,90.'; return; }
      c.ownValue = v;
      await DB.putCard(c);
      closeSheet();
      render();
    });
    form.querySelector('[data-remove]')?.addEventListener('click', async () => {
      delete c.ownValue;
      await DB.putCard(c);
      closeSheet();
      render();
    });
  });
}

// ---------- Suche ohne Foto

// Suche ohne Foto, für alle drei Spiele
// confirm: Treffer nicht sofort übernehmen, sondern erst als Vorschau mit Knopf zeigen (Wunschliste)
function openSearchSheet({ title = 'Karte suchen', prefill = '', game = prefs.game, onPick, confirm = null }) {
  const langs = ['de', 'en', 'fr', 'it', 'es', 'ja'];
  const hints = {
    pokemon: ['Name, gern mit Nummer, z. B. „Glurak 4/102“.', 'Name und Nummer'],
    onepiece: ['Name oder Kartennummer, z. B. „Shanks“ oder „OP01-120“.', 'Name oder Nummer'],
    yugioh: ['Name oder Set-Code, z. B. „Blauäugiger“ oder „LOB-DE001“.', 'Name oder Set-Code'],
  };
  let cur = game;
  openSheet(`
    <h2 class="sheet-title">${esc(title)}</h2>
    <div data-preview hidden></div>
    <div data-searchpart>
    <div class="pills game-pills" role="group" aria-label="Spiel">${Games.GAMES.map((g) => `<button class="pill" type="button" data-game="${g.id}" aria-pressed="${g.id === cur}">${gameBadge(g.id, 'inline')}${esc(g.name)}</button>`).join('')}</div>
    <p class="sheet-sub" data-hint>${esc(hints[cur][0])}</p>
    <div class="two">
      <label class="field"><span class="visually-hidden">Suche</span><input name="q" type="search" value="${esc(prefill)}" placeholder="${esc(hints[cur][1])}" autocomplete="off" enterkeyhint="search"></label>
      <label class="field" data-langfield ${cur === 'onepiece' ? 'hidden' : ''}><span class="visually-hidden">Sprache</span><select name="lang">${langs.map((l) => `<option value="${l}" ${l === prefs.lang ? 'selected' : ''}>${TCG.LANG_NAMES[l]}</option>`).join('')}</select></label>
    </div>
    <button class="btn primary block" type="submit">${icon.search}Suchen</button>
    <p class="form-error" data-err></p>
    <div data-results></div>
    </div>`, (form) => {
    const out = form.querySelector('[data-results]');
    const err = form.querySelector('[data-err]');
    const preview = form.querySelector('[data-preview]');
    const searchPart = form.querySelector('[data-searchpart]');
    let results = [];
    let picked = null;
    let scrollY = 0;
    const sheetBox = () => form.closest('.sheet') || form;
    const backToResults = () => {
      picked = null;
      preview.hidden = true;
      preview.innerHTML = '';
      searchPart.hidden = false;
      sheetBox().scrollTop = scrollY;
    };
    const take = async () => {
      if (!picked) return;
      const d = picked;
      const raw = preview.querySelector('[name="target"]')?.value || '';
      const target = raw.trim() ? parseEuro(raw) : null;
      if (raw.trim() && !target) { preview.querySelector('[data-perr]').textContent = 'Gib einen Betrag ein, z. B. 25,00, oder lass das Feld leer.'; return; }
      closeSheet();
      await onPick(d, { target });
    };
    // Vorschau des gewählten Treffers: erst der Knopf übernimmt ihn
    const showPreview = (d) => {
      picked = d;
      const draft = wishDraft(d);
      const dup = confirm.existing ? confirm.existing(draft) : null;
      scrollY = sheetBox().scrollTop;
      searchPart.hidden = true;
      preview.hidden = false;
      preview.innerHTML = `<div class="pick-preview">
          <div class="pp-img">${cardImg(photoSrc(draft), draft.name)}</div>
          <div class="pp-info"><b>${esc(draft.name)}</b><span>${esc(detailLine(d))}</span><span class="pp-price">${priceShort(draft)}</span></div>
        </div>
        ${dup ? `<p class="muted small">${esc(confirm.dupText || 'Schon vorhanden.')}</p>`
          : confirm.target ? `<label class="field"><span>Zielpreis (optional)</span><input name="target" inputmode="decimal" autocomplete="off" placeholder="z. B. 25,00"></label><p class="form-error" data-perr></p>` : ''}
        <div class="btn-col">
          <button class="btn primary block" type="button" data-confirm>${dup ? esc(confirm.dupButton || 'Ansehen') : `${icon.heart}${esc(confirm.button)}`}</button>
          <button class="btn outline block" type="button" data-backtoresults>${icon.back}Zurück zu den Treffern</button>
        </div>`;
      sheetBox().scrollTop = 0;
      preview.querySelector('[data-confirm]').focus();
    };
    const run = async () => {
      const q = form.q.value.trim();
      if (!q) return;
      err.textContent = '';
      out.innerHTML = '<p class="muted">Suche …</p>';
      try {
        const lang = form.lang.value;
        let list;
        if (cur === 'onepiece') list = await Games.searchOnePiece(q);
        else if (cur === 'yugioh') list = await Games.searchYugioh(q, lang);
        else {
          const [briefs, names] = await Promise.all([TCG.searchCards(q, lang), TCG.setNames(lang)]);
          list = briefs.map((d) => ({ ...d, setName: names.get(TCG.setIdOf(d.id)) || '' }));
        }
        results = list;
        out.innerHTML = list.length
          ? `<p class="muted small">${plural(list.length, 'Treffer', 'Treffer')}</p><div class="choice-grid">${list.map((d, k) => choiceBtn(d, 'pick', k)).join('')}</div>`
          : '<p class="muted">Nichts gefunden. Probier den Namen ohne Zusatz, auf Englisch oder eine andere Sprache.</p>';
      } catch (ex) {
        out.innerHTML = '';
        err.textContent = ex.message;
      }
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (picked) { take(); return; } // Enter im Zielpreis-Feld
      form.q.blur();
      run();
    });
    form.addEventListener('click', async (e) => {
      if (e.target.closest('[data-confirm]')) { e.preventDefault(); take(); return; }
      if (e.target.closest('[data-backtoresults]')) { e.preventDefault(); backToResults(); return; }
      const g = e.target.closest('[data-game]');
      if (g) {
        e.preventDefault();
        cur = g.dataset.game;
        form.querySelectorAll('[data-game]').forEach((x) => x.setAttribute('aria-pressed', String(x === g)));
        form.querySelector('[data-hint]').textContent = hints[cur][0];
        form.q.placeholder = hints[cur][1];
        form.querySelector('[data-langfield]').hidden = cur === 'onepiece';
        out.innerHTML = '';
        results = [];
        if (form.q.value.trim()) run();
        return;
      }
      const b = e.target.closest('[data-act="pick"]');
      if (!b) return;
      e.preventDefault();
      b.disabled = true;
      try {
        let d = results[Number(b.dataset.idx)];
        // Pokémon-Treffer sind nur Kurzfassungen: ganze Karte mit Preisen nachladen
        if (d && (!d.game || d.game === 'pokemon')) d = await TCG.loadCard(d.id, d.lang || 'en');
        if (!d) throw new Error('Die Karte konnte nicht geladen werden.');
        if (confirm) { b.disabled = false; showPreview(d); return; }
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

async function addWithoutPhoto(d, { stay = false } = {}) {
  const card = { id: uuid(), createdAt: new Date().toISOString(), ai: null, language: d.lang || '' };
  assignDetail(card, d);
  applyPrice(card);
  await DB.putCard(card);
  await loadCards();
  if (stay) { toast(`${card.name || 'Karte'} ist jetzt in der Sammlung`); return; }
  location.hash = `#/karte/${card.id}`;
  toast('In der Sammlung gespeichert');
}

async function reassign(id, d) {
  const c = byId(id);
  if (!c) return;
  assignDetail(c, d);
  applyPrice(c, { resetHistory: true });
  await DB.putCard(c);
  await loadCards();
  render();
  toast('Karte neu zugeordnet');
}

async function addReceivedCardFromTrade(item) {
  const qty = Math.max(1, Math.round(Number(item.qty) || 1));
  const c = { id: uuid(), createdAt: new Date().toISOString(), qty, ai: null, language: item.detail?.lang || '' };
  if (item.detail) {
    assignDetail(c, item.detail);
    applyPrice(c, { resetHistory: true });
  } else if (item.raw) {
    const r = item.raw;
    Object.assign(c, {
      game: r.game || item.game || 'pokemon',
      kind: r.kind === 'sealed' ? 'sealed' : 'card',
      tcgId: r.tcgId || '',
      ygoId: r.ygoId || null,
      code: r.code || '',
      cmId: r.cmId || null,
      name: r.name || item.name,
      setName: r.setName || '',
      localId: r.localId || '',
      rarity: r.rarity || '',
      condition: r.condition || '',
      sealedType: r.sealedType || '',
      image: r.image || '',
      imageSmall: r.imageSmall || '',
      priceData: r.price || (item.eur != null ? { value: item.eur, currency: 'EUR' } : null),
      price: r.price || (item.eur != null ? { value: item.eur, currency: 'EUR' } : null),
      priceAt: r.price || item.eur != null ? new Date().toISOString() : '',
    });
  } else {
    Object.assign(c, {
      game: item.game || 'pokemon',
      name: item.name || 'Karte',
      setName: item.setName || '',
      priceData: item.eur != null ? { value: item.eur, currency: 'EUR' } : null,
      price: item.eur != null ? { value: item.eur, currency: 'EUR' } : null,
      priceAt: item.eur != null ? new Date().toISOString() : '',
    });
  }
  const same = dupKey(c) ? cards.find((x) => dupKey(x) === dupKey(c)) : null;
  if (same) {
    same.qty = qtyOf(same) + qty;
    await DB.putCard(same);
    return;
  }
  await DB.putCard(c);
  if (gameOf(c) === 'pokemon' && c.tcgId && !c.pricing) {
    const d = await TCG.loadCard(c.tcgId, prefs.lang).catch(() => null);
    if (d) { assignDetail(c, d); applyPrice(c, { resetHistory: true }); await DB.putCard(c); }
  }
}

// ---------- Profil und Einstellungen

// ---------- Vitrine (Lieblingskarten in eigener Reihenfolge)

const SHOWCASE_MAX = 12;
const SHOWCASE_COUNT = 5;
const SHOWCASE_NUMBERS = Array.from({ length: SHOWCASE_COUNT }, (_, k) => k + 1);
// Fünf Vitrinen je Spiel. Vitrine 1 liegt wie bisher in profile.showcase (früher eine Liste nur für Pokémon),
// die Vitrinen 2 bis 5 in profile.showcaseMore. So bleibt alles Alte unverändert.
function showcaseMap() {
  const sc = prefs.profile.showcase;
  if (Array.isArray(sc)) return { pokemon: sc };
  return sc && typeof sc === 'object' ? sc : {};
}
function showcaseMoreMap() {
  const more = prefs.profile.showcaseMore;
  return more && typeof more === 'object' && !Array.isArray(more) ? more : {};
}
function showcaseIds(game = 'pokemon', n = 1) {
  const list = n === 1 ? showcaseMap()[game] : showcaseMoreMap()[game]?.[n - 2];
  return (Array.isArray(list) ? list : []).filter((id) => byId(id) && gameOf(byId(id)) === game);
}
function setShowcase(game, n, ids) {
  const list = ids.slice(0, SHOWCASE_MAX);
  if (n === 1) prefs.profile = { ...prefs.profile, showcase: { ...showcaseMap(), [game]: list } };
  else {
    const rows = SHOWCASE_NUMBERS.slice(1).map((k) => (k === n ? list : showcaseMoreMap()[game]?.[k - 2] || []));
    prefs.profile = { ...prefs.profile, showcaseMore: { ...showcaseMoreMap(), [game]: rows } };
  }
  scheduleFriendsPublish();
}
const hasShowcase = (game) => SHOWCASE_NUMBERS.some((n) => showcaseIds(game, n).length);

// Gerade gewählte Vitrine (eigene je Spiel, bei Freunden mit Kennung). Ohne Wahl: die erste mit Karten.
const showcaseSel = {};
const selectedShowcase = (key, filled) => showcaseSel[key] || filled.indexOf(true) + 1 || 1;
// Die fünf Quadrate. filled: welche Vitrinen Karten haben; lockEmpty: leere sind nicht antippbar (bei Freunden)
function showcaseTabs(key, filled, sel, { act = 'sc-tab', lockEmpty = false, label = 'Vitrine' } = {}) {
  return `<span class="sc-tabs" role="group" aria-label="${esc(label)} wählen">${SHOWCASE_NUMBERS.map((n) => `<button class="sc-tab${n === sel ? ' on' : ''}${filled[n - 1] ? '' : ' empty-tab'}" type="button" data-act="${act}" data-key="${esc(key)}" data-n="${n}" aria-pressed="${n === sel}" aria-label="Vitrine ${n}${filled[n - 1] ? '' : ', leer'}" ${lockEmpty && !filled[n - 1] ? 'disabled' : ''}>${n}</button>`).join('')}</span>`;
}
// Auf der Kartenseite: die Karte in eine oder mehrere der fünf Vitrinen stellen
function showcasePicker(c) {
  const game = gameOf(c);
  const inside = SHOWCASE_NUMBERS.map((n) => showcaseIds(game, n).includes(c.id));
  return `<div class="sc-pick"><span class="sc-pick-label">${icon.star}In die Vitrine</span>
    <span class="sc-tabs" role="group" aria-label="In die Vitrine stellen">${SHOWCASE_NUMBERS.map((n) => `<button class="sc-tab${inside[n - 1] ? ' on' : ''}" type="button" data-act="sc-toggle" data-id="${esc(c.id)}" data-n="${n}" aria-pressed="${inside[n - 1]}" aria-label="Vitrine ${n}">${n}</button>`).join('')}</span></div>`;
}

// ---------- Vitrine als Fächer zum Wischen

const fanIndexes = {}; // Vitrine (Spiel, bei Freunden mit Kennung) → gerade vorn liegende Karte
const fanCaps = new Map(); // Vitrine → Beschriftungen je Karte (Funktion i, n → HTML)
function fanCaption(c, i, n) {
  return `<b>${esc(c.name)}</b><span>${esc([c.setName, numberLabel(c)].filter(Boolean).join(' · '))}</span>
    <span class="fan-price">${priceShort(c)}${tileMove(c)}<span class="muted"> · ${i + 1} von ${n}</span></span>`;
}

// Karten im Kreis anordnen: die gewählte vorn, die anderen links und rechts dahinter.
// Wer weiterwischt, sieht die vordere Karte nach hinten wandern und auf der anderen Seite wiederkommen.
function layoutFan(root, drag = 0) {
  const cardsEl = [...root.querySelectorAll('.fan-card')];
  const n = cardsEl.length;
  const i = Number(root.dataset.index) || 0;
  const w = root.querySelector('.fan-stage').clientWidth || 300;
  const off = drag / (w * 0.45);
  // Winkel zwischen zwei Karten: bei wenigen Karten kleiner, damit man sie trotzdem sieht
  const step = n > 2 ? Math.min((2 * Math.PI) / n, 0.95) : 0.95;
  cardsEl.forEach((el, k) => {
    let d = k - i + off;
    if (n > 2) {
      d = ((d % n) + n) % n; // kürzester Weg im Kreis, von −n/2 bis n/2
      if (d > n / 2) d -= n;
    }
    const th = d * step;
    const depth = (Math.cos(th) + 1) / 2; // 1 = ganz vorn, 0 = ganz hinten
    const x = Math.sin(th) * 64;
    const scale = 0.58 + 0.42 * depth;
    const rot = Math.sin(th) * 8;
    // An der Nahtstelle hinten kurz ausblenden, damit der Wechsel von rechts nach links nicht auffällt
    const seam = n > 2 ? n / 2 - Math.abs(d) : 1;
    el.style.transform = `translateX(calc(-50% + ${x.toFixed(2)}%)) rotate(${rot.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
    el.style.zIndex = String(Math.round(depth * 100));
    el.style.opacity = String(Math.max(0, Math.min(1, seam * 2)));
    el.style.filter = depth < 0.97 ? `brightness(${(0.62 + 0.38 * depth).toFixed(2)})` : '';
    el.style.pointerEvents = seam < 0.3 ? 'none' : '';
  });
  root.classList.toggle('dragging', drag !== 0);
  if (n && !drag) {
    const caps = fanCaps.get(root.dataset.fan) || [];
    const cap = root.querySelector('.fan-caption');
    if (cap && caps[i]) cap.innerHTML = caps[i](i, n);
    root.querySelectorAll('.fan-dots span').forEach((d, k) => d.classList.toggle('on', k === i));
    cardsEl.forEach((el, k) => {
      if (k === i) { el.removeAttribute('tabindex'); el.removeAttribute('aria-hidden'); } else { el.setAttribute('tabindex', '-1'); el.setAttribute('aria-hidden', 'true'); }
    });
  }
}
function fanGo(root, step, to = null) {
  const n = root.querySelectorAll('.fan-card').length;
  const cur = Number(root.dataset.index) || 0;
  // Im Kreis: nach der letzten Karte kommt wieder die erste
  const next = to ?? (n ? (((cur + step) % n) + n) % n : 0);
  fanIndexes[root.dataset.fan] = next;
  root.dataset.index = String(next);
  layoutFan(root);
}
// Wischen nach links und rechts; ein Tipp auf die vordere Karte öffnet sie, auf eine hintere holt sie nach vorn
let fanDrag = null;
document.addEventListener('pointerdown', (e) => {
  const stage = e.target.closest?.('.fan-stage');
  if (!stage) return;
  fanDrag = { root: stage.closest('[data-fan]'), x: e.clientX, y: e.clientY, dx: 0, moved: false, id: e.pointerId };
});
document.addEventListener('pointermove', (e) => {
  if (!fanDrag || e.pointerId !== fanDrag.id) return;
  const dx = e.clientX - fanDrag.x;
  const dy = e.clientY - fanDrag.y;
  if (!fanDrag.moved && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) fanDrag.moved = true;
  if (fanDrag.moved) { fanDrag.dx = dx; layoutFan(fanDrag.root, dx); }
});
const endFan = (e) => {
  if (!fanDrag || (e.pointerId !== undefined && e.pointerId !== fanDrag.id)) return;
  const { root, dx, moved } = fanDrag;
  if (moved) {
    root.dataset.justDragged = '1';
    setTimeout(() => { delete root.dataset.justDragged; }, 50);
    fanGo(root, dx < -40 ? 1 : dx > 40 ? -1 : 0);
  }
  fanDrag = null;
};
document.addEventListener('pointerup', endFan);
document.addEventListener('pointercancel', endFan);
document.addEventListener('click', (e) => {
  const card = e.target.closest?.('.fan-card');
  if (!card) return;
  const root = card.closest('[data-fan]');
  if (root.dataset.justDragged) { e.preventDefault(); return; }
  const k = Number(card.dataset.k);
  if (k !== Number(root.dataset.index)) { e.preventDefault(); e.stopPropagation(); fanGo(root, 0, k); }
}, true);


// Eine Vitrine als Karten-Kreis.
// items: { img: Bildquellen, name, attrs: Link oder Aktion der Karte, caption: (i, n) → HTML }
function fanShowHtml(key, game, items) {
  const i = Math.min(fanIndexes[key] || 0, items.length - 1);
  fanCaps.set(key, items.map((it) => it.caption));
  const tag = (it) => (/^href=/.test(it.attrs) ? 'a' : 'button');
  return `<div class="fan-show" data-fan="${esc(key)}" data-game="${game}" data-index="${i}" role="group" aria-roledescription="Karussell" aria-label="${esc(Games.gameName(game))}-Vitrine, ${items.length} Karten">
    <div class="fan-stage">${items.map((it, k) => `<${tag(it)} class="fan-card" ${tag(it) === 'button' ? 'type="button" ' : ''}${it.attrs} data-k="${k}" aria-label="${esc(`${k + 1}. ${it.name}`)}" ${k === i ? '' : 'tabindex="-1" aria-hidden="true"'}>${cardImg(it.img, '')}</${tag(it)}>`).join('')}</div>
    <div class="fan-caption" aria-live="polite">${items[i].caption(i, items.length)}</div>
    ${items.length > 1 ? `<div class="fan-nav">
      <button class="icon-btn" type="button" data-act="fan-prev" aria-label="Vorige Karte">${icon.back}</button>
      <span class="fan-dots" aria-hidden="true">${items.map((_, k) => `<span class="${k === i ? 'on' : ''}"></span>`).join('')}</span>
      <button class="icon-btn" type="button" data-act="fan-next" aria-label="Nächste Karte">${icon.chevron}</button>
    </div>` : ''}
  </div>`;
}
function fanHtml(game, n, show) {
  return fanShowHtml(`${game}:${n}`, game, show.map((c) => ({
    img: photoSrc(c),
    name: c.name,
    attrs: `href="#/karte/${esc(c.id)}"`,
    caption: (i, n) => fanCaption(c, i, n),
  })));
}

function viewProfile() {
  document.title = 'Profil · Cultor TCG';
  const p = prefs.profile;
  const name = p.name || '';
  const initial = name ? name.trim()[0].toUpperCase() : '';
  const first = cards.length ? cards[cards.length - 1].createdAt : '';
  const sets = new Set(cards.map((c) => `${gameOf(c)}:${c.setId || c.setName}`).filter((k) => !k.endsWith(':')));
  const evalBadges = evalAllBadges();
  const eqBadges = equippedBadges(evalBadges);
  const unlockedBadges = evalBadges.filter((b) => b.unlocked).length;
  // Vitrinen untereinander: Pokémon, One Piece, Yu-Gi-Oh! Je Spiel fünf, umschaltbar über die Quadrate.
  const filled = Games.GAMES.filter((g) => hasShowcase(g.id));
  const open = Games.GAMES.filter((g) => gameAll(g.id).length && !hasShowcase(g.id));
  let priced = false;
  let showcase;
  if (!cards.length) {
    showcase = `<h2 class="sub-title">Meine Vitrine</h2><div class="empty sc-empty"><div class="ghost-card">${icon.star}</div>
      <p>Hier zeigst du später deine Lieblingskarten. Scann zuerst ein paar Karten.</p></div>`;
  } else {
    showcase = filled.map((g) => {
      const has = SHOWCASE_NUMBERS.map((n) => showcaseIds(g.id, n).length > 0);
      const n = selectedShowcase(g.id, has);
      const show = showcaseIds(g.id, n).map(byId);
      if (show.some((c) => c.price)) priced = true;
      return `<section class="sc-section">
      <h2 class="sub-title sc-title">${gameBadge(g.id, 'sm')}<span>Vitrine · ${esc(g.name)}</span>${showcaseTabs(g.id, has, n)}</h2>
      ${show.length ? `${fanHtml(g.id, n, show)}
      <div class="sc-edit"><a class="link-btn" href="#/vitrine/${g.id}-${n}">${icon.edit}Vitrine ${n} bearbeiten</a></div>`
        : `<div class="empty sc-empty"><p>Vitrine ${n} ist noch leer.</p><a class="btn primary" href="#/vitrine/${g.id}-${n}">${icon.plus}Karten hineinstellen</a></div>`}</section>`;
    }).join('');
    if (!filled.length) {
      showcase = `<h2 class="sub-title">Meine Vitrine</h2><div class="empty sc-empty"><div class="ghost-card">${icon.star}</div>
        <p>Such dir deine Lieblingskarten aus und bring sie in deine Reihenfolge. Für jedes Spiel gibt es eine eigene Vitrine.</p>
        <div class="sc-setup">${open.map((g) => `<a class="btn primary" href="#/vitrine/${g.id}">${icon.plus}${esc(g.name)}-Vitrine einrichten</a>`).join('')}</div></div>`;
    } else if (open.length) {
      showcase += `<div class="sc-more">${open.map((g) => `<a class="link-btn" href="#/vitrine/${g.id}">${icon.plus}${esc(g.name)}-Vitrine einrichten</a>`).join('')}</div>`;
    }
  }
  return `
    <div class="top-bar profile-bar">
      <a class="round-btn" href="#/abzeichen" aria-label="Abzeichen (${unlockedBadges} von ${evalBadges.length})" title="Abzeichen (${unlockedBadges}/${evalBadges.length})">${icon.star}</a>
      <a class="round-btn" href="#/einstellungen" aria-label="Einstellungen">${icon.gear}</a>
    </div>
    <div class="profile-head">
      <button class="avatar" type="button" data-act="profile-edit" aria-label="Profil bearbeiten">${p.avatar ? `<img class="avatar-img" src="${esc(p.avatar)}" alt="">` : initial ? esc(initial) : icon.user}<span class="avatar-edit" aria-hidden="true">${icon.edit}</span></button>
      <h1>${esc(name || 'Dein Profil')}</h1>
      <p>${first ? `Sammelt seit ${esc(fmtDate(first, { month: 'long', year: 'numeric' }))}` : 'Noch keine Karten gescannt'}</p>
      ${Badges.equippedStripHtml(eqBadges, { clickable: true })}
      ${name && p.avatar ? '' : `<button class="link-btn" type="button" data-act="profile-edit">${name ? 'Profilbild hinzufügen' : 'Namen und Profilbild eintragen'}</button>`}
    </div>
    <div class="stats">
      <a class="stat" href="#/sammlung" data-act="open-collection" data-view="all"><span class="n">${countOf(onlyCards()).toLocaleString('de-DE')}</span><span class="l">Karten</span></a>
      <button class="stat" type="button" data-act="toggle-value" aria-pressed="${prefs.hideValue}" aria-label="${prefs.hideValue ? 'Gesamtwert ist ausgeblendet. Anzeigen' : `Gesamtwert ${esc(totalText(cards))}. Ausblenden`}"><span class="n">${esc(totalText(cards, { round: true }))}</span><span class="l">Wert ${prefs.hideValue ? icon.eyeOff : icon.eye}</span></button>
      <a class="stat" href="#/sammlung" data-act="open-collection" data-view="sets"><span class="n">${sets.size}</span><span class="l">Sets</span></a>
    </div>
    ${showcase}
    ${priced ? priceNote() : ''}`;
}

function viewShowcaseEdit(arg) {
  const [gameArg, nArg] = String(arg || '').split('-');
  const game = Games.GAMES.some((g) => g.id === gameArg) ? gameArg : 'pokemon';
  const n = SHOWCASE_NUMBERS.includes(Number(nArg)) ? Number(nArg) : 1;
  showcaseSel[game] = n; // zurück im Profil liegt die bearbeitete Vitrine vorn
  document.title = `${Games.gameName(game)}-Vitrine ${n} · Cultor TCG`;
  const ids = showcaseIds(game, n);
  const has = SHOWCASE_NUMBERS.map((k) => showcaseIds(game, k).length > 0);
  const chosen = ids.map(byId);
  const others = gameAll(game).filter((c) => !ids.includes(c.id)).sort((a, b) => (value(b) ?? -1) - (value(a) ?? -1));
  const full = ids.length >= SHOWCASE_MAX;
  return `
    <div class="top-bar"><button class="glass-btn" type="button" data-act="back-profile" aria-label="Zurück">${icon.back}</button></div>
    <header class="page-hero"><div>
      <p class="eyebrow">${esc(Games.gameName(game))}</p>
      <h1 class="display">Vitrine ${n}</h1>
      <p class="hero-sub">Bis zu ${SHOWCASE_MAX} Lieblingskarten, die erste steht vorn.</p>
    </div></header>
    <div class="sc-edit-tabs">${showcaseTabs(game, has, n, { act: 'sc-edit-tab' })}</div>
    <h2 class="sub-title">In der Vitrine <span class="count">${ids.length} von ${SHOWCASE_MAX}</span></h2>
    ${chosen.length ? `<ol class="sc-list">${chosen.map((c, i) => `<li>
      <span class="sc-pos" aria-hidden="true">${i + 1}</span>
      <span class="sc-thumb">${cardImg(thumbSrc(c))}</span>
      <span class="sc-info"><b>${esc(c.name)}</b><span>${esc([c.setName, numberLabel(c)].filter(Boolean).join(' · '))}</span></span>
      <span class="sc-btns">
        <button class="icon-btn" type="button" data-act="sc-up" data-game="${game}" data-n="${n}" data-id="${esc(c.id)}" aria-label="${esc(c.name)} nach oben" ${i === 0 ? 'disabled' : ''}>${icon.up}</button>
        <button class="icon-btn" type="button" data-act="sc-down" data-game="${game}" data-n="${n}" data-id="${esc(c.id)}" aria-label="${esc(c.name)} nach unten" ${i === chosen.length - 1 ? 'disabled' : ''}>${icon.down}</button>
        <button class="icon-btn" type="button" data-act="sc-remove" data-game="${game}" data-n="${n}" data-id="${esc(c.id)}" aria-label="${esc(c.name)} aus der Vitrine nehmen">${icon.close}</button>
      </span></li>`).join('')}</ol>` : '<p class="muted">Noch leer. Tipp unten auf eine Karte, um sie hineinzustellen.</p>'}
    <h2 class="sub-title">Aus deiner Sammlung ${full ? '<span class="count">Vitrine ist voll</span>' : ''}</h2>
    ${others.length ? `<div class="choice-grid">${others.map((c) => `<button class="choice" type="button" data-act="sc-add" data-game="${game}" data-n="${n}" data-id="${esc(c.id)}" ${full ? 'disabled' : ''} aria-label="${esc(c.name)} in die Vitrine">
      ${cardImg(thumbSrc(c))}<span><b>${esc(c.name)}</b>${esc(priceText(c))}</span></button>`).join('')}</div>`
      : `<p class="muted">${gameCards(game).length ? 'Alle Karten stehen schon in der Vitrine.' : `Du hast noch keine ${esc(Games.gameName(game))}-Karten.`}</p>`}
    <div class="btn-col"><button class="btn primary block" type="button" data-act="back-profile">Fertig</button></div>`;
}

function viewSettings() {
  document.title = 'Einstellungen · Cultor TCG';
  const themeName = { '': 'Wie das Gerät', light: 'Hell', dark: 'Dunkel' }[prefs.theme] || 'Wie das Gerät';
  const bk = backupStatus();
  const sSum = Sales.salesSummary(Sales.getSales(ls));
  const bEval = evalAllBadges();
  const bUnlocked = bEval.filter((b) => b.unlocked).length;
  return `
    <div class="top-bar"><button class="glass-btn" type="button" data-act="back-profile" aria-label="Zurück">${icon.back}</button></div>
    <header class="page-hero"><div><h1 class="display">Einstellungen</h1></div></header>
    <div class="set-list">
      <button class="set-row" type="button" data-act="key"><span class="k">${icon.key}Gemini-Schlüssel</span><span class="v">${AI.hasKey() ? '<span class="ok-dot"></span>Eingetragen' : '<span class="warn-dot"></span>Fehlt'}${icon.chevron}</span></button>
      <button class="set-row" type="button" data-act="model"><span class="k">${icon.sparkle}KI-Modell</span><span class="v">${esc(AI.modelName(AI.getModel()))}${icon.chevron}</span></button>
      <button class="set-row" type="button" data-act="toggle-value" aria-pressed="${!prefs.hideValue}"><span class="k">${prefs.hideValue ? icon.eyeOff : icon.eye}Gesamtwert anzeigen</span><span class="v">${prefs.hideValue ? 'Aus' : 'An'}</span></button>
      <button class="set-row" type="button" data-act="price-kind-all"><span class="k">${icon.filter}Preisart für Werte</span><span class="v">${esc(kindName(prefs.priceKind))}${icon.chevron}</span></button>
      <a class="set-row" href="#/preise"><span class="k">${icon.tag}Preis nach Sprache und Zustand</span><span class="v">${Offers.enabled() ? 'An' : 'Einrichten'}${icon.chevron}</span></a>
      <button class="set-row" type="button" data-act="toggle-sealed" aria-pressed="${prefs.countSealed}"><span class="k">${icon.box}Sealed im Gesamtwert</span><span class="v">${prefs.countSealed ? 'Zählt mit' : 'Zählt nicht'}</span></button>
      <button class="set-row" type="button" data-act="theme"><span class="k">${icon.moon}Darstellung</span><span class="v">${esc(themeName)}${icon.chevron}</span></button>
      <a class="set-row" href="#/verkaeufe"><span class="k">${icon.tag}Verkäufe &amp; Gewinn</span><span class="v">${sSum.count ? `${plural(sSum.count, 'Verkauf', 'Verkäufe')} · ${esc(signMoney(sSum.totalProfit, 'EUR'))}` : 'Noch keine'}${icon.chevron}</span></a>
      <a class="set-row" href="#/schnaeppchen"><span class="k">${icon.tag}Schnäppchen-Alarm</span><span class="v">${Deals.getPrefs().on ? `An · ${esc(Deals.levelName(Deals.getPrefs().level))}` : 'Aus'}${icon.chevron}</span></a>
      <a class="set-row" href="#/abzeichen"><span class="k">${icon.star}Abzeichen</span><span class="v">${bUnlocked} von ${bEval.length}${icon.chevron}</span></a>
      <a class="set-row" href="#/freunde"><span class="k">${icon.users}Freunde &amp; Privatsphäre</span><span class="v">${FriendsNet.hasFriends() ? `${FriendsNet.getFriends().length} verbunden` : 'Einrichten'}${icon.chevron}</span></a>
      <button class="set-row" type="button" data-act="welcome"><span class="k">${icon.info}Einführung ansehen</span><span class="v">${icon.chevron}</span></button>
    </div>

    <h2 class="sub-title">Daten &amp; Sicherung</h2>
    <div class="set-list">
      <button class="set-row" type="button" data-act="export"><span class="k">${icon.download}Sicherung erstellen</span><span class="v"><span class="ampel-dot ${bk.level}" aria-hidden="true"></span>${esc(bk.short)}${icon.chevron}</span></button>
      <button class="set-row" type="button" data-act="import"><span class="k">${icon.upload}Sicherung laden</span><span class="v">${icon.chevron}</span></button>
      ${FriendsNet.hasFriends() ? `<button class="set-row danger" type="button" data-act="fr-delete-all"><span class="k">${icon.trash}Freunde-Daten vom Server löschen</span></button>` : ''}
      <button class="set-row danger" type="button" data-act="wipe"><span class="k">${icon.trash}Alle Karten löschen</span></button>
      <div class="set-row static"><span class="k">${icon.info}Version</span><span class="v">${APP_VERSION}</span></div>
    </div>
    <div class="storage-note" id="storage-info"><b>Speicher-Wächter</b><span>Speicherbedarf wird berechnet …</span></div>

    <details class="privacy-box">
      <summary><span class="priv-k">${icon.lock}<span>Datenschutz &amp; Datenfluss</span></span>${icon.chevron}</summary>
      <div class="privacy-body">
        <p><strong>Auf deinem Gerät:</strong> Sammlung, Fotos, Kaufpreise, Verkäufe, Alben, Wunschliste und dein Gemini-Schlüssel bleiben lokal auf diesem Gerät. Es gibt kein Konto und keine Werbung.</p>
        <p><strong>Google Gemini (KI):</strong> Nur wenn du aktiv scannst, wird das Foto mit deinem eigenen API-Schlüssel direkt an Google Gemini gesendet.</p>
        <p><strong>Preise &amp; Katalog:</strong> Marktpreise in Euro kommen von Cardmarket (Pokémon über TCGdex, One Piece, Yu-Gi-Oh! und Sealed über den täglichen Abgleich); Kartendaten und Bilder liefern TCGdex, optcgapi.com, YGOPRODeck und tcgcsv.com, der Fallback-Dollarkurs Frankfurter.dev.${Offers.enabled() ? ` Preise nach Sprache und Zustand liest dein Handy selbst auf Cardmarket ab, wenn du „Preise holen“ antippst und dort den Kurzbefehl startest. Cardmarket sieht dabei, welche Kartenseiten dein Handy öffnet. Die Preise bleiben auf deinem Gerät.` : ''}</p>
        <p><strong>Freunde (optional):</strong> Nur freigegebene Sammlungsdaten werden vor dem Senden verschlüsselt und über Firebase geteilt. Kaufpreise, Verkäufe und Gewinne verlassen niemals dein Gerät.</p>
      </div>
    </details>
    <p class="muted small" style="margin-top:12px">Cultor TCG · © 2026 Schollini · Alle Rechte vorbehalten (siehe LICENSE).</p>`;
}

async function updateStorageMonitor() {
  const el = document.getElementById('storage-info');
  if (!el) return;
  try {
    const photos = await DB.allPhotos().catch(() => []);
    let photoBytes = 0;
    for (const r of photos) photoBytes += (r?.full?.length || 0) + (r?.thumb?.length || 0);
    const dataBytes = JSON.stringify(cards).length;
    const totalMb = ((photoBytes + dataBytes) / (1024 * 1024)).toFixed(1).replace('.', ',');
    const photoMb = (photoBytes / (1024 * 1024)).toFixed(1).replace('.', ',');
    const est = await navigator.storage?.estimate?.().catch(() => null);
    const persisted = await navigator.storage?.persisted?.().catch(() => null);
    let extra = persisted === true ? ' · Speicher geschützt' : persisted === false ? ' · Tipp: regelmäßig sichern' : '';
    if (est?.quota && Number.isFinite(est.usage)) {
      const pct = Math.max(0.1, (est.usage / est.quota) * 100).toFixed(1).replace('.', ',');
      extra += ` (${pct} % genutzt)`;
    }
    el.innerHTML = `<b>Speicher-Wächter</b><span>${countOf(cards)} Karten &amp; ${photos.length} eigene Fotos · ca. ${totalMb} MB (Fotos ${photoMb} MB)${esc(extra)}</span>`;
  } catch {
    el.innerHTML = `<b>Speicher-Wächter</b><span>${countOf(cards)} Einträge lokal gespeichert</span>`;
  }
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
    ${fromPflanzpate ? '<button class="btn ghost block" type="button" data-pp>Schlüssel von Cultor Flora übernehmen</button>' : ''}
    <label class="field"><span>Schlüssel</span>
      <input name="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${AI.hasKey() ? 'Gespeichert – zum Ändern neu einfügen' : 'AIza…'}"></label>
    <p class="form-error" data-err></p>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Prüfen und speichern</button></div>
    ${AI.hasKey() ? '<button class="link-btn danger" type="button" data-remove>Schlüssel entfernen</button>' : ''}`, (form) => {
    const err = form.querySelector('[data-err]');
    const submit = form.querySelector('[type="submit"]');
    const save = async (rawKey) => {
      const key = AI.cleanKey(rawKey);
      if (key) form.key.value = key;
      err.textContent = '';
      if (!key) { err.textContent = 'Füg zuerst den Schlüssel ein.'; return; }
      submit.disabled = true;
      submit.textContent = 'Wird geprüft …';
      try {
        const verified = await AI.testKey(key, {
          onStatus: (n, max) => { submit.textContent = `Wird aktiviert … (${n}/${max})`; },
        });
        AI.setKey(verified);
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
      save(form.key.value);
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

// Profil bearbeiten: Name und Profilbild (klein als Bild-Text gespeichert, nicht als Datei)
function openProfileSheet() {
  let avatar = prefs.profile.avatar || '';
  const preview = () => (avatar ? `<img class="avatar-img" src="${esc(avatar)}" alt="Dein Profilbild">` : icon.user);
  openSheet(`
    <h2 class="sheet-title">Profil</h2>
    <div class="avatar-pick">
      <span class="avatar" data-preview>${preview()}</span>
      <div class="avatar-actions">
        <button class="btn ghost" type="button" data-pick>${icon.image}Profilbild wählen</button>
        <button class="link-btn danger" type="button" data-remove ${avatar ? '' : 'hidden'}>Profilbild entfernen</button>
      </div>
    </div>
    <label class="field"><span>Name</span><input name="name" value="${esc(prefs.profile.name || '')}" placeholder="Name" autocomplete="nickname" maxlength="40"></label>
    <p class="form-error" data-err></p>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Speichern</button></div>`, (form) => {
    const prev = form.querySelector('[data-preview]');
    const rm = form.querySelector('[data-remove]');
    const err = form.querySelector('[data-err]');
    form.querySelector('[data-pick]').addEventListener('click', () => {
      avatarInput.onchange = async () => {
        const file = avatarInput.files?.[0];
        avatarInput.value = '';
        if (!file) return;
        try {
          avatar = await Img.squareDataUrl(file, 320);
          prev.innerHTML = preview();
          rm.hidden = false;
          err.textContent = '';
        } catch (ex) { err.textContent = ex.message; }
      };
      avatarInput.click();
    });
    rm.addEventListener('click', () => { avatar = ''; prev.innerHTML = preview(); rm.hidden = true; });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const next = { ...prefs.profile, name: form.name.value.trim(), avatar };
      try {
        localStorage.setItem('karten.profile', JSON.stringify(next));
      } catch {
        err.textContent = 'Das Bild ist zu groß für den Speicher. Wähl ein anderes.';
        return;
      }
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
    if (how !== 'aborted') {
      ls.set('karten.backupAt', new Date().toISOString());
      ls.set('karten.backupCount', String(countOf(cards)));
      toast(how === 'shared' ? 'Sicherung erstellt' : 'Sicherung heruntergeladen');
      render();
    }
  } catch (ex) {
    toast(`Die Sicherung hat nicht geklappt: ${ex.message}`);
  }
}

async function importData(file) {
  try {
    const { added, skipped } = await Backup.importBackup(file);
    await loadCards();
    await loadOwnPhotos();
    if (FriendsNet.needsConnection()) FriendsNet.ensureConnected((f) => FriendsUI.buildSnapshotFor(f, friendsCtx()));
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
    case 'camera': nextPriceOnly = false; camInput.click(); break;
    case 'pick': nextPriceOnly = false; pickInput.click(); break;
    case 'price-check': nextPriceOnly = true; camInput.click(); break;
    case 'scan-keep': {
      // Doch in die Sammlung: wie ein normaler Scan speichern
      if (!scan || scan.status !== 'priced') break;
      scan.priceOnly = false;
      el.disabled = true;
      try { await saveScan(scan.detail || null); render(); toast('In der Sammlung gespeichert'); } catch (ex) { el.disabled = false; toast(ex.message); }
      break;
    }
    case 'scan-keep-all': {
      // Alle Karten vom Foto in den Stapel: dort mit allen Sicherheitsprüfungen wie gewohnt
      if (!scan || scan.status !== 'pricedMany') break;
      const { file, found } = scan;
      dropScan(scan);
      await addCutCards(file, found);
      break;
    }
    case 'key': openKeySheet(); break;
    case 'search-new': openSearchSheet({ onPick: addWithoutPhoto }); break;

    case 'scan-close':
    case 'scan-bg':
      // Läuft die Erkennung noch, schließt das X nur die Ansicht: Es geht im Hintergrund weiter
      if (scanBusy(scan)) {
        sendScanToBackground(scan);
        toast('Läuft im Hintergrund weiter. Du bekommst Bescheid, wenn die Karte fertig ist.');
      } else dropScan(scan);
      location.hash = '#/';
      break;
    case 'scan-retry': {
      if (!scan) break;
      const old = scan;
      old.cancelled = true;
      scan = { ...old, cancelled: false, status: old.ai ? 'matching' : 'reading', error: '' };
      render();
      runScan(scan);
      break;
    }
    case 'scan-pick': {
      if (!scan) break;
      el.disabled = true;
      try {
        const d = scan.candidates[Number(el.dataset.idx)];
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
        game: scan.ai?.game || prefs.game,
        prefill: scan.ai?.cardCode || [scan.ai?.name, scan.ai?.number && scan.ai.total ? `${scan.ai.number}/${scan.ai.total}` : scan.ai?.number].filter(Boolean).join(' '),
        onPick: async (d) => { await saveScan(d); render(); },
      });
      break;
    case 'scan-plain':
      if (!scan) break;
      await saveScan(null);
      render();
      break;
    case 'scan-remove':
      if (scan?.savedId && scan.merged) {
        // Nur das hinzugezählte Exemplar wieder abziehen
        const c = byId(scan.savedId);
        if (c) { c.qty = Math.max(1, qtyOf(c) - 1); await DB.putCard(c); await loadCards(); }
        scan = null;
        location.hash = '#/';
        toast('Nicht mitgezählt');
      } else if (scan?.savedId) {
        await removeCard(scan.savedId, { undo: false });
        scan = null;
        location.hash = '#/';
        toast('Nicht gespeichert');
      }
      break;
    case 'scan-merge': {
      const c = scan?.savedId ? byId(scan.savedId) : null;
      const target = c ? dupsOf(c)[0] : null;
      if (!target) break;
      const merged = await mergeCards(target, [c]);
      scan.savedId = merged.id;
      scan.merged = true;
      render();
      break;
    }
    case 'scan-wish': {
      const c = scan?.savedId ? byId(scan.savedId) : null;
      if (!c) break;
      const { qty, buy, condition, conditionBy, conditionNote, ...rest } = c;
      const w = { ...rest, id: `w-${uuid()}`, wish: true, createdAt: new Date().toISOString(), target: null };
      saveWishes([...wishes(), w]);
      await removeCard(c.id, { undo: false });
      scan = null;
      location.hash = `#/wunsch/${w.id}`;
      toast('Auf der Wunschliste statt in der Sammlung');
      break;
    }
    case 'qty': {
      const c = byId(el.dataset.id || arg);
      if (!c) break;
      c.qty = Math.max(1, qtyOf(c) + Number(el.dataset.d || 0));
      await DB.putCard(c);
      await loadCards();
      render();
      app.querySelector(`[data-act="qty"][data-d="${el.dataset.d}"]:not([disabled])`)?.focus();
      break;
    }
    case 'condition': openConditionSheet(el.dataset.id || arg); break;
    case 'ladder': await setCondition(el.dataset.id, el.dataset.v); break;
    case 'buy': openBuySheet(el.dataset.id || arg); break;
    case 'merge-card': {
      const c = byId(el.dataset.id || arg);
      if (!c) break;
      const all = [c, ...dupsOf(c)].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
      const merged = await mergeCards(all[0], all.slice(1));
      if (merged.id !== c.id) location.replace(`#/karte/${merged.id}`); else render();
      toast(`Zusammengeführt · jetzt ×${qtyOf(merged)}`);
      break;
    }
    case 'merge-all': {
      const groups = dupGroups();
      if (!groups.length) break;
      if (!(await confirmDialog(`${plural(groups.length, 'Karte', 'Karten')} zusammenführen? Mehrfach eingetragene Karten werden zu einem Eintrag mit passender Anzahl. Alben und Vitrine bleiben erhalten.`, { ok: 'Zusammenführen' }))) break;
      for (const g of groups) await mergeCards(g[0], g.slice(1));
      render();
      toast(`${plural(groups.length, 'Karte', 'Karten')} zusammengeführt`);
      break;
    }

    case 'wish-add': openSearchSheet({
      title: 'Karte auf die Wunschliste',
      onPick: (d, opts) => addWish(d, opts),
      confirm: { button: 'Auf die Wunschliste', target: true, existing: wishDupOf, dupText: 'Diese Karte steht schon auf deiner Wunschliste.', dupButton: 'Auf der Wunschliste ansehen' },
    }); break;
    case 'open-wishes':
      e.preventDefault();
      if (el.dataset.game) prefs.game = el.dataset.game;
      setCollView('wishes');
      if (location.hash !== '#/sammlung') location.hash = '#/sammlung'; else render();
      break;
    case 'wish-variant': {
      const w = updateWish(arg, (x) => { x.variant = el.dataset.v; applyPrice(x, { resetHistory: true }); });
      if (w) render();
      break;
    }
    case 'wish-target': openWishTargetSheet(arg); break;
    case 'wish-own': await wishToCollection(arg); break;
    case 'wish-refresh': {
      const w = wishById(arg);
      if (!w) break;
      el.disabled = true;
      try {
        if (!(await fetchFresh(w, { force: true }))) throw new Error('Für diese Karte gibt es gerade keinen neuen Preis.');
        updateWish(arg, (x) => Object.assign(x, { pricing: w.pricing, variantsDetailed: w.variantsDetailed, cmId: w.cmId ?? x.cmId, cmExp: w.cmExp ?? x.cmExp, nameEn: w.nameEn || x.nameEn, priceData: w.priceData, price: w.price, priceAt: w.priceAt, history: w.history, prev: w.prev }));
        render();
        toast(priceText(w) ? `Aktueller Preis: ${priceText(w)}` : 'Gerade gibt es keinen Preis für diese Karte.');
      } catch (ex) { toast(ex.message); }
      finally { el.disabled = false; }
      break;
    }
    case 'wish-remove': {
      const before = wishes();
      saveWishes(before.filter((x) => x.id !== arg));
      goBack('#/sammlung');
      toast('Von der Wunschliste genommen', { label: 'Rückgängig', run: () => { saveWishes(before); render(); } }, 6000);
      break;
    }

    case 'batch-pick': batchInput.click(); break;
    case 'b-choose': {
      const it = batch?.items.find((x) => x.id === el.dataset.id);
      if (it) openBatchChoice(it);
      break;
    }
    case 'b-sealed': {
      const it = batch?.items.find((x) => x.id === el.dataset.id);
      if (it?.sealed) startSealedScan(it.file, { ai: it.sealed, batchId: it.id });
      break;
    }
    case 'b-search': {
      const it = batch?.items.find((x) => x.id === el.dataset.id);
      if (it) openBatchSearch(it);
      break;
    }
    case 'b-retry':
    case 'b-retry-all':
      for (const it of batch?.items || []) {
        if (it.status === 'error' && (act === 'b-retry-all' || it.id === el.dataset.id)) Object.assign(it, { status: 'wait', error: '' });
      }
      render();
      runBatch();
      break;
    case 'sealed-photo':
      if (!AI.hasKey()) { openKeySheet(() => sealedInput.click()); break; }
      sealedInput.click();
      break;
    case 'sealed-search': openSealedSearch({ game: prefs.game, onPick: (x, q) => pickSealed(x, prefs.game, { name: q }) }); break;
    case 'scan-as-sealed': if (scan?.file) startSealedScan(scan.file, { priceOnly: scan.priceOnly }); break;
    case 'ss-pick': {
      const s2 = sealedScan;
      if (!s2) break;
      const x = s2.candidates[Number(el.dataset.idx)];
      await finishSealedScan(x || null);
      break;
    }
    case 'ss-plain': if (sealedScan) await finishSealedScan(null); break;
    case 'ss-more': if (sealedScan) { sealedScan.showAll = true; render(); } break;
    case 'ss-search': {
      const s2 = sealedScan;
      if (!s2) break;
      const pre = s2.ai?.setName ? `${s2.ai.setName} ${s2.ai.type && s2.ai.type !== 'other' ? Sealed.typeName(s2.ai.type).replace('Elite-Trainer-Box', 'Elite Trainer Box').replace('Kollektion / Box', '') : ''}`.trim() : (s2.ai?.nameEn || s2.ai?.name || '');
      openSealedSearch({ game: s2.ai?.game || prefs.game, prefill: pre, onPick: (x) => finishSealedScan(x) });
      break;
    }
    case 'ss-retry': if (sealedScan) startSealedScan(sealedScan.file, { ai: sealedScan.ai, priceOnly: sealedScan.priceOnly, batchId: sealedScan.batchId }); break;
    case 'ss-close': closeSealedScan(); break;
    case 'sealed-condition': openSealedConditionSheet(el.dataset.id || arg); break;
    case 'own-value': openOwnValueSheet(el.dataset.id || arg); break;
    case 'sealed-assign': {
      const c = byId(el.dataset.id || arg);
      if (!c) break;
      openSealedSearch({ game: gameOf(c), prefill: c.name, title: 'Produkt zuordnen', onPick: async (x) => {
        if (!x) return;
        Object.assign(c, { name: x.n, sealedType: x.t, cmId: x.i, expansionId: x.x || null, image: Sealed.imageOf(x, 'high'), imageSmall: Sealed.imageOf(x), priceData: Sealed.priceOf(x) });
        applyPrice(c, { resetHistory: true });
        await DB.putCard(c);
        await loadCards();
        render();
        toast('Zugeordnet. Der Preis kommt jetzt von Cardmarket.');
      } });
      break;
    }
    case 'b-resume':
      if (batch) Object.assign(batch, { stopped: false, daily: false, quotaHits: 0, pauseUntil: 0 });
      render();
      runBatch();
      break;
    case 'b-ok': {
      const it = batch?.items.find((x) => x.id === el.dataset.id);
      if (!it?.guess || it.status !== 'check') break;
      el.disabled = true;
      try { await saveBatchItem(it, it.guess); } catch (ex) { toast(ex.message); }
      render();
      break;
    }
    case 'b-remove': {
      const it = batch?.items.find((x) => x.id === el.dataset.id);
      if (!it) break;
      await removeBatchItem(it);
      render();
      break;
    }
    case 'b-close': {
      const open = batch?.stopped && batch.daily ? 0 : (batch?.items || []).filter((x) => ['wait', 'reading', 'matching', 'reread'].includes(x.status)).length;
      const unsure = (batch?.items || []).filter((x) => ['check', 'choose'].includes(x.status)).length;
      if (open && !(await confirmDialog(`Noch ${plural(open, 'Foto ist', 'Fotos sind')} in Arbeit. Trotzdem beenden? Schon gespeicherte Karten bleiben in der Sammlung.`, { ok: 'Beenden' }))) break;
      if (!open && unsure && !(await confirmDialog(`${plural(unsure, 'Karte ist', 'Karten sind')} noch nicht geprüft und nicht gespeichert. Trotzdem beenden?`, { ok: 'Beenden' }))) break;
      const saved = (batch?.items || []).filter((x) => x.status === 'done' && x.cardId).length;
      closeBatch();
      location.hash = saved ? '#/sammlung' : '#/';
      if (saved) toast(`${plural(saved, 'Karte', 'Karten')} aus dem Stapel gespeichert`);
      break;
    }
    case 'backup-later':
      ls.set('karten.backupSnooze', new Date().toISOString());
      render();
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
    case 'sort-sheet': openSortSheet(); break;
    case 'value-history': openValueSheet(); break;
    case 'filter-sheet': openFilterSheet(); break;
    case 'filter-off': filterOff(el.dataset.k, el.dataset.v); render(); break;
    case 'filter-reset': setFilters({ ...FILTER0 }); render(); break;
    case 'set-sort-sheet': openSetSortSheet(); break;
    case 'set-serie-off': ls.set(`karten.setSerie.${prefs.game}`, ''); render(); break;
    case 'open-collection':
      // Von „Karten“ bzw. „Sets“ im Profil in die passende Ansicht der Sammlung
      e.preventDefault();
      setCollView(el.dataset.view || 'all');
      query = '';
      location.hash = '#/sammlung';
      break;
    case 'move-period':
      movePeriod = el.dataset.period;
      ls.set('karten.movePeriod', movePeriod);
      render();
      break;
    case 'open-game':
      e.preventDefault();
      prefs.game = el.dataset.game;
      prefs.sort = 'new';
      setCollView('all');
      query = '';
      location.hash = '#/sammlung';
      break;
    case 'set-game':
      prefs.game = el.dataset.game;
      query = '';
      setQuery = '';
      render();
      break;
    case 'coll-view':
      setCollView(el.dataset.view);
      render();
      break;
    case 'back-collection': goBack('#/sammlung'); break;
    case 'set-filter':
      setFilter = el.dataset.f || 'all';
      render();
      break;
    case 'set-miss': openMissingSheet(el.dataset.key, el.dataset.num); break;
    case 'quick-have': quickHave(el.dataset.tid); break;
    case 'dex-filter':
      dexFilter = el.dataset.f || 'all';
      render();
      break;
    case 'dex-sort':
      ls.set('karten.dexSort', el.dataset.s);
      render();
      break;
    case 'dex-miss': {
      const m = (dexListsStore()[dexNum]?.list || []).map(dexItem).find((x) => x.id === el.dataset.id);
      if (m) openMissingFor(m, 'pokemon');
      break;
    }
    case 'album-new':
      openAlbumNameSheet({ onSave: (name) => {
        const a = createAlbum(name);
        location.hash = `#/album/${encodeURIComponent(a.id)}`;
        setTimeout(() => openAlbumPicker(a.id), 50);
      } });
      break;
    case 'album-pick': openAlbumPicker(el.dataset.id); break;
    case 'album-menu': {
      const a = albumById(el.dataset.id);
      if (!a) break;
      openSheet(`<h2 class="sheet-title">${esc(a.name)}</h2>
        <div class="set-list">
          <button class="set-row" type="button" data-do="rename"><span class="k">${icon.edit}Umbenennen</span></button>
          <button class="set-row danger" type="button" data-do="delete"><span class="k">${icon.trash}Album löschen</span></button>
        </div>
        <p class="muted small">Beim Löschen bleiben die Karten in deiner Sammlung, nur das Album verschwindet.</p>
        <div class="sheet-actions single"><button class="btn outline" type="button" data-close>Abbrechen</button></div>`, (form) => {
        form.addEventListener('click', async (ev) => {
          const d = ev.target.closest('[data-do]')?.dataset.do;
          if (!d) return;
          ev.preventDefault();
          closeSheet();
          if (d === 'rename') {
            openAlbumNameSheet({ title: 'Album umbenennen', name: a.name, ok: 'Speichern', onSave: (name) => { updateAlbum(a.id, (x) => { x.name = name; }); render(); } });
          } else if (await confirmDialog(`Album „${a.name}“ löschen? Die Karten bleiben in deiner Sammlung.`, { ok: 'Löschen', danger: true })) {
            const before = albums();
            saveAlbums(before.filter((x) => x.id !== a.id));
            location.hash = '#/sammlung';
            toast('Album gelöscht', { label: 'Rückgängig', run: () => { saveAlbums(before); render(); } }, 6000);
          }
        });
      });
      break;
    }
    case 'card-albums': openCardAlbumsSheet(el.dataset.id); break;
    // Der Link selbst öffnet Cardmarket
    case 'prices-fetch': openPasteSheet(Number(el.dataset.n)); break;
    case 'prices-paste': {
      const text = await navigator.clipboard.readText().catch(() => null);
      if (text === null) openPasteSheet(0);
      else await takePrices(text).catch((ex) => toast(ex.message));
      break;
    }
    case 'prices-copy':
      try {
        if (!priceScript) throw new Error('leer');
        await navigator.clipboard.writeText(priceScript);
        toast('Code kopiert. Jetzt im Kurzbefehl einsetzen.');
      } catch { toast('Das Kopieren hat nicht geklappt. Versuch es gleich noch einmal.'); }
      break;
    case 'prices-on':
    case 'prices-off':
      Offers.setEnabled(act === 'prices-on');
      prefs.priceKind = ''; // Es gilt wieder der Standard
      location.reload();
      break;
    case 'price-kind-all':
      openChoiceSheet('Preisart für Werte', PRICE_KINDS.map(([k, n, d]) => [k, `${n}: ${d}`]), prefs.priceKind, (v) => { prefs.priceKind = v; toast(`Werte nach „${kindName(v)}“`); },
        'Welcher Cardmarket-Wert zählt für Karten, Sammlungswert und Tausch. Eine Karte kann davon abweichen, und ein eigener Wert geht immer vor.');
      break;
    case 'price-kind': {
      const c = byId(el.dataset.id || arg);
      if (!c) break;
      openChoiceSheet('Preisart dieser Karte', [['', `Standard (${kindName(prefs.priceKind)})`], ...PRICE_KINDS.map(([k, n, d]) => [k, `${n}: ${d}`])], c.priceKind || '', async (v) => {
        if (v) c.priceKind = v; else delete c.priceKind;
        await DB.putCard(c);
        render();
      });
      break;
    }
    case 'toggle-sealed':
      prefs.countSealed = !prefs.countSealed;
      render();
      toast(prefs.countSealed ? 'Sealed zählt im Gesamtwert mit' : 'Sealed zählt nicht im Gesamtwert');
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
      const scGame = el.dataset.game || gameOf(byId(id));
      const n = Number(el.dataset.n) || 1;
      const ids = showcaseIds(scGame, n);
      const i = ids.indexOf(id);
      if (act === 'sc-add' || (act === 'sc-toggle' && i < 0)) {
        if (ids.length >= SHOWCASE_MAX) { toast(`In eine Vitrine passen ${SHOWCASE_MAX} Karten. Nimm vorher eine heraus.`); break; }
        if (i < 0) ids.push(id);
        if (act === 'sc-toggle') toast(`In Vitrine ${n} gestellt`, { label: 'Ansehen', run: () => { showcaseSel[scGame] = n; location.hash = '#/profil'; } });
      } else if (act === 'sc-remove' || act === 'sc-toggle') {
        if (i >= 0) ids.splice(i, 1);
        if (act === 'sc-toggle') toast(`Aus Vitrine ${n} genommen`);
      } else if (act === 'sc-up' && i > 0) {
        [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
      } else if (act === 'sc-down' && i >= 0 && i < ids.length - 1) {
        [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]];
      }
      setShowcase(scGame, n, ids);
      render();
      // Fokus beim verschobenen Knopf halten, damit man mehrmals tippen kann
      if (act === 'sc-up' || act === 'sc-down') app.querySelector(`[data-act="${act}"][data-id="${CSS.escape(id)}"]:not([disabled])`)?.focus();
      break;
    }
    case 'refresh': refreshPrices(); break;

    case 'back': goBack('#/sammlung'); break;
    case 'zoom': {
      // Das Bild nehmen, das gerade wirklich angezeigt wird (nach eventuellem Wechsel der Quelle)
      const img = el.querySelector('img');
      if (img?.currentSrc || img?.src) viewImage(img.currentSrc || img.src, 'Karte');
      break;
    }
    case 'refresh-one': el.disabled = true; try { await refreshOne(arg); } finally { el.disabled = false; } break;
    case 'cm-edition': {
      const isWish = el.dataset.wish === '1';
      const target = isWish ? wishById(arg) : byId(arg);
      if (target) await openCmEditionSheet(target, isWish);
      break;
    }
    case 'own-photo':
      ownTarget = arg;
      ownInput.click();
      break;
    case 'own-remove':
      await removeOwnPhoto(arg);
      render();
      toast('Es wird wieder das Katalogbild gezeigt');
      break;
    case 'scan-own': {
      if (!scan?.savedId || !scan.aiBlob) break;
      el.disabled = true;
      try {
        const out = await Img.cardPhotoData(scan.aiBlob, scan.ai);
        await setOwnPhoto(scan.savedId, out.full, out.thumb);
        toast(out.straightened ? 'Dein Foto ist jetzt das Bild der Karte' : 'Dein Foto ist jetzt das Bild der Karte (nicht zugeschnitten)');
      } catch (ex) { toast(ex.message); }
      render();
      break;
    }
    case 'reassign': {
      const c = byId(arg);
      openSearchSheet({ title: 'Andere Karte zuordnen', game: c ? gameOf(c) : prefs.game, prefill: c ? (gameOf(c) === 'pokemon' ? `${c.ai?.name || c.name} ${c.ai?.number || c.localId || ''}` : c.code || c.name).trim() : '', onPick: (d) => reassign(arg, d) });
      break;
    }
    case 'delete':
      if (await confirmDialog(isSealed(byId(arg)) ? 'Dieses Produkt aus der Sammlung entfernen?' : 'Diese Karte aus der Sammlung entfernen?', { ok: 'Entfernen', danger: true })) {
        await removeCard(arg);
        location.hash = '#/sammlung';
      }
      break;

    case 'name':
    case 'profile-edit': openProfileSheet(); break;
    case 'sc-tab':
      showcaseSel[el.dataset.key] = Number(el.dataset.n);
      render();
      app.querySelector(`[data-act="sc-tab"][data-key="${CSS.escape(el.dataset.key)}"][data-n="${el.dataset.n}"]`)?.focus({ preventScroll: true });
      break;
    case 'sc-edit-tab':
      history.replaceState(history.state, '', `#/vitrine/${el.dataset.key}-${el.dataset.n}`);
      render();
      break;
    case 'fan-prev': fanGo(el.closest('[data-fan]'), -1); break;
    case 'fan-next': fanGo(el.closest('[data-fan]'), 1); break;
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
        if (gameOf(c) === 'pokemon' && c.tcgId && c.lang !== v) {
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
    case 'set-rarity': {
      const c = byId(el.dataset.id);
      if (!c) break;
      el.disabled = true;
      let opts = [];
      try { opts = await Games.ygoRarityOptions(c); } catch { /* offline */ }
      el.disabled = false;
      if (!opts.length) { toast('Die Seltenheiten konnten gerade nicht geladen werden. Bitte später noch einmal.'); break; }
      const label = (d) => `${d.rarity}${d.price?.value ? ` · ${fmtPrice(d.price.value, d.price.currency)}` : ''}`;
      openChoiceSheet('Seltenheit der Karte', opts.map((d) => [d.rarity, label(d)]), c.rarity, async (v) => {
        const d = opts.find((x) => x.rarity === v);
        if (!d || v === c.rarity) return;
        await reassign(c.id, d);
      }, opts.length > 1
        ? `Zu ${c.localId || c.code} gibt es ${opts.length} Seltenheiten. Der Preis richtet sich nach der gewählten.`
        : `Zu ${c.localId || c.code} kennt die Kartendatenbank nur diese Seltenheit.`);
      break;
    }
    case 'welcome': showWelcome({ onDone: () => render() }); break;
    case 'back-home': goBack('#/'); break;
    case 'deals-toggle': Deals.setPrefs({ on: !Deals.getPrefs().on }); render(); break;
    case 'deals-min':
      openChoiceSheet('Karten ab Wert', Deals.MINS.map((m) => [String(m), `ab ${m} €`]), String(Deals.getPrefs().min), (v) => { Deals.setPrefs({ min: Number(v) }); render(); }, 'Nur Karten, die üblicherweise mindestens so viel wert sind.');
      break;
    case 'deals-level': {
      const cnt = Deals.countsByLevel();
      openChoiceSheet('Wie streng', Deals.LEVELS.map(([k, n, d]) => [k, `${n} (${cnt[k]}): ${d}`]), Deals.getPrefs().level, (v) => { Deals.setPrefs({ level: v }); dealsShown = 60; render(); }, 'In Klammern: so viele Treffer gibt es heute mit deinen übrigen Einstellungen.');
      break;
    }
    case 'deals-more': dealsShown += 60; render(); break;
    case 'deals-refresh': {
      const before = Deals.loaded()?.updated;
      toast('Prüfe auf neue Preise …');
      const d = await Deals.load({ force: true });
      dealsShown = 60;
      render();
      const n = d ? Deals.matches().length : 0;
      const mine = `${plural(n, 'Treffer', 'Treffer')} mit deinen Einstellungen`;
      toast(!d ? 'Keine Verbindung, später nochmal versuchen' : d.updated !== before ? `Neue Preise geladen: ${mine}` : `Nichts Neues von Cardmarket (nur einmal am Tag nachts). Jetzt: ${mine}`);
      break;
    }
    case 'deals-lang': {
      // Mehrfachauswahl: jede Sprache einzeln an- oder abwählen, nichts gewählt = egal
      let sel = Deals.getPrefs().lang.split(',').filter(Boolean);
      const langs = Deals.LANGS.filter(([k]) => k);
      openSheet(`
        <h2 class="sheet-title">Sprachen</h2>
        <p class="sheet-sub">Tippe alle Sprachen an, die du willst. Cardmarket öffnet sich dann nur mit Angeboten in diesen Sprachen. Nichts gewählt heißt egal. Die Liste selbst kann nicht nach Sprache gefiltert werden, weil die Preisliste keine Sprache kennt.</p>
        <div class="set-list">${langs.map(([k, n]) => `<button class="set-row" type="button" data-l="${esc(k)}" aria-pressed="${sel.includes(k)}"><span class="k">${esc(n)}</span><span class="v">${sel.includes(k) ? icon.check : ''}</span></button>`).join('')}</div>
        <div class="sheet-actions single"><button class="btn outline" type="button" data-close>Fertig</button></div>`, (form) => {
        form.addEventListener('click', (e) => {
          const b = e.target.closest('[data-l]');
          if (!b) return;
          e.preventDefault();
          const k = b.dataset.l;
          sel = sel.includes(k) ? sel.filter((x) => x !== k) : [...sel, k];
          Deals.setPrefs({ lang: sel.join(',') });
          b.setAttribute('aria-pressed', String(sel.includes(k)));
          b.querySelector('.v').innerHTML = sel.includes(k) ? icon.check : '';
          render();
        });
      });
      break;
    }
    case 'deals-games': {
      const cur = Deals.getPrefs().games;
      const opts = [['all', 'Alle Spiele'], ...Games.GAMES.map((g) => [g.id, `Nur ${g.name}`])];
      openChoiceSheet('Spiele', opts, cur.length === Games.GAMES.length ? 'all' : cur.length === 1 ? cur[0] : '', (v) => { Deals.setPrefs({ games: v === 'all' ? Games.GAMES.map((g) => g.id) : [v] }); render(); });
      break;
    }
    case 'theme':
      openChoiceSheet('Darstellung', [['', 'Wie das Gerät'], ['light', 'Hell'], ['dark', 'Dunkel']], prefs.theme, (v) => { prefs.theme = v; });
      break;
    case 'fr-invite': FriendsUI.openInviteSheet(friendsCtx()); break;
    case 'fr-accept': FriendsUI.openAcceptSheet(friendsCtx()); break;
    case 'fr-privacy': FriendsUI.openPrivacySheet(friendsCtx()); break;
    case 'fr-friend-privacy': FriendsUI.openPrivacySheet(friendsCtx(), el.dataset.id || arg); break;
    case 'fr-card': FriendsUI.openFriendCardSheet(el.dataset.fid, el.dataset.i, friendsCtx()); break;
    case 'fr-game': FriendsUI.setFriendGame(el.dataset.fid, el.dataset.game); render(); break;
    case 'fr-mode': FriendsUI.setFriendMode(el.dataset.fid, el.dataset.mode); render(); break;
    case 'fr-set-toggle': FriendsUI.toggleFriendSet(el.dataset.fid, el.dataset.key); render(); break;
    case 'fr-retry': FriendsNet.ensureConnected((f) => FriendsUI.buildSnapshotFor(f, friendsCtx())); break;
    case 'fr-remove': {
      const fid = el.dataset.id || arg;
      const f = FriendsNet.getFriend(fid);
      if (f && await confirmDialog(`${f.name || 'Diesen Freund'} wirklich entfernen? Danach teilt ihr nichts mehr miteinander.`, { ok: 'Entfernen', danger: true })) {
        await FriendsNet.removeFriend(fid);
        location.hash = '#/freunde';
        toast('Freund entfernt');
      }
      break;
    }
    case 'fr-delete-all':
      if (await confirmDialog('Alle verschlüsselten Freunde-Daten auf dem Server und deine Freundesliste löschen? Deine eigene Kartensammlung bleibt komplett erhalten.', { ok: 'Server-Daten löschen', danger: true })) {
        await FriendsNet.deleteAll();
        render();
        toast('Freunde-Daten gelöscht');
      }
      break;

    case 'tr-add-own': Trade.openPickOwnSheet(tradeCtx()); break;
    case 'tr-add-friend': Trade.openPickFriendSheet(tradeCtx()); break;
    case 'tr-add-manual': Trade.openManualGetSheet(tradeCtx()); break;
    case 'tr-add-search':
      openSearchSheet({
        title: 'Karte im Tausch erhalten',
        onPick: (d) => {
          const tmp = { game: d.game || 'pokemon' };
          assignDetail(tmp, d);
          applyPrice(tmp);
          Trade.addGetItem({
            matchKey: `${tmp.game}:${d.id || d.code || d.name}`,
            name: d.name,
            game: tmp.game,
            setName: d.set?.name || d.setName || '',
            image: d.imageSmall || d.image || '',
            eur: value(tmp),
            qty: 1,
            detail: d,
          });
          render();
        },
      });
      break;
    case 'tr-cash': Trade.openCashSheet(tradeCtx()); break;
    case 'tr-price': Trade.openEditPriceSheet(el.dataset.side, el.dataset.i, tradeCtx()); break;
    case 'tr-qty': Trade.setItemQty(el.dataset.side, el.dataset.i, el.dataset.d); render(); break;
    case 'tr-remove': Trade.removeItem(el.dataset.side, el.dataset.i); render(); break;
    case 'tr-partner': Trade.openPartnerSheet(tradeCtx()); break;
    case 'tr-clear': Trade.clearDraft(); render(); break;
    case 'tr-history-clear':
      if (await confirmDialog('Tausch-Verlauf wirklich leeren?', { ok: 'Leeren', danger: true })) {
        Trade.clearTradeHistory();
        render();
      }
      break;
    case 'tr-commit': {
      const dr = Trade.getDraft();
      if (!dr.give.length && !dr.get.length) break;
      const gCount = dr.give.reduce((n, x) => n + x.qty, 0);
      const rCount = dr.get.reduce((n, x) => n + x.qty, 0);
      if (!(await confirmDialog(`Tausch jetzt in deine Sammlung umbuchen? (${gCount} abgegeben, ${rCount} erhalten)`, { ok: 'Umbuchen' }))) break;
      await Trade.applyTradeToCollection(dr, {
        byId,
        qtyOf,
        putCard: (c) => DB.putCard(c),
        deleteCard: (id) => removeCard(id, { undo: false }),
        addReceivedCard: addReceivedCardFromTrade,
      });
      await loadCards({ silentBadges: true });
      Trade.clearDraft();
      render();
      toast('Tausch in deine Sammlung umgebucht');
      setTimeout(notifyNewBadges, 1400);
      break;
    }

    case 'badge-open': {
      const ev = evalAllBadges();
      const b = ev.find((x) => x.id === (el.dataset.id || arg));
      if (!b) break;
      const eq = equippedBadges(ev);
      Badges.openBadgeSheet(b, {
        openSheet,
        closeSheet,
        toast,
        icon,
        isEquipped: eq.includes(b.id),
        equippedCount: eq.length,
        showHallLink: page !== 'abzeichen',
        onToggleEquip: (bid, opts = {}) => {
          const curEv = evalAllBadges();
          const res = Badges.toggleEquipBadge(equippedBadges(curEv), bid, curEv, opts);
          if (res.status === 'locked') { toast('Dieses Abzeichen ist noch gesperrt.'); return; }
          if (res.status === 'full') { toast(`Maximal ${Badges.MAX_EQUIPPED} Abzeichen gleichzeitig ausrüstbar.`); return; }
          setEquippedBadges(res.ids);
          closeSheet();
          render();
          toast(res.status === 'unequipped'
            ? 'Abzeichen vom Profil abgelegt'
            : res.status === 'replaced'
              ? 'Abzeichen am Profil getauscht'
              : 'Abzeichen am Profil ausgerüstet');
        },
      });
      break;
    }
    case 'badge-unequip': {
      const bid = el.dataset.id || arg;
      const cur = equippedBadges();
      if (!cur.includes(bid)) break;
      setEquippedBadges(cur.filter((x) => x !== bid));
      render();
      toast('Abzeichen vom Profil abgelegt');
      break;
    }
    case 'badge-filter':
      badgeFilter = el.dataset.f || 'all';
      render();
      break;

    case 'sell': Sales.openSellSheet(salesCtx(), el.dataset.id || arg); break;
    case 'sale-del': {
      const sid = el.dataset.id || arg;
      if (await confirmDialog('Diesen Verkaufseintrag löschen?', { ok: 'Löschen', danger: true })) {
        Sales.removeSale(ls, sid);
        render();
        toast('Verkauf entfernt');
      }
      break;
    }

    case 'export': exportData(); break;
    case 'import': importInput.click(); break;
    case 'wipe':
      if (!cards.length) { toast('Die Sammlung ist schon leer.'); break; }
      if (await confirmDialog(`Wirklich alle ${cards.length} Karten löschen? Das lässt sich nicht rückgängig machen. Erstell vorher am besten eine Sicherung.`, { ok: 'Alles löschen', danger: true })) {
        await DB.clearAll();
        await loadCards();
        render();
        toast('Alle Karten gelöscht');
      }
      break;
    default: break;
  }
});

app.addEventListener('input', (e) => {
  if (e.target.id === 'dex-search') {
    dexQuery = e.target.value;
    const box = document.getElementById('dexlist');
    if (box) box.innerHTML = dexRowsHtml();
    return;
  }
  if (e.target.id === 'set-search') {
    setQuery = e.target.value;
    const box = document.getElementById('setlist');
    if (box) box.innerHTML = setListHtml();
    return;
  }
  if (e.target.id !== 'coll-search') return;
  query = e.target.value;
  const grid = document.getElementById('grid');
  if (grid) grid.innerHTML = gridHtml();
});

function afterRender(page) {
  app.querySelectorAll('[data-fan]').forEach((root) => layoutFan(root));
  if (page === 'sammlung' && collView() === 'sets') ensureSetMeta(prefs.game);
  if (page === 'set') ensureSetMeta(parseRoute().arg.split(':')[0] || 'pokemon');
  if ((page === 'sammlung' && collView() === 'dex' && prefs.game === 'pokemon') || page === 'pokemon') ensureDex();
  if (page === 'einstellungen') updateStorageMonitor();
}

const takeFile = (input) => () => {
  const files = [...(input.files || [])];
  input.value = '';
  if (!files.length) return;
  // Im Stapel landen neue Fotos in der Warteschlange, sonst wie bisher einzeln
  if (parseRoute().page === 'stapel' || input === batchInput) addToBatch(files);
  else startScan(files[0], { priceOnly: input === camInput && nextPriceOnly });
  nextPriceOnly = false;
};
camInput.addEventListener('change', takeFile(camInput));
pickInput.addEventListener('change', takeFile(pickInput));
document.addEventListener('change', (e) => {
  const sel = e.target?.closest?.('select[data-act="fr-sort"]');
  if (!sel) return;
  FriendsUI.setFriendSort(sel.dataset.fid, sel.value);
  render();
});
batchInput.addEventListener('change', takeFile(batchInput));
sealedInput?.addEventListener('change', () => {
  const file = sealedInput.files?.[0];
  sealedInput.value = '';
  if (file) startSealedScan(file);
});
importInput.addEventListener('change', () => {
  const file = importInput.files?.[0];
  importInput.value = '';
  if (file) importData(file);
});

// ---------- Updates

const updateBanner = document.getElementById('update-banner');
// Wartet (höchstens 5 Sekunden), bis eine neu gefundene Offline-Version fertig eingerichtet ist,
// damit nach dem Neuladen nicht noch die alte Version antwortet.
async function newWorkerReady(reg) {
  const sw = reg?.installing || reg?.waiting;
  if (!sw) return;
  await new Promise((resolve) => {
    sw.addEventListener('statechange', () => { if (sw.state === 'activated' || sw.state === 'redundant') resolve(); });
    setTimeout(resolve, 5000);
  });
}
async function checkUpdate() {
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (res.status === 404) { await checkMoved(); return; }
    if (!res.ok) return;
    const { version } = await res.json();
    if (!version || version === APP_VERSION) {
      sessionStorage.removeItem('karten.reloadFor');
      return;
    }
    // Schon einmal für genau diese Version neu geladen und trotzdem nicht angekommen?
    // Dann nicht endlos weiter anzeigen (sonst hängt der Hinweis fest).
    if (sessionStorage.getItem('karten.reloadFor') === version) return;
    updateBanner.innerHTML = `<span>Neue Version ${esc(version)}</span><button type="button">Jetzt laden</button>`;
    updateBanner.hidden = false;
    const btn = updateBanner.querySelector('button');
    btn.onclick = async () => {
      btn.disabled = true;
      btn.textContent = 'Lädt …';
      sessionStorage.setItem('karten.reloadFor', version);
      try {
        const reg = await navigator.serviceWorker?.getRegistration();
        await reg?.update();
        await newWorkerReady(reg);
      } catch { /* egal, die Seite holt sich die Dateien trotzdem frisch */ }
      location.replace(`${location.pathname}?update=${Date.now()}${location.hash}`);
    };
  } catch { /* offline */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkUpdate(); });

// Falls die App eine neue Webadresse bekommt: Die alte startet dann noch aus dem Zwischenspeicher
// und zeigt hier, wie man mit einer Sicherung umzieht.
const NEW_HOME = '/cultor-tcg/';
async function checkMoved() {
  if (location.pathname.startsWith(NEW_HOME)) return;
  const ok = await fetch(`${NEW_HOME}version.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.ok).catch(() => false);
  if (!ok) return;
  updateBanner.innerHTML = `<span>Cultor TCG hat eine neue Adresse. Erst sichern, dann dort die Sicherung laden.</span><button type="button" data-b="save">Sichern</button><button type="button" data-b="open">Öffnen</button>`;
  updateBanner.hidden = false;
  updateBanner.querySelector('[data-b="save"]').onclick = () => exportData();
  updateBanner.querySelector('[data-b="open"]').onclick = () => { location.href = `${location.origin}${NEW_HOME}`; };
}

// ---------- Start

function hideSplash() {
  const el = document.getElementById('splash');
  if (!el || el.classList.contains('out')) return;
  // Einen Moment stehen lassen, damit der Übergang vom Startbild ruhig wirkt
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 450);
  }, 250);
}

async function start() {
  applyTheme();
  if (location.search.includes('update=')) history.replaceState(null, '', location.pathname + location.hash);
  try {
    await loadCards();
    await removeOldPhotos();
    await loadOwnPhotos();
    Badges.checkNewUnlocks(evalAllBadges(), ls);
    appStarted = true;
  } catch (ex) {
    app.innerHTML = `<div class="empty"><h2>Speicher nicht verfügbar</h2><p>${esc(ex.message || '')}</p></div>`;
    hideSplash();
    return;
  }
  DB.askPersist();
  bindCharts();
  Games.refreshFx().then(() => { if (cards.some((c) => c.price?.currency === 'USD')) render(); });
  FriendsNet.onUpdate((info) => {
    if (info?.joined) toast(`${info.joined} ist jetzt mit dir verbunden`);
    const p = parseRoute().page;
    if (p === 'freunde' || p === 'freund' || p === 'einstellungen') render();
  });
  const urlParams = new URLSearchParams(location.search);
  const inviteCode = urlParams.get('c') || (parseRoute().page === 'einladung' ? parseRoute().arg : '');
  if (inviteCode) {
    if (urlParams.has('c')) {
      urlParams.delete('c');
      const qs = urlParams.toString();
      history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}#/freunde`);
    } else {
      location.replace('#/freunde');
    }
    setTimeout(() => FriendsUI.openAcceptSheet(friendsCtx(), inviteCode), 250);
  } else if (location.hash === '#/scan') {
    location.replace('#/');
  }
  render();
  hideSplash();
  if (Offers.enabled() && ls.get(PASTE_KEY)) openPasteSheet(Number(ls.get(PASTE_KEY)));
  if (FriendsNet.needsConnection()) {
    FriendsNet.ensureConnected((f) => FriendsUI.buildSnapshotFor(f, friendsCtx()));
  }
  // Beim ersten Öffnen: Einführung, zum Schluss der Gemini-Schlüssel
  if (!welcomed() && (!cards.length || !AI.hasKey())) setTimeout(() => showWelcome({ onDone: () => render() }), 450);
  warmImages();
  checkUpdate();
  setTimeout(resumePending, 1500);
  // Preise einmal am Tag still im Hintergrund auffrischen (bei Altbestand von One Piece / Yu-Gi-Oh! einmalig auf Cardmarket umstellen)
  const hasUnmigratedCm = cards.some((c) => !isSealed(c) && (gameOf(c) === 'onepiece' || gameOf(c) === 'yugioh') && c.tcgId && !c.cmId)
    || wishes().some((w) => (gameOf(w) === 'onepiece' || gameOf(w) === 'yugioh') && w.tcgId && !w.cmId);
  const needCmMig = hasUnmigratedCm && !ls.get('karten.cmMigrated', '');
  const last = Date.parse(prefs.pricesAt || '') || 0;
  if (navigator.onLine && (needCmMig || ((cards.some((c) => c.tcgId || (isSealed(c) && c.cmId)) || wishes().length) && Date.now() - last > 20 * 3600000))) {
    if (needCmMig) ls.set('karten.cmMigrated', '1');
    refreshPrices({ silent: true });
  }
}

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

start();
