// Netzwerk- und Privatsphäre-Schicht für Freunde in Cultor TCG (eigenes Firebase-Projekt „cultor-tcg“, Ende-zu-Ende-verschlüsselt).
// Ohne Freunde wird nichts geladen und keine Verbindung aufgebaut.
import * as C from './crypto.js';
import * as TCG from './tcg.js';
import { FIREBASE } from './firebase-config.js';

const STORAGE_KEY = 'karten.social';
const INVITE_DAYS = 7;
const MAX_ARRAY = { showcase: 12, dups: 500, albums: 30, wishes: 300, sealed: 300, collection: 600, sets: 200 };

const GAMES_LIST = ['pokemon', 'onepiece', 'yugioh'];
const GAMES_SET = new Set(GAMES_LIST);
const KINDS_SET = new Set(['card', 'sealed']);
const CURS_SET = new Set(['EUR', 'USD']);
const PRIV_BOOL_KEYS = [
  'sharing', 'avatar', 'badges', 'showcase', 'dups', 'wishes',
  'sealed', 'collection', 'sets', 'prices', 'condition', 'showQty', 'stats',
];
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const isPlainObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const safeHttpUrl = (v) => {
  if (typeof v !== 'string' || !v) return '';
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch {
    return '';
  }
};
export const safeDataImg = (v, maxLen = 250000) => (
  typeof v === 'string' && v.length <= maxLen && /^data:image\/(?!svg\+xml\b)[a-z0-9.+-]+[;,]/i.test(v) ? v : ''
);
const cleanStr = (v, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function defaultPrivacy() {
  return {
    sharing: true,
    displayName: '',
    avatar: true,
    badges: true,
    games: [...GAMES_LIST],
    showcase: true,
    dups: true,
    wishes: true,
    sealed: false,
    collection: false,
    sets: false,
    albumIds: [],
    prices: false,
    condition: true,
    showQty: true,
    stats: false,
    maxPrice: 0,
  };
}

export function normalizePrivacy(raw, fallback = defaultPrivacy()) {
  const base = isPlainObj(fallback) ? fallback : defaultPrivacy();
  const src = isPlainObj(raw) ? raw : {};
  const out = {};
  for (const k of PRIV_BOOL_KEYS) {
    out[k] = typeof src[k] === 'boolean' ? src[k] : Boolean(base[k]);
  }
  out.displayName = cleanStr(typeof src.displayName === 'string' ? src.displayName : base.displayName, 40);
  const rawGames = Array.isArray(src.games) ? src.games : (Array.isArray(base.games) ? base.games : GAMES_LIST);
  out.games = [...new Set(rawGames.filter((g) => typeof g === 'string' && GAMES_SET.has(g)))];
  const rawAlbums = Array.isArray(src.albumIds) ? src.albumIds : (Array.isArray(base.albumIds) ? base.albumIds : []);
  out.albumIds = [...new Set(rawAlbums.filter((id) => typeof id === 'string' && id.trim() && id.length <= 120))].slice(0, 50);
  const mp = src.maxPrice !== undefined ? Number(src.maxPrice) : Number(base.maxPrice);
  out.maxPrice = Number.isFinite(mp) && mp >= 0 ? Math.min(100000, Math.round(mp * 100) / 100) : 0;
  return out;
}

function sanitizeCard(raw) {
  if (!isPlainObj(raw)) return null;
  const game = typeof raw.game === 'string' && GAMES_SET.has(raw.game) ? raw.game : '';
  if (!game) return null;
  const kind = typeof raw.kind === 'string' && KINDS_SET.has(raw.kind) ? raw.kind : 'card';
  const name = cleanStr(raw.name, 120);
  if (!name) return null;
  const out = {
    game,
    kind,
    tcgId: cleanStr(raw.tcgId, 80),
    ygoId: Number.isFinite(Number(raw.ygoId)) && Number(raw.ygoId) > 0 ? Math.round(Number(raw.ygoId)) : null,
    code: cleanStr(raw.code, 40),
    cmId: Number.isFinite(Number(raw.cmId)) && Number(raw.cmId) > 0 ? Math.round(Number(raw.cmId)) : null,
    name,
    setName: cleanStr(raw.setName, 120),
    localId: cleanStr(raw.localId, 40),
    rarity: cleanStr(raw.rarity, 60),
    condition: cleanStr(raw.condition, 30),
    sealedType: cleanStr(raw.sealedType, 30),
    image: safeHttpUrl(raw.image),
    imageSmall: safeHttpUrl(raw.imageSmall),
    lang: typeof raw.lang === 'string' && /^[a-z]{2}(-[a-z]{2})?$/.test(raw.lang) ? raw.lang : '',
    price: null,
  };
  if (isPlainObj(raw.price) && Number.isFinite(Number(raw.price.value)) && Number(raw.price.value) >= 0) {
    const currency = CURS_SET.has(raw.price.currency) ? raw.price.currency : 'EUR';
    out.price = { value: Math.round(Number(raw.price.value) * 100) / 100, currency };
  }
  if (Number.isFinite(Number(raw.tradeQty)) && Number(raw.tradeQty) >= 1) {
    out.tradeQty = Math.min(9999, Math.round(Number(raw.tradeQty)));
  }
  return out;
}

function sanitizeSetProgress(raw) {
  if (!isPlainObj(raw)) return null;
  const game = typeof raw.game === 'string' && GAMES_SET.has(raw.game) ? raw.game : '';
  const name = cleanStr(raw.name, 100);
  if (!game || !name) return null;
  return {
    game,
    id: cleanStr(raw.id, 60),
    name,
    owned: Math.max(0, Math.min(99999, Math.round(Number(raw.owned) || 0))),
    total: Math.max(0, Math.min(99999, Math.round(Number(raw.total) || 0))),
  };
}

// Bildadressen einer Freundeskarte, wie bei eigenen Karten: Pokémon-Bilder (TCGdex) brauchen
// eine Endung (/low.webp) und haben Ersatzquellen; die gespeicherte Adresse allein lädt nicht.
export function friendCardImages(c, quality = 'low') {
  if (!c) return [];
  if (c.kind === 'sealed' || (c.game || 'pokemon') !== 'pokemon') {
    return [quality === 'high' ? c.image || c.imageSmall : c.imageSmall || c.image].filter(Boolean);
  }
  return TCG.imageCandidates(c.image, c.tcgId, quality, c.lang);
}

export function sanitizeFriendSnap(raw, fallbackName = '') {
  if (!isPlainObj(raw)) return null;
  const prof = isPlainObj(raw.profile) ? raw.profile : {};
  const sharing = raw.sharing !== false;
  const showcase = {};
  if (sharing && isPlainObj(raw.showcase)) {
    for (const g of GAMES_SET) {
      if (Array.isArray(raw.showcase[g])) {
        const list = raw.showcase[g].slice(0, MAX_ARRAY.showcase).map(sanitizeCard).filter(Boolean);
        if (list.length) showcase[g] = list;
      }
    }
  }
  const showcaseMore = {};
  if (sharing && isPlainObj(raw.showcaseMore)) {
    for (const g of GAMES_SET) {
      if (!Array.isArray(raw.showcaseMore[g])) continue;
      // Genau vier Plätze (Vitrine 2 bis 5), leere bleiben leer, damit die Nummern stimmen
      const rows = [0, 1, 2, 3].map((k) => {
        const row = raw.showcaseMore[g][k];
        return Array.isArray(row) ? row.slice(0, MAX_ARRAY.showcase).map(sanitizeCard).filter(Boolean) : [];
      });
      if (rows.some((l) => l.length)) showcaseMore[g] = rows;
    }
  }
  const listOf = (arr, limit, fn) => (sharing && Array.isArray(arr) ? arr.slice(0, limit).map(fn).filter(Boolean) : []);
  const dups = listOf(raw.dups, MAX_ARRAY.dups, sanitizeCard);
  const albums = [];
  if (sharing && Array.isArray(raw.albums)) {
    for (const a of raw.albums.slice(0, MAX_ARRAY.albums)) {
      if (!isPlainObj(a)) continue;
      const aGame = GAMES_SET.has(a.game) ? a.game : 'pokemon';
      const aName = cleanStr(a.name, 80);
      if (!aName) continue;
      const cards = Array.isArray(a.cards) ? a.cards.slice(0, MAX_ARRAY.dups).map(sanitizeCard).filter(Boolean) : [];
      albums.push({ id: cleanStr(a.id, 80) || aName, name: aName, game: aGame, cards });
    }
  }
  const wishes = listOf(raw.wishes, MAX_ARRAY.wishes, sanitizeCard);
  const sealed = listOf(raw.sealed, MAX_ARRAY.sealed, sanitizeCard);
  const collection = listOf(raw.collection, MAX_ARRAY.collection, sanitizeCard);
  const sets = listOf(raw.sets, MAX_ARRAY.sets, sanitizeSetProgress);
  const out = {
    v: 1,
    sharing,
    updatedAt: Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0 ? Number(raw.updatedAt) : 0,
    profile: {
      name: cleanStr(prof.name, 60) || cleanStr(fallbackName, 60),
      avatar: safeDataImg(prof.avatar),
      ...(sharing && Array.isArray(prof.badges)
        ? (() => {
          const b = [...new Set(prof.badges.filter((id) => typeof id === 'string' && /^[a-z0-9-]{2,32}$/.test(id)))].slice(0, 3);
          return b.length ? { badges: b } : {};
        })()
        : {}),
    },
    showcase,
    showcaseMore,
    dups,
    albums,
    wishes,
    sealed,
    collection,
    sets,
  };
  if (Number.isFinite(Number(prof.cardCount)) && Number(prof.cardCount) >= 0) {
    out.profile.cardCount = Math.min(999999, Math.round(Number(prof.cardCount)));
  }
  if (Number.isFinite(Number(prof.setCount)) && Number(prof.setCount) >= 0) {
    out.profile.setCount = Math.min(99999, Math.round(Number(prof.setCount)));
  }
  return out;
}

// ---------- Lokaler Zustand (in localStorage unter karten.social)

function normFriendRec(f, privacyBase) {
  return {
    id: cleanStr(f.id, 80),
    uid: cleanStr(f.uid, 128),
    key: typeof f.key === 'string' ? f.key : '',
    pub: typeof f.pub === 'string' ? f.pub : '',
    name: cleanStr(f.name, 60),
    alias: cleanStr(f.alias, 40),
    note: cleanStr(f.note, 200),
    muted: Boolean(f.muted),
    since: Number.isFinite(f.since) ? f.since : Date.now(),
    status: f.status === 'ok' ? 'ok' : 'pending',
    lost: Boolean(f.lost),
    privacy: isPlainObj(f.privacy) ? normalizePrivacy(f.privacy, privacyBase) : null,
  };
}

function loadState() {
  if (typeof localStorage === 'undefined') {
    return { identity: null, friends: [], privacy: defaultPrivacy(), snaps: {}, invitedUntil: 0 };
  }
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (!isPlainObj(raw)) return { identity: null, friends: [], privacy: defaultPrivacy(), snaps: {}, invitedUntil: 0 };
    const priv = normalizePrivacy(raw.privacy);
    const friends = Array.isArray(raw.friends)
      ? raw.friends.filter((f) => isPlainObj(f) && typeof f.id === 'string' && typeof f.uid === 'string' && typeof f.pub === 'string')
        .map((f) => normFriendRec(f, priv))
      : [];
    const snaps = {};
    if (isPlainObj(raw.snaps)) {
      for (const f of friends) {
        const clean = sanitizeFriendSnap(raw.snaps[f.id], f.name);
        if (clean) snaps[f.id] = clean;
      }
    }
    return {
      identity: isPlainObj(raw.identity) && raw.identity.pub && raw.identity.priv && raw.identity.id ? raw.identity : null,
      friends,
      privacy: priv,
      snaps,
      // Offene eigene Einladung: bis dahin verbindet sich die App beim Start, damit Antworten ankommen
      invitedUntil: Number.isFinite(raw.invitedUntil) && raw.invitedUntil > Date.now() ? raw.invitedUntil : 0,
    };
  } catch {
    return { identity: null, friends: [], privacy: defaultPrivacy(), snaps: {}, invitedUntil: 0 };
  }
}

let state = loadState();
function saveState() {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch { /* Speicher voll */ }
}

const listeners = new Set();
export function onUpdate(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(info) {
  listeners.forEach((fn) => { try { fn(info); } catch (ex) { console.error(ex); } });
}

export function getGlobalPrivacy() { return normalizePrivacy(state.privacy); }
export function setGlobalPrivacy(next) {
  state.privacy = normalizePrivacy(next);
  saveState();
  emit({ privacy: true });
}
export function effectivePrivacy(friend) {
  const g = getGlobalPrivacy();
  if (!friend || !isPlainObj(friend.privacy)) return g;
  return normalizePrivacy(friend.privacy, g);
}
export function setFriendPrivacy(id, nextOrNull) {
  const f = state.friends.find((x) => x.id === id);
  if (!f) return;
  f.privacy = nextOrNull === null ? null : normalizePrivacy(nextOrNull, getGlobalPrivacy());
  saveState();
  emit({ privacy: true, friendId: id });
}
export function updateFriendMeta(id, patch = {}) {
  const f = state.friends.find((x) => x.id === id);
  if (!f || !isPlainObj(patch)) return;
  if ('alias' in patch) f.alias = cleanStr(patch.alias, 40);
  if ('note' in patch) f.note = cleanStr(patch.note, 200);
  if ('muted' in patch) f.muted = Boolean(patch.muted);
  saveState();
  emit({ meta: true, friendId: id });
}

export const hasFriends = () => state.friends.length > 0;
// Verbindung nötig: Freunde vorhanden oder eine eigene Einladung ist noch offen
export const needsConnection = () => hasFriends() || (state.invitedUntil || 0) > Date.now();
// ready: Stand darf angezeigt werden – bestätigt, oder schon mit der Einladung mitgekommen
const withSnap = (f) => {
  const snap = state.snaps[f.id] || null;
  return { ...f, snap, ready: f.status === 'ok' || (!f.lost && Boolean(snap)) };
};
export function getFriends() {
  return [...state.friends]
    .sort((a, b) => (a.status === b.status ? (a.alias || a.name || '').localeCompare(b.alias || b.name || '', 'de') : a.status === 'ok' ? -1 : 1))
    .map(withSnap);
}
export function getFriend(id) {
  const f = state.friends.find((x) => x.id === id);
  return f ? withSnap(f) : null;
}

// ---------- Sicherung & Wiederherstellung (ohne fremde Stände)

function stripProto(v, depth = 0) {
  if (depth > 8 || v === null || typeof v === 'function' || typeof v === 'symbol') return null;
  if (typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => stripProto(x, depth + 1));
  const out = {};
  for (const [k, val] of Object.entries(v)) {
    if (!BAD_KEYS.has(k)) out[k] = stripProto(val, depth + 1);
  }
  return out;
}

export function exportSocialState() {
  if (!state.identity && !state.friends.length) return null;
  return {
    identity: state.identity,
    friends: state.friends,
    privacy: getGlobalPrivacy(),
  };
}

export function importSocialState(raw) {
  if (!isPlainObj(raw)) return false;
  const clean = stripProto(raw);
  if (!isPlainObj(clean)) return false;
  let changed = false;
  if (isPlainObj(clean.privacy)) {
    state.privacy = normalizePrivacy(clean.privacy, state.privacy);
    changed = true;
  }
  if (!state.friends.length && isPlainObj(clean.identity) && clean.identity.pub && clean.identity.priv && clean.identity.id) {
    state.identity = clean.identity;
    if (Array.isArray(clean.friends)) {
      state.friends = clean.friends
        .filter((f) => isPlainObj(f) && typeof f.id === 'string' && typeof f.uid === 'string' && typeof f.pub === 'string')
        .map((f) => normFriendRec(f, state.privacy));
    }
    changed = true;
  }
  if (changed) saveState();
  return changed;
}

// ---------- Firebase-Anbindung (wird erst bei Bedarf geladen)

let base = null;
let F = null;
let uid = null;
let status = 'off'; // 'off' | 'connecting' | 'online' | 'error'
let lastError = '';
let connectPromise = null;
const ownUnsubs = [];
const friendUnsubs = new Map();
const retryTimers = new Map();
const handledInbox = new Set();
const lastFor = new Map(); // friend.uid → letzter versendeter Stand-Fingerabdruck
let latestBuildSnapFn = null;

export const getStatus = () => status;
export const getError = () => lastError;

async function ensureBase() {
  if (base) return base;
  F = await import('./vendor/firebase.mjs');
  const app = F.initializeApp(FIREBASE, 'kartenpate');
  const auth = F.initializeAuth(app, { persistence: [F.indexedDBLocalPersistence, F.browserLocalPersistence] });
  let fs;
  try {
    fs = F.initializeFirestore(app, { localCache: F.persistentLocalCache() });
  } catch {
    fs = F.initializeFirestore(app, { localCache: F.memoryLocalCache() });
  }
  base = { app, auth, fs };
  return base;
}

const Bytes = (u8) => F.Bytes.fromUint8Array(u8);
const bytesOf = (b) => (b && typeof b.toUint8Array === 'function' ? b.toUint8Array() : new Uint8Array(b || []));
const meRef = () => F.doc(base.fs, 'tcg_users', uid);

async function ensureIdentity() {
  if (state.identity?.pub && state.identity?.priv && state.identity?.id && state.identity?.key) return state.identity;
  const pair = await C.newKeyPair();
  state.identity = { id: C.b64(C.randomBytes(12)), key: C.newContentKey(), pub: pair.pub, priv: pair.priv, uid: uid || '' };
  saveState();
  return state.identity;
}

async function waitForUser(auth) {
  if (auth.currentUser) return auth.currentUser;
  const existing = await new Promise((resolve) => {
    const stop = F.onAuthStateChanged(auth, (u) => { stop(); resolve(u); });
  });
  if (existing) return existing;
  return (await F.signInAnonymously(auth)).user;
}

async function sendTo(friend, type, payload) {
  const ident = await ensureIdentity();
  await F.setDoc(F.doc(base.fs, 'tcg_users', friend.uid, 'inbox', uid), {
    from: uid,
    pub: ident.pub,
    type,
    data: Bytes(await C.sealFor(ident.priv, friend.pub, payload)),
    at: F.serverTimestamp(),
  });
}

function stopFriend(id) {
  (friendUnsubs.get(id) || []).forEach((u) => u());
  friendUnsubs.delete(id);
  clearTimeout(retryTimers.get(id));
  retryTimers.delete(id);
}

function listenFriend(rec) {
  if (!base || !uid) return;
  stopFriend(rec.id);
  const subs = [];
  friendUnsubs.set(rec.id, subs);
  const live = () => friendUnsubs.get(rec.id) === subs && state.friends.some((x) => x.id === rec.id);

  subs.push(F.onSnapshot(F.doc(base.fs, 'tcg_users', rec.uid, 'for', uid), async (snap) => {
    if (!live()) return;
    const f = state.friends.find((x) => x.id === rec.id);
    if (!f) return;
    try {
      if (snap.exists() && snap.data().data) {
        const decrypted = await C.openFrom(state.identity.priv, f.pub, bytesOf(snap.data().data));
        if (!live()) return;
        const clean = sanitizeFriendSnap(decrypted, f.name);
        if (clean) {
          state.snaps[f.id] = clean;
          if (clean.profile.name && clean.profile.name !== f.name) f.name = clean.profile.name;
        }
      }
      const becameOk = f.status !== 'ok';
      if (becameOk) { f.status = 'ok'; f.lost = false; }
      saveState();
      emit({ snap: f.id });
      // Gerade bestätigt: eigenen Stand sofort schicken, nicht erst beim nächsten Start
      if (becameOk && latestBuildSnapFn && status === 'online') publishAll(latestBuildSnapFn).catch(() => {});
    } catch (ex) {
      console.warn('Freundesstand nicht lesbar', ex);
    }
  }, (err) => {
    if (!live()) return;
    const f = state.friends.find((x) => x.id === rec.id);
    if (!f) return;
    if (err?.code === 'permission-denied') {
      if (f.status === 'ok') { f.status = 'pending'; f.lost = true; saveState(); emit(); }
      retryTimers.set(rec.id, setTimeout(() => { if (status === 'online') listenFriend(f); }, 30000));
    } else {
      retryTimers.set(rec.id, setTimeout(() => { if (status === 'online') listenFriend(f); }, 60000));
    }
  }));
}

async function handleInbox(docSnap) {
  const m = docSnap.data();
  const ident = state.identity;
  let info = null;
  try {
    const p = await C.openFrom(ident.priv, m.pub, bytesOf(m.data));
    if (m.type === 'hello') {
      if (p.proof !== await C.inviteProof(ident.key)) throw new Error('ungültige Einladung');
      let f = state.friends.find((x) => x.id === p.id || x.pub === m.pub);
      const isNew = !f || f.status !== 'ok';
      if (!f) {
        f = {
          id: cleanStr(p.id, 80) || C.b64(C.randomBytes(8)),
          uid: m.from,
          key: typeof p.key === 'string' ? p.key : '',
          pub: m.pub,
          name: cleanStr(p.name, 60),
          alias: '',
          note: '',
          muted: false,
          since: Date.now(),
          status: 'ok',
          lost: false,
          privacy: null,
        };
        state.friends.push(f);
      } else {
        Object.assign(f, { uid: m.from, pub: m.pub, key: typeof p.key === 'string' ? p.key : f.key, name: cleanStr(p.name, 60) || f.name, status: 'ok', lost: false });
      }
      saveState();
      await F.updateDoc(meRef(), { friends: F.arrayUnion(m.from) });
      await sendTo(f, 'welcome', { id: ident.id });
      listenFriend(f);
      if (latestBuildSnapFn) await publishAll(latestBuildSnapFn);
      if (isNew) info = { joined: f.name || 'Jemand' };
    } else if (m.type === 'welcome' || m.type === 'move') {
      const f = state.friends.find((x) => x.pub === m.pub && x.id === p.id);
      if (f) {
        const oldUid = f.uid;
        f.uid = m.from;
        f.status = 'ok';
        f.lost = false;
        saveState();
        if (oldUid !== m.from) {
          await F.updateDoc(meRef(), { friends: F.arrayUnion(m.from) });
          await F.updateDoc(meRef(), { friends: F.arrayRemove(oldUid) }).catch(() => {});
        }
        if (m.type === 'move') await sendTo(f, 'welcome', { id: ident.id });
        listenFriend(f);
        if (latestBuildSnapFn) await publishAll(latestBuildSnapFn);
      }
    } else if (m.type === 'bye') {
      const f = state.friends.find((x) => x.pub === m.pub && (x.id === p.id || x.uid === m.from));
      if (f) await dropLocal(f, true);
    }
  } catch (ex) {
    console.warn('Nachricht verworfen', ex);
  }
  await F.deleteDoc(docSnap.ref).catch(() => {});
  emit(info);
}

async function dropLocal(rec, remote) {
  stopFriend(rec.id);
  state.friends = state.friends.filter((f) => f.id !== rec.id);
  delete state.snaps[rec.id];
  saveState();
  if (remote && uid && rec.uid) {
    lastFor.delete(rec.uid);
    if (!state.friends.some((f) => f.uid === rec.uid)) {
      F.updateDoc(meRef(), { friends: F.arrayRemove(rec.uid) }).catch(() => {});
    }
    F.deleteDoc(F.doc(base.fs, 'tcg_users', uid, 'for', rec.uid)).catch(() => {});
  }
}

export async function ensureConnected(buildSnapFn = null) {
  if (buildSnapFn) latestBuildSnapFn = buildSnapFn;
  if (status === 'online') return true;
  if (connectPromise) return connectPromise;
  status = 'connecting';
  lastError = '';
  emit();
  connectPromise = (async () => {
    try {
      const { auth, fs } = await ensureBase();
      const user = await waitForUser(auth);
      uid = user.uid;
      const ident = await ensureIdentity();
      const movedFrom = ident.uid && ident.uid !== uid ? ident.uid : null;
      if (ident.uid !== uid) {
        ident.uid = uid;
        saveState();
      }
      await F.setDoc(meRef(), {
        pub: ident.pub,
        friends: state.friends.map((f) => f.uid),
        updatedAt: F.serverTimestamp(),
      }, { merge: true });
      if (movedFrom) {
        for (const f of state.friends) {
          f.status = 'pending';
          f.lost = true;
          sendTo(f, 'move', { id: ident.id, oldUid: movedFrom }).catch(() => {});
        }
        saveState();
      }
      ownUnsubs.splice(0).forEach((u) => u());
      ownUnsubs.push(F.onSnapshot(F.collection(fs, 'tcg_users', uid, 'inbox'), (snap) => {
        snap.docChanges().filter((c) => c.type === 'added' && !handledInbox.has(c.doc.id + c.doc.data().type)).forEach((c) => {
          const k = c.doc.id + c.doc.data().type;
          handledInbox.add(k);
          handleInbox(c.doc).finally(() => handledInbox.delete(k));
        });
      }, (err) => console.warn('Posteingang', err)));
      for (const f of state.friends) listenFriend(f);
      status = 'online';
      lastError = '';
      emit();
      if (latestBuildSnapFn && state.friends.some((f) => f.status === 'ok' || !f.lost)) {
        publishAll(latestBuildSnapFn).catch(() => {});
      }
      return true;
    } catch (ex) {
      status = 'error';
      lastError = ex?.message || 'Keine Verbindung zu Firebase.';
      emit();
      return false;
    } finally {
      connectPromise = null;
    }
  })();
  return connectPromise;
}

export async function publishAll(buildSnapFn) {
  if (buildSnapFn) latestBuildSnapFn = buildSnapFn;
  if (status !== 'online' || !latestBuildSnapFn || !uid) return;
  const ident = await ensureIdentity();
  // Auch an frisch angenommene Einladungen (noch unbestätigt): deren Schlüssel kennen wir schon aus der Einladung
  const active = state.friends.filter((f) => f.status === 'ok' || (!f.lost && f.pub));
  for (const friend of active) {
    const snap = latestBuildSnapFn(friend);
    const print = JSON.stringify([friend.pub, { ...snap, updatedAt: 0 }]);
    if (lastFor.get(friend.uid) === print) continue;
    await F.setDoc(F.doc(base.fs, 'tcg_users', uid, 'for', friend.uid), {
      data: Bytes(await C.sealFor(ident.priv, friend.pub, snap)),
      at: F.serverTimestamp(),
    });
    lastFor.set(friend.uid, print);
  }
  for (const u of [...lastFor.keys()]) {
    if (active.some((f) => f.uid === u)) continue;
    await F.deleteDoc(F.doc(base.fs, 'tcg_users', uid, 'for', u)).catch(() => {});
    lastFor.delete(u);
  }
}

let pubTimer = null;
export function schedulePublish(buildSnapFn) {
  if (buildSnapFn) latestBuildSnapFn = buildSnapFn;
  if (!hasFriends()) return;
  clearTimeout(pubTimer);
  pubTimer = setTimeout(() => {
    if (status === 'online') publishAll(latestBuildSnapFn).catch((ex) => console.warn('Teilen fehlgeschlagen', ex));
  }, 1500);
}

export async function createInvite(profileName = '', buildSnapFn = null) {
  const ok = await ensureConnected(buildSnapFn);
  if (!ok) throw new Error(lastError || 'Keine Verbindung. Versuch es noch einmal.');
  const ident = await ensureIdentity();
  const priv = getGlobalPrivacy();
  const code = C.newInviteCode();
  const payload = { uid, pub: ident.pub, key: ident.key, id: ident.id, name: cleanStr(priv.displayName || profileName, 60) };
  const key = await C.codeKey(code);
  // Eigenen freigegebenen Stand mitschicken, damit der Freund ihn sofort sieht (nur mit dem Code lesbar)
  let data = null;
  if (latestBuildSnapFn) {
    try {
      data = await C.sealJson(key, { ...payload, snap: latestBuildSnapFn(null) });
      if (data.length > 900000) data = null;
    } catch { data = null; }
  }
  if (!data) data = await C.sealJson(key, payload);
  await F.setDoc(F.doc(base.fs, 'tcg_invites', await C.inviteId(code)), {
    owner: uid,
    data: Bytes(data),
    expires: F.Timestamp.fromMillis(Date.now() + INVITE_DAYS * 86400000),
  });
  state.invitedUntil = Date.now() + INVITE_DAYS * 86400000;
  saveState();
  return { code, days: INVITE_DAYS, name: payload.name };
}

export async function revokeInvites() {
  const ok = await ensureConnected();
  if (!ok || !uid) throw new Error(lastError || 'Keine Verbindung.');
  const inv = await F.getDocs(F.query(F.collection(base.fs, 'tcg_invites'), F.where('owner', '==', uid)));
  let n = 0;
  for (const d of inv.docs || []) {
    await F.deleteDoc(d.ref);
    n += 1;
  }
  state.invitedUntil = 0;
  saveState();
  return n;
}

export async function acceptInvite(rawInput, profileName = '', buildSnapFn = null) {
  const code = C.cleanCode(rawInput);
  if (!code) throw new Error('Der Code muss 8 Zeichen lang sein (z. B. ABCD EFGH).');
  const ok = await ensureConnected(buildSnapFn);
  if (!ok) throw new Error(lastError || 'Keine Verbindung. Versuch es noch einmal.');
  const ident = await ensureIdentity();
  const priv = getGlobalPrivacy();
  let snap;
  try {
    snap = await F.getDoc(F.doc(base.fs, 'tcg_invites', await C.inviteId(code)));
  } catch (ex) {
    if (ex?.code === 'permission-denied') throw new Error('Die Einladung ist abgelaufen. Bitte um eine neue.');
    throw new Error('Keine Verbindung. Versuch es gleich noch einmal.');
  }
  if (!snap.exists()) throw new Error('Diesen Code gibt es nicht. Prüf die Schreibweise.');
  const d = snap.data();
  if (d.expires?.toMillis && d.expires.toMillis() < Date.now()) throw new Error('Die Einladung ist abgelaufen.');
  const p = await C.openJson(await C.codeKey(code), bytesOf(d.data));
  if (p.uid === uid || p.id === ident.id) throw new Error('Das ist deine eigene Einladung. Schick sie an einen Freund.');
  const known = state.friends.find((f) => f.id === p.id);
  if (known && known.status === 'ok') return { friendId: p.id, name: known.alias || known.name || p.name, already: true };

  const rec = {
    id: cleanStr(p.id, 80),
    uid: p.uid,
    key: typeof p.key === 'string' ? p.key : '',
    pub: p.pub,
    name: cleanStr(p.name, 60),
    alias: known?.alias || '',
    note: known?.note || '',
    muted: Boolean(known?.muted),
    since: Date.now(),
    status: 'pending',
    lost: false,
    privacy: known?.privacy || null,
  };
  if (known) Object.assign(known, rec);
  else state.friends.push(rec);
  const invSnap = sanitizeFriendSnap(p.snap, rec.name);
  if (invSnap) state.snaps[rec.id] = invSnap;
  saveState();

  await F.updateDoc(meRef(), { friends: F.arrayUnion(p.uid) });
  await sendTo(rec, 'hello', {
    id: ident.id,
    key: ident.key,
    name: cleanStr(priv.displayName || profileName, 60),
    proof: await C.inviteProof(p.key),
  });
  listenFriend(rec);
  // Eigenen Stand sofort für den Einladenden ablegen, damit er nicht warten muss, bis wir die App wieder öffnen
  if (latestBuildSnapFn) await publishAll(latestBuildSnapFn).catch((ex) => console.warn('Teilen fehlgeschlagen', ex));
  emit();
  return { friendId: rec.id, name: rec.name };
}

export async function removeFriend(id) {
  const rec = state.friends.find((f) => f.id === id);
  if (!rec) return;
  await dropLocal(rec, status === 'online');
  if (status === 'online' && rec.uid && rec.pub && state.identity) {
    sendTo(rec, 'bye', { id: state.identity.id }).catch(() => {});
  }
  emit();
}

export async function deleteAll() {
  const ok = await ensureConnected();
  if (ok && uid) {
    for (const f of [...state.friends]) {
      await sendTo(f, 'bye', { id: state.identity.id }).catch(() => {});
      stopFriend(f.id);
    }
    for (const sub of ['inbox', 'for']) {
      const all = await F.getDocs(F.collection(base.fs, 'tcg_users', uid, sub)).catch(() => null);
      for (const d of all?.docs || []) await F.deleteDoc(d.ref).catch(() => {});
    }
    const inv = await F.getDocs(F.query(F.collection(base.fs, 'tcg_invites'), F.where('owner', '==', uid))).catch(() => null);
    for (const d of inv?.docs || []) await F.deleteDoc(d.ref).catch(() => {});
    await F.deleteDoc(meRef()).catch(() => {});
  } else {
    for (const f of [...state.friends]) stopFriend(f.id);
  }
  lastFor.clear();
  state.friends = [];
  state.snaps = {};
  state.invitedUntil = 0;
  saveState();
  emit();
}
