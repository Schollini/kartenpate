// Datensicherung: alle Karten inklusive Fotos als eine Datei.
import * as DB from './db.js';

const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  if (!blob) { resolve(null); return; }
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

async function dataUrlToBlob(url) {
  if (typeof url !== 'string' || !url.startsWith('data:')) return null;
  const res = await fetch(url);
  return res.blob();
}

export async function createBackup(appVersion) {
  const cards = await DB.allCards();
  const out = [];
  const asBlob = (v) => (v instanceof Blob ? v : v instanceof ArrayBuffer ? new Blob([v], { type: 'image/jpeg' }) : null);
  for (const c of cards) {
    let photo = null;
    let thumb = null;
    try {
      const p = await DB.getPhoto(c.id);
      photo = await blobToDataUrl(asBlob(p?.full));
      thumb = await blobToDataUrl(asBlob(p?.thumb));
    } catch { /* Foto nicht lesbar: Karte trotzdem sichern */ }
    out.push({ ...c, photo, thumb });
  }
  let profile = {};
  try { profile = JSON.parse(localStorage.getItem('karten.profile') || '{}') || {}; } catch { /* leer */ }
  let albums = [];
  try { albums = JSON.parse(localStorage.getItem('karten.albums') || '[]') || []; } catch { /* leer */ }
  const json = JSON.stringify({ app: 'kartenpate', version: appVersion, exportedAt: new Date().toISOString(), profile, albums, cards: out });
  const stamp = new Date().toISOString().slice(0, 10);
  return new File([json], `Kartenpate-Sicherung-${stamp}.json`, { type: 'application/json' });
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
  try { data = JSON.parse(await file.text()); } catch { throw new Error('Die Datei ist keine Kartenpate-Sicherung.'); }
  if (data?.app !== 'kartenpate' || !Array.isArray(data.cards)) throw new Error('Die Datei ist keine Kartenpate-Sicherung.');
  const existing = new Set((await DB.allCards()).map((c) => c.id));
  let added = 0;
  for (const c of data.cards) {
    if (!c?.id || existing.has(c.id)) continue;
    const { photo, thumb, ...data } = c;
    await DB.putCard(data);
    const full = await dataUrlToBlob(photo);
    if (full) await DB.putPhoto(c.id, full, await dataUrlToBlob(thumb));
    added += 1;
  }
  if (data.profile && typeof data.profile === 'object') {
    try {
      const own = JSON.parse(localStorage.getItem('karten.profile') || '{}') || {};
      const merged = { ...own };
      if (!own.name && data.profile.name) merged.name = data.profile.name;
      if (!(own.showcase || []).length && Array.isArray(data.profile.showcase)) merged.showcase = data.profile.showcase;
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
  return { added, skipped: data.cards.length - added };
}
