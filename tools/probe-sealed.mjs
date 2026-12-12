// Einmaliger Test: Welche kostenlosen Quellen für Sealed-Preise sind ohne Konto erreichbar?
const show = (s, n = 400) => String(s).slice(0, n).replace(/\s+/g, ' ');
async function tryUrl(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'CultorTCG/1.0 (+https://schollini.github.io/kartenpate/)' } });
    const text = await res.text();
    console.log(`${res.status} ${(text.length / 1024).toFixed(0)} KB ${url}`);
    if (res.ok) console.log('   ', show(text));
    return res.ok ? text : null;
  } catch (e) {
    console.log(`ERR ${url} ${e.message}`);
    return null;
  }
}
const CM = 'https://downloads.s3.cardmarket.com/productCatalog';
for (const id of [1, 3, 6, 18, 19, 20, 21, 22]) {
  await tryUrl(`${CM}/priceGuide/price_guide_${id}.json`);
  await tryUrl(`${CM}/productList/products_nonsingles_${id}.json`);
}
const cats = await tryUrl('https://tcgcsv.com/tcgplayer/categories');
if (cats) {
  const list = JSON.parse(cats).results || [];
  for (const c of list.filter((c) => /pok|one piece|yu-?gi/i.test(c.name))) console.log('CAT', c.categoryId, c.name, c.sealedLabel);
  const groups = await tryUrl('https://tcgcsv.com/tcgplayer/3/groups');
  const g = JSON.parse(groups || '{}').results?.[0];
  if (g) {
    console.log('GROUP', JSON.stringify(g));
    const prods = JSON.parse(await tryUrl(`https://tcgcsv.com/tcgplayer/3/${g.groupId}/products`) || '{}').results || [];
    const sealed = prods.filter((p) => !(p.extendedData || []).some((e) => e.name === 'Number'));
    console.log('PRODUCTS', prods.length, 'ohne Nummer', sealed.length);
    for (const p of sealed.slice(0, 5)) console.log('SEALED', JSON.stringify(p).slice(0, 600));
    const prices = JSON.parse(await tryUrl(`https://tcgcsv.com/tcgplayer/3/${g.groupId}/prices`) || '{}').results || [];
    const ids = new Set(sealed.map((p) => p.productId));
    for (const p of prices.filter((x) => ids.has(x.productId)).slice(0, 5)) console.log('PRICE', JSON.stringify(p));
  }
}
