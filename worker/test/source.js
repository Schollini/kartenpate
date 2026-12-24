// Nachgestellte Preisquelle für die Tests: echte Beispielwerte (Dezember 2026) in der Form, in der die Quelle antwortet.
const row = (language, finish, conditions, extra = {}) => ({
  language, finish, truncated: false, truncatedAbove: null, nmCheapest: [], updatedAt: '2026-12-24T08:10:00.000Z',
  conditions: Object.entries(conditions).map(([condition, v]) => ({ condition, low: Array.isArray(v) ? v[0] : v, offers: Array.isArray(v) ? v[1] : 1 })), ...extra,
});
const print = (key, cardmarketId) => ({ key, externalIds: { cardmarketId } });

export const CARDS = [
  { id: 'pkm_sv3pt5_199', name: 'Charizard ex', number: '199', printings: [print('foil', 733794)], languagePrices: [
    row('DE', 'foil', { NM: [285, 14], EX: [260.99, 3], GD: [253.69, 1] }),
    row('EN', 'foil', { NM: [349.9, 30], EX: [299, 6] }, { truncated: true, truncatedAbove: 420 }),
    row('JA', 'foil', {}),
  ] },
  { id: 'pkm_swsh8_271', name: 'Gengar VMAX', number: '271', printings: [print('foil', 583024)], languagePrices: [
    row('DE', 'foil', { MT: 599, NM: [570, 6], EX: [464.61, 2], GD: 350, LP: 299, PL: 269 }),
  ] },
  { id: 'pkm_sm12_222', name: 'Reshiram & Zekrom-GX', number: '222', printings: [print('foil', 408704)], languagePrices: [
    row('DE', 'foil', { MT: 310, NM: [269, 4], EX: [144.9, 2], GD: 140, PL: 100, PO: 90 }),
  ] },
  { id: 'pkm_sv3pt5_25', name: 'Pikachu', number: '25', printings: [print('normal', 733620), print('reverse-holo', 733620)], languagePrices: [
    row('DE', 'normal', { NM: [0.02, 50] }, { truncated: true, truncatedAbove: 0.2 }),
    row('DE', 'reverse-holo', { NM: [0.06, 48], EX: [0.19, 2] }, { truncated: true, truncatedAbove: 0.6 }),
    row('EN', 'normal', { NM: [0.02, 50] }, { truncated: true, truncatedAbove: 0.15 }),
  ] },
  // Alte Doppelzeile „normal“ vom 26.11., gültig ist „foil“
  { id: 'pkm_ecard3_149', name: 'Ho-oh', number: '149', printings: [print('foil', 275407), print('reverse-holo', 275407)], languagePrices: [
    row('DE', 'normal', { NM: 1200 }, { updatedAt: '2026-11-26T04:00:00.000Z' }),
    row('DE', 'foil', { MT: 7500, NM: 1500, GD: 900, LP: 749.99, PO: 549.99 }, { updatedAt: '2026-12-10T04:00:00.000Z' }),
    row('DE', 'reverse-holo', { NM: 299, EX: 269, GD: 145, LP: 125, PL: 85, PO: 80 }, { updatedAt: '2026-12-10T04:00:00.000Z' }),
  ] },
  // Schlechterer Zustand teurer als besserer: „ab Light Played“ muss 5990 sein, nicht 8000
  { id: 'pkm_ex7_108', name: 'Torchic ★', number: '108', printings: [print('foil', 276400)], languagePrices: [
    row('EN', 'foil', { MT: 80000, NM: 11000, EX: 9500, GD: 5990, LP: 8000, PL: 7000, PO: 4000 }),
  ] },
  { id: 'op_op09_118_p2', name: 'Gol.D.Roger', number: 'OP09-118_p2', printings: [print('foil', 803005)], languagePrices: [
    row('EN', 'foil', { MT: 13000, NM: 10000 }), row('FR', 'foil', { MT: 7999, NM: 7000 }),
  ] },
  { id: 'op_op09_118', name: 'Gol.D.Roger', number: 'OP09-118', printings: [print('foil', 799349)], languagePrices: [row('EN', 'foil', { NM: 21.5 })] },
  { id: 'ygo_bp03_en130', name: 'Skelesaurus', number: 'BP03-EN130', printings: [print('normal', 268511)], languagePrices: [
    row('DE', 'normal', { NM: 3.4, EX: [1, 4] }, { truncated: true, truncatedAbove: 11.88 }),
  ] },
  // Near Mint fehlt unter den 50 günstigsten: Preis kommt aus nmCheapest oder bleibt „mehr als 0,14 €“
  { id: 'ygo_ske_043', name: 'Skill Drain', number: 'SKE-043', printings: [print('normal', 104092)], languagePrices: [
    row('DE', 'normal', { GD: 0.05, LP: 0.05, PL: 0.03, PO: 0.02 }, { truncated: true, truncatedAbove: 0.14 }),
    row('EN', 'normal', { GD: 0.05 }, { truncated: true, truncatedAbove: 0.14, nmCheapest: [0.2, 0.25] }),
  ] },
  // Nur über Name und Nummer zu finden; die übersetzte Ausgabe verweist auf die englische
  { id: 'pkm_me55c_11', name: 'Genesect-EX', number: '11', set: 'me55c', printings: [print('foil', 900011)], languagePrices: [row('DE', 'foil', { NM: 44 })] },
  { id: 'pkm_de_me55c_11', englishId: 'pkm_me55c_11', name: 'Genesect-EX', printedName: 'Genesect-EX', number: '11', set: 'me55c', language: 'DE', printings: [print('foil', 900011)], languagePrices: [] },
  { id: 'pkm_me55c_4', name: 'Charizard', number: '4', set: 'me55c', printings: [print('foil', 900004)], languagePrices: [row('DE', 'foil', { NM: 500 })] },
];

const plain = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
// Beantwortet die beiden Anfragearten des Helfers; log sammelt, was gefragt wurde
export function fakeSource({ log = [], fail = null } = {}) {
  return async (url, init) => {
    if (String(url).startsWith('https://api.tcgdex.net/')) {
      log.push('tcgdex');
      const names = { 'ecard3-149': 'Ho-oh', 'sv10.5b-060': 'Escavalier' };
      const name = names[decodeURIComponent(String(url).split('/').pop())];
      return new Response(JSON.stringify(name ? { name } : {}), { status: name ? 200 : 404 });
    }
    const { query, variables } = JSON.parse(init.body);
    log.push(Object.values(variables));
    if (init.headers.Authorization !== 'Bearer geheim') return new Response(JSON.stringify({ error: { code: 'unauthorized' } }), { status: 401 });
    if (fail) return new Response(JSON.stringify({ error: { code: fail.code } }), { status: fail.status });
    const data = {};
    for (const [k, v] of Object.entries(variables)) {
      if (k[0] === 'i') data[`a${k.slice(1)}`] = CARDS.find((c) => c.id === v) || null;
      else {
        const nodes = CARDS.filter((c) => (v.allLanguages || (c.language || 'EN') === 'EN') && (!v.name || plain(c.name).includes(plain(v.name)))
          && (!v.collectorNumber || c.number === v.collectorNumber) && (!v.set || c.set === v.set));
        data[`s${k.slice(1)}`] = { nodes };
      }
    }
    if (!/^query [AS]\(/.test(query)) throw new Error('unbekannte Anfrage');
    return new Response(JSON.stringify({ data }), { status: 200 });
  };
}
