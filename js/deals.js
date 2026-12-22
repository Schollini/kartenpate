// Schnäppchen-Alarm: auffällige Angebote über ALLE Karten auf Cardmarket.
// Die Daten kommen einmal am Tag aus dem GitHub-Abgleich (tools/deals.mjs → data/deals.json).
// Die App filtert nur noch nach den Einstellungen und baut den passend gefilterten Cardmarket-Link.
import { GAMES } from './games.js';

const KEY = 'karten.deals';
const DEFAULTS = { on: true, games: GAMES.map((g) => g.id), min: 15, level: 'normal', cond: '', lang: '' };

// Strenge: „ab“ höchstens so viel vom üblichen Preis und vom gestrigen „ab“
// Vierter Wert: Anteil am üblichen Preis, fünfter: Anteil am gestrigen „ab“, sechster: auch Karten, die nur länger günstig sind
export const LEVELS = [
  ['all', 'Alles Günstige', 'Auch Karten, die schon länger weit unter dem üblichen Preis stehen', 0.85, 0.95, true],
  ['wide', 'Breit', 'Ab 15 % unter dem üblichen Preis, schon bei kleinem Fall seit gestern', 0.85, 0.95, false],
  ['loose', 'Locker', 'Ab 25 % unter dem üblichen Preis', 0.75, 0.85, false],
  ['normal', 'Normal', 'Ab 35 % unter dem üblichen Preis, deutlich günstiger als gestern', 0.65, 0.75, false],
  ['strict', 'Nur Krasses', 'Mindestens halber Preis, viel günstiger als gestern', 0.5, 0.6, false],
];
export const STALE_SHARE = 0.6; // „länger günstig“: höchstens 60 % des üblichen Preises
export const MINS = [5, 15, 50, 100];

// Cardmarket-Skala, Nummern wie im Filter von Cardmarket (minCondition)
export const CONDS = [
  ['', 'Egal', ''],
  ['1', 'Mint', 'MT'],
  ['2', 'Near Mint', 'NM'],
  ['3', 'Excellent', 'EX'],
  ['4', 'Good', 'GD'],
  ['5', 'Light Played', 'LP'],
  ['6', 'Played', 'PL'],
];
// Sprachen in der Nummerierung von Cardmarket (language)
export const LANGS = [
  ['', 'Egal'],
  ['3', 'Deutsch'],
  ['1', 'Englisch'],
  ['7', 'Japanisch'],
  ['3,1', 'Deutsch + Englisch'],
  ['1,7', 'Englisch + Japanisch'],
  ['3,1,7', 'Deutsch + Englisch + Japanisch'],
  ['2', 'Französisch'],
  ['5', 'Italienisch'],
  ['4', 'Spanisch'],
];

export function getPrefs() {
  let p = {};
  try { p = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { p = {}; }
  const out = { ...DEFAULTS, ...p };
  if (!Array.isArray(out.games)) out.games = DEFAULTS.games;
  if (!MINS.includes(out.min)) out.min = DEFAULTS.min;
  if (!LEVELS.some(([k]) => k === out.level)) out.level = DEFAULTS.level;
  if (!CONDS.some(([k]) => k === out.cond)) out.cond = '';
  if (!LANGS.some(([k]) => k === out.lang)) out.lang = '';
  return out;
}
export function setPrefs(patch) {
  const next = { ...getPrefs(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* voll */ }
  return next;
}

let cache = null;
let loading = null;
let loadedAt = 0;
const TTL = 30 * 60000;

// Lädt data/deals.json (still, ohne Fehlermeldung). onDone wird nach dem ersten Laden gerufen.
export function load({ force = false } = {}) {
  if (!force && cache && Date.now() - loadedAt < TTL) return Promise.resolve(cache);
  if (loading) return loading;
  loading = fetch('data/deals.json', { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (d && Array.isArray(d.deals)) { cache = d; loadedAt = Date.now(); }
      return cache;
    })
    .catch(() => cache)
    .finally(() => { loading = null; });
  return loading;
}
export const loaded = () => cache;

const toDeal = (r) => ({
  game: r[0], id: r[1], name: r[2], exp: r[3], low: r[4], before: r[5], usual: r[6], sold: r[7],
  fresh: r[8] !== 0, // false = nur länger günstig, nicht seit gestern gefallen
  off: 1 - r[4] / r[6],
});

// Treffer passend zu den Einstellungen, größte Ersparnis zuerst
export function matches(p = getPrefs(), data = cache) {
  if (!data?.deals) return [];
  const lv = LEVELS.find(([k]) => k === p.level) || LEVELS[1];
  return data.deals.map(toDeal)
    .filter((d) => p.games.includes(d.game) && d.usual >= p.min
      && (d.fresh ? d.low <= lv[3] * d.usual && d.low <= lv[4] * d.before : lv[5] && d.low <= STALE_SHARE * d.usual))
    .sort((a, b) => (b.usual - b.low) - (a.usual - a.low));
}

// Wie viele Treffer hätte jede Strenge mit den übrigen Einstellungen? (für die Auswahl)
export function countsByLevel(p = getPrefs(), data = cache) {
  const out = {};
  for (const [k] of LEVELS) out[k] = matches({ ...p, level: k }, data).length;
  return out;
}

// Direkter Cardmarket-Link, gleich gefiltert auf Mindestzustand und Sprache
export function cardmarketUrl(d, p = getPrefs()) {
  const g = GAMES.find((x) => x.id === d.game) || GAMES[0];
  const q = new URLSearchParams({ idProduct: String(d.id) });
  if (p.lang) q.set('language', p.lang);
  if (p.cond) q.set('minCondition', p.cond);
  return `https://www.cardmarket.com/de/${g.cardmarket}/Products?${q}`;
}

export const condName = (k) => CONDS.find(([c]) => c === k)?.[1] || 'Egal';
export const langName = (k) => LANGS.find(([c]) => c === k)?.[1] || 'Egal';
export const levelName = (k) => (LEVELS.find(([c]) => c === k) || LEVELS[1])[1];
