// Einzelkarten-Preise aus dem täglichen Cardmarket-Abgleich (Euro) für One Piece und Yu-Gi-Oh!.
// Die Daten liegen nach dem täglichen GitHub-Lauf unter data/singles-onepiece.json und data/ygo/*.json.
// Fehlt eine Datei oder gibt es keinen Treffer, fallen Suche und Aktualisierung sanft zurück.

const FRESH_TTL = 60000;
const caches = new Map();
const inflight = new Map();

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

async function fetchJsonCached(key, path, { fresh = false, force = false } = {}) {
  const hit = caches.get(key);
  if (!force && hit && (!fresh || (hit.fresh && Date.now() - hit.at < FRESH_TTL))) return hit.data;
  const reqKey = `${key}:${fresh ? 1 : 0}`;
  if (!force && inflight.has(reqKey)) return inflight.get(reqKey);
  const p = (async () => {
    try {
      const res = await fetch(path, { cache: fresh || force ? 'no-cache' : 'default' });
      if (!res.ok) return null;
      const data = await res.json();
      caches.set(key, { data, at: Date.now(), fresh: Boolean(fresh || force) });
      return data;
    } catch {
      return hit?.data || null;
    }
  })().finally(() => {
    if (inflight.get(reqKey) === p) inflight.delete(reqKey);
  });
  if (!force) inflight.set(reqKey, p);
  return p;
}

export const loadOnePiece = (opts) => fetchJsonCached('op', 'data/singles-onepiece.json', opts);
export const loadYgoMeta = (opts) => fetchJsonCached('ygo:meta', 'data/ygo/meta.json', opts);
export const loadYgoBucket = (b, opts) => fetchJsonCached(`ygo:${b}`, `data/ygo/${b}.json`, opts);

const ygoBucketOf = (name) => {
  const k = normCardName(name);
  return { key: k, bucket: /^[a-z]/.test(k) ? k[0] : '0' };
};

export function rowToPrice(row, { updated = '', expName = '' } = {}) {
  if (!Array.isArray(row)) return null;
  const [id, , trend, low, avg1, avg7, avg30, avg] = row;
  const value = trend || avg30 || avg7 || avg || low;
  if (!(value > 0)) return null;
  return {
    source: 'cardmarket',
    currency: 'EUR',
    value,
    trend: trend || null,
    low: low || null,
    avg1: avg1 || null,
    avg7: avg7 || null,
    avg30: avg30 || null,
    avg: avg || null,
    productId: id,
    cmExp: expName || '',
    updated: updated || '',
  };
}

const EXP_STOP = new Set(['starter', 'deck', 'structure', 'booster', 'the', 'of', 'and', 'in', 'to']);
function expTokens(s) {
  const clean = String(s || '').replace(/\s*\(JP\/Asia\)\s*$/i, '');
  const raw = normCardName(clean).split(' ').filter((w) => w.length > 1);
  const filtered = raw.filter((w) => !EXP_STOP.has(w));
  return filtered.length ? filtered : raw;
}

export function expSimilarity(setName, expName) {
  const a = expTokens(setName);
  const b = expTokens(expName);
  if (!a.length || !b.length) return 0;
  let hit = 0;
  for (const wa of a) {
    if (b.some((wb) => wb === wa || (Math.min(wa.length, wb.length) >= 3 && (wb.startsWith(wa) || wa.startsWith(wb))))) {
      hit += 1;
    }
  }
  if (!hit) return 0;
  const dice = (2 * hit) / (a.length + b.length);
  const subset = hit / Math.min(a.length, b.length);
  return Math.min(1, 0.65 * dice + 0.35 * subset);
}

const isAsianCard = (card) => /^(ja|ko|zh-tw|zh-cn)$/i.test(card?.language || card?.lang || '');

function toCandidate(row, { exps = {}, updated = '', setName = '' } = {}) {
  const id = row[0];
  const expId = row[1] || 0;
  const expName = exps[expId] || '';
  const price = rowToPrice(row, { updated, expName });
  if (!price) return null;
  const isJp = /\(JP\/Asia\)$/i.test(expName);
  const expScore = setName && expName ? expSimilarity(setName, expName) : 0;
  return { id, expId, expName, isJp, price, expScore };
}

function sortCandidates(list, card) {
  const asian = isAsianCard(card);
  const pinned = card?.cmId || null;
  return [...list].sort((a, b) => {
    if (pinned) {
      if (a.id === pinned && b.id !== pinned) return -1;
      if (b.id === pinned && a.id !== pinned) return 1;
    }
    const es = b.expScore - a.expScore;
    if (Math.abs(es) > 0.05) return es;
    const la = a.isJp === asian ? 0 : 1;
    const lb = b.isJp === asian ? 0 : 1;
    if (la !== lb) return la - lb;
    return a.price.value - b.price.value;
  });
}

function opHeuristicIndex(sorted, card) {
  const n = `${card?.name || ''} ${card?.rarity || ''}`;
  const len = sorted.length;
  if (/manga|gold|\bsp\b|wanted/i.test(n)) return len - 1;
  if (/parallel|alternate|\balt\b/i.test(n)) return Math.min(len - 1, Math.max(1, Math.ceil((len - 1) * 0.65)));
  return 0;
}

// Ungefähre Rangfolge der Yu-Gi-Oh!-Seltenheiten (höher = meist teurer). Nur zum Ordnen
// mehrerer Seltenheiten desselben Set-Codes, z. B. Ultra Rare < Ultimate Rare.
export function ygoRarityRank(r) {
  const t = String(r || '').toLowerCase();
  if (/quarter century|starlight|pharaoh|10000/.test(t)) return 10;
  if (/ghost/.test(t)) return 9;
  if (/collector/.test(t)) return 8;
  if (/platinum secret|prismatic/.test(t)) return 7;
  if (/ultimate/.test(t)) return 6;
  if (/secret/.test(t)) return 5;
  if (/ultra|gold|platinum/.test(t)) return 4;
  if (/super/.test(t)) return 3;
  if (/rare/.test(t) && !/starfoil|mosaic|shatterfoil|short/.test(t)) return 2;
  if (/starfoil|mosaic|shatterfoil|parallel/.test(t)) return 1;
  return 0;
}

function ygoHeuristicIndex(sorted, card) {
  const r = String(card?.rarity || '');
  const len = sorted.length;
  // Kennt die App alle Seltenheiten zum Code, ordnet sie diese den Cardmarket-Versionen nach Preis zu
  const sib = Array.isArray(card?.rarities) ? [...card.rarities].sort((a, b) => ygoRarityRank(a) - ygoRarityRank(b)) : [];
  const pos = sib.indexOf(r);
  if (sib.length > 1 && pos >= 0) {
    // Gibt es eine Erweiterung mit genau so vielen Versionen wie Seltenheiten, nimm deren Versionen
    const groups = new Map();
    sorted.forEach((c, i) => groups.set(c.expId, [...(groups.get(c.expId) || []), i]));
    const exact = [...groups.values()].find((g) => g.length === sib.length);
    if (exact) return exact[pos];
    return Math.min(len - 1, Math.round((pos / (sib.length - 1)) * (len - 1)));
  }
  if (/quarter century|starlight|ghost|ultimate|collector|pharaoh|platinum/i.test(r)) return len - 1;
  if (/secret|prismatic/i.test(r)) return Math.min(len - 1, Math.ceil((len - 1) * 0.7));
  if (/ultra|gold/i.test(r)) return Math.min(len - 1, Math.ceil((len - 1) * 0.45));
  return 0;
}

export function pickBest(candidates, card, { refEur = null } = {}) {
  if (!candidates?.length) return null;
  if (card?.cmId) {
    const pinned = candidates.find((c) => c.id === card.cmId);
    if (pinned) return pinned;
  }
  const asian = isAsianCard(card);
  const langFiltered = candidates.filter((c) => (asian ? c.isJp : !c.isJp));
  const pool = langFiltered.length ? langFiltered : candidates;

  const maxExp = Math.max(...pool.map((c) => c.expScore));
  const expPool = maxExp >= 0.65
    ? pool.filter((c) => c.expScore >= 0.65 && c.expScore >= maxExp - 0.15)
    : [];

  const target = expPool.length ? expPool : pool;
  if (target.length === 1) return target[0];

  if (refEur > 0) {
    let best = target[0];
    let bestDist = Infinity;
    for (const c of target) {
      const dist = Math.abs(Math.log(c.price.value / refEur));
      if (dist < bestDist) { bestDist = dist; best = c; }
    }
    return best;
  }

  const byPrice = [...target].sort((a, b) => a.price.value - b.price.value);
  if (card?.game === 'onepiece') return byPrice[opHeuristicIndex(byPrice, card)];
  if (expPool.length) return byPrice[ygoHeuristicIndex(byPrice, card)];
  return byPrice[0];
}

function candidatesFromOnePiece(data, card) {
  if (!data) return { updated: '', candidates: [] };
  const code = normOpCode(card?.code || card?.localId);
  let rows = code ? data.byCode?.[code] : null;
  if (!rows?.length) {
    const k = normCardName(card?.nameEn || card?.name);
    rows = k ? data.byName?.[k] : null;
  }
  const updated = data.cardmarket || data.updated || '';
  const list = (rows || []).map((r) => toCandidate(r, { exps: data.exps, updated, setName: card?.setName })).filter(Boolean);
  return { updated, candidates: sortCandidates(list, card) };
}

function candidatesFromYgo(meta, bucketsByName, card) {
  if (!meta) return { updated: '', candidates: [] };
  const kEn = normCardName(card?.nameEn || card?.name);
  const kOwn = normCardName(card?.name);
  let rows = kEn ? bucketsByName.get(ygoBucketOf(card?.nameEn || card?.name).bucket)?.[kEn] : null;
  if (!rows?.length && kOwn && kOwn !== kEn) {
    rows = bucketsByName.get(ygoBucketOf(card?.name).bucket)?.[kOwn];
  }
  const updated = meta.cardmarket || meta.updated || '';
  const list = (rows || []).map((r) => toCandidate(r, { exps: meta.exps, updated, setName: card?.setName })).filter(Boolean);
  return { updated, candidates: sortCandidates(list, card) };
}

export async function candidatesFor(card, { fresh = false, force = false } = {}) {
  if (!card) return { updated: '', candidates: [] };
  if (card.game === 'onepiece') {
    const data = await loadOnePiece({ fresh, force });
    return candidatesFromOnePiece(data, card);
  }
  if (card.game === 'yugioh') {
    const k1 = ygoBucketOf(card.nameEn || card.name);
    const k2 = card.nameEn && card.name ? ygoBucketOf(card.name) : null;
    const neededBuckets = [...new Set([k1.bucket, k2 && k2.key !== k1.key ? k2.bucket : null].filter(Boolean))];
    const [meta, ...loaded] = await Promise.all([
      loadYgoMeta({ fresh, force }),
      ...neededBuckets.map((b) => loadYgoBucket(b, { fresh, force })),
    ]);
    const map = new Map(neededBuckets.map((b, i) => [b, loaded[i] || {}]));
    return candidatesFromYgo(meta, map, card);
  }
  return { updated: '', candidates: [] };
}

export async function enrichList(list, { usdToEur = () => 0.92, fresh = false, force = false } = {}) {
  if (!Array.isArray(list) || !list.length) return list;
  const hasOp = list.some((d) => d?.game === 'onepiece');
  const ygoList = list.filter((d) => d?.game === 'yugioh');
  const opPromise = hasOp ? loadOnePiece({ fresh, force }) : Promise.resolve(null);
  let ygoPromise = Promise.resolve([null, new Map()]);
  if (ygoList.length) {
    const bNames = new Set();
    for (const d of ygoList) {
      const k1 = ygoBucketOf(d.nameEn || d.name);
      if (k1.key) bNames.add(k1.bucket);
      const k2 = ygoBucketOf(d.name);
      if (k2.key && k2.key !== k1.key) bNames.add(k2.bucket);
    }
    const keys = [...bNames];
    ygoPromise = Promise.all([
      loadYgoMeta({ fresh, force }),
      ...keys.map((b) => loadYgoBucket(b, { fresh, force })),
    ]).then(([meta, ...bs]) => [meta, new Map(keys.map((b, i) => [b, bs[i] || {}]))]);
  }
  const [opData, [ygoMeta, ygoBuckets]] = await Promise.all([opPromise, ygoPromise]);

  for (const d of list) {
    if (!d || (d.game !== 'onepiece' && d.game !== 'yugioh')) continue;
    const { candidates } = d.game === 'onepiece'
      ? candidatesFromOnePiece(opData, d)
      : candidatesFromYgo(ygoMeta, ygoBuckets, d);
    if (!candidates.length) continue;
    let refEur = null;
    if (d._exactRef !== false && d.price?.value > 0) {
      refEur = d.price.currency === 'USD' ? d.price.value * usdToEur() : d.price.value;
    }
    const best = pickBest(candidates, d, { refEur });
    if (best) {
      d.cmId = best.id;
      d.cmExp = best.expName;
      d.price = best.price;
    }
  }
  return list;
}

export async function freshCard(card, { fresh = true, force = false, usdToEur = () => 0.92, refEur = null } = {}) {
  const { candidates } = await candidatesFor(card, { fresh, force });
  if (!candidates.length) return null;
  let ref = refEur;
  if (!(ref > 0) && card?.price?.value > 0) {
    ref = card.price.currency === 'USD' ? card.price.value * usdToEur() : card.price.value;
  }
  const best = pickBest(candidates, card, { refEur: ref });
  if (!best) return null;
  return { price: best.price, cmId: best.id, cmExp: best.expName, count: candidates.length };
}
