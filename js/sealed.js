// Sealed-Produkte (Booster, Displays, Elite-Trainer-Boxen, Tins, Decks …) für alle drei Spiele.
// Der Katalog mit Euro-Preisen kommt einmal am Tag von Cardmarket, abgeglichen von einer GitHub Action
// (tools/sealed.mjs) und neben der App als data/sealed-<spiel>.json abgelegt.

export const TYPES = [
  ['booster', 'Booster'],
  ['display', 'Display'],
  ['etb', 'Elite-Trainer-Box'],
  ['tin', 'Tin'],
  ['blister', 'Blister'],
  ['box', 'Kollektion / Box'],
  ['deck', 'Deck'],
  ['special', 'Special Edition'],
  ['other', 'Sonstiges'],
];
export const typeName = (t) => TYPES.find(([k]) => k === t)?.[1] || 'Sealed';

// Zustand eines versiegelten Produkts
export const CONDITIONS = [
  ['sealed', 'Versiegelt', 'Originalverpackt, Folie unbeschädigt'],
  ['damaged', 'Folie beschädigt', 'Noch zu, aber Folie oder Verpackung hat Schäden'],
  ['open', 'Geöffnet', 'Nicht mehr versiegelt'],
];
export const conditionName = (k) => CONDITIONS.find(([c]) => c === k)?.[1] || '';

const catalogs = new Map(); // game → { items, updated, at }

// Katalog laden; fresh: ohne Browser-Zwischenspeicher (für das tägliche Aktualisieren)
export async function catalog(game, { fresh = false } = {}) {
  const hit = catalogs.get(game);
  if (hit && !fresh) return hit;
  const res = await fetch(`data/sealed-${game}.json`, { cache: fresh ? 'no-cache' : 'default' });
  if (!res.ok) throw new Error('Der Sealed-Katalog ist gerade nicht erreichbar. Versuch es später noch einmal.');
  const data = await res.json();
  const out = { items: data.items || [], updated: data.updated || '', cardmarket: data.cardmarket || '' };
  catalogs.set(game, out);
  return out;
}

const plain = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set(['the', 'and', 'of', 'pokemon', 'tcg', 'card', 'game', 'yugioh', 'yu', 'gi', 'oh', 'one', 'piece']);
const tokens = (s) => plain(s).split(' ').filter((w) => w && !STOP.has(w));

// Deutsche Bezeichnungen, die auf Cardmarket englisch heißen
const SYNONYMS = [
  [/top[ -]?trainer[ -]?box/gi, 'elite trainer box'],
  [/\bdisplay\b/gi, 'booster box display'],
  [/\bthemendeck\b/gi, 'theme deck'],
  [/\bstrukturdeck\b/gi, 'structure deck'],
  [/\bkollektion\b/gi, 'collection'],
  [/\bsammelbox\b/gi, 'collection box'],
  [/karmesin (und|&) purpur/gi, 'scarlet violet'],
  [/schwert (und|&) schild/gi, 'sword shield'],
];
const english = (s) => SYNONYMS.reduce((t, [re, to]) => t.replace(re, to), String(s || ''));

// Wie gut passt ein Katalog-Eintrag zu einem Suchtext? 0 … 1
function score(item, words) {
  if (!words.length) return 0;
  const have = new Set(tokens(item.n));
  let hit = 0;
  for (const w of words) {
    if (have.has(w)) hit += 1;
    else if ([...have].some((h) => h.startsWith(w) || (w.length >= 5 && h.includes(w)))) hit += 0.7;
  }
  const cover = hit / words.length; // wie viel vom Suchtext steckt im Namen
  const extra = Math.max(0, have.size - words.length) / Math.max(have.size, 1); // was der Name zusätzlich hat
  return cover - extra * 0.15;
}

// Suche nach Name (deutsch oder englisch), optional nur eine Art
export async function search(game, q, { type = '' } = {}) {
  const { items } = await catalog(game);
  const words = tokens(english(q));
  const list = items.filter((x) => !type || x.t === type);
  if (!words.length) return list.slice(0, 40);
  return list.map((x) => ({ x, s: score(x, words) }))
    .filter((r) => r.s >= 0.6)
    .sort((a, b) => b.s - a.s || (b.x.p || 0) - (a.x.p || 0) || b.x.i - a.x.i)
    .slice(0, 40)
    .map((r) => r.x);
}

// Ergebnis der Foto-Erkennung im Katalog suchen. Liefert Treffer, beste zuerst.
export async function matchAi(ai) {
  const { items } = await catalog(ai.game || 'pokemon');
  const queries = [ai.nameEn, ai.name, [ai.setName, typeName(ai.type)].filter(Boolean).join(' ')]
    .filter(Boolean).map((q) => tokens(english(q)));
  if (!queries.length) return [];
  const scored = items.map((x) => {
    let s = Math.max(...queries.map((w) => score(x, w)));
    if (ai.type && x.t === ai.type) s += 0.15;
    if (ai.setName && tokens(ai.setName).every((w) => tokens(x.n).includes(w))) s += 0.1;
    return { x, s };
  }).filter((r) => r.s >= 0.5).sort((a, b) => b.s - a.s || b.x.i - a.x.i);
  return scored.slice(0, 12).map((r) => r.x);
}

// Preis eines Katalog-Eintrags im Format der App (wie bei Karten: value, currency, Durchschnitte)
export function priceOf(x) {
  const value = x?.p || x?.a30 || x?.a7 || x?.a || x?.l;
  if (!value) return null;
  return { value, currency: 'EUR', source: 'cardmarket', trend: x.p, avg: x.a, low: x.l, avg1: x.a1, avg7: x.a7, avg30: x.a30 };
}

// Bilder von TCGplayer, wo zugeordnet
export const imageOf = (x, size = 'low') => (x?.g ? `https://tcgplayer-cdn.tcgplayer.com/product/${x.g}_${size === 'high' ? 'in_1000x1000' : '200w'}.jpg` : '');

// Aktuellen Preis für ein gespeichertes Produkt (frisch geladener Katalog)
export async function freshPrice(item) {
  if (!item?.cmId) return null;
  const { items } = await catalog(item.game, { fresh: true });
  const x = items.find((y) => y.i === item.cmId);
  return x ? { price: priceOf(x), image: imageOf(x), imageLarge: imageOf(x, 'high') } : null;
}

// Neues Sammelobjekt aus einem Katalog-Eintrag (oder ohne, dann nur mit Namen)
export function fromCatalog(x, game, extra = {}) {
  return {
    kind: 'sealed',
    game,
    name: x?.n || extra.name || 'Sealed-Produkt',
    sealedType: x?.t || extra.sealedType || 'other',
    cmId: x?.i || null,
    expansionId: x?.x || null,
    image: imageOf(x, 'high'),
    imageSmall: imageOf(x),
    priceData: priceOf(x),
    condition: 'sealed',
    qty: 1,
    ...extra,
  };
}

export const cardmarketUrl = (item) => {
  const path = { pokemon: 'Pokemon', onepiece: 'OnePiece', yugioh: 'YuGiOh' }[item.game] || 'Pokemon';
  return `https://www.cardmarket.com/de/${path}/Products/Search?searchString=${encodeURIComponent(item.name || '')}`;
};
