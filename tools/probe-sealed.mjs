// Einmaliger Test: Wie sehen die Sealed-Daten von Cardmarket aus (Kategorien, Namen, Preise)?
const get = async (u) => (await fetch(u, { headers: { 'User-Agent': 'CultorTCG/1.0 (+https://schollini.github.io/kartenpate/)' } })).json();
const CM = 'https://downloads.s3.cardmarket.com/productCatalog';
for (const [game, id] of [['pokemon', 6], ['onepiece', 18], ['yugioh', 3]]) {
  const prods = (await get(`${CM}/productList/products_nonsingles_${id}.json`)).products;
  const guide = new Map((await get(`${CM}/priceGuide/price_guide_${id}.json`)).priceGuides.map((p) => [p.idProduct, p]));
  const cats = {};
  for (const p of prods) {
    const c = (cats[p.categoryName] ??= { n: 0, priced: 0, ex: [] });
    c.n++;
    if (guide.get(p.idProduct)?.trend) c.priced++;
    if (c.ex.length < 3) c.ex.push(p.name);
  }
  console.log(`\n== ${game}: ${prods.length} Produkte`);
  for (const [k, v] of Object.entries(cats).sort((a, b) => b[1].n - a[1].n)) console.log(`${String(v.n).padStart(5)} ${String(v.priced).padStart(5)}  ${k}  | ${v.ex.join(' | ')}`);
  const jp = prods.filter((p) => /japan|japanese|\(JP\)|korean|chinese/i.test(p.name));
  console.log('Japanisch/Asien im Namen:', jp.length, jp.slice(0, 4).map((p) => p.name).join(' | '));
  const exp = {};
  for (const p of prods) (exp[p.idExpansion] ??= []).push(p.name);
  console.log('Erweiterungen:', Object.keys(exp).length, Object.values(exp).slice(-3).map((l) => l.slice(0, 4).join(' / ')).join(' || '));
  console.log('Neueste:', prods.slice(-6).map((p) => `${p.name} [${p.categoryName}] ${guide.get(p.idProduct)?.trend ?? '-'}`).join(' | '));
}
for (const cat of [2, 68, 85]) {
  const groups = (await get(`https://tcgcsv.com/tcgplayer/${cat}/groups`)).results;
  console.log(`TCGCSV ${cat}: ${groups.length} Gruppen`);
}
