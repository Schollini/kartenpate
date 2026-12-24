// One Piece und Yu-Gi-Oh!: Kartendaten und Bilder über optcgapi.com / YGOPRODeck,
// Marktpreise in Euro aus dem täglichen Cardmarket-Abgleich (js/cm-prices.js),
// mit TCGplayer/YGOPRODeck als Fallback. Pokémon läuft über tcg.js (TCGdex, Cardmarket).
import * as CM from './cm-prices.js';
import { similarity, cardmarketLangId } from './tcg.js';

export const GAMES = [
  { id: 'pokemon', name: 'Pokémon', short: 'Pokémon', cardmarket: 'Pokemon' },
  { id: 'onepiece', name: 'One Piece', short: 'One Piece', cardmarket: 'OnePiece' },
  { id: 'yugioh', name: 'Yu-Gi-Oh!', short: 'Yu-Gi-Oh!', cardmarket: 'YuGiOh' },
];
export const gameOf = (c) => c?.game || 'pokemon';
export const gameName = (id) => GAMES.find((g) => g.id === id)?.name || 'Pokémon';

export class GameError extends Error {}

async function fetchJson(url, { retry429 = false } = {}) {
  let res;
  try {
    res = await fetch(url);
  } catch {
    throw new GameError('Keine Verbindung zur Kartendatenbank. Prüf deine Internetverbindung.');
  }
  if (retry429 && res.status === 429) {
    await new Promise((r) => setTimeout(r, 1500));
    try {
      res = await fetch(url);
    } catch {
      throw new GameError('Keine Verbindung zur Kartendatenbank. Prüf deine Internetverbindung.');
    }
  }
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new GameError(`Die Kartendatenbank antwortet gerade nicht (${res.status}).`);
  try { return await res.json(); } catch { return null; }
}
const getJson = (url) => fetchJson(url);

// Yu-Gi-Oh! erlaubt max. 20 Anfragen/Sekunde → mindestens 120 ms Abstand und 1x 429-Retry
let ygoQueue = Promise.resolve();
let ygoLastAt = 0;
function getYgoJson(url) {
  const next = async () => {
    const wait = Math.max(0, 120 - (Date.now() - ygoLastAt));
    if (wait) await new Promise((r) => setTimeout(r, wait));
    try {
      return await fetchJson(url, { retry429: true });
    } finally {
      ygoLastAt = Date.now();
    }
  };
  const p = ygoQueue.then(next, next);
  ygoQueue = p.catch(() => {});
  return p;
}
const num = (v) => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) && n > 0 ? n : null;
};
const today = () => new Date().toISOString();

// ---------- Set-Angaben für die Sammlung

// Yu-Gi-Oh!: alle Sets mit Erscheinungsdatum und Bild (eine Anfrage, eine Woche gemerkt)
const YGO_SETS = 'karten.ygoSets';
let ygoSetsP = null;
export function ygoSets() {
  if (ygoSetsP) return ygoSetsP;
  ygoSetsP = (async () => {
    try {
      const c = JSON.parse(localStorage.getItem(YGO_SETS) || 'null');
      if (c && Date.now() - c.at < 7 * 86400000 && c.sets) return new Map(Object.entries(c.sets));
    } catch { /* neu laden */ }
    const list = (await getYgoJson('https://db.ygoprodeck.com/api/v7/cardsets.php')) || [];
    const sets = {};
    for (const x of list) {
      if (!x?.set_code) continue;
      const prev = sets[x.set_code];
      // Gleicher Code für mehrere Ausgaben: die älteste nehmen
      if (!prev || (x.tcg_date && (!prev[0] || x.tcg_date < prev[0]))) sets[x.set_code] = [x.tcg_date || '', x.set_image || '', x.num_of_cards || 0];
    }
    try { localStorage.setItem(YGO_SETS, JSON.stringify({ at: Date.now(), sets })); } catch { /* voll */ }
    return new Map(Object.entries(sets));
  })();
  ygoSetsP.catch(() => { ygoSetsP = null; });
  return ygoSetsP;
}

// One Piece: Reihenfolge und Gruppe ergeben sich aus dem Set-Code (OP01, ST10, EB01, PRB01, P)
export function opSetInfo(setId) {
  const m = String(setId || '').toUpperCase().match(/^([A-Z]+)-?(\d+)?/);
  if (!m) return { serie: 'Sonstige', order: 9999 };
  const [, kind, n] = m;
  const series = { OP: ['Booster', 1], EB: ['Extra-Booster', 2], PRB: ['Premium-Booster', 3], ST: ['Starter-Decks', 4], P: ['Promos', 5] };
  const [serie, rank] = series[kind] || ['Sonstige', 9];
  return { serie, order: rank * 1000 + (parseInt(n, 10) || 0), num: parseInt(n, 10) || 0 };
}

// ---------- Dollarkurs (EZB-Referenzkurs über frankfurter.dev), einmal am Tag

const FX_KEY = 'karten.fx';
let fx = (() => {
  try { return JSON.parse(localStorage.getItem(FX_KEY) || 'null'); } catch { return null; }
})();
export const usdToEur = () => (fx?.rate > 0 ? fx.rate : 0.92);
export const fxDate = () => fx?.date || '';
export async function refreshFx() {
  if (fx && Date.now() - (fx.at || 0) < 20 * 3600000) return;
  try {
    const d = await getJson('https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR');
    const rate = d?.rates?.EUR;
    if (rate > 0) {
      fx = { rate, date: d.date || '', at: Date.now() };
      localStorage.setItem(FX_KEY, JSON.stringify(fx));
    }
  } catch { /* alter Kurs bleibt */ }
}
// Betrag in Euro, egal in welcher Währung der Preis vorliegt
export const toEur = (value, currency) => (currency === 'USD' ? value * usdToEur() : value);

// ---------- One Piece

const OP = 'https://optcgapi.com/api';

// „op01-120“, „OP01 120“ → „OP01-120“; „P-001“, „ST01-001“, „EB01-001“, „PRB01-001“
export const normOpCode = CM.normOpCode;

// Von der KI gelesene Nummer: typische Lesefehler ausbessern („0P01-12O“, „OP01-120 SEC“, „OP-01 120“)
const DIGIT_FIX = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', S: '5', B: '8' };
const fixDigits = (v) => v.replace(/[OQDILZSB]/g, (c) => DIGIT_FIX[c]);
export function readOpCode(v) {
  const t = String(v || '').toUpperCase().replace(/[‐-―−_]/g, '-').replace(/[^A-Z0-9-]/g, '');
  const m = t.match(/^(PRB|PR8|[O0Q]P|[S5]T|E[B8])-?([\dOQDILZSB]{2})-?([\dOQDILZSB]{3})(?!\d)/);
  if (m) {
    const kind = { '0P': 'OP', QP: 'OP', '5T': 'ST', E8: 'EB', PR8: 'PRB' }[m[1]] || m[1];
    const code = `${kind}${fixDigits(m[2])}-${fixDigits(m[3])}`;
    if (/\d{2}-\d{3}$/.test(code)) return code;
  }
  const p = t.match(/^P-?([\dOQDILZSB]{3})(?!\d)/);
  if (p) return `P-${fixDigits(p[1])}`;
  return normOpCode(t);
}

// Art der Ausgabe, wie sie auf der Karte zu sehen ist
export function opVersionOf(d) {
  const n = String(d?.name || '');
  if (d?.promo) return 'promo';
  if (/manga|super alternate/i.test(n)) return 'manga';
  if (/wanted|\(sp\)|\bsp\b/i.test(n)) return 'sp';
  if (/parallel|alternate|\balt\b|\btr\b|treasure|gold|signature|full art/i.test(n)) return 'parallel';
  return 'normal';
}
// Name ohne die Zusätze der Datenbank: „Monkey.D.Luffy (118) (Parallel)“ → „Monkey.D.Luffy“
const opPlainName = (n) => String(n || '').replace(/\s*[([][^)\]]*[)\]]/g, '').trim();

function opDetail(x, kind = '') {
  const code = x.card_set_id || '';
  // Turnier- und Aktionskarten tragen die Nummer der normalen Karte: eigene Kennung, damit sie nicht als dieselbe zählen
  const promo = kind === 'promos' && !/^P-/i.test(code);
  const imageId = x.card_image_id || code;
  const value = num(x.market_price) ?? num(x.inventory_price);
  return {
    game: 'onepiece',
    id: promo && imageId === code ? `${code}_pr0` : imageId,
    promo,
    power: parseInt(x.card_power, 10) || 0,
    code,
    name: x.card_name || '',
    setId: code.split('-')[0] || x.set_id || '',
    setName: x.set_name || '',
    rarity: x.rarity || '',
    image: x.card_image || '',
    imageSmall: x.card_image || '',
    price: value ? {
      source: 'tcgplayer', currency: 'USD', value,
      facts: [['Markt', num(x.market_price), 'USD'], ['Günstigstes Angebot', num(x.inventory_price), 'USD']],
      updated: x.date_scraped || '',
    } : null,
  };
}

// Eine DON!!-Karte (hat keine Kartennummer)
function donDetail(x) {
  return { ...opDetail({ ...x, card_set_id: '' }), id: x.card_image_id || x.optcg_don_name || '', setId: x.set_id || 'DON' };
}

// Ohne eigenen Preis nicht irgendeine Ausgabe derselben Nummer nehmen: Eine Turnierkarte ist sonst
// plötzlich so viel wert wie die normale (oder umgekehrt)
async function opEnrich(list, lang = '') {
  const asian = /^(ja|ko|zh)/.test(lang);
  if (asian) for (const d of list) d.language = lang;
  await CM.enrichList(list.filter((d) => !d.promo || d.price), { usdToEur });
  for (const d of list) delete d.language;
  return list;
}

// Kennt die Kartendatenbank die Nummer (noch) nicht, z. B. bei ganz neuen Decks, kommen die Ausgaben aus
// der täglichen Cardmarket-Liste. Die hat keine Bilder und keine Namen: Der Name kommt vom Foto.
async function opFromCardmarket(code, ai = null) {
  const lang = ai?.language || '';
  const { candidates } = await CM.candidatesFor({ game: 'onepiece', code, language: lang }).catch(() => ({ candidates: [] }));
  const asian = /^(ja|ko|zh)/.test(lang);
  const own = candidates.filter((c) => c.isJp === asian);
  const seen = new Map();
  return [...(own.length ? own : candidates)].sort((a, b) => a.price.value - b.price.value).slice(0, 12).map((c) => {
    const k = (seen.get(c.expId) || 0) + 1;
    seen.set(c.expId, k);
    return {
      game: 'onepiece', id: `cm:${c.id}`, code, promo: false, power: 0,
      name: `${ai?.nameEn || ai?.name || code}${k > 1 ? ` (Version ${k})` : ''}`,
      setId: code.split('-')[0], setName: c.expName || '', rarity: '', image: '', imageSmall: '',
      cmId: c.id, cmExp: c.expName || '', price: c.price, listOnly: true,
    };
  });
}

// Alle Ausgaben einer Kartennummer: aus Boostern, Decks und Aktionen zusammen. Dieselbe Nummer steckt oft in
// mehreren davon (z. B. ST01-012 im Deck, als Parallel-Karte in OP-05), deshalb überall nachsehen.
async function opVersions(code, ai = null) {
  const kinds = code.startsWith('P-') ? ['promos'] : code.startsWith('ST') ? ['decks', 'sets', 'promos'] : ['sets', 'decks', 'promos'];
  const res = await Promise.allSettled(kinds.map((k) => getJson(`${OP}/${k}/card/${encodeURIComponent(code)}/`)));
  const list = [];
  const seen = new Set();
  res.forEach((r, i) => {
    for (const x of (r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : [])) {
      const d = opDetail(x, kinds[i]);
      if (seen.has(d.id)) continue;
      seen.add(d.id);
      list.push(d);
    }
  });
  if (list.length) return opEnrich(list, ai?.language);
  const cm = await opFromCardmarket(code, ai);
  if (cm.length) return cm;
  const failed = res.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
  return [];
}

// Die Datenbank findet Namen nur in genau ihrer Schreibweise: „Monkey D. Luffy“ heißt dort „Monkey.D.Luffy“.
// Deshalb mehrere Schreibweisen, zuletzt nur das längste Wort.
export function opNameQueries(name) {
  const n = opPlainName(name).replace(/[’`´]/g, "'").replace(/\s+/g, ' ').trim();
  if (!n) return [];
  const dotted = n.replace(/[\s.]+D[\s.]+/i, '.D.');
  const words = n.split(/[\s.]+/).filter((w) => w.length > 2).sort((a, b) => b.length - a.length);
  return [...new Set([dotted, n, dotted.replace(/\s+/g, '.'), words[0]].filter(Boolean))];
}
async function opByName(name) {
  if (/\bdon\s*!+/i.test(name)) {
    const extra = String(name).replace(/don\s*!+/ig, ' ').replace(/\bcards?\b/ig, ' ').replace(/[()]/g, ' ').trim();
    const all = await getJson(`${OP}/allDonCards/`).catch(() => null);
    const list = (Array.isArray(all) ? all : []).map(donDetail);
    const words = CM.normCardName(extra).split(' ').filter((w) => w.length > 2);
    const hit = (d) => words.filter((w) => CM.normCardName(`${d.name} ${d.setName}`).includes(w)).length;
    return words.length ? list.sort((a, b) => hit(b) - hit(a)) : list;
  }
  for (const q of opNameQueries(name)) {
    const res = await Promise.allSettled(['sets', 'decks', 'promos'].map(async (k) => {
      const l = await getJson(`${OP}/${k}/filtered/?card_name=${encodeURIComponent(q)}`);
      return (Array.isArray(l) ? l : []).map((x) => opDetail(x, k));
    }));
    const out = res.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    if (out.length) return out;
    if (res.every((r) => r.status === 'rejected')) throw res[0].reason;
  }
  return [];
}

export async function searchOnePiece(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const code = normOpCode(q);
  if (code) return opVersions(code);
  return opEnrich((await opByName(q)).slice(0, 60));
}

// Wie viele Zeichen unterscheiden zwei Kartennummern? (gleich lang, sonst weit weg)
const codeDistance = (a, b) => (a.length !== b.length ? 9 : [...a].filter((c, i) => c !== b[i]).length);
const hasLatin = (v) => /[a-z]{2}/i.test(v || '');
// Passt der gelesene Name zum Treffer? null: nicht zu beurteilen (z. B. nur japanisch gelesen)
function nameFits(ai, name) {
  const read = [ai.nameEn, ai.name].filter(hasLatin);
  if (!read.length) return null;
  return Math.max(...read.map((r) => similarity(opPlainName(r), opPlainName(name)))) >= 0.55;
}

// Ausgaben zur erkannten Karte. sure: darf ohne Nachfrage gespeichert werden. guess: wahrscheinlichste Ausgabe,
// die App zeigt sie zuerst, fragt aber nach. mismatch: Name und Nummer passen nicht zusammen, genauer hinsehen.
export async function findOnePiece(ai) {
  const code = readOpCode(ai.cardCode) || readOpCode(ai.number);
  const version = ai.version || 'unknown';
  let list = code ? await opVersions(code, ai) : [];
  // Nummern aus der Cardmarket-Liste haben keinen Namen zum Vergleichen
  const checkable = list.length > 0 && !list[0].listOnly;
  const mismatch = checkable && nameFits(ai, list[0].name) === false;
  const byCode = list.length > 0 && !mismatch;
  if (!byCode) {
    const name = ai.nameEn || ai.name;
    const found = name ? await opByName(name).catch((ex) => { if (list.length) return []; throw ex; }) : [];
    // Am ehesten ist es eine Karte dieses Namens, deren Nummer fast der gelesenen entspricht
    const rank = (d) => (code ? Math.min(4, codeDistance(code, d.code)) * 3 : 0)
      + (ai.power && d.power && d.power !== ai.power ? 2 : 0)
      + (version !== 'unknown' && opVersionOf(d) !== version ? 1 : 0);
    const near = found.map((d) => ({ d, r: rank(d) })).sort((a, b) => a.r - b.r).map((x) => x.d);
    const close = code ? near.filter((d) => codeDistance(code, d.code) <= 1) : [];
    const more = await opEnrich(near.slice(0, 24), ai.language);
    list = [...more.filter((d) => close.includes(d)), ...list, ...more.filter((d) => !close.includes(d))];
    return { best: null, candidates: list.slice(0, 24), sure: false, mismatch: mismatch || (!code && list.length > 1) };
  }
  // Die Ausgaben unterscheiden sich im Preis teils um das Hundertfache (normal, Parallel, Manga, SP).
  // Was die KI auf der Karte gesehen hat (Stern neben der Seltenheit, „SP“, Manga-Bild), kommt nach vorn.
  const order = { normal: 0, parallel: 1, sp: 2, manga: 3, promo: 4 };
  const reprint = (d) => (/reprint/i.test(d.name) ? 1 : 0);
  const rank = (d) => (version !== 'unknown' && opVersionOf(d) === version ? -10 : 0) + order[opVersionOf(d)] + reprint(d) * 0.5;
  list = list.map((d, i) => ({ d, i, r: rank(d) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.d);
  const regular = list.filter((d) => !d.promo);
  // Sicher nur, wenn es (außer Turnierkarten) genau eine Ausgabe gibt und das Foto dazu passt
  const plain = version === 'normal' || version === 'unknown';
  const sure = regular.length === 1 && !regular[0].listOnly && plain && opVersionOf(regular[0]) === 'normal';
  if (sure) return { best: regular[0], candidates: list, sure: true };
  const same = list.filter((d) => opVersionOf(d) === version);
  return { best: null, guess: version !== 'unknown' && same.length ? same[0] : null, candidates: list, sure: false };
}

export async function freshOnePiece(card, { force = false } = {}) {
  if (card?.cmId) {
    const hit = await CM.freshCard(card, { fresh: true, force, usdToEur });
    if (hit) return { price: hit.price, cmId: hit.cmId, cmExp: hit.cmExp };
  }
  if (card?.price?.value > 0) {
    const cmOnly = await CM.freshCard(card, { fresh: true, force, usdToEur });
    if (cmOnly) return { price: cmOnly.price, cmId: cmOnly.cmId, cmExp: cmOnly.cmExp };
  }
  if (!(card?.code || card?.localId)) return null; // DON!!-Karten haben keine Nummer
  const list = await opVersions(card.code || card.localId, card);
  const same = list.find((d) => d.id === card.tcgId) || list.find((d) => d.name === card.name);
  if (same?.price) return { price: same.price, cmId: same.cmId || null, cmExp: same.cmExp || '' };
  return CM.freshCard(card, { fresh: true, force, usdToEur });
}

// ---------- Yu-Gi-Oh!

const YGO = 'https://db.ygoprodeck.com/api/v7';
const YGO_LANGS = ['de', 'fr', 'it', 'pt'];

// „LOB-DE001“ → „LOB-EN001“ (die Datenbank kennt nur die englischen Codes)
// Auch alte Codes mit einem Buchstaben (LOB-G001) und Speed-Duel-Codes (SS01-DEA01)
const YGO_CODE = /^([A-Z0-9]{2,5})-(DE|EN|FR|IT|ES|SP|PT|JP|JA|KR|AE|SC|TC|G|E|F|I|S|P)?([A-Z]?\d{2,3})$/;
export function normYgoCode(v) {
  const m = String(v || '').toUpperCase().replace(/\s+/g, '').match(YGO_CODE);
  if (!m) return '';
  return `${m[1]}-EN${/^\d+$/.test(m[3]) ? m[3].padStart(3, '0') : m[3]}`;
}
// Von der KI gelesener Code: Lesefehler bei den Ziffern ausbessern und alle Schreibweisen der Datenbank liefern
export function readYgoCodes(v) {
  const t = String(v || '').toUpperCase().replace(/[‐-―−_]/g, '-').replace(/[^A-Z0-9-]/g, '');
  const m = t.match(/^([A-Z0-9]{2,5})-?((?:DE|EN|FR|IT|ES|SP|PT|JP|JA|KR|AE|SC|TC)?)([A-Z0-9]{3,4})$/);
  const fixed = m && !YGO_CODE.test(t) ? `${m[1]}-${m[2]}${m[3].slice(0, -2)}${fixDigits(m[3].slice(-2))}` : t;
  const tail = fixed.match(/^(.*-(?:[A-Z]{2})?)([OQ])(\d{2})$/);
  const main = normYgoCode(YGO_CODE.test(fixed) && !tail ? fixed : tail ? `${tail[1]}${fixDigits(tail[2])}${tail[3]}` : fixed) || normYgoCode(fixed);
  if (!main) return [];
  // Die ersten Sets gab es auch ganz ohne Sprachkürzel (LOB-001)
  const old = main.match(/^([A-Z]{3})-EN(\d{3})$/);
  return old ? [main, `${old[1]}-${old[2]}`] : [main];
}

// Seltenheiten, die es zum selben Set-Code gibt (z. B. PTDN-EN034: Ultra Rare und Ultimate Rare)
function ygoPrintsOf(card, code, setName = '') {
  const seen = new Set();
  return (card?.card_sets || [])
    .filter((s) => (code ? s.set_code === code : s.set_name === setName) && s.set_rarity && !seen.has(`${s.set_code}|${s.set_rarity}`) && seen.add(`${s.set_code}|${s.set_rarity}`))
    .sort((a, b) => CM.ygoRarityRank(a.set_rarity) - CM.ygoRarityRank(b.set_rarity));
}

function ygoDetail(card, print = null, lang = '', { rarities = [], mainRarity = '' } = {}) {
  const img = card.card_images?.[0] || {};
  const cm = num(card.card_prices?.[0]?.cardmarket_price);
  const tp = num(card.card_prices?.[0]?.tcgplayer_price);
  const printPrice = num(print?.set_price);
  const value = printPrice ?? tp;
  return {
    game: 'yugioh',
    // Weitere Seltenheiten desselben Codes bekommen eine eigene Kennung, die übliche behält die bisherige
    id: print ? `${card.id}:${print.set_code}${mainRarity && print.set_rarity && print.set_rarity !== mainRarity ? `:${print.set_rarity_code?.replace(/[()]/g, '') || print.set_rarity}` : ''}` : String(card.id),
    ygoId: card.id,
    code: print?.set_code || '',
    name: card.name || '',
    nameEn: card.name_en || (!lang ? (card.name || '') : ''),
    lang,
    setId: print?.set_code?.split('-')[0] || '',
    setName: print?.set_name || '',
    rarity: print?.set_rarity || '',
    rarities: rarities.length > 1 ? rarities : [],
    image: img.image_url || '',
    imageSmall: img.image_url_small || img.image_url || '',
    _exactRef: !print || !!printPrice,
    price: value ? {
      source: 'tcgplayer', currency: 'USD', value,
      facts: [[print ? 'Diese Ausgabe' : 'Günstigste Ausgabe', value, 'USD'], ['Ab auf Cardmarket', cm, 'EUR']],
      updated: today(),
    } : cm ? {
      source: 'cardmarket', currency: 'EUR', value: cm,
      facts: [['Ab auf Cardmarket', cm, 'EUR']],
      updated: today(),
    } : null,
  };
}

async function ygoCardById(id, lang = '') {
  const l = YGO_LANGS.includes(lang) ? `&language=${lang}` : '';
  const d = await getYgoJson(`${YGO}/cardinfo.php?id=${encodeURIComponent(id)}${l}`);
  return d?.data?.[0] || null;
}

// Alle Ausgaben zu einem Set-Code, eine je Seltenheit (die Datenbank nennt bei der Code-Abfrage nur eine)
async function ygoByCodeAll(code, lang = '') {
  const info = await getYgoJson(`${YGO}/cardsetsinfo.php?setcode=${encodeURIComponent(code)}`);
  if (!info?.id) return [];
  let card = lang ? await ygoCardById(info.id, lang) : null;
  let actualLang = lang;
  if (!card) {
    card = await ygoCardById(info.id);
    actualLang = '';
  }
  if (!card) return [];
  let prints = ygoPrintsOf(card, code);
  if (!prints.length) prints = [{ set_code: code, set_name: info.set_name, set_rarity: info.set_rarity, set_price: info.set_price }];
  const rarities = prints.map((p) => p.set_rarity);
  const mainRarity = info.set_rarity || prints[0].set_rarity;
  return CM.enrichList(prints.map((p) => ygoDetail(card, p, actualLang, { rarities, mainRarity })), { usdToEur });
}

async function ygoByCode(code, lang = '', rarity = '') {
  const list = await ygoByCodeAll(code, lang);
  return list.find((d) => rarity && d.rarity === rarity) || list[0] || null;
}

// Für „Seltenheit ändern“: alle Seltenheiten zum Code einer gespeicherten Karte
export async function ygoRarityOptions(card) {
  const code = normYgoCode(card?.code || card?.localId);
  if (!code) return [];
  const list = await ygoByCodeAll(code, card.lang || '');
  const printed = String(card.localId || '').toUpperCase();
  for (const d of list) if (printed && printed !== d.code) d.printedCode = printed;
  return list;
}

export async function searchYugioh(query, lang = '') {
  const q = String(query || '').trim();
  if (!q) return [];
  const code = normYgoCode(q);
  if (code) {
    const list = await ygoByCodeAll(code, lang);
    // Den eingegebenen Code behalten (z. B. PTDN-DE034), abgefragt wird mit dem englischen
    const typed = q.toUpperCase().replace(/\s+/g, '');
    for (const d of list) if (typed !== d.code) d.printedCode = typed;
    if (list.length) return list;
  }
  const l = YGO_LANGS.includes(lang) ? `&language=${lang}` : '';
  let actualLang = l ? lang : '';
  let d = await getYgoJson(`${YGO}/cardinfo.php?fname=${encodeURIComponent(q)}${l}&num=40&offset=0`);
  if (!d?.data?.length && l) {
    d = await getYgoJson(`${YGO}/cardinfo.php?fname=${encodeURIComponent(q)}&num=40&offset=0`);
    actualLang = '';
  }
  return CM.enrichList((d?.data || []).map((c) => ygoDetail(c, null, actualLang)), { usdToEur });
}

// Alle Ausgaben einer Karte, deren Set-Kürzel zum gelesenen Code passt (z. B. Nummer verlesen, Kürzel richtig)
async function ygoPrintsInSet(ygoId, prefix, lang) {
  const card = (lang ? await ygoCardById(ygoId, lang).catch(() => null) : null) || await ygoCardById(ygoId).catch(() => null);
  const prints = (card?.card_sets || []).filter((p) => String(p.set_code || '').split('-')[0] === prefix);
  const actualLang = card?.name_en ? lang : '';
  return prints.slice(0, 8).map((p) => ygoDetail(card, p, actualLang));
}

export async function findYugioh(ai) {
  const lang = YGO_LANGS.includes(ai.language) ? ai.language : '';
  const raw = String(ai.cardCode || '').toUpperCase();
  const codes = readYgoCodes(ai.cardCode || ai.number);
  let wrong = [];
  for (const code of codes) {
    const list = await ygoByCodeAll(code, lang);
    if (!list.length) continue;
    // Passt der Name nicht zum Code, wurde wohl eine Ziffer falsch gelesen (oder es ist eine japanische Karte,
    // deren Nummern anders laufen): dann nicht einfach speichern
    const fits = nameFits(ai, list[0].name);
    const fitsEn = list[0].nameEn ? nameFits(ai, list[0].nameEn) : fits;
    // Den aufgedruckten Code behalten (z. B. LOB-DE001), abgefragt wird mit dem englischen
    for (const d of list) d.printedCode = raw;
    if (fits === false && fitsEn === false) { wrong = wrong.length ? wrong : list; continue; }
    // Gibt es den Code in mehreren Seltenheiten (z. B. Ultra und Ultimate Rare), fragt die App nach
    if (list.length === 1) return { best: list[0], candidates: list, sure: true };
    return { best: null, candidates: list, sure: false, rarityChoice: true };
  }
  const list = ai.name ? await searchYugioh(ai.name, lang) : [];
  if (!list.length && ai.nameEn) list.push(...await searchYugioh(ai.nameEn));
  const exact = list.filter((d) => d.name.toLowerCase() === ai.name.toLowerCase() || d.name.toLowerCase() === (ai.nameEn || '').toLowerCase());
  const rest = list.filter((d) => !exact.includes(d));
  // Name genau gefunden und Set-Kürzel gelesen: die Ausgaben aus diesem Set anbieten
  if (exact.length === 1 && codes.length) {
    const inSet = await CM.enrichList(await ygoPrintsInSet(exact[0].ygoId, codes[0].split('-')[0], lang), { usdToEur });
    if (inSet.length) return { best: null, candidates: [...inSet, ...exact, ...wrong].slice(0, 24), sure: false, mismatch: true };
  }
  // Ohne Set-Code nie sicher: Der Name allein sagt nicht, welche Ausgabe (und welcher Preis) es ist.
  // Ein einzelner Treffer der unscharfen Namenssuche zählt nur, wenn der Name genau passt.
  return { best: exact.length === 1 && !wrong.length ? exact[0] : null, candidates: [...exact, ...wrong, ...rest].slice(0, 24), sure: false, mismatch: true };
}

export async function freshYugioh(card, { force = false } = {}) {
  const hasEn = !!(card?.nameEn || !card?.lang || card.lang === 'en');
  if (card?.cmId && hasEn) {
    const hit = await CM.freshCard(card, { fresh: true, force, usdToEur });
    if (hit) return { price: hit.price, cmId: hit.cmId, cmExp: hit.cmExp };
  }
  if (!hasEn || !card?.setName) {
    if (card?.code) {
      const d = await ygoByCode(card.code, card.lang || '', card.rarity || '');
      if (d?.price) return { price: d.price, cmId: d.cmId || null, cmExp: d.cmExp || '', nameEn: d.nameEn || '' };
    }
    const c = await ygoCardById(card.ygoId || card.tcgId);
    if (c) {
      const [d] = await CM.enrichList([ygoDetail(c, null)], { usdToEur, fresh: true, force });
      if (d?.price) return { price: d.price, cmId: d.cmId || null, cmExp: d.cmExp || '', nameEn: d.nameEn || '' };
    }
  }
  const cmOnly = await CM.freshCard(card, { fresh: true, force, usdToEur });
  if (cmOnly) return { price: cmOnly.price, cmId: cmOnly.cmId, cmExp: cmOnly.cmExp };
  if (card?.code) {
    const d = await ygoByCode(card.code, card.lang || '', card.rarity || '');
    if (d?.price) return { price: d.price, cmId: d.cmId || null, cmExp: d.cmExp || '', nameEn: d.nameEn || '' };
  }
  const c = await ygoCardById(card.ygoId || card.tcgId);
  if (!c) return null;
  const d = ygoDetail(c, null);
  return d.price ? { price: d.price, cmId: null, cmExp: '', nameEn: d.nameEn || '' } : null;
}

// ---------- Alle Karten eines Sets (für „Fehlt mir“ im Set)

// One Piece: optcgapi liefert alle Booster- bzw. Starter-Karten in einer Liste (einmal pro Sitzung geladen)
const opAll = new Map();
function opAllCards(kind) {
  if (!opAll.has(kind)) {
    const p = getJson(`${OP}/${kind}/`).then((l) => (Array.isArray(l) ? l : []));
    p.catch(() => opAll.delete(kind));
    opAll.set(kind, p);
  }
  return opAll.get(kind);
}

// Liefert je Kartennummer EINE Ausgabe (bei One Piece die normale, bei Yu-Gi-Oh! die übliche Seltenheit)
export async function setCardList(game, { setId = '', setName = '', lang = '' } = {}) {
  if (game === 'onepiece') {
    const id = String(setId || '').toUpperCase();
    if (!id || id === 'P') return [];
    const list = await opAllCards(id.startsWith('ST') ? 'allSTCards' : 'allSetCards');
    const alt = (x) => /parallel|alternate|manga|\bsp\b|gold|wanted/i.test(x.card_name || '');
    const best = new Map();
    for (const x of list) {
      const code = String(x.card_set_id || '').toUpperCase();
      if (code.split('-')[0] !== id) continue;
      const prev = best.get(code);
      if (!prev || (alt(prev) && !alt(x))) best.set(code, x);
    }
    return [...best.values()].map((x) => {
      const d = opDetail(x);
      return { num: d.code, name: d.name.replace(/\s*\(\d+\)\s*$/, ''), d };
    });
  }
  if (game === 'yugioh') {
    if (!setName) return [];
    const l = YGO_LANGS.includes(lang) ? `&language=${lang}` : '';
    let res = await getYgoJson(`${YGO}/cardinfo.php?cardset=${encodeURIComponent(setName)}${l}`);
    let actualLang = l ? lang : '';
    if (!res?.data?.length && l) { res = await getYgoJson(`${YGO}/cardinfo.php?cardset=${encodeURIComponent(setName)}`); actualLang = ''; }
    const best = new Map();
    for (const card of res?.data || []) {
      const prints = ygoPrintsOf(card, null, setName);
      for (const p of prints) {
        if (!best.has(p.set_code)) best.set(p.set_code, { card, p, rarities: prints.filter((x) => x.set_code === p.set_code).map((x) => x.set_rarity) });
      }
    }
    return [...best.values()].map(({ card, p, rarities }) => {
      const d = ygoDetail(card, p, actualLang, { rarities, mainRarity: p.set_rarity });
      return { num: p.set_code, name: d.name, d };
    });
  }
  return [];
}

// ---------- Gemeinsam

// Felder, die in der Sammlung gespeichert werden (One Piece und Yu-Gi-Oh!)
export function cardFields(d) {
  return {
    game: d.game,
    tcgId: d.id,
    ygoId: d.ygoId || null,
    cmId: d.cmId || null,
    cmExp: d.cmExp || '',
    code: d.code || '',
    lang: d.lang || 'en',
    name: d.name || '',
    nameEn: d.nameEn || '',
    localId: d.printedCode || d.code || '',
    setId: d.setId || '',
    setName: d.setName || '',
    setTotal: 0,
    rarity: d.rarity || '',
    image: d.image || '',
    imageSmall: d.imageSmall || '',
    variants: {},
    variant: 'normal',
    pricing: null,
    variantsDetailed: [],
    priceData: d.price || null,
  };
}

export async function freshPrice(card, opts = {}) {
  if (card.game === 'onepiece') return freshOnePiece(card, opts);
  if (card.game === 'yugioh') return freshYugioh(card, opts);
  return null;
}

export function cardmarketProductId(card) {
  const id = Number(card?.cmId || card?.price?.productId || card?.priceData?.productId);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export const cardmarketSearch = (game, name) => {
  const g = GAMES.find((x) => x.id === game) || GAMES[0];
  return `https://www.cardmarket.com/de/${g.cardmarket}/Products/Search?searchString=${encodeURIComponent(name || '')}`;
};

export const cardmarketArtworkSearch = (card) => {
  const g = gameOf(card);
  const raw = card?.nameEn || card?.name || '';
  const q = g === 'onepiece' ? (raw.replace(/\s*\([^)]*\)/g, '').trim() || card?.code || raw) : raw;
  return cardmarketSearch(g, q);
};

export const cardmarketUrl = (card) => {
  const g = GAMES.find((x) => x.id === gameOf(card)) || GAMES[0];
  const id = cardmarketProductId(card);
  if (id) { const lang = cardmarketLangId(card); return `https://www.cardmarket.com/de/${g.cardmarket}/Products?idProduct=${id}${lang ? `&language=${lang}` : ''}`; }
  return cardmarketSearch(g.id, (g.id === 'onepiece' ? card?.code : '') || card?.nameEn || card?.name);
};
