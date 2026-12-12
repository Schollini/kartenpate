// Speicher im Browser (IndexedDB). Alle Karten bleiben auf dem Gerät.
// Eigene Fotos werden nicht gespeichert: Die App zeigt immer das Katalogbild der Karte.
// Den Bereich „photos“ gibt es nur noch, damit ältere Fotos aufgeräumt werden können.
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

// ---------- Fotos aus älteren Versionen (bis 1.4.1) aufräumen; neue werden nicht mehr gespeichert

export async function clearPhotos() {
  return write('photos', (tx) => tx.objectStore('photos').clear());
}

// Bitte an den Browser, die Daten nicht von selbst zu löschen
export function askPersist() {
  try { navigator.storage?.persist?.(); } catch { /* nicht unterstützt */ }
}
