// Günstigstes Cardmarket-Angebot in der Sprache und im Zustand der eigenen Karte.
// Cardmarkets tägliche Preisliste kennt beides nicht (ein Preis pro Produkt). Deshalb liest das eigene Handy den Preis auf
// Cardmarket ab: Die App öffnet die passend gefilterte Seite, der Kurzbefehl „Cultor Preise“ (ablesen/cultor-preise.js)
// sucht das günstigste Angebot, und die App übernimmt es aus der Zwischenablage. Ohne Server, ohne Konto, ohne Kosten.
// Nur für die eigene Sammlung: Freunde sehen weiter den Trendpreis.

const KEY = 'karten.ablesen';
const on = (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })();
export const enabled = () => on;
// Gilt ab dem nächsten Start der App
export function setEnabled(v) { try { if (v) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* ohne */ } }

export const CONDS = ['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'];
// Ohne eingetragenen Zustand gilt Near Mint, wie auf Cardmarket üblich
export const condOf = (cond) => (CONDS.includes(cond) ? cond : 'NM');
export const MAX = 40; // Karten pro Durchgang, wie im Kurzbefehl
const FRESH = 7 * 86400000; // so lange gilt ein abgelesener Preis als aktuell

const GAMES = { pokemon: ['p', 'Pokemon'], onepiece: ['o', 'OnePiece'], yugioh: ['y', 'YuGiOh'] };
// Wozu ein Preis gehört: Spiel und Cardmarket-Nummer, Sprache (Cardmarket-Nummer) und Reverse Holo (Y, N oder '' = kein Filter)
export const keyOf = ({ game, cm, lang, reverse }) => (GAMES[game] && cm && lang ? `${GAMES[game][0]}${cm}-${lang}-${{ Y: 'r', N: 'n' }[reverse] || 'x'}` : '');

// Abgelesen: c.offers = { k, ab, n, at }. k = keyOf, sonst je Zustand von MT bis PO:
//   ab  günstigstes Angebot in diesem Zustand „oder besser“ in Cent, 0 = kein Angebot, -1 = nicht abgelesen
//   n   Zahl der Angebote, at = wann abgelesen
const step = (o, k, cond) => { const i = CONDS.indexOf(condOf(cond)); return k && o?.k === k && o.ab[i] >= 0 ? i : -1; };
// null = nicht abgelesen, sonst { value (null = kein Angebot), count, at }
export function best(o, k, cond) {
  const i = step(o, k, cond);
  return i < 0 ? null : { value: o.ab[i] / 100 || null, count: o.n[i], at: o.at[i] };
}
export const isOld = (at) => Date.now() - Date.parse(at) > FRESH;
export function isDue(o, k, cond) {
  const i = step(o, k, cond);
  return !!k && (i < 0 || isOld(o.at[i]));
}
// Alle Zustände: [[Zustand, Preis, null = kein Angebot oder undefined = nicht abgelesen], …]
export const ladder = (o, k) => CONDS.map((c) => [c, best(o, k, c)?.value]);

// ---------- Auftrag an den Kurzbefehl und Rückweg

export const jobOf = (k, cond) => (k ? `${k}-${CONDS.indexOf(condOf(cond)) + 1}` : '');
// Seite der ersten Karte, dahinter der Auftrag. Alles nach # bleibt auf dem Gerät und geht nicht an Cardmarket.
export function startUrl(jobs) {
  const [, g, cm, lang, rev, cond] = /^(.)(\d+)-(\d+)-(.)-(.)$/.exec(jobs[0]);
  const game = Object.values(GAMES).find(([x]) => x === g)[1];
  return `https://www.cardmarket.com/de/${game}/Products?idProduct=${cm}&language=${lang}&minCondition=${cond}${rev === 'x' ? '' : `&isReverseHolo=${rev === 'r' ? 'Y' : 'N'}`}#cultor=1_${jobs.slice(0, MAX).join('_')}`;
}

// Text aus der Zwischenablage als [{ k, ab, n, at }]; wirft einen verständlichen Fehler
export function read(text) {
  let d = null;
  try { d = JSON.parse(String(text || '').trim()); } catch { /* unten */ }
  if (d?.cultor !== 1 || !Array.isArray(d.preise)) throw new Error('Hier sind keine Preise dabei. Tipp auf Cardmarket am Ende auf „Kopieren“.');
  const nums = (a, len, min, max) => Array.isArray(a) && a.length === len && a.every((v) => Number.isSafeInteger(v) && v >= min && v <= max);
  return d.preise.slice(0, 200).map((e) => {
    const [job, ab, n, at] = Array.isArray(e) ? e : [];
    const m = /^([poy]\d{1,9}-\d{1,2}-[nrx])-([1-7])$/.exec(job);
    const time = Date.parse(at);
    if (!m || !nums(ab, Number(m[2]), -1, 1e9) || !nums(n, Number(m[2]), 0, 1e6) || !time) return null;
    return { k: m[1], ab, n, at: new Date(Math.min(time, Date.now())).toISOString() };
  }).filter(Boolean);
}
// Neu Abgelesenes zu dem legen, was von derselben Karte schon bekannt ist
export function merge(o, r) {
  const old = o?.k === r.k ? o : { ab: [], n: [], at: [] };
  const next = { k: r.k, ab: [], n: [], at: [] };
  CONDS.forEach((_, i) => {
    const from = r.ab[i] >= 0 ? { ab: r.ab[i], n: r.n[i], at: r.at } : { ab: old.ab[i] ?? -1, n: old.n[i] ?? 0, at: old.at[i] ?? '' };
    for (const f of ['ab', 'n', 'at']) next[f].push(from[f]);
  });
  return next;
}
