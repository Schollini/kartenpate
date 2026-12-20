// Täglicher Abgleich der Einzelkarten-Preise von Cardmarket (Euro) für One Piece und Yu-Gi-Oh!.
// Läuft als GitHub Action (.github/workflows/sealed.yml) zusammen mit tools/sealed.mjs.
// Quelle: öffentliche Produktkataloge und Preislisten auf downloads.s3.cardmarket.com (ohne Konto).
//
// Ergebnisse:
// - data/singles-onepiece.json        (nach Kartennummer OP01-001 … sowie Name z. B. DON!!)
// - data/ygo/meta.json + 0.json…z.json (nach Anfangsbuchstaben geteilt, je Karte & Set-Ausgabe)
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const UA = { 'User-Agent': 'CultorTCG/1.0 (+https://schollini.github.io/kartenpate/)' };
const CM = 'https://downloads.s3.cardmarket.com/productCatalog';

export const normCardName = (s) => String(s || '')
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

export function normOpCode(v) {
  const t = String(v || '').toUpperCase().replace(/\s+/g, '').replace(/_/g, '-');
  const m = t.match(/^(OP|ST|EB|PRB)-?(\d{1,2})-?(\d{1,4})$/);
  if (m) return `${m[1]}${m[2].padStart(2, '0')}-${m[3].padStart(3, '0')}`;
  const p = t.match(/^P-?(\d{1,4})$/);
  if (p) return `P-${p[1].padStart(3, '0')}`;
  return /^[A-Z]{1,4}\d{0,2}-\d{2,4}$/.test(t) ? t : '';
}

export const round = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0);

export async function getJson(url, tries = 3) {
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

function commonPrefixWords(arr) {
  if (!arr.length) return '';
  const lists = arr.map((s) => s.split(/\s+/).filter(Boolean));
  let prefix = lists[0];
  for (let i = 1; i < lists.length; i += 1) {
    let j = 0;
    while (j < prefix.length && j < lists[i].length && prefix[j].toLowerCase() === lists[i][j].toLowerCase()) j += 1;
    prefix = prefix.slice(0, j);
    if (!prefix.length) break;
  }
  return prefix.join(' ').replace(/[:\-\s]+$/, '');
}

// Aus den Namen der versiegelten Produkte einer Erweiterung deren sauberen Namen ableiten
function cleanExp(names) {
  const nonEn = names.length > 0 && names.every((n) => /\(Non-English\)|\(Asia Region|\(Japanese\)|\(Korean\)/i.test(n));
  const stripped = names.map((n) => n
    .replace(/\s*\((Non-English|Asia Region[^)]*|Japanese|Korean|English|18 Booster|24 Booster|36 Booster|12x[^)]*|10x[^)]*|Empty Box|1st Edition|Unlimited)\)/gi, '')
    .replace(/\s*:\s*(Special Edition|Booster Box|Booster|Display|Value Box|Mini Box|Case).*$/i, '')
    .replace(/\s+(Booster Box Case|Booster Box|Booster Pack|Booster|Display|Special Edition|Value Box|Mini Box|Blister|3-Pack|Carton|Bundle|Deluxe Edition)\b.*$/i, '')
    .replace(/\s+Case$/i, '')
    .trim()).filter(Boolean);
  const freq = new Map();
  for (const s of stripped) freq.set(s, (freq.get(s) || 0) + 1);
  const uniq = [...freq.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length);
  if (uniq.length > 25 || (uniq.length > 8 && uniq[0][1] === 1)) {
    const pfx = commonPrefixWords(stripped.slice(0, 12));
    if (pfx.length >= 4) return nonEn ? `${pfx} (JP/Asia)` : pfx;
    return nonEn ? 'Promos / Sonderprodukte (JP/Asia)' : 'Promos / Sonderprodukte';
  }
  const good = uniq.filter(([s]) => s.length >= 4);
  const base = (good.find(([, c]) => c >= 2) || good.sort((a, b) => a[0].length - b[0].length)[0] || uniq[0])?.[0] || names[0] || '';
  return nonEn ? `${base} (JP/Asia)` : base;
}

export function buildExps(nonsinglesProducts) {
  const raw = new Map();
  for (const p of nonsinglesProducts || []) {
    if (!p?.idExpansion || !p?.name) continue;
    let list = raw.get(p.idExpansion);
    if (!list) { list = []; raw.set(p.idExpansion, list); }
    list.push(p.name);
  }
  const exps = {};
  for (const [id, arr] of raw) exps[id] = cleanExp(arr);
  return exps;
}

function priceRow(p, g) {
  if (!g) return null;
  const t = round(g.trend);
  const l = round(g.low);
  const a1 = round(g.avg1);
  const a7 = round(g.avg7);
  const a30 = round(g.avg30);
  const a = round(g.avg);
  if (!(t || l || a || a7 || a30)) return null;
  return [p.idProduct, p.idExpansion || 0, t, l, a1, a7, a30, a];
}

async function buildOnePiece() {
  const [catalog, guide, nonsingles] = await Promise.all([
    getJson(`${CM}/productList/products_singles_18.json`),
    getJson(`${CM}/priceGuide/price_guide_18.json`),
    getJson(`${CM}/productList/products_nonsingles_18.json`),
  ]);
  const prices = new Map((guide.priceGuides || []).map((g) => [g.idProduct, g]));
  const exps = buildExps(nonsingles.products);
  const byCode = {};
  const byName = {};
  for (const p of catalog.products || []) {
    const row = priceRow(p, prices.get(p.idProduct));
    if (!row) continue;
    const m = String(p.name || '').match(/\(([A-Z]{1,4}\d{0,2}-\d{2,4})\)/i);
    if (m) {
      const code = normOpCode(m[1]);
      if (code) { (byCode[code] ||= []).push(row); continue; }
    }
    const k = normCardName(p.name);
    if (k) (byName[k] ||= []).push(row);
  }
  for (const list of Object.values(byCode)) list.sort((a, b) => a[0] - b[0]);
  for (const list of Object.values(byName)) list.sort((a, b) => a[0] - b[0]);
  const codeCount = Object.keys(byCode).length;
  if (codeCount < 2000) throw new Error(`One Piece: verdächtig wenige Kartencodes (${codeCount}), nichts geändert`);
  const out = {
    v: 1,
    game: 'onepiece',
    source: 'cardmarket',
    updated: new Date().toISOString(),
    cardmarket: guide.createdAt || '',
    exps,
    byCode,
    byName,
  };
  await writeFile('data/singles-onepiece.json', JSON.stringify(out));
  console.log(`onepiece: ${codeCount} Kartencodes, ${Object.keys(byName).length} sonstige Namen`);
}

async function buildYugioh() {
  const [catalog, guide, nonsingles] = await Promise.all([
    getJson(`${CM}/productList/products_singles_3.json`),
    getJson(`${CM}/priceGuide/price_guide_3.json`),
    getJson(`${CM}/productList/products_nonsingles_3.json`),
  ]);
  const prices = new Map((guide.priceGuides || []).map((g) => [g.idProduct, g]));
  const exps = buildExps(nonsingles.products);
  const keys = '0abcdefghijklmnopqrstuvwxyz'.split('');
  const buckets = Object.fromEntries(keys.map((k) => [k, {}]));
  const uniqueKeys = new Set();
  for (const p of catalog.products || []) {
    const row = priceRow(p, prices.get(p.idProduct));
    if (!row) continue;
    const k = normCardName(p.name);
    if (!k) continue;
    const b = /^[a-z]/.test(k) ? k[0] : '0';
    (buckets[b][k] ||= []).push(row);
    uniqueKeys.add(k);
  }
  for (const b of keys) {
    for (const list of Object.values(buckets[b])) list.sort((a, c) => a[0] - c[0]);
  }
  if (uniqueKeys.size < 8000) throw new Error(`Yu-Gi-Oh!: verdächtig wenige Kartennamen (${uniqueKeys.size}), nichts geändert`);
  await mkdir('data/ygo', { recursive: true });
  const meta = {
    v: 1,
    game: 'yugioh',
    source: 'cardmarket',
    updated: new Date().toISOString(),
    cardmarket: guide.createdAt || '',
    exps,
  };
  await writeFile('data/ygo/meta.json', JSON.stringify(meta));
  await Promise.all(keys.map((b) => writeFile(`data/ygo/${b}.json`, JSON.stringify(buckets[b]))));
  console.log(`yugioh: ${uniqueKeys.size} Karten in ${keys.length} Bereichen, ${Object.keys(exps).length} Erweiterungen`);
}

async function main() {
  await mkdir('data', { recursive: true });
  await buildOnePiece();
  await buildYugioh();
}

// Nur ausführen, wenn direkt gestartet (tools/deals.mjs nutzt die Hilfsfunktionen)
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((ex) => { console.error(ex); process.exit(1); });
}
