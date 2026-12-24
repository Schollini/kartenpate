// Datensicherung: alle Karten, Alben, eigene Kartenbilder und das Profil als eine Datei.
import * as DB from './db.js';
import * as FriendsNet from './friends-net.js';

export async function createBackup(appVersion) {
  const cards = await DB.allCards();
  // Eigene Kartenbilder (nur wo eins hinterlegt ist) als data:-Text mitsichern
  const own = new Map((await DB.allPhotos().catch(() => [])).filter((r) => typeof r.full === 'string').map((r) => [r.id, r]));
  // Angebote (offers) holt die App neu, sie müssen nicht in die Datei
  const out = cards.map(({ photo, thumb, offers, ...c }) => (own.has(c.id) ? { ...c, photo: own.get(c.id).full, thumb: own.get(c.id).thumb } : c));
  let profile = {};
  try { profile = JSON.parse(localStorage.getItem('karten.profile') || '{}') || {}; } catch { /* leer */ }
  let albums = [];
  try { albums = JSON.parse(localStorage.getItem('karten.albums') || '[]') || []; } catch { /* leer */ }
  let wishlist = [];
  try { wishlist = JSON.parse(localStorage.getItem('karten.wishlist') || '[]') || []; } catch { /* leer */ }
  let trades = [];
  try { trades = JSON.parse(localStorage.getItem('karten.trades') || '[]') || []; } catch { /* leer */ }
  let sales = [];
  try { sales = JSON.parse(localStorage.getItem('karten.sales') || '[]') || []; } catch { /* leer */ }
  const social = FriendsNet.exportSocialState();
  // „app“ bleibt aus Kompatibilität „kartenpate“, damit ältere und neuere Versionen die Datei lesen können
  const json = JSON.stringify({ app: 'kartenpate', version: appVersion, exportedAt: new Date().toISOString(), profile, albums, wishlist, ...(trades.length ? { trades } : {}), ...(sales.length ? { sales } : {}), ...(social ? { social } : {}), cards: out });
  const stamp = new Date().toISOString().slice(0, 10);
  return new File([json], `Cultor-TCG-Sicherung-${stamp}.json`, { type: 'application/json' });
}

export async function shareOrDownload(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return 'shared';
    } catch (ex) {
      if (ex.name === 'AbortError') return 'aborted';
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return 'downloaded';
}

const isPlainObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const safeDataImg = (v) => (typeof v === 'string' && /^data:image\/(?!svg\+xml\b)[a-z0-9.+-]+[;,]/i.test(v) ? v : '');
const safeHttpUrl = (v) => {
  if (typeof v !== 'string' || !v) return '';
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch {
    return '';
  }
};
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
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
function sanitizeCard(raw) {
  if (!isPlainObj(raw) || typeof raw.id !== 'string' || !raw.id.trim() || raw.id.length > 120) return null;
  const { photo, thumb, ...rest } = raw;
  const clean = stripProto(rest);
  if (!isPlainObj(clean)) return null;
  for (const k of ['image', 'imageSmall', 'imageLarge', 'url']) {
    if (k in clean && typeof clean[k] === 'string' && clean[k]) {
      clean[k] = safeHttpUrl(clean[k]) || safeDataImg(clean[k]);
    }
  }
  return { card: clean, photo: safeDataImg(photo), thumb: safeDataImg(thumb) };
}
function sanitizeList(list, mapItem) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (!isPlainObj(item) || typeof item.id !== 'string' || !item.id.trim() || item.id.length > 120) continue;
    const clean = stripProto(item);
    if (isPlainObj(clean)) out.push(mapItem ? mapItem(clean) : clean);
  }
  return out;
}

// Vorhandene Karten bleiben erhalten, nur neue kommen dazu
export async function importBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { throw new Error('Die Datei ist keine Cultor-TCG-Sicherung.'); }
  if (!isPlainObj(data) || data.app !== 'kartenpate' || !Array.isArray(data.cards)) throw new Error('Die Datei ist keine Cultor-TCG-Sicherung.');
  const existing = new Set((await DB.allCards()).map((c) => c.id));
  let added = 0;
  for (const raw of data.cards) {
    const parsed = sanitizeCard(raw);
    if (!parsed || existing.has(parsed.card.id)) continue;
    existing.add(parsed.card.id);
    await DB.putCard(parsed.card);
    // Eigenes Kartenbild mitnehmen, wenn es eins gibt
    if (parsed.photo) await DB.putPhoto(parsed.card.id, parsed.photo, parsed.thumb || '').catch(() => {});
    added += 1;
  }
  if (isPlainObj(data.profile)) {
    try {
      const parsedOwn = JSON.parse(localStorage.getItem('karten.profile') || '{}');
      const own = isPlainObj(parsedOwn) ? parsedOwn : {};
      const merged = { ...own };
      if (!own.name && typeof data.profile.name === 'string') merged.name = data.profile.name.slice(0, 80);
      // Vitrine: früher eine Liste, heute je Spiel eine Liste
      const has = (sc) => (Array.isArray(sc) ? sc.length : isPlainObj(sc) ? Object.values(sc).some((l) => Array.isArray(l) && l.length) : false);
      if (!has(own.showcase) && has(data.profile.showcase)) merged.showcase = stripProto(data.profile.showcase);
      const hasMore = (m) => isPlainObj(m) && Object.values(m).some((rows) => Array.isArray(rows) && rows.some((l) => Array.isArray(l) && l.length));
      if (!hasMore(own.showcaseMore) && hasMore(data.profile.showcaseMore)) merged.showcaseMore = stripProto(data.profile.showcaseMore);
      const avatar = safeDataImg(data.profile.avatar);
      if (!own.avatar && avatar) merged.avatar = avatar;
      if ((!Array.isArray(own.badges) || !own.badges.length) && Array.isArray(data.profile.badges)) {
        merged.badges = data.profile.badges.filter((id) => typeof id === 'string' && /^[a-z0-9-]{2,32}$/.test(id)).slice(0, 3);
      }
      localStorage.setItem('karten.profile', JSON.stringify(merged));
    } catch { /* egal */ }
  }
  // Alben dazunehmen, die es hier noch nicht gibt
  if (Array.isArray(data.albums) && data.albums.length) {
    try {
      const parsedOwn = JSON.parse(localStorage.getItem('karten.albums') || '[]');
      const own = Array.isArray(parsedOwn) ? parsedOwn : [];
      const ids = new Set(own.map((a) => a?.id));
      const next = sanitizeList(data.albums).filter((a) => !ids.has(a.id));
      localStorage.setItem('karten.albums', JSON.stringify([...own, ...next]));
    } catch { /* egal */ }
  }
  // Wunschliste dazunehmen
  if (Array.isArray(data.wishlist) && data.wishlist.length) {
    try {
      const parsedOwn = JSON.parse(localStorage.getItem('karten.wishlist') || '[]');
      const own = Array.isArray(parsedOwn) ? parsedOwn : [];
      const ids = new Set(own.map((w) => w?.id));
      const next = sanitizeList(data.wishlist, (w) => {
        if (typeof w.image === 'string' && w.image) w.image = safeHttpUrl(w.image) || safeDataImg(w.image);
        if (typeof w.url === 'string' && w.url) w.url = safeHttpUrl(w.url);
        return w;
      }).filter((w) => !ids.has(w.id));
      localStorage.setItem('karten.wishlist', JSON.stringify([...own, ...next]));
    } catch { /* egal */ }
  }
  if (Array.isArray(data.trades) && data.trades.length) {
    try {
      const parsedOwn = JSON.parse(localStorage.getItem('karten.trades') || '[]');
      const own = Array.isArray(parsedOwn) ? parsedOwn : [];
      const ids = new Set(own.map((t) => t?.id));
      const next = sanitizeList(data.trades).filter((t) => !ids.has(t.id));
      localStorage.setItem('karten.trades', JSON.stringify([...own, ...next].slice(0, 50)));
    } catch { /* egal */ }
  }
  if (Array.isArray(data.sales) && data.sales.length) {
    try {
      const parsedOwn = JSON.parse(localStorage.getItem('karten.sales') || '[]');
      const own = Array.isArray(parsedOwn) ? parsedOwn : [];
      const ids = new Set(own.map((s) => s?.id));
      const next = sanitizeList(data.sales).filter((s) => !ids.has(s.id));
      localStorage.setItem('karten.sales', JSON.stringify([...own, ...next].slice(0, 2000)));
    } catch { /* egal */ }
  }
  if (data.social) {
    try { FriendsNet.importSocialState(data.social); } catch { /* egal */ }
  }
  return { added, skipped: data.cards.length - added };
}
