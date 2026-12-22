// Sealed-Produkte (Booster, Displays, Elite-Trainer-Boxen, Tins, Decks …) für alle drei Spiele.
// Der Katalog mit Euro-Preisen kommt einmal am Tag von Cardmarket, abgeglichen von einer GitHub Action
// (tools/sealed.mjs) und neben der App als data/sealed-<spiel>.json abgelegt.

import { loadOnePiece } from './cm-prices.js';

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

const catalogs = new Map(); // game → { items, updated, at, fresh }
const inflight = new Map(); // key → Promise
const FRESH_TTL = 60000;

// Katalog laden; fresh: ohne Browser-Zwischenspeicher (für das tägliche Aktualisieren), force: 60s-Cache umgehen
export async function catalog(game, { fresh = false, force = false } = {}) {
  const hit = catalogs.get(game);
  if (!force && hit && (!fresh || (hit.fresh && Date.now() - hit.at < FRESH_TTL))) return hit;
  const key = `${game}:${fresh ? 1 : 0}`;
  if (!force && inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    const res = await fetch(`data/sealed-${game}.json`, { cache: fresh || force ? 'no-cache' : 'default' });
    if (!res.ok) throw new Error('Der Sealed-Katalog ist gerade nicht erreichbar. Versuch es später noch einmal.');
    const data = await res.json();
    const out = { items: data.items || [], updated: data.updated || '', cardmarket: data.cardmarket || '', at: Date.now(), fresh: Boolean(fresh || force) };
    catalogs.set(game, out);
    return out;
  })().finally(() => {
    if (inflight.get(key) === p) inflight.delete(key);
  });
  if (!force) inflight.set(key, p);
  return p;
}

const plain = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set(['the', 'and', 'of', 'pokemon', 'tcg', 'card', 'game', 'yugioh', 'yu', 'gi', 'oh', 'one', 'piece']);
const tokens = (s) => plain(s).split(' ').filter((w) => w && !STOP.has(w));

// Deutsche Bezeichnungen, die auf Cardmarket englisch heißen
const SYNONYMS = [
  [/top[ -]?trainer[ -]?box/gi, 'elite trainer box'],
  [/\b(booster[ -]?)?display([ -]?box)?\b/gi, 'booster box'],
  [/\bthemendeck\b/gi, 'theme deck'],
  [/\bstrukturdeck\b/gi, 'structure deck'],
  [/\bstartdeck\b/gi, 'starter deck'],
  [/\bstarterdeck\b/gi, 'starter deck'],
  [/\bbooster[ -]?pack(ung|chen)?s?\b/gi, 'booster'],
  [/\bkollektion\b/gi, 'collection'],
  [/\bsammelbox\b/gi, 'collection box'],
  [/karmesin (und|&) purpur/gi, 'scarlet violet'],
  [/schwert (und|&) schild/gi, 'sword shield'],
  // Deutsche Namen der Erweiterungen → englische Namen auf Cardmarket
  ...[
    ['mega[ -]entwicklung', 'mega evolution'], ['schwarze blitze', 'black bolt'], ['wei(ß|ss)e flamme', 'white flare'],
    ['ewige rivalen', 'destined rivals'], ['reisegef(ä|a)hrten', 'journey together'], ['prismatische entwicklungen', 'prismatic evolutions'],
    ['st(ü|u)rmische funken', 'surging sparks'], ['stellarkrone', 'stellar crown'], ['nebel der sagen', 'shrouded fable'],
    ['maskerade im zwielicht', 'twilight masquerade'], ['gewalten der zeit', 'temporal forces'], ['paldeas schicksale', 'paldean fates'],
    ['paradoxrift', 'paradox rift'], ['obsidianflammen', 'obsidian flames'], ['entwicklungen in paldea', 'paldea evolved'],
    ['zenit der k(ö|o)nige', 'crown zenith'], ['silberne sturmwinde', 'silver tempest'], ['verlorener ursprung', 'lost origin'],
    ['astralglanz', 'astral radiance'], ['strahlende sterne', 'brilliant stars'], ['fusionsangriff', 'fusion strike'],
    ['drachenwandel', 'evolving skies'], ['kampfstile', 'battle styles'], ['gl(ä|a)nzendes schicksal', 'shining fates'],
    ['farbenschock', 'vivid voltage'], ['weg des champs', "champion's path"], ['flammende finsternis', 'darkness ablaze'],
    ['clash der rebellen', 'rebel clash'],
  ].map(([de, en]) => [new RegExp(de, 'gi'), en]),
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

// Serien-Namen vorne weglassen („Scarlet & Violet Prismatic Evolutions …“ heißt auf Cardmarket nur
// „Prismatic Evolutions …“), solange danach noch genug übrig bleibt
const SERIES = [['scarlet', 'violet'], ['sword', 'shield'], ['sun', 'moon'], ['black', 'white'], ['diamond', 'pearl'], ['heartgold', 'soulsilver']];
function withoutSeries(words) {
  for (const pair of SERIES) {
    if (words[0] === pair[0] && words[1] === pair[1] && words.length > 3) return words.slice(2);
  }
  return words;
}
const hasWord = (have, w) => have.has(w) || [...have].some((h) => h.startsWith(w) || (w.length >= 5 && h.includes(w)));

// ---------- Aufgedruckte Kennung (One Piece: „OP-09“, „ST-21“) → Erweiterungen auf Cardmarket
// Der Katalog nennt die Kennung nicht. Die Einzelkarten-Liste kennt aber zu jeder Kartennummer die
// Erweiterung: Die, in denen (fast) alle Karten einer Kennung stecken, sind die gesuchten. So passen auch
// neue Sets von selbst.
async function expansionsOf(ai) {
  if (ai.game !== 'onepiece') return new Set();
  const text = [ai.setCode, ai.name, ai.nameEn].filter(Boolean).join(' ').toUpperCase();
  const codes = [...text.matchAll(/\b(OP|EB|PRB|ST)[ -]?(\d{1,2})\b/g)].map((m) => `${m[1]}${m[2].padStart(2, '0')}`);
  if (!codes.length) return new Set();
  const data = await loadOnePiece().catch(() => null);
  const count = new Map();
  let total = 0;
  for (const [code, rows] of Object.entries(data?.byCode || {})) {
    if (code.split('-')[0] !== codes[0]) continue;
    total += 1;
    for (const e of new Set(rows.map((r) => r[1]))) count.set(e, (count.get(e) || 0) + 1);
  }
  return new Set([...count].filter(([, n]) => n >= total * 0.9).map(([e]) => e));
}

// Zusätze, die nicht zum Foto passen (andere Sprache, Versandkarton …), nach hinten
const ASIA = /\((non-english|asia region legal?|asia region lega|japanese|ocg|jp|chinese)\)/i;
function penalty(item, ai) {
  const read = `${ai.name || ''} ${ai.nameEn || ''}`;
  let p = 0;
  const asian = /^(ja|zh)$/.test(ai.language || '');
  if (ai.game !== 'pokemon' && ai.language) {
    if (/\(korean\)/i.test(item.n)) p += ai.language === 'ko' ? 0 : 0.3;
    else if (ASIA.test(item.n) !== asian) p += 0.2;
  }
  for (const re of [/\bcase\b/i, /\bsleeved\b/i, /\bpre-?errata\b/i, /\b(deck|card) pack\b/i, /\bbonus\b/i, /\b(release event|pre-?release|dash|tournament|winner)\b/i, /\bdemo\b/i]) {
    if (re.test(item.n) && !re.test(read)) p += 0.25;
  }
  return p;
}

// Vorauswahl für die KI: bis zu 40 Katalog-Einträge, unter denen das fotografierte Produkt sein sollte.
// Breit gefasst (Erweiterung, englischer und deutscher Name, Art), die KI sucht danach mit dem Foto aus.
export async function shortlist(ai, max = 40) {
  const [{ items }, exps] = await Promise.all([catalog(ai.game || 'pokemon'), expansionsOf(ai)]);
  const qEn = withoutSeries(tokens(english(ai.nameEn)));
  const qDe = withoutSeries(tokens(english(ai.name)));
  const set = withoutSeries(tokens(english(ai.setName)));
  const scored = items.map((x) => {
    const have = new Set(tokens(x.n));
    let s = Math.max(score(x, qEn), score(x, qDe) * 0.9);
    if (set.length) {
      const n = set.filter((w) => hasWord(have, w)).length;
      s += n === set.length ? 0.35 : n ? 0.1 * n / set.length : 0;
    }
    if (ai.type && x.t === ai.type) s += 0.15;
    if (exps.has(x.x)) s = Math.max(s, 0.6) + (ai.type && x.t === ai.type ? 0.8 : 0.6);
    return { x, s: s >= 0.3 ? Math.max(0.3, s - penalty(x, ai)) : s };
  }).filter((r) => r.s >= 0.3).sort((a, b) => b.s - a.s || b.x.i - a.x.i);
  const out = scored.slice(0, max).map((r) => r.x);
  // Dazu die neuesten Produkte derselben Art: Falls die Erweiterung nur auf Deutsch gelesen wurde
  // („Reisegefährten“), ist das gesuchte Produkt meist trotzdem dabei – die KI ordnet es dann zu.
  if (ai.type && ai.type !== 'other') {
    const seen = new Set(out.map((x) => x.i));
    out.push(...items.filter((x) => x.t === ai.type && !seen.has(x.i)).sort((a, b) => b.i - a.i).slice(0, 40));
  }
  return out;
}

// Ergebnis der Foto-Erkennung im Katalog suchen. Liefert Treffer, beste zuerst.
export async function matchAi(ai) {
  const [{ items }, exps] = await Promise.all([catalog(ai.game || 'pokemon'), expansionsOf(ai)]);
  const queries = [ai.nameEn, ai.name, [ai.setName, typeName(ai.type)].filter(Boolean).join(' ')]
    .filter(Boolean).map((q) => tokens(english(q)));
  if (!queries.length && !exps.size) return [];
  const scored = items.map((x) => {
    let s = Math.max(0, ...queries.map((w) => score(x, w)));
    if (ai.type && x.t === ai.type) s += 0.15;
    if (ai.setName && tokens(ai.setName).every((w) => tokens(x.n).includes(w))) s += 0.1;
    if (exps.has(x.x)) s = Math.max(s, 0.6) + (ai.type && x.t === ai.type ? 0.8 : 0.6);
    return { x, s: s >= 0.5 ? Math.max(0.5, s - penalty(x, ai)) : s };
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
export async function freshPrice(item, { force = false } = {}) {
  if (!item?.cmId) return null;
  const { items } = await catalog(item.game, { fresh: true, force });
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

export const cardmarketSearchUrl = (item) => {
  const path = { pokemon: 'Pokemon', onepiece: 'OnePiece', yugioh: 'YuGiOh' }[item?.game] || 'Pokemon';
  return `https://www.cardmarket.com/de/${path}/Products/Search?searchString=${encodeURIComponent(item?.name || '')}`;
};

export const cardmarketUrl = (item) => {
  const path = { pokemon: 'Pokemon', onepiece: 'OnePiece', yugioh: 'YuGiOh' }[item?.game] || 'Pokemon';
  const id = Number(item?.cmId);
  return Number.isSafeInteger(id) && id > 0
    ? `https://www.cardmarket.com/de/${path}/Products?idProduct=${id}`
    : cardmarketSearchUrl(item);
};
