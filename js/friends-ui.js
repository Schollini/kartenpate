// Oberfläche & Privatsphäre-Logik für Freunde in Cultor TCG.
import * as C from './crypto.js';
import * as Games from './games.js';
import { icon } from './icons.js';
import { qrcode } from './vendor/qrcode.mjs';
import * as FriendsNet from './friends-net.js';
import * as Badges from './badges.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const PRIVACY_PRESETS = {
  trade: {
    label: 'Nur Tauschen',
    patch: { sharing: true, badges: false, showcase: false, dups: true, wishes: true, sealed: false, collection: false, sets: false, prices: false, condition: true, showQty: true, stats: false },
  },
  friends: {
    label: 'Freunde',
    patch: { sharing: true, badges: true, showcase: true, dups: true, wishes: true, sealed: false, collection: false, sets: false, prices: false, condition: true, showQty: true, stats: false },
  },
  all: {
    label: 'Alles',
    patch: { sharing: true, badges: true, showcase: true, dups: true, wishes: true, sealed: true, collection: true, sets: true, prices: true, condition: true, showQty: true, stats: true },
  },
  none: {
    label: 'Nichts',
    patch: { sharing: false },
  },
};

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
// priceOf: welcher Marktpreis zählt (Einstellung „Preisart“), nie der selbst eingetragene Wert
export function packCard(c, { includePrice = false, includeCondition = true, priceOf = (x) => x.price, extra = null } = {}) {
  if (!c) return null;
  const rawCmId = Number(c.cmId || c.price?.productId || c.pricing?.cardmarket?.idProduct);
  const out = {
    game: c.game || 'pokemon',
    kind: c.kind === 'sealed' ? 'sealed' : 'card',
    tcgId: typeof c.tcgId === 'string' ? c.tcgId : (c.tcgId != null ? String(c.tcgId) : ''),
    ygoId: Number.isFinite(Number(c.ygoId)) && Number(c.ygoId) > 0 ? Math.round(Number(c.ygoId)) : null,
    code: typeof c.code === 'string' ? c.code : '',
    cmId: Number.isFinite(rawCmId) && rawCmId > 0 ? Math.round(rawCmId) : null,
    name: String(c.name || '').slice(0, 120),
    setName: String(c.setName || '').slice(0, 120),
    localId: String(c.localId || '').slice(0, 40),
    rarity: String(c.rarity || '').slice(0, 60),
    condition: includeCondition ? String(c.condition || '').slice(0, 30) : '',
    sealedType: String(c.sealedType || '').slice(0, 30),
    image: FriendsNet.safeHttpUrl(c.image),
    imageSmall: FriendsNet.safeHttpUrl(c.imageSmall),
    lang: String(c.lang || '').slice(0, 10),
    price: null,
  };
  const price = includePrice ? priceOf(c) : null;
  if (price && Number.isFinite(Number(price.value)) && Number(price.value) >= 0) {
    out.price = {
      value: Math.round(Number(price.value) * 100) / 100,
      currency: price.currency === 'USD' ? 'USD' : 'EUR',
    };
  }
  if (extra && typeof extra === 'object') Object.assign(out, extra);
  return out;
}

export function buildSnapshotFor(friend, ctx, overridePrivacy = null) {
  const p = overridePrivacy
    ? FriendsNet.normalizePrivacy(overridePrivacy, FriendsNet.getGlobalPrivacy())
    : FriendsNet.effectivePrivacy(friend);
  const qtyOf = ctx.qtyOf || ((c) => Math.max(1, Math.round(Number(c?.qty) || 1)));
  const gameOf = ctx.gameOf || Games.gameOf;
  const eurValue = ctx.value || ((c) => (c?.ownValue > 0 ? c.ownValue : c?.price?.value ? Games.toEur(c.price.value, c.price.currency) : null));
  const prof = ctx.profile || {};
  const name = String(p.displayName || prof.name || '').trim().slice(0, 60);
  const avatar = p.avatar ? FriendsNet.safeDataImg(prof.avatar) : '';

  if (!p.sharing) {
    return {
      v: 1,
      sharing: false,
      updatedAt: Date.now(),
      profile: { name, avatar },
      showcase: {},
      showcaseMore: {},
      dups: [],
      albums: [],
      wishes: [],
      sealed: [],
      collection: [],
      sets: [],
    };
  }

  const allowedGames = new Set(Array.isArray(p.games) ? p.games : []);
  const cap = Number.isFinite(p.maxPrice) && p.maxPrice > 0 ? p.maxPrice : 0;
  const withinCap = (c) => {
    if (!cap) return true;
    const v = eurValue(c);
    return v == null || v <= cap;
  };
  const packOpts = { includePrice: p.prices, includeCondition: p.condition, ...(ctx.unitPrice ? { priceOf: ctx.unitPrice } : {}) };

  const cards = Array.isArray(ctx.cards) ? ctx.cards : [];
  const albums = Array.isArray(ctx.albums) ? ctx.albums : [];
  const wishes = Array.isArray(ctx.wishes) ? ctx.wishes : [];
  const byId = new Map(cards.map((c) => [c.id, c]));

  const profileOut = { name, avatar };
  if (p.badges) {
    const eqBadges = Badges.normalizeEquipped(ctx.equippedBadges || prof.badges || []);
    if (eqBadges.length) profileOut.badges = eqBadges;
  }
  if (p.stats) {
    const visibleCards = cards.filter((c) => allowedGames.has(gameOf(c)) && withinCap(c));
    const onlyCards = visibleCards.filter((c) => c.kind !== 'sealed');
    profileOut.cardCount = onlyCards.reduce((n, c) => n + qtyOf(c), 0);
    profileOut.setCount = new Set(visibleCards.map((c) => `${gameOf(c)}:${c.setId || c.setName}`).filter((k) => !k.endsWith(':'))).size;
  }

  // showcase ist Vitrine 1 (verstehen auch ältere App-Stände), showcaseMore sind die Vitrinen 2 bis 5
  const showcase = {};
  const showcaseMore = {};
  if (p.showcase && typeof ctx.showcaseIds === 'function') {
    for (const g of Games.GAMES) {
      if (!allowedGames.has(g.id)) continue;
      const [first, ...rest] = [1, 2, 3, 4, 5].map((n) => (ctx.showcaseIds(g.id, n) || []).map((id) => byId.get(id))
        .filter((c) => c && allowedGames.has(gameOf(c)) && withinCap(c))
        .slice(0, 12)
        .map((c) => packCard(c, packOpts)));
      if (first.length) showcase[g.id] = first;
      if (rest.some((l) => l.length)) showcaseMore[g.id] = rest;
    }
  }

  const dups = p.dups
    ? cards.filter((c) => qtyOf(c) > 1 && allowedGames.has(gameOf(c)) && withinCap(c))
      .slice(0, 500)
      .map((c) => packCard(c, { ...packOpts, extra: p.showQty ? { tradeQty: qtyOf(c) - 1 } : null }))
    : [];

  const allowAlbums = new Set(p.albumIds || []);
  const sharedAlbums = [];
  for (const a of albums) {
    const ag = a?.game || 'pokemon';
    if (!a?.id || !allowAlbums.has(a.id) || !allowedGames.has(ag)) continue;
    const items = (a.cardIds || []).map((id) => byId.get(id))
      .filter((c) => c && allowedGames.has(gameOf(c)) && withinCap(c))
      .slice(0, 500)
      .map((c) => packCard(c, packOpts));
    sharedAlbums.push({ id: String(a.id), name: String(a.name || 'Album').slice(0, 80), game: ag, cards: items });
    if (sharedAlbums.length >= 30) break;
  }

  const sharedWishes = p.wishes
    ? wishes.filter((w) => allowedGames.has(gameOf(w))).slice(0, 300).map((w) => packCard(w, packOpts))
    : [];

  const sharedSealed = p.sealed
    ? cards.filter((c) => c.kind === 'sealed' && allowedGames.has(gameOf(c)) && withinCap(c))
      .slice(0, 300)
      .map((c) => packCard(c, { ...packOpts, extra: p.showQty && qtyOf(c) > 1 ? { tradeQty: qtyOf(c) } : null }))
    : [];

  const sharedCollection = p.collection
    ? cards.filter((c) => c.kind !== 'sealed' && allowedGames.has(gameOf(c)) && withinCap(c))
      .slice(0, 600)
      .map((c) => packCard(c, { ...packOpts, extra: p.showQty && qtyOf(c) > 1 ? { tradeQty: qtyOf(c) } : null }))
    : [];

  const sharedSets = [];
  if (p.sets) {
    const setMap = new Map();
    for (const c of cards) {
      if (c.kind === 'sealed' || !withinCap(c)) continue;
      const g = gameOf(c);
      if (!allowedGames.has(g)) continue;
      const sid = c.setId || c.setName;
      if (!sid) continue;
      const key = `${g}:${sid}`;
      if (!setMap.has(key)) setMap.set(key, { game: g, id: c.setId || '', name: c.setName || c.setId, total: Number(c.setTotal) || 0, seen: new Set() });
      const entry = setMap.get(key);
      if (c.setTotal > entry.total) entry.total = c.setTotal;
      entry.seen.add(c.tcgId || c.code || c.name || c.id);
    }
    for (const e of [...setMap.values()].sort((a, b) => b.seen.size - a.seen.size).slice(0, 200)) {
      sharedSets.push({ game: e.game, id: e.id, name: e.name, owned: e.seen.size, total: e.total });
    }
  }

  return {
    v: 1,
    sharing: true,
    updatedAt: Date.now(),
    profile: profileOut,
    showcase,
    showcaseMore,
    dups,
    albums: sharedAlbums,
    wishes: sharedWishes,
    sealed: sharedSealed,
    collection: sharedCollection,
    sets: sharedSets,
  };
}

// Alle Karten aus allen fünf Vitrinen eines Freundes
const showcaseCards = (snap) => [...Object.values(snap?.showcase || {}), ...Object.values(snap?.showcaseMore || {}).flat()].flat();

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
  if (Array.isArray(priv.games) && priv.games.length < Games.GAMES.length) {
    parts.push(priv.games.length ? priv.games.map((id) => Games.gameName(id)).join(', ') : 'Kein Spiel');
  }
  if (priv.showcase) parts.push('Vitrine');
  if (priv.badges) parts.push('Abzeichen');
  if (priv.dups) parts.push('Doppelte');
  const validAlbums = (priv.albumIds || []).filter((id) => ownAlbums.some((a) => a.id === id));
  if (validAlbums.length) parts.push(validAlbums.length === 1 ? '1 Album' : `${validAlbums.length} Alben`);
  if (priv.wishes) parts.push('Wunschliste');
  if (priv.sealed) parts.push('Sealed');
  if (priv.collection) parts.push('Sammlung');
  if (priv.sets) parts.push('Sets');
  if (priv.prices) parts.push('Marktpreise');
  if (priv.maxPrice > 0) parts.push(`Bis ${priv.maxPrice} €`);
  if (priv.stats) parts.push('Anzahl');
  return parts.length ? parts : ['Nur Name/Profilbild'];
}

// ---------- UI-Darstellung & Blätter

const renderedCards = new Map(); // friendId -> Card[]
const friendViewState = new Map(); // friendId -> { game, mode, sort, cardSort, openSets: Set<string> }
const OTHER_SET_NAME = 'Sonstige';

function getFriendViewState(fid) {
  let st = friendViewState.get(fid);
  if (!st) {
    st = { game: 'all', mode: 'sets', sort: 'count', cardSort: 'set', openSets: new Set() };
    friendViewState.set(fid, st);
  }
  return st;
}

export function setFriendGame(fid, game) {
  const st = getFriendViewState(fid);
  st.game = game || 'all';
}

export function setFriendMode(fid, mode) {
  const st = getFriendViewState(fid);
  st.mode = mode === 'cards' ? 'cards' : 'sets';
}

export function setFriendSort(fid, sort) {
  const st = getFriendViewState(fid);
  if (st.mode === 'cards') st.cardSort = sort === 'price' || sort === 'name' ? sort : 'set';
  else st.sort = sort === 'pct' || sort === 'name' ? sort : 'count';
}

export function toggleFriendSet(fid, setKey) {
  const st = getFriendViewState(fid);
  if (!setKey) return;
  if (st.openSets.has(setKey)) st.openSets.delete(setKey);
  else st.openSets.add(setKey);
}

const gameRank = (g) => {
  const idx = Games.GAMES.findIndex((x) => x.id === g);
  return idx >= 0 ? idx : 99;
};

export function compareLocalId(a, b) {
  const sa = String(a ?? '').trim();
  const sb = String(b ?? '').trim();
  if (!sa && !sb) return 0;
  if (!sa) return 1;
  if (!sb) return -1;
  const na = sa.split('/')[0].match(/\d+/);
  const nb = sb.split('/')[0].match(/\d+/);
  // Compare prefixes if present (e.g. OP01-002 vs OP01-010), else pure numeric
  const pa = sa.split('/')[0].replace(/\d+.*/, '').toLowerCase();
  const pb = sb.split('/')[0].replace(/\d+.*/, '').toLowerCase();
  if (pa === pb && na && nb) {
    const diff = Number(na[0]) - Number(nb[0]);
    if (diff !== 0) return diff;
  }
  return sa.localeCompare(sb, 'de', { numeric: true, sensitivity: 'base' });
}

function cardEurValue(c) {
  if (!c?.price || !Number.isFinite(Number(c.price.value))) return -1;
  const eur = Games.toEur(Number(c.price.value), c.price.currency);
  return Number.isFinite(eur) ? eur : -1;
}

export function sortFriendCards(cards, sort = 'set') {
  const arr = Array.isArray(cards) ? [...cards] : [];
  if (sort === 'price') {
    arr.sort((a, b) => (cardEurValue(b) - cardEurValue(a)) || String(a.name || '').localeCompare(String(b.name || ''), 'de'));
    return arr;
  }
  if (sort === 'name') {
    arr.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'de') || compareLocalId(a.localId, b.localId));
    return arr;
  }
  arr.sort((a, b) => {
    const gd = gameRank(a.game) - gameRank(b.game);
    if (gd !== 0) return gd;
    const sa = String(a.setName || '').trim();
    const sb = String(b.setName || '').trim();
    if (!sa && sb) return 1;
    if (sa && !sb) return -1;
    const sd = sa.localeCompare(sb, 'de', { sensitivity: 'base' });
    if (sd !== 0) return sd;
    const idd = compareLocalId(a.localId, b.localId);
    if (idd !== 0) return idd;
    return String(a.name || '').localeCompare(String(b.name || ''), 'de');
  });
  return arr;
}

export function groupFriendCollection(snap, { game = 'all', sort = 'count' } = {}) {
  const col = Array.isArray(snap?.collection) ? snap.collection : [];
  const sets = Array.isArray(snap?.sets) ? snap.sets : [];

  const gameSet = new Set();
  for (const c of col) gameSet.add(c.game || 'pokemon');
  for (const s of sets) gameSet.add(s.game || 'pokemon');
  const games = [...gameSet].sort((a, b) => gameRank(a) - gameRank(b));

  const filterGame = game && game !== 'all' && gameSet.has(game) ? game : 'all';
  const map = new Map();
  const keyOf = (g, name) => `${g}:${String(name || OTHER_SET_NAME).trim().toLowerCase()}`;

  for (const s of sets) {
    const g = s.game || 'pokemon';
    if (filterGame !== 'all' && g !== filterGame) continue;
    const name = String(s.name || s.id || OTHER_SET_NAME).trim() || OTHER_SET_NAME;
    const key = keyOf(g, name);
    const cur = map.get(key) || { key, game: g, name, owned: 0, total: 0, cards: [], isOther: name === OTHER_SET_NAME };
    if (Number(s.owned) > cur.owned) cur.owned = Math.round(Number(s.owned));
    if (Number(s.total) > cur.total) cur.total = Math.round(Number(s.total));
    map.set(key, cur);
  }

  const filteredCards = [];
  let hasPrices = false;
  for (const c of col) {
    const g = c.game || 'pokemon';
    if (filterGame !== 'all' && g !== filterGame) continue;
    filteredCards.push(c);
    if (c.price && Number(c.price.value) > 0) hasPrices = true;
    const rawName = String(c.setName || '').trim();
    const name = rawName || OTHER_SET_NAME;
    const key = keyOf(g, name);
    const cur = map.get(key) || { key, game: g, name, owned: 0, total: 0, cards: [], isOther: !rawName };
    cur.cards.push(c);
    map.set(key, cur);
  }

  const groups = [...map.values()].map((g) => {
    g.cards = sortFriendCards(g.cards, 'set');
    g.count = Math.max(g.cards.length, g.owned);
    g.pct = g.total > 0 ? Math.min(100, Math.round((g.count / g.total) * 100)) : 0;
    return g;
  });

  groups.sort((a, b) => {
    if (a.isOther !== b.isOther) return a.isOther ? 1 : -1;
    if (sort === 'pct') {
      return (b.pct - a.pct) || (b.count - a.count) || a.name.localeCompare(b.name, 'de');
    }
    if (sort === 'name') {
      return a.name.localeCompare(b.name, 'de') || (gameRank(a.game) - gameRank(b.game));
    }
    return (b.count - a.count) || (b.pct - a.pct) || a.name.localeCompare(b.name, 'de');
  });

  return { groups, cards: filteredCards, games, hasPrices, hasCards: filteredCards.length > 0 };
}

function tileImgHtml(c, ctx) {
  const src = FriendsNet.friendCardImages(c, 'low');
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
      const origName = snap?.profile?.name || f.name || 'Freund';
      const displayName = f.alias || origName;
      const avatar = snap?.profile?.avatar || '';
      const matches = computeMatches(snap, ctx.cards, ctx.wishes, ctx.qtyOf);
      const matchCount = f.muted ? 0 : matches.wantFromFriend.length + matches.friendWantsFromMe.length;
      const tags = [];
      if (!f.ready) {
        tags.push(f.lost ? 'Verbindung unterbrochen' : 'Wartet auf Bestätigung');
      } else if (snap?.sharing === false) {
        tags.push('Teilen pausiert');
      } else if (snap) {
        const scCount = showcaseCards(snap).length;
        if (scCount) tags.push('Vitrine');
        if (snap.dups?.length) tags.push(`${snap.dups.length} Doppelte`);
        if (snap.albums?.length) tags.push(snap.albums.length === 1 ? snap.albums[0].name : `${snap.albums.length} Alben`);
        if (snap.sealed?.length) tags.push(`${snap.sealed.length} Sealed`);
        if (snap.collection?.length) tags.push(`${snap.collection.length} Karten`);
        if (snap.wishes?.length) tags.push(`${snap.wishes.length} gesucht`);
      } else {
        tags.push('Wartet, bis dein Freund die App öffnet');
      }
      if (f.alias && origName && f.alias !== origName) tags.unshift(`(${origName})`);
      return `<a class="fr-row" href="#/freund/${encodeURIComponent(f.id)}">
        ${avatarHtml(displayName, avatar)}
        <span class="fr-info">
          <b>${esc(displayName)}${f.privacy ? ` <span class="fr-priv-dot" title="Eigene Privatsphäre-Regeln">${icon.lock}</span>` : ''}</b>
          ${f.ready && snap?.sharing !== false && snap?.profile?.badges?.length ? Badges.equippedStripHtml(snap.profile.badges, { clickable: false, compact: true }) : ''}
          <span class="fr-tags">${tags.map((t) => `<span>${esc(t)}</span>`).join('')}</span>
          ${matchCount ? `<span class="fr-match-pill">${matchCount} Tausch-Treffer</span>` : ''}
        </span>
        <span class="fr-chev">${icon.chevron}</span>
      </a>`;
    }).join('')}</div>`
    : `<div class="empty fr-empty">
        <div class="fr-empty-ic">${icon.users}</div>
        <h2>Mit Freunden tauschen &amp; stöbern</h2>
        <p>Kein Konto nötig, Ende-zu-Ende-verschlüsselt. Du bestimmst pro Spiel, pro Bereich und auf Wunsch für jeden Freund einzeln, was sichtbar ist – Einkaufspreise, Gewinn und Gesamtwert bleiben immer privat.</p>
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
    <a class="btn ghost block fr-trade-btn" href="#/tausch">${icon.swap}Fairer Tausch-Rechner (offline am Tisch)</a>
    <button class="fr-priv-bar${priv.sharing ? '' : ' off'}" type="button" data-act="fr-privacy">
      <span class="fr-pb-head">${icon.lock}<b>${priv.sharing ? 'Du teilst:' : 'Teilen pausiert'}</b><span>Anpassen</span></span>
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
  const origName = snap?.profile?.name || f.name || 'Freund';
  const displayName = f.alias || origName;
  if (typeof document !== 'undefined') document.title = `${displayName} · Freunde · Cultor TCG`;

  const list = [];
  renderedCards.set(f.id, list);
  const pushCard = (c) => {
    const idx = list.length;
    list.push(c);
    return idx;
  };

  const matches = computeMatches(snap, ctx.cards, ctx.wishes, ctx.qtyOf);
  let body = '';

  if (!f.ready) {
    body = `<div class="empty"><p>${f.lost
      ? 'Die Verbindung ist gerade unterbrochen (z. B. nach einem Gerätewechsel).'
      : 'Anfrage verschickt. Sobald dein Freund die App öffnet, erscheint sein Stand hier.'}</p></div>`;
  } else if (!snap) {
    body = `<div class="empty"><p>Ihr seid verbunden. Sobald ${esc(displayName)} Cultor TCG das nächste Mal öffnet, erscheint hier, was ${esc(displayName)} mit dir teilt.</p></div>`;
  } else if (snap.sharing === false) {
    body = `<div class="empty"><p>${esc(displayName)} hat das Teilen gerade pausiert.</p></div>`;
  } else {
    const sections = [];

    if (!f.muted && (matches.wantFromFriend.length || matches.friendWantsFromMe.length)) {
      sections.push(`<section class="fr-match-box">
        <h2>${icon.sparkle}Tausch-Treffer</h2>
        ${matches.wantFromFriend.length ? `<div class="fr-match-sub"><b>Auf deiner Wunschliste (${matches.wantFromFriend.length})</b>
          <div class="fr-match-chips">${matches.wantFromFriend.map(({ card }) => {
            const i = pushCard(card);
            return `<button class="fr-mchip" type="button" data-act="fr-card" data-fid="${esc(f.id)}" data-i="${i}">${esc(card.name)}</button>`;
          }).join('')}</div></div>` : ''}
        ${matches.friendWantsFromMe.length ? `<div class="fr-match-sub"><b>${esc(displayName)} sucht von deinen Doppelten (${matches.friendWantsFromMe.length})</b>
          <div class="fr-match-chips">${matches.friendWantsFromMe.map(({ ownCard }) => `<a class="fr-mchip own" href="#/karte/${esc(ownCard.id)}">${esc(ownCard.name)}</a>`).join('')}</div></div>` : ''}
      </section>`);
    }

    let vitrinePrices = false;
    for (const g of Games.GAMES) {
      const rows = [snap.showcase?.[g.id] || [], ...(snap.showcaseMore?.[g.id] || [])];
      const has = ctx.showcaseNumbers.map((n) => !!rows[n - 1]?.length);
      if (!has.includes(true)) continue;
      const key = `fr:${f.id}:${g.id}`;
      let n = ctx.selectedShowcase(key, has);
      if (!has[n - 1]) n = has.indexOf(true) + 1;
      // Wie im eigenen Profil: Karten im Kreis zum Wischen
      const items = rows[n - 1].map((c) => {
        const idx = pushCard(c);
        const sub = [c.setName, c.localId].filter(Boolean).join(' · ');
        const price = c.price ? ctx.fmtPrice(c.price.value, c.price.currency) : '';
        if (price) vitrinePrices = true;
        return {
          img: FriendsNet.friendCardImages(c, 'high'),
          name: c.name,
          attrs: `data-act="fr-card" data-fid="${esc(f.id)}" data-i="${idx}"`,
          caption: (i, total) => `<b>${esc(c.name)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}
            <span class="fan-price">${price ? esc(price) : ''}<span class="muted">${price ? ' · ' : ''}${i + 1} von ${total}</span></span>`,
        };
      });
      sections.push(`<section class="sc-section fr-sec">
        <h2 class="sub-title sc-title">${ctx.gameBadge(g.id, 'sm')}<span>Vitrine · ${esc(g.name)}</span>${ctx.showcaseTabs(key, has, n, { lockEmpty: true })}</h2>
        ${ctx.fanShowHtml(`${key}:${n}`, g.id, items)}
      </section>`);
    }
    // Cardmarket verlangt den Quellenhinweis überall, wo Preise stehen
    if (vitrinePrices) sections.push('<p class="muted small price-note">Preise: Cardmarket, einmal am Tag abgeglichen (bei manchen Karten TCGplayer).</p>');

    if (snap.dups?.length) {
      sections.push(`<section class="fr-sec">
        <h2 class="sub-title">Doppelte zum Tauschen <span class="count">${snap.dups.length}</span></h2>
        <div class="card-grid fr-grid">${snap.dups.map((c) => friendCardTile(f.id, pushCard(c), c, ctx, c.tradeQty ? `×${c.tradeQty}` : 'Tausch')).join('')}</div>
      </section>`);
    }

    for (const a of snap.albums || []) {
      sections.push(`<section class="fr-sec">
        <h2 class="sub-title">${ctx.gameBadge(a.game, 'sm')}<span>Album · ${esc(a.name)}</span> <span class="count">${a.cards.length}</span></h2>
        ${a.cards.length ? `<div class="card-grid fr-grid">${a.cards.map((c) => friendCardTile(f.id, pushCard(c), c, ctx)).join('')}</div>`
          : '<p class="muted small">Dieses Album ist leer.</p>'}
      </section>`);
    }

    if (snap.sealed?.length) {
      sections.push(`<section class="fr-sec">
        <h2 class="sub-title">Sealed-Produkte <span class="count">${snap.sealed.length}</span></h2>
        <div class="card-grid fr-grid">${snap.sealed.map((c) => friendCardTile(f.id, pushCard(c), c, ctx, c.tradeQty > 1 ? `×${c.tradeQty}` : '')).join('')}</div>
      </section>`);
    }

    if (snap.collection?.length || snap.sets?.length) {
      const st = getFriendViewState(f.id);
      const { groups, cards: colCards, games, hasPrices, hasCards } = groupFriendCollection(snap, { game: st.game, sort: st.sort });
      const activeGame = st.game !== 'all' && games.includes(st.game) ? st.game : 'all';
      const activeMode = hasCards ? st.mode : 'sets';
      const activeSort = activeMode === 'cards' ? (st.cardSort === 'price' && !hasPrices ? 'set' : st.cardSort) : st.sort;
      const metaBits = [];
      if (hasCards) metaBits.push(`${colCards.length} ${colCards.length === 1 ? 'Karte' : 'Karten'}`);
      if (groups.length) metaBits.push(`${groups.length} ${groups.length === 1 ? 'Set' : 'Sets'}`);

      const gamePills = games.length > 1
        ? `<div class="fr-col-games" role="group" aria-label="Spiel filtern">
            <button class="segb${activeGame === 'all' ? ' on' : ''}" type="button" data-act="fr-game" data-fid="${esc(f.id)}" data-game="all" aria-pressed="${activeGame === 'all'}">Alle</button>
            ${games.map((gId) => `<button class="segb${activeGame === gId ? ' on' : ''}" type="button" data-act="fr-game" data-fid="${esc(f.id)}" data-game="${esc(gId)}" aria-pressed="${activeGame === gId}">${ctx.gameBadge(gId, 'sm')}<span>${esc(Games.gameName(gId))}</span></button>`).join('')}
          </div>`
        : '';

      const sortOpts = activeMode === 'cards'
        ? [
            ['set', 'Nach Set & Nr.'],
            ...(hasPrices ? [['price', 'Wert ↓']] : []),
            ['name', 'Name A–Z'],
          ]
        : [
            ['count', 'Meiste Karten'],
            ['pct', 'Fortschritt %'],
            ['name', 'Name A–Z'],
          ];

      const modeSeg = hasCards
        ? `<div class="fr-mode-seg" role="group" aria-label="Ansicht">
            <button type="button" class="${activeMode === 'sets' ? 'is-on' : ''}" data-act="fr-mode" data-fid="${esc(f.id)}" data-mode="sets" aria-pressed="${activeMode === 'sets'}">Nach Sets</button>
            <button type="button" class="${activeMode === 'cards' ? 'is-on' : ''}" data-act="fr-mode" data-fid="${esc(f.id)}" data-mode="cards" aria-pressed="${activeMode === 'cards'}">Alle Karten</button>
          </div>`
        : '<span class="muted small">Einzelkarten nicht freigegeben</span>';

      const controlsHtml = `<div class="fr-col-bar">
        ${gamePills}
        <div class="fr-col-row">
          ${modeSeg}
          <select class="fr-sort-sel" data-act="fr-sort" data-fid="${esc(f.id)}" aria-label="Sortieren">
            ${sortOpts.map(([val, lbl]) => `<option value="${val}"${activeSort === val ? ' selected' : ''}>${esc(lbl)}</option>`).join('')}
          </select>
        </div>
        ${hasPrices ? '<p class="muted small price-note">Preise: Cardmarket, einmal am Tag abgeglichen (bei manchen Karten TCGplayer).</p>' : ''}
      </div>`;

      const contentHtml = activeMode === 'cards'
        ? `<div class="card-grid fr-grid">${sortFriendCards(colCards, activeSort).map((c) => friendCardTile(f.id, pushCard(c), c, ctx, c.tradeQty > 1 ? `×${c.tradeQty}` : '')).join('')}</div>`
        : `<div class="fr-set-stack">${groups.map((g) => {
            const isOpen = g.cards.length > 0 && st.openSets.has(g.key);
            const statTxt = g.total > 0 ? `${g.count}/${g.total} · ${g.pct} %` : `${g.count} ${g.count === 1 ? 'Karte' : 'Karten'}`;
            const barHtml = g.total > 0 ? `<span class="fr-set-bar" aria-hidden="true"><span style="width:${g.pct}%"></span></span>` : '';
            if (!g.cards.length) {
              return `<div class="fr-set-acc"><div class="fr-set-static">
                ${ctx.gameBadge(g.game, 'sm')}
                <span class="fr-set-main">
                  <span class="fr-set-top"><span class="fr-set-name">${esc(g.name)}</span><span class="fr-set-val">${esc(statTxt)}</span></span>
                  ${barHtml}
                </span>
              </div></div>`;
            }
            return `<div class="fr-set-acc${isOpen ? ' is-open' : ''}">
              <button class="fr-set-btn" type="button" data-act="fr-set-toggle" data-fid="${esc(f.id)}" data-key="${esc(g.key)}" aria-expanded="${isOpen}">
                ${ctx.gameBadge(g.game, 'sm')}
                <span class="fr-set-main">
                  <span class="fr-set-top"><span class="fr-set-name">${esc(g.name)}</span><span class="fr-set-val">${esc(statTxt)}</span></span>
                  ${barHtml}
                </span>
                <span class="fr-set-chev">${icon.chevron}</span>
              </button>
              ${isOpen ? `<div class="fr-set-body"><div class="card-grid fr-grid">${g.cards.map((c) => friendCardTile(f.id, pushCard(c), c, ctx, c.tradeQty > 1 ? `×${c.tradeQty}` : '')).join('')}</div></div>` : ''}
            </div>`;
          }).join('')}</div>`;

      sections.push(`<section class="fr-sec">
        <h2 class="sub-title">Sammlung <span class="count">${esc(metaBits.join(' · '))}</span></h2>
        ${controlsHtml}
        ${contentHtml}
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
      : `<div class="empty"><p>${esc(displayName)} teilt aktuell noch keine Bereiche mit dir.</p></div>`;
  }

  const statBits = [];
  if (f.alias && origName && f.alias !== origName) statBits.push(origName);
  if (snap?.profile?.cardCount != null) statBits.push(`${snap.profile.cardCount} Karten`);
  if (snap?.profile?.setCount != null) statBits.push(`${snap.profile.setCount} Sets`);

  return `
    <div class="top-bar">
      <a class="glass-btn" href="#/freunde" aria-label="Zurück">${icon.back}</a>
      <div class="top-actions">
        <button class="fr-priv-btn" type="button" data-act="fr-friend-privacy" data-id="${esc(f.id)}">${icon.lock}<span>Einstellungen</span></button>
        <button class="glass-btn danger" type="button" data-act="fr-remove" data-id="${esc(f.id)}" aria-label="Freund entfernen">${icon.trash}</button>
      </div>
    </div>
    <div class="profile-head fr-head">
      ${avatarHtml(displayName, snap?.profile?.avatar || '', true)}
      <h1>${esc(displayName)}</h1>
      ${statBits.length ? `<p>${esc(statBits.join(' · '))}</p>` : ''}
      ${f.ready && snap?.sharing !== false && snap?.profile?.badges?.length ? Badges.equippedStripHtml(snap.profile.badges, { clickable: false }) : ''}
      ${f.privacy ? '<p class="fr-custom-note">Eigene Privatsphäre-Regeln aktiv</p>' : ''}
    </div>
    ${f.note ? `<div class="fr-note-box"><b>Private Notiz:</b> ${esc(f.note)}</div>` : ''}
    <a class="btn primary block fr-trade-btn" href="#/tausch/${encodeURIComponent(f.id)}">${icon.swap}Mit ${esc(displayName)} tauschen</a>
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
      <p class="sheet-sub">Gültig für ${inv.days} Tage. Dein Freund braucht kein Konto – nur diesen Code oder QR-Code. Was du freigibst, sieht er direkt nach dem Annehmen.</p>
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
  const capOptions = [
    [0, 'Keine Grenze'],
    [10, 'Ab 10 € verstecken'],
    [25, 'Ab 25 € verstecken'],
    [50, 'Ab 50 € verstecken'],
    [100, 'Ab 100 € verstecken'],
    [250, 'Ab 250 € verstecken'],
  ];

  const switchRow = (name, title, desc, checked) => `
    <label class="fr-switch">
      <span class="fr-sw-t"><b>${esc(title)}</b>${desc ? `<span>${esc(desc)}</span>` : ''}</span>
      <input type="checkbox" name="${esc(name)}" ${checked ? 'checked' : ''}>
    </label>`;

  const gameSet = new Set(cur.games || []);
  const selectedSet = new Set(cur.albumIds || []);

  const albumRows = albums.length
    ? `<div class="fr-priv-sub">Einzelne Alben freigeben</div>
       <div class="fr-priv-group">${albums.map((a) => `
         <label class="fr-switch">
           <span class="fr-sw-t"><b>${esc(a.name)}</b><span>${esc(Games.gameName(a.game || 'pokemon'))}</span></span>
           <input type="checkbox" name="album" value="${esc(a.id)}" ${selectedSet.has(a.id) ? 'checked' : ''}>
         </label>`).join('')}</div>`
    : '<p class="muted small" style="margin:8px 0">Du hast noch keine Alben angelegt (z. B. „Tauschordner“).</p>';

  ctx.openSheet(`
    <h2 class="sheet-title">${isFriend ? esc(f.alias || f.name || 'Freund') : 'Privatsphäre'}</h2>
    <p class="sheet-sub">${isFriend
      ? 'Persönliche Freundes-Infos (nur bei dir) und eigene Freigabe-Regeln.'
      : 'Gilt als Standard für alle Freunde. Du kannst jeden einzelnen zusätzlich anpassen.'}</p>
    <div class="fr-never">${icon.lock}<span><b>Immer geheim:</b> Einkaufspreise, Gewinn, Gesamtwert, Zielpreise, private Notizen und eigene Fotos verlassen nie dein Gerät.</span></div>

    ${isFriend ? `
      <div class="fr-priv-sub">Nur lokal für diesen Freund</div>
      <div class="fr-local-box">
        <label class="field"><span>Spitzname (sieht nur du)</span>
          <input name="alias" value="${esc(f.alias || '')}" placeholder="${esc(f.name || 'Name')}" maxlength="40"></label>
        <label class="field"><span>Private Notiz</span>
          <input name="note" value="${esc(f.note || '')}" placeholder="z. B. Tauschpartner vom Laden" maxlength="200"></label>
        <div class="fr-priv-group">${switchRow('showMatches', 'Tausch-Treffer anzeigen', 'Ausblendbar, falls dich Treffer hier nicht interessieren', !f.muted)}</div>
      </div>
      <div class="fr-priv-sub">Freigabe für ${esc(f.alias || f.name || 'diesen Freund')}</div>
      <div class="fr-priv-group">${switchRow('custom', 'Eigene Regeln statt Standard', 'Aus = deine Standard-Privatsphäre gilt', hasCustom)}</div>
    ` : ''}

    <div data-fields ${isFriend && !hasCustom ? 'hidden' : ''}>
      <div class="fr-priv-sub">Schnellwahl</div>
      <div class="fr-presets">
        ${Object.entries(PRIVACY_PRESETS).map(([k, pr]) => `<button class="fr-preset" type="button" data-preset="${k}">${esc(pr.label)}</button>`).join('')}
      </div>

      <div class="fr-priv-sub">Profil &amp; Spiele</div>
      <div class="fr-priv-group">
        ${switchRow('sharing', 'Teilen aktiv', 'Aus pausiert sofort alle Freigaben', cur.sharing)}
        ${switchRow('avatar', 'Profilbild zeigen', 'Dein Name wird immer angezeigt', cur.avatar)}
        ${switchRow('badges', 'Ausgerüstete Abzeichen zeigen', 'Deine bis zu 3 Pins am Profil', cur.badges)}
        ${switchRow('stats', 'Karten- & Set-Anzahl zeigen', 'Zähler ohne Geldwert', cur.stats)}
      </div>
      ${!isFriend ? `<label class="field" style="margin-top:8px"><span>Anzeigename für Freunde (optional)</span>
        <input name="displayName" value="${esc(cur.displayName || '')}" placeholder="${esc(ctx.profile?.name || 'Dein Profilname')}" maxlength="40"></label>` : ''}

      <div class="fr-priv-sub">Welche Spiele freigeben</div>
      <div class="fr-priv-group">
        ${Games.GAMES.map((gm) => switchRow(`game_${gm.id}`, gm.name, '', gameSet.has(gm.id))).join('')}
      </div>

      <div class="fr-priv-sub">Bereiche teilen</div>
      <div class="fr-priv-group">
        ${switchRow('showcase', 'Vitrine teilen', 'Deine Lieblingskarten je Spiel', cur.showcase)}
        ${switchRow('dups', 'Doppelte zum Tauschen', 'Nur Karten ab Anzahl ×2', cur.dups)}
        ${switchRow('wishes', 'Wunschliste teilen', 'Ohne deine Zielpreise', cur.wishes)}
        ${switchRow('sealed', 'Sealed-Produkte teilen', 'Display, ETB, Booster usw.', cur.sealed)}
        ${switchRow('sets', 'Set-Fortschritte teilen', 'Wie viele Karten du je Set hast', cur.sets)}
        ${switchRow('collection', 'Ganze Sammlung teilen', 'Alle Einzelkarten der erlaubten Spiele', cur.collection)}
      </div>
      ${albumRows}

      <div class="fr-priv-sub">Details &amp; Preisgrenze</div>
      <div class="fr-priv-group">
        ${switchRow('prices', 'Marktpreise einblenden', 'Standardmäßig aus', cur.prices)}
        ${switchRow('condition', 'Kartenzustand zeigen', 'NM, EX, GD usw.', cur.condition)}
        ${switchRow('showQty', 'Genaue Stückzahl zeigen', 'Aus = nur „Tauschbar“ statt ×3', cur.showQty)}
      </div>
      <label class="field" style="margin-top:8px"><span>Teure Karten verstecken</span>
        <select name="maxPrice">${capOptions.map(([v, label]) => `<option value="${v}" ${Number(cur.maxPrice || 0) === v ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>
      </label>
    </div>

    <div class="fr-preview-bar" data-preview></div>

    ${!isFriend && FriendsNet.hasFriends() ? `
      <div class="fr-priv-group" style="margin-top:4px">
        <button class="set-row" type="button" data-revoke><span class="k">${icon.close}Offene Einladungen sperren</span><span class="v">Widerrufen</span></button>
      </div>
    ` : ''}

    <div class="sheet-actions"><button class="btn outline" type="button" data-close>Abbrechen</button><button class="btn primary" type="submit">Speichern</button></div>`, (form) => {
    const customBox = form.querySelector('[name="custom"]');
    const fieldsBox = form.querySelector('[data-fields]');
    const previewEl = form.querySelector('[data-preview]');

    const readFormPrivacy = () => {
      if (isFriend && customBox && !customBox.checked) return g;
      return FriendsNet.normalizePrivacy({
        sharing: form.sharing.checked,
        displayName: !isFriend && form.displayName ? form.displayName.value : cur.displayName,
        avatar: form.avatar.checked,
        badges: form.badges.checked,
        games: Games.GAMES.map((gm) => gm.id).filter((id) => form[`game_${id}`]?.checked),
        showcase: form.showcase.checked,
        dups: form.dups.checked,
        wishes: form.wishes.checked,
        sealed: form.sealed.checked,
        sets: form.sets.checked,
        collection: form.collection.checked,
        albumIds: [...form.querySelectorAll('input[name="album"]:checked')].map((x) => x.value),
        prices: form.prices.checked,
        condition: form.condition.checked,
        showQty: form.showQty.checked,
        stats: form.stats.checked,
        maxPrice: Number(form.maxPrice?.value || 0),
      }, cur);
    };

    const updatePreview = () => {
      if (fieldsBox && customBox) fieldsBox.hidden = !customBox.checked;
      const p = readFormPrivacy();
      if (!p.sharing) {
        previewEl.textContent = 'Vorschau: Teilen pausiert – es wird nichts geteilt.';
        return;
      }
      const snap = buildSnapshotFor(f || null, ctx, p);
      const scN = showcaseCards(snap).length;
      const bits = [];
      if (snap.profile?.badges?.length) bits.push(`Abzeichen ${snap.profile.badges.length}`);
      if (scN) bits.push(`Vitrine ${scN}`);
      if (snap.dups.length) bits.push(`Doppelte ${snap.dups.length}`);
      if (snap.albums.length) bits.push(`${snap.albums.length} ${snap.albums.length === 1 ? 'Album' : 'Alben'}`);
      if (snap.wishes.length) bits.push(`Wunschliste ${snap.wishes.length}`);
      if (snap.sealed.length) bits.push(`Sealed ${snap.sealed.length}`);
      if (snap.sets.length) bits.push(`Sets ${snap.sets.length}`);
      if (snap.collection.length) bits.push(`Sammlung ${snap.collection.length}`);
      previewEl.textContent = bits.length
        ? `Vorschau für Freunde: ${bits.join(' · ')}`
        : 'Vorschau: Aktuell nur Name & Profilbild sichtbar.';
    };

    form.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = PRIVACY_PRESETS[btn.dataset.preset];
        if (!preset) return;
        for (const [k, val] of Object.entries(preset.patch)) {
          if (form[k] && form[k].type === 'checkbox') form[k].checked = Boolean(val);
        }
        updatePreview();
      });
    });

    form.querySelector('[data-revoke]')?.addEventListener('click', async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true;
      try {
        const count = await FriendsNet.revokeInvites();
        ctx.toast(count ? `${count} offene Einladung(en) widerrufen` : 'Keine offenen Einladungen aktiv');
      } catch (ex) {
        ctx.toast(ex?.message || 'Konnte Einladungen nicht widerrufen.');
      } finally {
        b.disabled = false;
      }
    });

    form.addEventListener('change', updatePreview);
    form.addEventListener('input', updatePreview);
    updatePreview();

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (isFriend) {
        FriendsNet.updateFriendMeta(f.id, {
          alias: form.alias?.value || '',
          note: form.note?.value || '',
          muted: form.showMatches ? !form.showMatches.checked : f.muted,
        });
        if (customBox && !customBox.checked) FriendsNet.setFriendPrivacy(f.id, null);
        else FriendsNet.setFriendPrivacy(f.id, readFormPrivacy());
      } else {
        FriendsNet.setGlobalPrivacy(readFormPrivacy());
      }
      ctx.closeSheet();
      FriendsNet.schedulePublish((fr) => buildSnapshotFor(fr, ctx));
      ctx.toast('Einstellungen gespeichert');
      ctx.render();
    });
  });
}

export function openFriendCardSheet(fid, idx, ctx) {
  const f = FriendsNet.getFriend(fid);
  const c = renderedCards.get(fid)?.[Number(idx)];
  if (!f || !c) return;
  const imgSrc = FriendsNet.friendCardImages(c, 'high');
  const meta = [Games.gameName(c.game), c.setName, c.localId, c.rarity, c.condition ? ctx.conditionName(c.condition) : ''].filter(Boolean);
  const alreadyWish = typeof ctx.wishDupOf === 'function' ? ctx.wishDupOf(c) : null;
  const cm = typeof ctx.cardmarketLinks === 'function'
    ? ctx.cardmarketLinks(c)
    : { mainUrl: Games.cardmarketUrl(c), searchUrl: Games.cardmarketArtworkSearch(c), hasDirect: !!Games.cardmarketProductId(c) };

  ctx.openSheet(`
    <div class="fr-card-sheet">
      <div class="fr-cs-img">${imgSrc.length ? ctx.cardImg(imgSrc, c.name) : `<div class="card-img ph">${icon.card}</div>`}</div>
      <div class="fr-cs-info">
        <h2 class="sheet-title">${esc(c.name)}</h2>
        <p class="muted small">${esc(meta.join(' · '))}</p>
        ${c.tradeQty ? `<span class="fr-match-pill">×${c.tradeQty}</span>` : ''}
        ${c.price ? `<p class="fr-cs-price">${esc(ctx.fmtPrice(c.price.value, c.price.currency))}</p>` : ''}
      </div>
    </div>
    ${cm?.mainUrl ? `
      <div class="fr-cs-cm">
        <a class="btn outline block" href="${esc(cm.mainUrl)}" target="_blank" rel="noopener">${icon.external}Auf Cardmarket ansehen</a>
        ${cm.hasDirect && cm.searchUrl ? `<a class="link-btn fr-cs-cm-alt" href="${esc(cm.searchUrl)}" target="_blank" rel="noopener">${icon.search}Ähnliche Karten &amp; Artworks suchen</a>` : ''}
      </div>` : ''}
    <div class="sheet-actions">
      <button class="btn outline" type="button" data-close>Schließen</button>
      ${typeof ctx.addFriendCardToTrade === 'function' ? `<button class="btn outline" type="button" data-trade>${icon.swap}Tauschen</button>` : ''}
      ${c.kind !== 'sealed' && typeof ctx.addWishFromFriend === 'function'
        ? (alreadyWish
          ? '<button class="btn outline" type="button" disabled>Schon auf Wunschliste</button>'
          : '<button class="btn primary" type="button" data-wish>Auf Wunschliste</button>')
        : ''}
    </div>`, (form) => {
    form.querySelector('[data-trade]')?.addEventListener('click', () => {
      ctx.closeSheet();
      ctx.addFriendCardToTrade(f, c);
    });
    form.querySelector('[data-wish]')?.addEventListener('click', () => {
      ctx.addWishFromFriend(c);
      ctx.closeSheet();
    });
  });
}
