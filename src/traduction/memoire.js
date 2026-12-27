// Garde les traductions sur l'appareil (IndexedDB) pour ne pas les refaire.
// Si le stockage est indisponible, l'app traduit simplement à nouveau.
const STORE = 'traductions';
const KEEP_MS = 60 * 864e5;
let dbPromise = null;

function open() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('mon-edition-traductions', 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE).createIndex('date', 'date');
    req.onsuccess = () => { prune(req.result); resolve(req.result); };
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function prune(db) {
  const old = IDBKeyRange.upperBound(Date.now() - KEEP_MS);
  db.transaction(STORE, 'readwrite').objectStore(STORE).index('date').openCursor(old).onsuccess = (e) => {
    const cursor = e.target.result;
    if (cursor) { cursor.delete(); cursor.continue(); }
  };
}

// Renvoie une Map clé → valeur (seulement les clés trouvées).
export async function readMany(keys) {
  const found = new Map();
  if (!keys.length) return found;
  try {
    const db = await open();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE);
      for (const k of keys) {
        tx.objectStore(STORE).get(k).onsuccess = (e) => { if (e.target.result) found.set(k, e.target.result.value); };
      }
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch { /* stockage indisponible */ }
  return found;
}

export async function write(key, value) {
  try {
    const db = await open();
    db.transaction(STORE, 'readwrite').objectStore(STORE).put({ value, date: Date.now() }, key);
  } catch { /* stockage indisponible */ }
}
