// Oberfläche & Privatsphäre-Logik für Freunde in Cultor TCG.
import * as C from './crypto.js';
import * as Games from './games.js';
import { icon } from './icons.js';
import { qrcode } from './vendor/qrcode.mjs';
import * as FriendsNet from './friends-net.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Reine Hilfsfunktionen (auch in Node testbar)

export function cardIdentityKey(c) {
  if (!c) return '';
  const g = c.game || 'pokemon';
  if (c.kind === 'sealed') {
    return c.cmId ? `${g}:cm:${c.cmId}` : `${g}:sealed:${String(c.name || '').trim().toLowerCase()}`;
  }
  if (c.tcgId) return `${g}:id:${String(c.tcgId).trim()}`;
  if (c.ygoId) return `${g}:ygo:${String(c.ygoId).trim()}`;
  if (c.code) return `${g}:code:${String(c.code).trim().toUpperCase()}`;
  return `${g}:name:${String(c.name || '').trim().toLowerCase()}`;
}

// Kopiert ausschließlich ungefährliche Anzeige-Felder.
// Einkaufspreise, Gewinn, Zielpreise, private Notizen, KI-Daten und lokale Fototexte werden NIE kopiert.
export function packCard(c, { includePrice = false, extra = null } = {}) {
  if (!c) return null;
  const out = {
    game: c.game || 'pokemon',
    kind: c.kind === 'sealed' ? 'sealed' : 'card',
    tcgId: typeof c.tcgId === 'string' ? c.tcgId : (c.tcgId != null ? String(c.tcgId) : ''),
    ygoId: Number.isFinite(Number(c.ygoId)) && Number(c.ygoId) > 0 ? Math.round(Number(c.ygoId)) : null,
    code: typeof c.code === 'string' ? c.code : '',
    cmId: Number.isFinite(Number(c.cmId)) && Number(c.cmId) > 0 ? Math.round(Number(c.cmId)) : null,
    name: String(c.name || '').slice(0, 120),
    setName: String(c.setName || '').slice(0, 120),
    localId: String(c.localId || '').slice(0, 40),
    rarity: String(c.rarity || '').slice(0, 60),
    condition: String(c.condition || '').slice(0, 30),
    sealedType: String(c.sealedType || '').slice(0, 30),
    image: FriendsNet.safeHttpUrl(c.image),
    imageSmall: FriendsNet.safeHttpUrl(c.imageSmall),
    price: null,
  };
  if (includePrice && c.price && Number.isFinite(Number(c.price.value)) && Number(c.price.value) >= 0) {
    out.price = {
      value: Math.round(Number(c.price.value) * 100) / 100,
      currency: c.price.currency === 'USD' ? 'USD' : 'EUR',
    };
  }
  if (extra && typeof extra === 'object') Object.assign(out, extra);
  return out;
}

export function buildSnapshotFor(friend, ctx) {
  const p = FriendsNet.effectivePrivacy(friend);
  const qtyOf = ctx.qtyOf || ((c) => Math.max(1, Math.round(Number(c?.qty) || 1)));
  const gameOf = ctx.gameOf || Games.gameOf;
  const prof = ctx.profile || {};
  const name = String(prof.name || '').trim().slice(0, 60);
  const avatar = p.avatar ? FriendsNet.safeDataImg(prof.avatar) : '';

  if (!p.sharing) {
    return {
      v: 1,
      sharing: false,
      updatedAt: Date.now(),
      profile: { name, avatar },
      showcase: {},
      dups: [],
      albums: [],
      wishes: [],
    };
  }

  const cards = Array.isArray(ctx.cards) ? ctx.cards : [];
  const albums = Array.isArray(ctx.albums) ? ctx.albums : [];
  const wishes = Array.isArray(ctx.wishes) ? ctx.wishes : [];
  const byId = new Map(cards.map((c) => [c.id, c]));

  const profileOut = { name, avatar };
  if (p.stats) {
    const onlyCards = cards.filter((c) => c.kind !== 'sealed');
    profileOut.cardCount = onlyCards.reduce((n, c) => n + qtyOf(c), 0);
    profileOut.setCount = new Set(cards.map((c) => `${gameOf(c)}:${c.setId || c.setName}`).filter((k) => !k.endsWith(':'))).size;
  }

  const showcase = {};
  if (p.showcase && typeof ctx.showcaseIds === 'function') {
    for (const g of Games.GAMES) {
      const list = (ctx.showcaseIds(g.id) || []).map((id) => byId.get(id)).filter(Boolean).slice(0, 10)
        .map((c) => packCard(c, { includePrice: p.prices }));
      if (list.length) showcase[g.id] = list;
    }
  }

  const dups = p.dups
    ? cards.filter((c) => qtyOf(c) > 1).slice(0, 500)
      .map((c) => packCard(c, { includePrice: p.prices, extra: { tradeQty: qtyOf(c) - 1 } }))
    : [];

  const allowAlbums = new Set(p.albumIds || []);
  const sharedAlbums = [];
  for (const a of albums) {
    if (!a?.id || !allowAlbums.has(a.id)) continue;
    const items = (a.cardIds || []).map((id) => byId.get(id)).filter(Boolean).slice(0, 500)
      .map((c) => packCard(c, { includePrice: p.prices }));
    sharedAlbums.push({ id: String(a.id), name: String(a.name || 'Album').slice(0, 80), game: a.game || 'pokemon', cards: items });
    if (sharedAlbums.length >= 30) break;
  }

  const sharedWishes = p.wishes
    ? wishes.slice(0, 300).map((w) => packCard(w, { includePrice: p.prices }))
    : [];

  return {
    v: 1,
    sharing: true,
    updatedAt: Date.now(),
    profile: profileOut,
    showcase,
    dups,
    albums: sharedAlbums,
    wishes: sharedWishes,
  };
}

export function computeMatches(friendSnap, ownCards, ownWishes, qtyOf = (c) => Math.max(1, Math.round(Number(c?.qty) || 1))) {
  if (!friendSnap || friendSnap.sharing === false) return { wantFromFriend: [], friendWantsFromMe: [] };
  const wishMap = new Map();
  for (const w of ownWishes || []) {
    const k = cardIdentityKey(w);
    if (k && !wishMap.has(k)) wishMap.set(k, w);
  }
  const ownDupMap = new Map();
  for (const c of ownCards || []) {
    if (qtyOf(c) <= 1) continue;
    const k = cardIdentityKey(c);
    if (k && !ownDupMap.has(k)) ownDupMap.set(k, c);
  }

  const wantFromFriend = [];
  const seenWant = new Set();
  const friendTradePool = [
    ...(friendSnap.dups || []),
    ...((friendSnap.albums || []).flatMap((a) => a.cards || [])),
  ];
  for (const fc of friendTradePool) {
    const k = cardIdentityKey(fc);
    if (!k || seenWant.has(k) || !wishMap.has(k)) continue;
    seenWant.add(k);
    wantFromFriend.push({ card: fc, wish: wishMap.get(k) });
  }

  const friendWantsFromMe = [];
  const seenGive = new Set();
  for (const fw of friendSnap.wishes || []) {
    const k = cardIdentityKey(fw);
    if (!k || seenGive.has(k) || !ownDupMap.has(k)) continue;
    seenGive.add(k);
    friendWantsFromMe.push({ wish: fw, ownCard: ownDupMap.get(k) });
  }

  return { wantFromFriend, friendWantsFromMe };
}

export function privacySummary(priv, ownAlbums = []) {
  if (!priv?.sharing) return ['Pausiert – du teilst gerade nichts'];
  const parts = [];
  if (priv.showcase) parts.push('Vitrine');
  if (priv.dups) parts.push('Doppelte');
  const validAlbums = (priv.albumIds || []).filter((id) => ownAlbums.some((a) => a.id === id));
  if (validAlbums.length) parts.push(validAlbums.length === 1 ? '1 Album' : `${validAlbums.length} Alben`);
  if (priv.wishes) parts.push('Wunschliste');
  if (priv.prices) parts.push('Marktpreise');
  if (priv.stats) parts.push('Karten-Anzahl');
  return parts.length ? parts : ['Nur Name/Profilbild'];
}

// ---------- UI-Darstellung & Blätter

const renderedCards = new Map(); // friendId -> Card[]

function tileImgHtml(c, ctx) {
  const src = c.imageSmall || c.image ? [c.imageSmall || c.image] : [];
  if (c.kind === 'sealed' && !src.length) return `<span class="sealed-ph" aria-hidden="true">${icon.box}</span>`;
  return ctx.cardImg(src, c.name || '');
}

function friendCardTile(fid, idx, c, ctx, badge = '') {
  const priceText = c.price ? ctx.fmtPrice(c.price.value, c.price.currency) : '';
  return `<button class="tile${c.kind === 'sealed' ? ' sealed' : ''} fr-tile" type="button" data-act="fr-card" data-fid="${esc(fid)}" data-i="${idx}">
    <span class="tile-img">${tileImgHtml(c, ctx)}${badge ? `<span class="tile-qty">${esc(badge)}</span>` : ''}</span>
    <span class="tile-name">${esc(c.name || 'Karte')}</span>
    ${priceText ? `<span class="tile-price">${esc(priceText)}</span>` : (c.setName ? `<span class="tile-price">${esc(c.setName)}</span>` : '')}
  </button>`;
}

function statusPill() {
  const st = FriendsNet.getStatus();
  if (st === 'online') return '<span class="fr-status on">Verbunden</span>';
  if (st === 'connecting') return '<span class="fr-status">Verbindet …</span>';
  if (st === 'error') return '<button class="fr-status err" type="button" data-act="fr-retry">Offline · Erneut</button>';
  return '<span class="fr-status">Bereit</span>';
}

function avatarHtml(name, avatar, big = false) {
  const initial = name ? name.trim()[0].toUpperCase() : '';
  const cls = big ? 'fr-av big' : 'fr-av';
  if (avatar) return `<span class="${cls}"><img src="${esc(avatar)}" alt=""></span>`;
  return `<span class="${cls}">${initial ? esc(initial) : icon.user}</span>`;
}

export function viewFriends(ctx) {
  if (typeof document !== 'undefined') document.title = 'Freunde · Cultor TCG';
  const list = FriendsNet.getFriends();
  const priv = FriendsNet.getGlobalPrivacy();
  const summary = privacySummary(priv, ctx.albums);

  const cardsHtml = list.length
    ? `<div class="fr-list">${list.map((f) => {
      const snap = f.snap;
      const fname = snap?.profile?.name || f.name || 'Freund';
      const avatar = snap?.profile?.avatar || '';
      const matches = computeMatches(snap, ctx.cards, ctx.wishes, ctx.qtyOf);
      const matchCount = matches.wantFromFriend.length + matches.friendWantsFromMe.length;
      const tags = [];
      if (f.status !== 'ok') {
        tags.push(f.lost ? 'Verbindung unterbrochen' : 'Wartet auf Bestätigung');
      } else if (snap?.sharing === false) {
        tags.push('Teilen pausiert');
      } else if (snap) {
        const scCount = Object.values(snap.showcase || {}).reduce((n, l) => n + l.length, 0);
        if (scCount) tags.push('Vitrine');
        if (snap.dups?.length) tags.push(`${snap.dups.length} Doppelte`);
        if (snap.albums?.length) tags.push(snap.albums.length === 1 ? snap.albums[0].name : `${snap.albums.length} Alben`);
        if (snap.wishes?.length) tags.push(`${snap.wishes.length} gesucht`);
      } else {
        tags.push('Lädt …');
      }
      const hasCustomPriv = Boolean(f.privacy);
      return `<a class="fr-row" href="#/freund/${encodeURIComponent(f.id)}">
        ${avatarHtml(fname, avatar)}
        <span class="fr-info">
          <b>${esc(fname)}${hasCustomPriv ? ` <span class="fr-priv-dot" title="Eigene Privatsphäre-Regeln">${icon.lock}</span>` : ''}</b>
          <span class="fr-tags">${tags.map((t) => `<span>${esc(t)}</span>`).join('')}</span>
          ${matchCount ? `<span class="fr-match-pill">${matchCount} Tausch-Treffer</span>` : ''}
        </span>
        <span class="fr-chev">${icon.chevron}</span>
      </a>`;
    }).join('')}</div>`
    : `<div class="empty fr-empty">
        <div class="fr-empty-ic">${icon.users}</div>
        <h2>Mit Freunden tauschen &amp; stöbern</h2>
        <p>Kein Konto nötig, Ende-zu-Ende-verschlüsselt. Du bestimmst genau, ob Vitrine, Doppelte, einzelne Alben oder die Wunschliste sichtbar sind – Einkaufspreise, Gewinn und Gesamtwert bleiben immer privat.</p>
      </div>`;

  return `
    <div class="top-bar">
      <button class="fr-priv-btn" type="button" data-act="fr-privacy">${icon.lock}<span>Privatsphäre</span></button>
      ${statusPill()}
    </div>
    <header class="page-hero"><div>
      <h1 class="display">Freunde</h1>
      <p class="hero-sub">Nur teilen, was du wirklich freigibst.</p>
    </div></header>
    <div class="fr-actions">
      <button class="btn primary" type="button" data-act="fr-invite">${icon.qr}Einladen</button>
      <button class="btn outline" type="button" data-act="fr-accept">${icon.plus}Code eingeben</button>
    </div>
    <button class="fr-priv-bar${priv.sharing ? '' : ' off'}" type="button" data-act="fr-privacy">
      <span class="fr-pb-head">${icon.lock}<b>${priv.sharing ? 'Du teilst:' : 'Teilen pausiert'}</b><span>Ändern</span></span>
      <span class="fr-pb-list">${esc(summary.join(' · '))}</span>
    </button>
    ${cardsHtml}`;
}

export function viewFriendDetail(id, ctx) {
  const f = FriendsNet.getFriend(id);
  if (!f) {
    return `<div class="top-bar"><a class="glass-btn" href="#/freunde" aria-label="Zurück">${icon.back}</a></div>
      <div class="empty"><h2>Freund nicht gefunden</h2><p>Die Verbindung wurde entfernt.</p><a class="btn outline" href="#/freunde">Zurück</a></div>`;
  }
  const snap = f.snap;
  const fname = snap?.profile?.name || f.name || 'Freund';
  if (typeof document !== 'undefined') document.title = `${fname} · Freunde · Cultor TCG`;

  const list = [];
  renderedCards.set(f.id, list);
  const pushCard = (c) => {
    const idx = list.length;
    list.push(c);
    return idx;
  };

  const matches = computeMatches(snap, ctx.cards, ctx.wishes, ctx.qtyOf);
  let body = '';

  if (f.status !== 'ok') {
    body = `<div class="empty"><p>${f.lost
      ? 'Die Verbindung ist gerade unterbrochen (z. B. nach einem Gerätewechsel).'
      : 'Anfrage verschickt. Sobald dein Freund die App öffnet, erscheint sein Stand hier.'}</p></div>`;
  } else if (!snap) {
    body = '<div class="empty"><p>Der verschlüsselte Stand wird noch geladen …</p></div>';
  } else if (snap.sharing === false) {
    body = `<div class="empty"><p>${esc(fname)} hat das Teilen gerade pausiert.</p></div>`;
  } else {
    const sections = [];

    if (matches.wantFromFriend.length || matches.friendWantsFromMe.length) {
      sections.push(`<section class="fr-match-box">
        <h2>${icon.sparkle}Tausch-Treffer</h2>
        ${matches.wantFromFriend.length ? `<div class="fr-match-sub"><b>Auf deiner Wunschliste (${matches.wantFromFriend.length})</b>
          <div class="fr-match-chips">${matches.wantFromFriend.map(({ card }) => {
            const i = pushCard(card);
            return `<button class="fr-mchip" type="button" data-act="fr-card" data-fid="${esc(f.id)}" data-i="${i}">${esc(card.name)}</button>`;
          }).join('')}</div></div>` : ''}
        ${matches.friendWantsFromMe.length ? `<div class="fr-match-sub"><b>${esc(fname)} sucht von deinen Doppelten (${matches.friendWantsFromMe.length})</b>
          <div class="fr-match-chips">${matches.friendWantsFromMe.map(({ ownCard }) => `<a class="fr-mchip own" href="#/karte/${esc(ownCard.id)}">${esc(ownCard.name)}</a>`).join('')}</div></div>` : ''}
      </section>`);
    }

    for (const g of Games.GAMES) {
      const sc = snap.showcase?.[g.id] || [];
      if (!sc.length) continue;
      sections.push(`<section class="fr-sec">
        <h2 class="sub-title">${ctx.gameBadge(g.id, 'sm')}<span>Vitrine · ${esc(g.name)}</span></h2>
        <div class="card-grid fr-grid">${sc.map((c) => friendCardTile(f.id, pushCard(c), c, ctx)).join('')}</div>
      </section>`);
    }

    if (snap.dups?.length) {
      sections.push(`<section class="fr-sec">
        <h2 class="sub-title">Doppelte zum Tauschen <span class="count">${snap.dups.length}</span></h2>
        <div class="card-grid fr-grid">${snap.dups.map((c) => friendCardTile(f.id, pushCard(c), c, ctx, `×${c.tradeQty || 1}`)).join('')}</div>
      </section>`);
    }

    for (const a of snap.albums || []) {
      sections.push(`<section class="fr-sec">
        <h2 class="sub-title">${ctx.gameBadge(a.game, 'sm')}<span>Album · ${esc(a.name)}</span> <span class="count">${a.cards.length}</span></h2>
        ${a.cards.length ? `<div class="card-grid fr-grid">${a.cards.map((c) => friendCardTile(f.id, pushCard(c), c, ctx)).join('')}</div>`
          : '<p class="muted small">Dieses Album ist leer.</p>'}
      </section>`);
    }

    if (snap.wishes?.length) {
      sections.push(`<section class="fr-sec">
        <h2 class="sub-title">Wunschliste <span class="count">${snap.wishes.length}</span></h2>
        <div class="card-grid fr-grid">${snap.wishes.map((c) => friendCardTile(f.id, pushCard(c), c, ctx)).join('')}</div>
      </section>`);
    }

    body = sections.length
      ? sections.join('')
      : `<div class="empty"><p>${esc(fname)} teilt aktuell noch keine Bereiche mit dir.</p></div>`;
  }

  const statBits = [];
  if (snap?.profile?.cardCount != null) statBits.push(`${snap.profile.cardCount} Karten`);
  if (snap?.profile?.setCount != null) statBits.push(`${snap.profile.setCount} Sets`);

  return `
    <div class="top-bar">
      <a class="glass-btn" href="#/freunde" aria-label="Zurück">${icon.back}</a>
      <div class="top-actions">
        <button class="fr-priv-btn" type="button" data-act="fr-friend-privacy" data-id="${esc(f.id)}">${icon.lock}<span>Privatsphäre</span></button>
        <button class="glass-btn danger" type="button" data-act="fr-remove" data-id="${esc(f.id)}" aria-label="Freund entfernen">${icon.trash}</button>
      </div>
    </div>
    <div class="profile-head fr-head">
      ${avatarHtml(fname, snap?.profile?.avatar || '', true)}
      <h1>${esc(fname)}</h1>
      ${statBits.length ? `<p>${esc(statBits.join(' · '))}</p>` : ''}
      ${f.privacy ? '<p class="fr-custom-note">Eigene Privatsphäre-Einstellungen für diesen Freund aktiv</p>' : ''}
    </div>
    ${body}`;
}

export async function openInviteSheet(ctx) {
  ctx.openSheet(`
    <h2 class="sheet-title">Freund einladen</h2>
    <p class="sheet-sub">Wird vorbereitet …</p>
    <div class="fr-qr-wait">Einen Moment …</div>
    <div class="sheet-actions single"><button class="btn outline" type="button" data-close>Schließen</button></div>`);
  try {
    const buildFn = (f) => buildSnapshotFor(f, ctx);
    const inv = await FriendsNet.createInvite(ctx.profile?.name || '', buildFn);
    const base = typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : 'https://schollini.github.io/kartenpate/';
    const url = `${base}?c=${inv.code}`;
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    const svg = qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });

    ctx.openSheet(`
      <h2 class="sheet-title">Freund einladen</h2>
      <p class="sheet-sub">Gültig für ${inv.days} Tage. Dein Freund braucht kein Konto – nur diesen Code oder QR-Code.</p>
      <div class="fr-qr">${svg}</div>
      <div class="fr-code" aria-label="Einladungscode">${esc(C.prettyCode(inv.code))}</div>
      <div class="sheet-actions">
        <button class="btn outline" type="button" data-copy>Link kopieren</button>
        <button class="btn primary" type="button" data-share>${icon.share}Teilen</button>
      </div>
      <button class="link-btn" type="button" data-close>Fertig</button>`, (form) => {
      form.querySelector('[data-copy]').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(url);
          ctx.toast('Einladungslink kopiert');
        } catch {
          ctx.toast(`Code: ${C.prettyCode(inv.code)}`);
        }
      });
      form.querySelector('[data-share]').addEventListener('click', async () => {
        if (navigator.share) {
          try {
            await navigator.share({ title: 'Cultor TCG · Einladung', text: `Lass uns in Cultor TCG Karten vergleichen & tauschen. Code: ${C.prettyCode(inv.code)}`, url });
            return;
          } catch (ex) { if (ex.name === 'AbortError') return; }
        }
        try { await navigator.clipboard.writeText(url); ctx.toast('Einladungslink kopiert'); } catch { ctx.toast(`Code: ${C.prettyCode(inv.code)}`); }
      });
    });
  } catch (ex) {
    ctx.openSheet(`
      <h2 class="sheet-title">Einladung nicht möglich</h2>
      <p class="sheet-sub">${esc(ex?.message || 'Keine Verbindung.')}</p>
      <div class="sheet-actions single"><button class="btn outline" type="button" data-close>OK</button></div>`);
  }
}

export function openAcceptSheet(ctx, prefill = '') {
  ctx.openSheet(`
    <h2 class="sheet-title">Einladung annehmen</h2>
    <p class="sheet-sub">Gib den 8-stelligen Code oder füge den Einladungslink deines Freundes ein.</p>
    <label class="field"><span>Code oder Link</span>
      <input name="code" value="${esc(prefill)}" placeholder="z. B. ABCD EFGH" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label>
    <p class="form-error" data-err></p>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Verbinden</button></div>`, (form) => {
    const err = form.querySelector('[data-err]');
    const btn = form.querySelector('[type="submit"]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      btn.disabled = true;
      btn.textContent = 'Verbindet …';
      try {
        const buildFn = (f) => buildSnapshotFor(f, ctx);
        const res = await FriendsNet.acceptInvite(form.code.value, ctx.profile?.name || '', buildFn);
        ctx.closeSheet();
        ctx.toast(res.already ? `${res.name || 'Freund'} ist schon verbunden` : `Verbunden mit ${res.name || 'deinem Freund'}`);
        ctx.render();
      } catch (ex) {
        err.textContent = ex?.message || 'Code konnte nicht eingelöst werden.';
        btn.disabled = false;
        btn.textContent = 'Verbinden';
      }
    });
  });
}

export function openPrivacySheet(ctx, friendId = null) {
  const f = friendId ? FriendsNet.getFriend(friendId) : null;
  const isFriend = Boolean(f);
  const g = FriendsNet.getGlobalPrivacy();
  const hasCustom = isFriend ? Boolean(f.privacy) : true;
  const cur = isFriend ? FriendsNet.effectivePrivacy(f) : g;
  const albums = Array.isArray(ctx.albums) ? ctx.albums : [];

  const switchRow = (name, title, desc, checked) => `
    <label class="fr-switch">
      <span class="fr-sw-t"><b>${esc(title)}</b>${desc ? `<span>${esc(desc)}</span>` : ''}</span>
      <input type="checkbox" name="${esc(name)}" ${checked ? 'checked' : ''}>
    </label>`;

  const selectedSet = new Set(cur.albumIds || []);
  const albumRows = albums.length
    ? `<div class="fr-priv-sub">Einzelne Alben freigeben</div>
       <div class="fr-priv-group">${albums.map((a) => `
         <label class="fr-switch">
           <span class="fr-sw-t"><b>${esc(a.name)}</b><span>${esc(Games.gameName(a.game || 'pokemon'))}</span></span>
           <input type="checkbox" name="album" value="${esc(a.id)}" ${selectedSet.has(a.id) ? 'checked' : ''}>
         </label>`).join('')}</div>`
    : '<p class="muted small">Du hast noch keine Alben angelegt (z. B. „Tauschordner“).</p>';

  ctx.openSheet(`
    <h2 class="sheet-title">${isFriend ? `Privatsphäre · ${esc(f.name || 'Freund')}` : 'Privatsphäre'}</h2>
    <p class="sheet-sub">${isFriend
      ? 'Lege fest, was speziell dieser Freund sehen darf.'
      : 'Gilt als Standard für alle Freunde. Du kannst jeden einzelnen zusätzlich anpassen.'}</p>
    <div class="fr-never">${icon.lock}<span><b>Immer geheim:</b> Einkaufspreise, Gewinn, Gesamtwert, Zielpreise und private Notizen werden nie gesendet.</span></div>
    ${isFriend ? `<div class="fr-priv-group">${switchRow('custom', 'Eigene Einstellungen für diesen Freund', 'Aus = Standard-Einstellungen verwenden', hasCustom)}</div>` : ''}
    <div data-fields ${isFriend && !hasCustom ? 'hidden' : ''}>
      <div class="fr-priv-group">
        ${switchRow('sharing', 'Teilen aktiv', 'Aus pausiert sofort alles für diesen Stand', cur.sharing)}
        ${switchRow('avatar', 'Profilbild zeigen', 'Dein Name wird immer angezeigt', cur.avatar)}
        ${switchRow('showcase', 'Vitrine teilen', 'Deine Lieblingskarten je Spiel', cur.showcase)}
        ${switchRow('dups', 'Doppelte zum Tauschen', 'Nur Karten mit Anzahl ab ×2', cur.dups)}
        ${switchRow('wishes', 'Wunschliste teilen', 'Ohne deine Zielpreise', cur.wishes)}
        ${switchRow('prices', 'Marktpreise einblenden', 'Standardmäßig aus', cur.prices)}
        ${switchRow('stats', 'Karten- & Set-Anzahl zeigen', 'Zähler oben im Profil, ohne Geldwert', cur.stats)}
      </div>
      ${albumRows}
    </div>
    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Speichern</button></div>`, (form) => {
    const customBox = form.querySelector('[name="custom"]');
    const fieldsBox = form.querySelector('[data-fields]');
    if (customBox && fieldsBox) {
      customBox.addEventListener('change', () => { fieldsBox.hidden = !customBox.checked; });
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (isFriend && customBox && !customBox.checked) {
        FriendsNet.setFriendPrivacy(f.id, null);
      } else {
        const next = {
          sharing: form.sharing.checked,
          avatar: form.avatar.checked,
          showcase: form.showcase.checked,
          dups: form.dups.checked,
          wishes: form.wishes.checked,
          prices: form.prices.checked,
          stats: form.stats.checked,
          albumIds: [...form.querySelectorAll('input[name="album"]:checked')].map((x) => x.value),
        };
        if (isFriend) FriendsNet.setFriendPrivacy(f.id, next);
        else FriendsNet.setGlobalPrivacy(next);
      }
      ctx.closeSheet();
      FriendsNet.schedulePublish((fr) => buildSnapshotFor(fr, ctx));
      ctx.toast('Privatsphäre gespeichert');
      ctx.render();
    });
  });
}

export function openFriendCardSheet(fid, idx, ctx) {
  const f = FriendsNet.getFriend(fid);
  const c = renderedCards.get(fid)?.[Number(idx)];
  if (!f || !c) return;
  const imgSrc = c.image || c.imageSmall;
  const meta = [Games.gameName(c.game), c.setName, c.localId, c.rarity, c.condition ? ctx.conditionName(c.condition) : ''].filter(Boolean);
  const alreadyWish = typeof ctx.wishDupOf === 'function' ? ctx.wishDupOf(c) : null;

  ctx.openSheet(`
    <div class="fr-card-sheet">
      <div class="fr-cs-img">${imgSrc ? ctx.cardImg([imgSrc], c.name) : `<div class="card-img ph">${icon.card}</div>`}</div>
      <div class="fr-cs-info">
        <h2 class="sheet-title">${esc(c.name)}</h2>
        <p class="muted small">${esc(meta.join(' · '))}</p>
        ${c.tradeQty ? `<span class="fr-match-pill">×${c.tradeQty} zum Tauschen</span>` : ''}
        ${c.price ? `<p class="fr-cs-price">${esc(ctx.fmtPrice(c.price.value, c.price.currency))}</p>` : ''}
      </div>
    </div>
    <div class="sheet-actions">
      <button class="btn outline" type="button" data-close>Schließen</button>
      ${c.kind !== 'sealed' && typeof ctx.addWishFromFriend === 'function'
        ? (alreadyWish
          ? '<button class="btn outline" type="button" disabled>Schon auf Wunschliste</button>'
          : '<button class="btn primary" type="button" data-wish>Auf Wunschliste</button>')
        : ''}
    </div>`, (form) => {
    form.querySelector('[data-wish]')?.addEventListener('click', () => {
      ctx.addWishFromFriend(c);
      ctx.closeSheet();
    });
  });
}
