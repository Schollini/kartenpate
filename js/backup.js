// Datensicherung: alle Karten, Alben, eigene Kartenbilder und das Profil als eine Datei.
import * as DB from './db.js';

export async function createBackup(appVersion) {
  const cards = await DB.allCards();
  // Eigene Kartenbilder (nur wo eins hinterlegt ist) als data:-Text mitsichern
  const own = new Map((await DB.allPhotos().catch(() => [])).filter((r) => typeof r.full === 'string').map((r) => [r.id, r]));
  const out = cards.map(({ photo, thumb, ...c }) => (own.has(c.id) ? { ...c, photo: own.get(c.id).full, thumb: own.get(c.id).thumb } : c));
  let profile = {};
  try { profile = JSON.parse(localStorage.getItem('karten.profile') || '{}') || {}; } catch { /* leer */ }
  let albums = [];
  try { albums = JSON.parse(localStorage.getItem('karten.albums') || '[]') || []; } catch { /* leer */ }
  let wishlist = [];
  try { wishlist = JSON.parse(localStorage.getItem('karten.wishlist') || '[]') || []; } catch { /* leer */ }
  // „app“ bleibt aus Kompatibilität „kartenpate“, damit ältere und neuere Versionen die Datei lesen können
  const json = JSON.stringify({ app: 'kartenpate', version: appVersion, exportedAt: new Date().toISOString(), profile, albums, wishlist, cards: out });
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

// Vorhandene Karten bleiben erhalten, nur neue kommen dazu
export async function importBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { throw new Error('Die Datei ist keine Cultor-TCG-Sicherung.'); }
  if (data?.app !== 'kartenpate' || !Array.isArray(data.cards)) throw new Error('Die Datei ist keine Cultor-TCG-Sicherung.');
  const existing = new Set((await DB.allCards()).map((c) => c.id));
  let added = 0;
  for (const c of data.cards) {
    if (!c?.id || existing.has(c.id)) continue;
    const { photo, thumb, ...data } = c;
    await DB.putCard(data);
    // Eigenes Kartenbild mitnehmen, wenn es eins gibt
    if (typeof photo === 'string' && photo.startsWith('data:image/')) await DB.putPhoto(c.id, photo, thumb).catch(() => {});
    added += 1;
  }
  if (data.profile && typeof data.profile === 'object') {
    try {
      const own = JSON.parse(localStorage.getItem('karten.profile') || '{}') || {};
      const merged = { ...own };
      if (!own.name && data.profile.name) merged.name = data.profile.name;
      // Vitrine: früher eine Liste, heute je Spiel eine Liste
      const has = (sc) => (Array.isArray(sc) ? sc.length : sc && typeof sc === 'object' ? Object.values(sc).some((l) => Array.isArray(l) && l.length) : false);
      if (!has(own.showcase) && has(data.profile.showcase)) merged.showcase = data.profile.showcase;
      if (!own.avatar && typeof data.profile.avatar === 'string' && data.profile.avatar.startsWith('data:image/')) merged.avatar = data.profile.avatar;
      localStorage.setItem('karten.profile', JSON.stringify(merged));
    } catch { /* egal */ }
  }
  // Alben dazunehmen, die es hier noch nicht gibt
  if (Array.isArray(data.albums) && data.albums.length) {
    try {
      const own = JSON.parse(localStorage.getItem('karten.albums') || '[]') || [];
      const ids = new Set(own.map((a) => a.id));
      localStorage.setItem('karten.albums', JSON.stringify([...own, ...data.albums.filter((a) => a?.id && !ids.has(a.id))]));
    } catch { /* egal */ }
  }
  // Wunschliste dazunehmen
  if (Array.isArray(data.wishlist) && data.wishlist.length) {
    try {
      const own = JSON.parse(localStorage.getItem('karten.wishlist') || '[]') || [];
      const ids = new Set(own.map((w) => w.id));
      localStorage.setItem('karten.wishlist', JSON.stringify([...own, ...data.wishlist.filter((w) => w?.id && !ids.has(w.id))]));
    } catch { /* egal */ }
  }
  return { added, skipped: data.cards.length - added };
}
