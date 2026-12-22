// Schnäppchen-Alarm: findet einmal am Tag über ALLE Einzelkarten (Pokémon, One Piece, Yu-Gi-Oh!)
// die auffälligen Angebote auf Cardmarket. Läuft in .github/workflows/sealed.yml VOR tools/singles.mjs.
//
// Idee: Ein günstiger „ab“-Preis allein ist meist Lärm (beschädigte oder anderssprachige Karten,
// die seit Wochen so drinstehen). Auffällig ist eine Karte erst, wenn ihr günstigstes Angebot
// SEIT GESTERN deutlich gefallen ist, weit unter dem üblichen Preis liegt und dieser übliche Preis
// stabil ist. Gespeichert wird die lockerste Stufe; Mindestwert und Strenge filtert die App.
//
// Gestern: aus .deals-state/lows.json (über den GitHub-Cache von Lauf zu Lauf gerettet).
// Fehlt der Stand, nimmt das Skript für One Piece und Yu-Gi-Oh! die noch nicht erneuerten
// data/singles-onepiece.json und data/ygo/*.json, für Pokémon gibt es dann erst morgen Treffer.
//
// Ergebnis: data/deals.json
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { getJson, buildExps, round } from './singles.mjs';

const CM = 'https://downloads.s3.cardmarket.com/productCatalog';
const STATE = '.deals-state/lows.json';
const GAMES = [
  { id: 'pokemon', cm: 6 },
  { id: 'onepiece', cm: 18 },
  { id: 'yugioh', cm: 3 },
];

// Lockerste Stufe (die App kann nur strenger filtern)
const MIN_REF = 5; // üblicher Preis mindestens 5 €
const RULES = 2; // Version der Regeln; steigt sie, wird die Liste auch bei unveränderter Preisliste neu berechnet
const MAX_SHARE = 0.85; // „ab“ höchstens 85 % des üblichen Preises
const MIN_SHARE = 0.25; // darunter ist es fast immer ein Fehl- oder Schrott-Angebot
const MAX_DROP = 0.95; // „ab“ höchstens 95 % des gestrigen „ab“ (die App filtert strenger)
// Zusätzlich „länger günstig“: weit unter dem üblichen Preis, auch ohne Fall seit gestern.
// Dafür höherer Mindestwert, damit nicht Tausende Schrott-Angebote die Liste fluten.
const STALE_MIN_REF = 15;
const STALE_MAX_SHARE = 0.6;
const STALE_MIN_SHARE = 0.3;
const MAX_FRESH = 600;
const MAX_STALE = 300;

const median3 = (a, b, c) => [a, b, c].sort((x, y) => x - y)[1];

async function readJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return null; }
}

// Gestriger „ab“-Preis je Produkt aus den Dateien des letzten Abgleichs (nur One Piece / Yu-Gi-Oh!)
async function lowsFromSingles(game) {
  const out = {};
  const add = (lists) => { for (const list of Object.values(lists || {})) for (const r of list) if (r[3]) out[r[0]] = r[3]; };
  if (game === 'onepiece') {
    const d = await readJson('data/singles-onepiece.json');
    if (!d) return null;
    add(d.byCode); add(d.byName);
    return { createdAt: d.cardmarket || '', lows: out };
  }
  if (game === 'yugioh') {
    const meta = await readJson('data/ygo/meta.json');
    if (!meta) return null;
    let files = [];
    try { files = await readdir('data/ygo'); } catch { return null; }
    for (const f of files) if (f.endsWith('.json') && f !== 'meta.json') add(await readJson(`data/ygo/${f}`));
    return { createdAt: meta.cardmarket || '', lows: out };
  }
  return null;
}

async function scanGame(game, prevState, prevDeals, oldRules) {
  const [catalog, guide, nonsingles] = await Promise.all([
    getJson(`${CM}/productList/products_singles_${game.cm}.json`),
    getJson(`${CM}/priceGuide/price_guide_${game.cm}.json`),
    getJson(`${CM}/productList/products_nonsingles_${game.cm}.json`),
  ]);
  const createdAt = guide.createdAt || '';
  let prev = prevState?.[game.id];
  if (!prev?.lows || !Object.keys(prev.lows).length) prev = await lowsFromSingles(game.id);

  // Noch dieselbe Preisliste wie beim letzten Mal: nichts Neues, alte Treffer behalten
  const same = prev?.createdAt && prev.createdAt === createdAt;
  const rulesOld = oldRules < RULES;
  if (same && !rulesOld) {
    console.log(`${game.id}: Preisliste unverändert (${createdAt}), Treffer bleiben`);
    return { createdAt, lows: prev.lows, deals: prevDeals.filter((d) => d[0] === game.id), fresh: false };
  }
  // Gleiche Preisliste, aber neue Regeln: die „seit gestern“-Treffer bleiben (gestern ist nicht mehr bekannt),
  // die „länger günstig“-Treffer werden aus der Preisliste neu berechnet.
  const keepFresh = same ? prevDeals.filter((d) => d[0] === game.id && d[8] !== 0) : [];

  const exps = buildExps(nonsingles.products);
  const names = new Map((catalog.products || []).map((p) => [p.idProduct, p]));
  const lows = {};
  const deals = [];
  const stale = [];
  for (const g of guide.priceGuides || []) {
    const p = names.get(g.idProduct);
    if (!p) continue;
    const t = round(g.trend);
    const lo = round(g.low);
    const a7 = round(g.avg7);
    const a30 = round(g.avg30);
    if (!(t && lo && a7 && a30)) continue;
    const ref = median3(t, a7, a30);
    if (ref < MIN_REF) continue;
    lows[g.idProduct] = lo;
    // Üblicher Preis muss stabil sein (sonst eher Datenfehler oder echter Preissturz)
    if (t < 0.6 * a30 || t > 1.6 * a30 || a7 < 0.6 * a30 || a7 > 1.6 * a30) continue;
    const before = prev?.lows?.[g.idProduct];
    const row = (fresh) => [game.id, g.idProduct, String(p.name || ''), exps[p.idExpansion] || '', lo, before || lo, round(ref), round(g.avg1), fresh];
    if (!same && before && lo <= MAX_SHARE * ref && lo >= MIN_SHARE * ref && lo <= MAX_DROP * before) deals.push(row(1));
    else if (ref >= STALE_MIN_REF && lo <= STALE_MAX_SHARE * ref && lo >= STALE_MIN_SHARE * ref) stale.push(row(0));
  }
  stale.sort((a, b) => (b[6] - b[4]) - (a[6] - a[4]));
  deals.push(...keepFresh, ...stale.slice(0, MAX_STALE));
  console.log(`${game.id}: ${Object.keys(lows).length} Karten ab ${MIN_REF} €, ${deals.length} auffällig${prev ? '' : ' (kein Vortag, ab morgen Treffer)'}`);
  return { createdAt, lows, deals, fresh: true };
}

async function main() {
  await mkdir('data', { recursive: true });
  await mkdir('.deals-state', { recursive: true });
  const state = (await readJson(STATE)) || {};
  const old = (await readJson('data/deals.json')) || {};
  const prevDeals = Array.isArray(old.deals) ? old.deals : [];
  const nextState = {};
  const all = [];
  const dates = {};
  for (const game of GAMES) {
    try {
      const r = await scanGame(game, state, prevDeals, old.rules || 1);
      nextState[game.id] = { createdAt: r.createdAt, lows: r.lows };
      dates[game.id] = r.createdAt;
      all.push(...r.deals);
    } catch (ex) {
      // Ein Spiel kaputt: die anderen trotzdem liefern, alten Stand dieses Spiels behalten
      console.error(`${game.id}: ${ex.message}`);
      if (state[game.id]) nextState[game.id] = state[game.id];
      dates[game.id] = old.cardmarket?.[game.id] || '';
      all.push(...prevDeals.filter((d) => d[0] === game.id));
    }
  }
  // Größte Ersparnis zuerst (Euro), damit bei der Obergrenze die wichtigen bleiben
  all.sort((a, b) => (b[6] - b[4]) - (a[6] - a[4]));
  const out = {
    v: 1,
    rules: RULES,
    updated: new Date().toISOString(),
    cardmarket: dates,
    // Spalten: Spiel, Cardmarket-Produkt, Name, Erweiterung, ab heute, ab gestern, üblicher Preis, Verkaufsschnitt gestern,
    // 1 = seit gestern gefallen, 0 = nur länger günstig (ab gestern dann = ab heute)
    deals: [...all.filter((d) => d[8] !== 0).slice(0, MAX_FRESH), ...all.filter((d) => d[8] === 0)],
  };
  await writeFile('data/deals.json', JSON.stringify(out));
  await writeFile(STATE, JSON.stringify(nextState));
  console.log(`deals: ${out.deals.length} gespeichert`);
}

main().catch((ex) => { console.error(ex); process.exit(1); });
