import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/index.js';
import { idGuesses, setCode, toOffers } from '../src/tcggraph.js';
import { CARDS, fakeSource } from './source.js';
import { fakeD1 } from './d1.js';

const ORIGIN = 'https://schollini.github.io';
const NOW = Date.parse('2026-12-24T12:00:00Z');
const HOUR = 3600000;
function setup(o = {}) {
  const log = [];
  const env = { DB: fakeD1(), TCGGRAPH_KEY: 'geheim', ...o.env };
  const ask = async (karten, { now = NOW, origin = ORIGIN, fail = o.fail } = {}) => {
    const res = await handle(new Request('https://x.dev/preise', { method: 'POST', headers: { Origin: origin }, body: JSON.stringify({ v: 1, karten }) }), env, { now, fetcher: fakeSource({ log, fail }) });
    return { status: res.status, body: await res.json(), cors: res.headers.get('Access-Control-Allow-Origin') };
  };
  return { env, log, ask };
}
const card = (cm, g, id, l, extra = {}) => ({ cm, g, id, n: id.split('-').pop(), name: '', l, ...extra });

test('Preis je Zustand in der Sprache der Karte', async () => {
  const { ask, log } = setup();
  const { body, status, cors } = await ask([card(733794, 'pokemon', 'sv03.5-199', 'de'), card(583024, 'pokemon', 'swsh8-271', 'de')]);
  assert.equal(status, 200);
  assert.equal(cors, ORIGIN);
  assert.deepEqual(body.preise[0], { cm: 733794, rows: [[0, [0, 285, 260.99, 253.69, 0, 0, 0], [0, 14, 3, 1, 0, 0, 0], 0, '2026-12-24T08:10:00.000Z']] });
  assert.deepEqual(body.preise[1].rows[0][1], [599, 570, 464.61, 350, 299, 269, 0]);
  assert.equal(log.length, 1, 'zwei Karten, eine Anfrage an die Quelle');
});

test('Englisch und Deutsch derselben Karte: eine Anfrage, verschiedene Preise', async () => {
  const { ask, log } = setup();
  const { body } = await ask([card(733794, 'pokemon', 'sv03.5-199', 'en'), card(733794, 'pokemon', 'sv03.5-199', 'de'), card(733794, 'pokemon', 'sv03.5-199', 'fr')]);
  assert.equal(body.preise[0].rows[0][1][1], 349.9);
  assert.equal(body.preise[0].rows[0][3], 420, 'Obergrenze wird mitgegeben');
  assert.equal(body.preise[1].rows[0][1][1], 285);
  assert.deepEqual(body.preise[2], { cm: 733794, rows: [] }, 'keine Angebote auf Französisch bekannt');
  assert.deepEqual(log, [['pkm_sv3pt5_199']]);
});

test('Reverse Holo getrennt, auch wenn eine Ausführung in der Sprache fehlt', async () => {
  const { ask } = setup();
  const { body } = await ask([card(733620, 'pokemon', 'sv03.5-025', 'de'), card(733620, 'pokemon', 'sv03.5-025', 'en')]);
  assert.deepEqual(body.preise[0].rows.map((r) => [r[0], r[1][1], r[1][2]]), [[0, 0.02, 0], [1, 0.06, 0.19]]);
  assert.deepEqual(body.preise[1].rows.map((r) => [r[0], r[1][1]]), [[0, 0.02], [1, 0]]);
});

test('Veraltete Doppelzeilen zählen nicht', () => {
  const o = toOffers(CARDS.find((c) => c.id === 'pkm_ecard3_149'), 275407);
  assert.equal(o.l.de[0][0][1], 1500);
  assert.equal(o.l.de[1][0][1], 299);
  assert.equal(o.both, true);
});

test('Near Mint oberhalb der gelesenen Grenze', async () => {
  const { ask } = setup();
  const { body } = await ask([card(104092, 'yugioh', '1', 'de', { n: 'SKE-043' }), card(104092, 'yugioh', '1', 'en', { n: 'SKE-043' })]);
  assert.deepEqual(body.preise[0].rows[0].slice(1, 4), [[0, 0, 0, 0.05, 0.05, 0.03, 0.02], [0, 0, 0, 1, 1, 1, 1], 0.14]);
  assert.equal(body.preise[1].rows[0][1][1], 0.2);
});

test('One Piece und Yu-Gi-Oh!: richtige Ausgabe über die Cardmarket-Nummer', async () => {
  const { ask, log } = setup();
  const { body } = await ask([
    card(803005, 'onepiece', 'OP09-118_p1', 'fr', { n: 'OP09-118' }), // Zählung der Ausgaben weicht ab
    card(799349, 'onepiece', 'OP09-118', 'en', { n: 'OP09-118' }),
    card(268511, 'yugioh', '123', 'de', { n: 'BP03-DE130' }),
  ]);
  assert.equal(body.preise[0].rows[0][1][1], 7000);
  assert.equal(body.preise[1].rows[0][1][1], 21.5);
  assert.deepEqual(body.preise[2].rows[0].slice(1, 3), [[0, 3.4, 1, 0, 0, 0, 0], [0, 1, 4, 0, 0, 0, 0]]);
  assert.equal(log.length, 2);
});

test('Andere Zählung im Set: Suche über den Namen, nie der Preis einer anderen Karte', async () => {
  const { ask } = setup();
  const { body } = await ask([card(900011, 'pokemon', '30th-c-004', 'de', { name: 'Genesect EX' }), card(900099, 'pokemon', '30th-c-004', 'de', { name: 'Genesect EX' })]);
  assert.equal(body.preise[0].rows[0][1][1], 44);
  assert.equal(body.preise[1], 0);
});

test('Abweichende Cardmarket-Nummer: nur bei gleichem Namen, mit der Nummer der Quelle', async () => {
  const { ask } = setup();
  const { body } = await ask([card(362907, 'pokemon', 'ecard3-149', 'de')]);
  assert.equal(body.preise[0].cm, 275407);
  assert.equal(body.preise[0].rows[1][1][1], 299);
});

test('Zwischenspeicher: am selben Tag keine zweite Anfrage, danach wieder', async () => {
  const { ask, log } = setup();
  const x = [card(583024, 'pokemon', 'swsh8-271', 'de')];
  await ask(x);
  await ask(x, { now: NOW + 5 * HOUR });
  assert.equal(log.length, 1);
  await ask(x, { now: NOW + 21 * HOUR });
  assert.equal(log.length, 2);
});

test('Unbekannte Karte: 0, drei Tage gemerkt', async () => {
  const { ask, log } = setup();
  const x = [card(1, 'pokemon', 'xx1-1', 'de', { name: 'Gibtsnicht' })];
  assert.deepEqual((await ask(x)).body.preise, [0]);
  const n = log.length;
  await ask(x, { now: NOW + 48 * HOUR });
  assert.equal(log.length, n);
});

test('Quelle fällt aus: alte Preise bleiben, dann Pause', async () => {
  const { ask, log, env } = setup();
  const x = [card(583024, 'pokemon', 'swsh8-271', 'de')];
  await ask(x);
  const later = NOW + 30 * HOUR;
  const r = await ask([...x, card(733794, 'pokemon', 'sv03.5-199', 'de')], { now: later, fail: { status: 402, code: 'insufficient_credits' } });
  assert.equal(r.body.preise[0].rows[0][1][1], 570);
  assert.equal(r.body.preise[1], null);
  const n = log.length;
  await ask(x, { now: later + 60000 });
  assert.equal(log.length, n, 'während der Pause wird nicht gefragt');
  const h = await (await handle(new Request('https://x.dev/'), env, { now: later + 60000 })).json();
  assert.match(h.grund, /402 insufficient_credits/);
});

test('Tageslimit schützt das Guthaben', async () => {
  const { ask, log, env } = setup();
  await ask([]); await ask([card(583024, 'pokemon', 'swsh8-271', 'de')]);
  env.DB.raw.prepare('UPDATE stand SET n = 150').run();
  assert.deepEqual((await ask([card(733794, 'pokemon', 'sv03.5-199', 'de')])).body.preise, [null]);
  assert.equal(log.length, 1);
});

test('Ohne Zugang keine Anfrage, fremde Seiten und kaputte Anfragen abgelehnt', async () => {
  const { ask, log } = setup({ env: { TCGGRAPH_KEY: '' } });
  assert.deepEqual((await ask([card(583024, 'pokemon', 'swsh8-271', 'de')])).body.preise, [null]);
  assert.equal(log.length, 0);
  assert.equal((await ask([], { origin: 'https://boese.example' })).status, 403);
  assert.equal((await ask(Array.from({ length: 41 }, () => ({})))).status, 400);
  assert.deepEqual((await ask([null, { g: 'magic', cm: 5 }, { g: 'pokemon' }])).body.preise, [0, 0, 0]);
});

test('Kennungen der Quelle', () => {
  const id = (i) => idGuesses({ g: 'pokemon', id: i, cm: 1, l: 'de' })[0];
  assert.equal(id('sv03.5-025'), 'pkm_sv3pt5_25');
  assert.equal(id('swsh12.5-160'), 'pkm_swsh12pt5_160');
  assert.equal(id('swsh12.5gg-GG70'), 'pkm_swsh12pt5gg_GG70');
  assert.equal(id('swsh4.5sv-SV107'), 'pkm_swsh45sv_SV107');
  assert.equal(id('swshp-SWSH241'), 'pkm_swshp_SWSH241');
  assert.equal(id('SV2a-199'), 'pkm_ja_sv2a_199');
  assert.equal(setCode('2021swsh'), 'mcd21');
  assert.deepEqual(idGuesses({ g: 'yugioh', id: '', n: 'LOB-G001' }), ['ygo_lob_en001', 'ygo_lob_001', 'ygo_lob_g001']);
});
