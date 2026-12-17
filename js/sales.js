// Verkäufe, realisierter Gewinn & 1-Jahres-Haltefrist

export const SALES_KEY = 'karten.sales';
export const HOLDING_DAYS = 365;
const DAY_MS = 86400000;

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function defaultFmtMoney(n, cur = 'EUR') {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '–';
  return Number(n).toLocaleString('de-DE', { style: 'currency', currency: cur === 'USD' ? 'USD' : 'EUR' });
}

function defaultTodayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dayStampUtc(input) {
  if (!input) return null;
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return Date.UTC(input.getFullYear(), input.getMonth(), input.getDate(), 12, 0, 0);
  }
  if (typeof input === 'number' && Number.isFinite(input)) {
    const d = new Date(input);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0);
  }
  const str = String(input).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str);
  if (m) return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  const parsed = Date.parse(str);
  if (!Number.isFinite(parsed)) return null;
  const d = new Date(parsed);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12, 0, 0);
}

/**
 * Berechnet Haltedauer und 1-Jahres-Status ab Kaufdatum bis zum Stichtag.
 */
export function holdingInfo(buyDate, refDate = new Date()) {
  const start = dayStampUtc(buyDate);
  const end = dayStampUtc(refDate) ?? dayStampUtc(new Date());
  if (start === null || end === null) {
    return { days: null, longTerm: false, remaining: null, label: '', shortLabel: '' };
  }
  const days = Math.max(0, Math.round((end - start) / DAY_MS));
  const longTerm = days >= HOLDING_DAYS;
  const remaining = Math.max(0, HOLDING_DAYS - days);
  const label = longTerm
    ? `> 1 Jahr gehalten (${days} Tage)`
    : `Haltefrist läuft · noch ${remaining} ${remaining === 1 ? 'Tag' : 'Tage'}`;
  const shortLabel = longTerm ? '≥ 1 Jahr' : `noch ${remaining} T.`;
  return { days, longTerm, remaining, label, shortLabel };
}

/**
 * Berechnet Nettoerlös und realisierten Gewinn aus Verkaufspreis, Gebühren und Einkauf.
 */
export function calcSale({ qty = 1, buyPrice = 0, salePrice = 0, fees = 0, currency = 'EUR' } = {}) {
  const q = Math.max(1, Math.min(999, Math.round(Number(qty) || 1)));
  const unitBuy = Math.max(0, Number(buyPrice) || 0);
  const buyTotal = +(unitBuy * q).toFixed(2);
  const gross = Math.max(0, Number(salePrice) || 0);
  const fee = Math.max(0, Number(fees) || 0);
  const net = +(gross - fee).toFixed(2);
  const profit = +(net - buyTotal).toFixed(2);
  const pct = buyTotal > 0 ? +((profit / buyTotal) * 100).toFixed(1) : null;
  return {
    qty: q,
    unitBuy: +unitBuy.toFixed(2),
    buyTotal,
    gross: +gross.toFixed(2),
    fees: +fee.toFixed(2),
    net,
    profit,
    pct,
    currency: currency === 'USD' ? 'USD' : 'EUR',
  };
}

function cleanStr(v, max = 120) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function numOrZero(v, max = 1e6) {
  const n = Number(v);
  return Number.isFinite(n) && n >= -max && n <= max ? +n.toFixed(2) : 0;
}

/**
 * Bereinigt einen gespeicherten Verkaufseintrag für Store und Backup-Import.
 */
export function sanitizeSale(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = cleanStr(raw.name, 140);
  if (!name) return null;
  const qty = Math.max(1, Math.min(999, Math.round(Number(raw.qty) || 1)));
  const unitBuy = Math.max(0, numOrZero(raw.unitBuy));
  const buyTotal = +(unitBuy * qty).toFixed(2);
  const gross = Math.max(0, numOrZero(raw.gross));
  const fees = Math.max(0, numOrZero(raw.fees));
  const net = +(gross - fees).toFixed(2);
  const profit = +(net - buyTotal).toFixed(2);
  const buyDate = cleanStr(raw.buyDate, 20);
  const saleDate = cleanStr(raw.saleDate, 20) || defaultTodayISO();
  const hold = buyDate ? holdingInfo(buyDate, saleDate) : null;
  const holdingDays = Number.isFinite(Number(raw.holdingDays)) && Number(raw.holdingDays) >= 0
    ? Math.round(Number(raw.holdingDays))
    : (hold ? hold.days : null);
  const longTerm = typeof raw.longTerm === 'boolean'
    ? raw.longTerm
    : (holdingDays !== null ? holdingDays >= HOLDING_DAYS : false);
  const allowedGames = new Set(['pokemon', 'onepiece', 'yugioh']);
  return {
    id: cleanStr(raw.id, 80) || `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    cardId: cleanStr(raw.cardId, 80),
    name,
    setName: cleanStr(raw.setName, 120),
    number: cleanStr(raw.number, 32),
    game: allowedGames.has(raw.game) ? raw.game : 'pokemon',
    kind: raw.kind === 'sealed' ? 'sealed' : 'card',
    qty,
    unitBuy,
    buyTotal,
    buyDate,
    saleDate,
    gross,
    fees,
    net,
    profit,
    currency: raw.currency === 'USD' ? 'USD' : 'EUR',
    holdingDays,
    longTerm,
    note: cleanStr(raw.note, 200),
    createdAt: cleanStr(raw.createdAt, 40) || new Date().toISOString(),
  };
}

function readRaw(ls) {
  if (ls && typeof ls.get === 'function') return ls.get(SALES_KEY, []);
  try {
    if (typeof localStorage !== 'undefined') return JSON.parse(localStorage.getItem(SALES_KEY) || '[]');
  } catch { /* egal */ }
  return [];
}

function writeRaw(ls, list) {
  if (ls && typeof ls.set === 'function') { ls.set(SALES_KEY, list); return; }
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(SALES_KEY, JSON.stringify(list));
  } catch { /* egal */ }
}

export function getSales(ls) {
  const raw = readRaw(ls);
  return (Array.isArray(raw) ? raw : []).map(sanitizeSale).filter(Boolean);
}

export function saveSales(ls, list) {
  const clean = (Array.isArray(list) ? list : []).map(sanitizeSale).filter(Boolean).slice(0, 2000);
  writeRaw(ls, clean);
  return clean;
}

export function addSale(ls, sale) {
  const item = sanitizeSale(sale);
  if (!item) return null;
  const list = getSales(ls);
  list.unshift(item);
  saveSales(ls, list);
  return item;
}

export function removeSale(ls, id) {
  const list = getSales(ls);
  const next = list.filter((s) => s.id !== id);
  saveSales(ls, next);
  return next;
}

/**
 * Aggregiert realisierte Erlöse, Gebühren, Gewinn und Haltefrist-Zähler.
 */
export function salesSummary(list) {
  const items = Array.isArray(list) ? list : [];
  let totalQty = 0;
  let totalGross = 0;
  let totalFees = 0;
  let totalNet = 0;
  let totalBuy = 0;
  let totalProfit = 0;
  let longTermCount = 0;
  let shortTermCount = 0;
  let unknownTermCount = 0;
  for (const s of items) {
    if (!s) continue;
    totalQty += Number(s.qty) || 1;
    totalGross += Number(s.gross) || 0;
    totalFees += Number(s.fees) || 0;
    totalNet += Number(s.net) || 0;
    totalBuy += Number(s.buyTotal) || 0;
    totalProfit += Number(s.profit) || 0;
    if (s.holdingDays === null || s.holdingDays === undefined) unknownTermCount += 1;
    else if (s.longTerm) longTermCount += 1;
    else shortTermCount += 1;
  }
  return {
    count: items.length,
    totalQty,
    totalGross: +totalGross.toFixed(2),
    totalFees: +totalFees.toFixed(2),
    totalNet: +totalNet.toFixed(2),
    totalBuy: +totalBuy.toFixed(2),
    totalProfit: +totalProfit.toFixed(2),
    longTermCount,
    shortTermCount,
    unknownTermCount,
  };
}

/**
 * Öffnet den Dialog „Als verkauft markieren“ für eine Karte oder ein Sealed-Produkt.
 */
export function openSellSheet(ctx, cardId) {
  const c = ctx.byId(cardId);
  if (!c) return;
  const maxQty = Math.max(1, ctx.qtyOf(c));
  const unitVal = ctx.value(c);
  const unitBuy = c.buy?.price > 0 ? c.buy.price : 0;
  const buyDate = c.buy?.date || '';
  const today = ctx.todayISO();
  const sealed = ctx.isSealed(c);

  const moneyInput = (n) => (n > 0 ? n.toFixed(2).replace('.', ',') : '');

  ctx.openSheet(`
    <h2 class="sheet-title">Als verkauft markieren</h2>
    <p class="sheet-sub">${escHtml(c.name)}${c.setName ? ` · ${escHtml(c.setName)}` : ''}</p>
    ${maxQty > 1 ? `<label class="field"><span>Verkaufte Anzahl (verfügbar: ${maxQty})</span>
      <input name="qty" type="number" min="1" max="${maxQty}" step="1" value="1" inputmode="numeric"></label>` : '<input type="hidden" name="qty" value="1">'}
    <div class="field-row">
      <label class="field"><span>Verkaufspreis gesamt (€)</span>
        <input name="gross" type="text" inputmode="decimal" value="${escHtml(moneyInput(unitVal ?? 0))}" placeholder="z. B. 12,50" required></label>
      <label class="field"><span>Gebühren / Versand (€)</span>
        <input name="fees" type="text" inputmode="decimal" value="" placeholder="0,00"></label>
    </div>
    <div class="field-row">
      <label class="field"><span>Einkauf pro Stück (€)</span>
        <input name="unitBuy" type="text" inputmode="decimal" value="${escHtml(moneyInput(unitBuy))}" placeholder="${unitBuy ? '' : '0,00'}"></label>
      <label class="field"><span>Verkaufsdatum</span>
        <input name="saleDate" type="date" value="${escHtml(today)}" max="${escHtml(today)}"></label>
    </div>
    <label class="field"><span>Kaufdatum (für 1-Jahres-Haltefrist)</span>
      <input name="buyDate" type="date" value="${escHtml(buyDate)}" max="${escHtml(today)}"></label>
    <div class="sale-preview" data-preview></div>
    <label class="check-row"><input type="checkbox" name="removeFromColl" checked><span>Aus Sammlung austragen ${maxQty > 1 ? '(Anzahl wird angepasst)' : ''}</span></label>
    <div class="sheet-actions">
      <button class="btn outline" type="button" data-close>Abbrechen</button>
      <button class="btn primary" type="submit">Verkauf speichern</button>
    </div>`, (form) => {
    const qEl = form.elements.qty;
    const grossEl = form.elements.gross;
    const feesEl = form.elements.fees;
    const buyEl = form.elements.unitBuy;
    const saleDateEl = form.elements.saleDate;
    const buyDateEl = form.elements.buyDate;
    const prevEl = form.querySelector('[data-preview]');
    let manualGross = false;

    const updatePreview = () => {
      const q = Math.max(1, Math.min(maxQty, Math.round(Number(qEl.value) || 1)));
      const gross = ctx.parseEuro(grossEl.value) ?? 0;
      const fees = ctx.parseEuro(feesEl.value) ?? 0;
      const ub = ctx.parseEuro(buyEl.value) ?? 0;
      const res = calcSale({ qty: q, buyPrice: ub, salePrice: gross, fees });
      const hold = holdingInfo(buyDateEl.value, saleDateEl.value || today);
      const cls = res.profit > 0.005 ? 'up' : res.profit < -0.005 ? 'down' : '';
      const sign = res.profit > 0 ? '+' : res.profit < 0 ? '−' : '';
      const pctTxt = res.pct !== null ? ` (${res.pct > 0 ? '+' : ''}${res.pct.toFixed(1).replace('.', ',')} %)` : '';
      prevEl.innerHTML = `
        <div class="sp-row"><span>Nettoerlös</span><b>${escHtml(defaultFmtMoney(res.net))}</b></div>
        <div class="sp-row"><span>Realisierter Gewinn</span><b class="move ${cls}">${sign}${escHtml(defaultFmtMoney(Math.abs(res.profit)))}${escHtml(pctTxt)}</b></div>
        ${hold.days !== null ? `<div class="sp-row"><span>Haltedauer</span><b class="hold-tag ${hold.longTerm ? 'ok' : ''}">${escHtml(hold.label)}</b></div>` : '<div class="sp-row muted"><span>Haltedauer</span><span>Kaufdatum optional eintragen</span></div>'}`;
    };

    grossEl.addEventListener('input', () => { manualGross = true; updatePreview(); });
    qEl.addEventListener('input', () => {
      if (!manualGross && unitVal !== null) {
        const q = Math.max(1, Math.min(maxQty, Math.round(Number(qEl.value) || 1)));
        grossEl.value = moneyInput(unitVal * q);
      }
      updatePreview();
    });
    for (const el of [feesEl, buyEl, saleDateEl, buyDateEl]) el.addEventListener('input', updatePreview);
    updatePreview();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = Math.max(1, Math.min(maxQty, Math.round(Number(qEl.value) || 1)));
      const gross = ctx.parseEuro(grossEl.value);
      if (gross === null || gross < 0) {
        ctx.toast('Bitte einen gültigen Verkaufspreis eingeben.');
        grossEl.focus();
        return;
      }
      const fees = ctx.parseEuro(feesEl.value) ?? 0;
      const ub = ctx.parseEuro(buyEl.value) ?? 0;
      const sDate = saleDateEl.value || today;
      const bDate = buyDateEl.value || '';
      const calc = calcSale({ qty: q, buyPrice: ub, salePrice: gross, fees });
      const hold = holdingInfo(bDate, sDate);

      addSale(ctx.ls, {
        cardId: c.id,
        name: c.name,
        setName: c.setName || '',
        number: c.number || '',
        game: ctx.gameOf(c),
        kind: sealed ? 'sealed' : 'card',
        qty: calc.qty,
        unitBuy: calc.unitBuy,
        buyTotal: calc.buyTotal,
        buyDate: bDate,
        saleDate: sDate,
        gross: calc.gross,
        fees: calc.fees,
        net: calc.net,
        profit: calc.profit,
        currency: 'EUR',
        holdingDays: hold.days,
        longTerm: hold.longTerm,
      });

      const shouldRemove = form.elements.removeFromColl.checked;
      ctx.closeSheet();
      if (shouldRemove) {
        await ctx.applySaleInventory(c.id, q);
      } else {
        ctx.render();
      }
      ctx.toast('Verkauf gespeichert', { label: 'Alle Verkäufe', run: () => { location.hash = '#/verkaeufe'; } }, 5000);
    });
  });
}

/**
 * Rendert die Übersicht „Verkäufe & Realisierter Gewinn“ (#/verkaeufe).
 */
export function viewSales(ctx) {
  document.title = 'Verkäufe · Cultor TCG';
  const list = getSales(ctx.ls);
  const sum = salesSummary(list);
  const profitCls = sum.totalProfit > 0.005 ? 'up' : sum.totalProfit < -0.005 ? 'down' : '';
  const sign = sum.totalProfit > 0 ? '+' : sum.totalProfit < 0 ? '−' : '';

  return `
    <div class="top-bar"><button class="glass-btn" type="button" data-act="back-profile" aria-label="Zurück">${ctx.icon.back}</button></div>
    <header class="page-hero"><div>
      <p class="eyebrow">Verkaufshistorie</p>
      <h1 class="display">Verkäufe</h1>
      <p class="hero-sub">Realisierter Gewinn (nach Gebühren) und 1-Jahres-Haltefrist – getrennt vom Buchwert.</p>
    </div></header>

    <div class="sales-kpi-grid">
      <div class="sales-kpi">
        <span>Realisierter Gewinn</span>
        <b class="move ${profitCls}">${sign}${escHtml(defaultFmtMoney(Math.abs(sum.totalProfit)))}</b>
      </div>
      <div class="sales-kpi">
        <span>Nettoerlös</span>
        <b>${escHtml(defaultFmtMoney(sum.totalNet))}</b>
      </div>
      <div class="sales-kpi">
        <span>Haltefrist ≥ 1 Jahr</span>
        <b>${sum.longTermCount} <small>von ${sum.longTermCount + sum.shortTermCount} mit Datum</small></b>
      </div>
      <div class="sales-kpi">
        <span>Gebühren gesamt</span>
        <b>${escHtml(defaultFmtMoney(sum.totalFees))}</b>
      </div>
    </div>

    ${list.length ? `<div class="sales-list">
      ${list.map((s) => {
        const cls = s.profit > 0.005 ? 'up' : s.profit < -0.005 ? 'down' : '';
        const sgn = s.profit > 0 ? '+' : s.profit < 0 ? '−' : '';
        const holdTag = s.holdingDays !== null
          ? `<span class="hold-pill ${s.longTerm ? 'ok' : ''}">${s.longTerm ? `≥ 1 Jahr (${s.holdingDays} T.)` : `${s.holdingDays} T. gehalten`}</span>`
          : '';
        return `<article class="sale-card">
          <div class="sale-top">
            <div>
              <strong>${escHtml(s.name)}</strong>
              <div class="sale-meta">${s.qty > 1 ? `${s.qty}× · ` : ''}${escHtml(s.setName || 'Einzelverkauf')} · ${escHtml(ctx.fmtDate(s.saleDate))}</div>
            </div>
            <button class="icon-btn" type="button" data-act="sale-del" data-id="${escHtml(s.id)}" aria-label="${escHtml(s.name)} aus Verkäufen entfernen">${ctx.icon.trash}</button>
          </div>
          <div class="sale-nums">
            <span>Erlös ${escHtml(defaultFmtMoney(s.gross))}${s.fees > 0 ? ` − ${escHtml(defaultFmtMoney(s.fees))} Geb.` : ''}</span>
            <span>Einkauf ${escHtml(defaultFmtMoney(s.buyTotal))}</span>
            <b class="move ${cls}">${sgn}${escHtml(defaultFmtMoney(Math.abs(s.profit)))}</b>
          </div>
          ${holdTag ? `<div class="sale-foot">${holdTag}</div>` : ''}
        </article>`;
      }).join('')}
    </div>
    <p class="muted small" style="margin-top:16px">Hinweis: Die Haltedauer-Anzeige dient nur deiner eigenen Übersicht und ersetzt keine steuerliche Beratung.</p>`
    : `<div class="empty"><div class="empty-art">${ctx.icon.tag}</div><h2>Noch keine Verkäufe</h2>
      <p>Öffne in deiner Sammlung eine Karte oder ein Sealed-Produkt und tippe auf „Als verkauft markieren“.</p></div>`}`;
}
