// Fairer Tausch-Rechner (offline am Tisch): eigene Karten links, Karten des Gegenübers rechts,
// Live-Wertdifferenz in Euro und sauberes Umbuchen in die Sammlung.
import * as Games from './games.js';
import { icon } from './icons.js';
import * as FriendsNet from './friends-net.js';

const TRADES_KEY = 'karten.trades';
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// ---------- Reine Berechnung & Verlauf (auch in Node testbar)

export function calcTrade({ give = [], get = [], giveCash = 0, getCash = 0 } = {}) {
  const giveTotal = round2(give.reduce((s, it) => s + Math.max(0, Number(it?.eur) || 0) * Math.max(1, Math.round(Number(it?.qty) || 1)), 0));
  const getTotal = round2(get.reduce((s, it) => s + Math.max(0, Number(it?.eur) || 0) * Math.max(1, Math.round(Number(it?.qty) || 1)), 0));
  const gCash = Math.max(0, round2(giveCash));
  const rCash = Math.max(0, round2(getCash));
  const netGive = round2(giveTotal + gCash);
  const netGet = round2(getTotal + rCash);
  const diff = round2(netGet - netGive);
  let verdict = 'empty';
  if (give.length || get.length || gCash > 0 || rCash > 0) {
    const tol = Math.max(0.5, Math.max(netGive, netGet) * 0.05);
    verdict = Math.abs(diff) <= tol ? 'fair' : diff > 0 ? 'up' : 'down';
  }
  return { giveTotal, getTotal, giveCash: gCash, getCash: rCash, netGive, netGet, diff, verdict };
}

export function getTradeHistory() {
  if (typeof localStorage === 'undefined') return [];
  try {
    const list = JSON.parse(localStorage.getItem(TRADES_KEY) || '[]');
    return Array.isArray(list) ? list.filter((x) => x && typeof x.id === 'string') : [];
  } catch {
    return [];
  }
}

export function clearTradeHistory() {
  if (typeof localStorage === 'undefined') return;
  try { localStorage.removeItem(TRADES_KEY); } catch { /* egal */ }
}

function saveTradeEntry(entry) {
  if (typeof localStorage === 'undefined') return;
  try {
    const next = [entry, ...getTradeHistory()].slice(0, 50);
    localStorage.setItem(TRADES_KEY, JSON.stringify(next));
  } catch { /* Speicher voll */ }
}

export async function applyTradeToCollection(tradeDraft, hooks) {
  const { byId, qtyOf, putCard, deleteCard, addReceivedCard } = hooks;
  const calc = calcTrade(tradeDraft);
  for (const item of tradeDraft.give || []) {
    const c = byId(item.cardId);
    if (!c) continue;
    const cur = qtyOf(c);
    const take = Math.max(1, Math.round(Number(item.qty) || 1));
    if (cur > take) {
      c.qty = cur - take;
      await putCard(c);
    } else {
      await deleteCard(c.id);
    }
  }
  for (const item of tradeDraft.get || []) {
    await addReceivedCard(item);
  }
  const entry = {
    id: `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    at: new Date().toISOString(),
    partner: String(tradeDraft.partnerName || '').slice(0, 60),
    give: (tradeDraft.give || []).map((x) => ({ name: x.name, qty: x.qty, eur: x.eur })),
    get: (tradeDraft.get || []).map((x) => ({ name: x.name, qty: x.qty, eur: x.eur })),
    giveTotal: calc.giveTotal,
    getTotal: calc.getTotal,
    giveCash: calc.giveCash,
    getCash: calc.getCash,
    diff: calc.diff,
  };
  saveTradeEntry(entry);
  return entry;
}

// ---------- Aktiver Tausch-Entwurf

let draft = { partnerId: '', partnerName: '', give: [], get: [], giveCash: 0, getCash: 0 };

export function getDraft() { return draft; }
export function clearDraft() {
  draft = { partnerId: '', partnerName: '', give: [], get: [], giveCash: 0, getCash: 0 };
}
export function setPartner(id, name = '') {
  draft.partnerId = id || '';
  draft.partnerName = String(name || '').trim().slice(0, 60);
}

export function addGiveCard(card, eurVal, maxQty, thumbUrl = '') {
  if (!card?.id) return;
  const max = Math.max(1, Math.round(Number(maxQty) || 1));
  const hit = draft.give.find((x) => x.cardId === card.id);
  if (hit) {
    hit.qty = Math.min(max, hit.qty + 1);
    return;
  }
  draft.give.push({
    cardId: card.id,
    name: card.name || 'Karte',
    game: card.game || 'pokemon',
    kind: card.kind === 'sealed' ? 'sealed' : 'card',
    setName: card.setName || '',
    image: thumbUrl || card.imageSmall || card.image || '',
    eur: Number.isFinite(eurVal) && eurVal >= 0 ? round2(eurVal) : null,
    qty: 1,
    maxQty: max,
  });
}

export function friendMatchKey(card) {
  return `${card?.game || 'pokemon'}:${card?.tcgId || card?.cmId || card?.code || card?.name || ''}`;
}

/**
 * Schaltet eine eigene Karte im Tausch-Entwurf um (hinzufügen oder komplett abwählen).
 */
export function toggleGiveCard(card, eurVal, maxQty, thumbUrl = '') {
  if (!card?.id) return null;
  const idx = draft.give.findIndex((x) => x.cardId === card.id);
  if (idx >= 0) {
    draft.give.splice(idx, 1);
    return 'removed';
  }
  addGiveCard(card, eurVal, maxQty, thumbUrl);
  return 'added';
}

/**
 * Ändert die Stückzahl einer gewählten eigenen Karte; bei <= 0 wird sie entfernt.
 */
export function adjustGiveCard(cardId, delta) {
  const idx = draft.give.findIndex((x) => x.cardId === cardId);
  if (idx < 0) return;
  const it = draft.give[idx];
  const next = it.qty + Number(delta || 0);
  if (next <= 0) draft.give.splice(idx, 1);
  else it.qty = it.maxQty ? Math.min(it.maxQty, next) : next;
}

export function addGetItem(item) {
  if (!item?.name) return;
  const key = item.matchKey || '';
  const hit = key ? draft.get.find((x) => x.matchKey && x.matchKey === key) : null;
  if (hit) {
    hit.qty += Math.max(1, Math.round(Number(item.qty) || 1));
    return;
  }
  draft.get.push({
    matchKey: key,
    name: String(item.name).slice(0, 120),
    game: item.game || 'pokemon',
    kind: item.kind === 'sealed' ? 'sealed' : 'card',
    setName: item.setName || '',
    image: item.imageSmall || item.image || '',
    eur: Number.isFinite(item.eur) && item.eur >= 0 ? round2(item.eur) : null,
    qty: Math.max(1, Math.round(Number(item.qty) || 1)),
    detail: item.detail || null,
    raw: item.raw || null,
  });
}

export function addFriendCardToTrade(friend, card, eurVal) {
  if (friend && !draft.partnerId) {
    setPartner(friend.id, friend.alias || friend.snap?.profile?.name || friend.name || 'Freund');
  }
  addGetItem({
    matchKey: friendMatchKey(card),
    name: card.name,
    game: card.game || 'pokemon',
    kind: card.kind === 'sealed' ? 'sealed' : 'card',
    setName: card.setName || '',
    image: FriendsNet.friendCardImages(card, 'low')[0] || '',
    eur: eurVal,
    qty: 1,
    raw: card,
  });
}

/**
 * Schaltet eine Freundes-Karte auf der „Ich bekomme“-Seite um (hinzufügen oder abwählen).
 */
export function toggleFriendCard(friend, card, eurVal) {
  const key = friendMatchKey(card);
  const idx = draft.get.findIndex((x) => x.matchKey === key);
  if (idx >= 0) {
    draft.get.splice(idx, 1);
    return 'removed';
  }
  addFriendCardToTrade(friend, card, eurVal);
  return 'added';
}

/**
 * Ändert die Stückzahl einer gewählten Karte per matchKey; bei <= 0 wird sie entfernt.
 */
export function adjustGetByKey(matchKey, delta, maxQty = 0) {
  const idx = draft.get.findIndex((x) => x.matchKey === matchKey);
  if (idx < 0) return;
  const it = draft.get[idx];
  const next = it.qty + Number(delta || 0);
  if (next <= 0) draft.get.splice(idx, 1);
  else it.qty = maxQty > 0 ? Math.min(maxQty, next) : next;
}

export function setItemQty(side, idx, delta) {
  const list = side === 'give' ? draft.give : draft.get;
  const it = list[Number(idx)];
  if (!it) return;
  const next = it.qty + Number(delta || 0);
  if (next < 1) return;
  it.qty = it.maxQty ? Math.min(it.maxQty, next) : next;
}

export function setItemEur(side, idx, eur) {
  const list = side === 'give' ? draft.give : draft.get;
  const it = list[Number(idx)];
  if (!it) return;
  it.eur = Number.isFinite(eur) && eur >= 0 ? round2(eur) : null;
}

export function removeItem(side, idx) {
  const list = side === 'give' ? draft.give : draft.get;
  const i = Number(idx);
  if (i >= 0 && i < list.length) list.splice(i, 1);
}

export function setCash(giveCash, getCash) {
  draft.giveCash = Math.max(0, round2(giveCash));
  draft.getCash = Math.max(0, round2(getCash));
}

// ---------- Ansicht & Blätter

function itemRowHtml(it, side, idx, ctx) {
  const img = it.image
    ? ctx.cardImg([it.image], it.name)
    : `<div class="card-img ph" aria-hidden="true">${it.kind === 'sealed' ? icon.box : icon.card}</div>`;
  const unitEur = Number.isFinite(it.eur) ? it.eur : null;
  const totalEur = unitEur != null ? round2(unitEur * it.qty) : null;
  return `<div class="tr-item">
    <span class="tr-thumb">${img}</span>
    <span class="tr-meta">
      <b>${esc(it.name)}</b>
      <span class="tr-sub">${esc([Games.gameName(it.game), it.setName].filter(Boolean).join(' · '))}</span>
      <button class="tr-price-btn" type="button" data-act="tr-price" data-side="${side}" data-i="${idx}">
        ${totalEur != null ? `${esc(ctx.fmtMoney(totalEur))}${it.qty > 1 ? ` (${esc(ctx.fmtMoney(unitEur))} / Stk.)` : ''}` : 'Preis eintragen'}
      </button>
    </span>
    <span class="tr-ctrl">
      <button class="icon-btn" type="button" data-act="tr-qty" data-side="${side}" data-i="${idx}" data-d="-1" ${it.qty <= 1 ? 'disabled' : ''} aria-label="Weniger">${icon.minus}</button>
      <span class="tr-q">${it.qty}</span>
      <button class="icon-btn" type="button" data-act="tr-qty" data-side="${side}" data-i="${idx}" data-d="1" ${it.maxQty && it.qty >= it.maxQty ? 'disabled' : ''} aria-label="Mehr">${icon.plus}</button>
      <button class="icon-btn tr-del" type="button" data-act="tr-remove" data-side="${side}" data-i="${idx}" aria-label="Entfernen">${icon.close}</button>
    </span>
  </div>`;
}

export function viewTrade(partnerArg, ctx) {
  if (typeof document !== 'undefined') document.title = 'Tausch-Rechner · Cultor TCG';
  if (partnerArg) {
    const f = FriendsNet.getFriend(partnerArg);
    if (f && draft.partnerId !== f.id) {
      setPartner(f.id, f.alias || f.snap?.profile?.name || f.name || 'Freund');
    }
  }
  const c = calcTrade(draft);
  const verdictLabel = c.verdict === 'empty'
    ? 'Karten hinzufügen'
    : c.verdict === 'fair'
      ? 'Ausgeglichen'
      : c.diff > 0
        ? `+${ctx.fmtMoney(c.diff)} für dich`
        : `${ctx.fmtMoney(c.diff)} für dich`;
  const hasItems = draft.give.length > 0 || draft.get.length > 0;
  const history = getTradeHistory();
  const hasFriends = FriendsNet.hasFriends();

  return `
    <div class="top-bar">
      <a class="glass-btn" href="${draft.partnerId ? `#/freund/${encodeURIComponent(draft.partnerId)}` : '#/freunde'}" aria-label="Zurück">${icon.back}</a>
      ${hasItems || c.giveCash > 0 || c.getCash > 0 ? '<button class="link-btn" type="button" data-act="tr-clear">Leeren</button>' : ''}
    </div>
    <header class="page-hero"><div>
      <h1 class="display">Tausch-Rechner</h1>
      <button class="tr-partner-btn" type="button" data-act="tr-partner">
        ${icon.users}<span>${draft.partnerName ? `Tausch mit ${esc(draft.partnerName)}` : 'Tauschpartner wählen (optional)'}</span>${icon.chevron}
      </button>
    </div></header>

    <div class="tr-balance verdict-${c.verdict}">
      <div class="tr-bal-cols">
        <div class="tr-col"><small>Ich gebe</small><b>${esc(ctx.fmtMoney(c.netGive))}</b>${c.giveCash > 0 ? `<span>inkl. ${esc(ctx.fmtMoney(c.giveCash))} bar</span>` : ''}</div>
        <div class="tr-vs">${icon.swap}</div>
        <div class="tr-col right"><small>Ich bekomme</small><b>${esc(ctx.fmtMoney(c.netGet))}</b>${c.getCash > 0 ? `<span>inkl. ${esc(ctx.fmtMoney(c.getCash))} bar</span>` : ''}</div>
      </div>
      <div class="tr-verdict-row">
        ${c.verdict === 'empty'
          ? `<button class="tr-verdict tr-verdict-btn" type="button" data-act="tr-add-own">${icon.plus}Karten hinzufügen</button>`
          : `<span class="tr-verdict">${esc(verdictLabel)}</span>`}
        <button class="link-btn" type="button" data-act="tr-cash">${c.giveCash > 0 || c.getCash > 0 ? 'Bar-Ausgleich ändern' : '+ Bar-Ausgleich'}</button>
      </div>
    </div>

    <p class="muted small price-note">Preise: Cardmarket, einmal am Tag abgeglichen (bei manchen Karten TCGplayer).</p>

    <section class="tr-sec">
      <div class="tr-sec-head">
        <h2 class="sub-title">Ich gebe <span class="count">${draft.give.reduce((n, x) => n + x.qty, 0)}</span></h2>
        <button class="btn outline sm" type="button" data-act="tr-add-own">${icon.plus}Sammlung</button>
      </div>
      ${draft.give.length ? `<div class="tr-list">${draft.give.map((it, i) => itemRowHtml(it, 'give', i, ctx)).join('')}</div>`
        : '<p class="muted small">Wähle Karten aus deinen Doppelten oder deiner Sammlung.</p>'}
    </section>

    <section class="tr-sec">
      <div class="tr-sec-head">
        <h2 class="sub-title">Ich bekomme <span class="count">${draft.get.reduce((n, x) => n + x.qty, 0)}</span></h2>
        <div class="tr-add-btns">
          <button class="btn outline sm" type="button" data-act="tr-add-search">${icon.search}Suchen</button>
          ${hasFriends ? `<button class="btn outline sm" type="button" data-act="tr-add-friend">${icon.users}Freund</button>` : ''}
          <button class="btn outline sm" type="button" data-act="tr-add-manual">${icon.plus}Manuell</button>
        </div>
      </div>
      ${draft.get.length ? `<div class="tr-list">${draft.get.map((it, i) => itemRowHtml(it, 'get', i, ctx)).join('')}</div>`
        : '<p class="muted small">Füge Karten hinzu, die dein Tauschpartner dir gibt.</p>'}
    </section>

    <div class="btn-col" style="margin-top:22px">
      <button class="btn primary block" type="button" data-act="tr-commit" ${hasItems ? '' : 'disabled'}>${icon.check}Tausch abschließen &amp; umbuchen</button>
    </div>

    ${history.length ? `<section class="tr-sec">
      <div class="tr-sec-head">
        <h2 class="sub-title">Letzte Tausche <span class="count">${history.length}</span></h2>
        <button class="link-btn danger" type="button" data-act="tr-history-clear">Leeren</button>
      </div>
      <div class="tr-hist-list">${history.slice(0, 12).map((h) => `
        <div class="tr-hist-row">
          <div class="tr-hr-top"><b>${esc(h.partner || 'Tausch')}</b><span>${esc(ctx.fmtDate(h.at, { day: 'numeric', month: 'numeric', year: 'numeric' }))}</span></div>
          <div class="tr-hr-sub">Abgegeben: ${esc((h.give || []).map((x) => `${x.qty}× ${x.name}`).join(', ') || '–')}</div>
          <div class="tr-hr-sub">Bekommen: ${esc((h.get || []).map((x) => `${x.qty}× ${x.name}`).join(', ') || '–')}</div>
        </div>`).join('')}</div>
    </section>` : ''}`;
}

export function openPickOwnSheet(ctx) {
  let mode = 'dups'; // 'dups' | 'albums' | 'all'
  let albumId = ctx.albums?.[0]?.id || '';
  let q = '';

  const filtered = () => {
    let base;
    if (mode === 'dups') base = ctx.cards.filter((c) => ctx.qtyOf(c) > 1);
    else if (mode === 'albums') {
      const a = ctx.albums.find((x) => x.id === albumId);
      const set = new Set(a?.cardIds || []);
      base = ctx.cards.filter((c) => set.has(c.id));
    } else base = ctx.cards;
    const t = q.trim().toLowerCase();
    if (t) base = base.filter((c) => `${c.name} ${c.setName || ''} ${c.localId || ''}`.toLowerCase().includes(t));
    return base.slice(0, 80);
  };

  const renderRows = (box, doneBtn) => {
    const list = filtered();
    const chosen = new Map(draft.give.map((x) => [x.cardId, x.qty]));
    const totalPicked = draft.give.reduce((n, x) => n + x.qty, 0);
    if (doneBtn) doneBtn.textContent = totalPicked ? `Fertig (${totalPicked} gewählt)` : 'Fertig';
    box.innerHTML = list.length
      ? list.map((c) => {
        const eur = ctx.value(c);
        const curQty = chosen.get(c.id) || 0;
        const max = ctx.qtyOf(c);
        const thumb = ctx.thumbSrc(c);
        const imgHtml = c.kind === 'sealed' && !thumb.length
          ? `<span class="sealed-ph">${icon.box}</span>`
          : ctx.cardImg(thumb, c.name);
        const ctrlHtml = curQty > 0
          ? (max > 1
            ? `<span class="pick-step">
                <button class="icon-btn" type="button" data-pick-id="${esc(c.id)}" data-pick-step="-1" aria-label="${curQty === 1 ? 'Abwählen' : 'Weniger'}">${icon.minus}</button>
                <span class="tr-q">${curQty}</span>
                <button class="icon-btn" type="button" data-pick-id="${esc(c.id)}" data-pick-step="1" ${curQty >= max ? 'disabled' : ''} aria-label="Mehr">${icon.plus}</button>
              </span>`
            : `<span class="pick-badge on" aria-hidden="true">${icon.check}</span>`)
          : `<span class="pick-badge" aria-hidden="true">${icon.plus}</span>`;
        return `<div class="sealed-row pick-row${curQty ? ' is-picked' : ''}" role="button" tabindex="0" aria-pressed="${curQty > 0}" data-pick-id="${esc(c.id)}">
          ${imgHtml}
          <span class="sr-text">
            <b>${esc(c.name)}</b>
            <span>${esc([Games.gameName(ctx.gameOf(c)), c.setName, `×${max}`, eur != null ? ctx.fmtMoney(eur) : ''].filter(Boolean).join(' · '))}</span>
          </span>
          <span class="pick-ctrl">${ctrlHtml}</span>
        </div>`;
      }).join('')
      : '<p class="muted small" style="padding:12px 0">Keine passenden Karten gefunden.</p>';
  };

  ctx.openSheet(`
    <h2 class="sheet-title">Aus meiner Sammlung</h2>
    <div class="fr-presets" data-modes>
      <button class="fr-preset on" type="button" data-m="dups">Doppelte</button>
      ${ctx.albums?.length ? '<button class="fr-preset" type="button" data-m="albums">Alben</button>' : ''}
      <button class="fr-preset" type="button" data-m="all">Alle</button>
    </div>
    ${ctx.albums?.length ? `<select name="album" hidden>${ctx.albums.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select>` : ''}
    <input type="search" name="q" placeholder="Nach Name oder Set filtern …" autocomplete="off">
    <div class="sealed-list" data-list></div>
    <div class="sheet-actions single"><button class="btn primary" type="button" data-close data-done>Fertig</button></div>`, (form) => {
    const listBox = form.querySelector('[data-list]');
    const albumSel = form.querySelector('[name="album"]');
    const modeBtns = form.querySelectorAll('[data-m]');
    const doneBtn = form.querySelector('[data-done]');
    const update = () => {
      modeBtns.forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
      if (albumSel) albumSel.hidden = mode !== 'albums';
      renderRows(listBox, doneBtn);
    };
    modeBtns.forEach((b) => b.addEventListener('click', () => { mode = b.dataset.m; update(); }));
    albumSel?.addEventListener('change', () => { albumId = albumSel.value; update(); });
    form.q.addEventListener('input', () => { q = form.q.value; renderRows(listBox, doneBtn); });
    const handlePick = (target) => {
      const stepBtn = target.closest('[data-pick-step]');
      if (stepBtn) {
        adjustGiveCard(stepBtn.dataset.pickId, Number(stepBtn.dataset.pickStep));
        renderRows(listBox, doneBtn);
        ctx.render();
        return;
      }
      const row = target.closest('.pick-row[data-pick-id]');
      if (!row) return;
      const c = ctx.cards.find((x) => x.id === row.dataset.pickId);
      if (!c) return;
      const thumb = ctx.thumbSrc(c);
      toggleGiveCard(c, ctx.value(c), ctx.qtyOf(c), thumb[0] || '');
      renderRows(listBox, doneBtn);
      ctx.render();
    };
    listBox.addEventListener('click', (e) => handlePick(e.target));
    listBox.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('pick-row')) {
        e.preventDefault();
        handlePick(e.target);
      }
    });
    update();
  });
}

export function openPickFriendSheet(ctx) {
  const friends = FriendsNet.getFriends().filter((f) => f.ready && f.snap && f.snap.sharing !== false);
  if (!friends.length) {
    ctx.toast('Gerade teilt noch kein verbundener Freund Karten.');
    return;
  }
  let fid = friends.some((f) => f.id === draft.partnerId) ? draft.partnerId : friends[0].id;
  let q = '';

  const poolFor = (f) => {
    const snap = f?.snap;
    if (!snap) return [];
    const seen = new Set();
    const out = [];
    const push = (c) => {
      const k = friendMatchKey(c);
      if (seen.has(k)) return;
      seen.add(k);
      out.push(c);
    };
    (snap.dups || []).forEach(push);
    (snap.albums || []).forEach((a) => (a.cards || []).forEach(push));
    Object.values(snap.showcase || {}).forEach((arr) => arr.forEach(push));
    Object.values(snap.showcaseMore || {}).forEach((rows) => rows.forEach((arr) => arr.forEach(push)));
    const t = q.trim().toLowerCase();
    return (t ? out.filter((c) => `${c.name} ${c.setName || ''}`.toLowerCase().includes(t)) : out).slice(0, 80);
  };

  const renderRows = (box, doneBtn) => {
    const f = friends.find((x) => x.id === fid);
    const list = poolFor(f);
    const chosen = new Map(draft.get.filter((x) => x.matchKey).map((x) => [x.matchKey, x.qty]));
    const totalPicked = draft.get.reduce((n, x) => n + x.qty, 0);
    if (doneBtn) doneBtn.textContent = totalPicked ? `Fertig (${totalPicked} gewählt)` : 'Fertig';
    box.innerHTML = list.length
      ? list.map((c, idx) => {
        const eur = c.price?.value != null ? Games.toEur(c.price.value, c.price.currency) : null;
        const mKey = friendMatchKey(c);
        const curQty = chosen.get(mKey) || 0;
        const max = Math.max(1, Number(c.tradeQty) || 1);
        const ctrlHtml = curQty > 0
          ? (max > 1
            ? `<span class="pick-step">
                <button class="icon-btn" type="button" data-fstep="-1" data-fk="${esc(mKey)}" data-fmax="${max}" aria-label="${curQty === 1 ? 'Abwählen' : 'Weniger'}">${icon.minus}</button>
                <span class="tr-q">${curQty}</span>
                <button class="icon-btn" type="button" data-fstep="1" data-fk="${esc(mKey)}" data-fmax="${max}" ${curQty >= max ? 'disabled' : ''} aria-label="Mehr">${icon.plus}</button>
              </span>`
            : `<span class="pick-badge on" aria-hidden="true">${icon.check}</span>`)
          : `<span class="pick-badge" aria-hidden="true">${icon.plus}</span>`;
        return `<div class="sealed-row pick-row${curQty ? ' is-picked' : ''}" role="button" tabindex="0" aria-pressed="${curQty > 0}" data-fi="${idx}">
          ${FriendsNet.friendCardImages(c, 'low').length ? ctx.cardImg(FriendsNet.friendCardImages(c, 'low'), c.name) : `<span class="sealed-ph">${icon.card}</span>`}
          <span class="sr-text">
            <b>${esc(c.name)}</b>
            <span>${esc([Games.gameName(c.game), c.setName, c.tradeQty ? `×${c.tradeQty}` : '', eur != null ? ctx.fmtMoney(eur) : ''].filter(Boolean).join(' · '))}</span>
          </span>
          <span class="pick-ctrl">${ctrlHtml}</span>
        </div>`;
      }).join('')
      : '<p class="muted small" style="padding:12px 0">Keine freigegebenen Karten bei diesem Freund.</p>';
    box._curList = list;
    box._curFriend = f;
  };

  ctx.openSheet(`
    <h2 class="sheet-title">Karte von Freund</h2>
    <label class="field"><span>Freund</span>
      <select name="fid">${friends.map((f) => `<option value="${esc(f.id)}" ${f.id === fid ? 'selected' : ''}>${esc(f.alias || f.snap?.profile?.name || f.name)}</option>`).join('')}</select>
    </label>
    <input type="search" name="q" placeholder="Nach Name oder Set filtern …" autocomplete="off">
    <div class="sealed-list" data-list></div>
    <div class="sheet-actions single"><button class="btn primary" type="button" data-close data-done>Fertig</button></div>`, (form) => {
    const box = form.querySelector('[data-list]');
    const doneBtn = form.querySelector('[data-done]');
    form.fid.addEventListener('change', () => { fid = form.fid.value; renderRows(box, doneBtn); });
    form.q.addEventListener('input', () => { q = form.q.value; renderRows(box, doneBtn); });
    const handlePick = (target) => {
      const stepBtn = target.closest('[data-fstep]');
      if (stepBtn) {
        adjustGetByKey(stepBtn.dataset.fk, Number(stepBtn.dataset.fstep), Number(stepBtn.dataset.fmax));
        renderRows(box, doneBtn);
        ctx.render();
        return;
      }
      const row = target.closest('.pick-row[data-fi]');
      if (!row) return;
      const c = box._curList?.[Number(row.dataset.fi)];
      const f = box._curFriend;
      if (!c) return;
      const eur = c.price?.value != null ? Games.toEur(c.price.value, c.price.currency) : null;
      toggleFriendCard(f, c, eur);
      renderRows(box, doneBtn);
      ctx.render();
    };
    box.addEventListener('click', (e) => handlePick(e.target));
    box.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('pick-row')) {
        e.preventDefault();
        handlePick(e.target);
      }
    });
    renderRows(box, doneBtn);
  });
}

export function openManualGetSheet(ctx) {
  ctx.openSheet(`
    <h2 class="sheet-title">Karte manuell eintragen</h2>
    <label class="field"><span>Name</span><input name="name" placeholder="z. B. Glurak ex" required maxlength="100"></label>
    <label class="field"><span>Spiel</span>
      <select name="game">${Games.GAMES.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select>
    </label>
    <label class="field"><span>Wert in Euro (optional)</span><input name="eur" inputmode="decimal" placeholder="z. B. 12,50"></label>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Hinzufügen</button></div>`, (form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = form.name.value.trim();
      if (!name) return;
      const eur = ctx.parseEuro(form.eur.value);
      addGetItem({ name, game: form.game.value, eur, qty: 1 });
      ctx.closeSheet();
      ctx.render();
    });
  });
}

export function openCashSheet(ctx) {
  ctx.openSheet(`
    <h2 class="sheet-title">Bar-Ausgleich</h2>
    <p class="sheet-sub">Wenn eine Seite zusätzlich Geld dazulegt (in Euro).</p>
    <label class="field"><span>Ich zahle drauf (€)</span><input name="giveCash" inputmode="decimal" value="${draft.giveCash ? esc(String(draft.giveCash).replace('.', ',')) : ''}" placeholder="0,00"></label>
    <label class="field"><span>Gegenüber zahlt drauf (€)</span><input name="getCash" inputmode="decimal" value="${draft.getCash ? esc(String(draft.getCash).replace('.', ',')) : ''}" placeholder="0,00"></label>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Übernehmen</button></div>`, (form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      setCash(ctx.parseEuro(form.giveCash.value) || 0, ctx.parseEuro(form.getCash.value) || 0);
      ctx.closeSheet();
      ctx.render();
    });
  });
}

export function openEditPriceSheet(side, idx, ctx) {
  const list = side === 'give' ? draft.give : draft.get;
  const it = list[Number(idx)];
  if (!it) return;
  ctx.openSheet(`
    <h2 class="sheet-title">Preis anpassen</h2>
    <p class="sheet-sub">${esc(it.name)} (pro Stück in Euro)</p>
    <label class="field"><span>Wert (€)</span><input name="eur" inputmode="decimal" value="${it.eur != null ? esc(String(it.eur).replace('.', ',')) : ''}" placeholder="z. B. 8,50" autofocus></label>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Speichern</button></div>`, (form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      setItemEur(side, idx, ctx.parseEuro(form.eur.value));
      ctx.closeSheet();
      ctx.render();
    });
  });
}

export function openPartnerSheet(ctx) {
  const friends = FriendsNet.getFriends();
  ctx.openSheet(`
    <h2 class="sheet-title">Tauschpartner</h2>
    ${friends.length ? `<div class="set-list" style="margin-bottom:10px">${friends.map((f) => {
      const n = f.alias || f.snap?.profile?.name || f.name || 'Freund';
      return `<button class="set-row" type="button" data-pf="${esc(f.id)}" data-pn="${esc(n)}"><span class="k">${icon.users}${esc(n)}</span><span class="v">${draft.partnerId === f.id ? icon.check : ''}</span></button>`;
    }).join('')}</div>` : ''}
    <label class="field"><span>Oder freier Name</span><input name="name" value="${esc(!draft.partnerId ? draft.partnerName : '')}" placeholder="z. B. Flohmarkt oder Max" maxlength="40"></label>
    <div class="sheet-actions"><button class="btn outline" type="button" data-clear>Ohne Namen</button><button class="btn primary" type="submit">Übernehmen</button></div>`, (form) => {
    form.querySelectorAll('[data-pf]').forEach((b) => b.addEventListener('click', () => {
      setPartner(b.dataset.pf, b.dataset.pn);
      ctx.closeSheet();
      ctx.render();
    }));
    form.querySelector('[data-clear]').addEventListener('click', () => {
      setPartner('', '');
      ctx.closeSheet();
      ctx.render();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      setPartner('', form.name.value.trim());
      ctx.closeSheet();
      ctx.render();
    });
  });
}
