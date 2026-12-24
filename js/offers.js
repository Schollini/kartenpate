// Günstigstes Cardmarket-Angebot in der Sprache und im Zustand der eigenen Karte.
// Cardmarkets tägliche Preisliste kennt beides nicht (ein Preis pro Produkt). Die Angebote holt deshalb ein kleiner
// Helfer bei Cloudflare (Ordner worker/), der den Zugang zur Preisquelle geheim hält. Die App merkt sie sich an der
// Karte (c.offers) und fragt höchstens einmal am Tag neu.
// Solange hier keine Adresse steht, ist die Funktion aus und die App zeigt wie bisher den Trendpreis.
const SERVICE = '';

export const SOURCE = 'TCGGraph';

const service = (() => {
  // Nur zum Testen am eigenen Rechner: andere Adresse aus dem Speicher
  try { if (location.hostname === 'localhost') return localStorage.getItem('karten.offersUrl') || SERVICE; } catch { /* ohne */ }
  return SERVICE;
})();
export const enabled = () => !!service;

export const CONDS = ['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'];
// Ohne eingetragenen Zustand gilt Near Mint, wie auf Cardmarket üblich
export const condOf = (cond) => (CONDS.includes(cond) ? cond : 'NM');

const TTL = 20 * 3600000; // Angebote gelten knapp einen Tag
const TTL_NONE = 3 * 86400000; // Karten ohne Treffer nicht jeden Tag neu suchen
const CHUNK = 40;

// c.offers = { k, at, cm, rows }
//   k    wozu die Angebote gehören: Karte und Sprache (siehe keyOf)
//   at   wann die App sie geholt hat
//   cm   Cardmarket-Nummer, auf deren Seite diese Angebote stehen
//   rows [[Reverse 0/1, [günstigster Preis je Zustand], [Anzahl je Zustand], Obergrenze, Stand]], null = Karte unbekannt
//        Obergrenze: Es wurden nur die günstigsten Angebote gelesen. Fehlt ein Zustand, kostet er mehr als das.
export const keyOf = (x) => (x.l && (x.cm || x.id) ? `${x.g}|${x.cm || x.id}|${x.l}` : '');

export function isDue(o, k, now = Date.now()) {
  if (!k) return false;
  if (o?.k !== k) return true;
  return now - (Date.parse(o.at) || 0) > (o.rows ? TTL : TTL_NONE);
}

// Gibt es die Karte normal und als Reverse Holo, zählt nur die eigene Ausführung
const pickRow = (rows, reverse) => (rows.length > 1 ? rows.find((r) => !!r[0] === !!reverse) : rows[0]) || null;

// Günstigstes Angebot „in diesem Zustand oder besser“, genau wie der Filter „Mindestzustand“ auf Cardmarket.
// null = unbekannt. Sonst { value, count, above, at }; value ist null, wenn es gerade kein passendes Angebot gibt.
export function best(o, k, cond, reverse = false) {
  if (!k || o?.k !== k || !o.rows) return null;
  const row = pickRow(o.rows, reverse);
  const upTo = CONDS.indexOf(condOf(cond)) + 1;
  const prices = (row?.[1] || []).slice(0, upTo).filter((v) => v > 0);
  return {
    value: prices.length ? Math.min(...prices) : null,
    count: (row?.[2] || []).slice(0, upTo).reduce((n, v) => n + (v || 0), 0),
    above: row?.[3] > 0 ? row[3] : 0,
    at: row?.[4] || o.at,
  };
}
// Alle Zustände auf einen Blick: [[Zustand, Preis oder null], …]
export const ladder = (o, k, reverse = false) => CONDS.map((c) => [c, best(o, k, c, reverse)?.value ?? null]);

const isRow = (r) => Array.isArray(r) && Array.isArray(r[1]) && Array.isArray(r[2]);
function toOffers(k, hit, at) {
  if (hit === 0) return { k, at, cm: 0, rows: null };
  if (!hit || !Array.isArray(hit.rows)) return null; // gerade keine Antwort, später noch einmal
  return { k, at, cm: Number(hit.cm) || 0, rows: hit.rows.filter(isRow).slice(0, 2) };
}

async function ask(items, signal) {
  const res = await fetch(service, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ v: 1, karten: items }),
    signal,
  });
  if (!res.ok) throw new Error(`Preisdienst ${res.status}`);
  const d = await res.json();
  if (!Array.isArray(d?.preise)) throw new Error('Preisdienst: Antwort nicht lesbar');
  return d.preise;
}

// items: [{ cm, g, id, n, name, l }]. Ruft onPart(Map Schlüssel → offers) nach jedem Teil,
// damit eine große Sammlung nicht bis zum Schluss wartet.
export async function fetchOffers(items, onPart) {
  if (!enabled()) return;
  const uniq = [...new Map(items.map((x) => [keyOf(x), x])).entries()].filter(([k]) => k);
  const parts = [];
  for (let i = 0; i < uniq.length; i += CHUNK) parts.push(uniq.slice(i, i + CHUNK));
  let failed = 0;
  const worker = async () => {
    // Antwortet der Dienst zweimal nicht, den Rest auf später verschieben
    while (parts.length && failed < 2) {
      const part = parts.shift();
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 20000);
      try {
        const res = await ask(part.map(([, x]) => x), ctl.signal);
        const at = new Date().toISOString();
        const got = new Map(part.map(([k], i) => [k, toOffers(k, res[i], at)]).filter(([, o]) => o));
        if (got.size) await onPart(got);
      } catch { failed += 1; } finally { clearTimeout(timer); }
    }
  };
  await Promise.all([worker(), worker()]);
}
