// Preis-Helfer für Cultor TCG (Cloudflare Worker, kostenloser Tarif).
// Cardmarkets tägliche Preisliste kennt weder Sprache noch Zustand. Dieser Helfer fragt eine Preisquelle, die beides
// kennt, hält deren Zugang geheim und merkt sich die Antworten, damit dieselbe Karte nur einmal am Tag gefragt wird.
//
// POST /preise  { v: 1, karten: [{ cm, g, id, n, name, l }] }
//   → { v: 1, preise: [ … ] } in derselben Reihenfolge, je Karte:
//     { cm, rows: [[Reverse 0/1, [günstigster Preis je Zustand MT…PO], [Anzahl je Zustand], Obergrenze, Stand]] }
//     0 = die Quelle kennt die Karte nicht, null = gerade keine Antwort (später noch einmal fragen)
// GET /  zeigt, ob der Zugang eingetragen ist und wie viel heute schon gefragt wurde
//
// Gespeichert werden nur Preise zu Cardmarket-Nummern, nichts über Nutzer.
import { lookup, CONDS } from './tcggraph.js';

const ORIGINS = ['https://schollini.github.io'];
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const GAMES = ['pokemon', 'onepiece', 'yugioh'];
const HOUR = 3600000;
const TTL = 20 * HOUR; // Preise gelten knapp einen Tag
const TTL_NONE = 72 * HOUR; // unbekannte Karten nicht jeden Tag neu suchen
const KEEP = 60 * 24 * HOUR; // danach vergessen
const MAX_CARDS = 40;
const DAILY = 150; // Anfragen an die Quelle pro Tag, passt sicher in das Monatskontingent (je 2 von 10.000)

const cors = (origin) => (ORIGINS.includes(origin) || LOCAL.test(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : null);
const json = (data, status, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });

// ---------- Speicher (D1)

const ready = new WeakMap();
function tables(db) {
  if (!ready.has(db)) {
    ready.set(db, db.batch([
      db.prepare('CREATE TABLE IF NOT EXISTS preise (k TEXT PRIMARY KEY, at INTEGER NOT NULL, d TEXT NOT NULL)'),
      db.prepare('CREATE TABLE IF NOT EXISTS stand (k TEXT PRIMARY KEY, n INTEGER NOT NULL, t TEXT NOT NULL)'),
    ]).catch((ex) => { ready.delete(db); throw ex; }));
  }
  return ready.get(db);
}

async function readPrices(db, keys) {
  const { results } = await db.prepare(`SELECT k, at, d FROM preise WHERE k IN (${keys.map(() => '?').join(',')})`).bind(...keys).all();
  return new Map(results.map((r) => [r.k, { at: r.at, d: JSON.parse(r.d) }]));
}
const writePrices = (db, list, now) => db.batch(list.map(([k, d]) => db.prepare('INSERT INTO preise (k, at, d) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET at = excluded.at, d = excluded.d').bind(k, now, JSON.stringify(d))));

const dayKey = (now) => `tag:${new Date(now).toISOString().slice(0, 10)}`;
async function countUp(db, now) {
  const r = await db.prepare("INSERT INTO stand (k, n, t) VALUES (?, 1, '') ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n").bind(dayKey(now)).first();
  return r?.n || 0;
}
const setPause = (db, until, reason) => db.prepare("INSERT INTO stand (k, n, t) VALUES ('pause', ?, ?) ON CONFLICT(k) DO UPDATE SET n = excluded.n, t = excluded.t").bind(until, reason).run();
async function state(db, now) {
  const { results } = await db.prepare("SELECT k, n, t FROM stand WHERE k IN ('pause', ?)").bind(dayKey(now)).all();
  const get = (k) => results.find((r) => r.k === k);
  return { today: get(dayKey(now))?.n || 0, pause: get('pause')?.n || 0, reason: get('pause')?.t || '' };
}

// ---------- Anfrage

const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');
function clean(x) {
  const g = GAMES.includes(x?.g) ? x.g : '';
  const cm = Number.isSafeInteger(x?.cm) && x.cm > 0 ? x.cm : 0;
  const id = text(x?.id, 60);
  if (!g || (!cm && !id)) return null;
  return { g, cm, id, n: text(x.n, 30), name: text(x.name, 100), l: /^[a-z]{2}(-[a-z]{2})?$/.test(x.l || '') ? x.l : '' };
}
const keyOf = (x) => (x.cm ? `${x.g}:${x.cm}` : `${x.g}:id:${x.id}`);

const EMPTY = [CONDS.map(() => 0), CONDS.map(() => 0), 0, ''];
// Nur die Sprache der Karte herausgeben
function answer(o, lang) {
  if (!o) return 0;
  const rows = (o.l[lang] || []).map((r, rev) => (r || o.both ? [rev, ...(r || EMPTY)] : null)).filter(Boolean);
  return { cm: o.cm, rows };
}

async function prices(items, env, now, opts) {
  const db = env.DB;
  await tables(db);
  const keys = [...new Set(items.filter(Boolean).map(keyOf))];
  if (!keys.length) return items.map(() => 0);
  const known = await readPrices(db, keys);
  const due = keys.filter((k) => { const c = known.get(k); return !c || now - c.at > (c.d ? TTL : TTL_NONE); });
  if (due.length && env.TCGGRAPH_KEY) {
    const s = await state(db, now);
    if (s.pause < now && s.today < DAILY) {
      const ask = due.map((k) => items.find((x) => x && keyOf(x) === k));
      let problem = null;
      const res = await lookup(ask, {
        ...opts, key: env.TCGGRAPH_KEY,
        spend: async () => (await countUp(db, now)) <= DAILY,
        onError: (ex) => { problem = ex; },
      });
      const got = res.map((r, i) => [due[i], r]).filter(([, r]) => r !== undefined);
      if (got.length) await writePrices(db, got, now);
      for (const [k, d] of got) known.set(k, { at: now, d });
      // Zugang ungültig oder Guthaben leer: länger warten als bei einer kurzen Störung
      if (problem) await setPause(db, now + (problem.status === 401 || problem.status === 402 ? 30 : 3) * 60000, `${problem.status || ''} ${problem.message}`.trim());
      if (Math.random() < 0.01) await db.prepare('DELETE FROM preise WHERE at < ?').bind(now - KEEP).run();
    }
  }
  return items.map((x) => { if (!x) return 0; const c = known.get(keyOf(x)); return c ? answer(c.d, x.l) : null; });
}

export async function handle(request, env, { now = Date.now(), ...opts } = {}) {
  const url = new URL(request.url);
  const allow = cors(request.headers.get('Origin') || '');
  if (request.method === 'OPTIONS') return new Response(null, { status: allow ? 204 : 403, headers: allow ? { ...allow, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } : {} });
  if (request.method === 'GET' && url.pathname === '/') {
    await tables(env.DB);
    const s = await state(env.DB, now);
    return json({ ok: true, zugang: !!env.TCGGRAPH_KEY, heute: s.today, grenze: DAILY, ...(s.pause > now ? { pause: new Date(s.pause).toISOString(), grund: s.reason } : {}) }, 200);
  }
  if (request.method !== 'POST' || url.pathname !== '/preise') return json({ fehler: 'unbekannt' }, 404);
  if (!allow) return json({ fehler: 'nicht erlaubt' }, 403);
  if (env.LIMIT && !(await env.LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'x' })).success) return json({ fehler: 'zu viele Anfragen' }, 429, allow);
  const body = await request.text();
  let d = null;
  if (body.length <= 40000) { try { d = JSON.parse(body); } catch { /* unten */ } }
  if (d?.v !== 1 || !Array.isArray(d.karten) || d.karten.length > MAX_CARDS) return json({ fehler: 'Anfrage nicht lesbar' }, 400, allow);
  try {
    return json({ v: 1, preise: await prices(d.karten.map(clean), env, now, opts) }, 200, allow);
  } catch {
    return json({ fehler: 'gerade nicht erreichbar' }, 503, allow);
  }
}

export default { fetch: (request, env) => handle(request, env) };
