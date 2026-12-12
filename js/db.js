// Speicher im Browser (IndexedDB). Alle Karten und Fotos bleiben auf dem Gerät.
//
// Fotos liegen in einem eigenen Bereich („photos“), getrennt von den Kartendaten.
// Grund: Safari auf dem iPhone legt jedes Foto beim Speichern als Datei neu an und löscht
// die alte. Wurden Karte und Foto zusammen gespeichert, hat schon das Aktualisieren eines
// Preises das Foto neu geschrieben, und schon angezeigte Bilder zeigten danach ins Leere.
const DB_NAME = 'kartenpate';
const VERSION = 2;
let dbPromise = null;

function open() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      const tx = req.transaction;
      if (!db.objectStoreNames.contains('cards')) {
        const store = db.createObjectStore('cards', { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
      }
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'id' });
      // Ab Version 2: Fotos aus den Karten in den eigenen Bereich verschieben
      if (e.oldVersion >= 1 && e.oldVersion < 2) {
        const cards = tx.objectStore('cards');
        const photos = tx.objectStore('photos');
        cards.openCursor().onsuccess = (ev) => {
          const cur = ev.target.result;
          if (!cur) return;
          const c = cur.value;
          if (c.photo || c.thumb) {
            photos.put({ id: c.id, full: c.photo || null, thumb: c.thumb || null });
            delete c.photo;
            delete c.thumb;
            cur.update(c);
          }
          cur.continue();
        };
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Die App ist noch in einem anderen Fenster offen. Schließ es und versuch es noch einmal.'));
  });
  return dbPromise;
}

const asPromise = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

async function store(name, mode) {
  const db = await open();
  return db.transaction(name, mode).objectStore(name);
}

// Kartendaten nie mit Fotos speichern
const withoutPhotos = (card) => {
  const { photo, thumb, ...rest } = card;
  return rest;
};

export async function allCards() {
  const list = await asPromise((await store('cards', 'readonly')).getAll());
  return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}
export async function getCard(id) { return asPromise((await store('cards', 'readonly')).get(id)); }
export async function putCard(card) { await asPromise((await store('cards', 'readwrite')).put(withoutPhotos(card))); return card; }

export async function deleteCard(id) {
  const db = await open();
  const tx = db.transaction(['cards', 'photos'], 'readwrite');
  tx.objectStore('cards').delete(id);
  tx.objectStore('photos').delete(id);
  return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
}

export async function clearAll() {
  const db = await open();
  const tx = db.transaction(['cards', 'photos'], 'readwrite');
  tx.objectStore('cards').clear();
  tx.objectStore('photos').clear();
  return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
}

// ---------- Fotos: { id, full, thumb }

export async function allPhotos() { return asPromise((await store('photos', 'readonly')).getAll()); }
export async function getPhoto(id) { return asPromise((await store('photos', 'readonly')).get(id)); }
export async function putPhoto(id, full, thumb) {
  const rec = { id, full: full || null, thumb: thumb || null };
  await asPromise((await store('photos', 'readwrite')).put(rec));
  return rec;
}

// Bitte an den Browser, die Daten nicht von selbst zu löschen
export function askPersist() {
  try { navigator.storage?.persist?.(); } catch { /* nicht unterstützt */ }
}
