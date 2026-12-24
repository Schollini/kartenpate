// Preisquelle TCGGraph: günstigste Cardmarket-Angebote je Sprache, Ausführung und Zustand.
// Eine Anfrage an die Quelle kostet immer gleich viel, egal wie viele Karten darin stehen. Deshalb wird gebündelt.
// Andere Quelle gewünscht? Nur diese Datei austauschen: Sie muss lookup(items, opts) anbieten.

const API = 'https://api.tcggraph.com/graphql';
const GAME = { pokemon: 'POKEMON', onepiece: 'ONE_PIECE', yugioh: 'YUGIOH' };
const LANG = { EN: 'en', DE: 'de', FR: 'fr', IT: 'it', ES: 'es', PT: 'pt', JA: 'ja', KO: 'ko', RU: 'ru', ZHS: 'zh-cn', ZHT: 'zh-tw' };
export const CONDS = ['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'];

const FULL = `fragment K on Card {
  id name
  printings { key externalIds { cardmarketId } }
  languagePrices { language finish truncated truncatedAbove nmCheapest conditions { condition low offers } updatedAt }
}`;
const LIGHT = 'id englishId printings { externalIds { cardmarketId } }';

// ---------- Kennungen: aus unserer Kartennummer die der Quelle machen

// Set-Kürzel, die in der Quelle anders heißen als bei TCGdex
const SETS = {
  'sv10.5b': 'zsv10pt5', 'sv10.5w': 'rsv10pt5', '30th': 'me55', '30th-c': 'me55c',
  'swsh10.5': 'pgo', 'swsh12.5': 'swsh12pt5', 'swsh12.5gg': 'swsh12pt5gg', cel25cc: 'cel25c',
  lc: 'base6', bog: 'bp', rc: 'bw11', exu: 'ex10', hgssp: 'hsp',
  'tk-ex-latia': 'tk1a', 'tk-ex-latio': 'tk1b', 'tk-ex-p': 'tk2a', 'tk-ex-m': 'tk2b',
};
// Hier zählen TCGdex und die Quelle die Karten verschieden durch: nur über Name und Cardmarket-Nummer suchen
const OTHER_NUMBERS = new Set(['30th-c', 'cel25cc']);

export function setCode(set) {
  const s = String(set).toLowerCase();
  if (SETS[s]) return SETS[s];
  const mc = s.match(/^20(\d\d)(bw|xy|sm|swsh|sv)$/); // McDonald’s
  if (mc) return `mcd${mc[1]}`;
  const m = s.match(/^(sv|me)0*(\d+)(\.5)?(.*)$/);
  return m ? `${m[1]}${m[2]}${m[3] ? 'pt5' : ''}${m[4]}` : s.replace(/\./g, '');
}
// „025“ → „25“, „TG05“ und „SWSH241“ bleiben
const plainNum = (n) => String(n || '').replace(/^0+(?=\d)/, '');
const setOf = (x) => x.id.slice(0, Math.max(0, x.id.lastIndexOf('-')));

function pokemonIds(x) {
  const set = setOf(x);
  const num = plainNum(x.id.slice(set.length + 1));
  if (!set || !num || OTHER_NUMBERS.has(set)) return [];
  // Sets aus Asien tragen bei TCGdex Großbuchstaben (SV2a) und sind in der Quelle eigene Karten
  if (/^[A-Z]/.test(set)) return [`pkm_ja_${set.toLowerCase()}_${num}`];
  // „H01“ heißt dort „H1“, „BW04“ manchmal „BW004“
  const m = num.match(/^([A-Z]+)0*(\d+)$/);
  const nums = m ? [num, `${m[1]}${m[2]}`, `${m[1]}${m[2].padStart(3, '0')}`] : [num];
  return [...new Set(nums)].map((n) => `pkm_${setCode(set)}_${n}`);
}
const slug = (s) => String(s || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

// Erste Runde: die wahrscheinlichste Kennung. Zweite Runde (One Piece): die anderen Ausgaben derselben Nummer.
export function idGuesses(x, round = 1) {
  if (x.g === 'pokemon') return round === 1 ? pokemonIds(x) : [];
  if (x.g === 'onepiece') {
    const own = slug(x.id || x.n);
    if (!own) return [];
    if (round === 1) return [`op_${own}`];
    const base = own.replace(/_p\d+$/, '');
    return ['', ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => `_p${i}`)].map((p) => `op_${base}${p}`).filter((id) => id !== `op_${own}`);
  }
  if (x.g === 'yugioh' && round === 1) {
    // Deutscher Code (LOB-DE001, LOB-G001) steht in der Quelle unter dem englischen (LOB-EN001 oder LOB-001)
    const m = String(x.n || '').toUpperCase().match(/^([A-Z0-9]+)-([A-Z]{0,2})(\d+)$/);
    if (!m) return [];
    return [...new Set([`${m[1]}-EN${m[3]}`, `${m[1]}-${m[3]}`, `${m[1]}-${m[2]}${m[3]}`])].map((s) => `ygo_${slug(s)}`);
  }
  return [];
}

// ---------- Antwort der Quelle in unser Format

const cmOf = (p) => Number(p?.externalIds?.cardmarketId) || 0;
const knowsCm = (card, cm) => !!cm && (card?.printings || []).some((p) => cmOf(p) === cm);
const DAY = 86400000;
const euro = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0);
const least = (list) => { const v = list.filter((x) => x > 0); return v.length ? Math.min(...v) : 0; };

// Eine Zeile: [Preis je Zustand], [Anzahl je Zustand], Obergrenze, Stand
// Obergrenze: Die Quelle hat nur die günstigsten Angebote gelesen. Fehlt ein Zustand, kostet er mehr als das.
function toRow(r) {
  const price = CONDS.map(() => 0);
  const count = CONDS.map(() => 0);
  for (const c of r.conditions || []) {
    const i = CONDS.indexOf(c.condition);
    if (i < 0) continue;
    price[i] = euro(c.low);
    count[i] = Math.max(0, Math.round(Number(c.offers) || 0));
  }
  // Near Mint liegt über der gelesenen Grenze: Die Quelle nennt die günstigsten trotzdem
  if (!price[0] && !price[1] && euro(r.nmCheapest?.[0])) { price[1] = euro(r.nmCheapest[0]); count[1] = r.nmCheapest.length; }
  return [price, count, r.truncated ? euro(r.truncatedAbove) : 0, String(r.updatedAt || '')];
}
// Mehrere Ausführungen auf derselben Cardmarket-Seite (z. B. Unlimited und 1. Auflage): Das günstigste Angebot zählt.
// Deutlich ältere Zeilen sind Reste eines früheren Abgleichs und fallen weg.
function mergeRows(rows) {
  const age = (r) => Date.parse(r[3]) || 0;
  const newest = Math.max(...rows.map(age));
  const live = rows.filter((r) => newest - age(r) <= 10 * DAY);
  return [
    CONDS.map((_, i) => least(live.map((r) => r[0][i]))),
    CONDS.map((_, i) => live.reduce((n, r) => n + r[1][i], 0)),
    least(live.map((r) => r[2])),
    live.map((r) => r[3]).sort()[0],
  ];
}

// Karte der Quelle → { id, cm, both, l: { de: [Zeile normal, Zeile Reverse], … } }
// both: Es gibt sie normal und als Reverse Holo auf derselben Cardmarket-Seite
export function toOffers(card, cm) {
  const printings = card.printings || [];
  // Unsere Cardmarket-Nummer, sonst die der einfachen Ausführung
  const id = knowsCm(card, cm) ? cm : cmOf(printings.find((p) => cmOf(p)));
  const keys = new Set(printings.filter((p) => cmOf(p) === id).map((p) => p.key));
  // Nur Zeilen dieser Ausführungen: Unter einem früheren Namen stehen manchmal noch alte Doppelzeilen
  const all = card.languagePrices || [];
  const own = all.filter((r) => keys.has(r.finish));
  const rows = own.length ? own : all;
  const isRev = (finish) => finish === 'reverse-holo';
  const finishes = [...keys, ...rows.map((r) => r.finish)];
  const l = {};
  for (const lang of new Set(rows.map((r) => r.language))) {
    if (!LANG[lang]) continue;
    l[LANG[lang]] = [false, true].map((rev) => {
      const list = rows.filter((r) => r.language === lang && isRev(r.finish) === rev).map(toRow);
      return list.length ? mergeRows(list) : null;
    });
  }
  return { id: card.id, cm: id, both: finishes.some(isRev) && finishes.some((f) => !isRev(f)), l };
}

// ---------- Abfrage

export class SourceError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
async function run(query, variables, { key, api = API, fetcher = fetch }) {
  const res = await fetcher(api, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(12000),
  });
  const d = await res.json().catch(() => null);
  if (!res.ok || !d?.data) throw new SourceError(res.status, String(d?.error?.code || d?.errors?.[0]?.message || 'keine Antwort').slice(0, 200));
  return d.data;
}

// Viele Karten über ihre Kennung, alles in einer Anfrage. Gibt eine Map Kennung → Karte zurück.
async function byIds(ids, opts) {
  const list = [...new Set(ids)];
  const head = list.map((_, i) => `$i${i}: ID!`).join(', ');
  const body = list.map((_, i) => `a${i}: card(id: $i${i}) { ...K }`).join('\n');
  const data = await run(`query A(${head}) {\n${body}\n}\n${FULL}`, Object.fromEntries(list.map((id, i) => [`i${i}`, id])), opts);
  return new Map(list.map((id, i) => [id, data[`a${i}`]]).filter(([, c]) => c));
}

// Suche nach Name und Nummer, wenn die Kennung nicht zu erraten war
export function searchFilter(x) {
  const game = GAME[x.g];
  if (x.g === 'onepiece') return x.n ? { game, collectorNumber: x.n.replace(/_p\d+$/i, '') } : null;
  if (!x.name) return null;
  if (x.g === 'yugioh') return { game, name: x.name };
  // Der Name darf auch der gedruckte sein („Glurak“), deshalb in allen Sprachen suchen
  if (OTHER_NUMBERS.has(setOf(x))) return { game, name: x.name, set: setCode(setOf(x)), allLanguages: true };
  return x.n ? { game, name: x.name, collectorNumber: plainNum(x.n), allLanguages: true } : null;
}
async function search(list, opts) {
  const head = list.map((_, i) => `$f${i}: CardFilter`).join(', ');
  const body = list.map((_, i) => `s${i}: cards(filter: $f${i}, limit: 100) { nodes { ${LIGHT} } }`).join('\n');
  const data = await run(`query S(${head}) {\n${body}\n}`, Object.fromEntries(list.map((x, i) => [`f${i}`, searchFilter(x)])), opts);
  return list.map((_, i) => data[`s${i}`]?.nodes || []);
}

// Englischer Name aus der Kartendatenbank. Passen Set und Nummer, aber die Cardmarket-Nummer nicht,
// muss wenigstens der Name stimmen, sonst wäre es womöglich der Preis einer anderen Karte.
async function englishName(x, { fetcher = fetch }) {
  try {
    const res = await fetcher(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(x.id)}`, { signal: AbortSignal.timeout(5000) });
    return res.ok ? String((await res.json())?.name || '') : '';
  } catch { return ''; }
}
const plainName = (s) => String(s).toLowerCase().replace(/star|lv\.?x|★|δ/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');

// items: [{ cm, g, id, n, name, l }]. Gibt je Karte das Ergebnis von toOffers zurück, null = in der Quelle nicht gefunden,
// undefined = nicht gefragt. spend() wird vor jeder Anfrage gerufen und sagt, ob sie noch ins Tageslimit passt.
// Fällt die Quelle mittendrin aus, bleibt das schon Gefundene erhalten (onError bekommt den Grund).
export async function lookup(items, { spend = async () => true, onError = () => {}, ...opts }) {
  const out = items.map(() => undefined);
  try { await fill(items, out, spend, opts); } catch (ex) { onError(ex); }
  return out;
}
async function fill(items, out, spend, opts) {
  const open = () => items.map((_, i) => i).filter((i) => out[i] === undefined);
  const near = new Map(); // gleiches Set und gleiche Nummer, aber andere Cardmarket-Nummer

  for (const round of [1, 2]) {
    const todo = open().map((i) => [i, idGuesses(items[i], round)]).filter(([, ids]) => ids.length);
    if (!todo.length) continue;
    if (!await spend()) return;
    const found = await byIds(todo.flatMap(([, ids]) => ids), opts);
    for (const [i, ids] of todo) {
      const { cm, g } = items[i];
      const hits = ids.map((id) => found.get(id)).filter(Boolean);
      const hit = hits.find((c) => knowsCm(c, cm));
      if (hit) out[i] = toOffers(hit, cm);
      else if (g === 'pokemon' && hits.length === 1) near.set(i, hits[0]);
    }
  }

  const rest = open().filter((i) => items[i].cm && searchFilter(items[i]));
  if (rest.length) {
    if (!await spend()) return;
    const res = await search(rest.map((i) => items[i]), opts);
    // Übersetzte Ausgaben verweisen auf die englische, dort stehen die Angebote aller Sprachen
    const picks = rest.map((i, k) => {
      const same = res[k].filter((c) => knowsCm(c, items[i].cm)).flatMap((c) => [c.englishId, c.id]);
      return [i, [...new Set(same.filter(Boolean))].slice(0, 3)];
    }).filter(([, ids]) => ids.length);
    if (picks.length) {
      if (!await spend()) return;
      const found = await byIds(picks.flatMap(([, ids]) => ids), opts);
      for (const [i, ids] of picks) {
        const hits = ids.map((id) => found.get(id)).filter((c) => knowsCm(c, items[i].cm));
        const hit = hits.find((c) => c.languagePrices?.length) || hits[0];
        if (hit) out[i] = toOffers(hit, items[i].cm);
      }
    }
  }
  await Promise.all(open().map(async (i) => {
    const card = near.get(i);
    const name = card && plainName(await englishName(items[i], opts));
    out[i] = name && name === plainName(card.name) ? toOffers(card, items[i].cm) : null;
  }));
}
