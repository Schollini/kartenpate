// Speicher im Browser (IndexedDB). Alle Karten bleiben auf dem Gerät.
// Normalerweise zeigt die App das Katalogbild. Fehlt es, kann man ein eigenes Bild hinterlegen.
// Das liegt im Bereich „photos“ als Bild-Text (data:-Adresse), nie als Blob: Safari speichert Blobs
// als Dateien, die beim erneuten Speichern verloren gehen können.
const DB_NAME = 'kartenpate';
const VERSION = 3;
let dbPromise = null;

function open() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('cards')) {
        const store = db.createObjectStore('cards', { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
      }
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'id' });
      // Fotos, die auf die KI warten (z. B. Tageslimit erreicht): { id, img (data:-Text), ai, cut, createdAt }
      if (!db.objectStoreNames.contains('pending')) db.createObjectStore('pending', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      db.onclose = () => { dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { dbPromise = null; reject(req.error); };
    req.onblocked = () => { dbPromise = null; reject(new Error('Die App ist noch in einem anderen Fenster offen. Schließ es und versuch es noch einmal.')); };
  });
  return dbPromise;
}

// Schreiben gilt erst als fertig, wenn der ganze Vorgang abgeschlossen ist
async function write(names, fn) {
  const db = await open();
  const tx = db.transaction(names, 'readwrite');
  fn(tx);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Speichern abgebrochen'));
  });
}
async function read(name, fn) {
  const db = await open();
  const req = fn(db.transaction(name, 'readonly').objectStore(name));
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Kartendaten nie mit Fotos speichern
const withoutPhotos = (card) => {
  const { photo, thumb, ...rest } = card;
  return rest;
};

export async function allCards() {
  const list = await read('cards', (s) => s.getAll());
  return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}
export async function getCard(id) { return read('cards', (s) => s.get(id)); }
export async function putCard(card) {
  const data = withoutPhotos(card);
  await write('cards', (tx) => tx.objectStore('cards').put(data));
  return card;
}

export async function deleteCard(id) {
  return write(['cards', 'photos'], (tx) => {
    tx.objectStore('cards').delete(id);
    tx.objectStore('photos').delete(id);
  });
}

export async function clearAll() {
  return write(['cards', 'photos'], (tx) => {
    tx.objectStore('cards').clear();
    tx.objectStore('photos').clear();
  });
}

// ---------- Eigene Kartenbilder: { id, full, thumb } als data:-Text

export async function clearPhotos() {
  return write('photos', (tx) => tx.objectStore('photos').clear());
}
export async function allPhotos() { return read('photos', (s) => s.getAll()); }
export async function putPhoto(id, full, thumb) {
  if (typeof full !== 'string' || !full.startsWith('data:image/')) throw new Error('Kein gültiges Bild.');
  const rec = { id, full, thumb: typeof thumb === 'string' && thumb.startsWith('data:image/') ? thumb : full };
  await write('photos', (tx) => tx.objectStore('photos').put(rec));
  return rec;
}
export async function deletePhoto(id) {
  return write('photos', (tx) => tx.objectStore('photos').delete(id));
}

// ---------- Wartende Fotos (werden erkannt, sobald die KI wieder frei ist)

export async function allPending() { return read('pending', (s) => s.getAll()); }
export async function putPending(rec) { return write('pending', (tx) => tx.objectStore('pending').put(rec)); }
export async function deletePending(id) { return write('pending', (tx) => tx.objectStore('pending').delete(id)); }

// Bitte an den Browser, die Daten nicht von selbst zu löschen
export function askPersist() {
  try { navigator.storage?.persist?.(); } catch { /* nicht unterstützt */ }
}
