// Speicher im Browser (IndexedDB). Alle Karten und Fotos bleiben auf dem Gerät.
//
// Fotos liegen in einem eigenen Bereich („photos“), getrennt von den Kartendaten, und zwar als
// reine Bytes (ArrayBuffer), nicht als Blob. Grund: Safari auf dem iPhone legt Blobs als eigene
// Dateien ab. Wird so ein Blob, der aus dem Speicher kommt, erneut gespeichert (beim Aktualisieren
// eines Preises oder beim Umziehen in einen anderen Bereich), kann Safari die Datei dahinter löschen,
// und das Foto ist weg. Bytes liegen direkt in der Datenbank und haben dieses Problem nicht.
const DB_NAME = 'kartenpate';
const VERSION = 2;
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
      // Fotos aus alten Karten werden nicht hier umgezogen, sondern nach dem Start (migratePhotos),
      // nachdem ihre Bytes gelesen sind.
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Die App ist noch in einem anderen Fenster offen. Schließ es und versuch es noch einmal.'));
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

// ---------- Fotos: { id, full, thumb, type } mit full/thumb als ArrayBuffer

export async function allPhotos() { return read('photos', (s) => s.getAll()); }
export async function getPhoto(id) { return read('photos', (s) => s.get(id)); }

// Nimmt Blob oder ArrayBuffer. Die Bytes werden VOR dem Schreiben gelesen.
const toBuffer = async (v) => (v instanceof ArrayBuffer ? v : v instanceof Blob ? v.arrayBuffer() : null);
export async function putPhoto(id, full, thumb) {
  const rec = { id, full: await toBuffer(full), thumb: await toBuffer(thumb), type: 'image/jpeg' };
  if (!rec.full) throw new Error('Kein Foto zum Speichern.');
  await write('photos', (tx) => tx.objectStore('photos').put(rec));
  return rec;
}

// Bitte an den Browser, die Daten nicht von selbst zu löschen
export function askPersist() {
  try { navigator.storage?.persist?.(); } catch { /* nicht unterstützt */ }
}
