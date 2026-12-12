// Täglicher Abgleich der Sealed-Produkte (Booster, Displays, Elite-Trainer-Boxen, Tins, Decks …)
// für Pokémon, One Piece und Yu-Gi-Oh!. Läuft als GitHub Action (.github/workflows/sealed.yml),
// nicht in der App: Die Quellen erlauben keinen direkten Abruf aus dem Browser.
//
// - Namen, Art und Preise in Euro: Preisliste und Produktkatalog von Cardmarket, die Cardmarket
//   allen Nutzern kostenlos zum Herunterladen anbietet (ohne Konto).
// - Bilder: Produktkatalog von TCGplayer über tcgcsv.com, nur Bildnummern, zugeordnet über den Namen.
//   Nur Gruppen, die sich seit dem letzten Lauf geändert haben, werden neu geladen.
//
// Ergebnis: data/sealed-<spiel>.json, von der App selbst geladen (gleiche Adresse, offline im Zwischenspeicher).
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const UA = { 'User-Agent': 'CultorTCG/1.0 (+https://schollini.github.io/kartenpate/)' };
const CM = 'https://downloads.s3.cardmarket.com/productCatalog';
const GAMES = [
  { id: 'pokemon', cm: 6, tcg: 3 },
  { id: 'onepiece', cm: 18, tcg: 68 },
  { id: 'yugioh', cm: 3, tcg: 2 },
];

// Cardmarket-Kategorie → Art in der App. Nicht aufgeführte Kategorien entscheidet typeOf() am Namen.
const CATEGORY = {
  'Pokémon Booster': 'booster', 'Pokémon Display': 'display', 'Pokémon Elite Trainer Boxes': 'etb',
  'Pokémon Tins': 'tin', 'Pokémon Blisters': 'blister', 'Pokémon Box Set': 'box',
  'Pokémon Theme Decks': 'deck', 'Pokémon Trainer Kits': 'deck',
  'One Piece Booster': 'booster', 'One Piece Booster Boxes': 'display',
  'One Piece Preconstructed Decks': 'deck', 'One Piece Promo Products': 'box',
  'Yugioh Booster': 'booster', 'Yugioh Display': 'display', 'Yugioh Structure Deck': 'deck',
  'Yugioh Starter Deck': 'deck', 'Yugioh Special Edition': 'special', 'Yugioh Collector Tins': 'tin',
  'Yugioh Promo Products': 'box',
};
// Kein Sealed-Produkt: Sammelposten, Münzen, Tickets, Zubehör, komplette Kartensätze
const SKIP = /\b(lots?|coins?|tickets?|sleeves?|playmats?|binders?|accessor|card set|full set|main set|pcg set)\b/i;

function typeOf(category, name) {
  if (CATEGORY[category]) return CATEGORY[category];
  if (SKIP.test(category) || SKIP.test(name)) return '';
  const s = `${category} ${name}`;
  if (/elite trainer/i.test(s)) return 'etb';
  if (/booster box|display/i.test(s)) return 'display';
  if (/blister/i.test(s)) return 'blister';
  if (/\btins?\b/i.test(s)) return 'tin';
  if (/deck|trainer kit/i.test(s)) return 'deck';
  if (/booster/i.test(s)) return 'booster';
  if (/box|collection|set\b/i.test(s)) return 'box';
  return '';
}

// Name vergleichbar machen (Cardmarket und TCGplayer schreiben dieselben Produkte leicht anders)
export function normName(s) {
  return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/pok[eé]mon center/g, 'pokemon center')
    .replace(/\((exclusive|english|en)\)|\[(exclusive|english|en)\]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').replace(/\b(the|pokemon|tcg)\b/g, ' ').replace(/\s+/g, ' ').trim();
}

// Lockerer Vergleich: Reihenfolge egal, Einzahl/Mehrzahl egal, Füllwörter weg
// („Roaring Skies: Regirock 3-Pack Blister“ = „Roaring Skies 3 Pack Blister [Regirock]“)
const DROP = new Set(['eu', 'us', 'version', 'exclusive', 'english', 'cards', 'card', 'boosters', 'and', 'of', 'set', 'pack', '1st', 'edition', 'unlimited', 'display']);
export function looseKey(norm) {
  const t = norm.replace(/^ex (?=\w)/, '').split(' ').filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w))
    .filter((w) => !DROP.has(w));
  return [...new Set(t)].sort().join(' ');
}

async function getJson(url, tries = 3) {
  for (let k = 1; ; k += 1) {
    try {
      const res = await fetch(url, { headers: UA });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (ex) {
      if (k >= tries) throw new Error(`${url}: ${ex.message}`);
      await new Promise((r) => { setTimeout(r, 2000 * k); });
    }
  }
}

async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return fallback; }
}

const round = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : undefined);

// Bilder von TCGplayer: Name → Produktnummer. Zwischenstand in data/sealed-images.json
async function imageIndex(game, cache) {
  const store = (cache[game.id] ||= { groups: {}, names: {} });
  const groups = (await getJson(`https://tcgcsv.com/tcgplayer/${game.tcg}/groups`)).results || [];
  const todo = groups.filter((g) => store.groups[g.groupId]?.m !== g.modifiedOn);
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const g = todo[next];
      next += 1;
      try {
        const prods = (await getJson(`https://tcgcsv.com/tcgplayer/${game.tcg}/${g.groupId}/products`)).results || [];
        // Einzelkarten haben eine Kartennummer, Sealed-Produkte nicht
        const sealed = prods.filter((p) => !(p.extendedData || []).some((e) => e.name === 'Number') && p.imageCount !== 0);
        store.groups[g.groupId] = { m: g.modifiedOn, p: sealed.map((p) => [normName(p.name), p.productId]) };
      } catch (ex) {
        console.warn('Gruppe übersprungen:', g.groupId, ex.message);
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  // Gruppen, die es nicht mehr gibt, vergessen
  const alive = new Set(groups.map((g) => String(g.groupId)));
  for (const k of Object.keys(store.groups)) if (!alive.has(k)) delete store.groups[k];
  const exact = new Map();
  const loose = new Map();
  for (const g of Object.values(store.groups)) {
    for (const [n, id] of g.p || []) {
      if (/^code card/.test(n)) continue; // Online-Code-Karten sehen anders aus
      if (!exact.has(n)) exact.set(n, id);
      const k = looseKey(n);
      if (k && !loose.has(k)) loose.set(k, id);
    }
  }
  console.log(`${game.id}: ${todo.length} von ${groups.length} TCGplayer-Gruppen neu geladen, ${exact.size} Bilder`);
  delete store.names;
  return { get: (name) => { const n = normName(name); return exact.get(n) ?? loose.get(looseKey(n)); } };
}

async function main() {
  await mkdir('data', { recursive: true });
  const cache = await readJson('data/sealed-images.json', {});
  for (const game of GAMES) {
    const [catalog, guide] = await Promise.all([
      getJson(`${CM}/productList/products_nonsingles_${game.cm}.json`),
      getJson(`${CM}/priceGuide/price_guide_${game.cm}.json`),
    ]);
    const prices = new Map((guide.priceGuides || []).map((p) => [p.idProduct, p]));
    let images = { get: () => undefined };
    try { images = await imageIndex(game, cache); } catch (ex) { console.warn('Keine Bilder von TCGplayer:', ex.message); }
    const items = [];
    for (const p of catalog.products || []) {
      const t = typeOf(p.categoryName, p.name);
      if (!t) continue;
      const g = prices.get(p.idProduct) || {};
      const item = {
        i: p.idProduct, n: p.name, t, x: p.idExpansion || undefined,
        d: String(p.dateAdded || '').slice(0, 10) || undefined,
        p: round(g.trend), a: round(g.avg), l: round(g.low), a1: round(g.avg1), a7: round(g.avg7), a30: round(g.avg30),
        g: images.get(p.name),
      };
      items.push(Object.fromEntries(Object.entries(item).filter(([, v]) => v !== undefined)));
    }
    items.sort((a, b) => b.i - a.i);
    const out = { v: 1, game: game.id, source: 'cardmarket', updated: new Date().toISOString(), cardmarket: guide.createdAt || '', items };
    await writeFile(`data/sealed-${game.id}.json`, JSON.stringify(out));
    const withPrice = items.filter((x) => x.p || x.a30 || x.a || x.l).length;
    const withImg = items.filter((x) => x.g).length;
    console.log(`${game.id}: ${items.length} Sealed-Produkte, ${withPrice} mit Preis, ${withImg} mit Bild`);
    if (items.length < 50) throw new Error(`${game.id}: verdächtig wenige Produkte (${items.length}), nichts geändert`);
  }
  await writeFile('data/sealed-images.json', JSON.stringify(cache));
}

main().catch((ex) => { console.error(ex); process.exit(1); });
