// Kartendaten und Preise von TCGdex (api.tcgdex.net), ohne Schlüssel.
// Die Cardmarket-Preise stammen aus dem offiziellen Cardmarket-Preisführer, den TCGdex täglich übernimmt.

const API = 'https://api.tcgdex.net/v2';
export const LANGS = ['de', 'en', 'fr', 'it', 'es', 'pt', 'nl', 'pl', 'ja', 'ko', 'zh-tw', 'zh-cn', 'id', 'th', 'ru'];
export const LANG_NAMES = {
  de: 'Deutsch', en: 'Englisch', fr: 'Französisch', it: 'Italienisch', es: 'Spanisch', pt: 'Portugiesisch', nl: 'Niederländisch',
  pl: 'Polnisch', ja: 'Japanisch', ko: 'Koreanisch', 'zh-tw': 'Chinesisch (traditionell)', 'zh-cn': 'Chinesisch (vereinfacht)', id: 'Indonesisch', th: 'Thailändisch', ru: 'Russisch',
};
export const ASIAN = ['ja', 'ko', 'zh-tw', 'zh-cn', 'th', 'id'];
export const VARIANT_NAMES = { normal: 'Normal', holo: 'Holo', reverse: 'Reverse Holo' };

export class TcgError extends Error {}

const memo = new Map();
async function get(path, { fresh = false } = {}) {
  if (!fresh && memo.has(path)) return memo.get(path);
  const p = (async () => {
    let res;
    try {
      res = await fetch(API + path, fresh ? { cache: 'no-cache' } : {});
    } catch {
      throw new TcgError('Keine Verbindung zur Kartendatenbank. Prüf deine Internetverbindung.');
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new TcgError(`Die Kartendatenbank antwortet gerade nicht (${res.status}). Versuch es gleich noch einmal.`);
    try { return await res.json(); } catch { throw new TcgError('Die Antwort der Kartendatenbank war unvollständig.'); }
  })();
  memo.set(path, p);
  p.catch(() => memo.delete(path));
  return p;
}

const enc = encodeURIComponent;

// ---------- Hilfen zum Vergleichen

// „025“ → „25“, „TG05“ → „TG5“, „SWSH050“ → „SWSH50“
export function normNum(v) {
  const t = String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const m = t.match(/^([A-Z]*)0*(\d+)([A-Z]*)$/);
  return m ? `${m[1]}${m[2]}${m[3]}` : t;
}

function plain(v) {
  return String(v ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9぀-ヿ一-鿿가-힯]/g, '');
}
function bigrams(t) {
  const out = new Map();
  for (let i = 0; i < t.length - 1; i += 1) { const g = t.slice(i, i + 2); out.set(g, (out.get(g) || 0) + 1); }
  return out;
}
export function similarity(a, b) {
  const x = plain(a);
  const y = plain(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.includes(y) || y.includes(x)) return 0.85;
  const bx = bigrams(x);
  const by = bigrams(y);
  let hit = 0;
  for (const [g, n] of bx) hit += Math.min(n, by.get(g) || 0);
  const all = Math.max(1, x.length - 1 + y.length - 1);
  return (2 * hit) / all;
}

// Name ohne Zusatz, falls die Datenbank ihn anders schreibt („Glurak-ex“ / „Glurak ex“)
function baseName(name) {
  return String(name || '')
    .replace(/[\s-]*(ex|gx|v|vmax|vstar|v-union|break|lv\.?\s?x|prime|legend|δ|☆|◇|star)$/i, '')
    .replace(/^(mega|m)\s+/i, '')
    .trim();
}

export const imageUrl = (base, quality = 'low') => (base ? `${base}/${quality}.webp` : '');

// Set-Kennung der Pokémon TCG API (images.pokemontcg.io) aus der TCGdex-Kennung:
// sv03.5 → sv3pt5, sv01 → sv1, swsh4.5sv → swsh45sv, sm3.5 → sm35, smp → smp
export function ptcgSetId(setId) {
  const s = String(setId || '').toLowerCase();
  const m = s.match(/^(sv|me)0*(\d+)(\.5)?(.*)$/);
  if (m) return `${m[1]}${m[2]}${m[3] ? 'pt5' : ''}${m[4]}`;
  return s.replace(/\./g, '');
}

// Bildquellen der Reihe nach: TCGdex in der Kartensprache, TCGdex auf Englisch,
// dann die Pokémon TCG API. Manche Karten (z. B. Shiny Vault, Trainer Gallery, Promos)
// haben bei TCGdex gar kein Bild.
export function imageCandidates(image, cardId, quality = 'low', lang = '') {
  const out = [];
  // Asiatische Karten haben eigene Sets: dort weder englisches Bild noch Pokémon TCG API (wäre eine andere Karte)
  const asian = /assets\.tcgdex\.net\/(ja|ko|zh-tw|zh-cn|th|id)\//.test(image || '') || ASIAN.includes(lang);
  if (image) {
    out.push(`${image}/${quality}.webp`);
    const en = image.replace(/(assets\.tcgdex\.net\/)[a-z-]+\//, '$1en/');
    if (!asian && en !== image) out.push(`${en}/${quality}.webp`);
  }
  const set = cardId ? setIdOf(cardId) : '';
  if (set && !asian && !isDigital(cardId)) {
    const raw = String(cardId).slice(set.length + 1);
    const num = /^\d+$/.test(raw) ? String(parseInt(raw, 10)) : raw.toUpperCase();
    out.push(`https://images.pokemontcg.io/${ptcgSetId(set)}/${num}${quality === 'high' ? '_hires' : ''}.png`);
  }
  return [...new Set(out)];
}

// ---------- Sets

async function setList(lang) {
  const key = `karten.sets.${lang}`;
  try {
    const cached = JSON.parse(localStorage.getItem(key) || 'null');
    if (cached && Date.now() - cached.at < 3 * 86400000 && Array.isArray(cached.sets)) return cached.sets;
  } catch { /* neu laden */ }
  const sets = (await get(`/${lang}/sets`)) || [];
  try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), sets: sets.map((s) => ({ id: s.id, name: s.name, cardCount: s.cardCount })) })); } catch { /* voll */ }
  return sets;
}

// Angaben zu einem Set für die Sammlung: Erscheinungsdatum, Serie, Logo und Symbol
export async function setInfo(id, lang = 'de') {
  const tryLang = async (l) => get(`/${l}/sets/${enc(id)}`).catch(() => null);
  const s = (await tryLang(lang)) || (lang !== 'en' ? await tryLang('en') : null);
  if (!s) return null;
  // Viele Sets haben auf Deutsch (noch) kein Logo, auf Englisch aber schon
  const en = (!s.logo || !s.symbol) && lang !== 'en' ? await tryLang('en') : null;
  return {
    date: s.releaseDate || '',
    serie: s.serie?.name || '',
    serieId: s.serie?.id || '',
    logo: s.logo || en?.logo || '',
    symbol: s.symbol || en?.symbol || '',
    total: s.cardCount?.official || 0,
  };
}

// Ersatz-Logo von der Pokémon TCG API (kennt viele ältere Sets und Promos, zeigt bei unbekannten eine Kartenrückseite)
export const ptcgLogoUrl = (setId) => {
  const id = ptcgSetId(setId).replace(/[^a-z0-9]/g, '');
  return id ? `https://images.pokemontcg.io/${id}/logo.png` : '';
};

// Alle Karten eines Sets (Kurzfassung: Kennung, Nummer, Name, Bild), für „Fehlt mir“ im Set
export async function setCards(id, lang = 'de') {
  const tryLang = async (l) => get(`/${l}/sets/${enc(id)}`).catch(() => null);
  let used = lang;
  let s = await tryLang(lang);
  if (!s?.cards?.length && lang !== 'en') { s = await tryLang('en'); used = 'en'; }
  return (s?.cards || []).map((c) => ({ num: c.localId || '', name: c.name || '', id: c.id, image: c.image || '', lang: used }));
}

// Alle je gedruckten Karten zu einer Pokédex-Nummer. „eq:“ heißt genau diese Nummer
// (ohne das würde 25 auch 125, 325 und 257 treffen). Gibt Kennung, Nummer, Name und Bild zurück.
export async function dexCards(n) {
  const list = (await get(`/en/cards?dexId=eq:${enc(n)}`)) || [];
  return list.map((c) => ({ id: c.id, num: c.localId || '', name: c.name || '', image: c.image || '' }));
}
// Name des Pokémon in der Sprache der App: der häufigste Kartenname, sonst der englische
export async function dexName(n, lang = 'de', enList = []) {
  const pick = (l) => {
    const cnt = new Map();
    for (const c of l) cnt.set(c.name, (cnt.get(c.name) || 0) + 1);
    return [...cnt.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0]?.[0] || '';
  };
  if (lang !== 'en') {
    try { const de = (await get(`/${lang}/cards?dexId=eq:${enc(n)}`)) || []; const x = pick(de); if (x) return x; } catch { /* englisch */ }
  }
  return pick(enList);
}
// Reihenfolge der Sets nach Erscheinen (Kennung → Platz), damit die Karten eines Pokémon zeitlich geordnet sind
export async function setOrder() {
  try { return new Map((await setList('en')).map((x, i) => [x.id, i])); } catch { return new Map(); }
}
// Zu welchen Pokédex-Nummern gehört eine Karte (meist eine, bei Tag-Team-Karten mehrere)
export async function dexOfCard(id) {
  const c = await get(`/en/cards/${enc(id)}`);
  return Array.isArray(c?.dexId) ? c.dexId.map(Number).filter(Number.isFinite) : [];
}

// Set-Namen für die Trefferliste der Suche (id → Name)
export async function setNames(lang) {
  try { return new Map((await setList(lang)).map((s) => [s.id, s.name])); } catch { return new Map(); }
}
export const setIdOf = (cardId) => String(cardId).slice(0, String(cardId).lastIndexOf('-'));
// Karten aus Pokémon TCG Pocket (Sets A1, A2a, P-A …) gibt es nicht als echte Karten
export const isDigital = (cardId) => /^([A-Z]\d|P-[A-Z])/.test(setIdOf(cardId));

// ---------- Karte zum Foto finden

function uniq(list) { return [...new Set(list.filter(Boolean))]; }

// Nachdruck-Sets mit Jubiläums-Aufdruck: Die Karten sehen aus wie die alten, tragen aber die alte Nummer
// des Originals und haben eine eigene Nummerierung (und einen eigenen Preis) in der Datenbank.
const CLASSIC_SETS = ['30th-c', 'cel25cc'];
const ANNIVERSARY_SETS = ['30th-c', 'cel25cc', '30th', 'cel25'];

// Karten der Classic-Collection-Sets, deren Name zum gelesenen passt
async function classicHits(ai, langs) {
  const names = uniq([ai.name, ai.nameEn]);
  const out = new Map();
  for (const lang of uniq([...langs, 'en'])) {
    const sets = await Promise.all(CLASSIC_SETS.map((id) => get(`/${lang}/sets/${enc(id)}`).catch(() => null)));
    for (const set of sets) {
      for (const c of set?.cards || []) {
        if (out.has(c.id)) continue;
        if (names.some((n) => similarity(n, c.name) >= 0.95)) out.set(c.id, { ...c, lang });
      }
    }
  }
  return [...out.values()];
}

// ai: Ergebnis aus ai.identifyCard, prefLang: Sprache aus den Einstellungen
// Gibt { best, candidates } zurück. best ist gesetzt, wenn eine Karte klar vorne liegt.
export async function findCard(ai, prefLang = 'de') {
  const num = normNum(ai.number);
  const total = parseInt(ai.total, 10) || 0;
  const langs = uniq([LANGS.includes(ai.language) ? ai.language : null, prefLang, 'en']);
  const found = new Map(); // id → { id, lang, localId, name, image }
  // Trägt die Karte ein Jubiläums-Logo, kann sie aus der Classic Collection sein (30 Jahre, Celebrations)
  const classic = ai.anniversary ? await classicHits(ai, langs).catch(() => []) : [];

  const add = (c, lang, extra = {}) => { if (!isDigital(c.id) && !found.has(c.id)) found.set(c.id, { ...c, lang, ...extra }); };

  const namesOf = (lang) => uniq([ai.name, lang === 'en' ? ai.nameEn : null, baseName(ai.name), lang === 'en' ? baseName(ai.nameEn) : null]);
  // Alle Namenssuchen gleich zu Beginn gleichzeitig losschicken (schneller). Ausgewertet wird
  // danach in derselben Reihenfolge wie vorher, das Ergebnis ist also genau dasselbe.
  const early = new Map();
  for (const lang of langs) {
    for (const name of namesOf(lang)) {
      const path = `/${lang}/cards?name=${enc(name)}`;
      if (!early.has(path)) early.set(path, get(path).catch(() => null));
    }
  }
  for (const lang of langs) {
    const names = namesOf(lang);
    // Weg 1: nach Namen suchen, dann nach Nummer filtern
    for (const name of names) {
      const path = `/${lang}/cards?name=${enc(name)}`;
      await early.get(path);
      const list = (await get(path)) || [];
      const hits = num ? list.filter((c) => normNum(c.localId) === num) : list.slice(0, 30);
      hits.forEach((c) => add(c, lang));
      if (hits.length) break;
    }
    // Weg 2: Sets mit passender Kartenzahl durchsehen (hilft, wenn der Name falsch gelesen wurde).
    // Das aufgedruckte Set-Kürzel (z. B. PAL) passt bei neueren Sets zum Kürzel der Datenbank (tcgOnline).
    // Auch nachsehen, wenn der einzige Treffer aus einem Set mit anderer Kartenzahl stammt (gleicher Name und gleiche
    // Nummer in einem anderen Set).
    const only = found.size === 1 ? [...found.values()][0] : null;
    const onlySet = only && total ? (await setList(lang).catch(() => [])).find((s) => s.id === setIdOf(only.id)) : null;
    const wrongSet = !!onlySet?.cardCount?.official && onlySet.cardCount.official !== total;
    if (num && total && (found.size !== 1 || wrongSet)) {
      const sets = (await setList(lang)).filter((s) => s.cardCount?.official === total && !isDigital(`${s.id}-0`)).slice(0, 30);
      const details = await Promise.all(sets.map((s) => get(`/${lang}/sets/${enc(s.id)}`).catch(() => null)));
      for (const set of details) {
        const codeHit = !!ai.setCode && String(set?.tcgOnline || '').toUpperCase() === ai.setCode;
        for (const c of set?.cards || []) {
          if (normNum(c.localId) === num) {
            add(c, lang, { viaSet: true });
            if (codeHit) found.get(c.id).codeHit = true;
          }
        }
      }
    }
    if (found.size) break;
  }

  if (!found.size && !classic.length) return { best: null, candidates: [] };

  // Details laden und bewerten (Treffer mit passendem Set-Kürzel zuerst)
  const list = [...found.values()].sort((a, b) => (b.codeHit ? 1 : 0) - (a.codeHit ? 1 : 0)).slice(0, 24);
  const codeHits = new Set(list.filter((c) => c.codeHit).map((c) => c.id));
  const details = await Promise.all(list.map((c) => loadCard(c.id, c.lang).catch(() => null)));
  const scored = details.filter(Boolean).map((d) => {
    let score = 0;
    score += 3 * Math.max(similarity(ai.name, d.name), similarity(ai.nameEn, d.name));
    if (num && normNum(d.localId) === num) score += 2;
    if (total && d.set?.cardCount?.official === total) score += 3;
    if (ai.hp && d.hp && Number(d.hp) === ai.hp) score += 1;
    if (ai.setName && d.set?.name) score += similarity(ai.setName, d.set.name);
    if (codeHits.has(d.id)) score += 2;
    return { card: d, score };
  }).sort((a, b) => b.score - a.score);

  const candidates = scored.map((x) => x.card);
  const [first, second] = scored;
  // Classic Collection: Die Karte unterscheidet sich vom Original nur durch das Logo. Gehört die beste Karte schon
  // zu einem Jubiläums-Set mit passender Nummer, bleibt es dabei; sonst kommen die Nachdrucke nach vorn.
  const anniv = first && ANNIVERSARY_SETS.includes(first.card.set?.id) && matchQuality(ai, first.card).num;
  if (classic.length && !anniv) {
    const cd = (await Promise.all(classic.slice(0, 8).map((c) => loadCard(c.id, c.lang).catch(() => null)))).filter(Boolean);
    const byHp = ai.hp ? cd.filter((d) => !d.hp || Number(d.hp) === ai.hp) : cd;
    const pool = byHp.length ? byHp : cd;
    const all = [...pool, ...candidates.filter((c) => !pool.some((p) => p.id === c.id))];
    // Nie ohne Nachfrage speichern: Das Logo könnte falsch erkannt sein, und die Preise von Original und Nachdruck liegen weit auseinander
    return { best: pool.length === 1 ? pool[0] : null, candidates: all, sure: false, classic: true };
  }
  // Nummer und Kartenzahl allein reichen nicht: Der Name muss zumindest ungefähr passen,
  // sonst landet bei einer falsch gelesenen Nummer irgendeine Karte aus dem Set in der Sammlung.
  const q = first ? matchQuality(ai, first.card) : null;
  const code = first ? codeHits.has(first.card.id) : false;
  // Widerspricht die aufgedruckte Kartenzahl dem Set, ist es wohl eine andere Ausgabe: dann nachfragen
  const clear = !!first && q.totalOk && (!second || first.score - second.score >= 1.5) && first.score >= 4 && (q.name >= 0.6 || (code && q.num));
  // Sicher (darf ohne Nachfrage gespeichert werden): Name und Nummer passen, Kartenzahl und KP widersprechen nicht
  const sure = clear && q.num && q.totalOk && q.hpOk && (q.name >= 0.8 || (code && q.name >= 0.5));
  return { best: clear ? first.card : null, candidates, sure };
}

// Wie gut passt ein Datenbank-Treffer zu dem, was die KI gelesen hat?
export function matchQuality(ai, d) {
  const num = normNum(ai?.number);
  const total = parseInt(ai?.total, 10) || 0;
  return {
    name: Math.max(similarity(ai?.name, d?.name), similarity(ai?.nameEn, d?.name)),
    num: !!num && normNum(d?.localId) === num,
    totalOk: !total || d?.set?.cardCount?.official === total,
    hpOk: !(ai?.hp && d?.hp && Number(d.hp) !== ai.hp),
  };
}

// Eine Karte mit Preisen laden. Fehlen die Preise in der Sprache, auf Englisch nachsehen.
export async function loadCard(id, lang = 'en', { fresh = false } = {}) {
  const card = await get(`/${lang}/cards/${enc(id)}`, { fresh });
  if (!card) return null;
  const out = { ...card, lang };
  // Fehlen Preise oder Bild (oft bei alten deutschen Karten), die englische Fassung dazunehmen
  if ((!hasPricing(out) || !out.image) && lang !== 'en') {
    const en = await get(`/en/cards/${enc(id)}`, { fresh }).catch(() => null);
    if (en && !hasPricing(out) && hasPricing(en)) {
      out.pricing = en.pricing;
      out.variants_detailed = mergeVariantPricing(out.variants_detailed, en.variants_detailed);
    }
    if (en?.image && !out.image) out.image = en.image;
  }
  return out;
}

// Die Datenbank liefert Variantennamen übersetzt („Holo“, „Revers“ …)
export function variantType(t) {
  const s = String(t || '').toLowerCase();
  if (s.includes('rev')) return 'reverse';
  if (s.includes('holo')) return 'holo';
  return 'normal';
}

function mergeVariantPricing(own = [], en = []) {
  if (!Array.isArray(en) || !en.length) return own;
  if (!Array.isArray(own) || !own.length) return en;
  return own.map((v, i) => (v.pricing ? v : { ...v, pricing: (en[i] && variantType(en[i].type) === variantType(v.type) ? en[i] : en.find((e) => variantType(e.type) === variantType(v.type) && !e.stamp?.length && e.pricing))?.pricing }));
}

// Varianten so, wie sie in der Sammlung gespeichert werden
export const variantsInfo = (d) => (d.variants_detailed || []).map((v) => ({ type: variantType(v.type), stamp: v.stamp?.length ? v.stamp : null, pricing: v.pricing || null }));

const hasPricing = (c) => !!(c?.pricing?.cardmarket || c?.pricing?.tcgplayer || (c?.variants_detailed || []).some((v) => v.pricing?.cardmarket || v.pricing?.tcgplayer));

// Freie Suche: „Glurak“, „Glurak 4/102“, „Pikachu 25“
export async function searchCards(query, lang = 'de') {
  const q = String(query || '').trim();
  if (!q) return [];
  const m = q.match(/^(.*?)[\s#]+([A-Za-z]*\d+[A-Za-z]*)(?:\s*\/\s*(\d+))?$/);
  const name = (m ? m[1] : q).trim();
  const num = m ? normNum(m[2]) : '';
  const total = m && m[3] ? parseInt(m[3], 10) : 0;
  const langs = uniq([lang, 'en']);
  for (const l of langs) {
    if (!name) break;
    let list = ((await get(`/${l}/cards?name=${enc(name)}`)) || []).filter((c) => !isDigital(c.id));
    if (num) list = list.filter((c) => normNum(c.localId) === num);
    if (list.length) {
      list = list.slice(0, 60).map((c) => ({ ...c, lang: l }));
      if (total && list.length > 1) {
        const sets = new Set((await setList(l)).filter((s) => s.cardCount?.official === total).map((s) => s.id));
        const narrowed = list.filter((c) => sets.has(setIdOf(c.id)));
        if (narrowed.length) list = narrowed;
      }
      return list.reverse(); // neueste Sets zuerst
    }
  }
  return [];
}

// ---------- Preise

export function availableVariants(card) {
  const v = card?.variants || {};
  const list = ['normal', 'holo', 'reverse'].filter((k) => v[k]);
  return list.length ? list : ['normal'];
}

export function defaultVariant(card, finish) {
  const list = availableVariants(card);
  if (finish && list.includes(finish)) return finish;
  return list[0];
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

// Preis für eine Variante: zuerst Cardmarket (EUR), sonst TCGplayer (USD)
export function priceFor(pricing, variantsDetailed, variant = 'normal') {
  // Eigener Eintrag der Variante (ohne Sonderstempel wie 1. Edition)
  const own = (variantsDetailed || []).find((v) => variantType(v.type) === variant && !v.stamp?.length && (v.pricing?.cardmarket || v.pricing?.tcgplayer))?.pricing;
  // Reverse hat oft ein eigenes Produkt; sonst gilt der Grundpreis der Karte
  // Zeigt der Reverse-Eintrag auf dasselbe Cardmarket-Produkt, stehen seine Preise dort unter „-holo“
  const sameProduct = !!(own?.cardmarket && pricing?.cardmarket && own.cardmarket.idProduct === pricing.cardmarket.idProduct);
  const useOwn = variant === 'reverse' ? !!own?.cardmarket && !sameProduct : !pricing?.cardmarket && !!own?.cardmarket;
  const cm = useOwn ? own.cardmarket : pricing?.cardmarket;
  if (cm) {
    // Ohne eigenes Reverse-Produkt stehen die Reverse-Preise im Preisführer unter „-holo“
    const sfx = !useOwn && variant === 'reverse' && (num(cm['trend-holo']) || num(cm['avg30-holo'])) ? '-holo' : '';
    const f = (k) => num(cm[k + sfx]);
    const value = f('trend') ?? f('avg30') ?? f('avg7') ?? f('avg');
    if (value) {
      return {
        source: 'cardmarket', currency: 'EUR', value,
        trend: f('trend'), low: f('low'), avg1: f('avg1'), avg7: f('avg7'), avg30: f('avg30'), avg: f('avg'),
        updated: cm.updated || '', productId: cm.idProduct || null,
      };
    }
  }
  const tp = pricing?.tcgplayer || own?.tcgplayer;
  if (tp) {
    const keys = { normal: ['normal', 'unlimited', '1st-edition'], holo: ['holofoil', 'unlimited-holofoil', '1st-edition-holofoil', 'holo'], reverse: ['reverse-holofoil', 'reverse'] }[variant] || [];
    const entry = keys.map((k) => tp[k]).find((e) => e && typeof e === 'object')
      || Object.values(tp).find((e) => e && typeof e === 'object');
    const value = num(entry?.marketPrice) ?? num(entry?.midPrice) ?? num(entry?.lowPrice);
    if (value) {
      return { source: 'tcgplayer', currency: 'USD', value, low: num(entry.lowPrice), mid: num(entry.midPrice), high: num(entry.highPrice), updated: tp.updated || '' };
    }
  }
  return null;
}

// Alles, was wir von einer TCGdex-Karte in der Sammlung speichern
export function cardFields(d) {
  return {
    tcgId: d.id,
    lang: d.lang || 'en',
    name: d.name || '',
    localId: d.localId || '',
    setId: d.set?.id || '',
    setName: d.set?.name || '',
    setTotal: d.set?.cardCount?.official || 0,
    rarity: d.rarity || '',
    hp: d.hp || 0,
    illustrator: d.illustrator || '',
    image: d.image || '',
    variants: d.variants || {},
    pricing: d.pricing || null,
    variantsDetailed: variantsInfo(d),
  };
}

export function cardmarketProductId(card) {
  const id = Number(card?.price?.productId || card?.pricing?.cardmarket?.idProduct || card?.cmId);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export const cardmarketSearchUrl = (card) => `https://www.cardmarket.com/de/Pokemon/Products/Search?searchString=${enc(card?.nameEn || card?.name || '')}`;

// Sprachen in der Nummerierung von Cardmarket (Parameter „language“ in der Adresse)
const CM_LANG = { en: 1, fr: 2, de: 3, es: 4, it: 5, 'zh-cn': 6, ja: 7, pt: 8, ru: 9, ko: 10, 'zh-tw': 11, nl: 12, pl: 13 };
// Sprache der Karte (so, wie sie in der Sammlung steht) als Cardmarket-Nummer, sonst 0
export const cardmarketLangId = (card) => CM_LANG[card?.language || card?.ai?.language || card?.lang] || 0;

// Zustand in der Nummerierung von Cardmarket (Parameter „minCondition“): zeigt Angebote in diesem Zustand oder besser
const CM_COND = { MT: 1, NM: 2, EX: 3, GD: 4, LP: 5, PL: 6, PO: 7 };
export const cardmarketCondId = (card) => CM_COND[card?.condition] || 0;

// Normale und Reverse-Holo-Karte teilen sich auf Cardmarket meist eine Seite und unterscheiden sich nur durch diesen
// Filter (Y oder N). Gibt es die Karte nur in einer Ausführung oder hat Reverse ein eigenes Produkt, kennt die Seite ihn nicht.
export function cardmarketReverse(card) {
  const v = card?.variants || {};
  if (!v.reverse || !(v.normal || v.holo)) return '';
  if (card.variant !== 'reverse') return 'N';
  const base = card.pricing?.cardmarket?.idProduct;
  const own = card.price?.productId;
  return !base || !own || base === own ? 'Y' : '';
}

// Filter für die Angebotsliste: Sprache, Mindestzustand und Ausführung der Karte.
// Der oberste Preis auf Cardmarket ist damit das günstigste Angebot genau für diese Karte.
export function cardmarketFilter(card) {
  const lang = cardmarketLangId(card);
  const cond = cardmarketCondId(card);
  const reverse = cardmarketReverse(card);
  return `${lang ? `&language=${lang}` : ''}${cond ? `&minCondition=${cond}` : ''}${reverse ? `&isReverseHolo=${reverse}` : ''}`;
}

// Mit Produktnummer öffnet Cardmarket die Karte gleich passend gefiltert (siehe cardmarketFilter)
export const cardmarketUrl = (card) => {
  const id = cardmarketProductId(card);
  return id ? `https://www.cardmarket.com/de/Pokemon/Products?idProduct=${id}${cardmarketFilter(card)}` : cardmarketSearchUrl(card);
};
