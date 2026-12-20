// One Piece und Yu-Gi-Oh!: Kartendaten und Bilder über optcgapi.com / YGOPRODeck,
// Marktpreise in Euro aus dem täglichen Cardmarket-Abgleich (js/cm-prices.js),
// mit TCGplayer/YGOPRODeck als Fallback. Pokémon läuft über tcg.js (TCGdex, Cardmarket).
import * as CM from './cm-prices.js';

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

function opDetail(x) {
  const code = x.card_set_id || '';
  const value = num(x.market_price) ?? num(x.inventory_price);
  return {
    game: 'onepiece',
    id: x.card_image_id || code,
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

async function opVersions(code) {
  const kind = code.startsWith('ST') ? ['decks'] : code.startsWith('P-') ? ['promos'] : ['sets', 'decks', 'promos'];
  for (const k of kind) {
    const list = await getJson(`${OP}/${k}/card/${encodeURIComponent(code)}/`);
    if (Array.isArray(list) && list.length) return CM.enrichList(list.map(opDetail), { usdToEur });
  }
  return [];
}

export async function searchOnePiece(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const code = normOpCode(q);
  if (code) return opVersions(code);
  const out = [];
  for (const k of ['sets', 'decks', 'promos']) {
    const list = await getJson(`${OP}/${k}/filtered/?card_name=${encodeURIComponent(q)}`).catch(() => null);
    if (Array.isArray(list)) out.push(...list.map(opDetail));
    if (out.length > 60) break;
  }
  return CM.enrichList(out.slice(0, 60), { usdToEur });
}

// Versionen zur erkannten Karte. Klar ist es nur, wenn es genau eine gibt (sonst normal/Parallel wählen).
export async function findOnePiece(ai) {
  const code = normOpCode(ai.cardCode || ai.number);
  let list = code ? await opVersions(code) : [];
  const byCode = list.length > 0;
  if (!list.length && ai.name) list = await searchOnePiece(ai.name);
  if (!list.length) return { best: null, candidates: [] };
  // Die Versionen unterscheiden sich im Preis teils um das Hundertfache (normal, Reprint, Parallel,
  // Manga, SP): deshalb immer auswählen lassen. Passend zum Hinweis der KI zuerst normal oder zuerst Alt-Art.
  const alt = (d) => /parallel|alternate|manga|\bsp\b|gold|wanted/i.test(d.name);
  list.sort((a, b) => (ai.altArt ? alt(b) - alt(a) : alt(a) - alt(b)));
  // Sicher nur, wenn die Kartennummer gelesen wurde und es genau eine Version gibt
  return { best: list.length === 1 ? list[0] : null, candidates: list, sure: byCode && list.length === 1 };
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
  const list = await opVersions(card.code || card.localId);
  const same = list.find((d) => d.id === card.tcgId) || list.find((d) => d.name === card.name);
  if (same?.price) return { price: same.price, cmId: same.cmId || null, cmExp: same.cmExp || '' };
  return CM.freshCard(card, { fresh: true, force, usdToEur });
}

// ---------- Yu-Gi-Oh!

const YGO = 'https://db.ygoprodeck.com/api/v7';
const YGO_LANGS = ['de', 'fr', 'it', 'pt'];

// „LOB-DE001“ → „LOB-EN001“ (die Datenbank kennt nur die englischen Codes)
export function normYgoCode(v) {
  const t = String(v || '').toUpperCase().replace(/\s+/g, '');
  const m = t.match(/^([A-Z0-9]{2,5})-([A-Z]{0,2})(\d{2,3})$/);
  if (!m) return '';
  return `${m[1]}-EN${m[3].padStart(3, '0')}`;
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

export async function findYugioh(ai) {
  const lang = YGO_LANGS.includes(ai.language) ? ai.language : '';
  const code = normYgoCode(ai.cardCode || ai.number);
  if (code) {
    const list = await ygoByCodeAll(code, lang);
    // Den aufgedruckten Code behalten (z. B. LOB-DE001), abgefragt wird mit dem englischen
    for (const d of list) d.printedCode = String(ai.cardCode || '').toUpperCase();
    // Gibt es den Code in mehreren Seltenheiten (z. B. Ultra und Ultimate Rare), fragt die App nach
    if (list.length === 1) return { best: list[0], candidates: list, sure: true };
    if (list.length > 1) return { best: null, candidates: list, sure: false, rarityChoice: true };
  }
  const list = await searchYugioh(ai.name, lang);
  if (!list.length && ai.nameEn) list.push(...await searchYugioh(ai.nameEn));
  const exact = list.filter((d) => d.name.toLowerCase() === ai.name.toLowerCase() || d.name.toLowerCase() === (ai.nameEn || '').toLowerCase());
  // Ohne Set-Code nie sicher: Der Name allein sagt nicht, welche Ausgabe (und welcher Preis) es ist.
  // Ein einzelner Treffer der unscharfen Namenssuche zählt nur, wenn der Name genau passt.
  return { best: exact.length === 1 ? exact[0] : null, candidates: [...exact, ...list.filter((d) => !exact.includes(d))].slice(0, 24), sure: false };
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
  if (id) return `https://www.cardmarket.com/de/${g.cardmarket}/Products?idProduct=${id}`;
  return cardmarketSearch(g.id, (g.id === 'onepiece' ? card?.code : '') || card?.nameEn || card?.name);
};
