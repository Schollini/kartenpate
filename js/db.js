// Speicher im Browser (IndexedDB). Alle Karten und Fotos bleiben auf dem Gerät.
const DB_NAME = 'kartenpate';
const VERSION = 1;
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

async function store(mode) {
  const db = await open();
  return db.transaction('cards', mode).objectStore('cards');
}

export async function allCards() {
  const list = await asPromise((await store('readonly')).getAll());
  return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}
export async function getCard(id) { return asPromise((await store('readonly')).get(id)); }
export async function putCard(card) { await asPromise((await store('readwrite')).put(card)); return card; }
export async function deleteCard(id) { return asPromise((await store('readwrite')).delete(id)); }
export async function clearAll() { return asPromise((await store('readwrite')).clear()); }

// Bitte an den Browser, die Daten nicht von selbst zu löschen
export function askPersist() {
  try { navigator.storage?.persist?.(); } catch { /* nicht unterstützt */ }
}
