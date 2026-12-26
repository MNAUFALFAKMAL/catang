const DB_NAME = 'catang-db';
const DB_VERSION = 1;
const TX_STORE = 'transactions';
const SETTINGS_STORE = 'settings';

let dbPromise = null;

function openDB() {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB tidak tersedia di browser ini.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      reject(error);
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(TX_STORE)) {
        db.createObjectStore(TX_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SETTINGS_STORE)) {
        db.createObjectStore(SETTINGS_STORE, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Gagal membuka database.'));
    request.onblocked = () => reject(new Error('Database sedang dipakai tab lain. Tutup tab lama lalu muat ulang.'));
  }).catch((error) => {
    dbPromise = null;
    throw error;
  });

  return dbPromise;
}

export async function getAllTransactions() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TX_STORE, 'readonly');
    const request = tx.objectStore(TX_STORE).getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error || new Error('Gagal membaca transaksi.'));
  });
}

export async function getTransaction(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TX_STORE, 'readonly');
    const request = tx.objectStore(TX_STORE).get(id);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error('Gagal membaca transaksi.'));
  });
}

export async function putTransaction(transaction) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TX_STORE, 'readwrite');
    tx.objectStore(TX_STORE).put(transaction);
    tx.oncomplete = () => resolve(transaction);
    tx.onerror = () => reject(tx.error || new Error('Gagal menyimpan transaksi.'));
    tx.onabort = () => reject(tx.error || new Error('Penyimpanan dibatalkan.'));
  });
}

export async function putTransactions(transactions) {
  if (!transactions.length) return [];
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TX_STORE, 'readwrite');
    const store = tx.objectStore(TX_STORE);
    for (const transaction of transactions) store.put(transaction);
    tx.oncomplete = () => resolve(transactions);
    tx.onerror = () => reject(tx.error || new Error('Gagal menyimpan transaksi.'));
    tx.onabort = () => reject(tx.error || new Error('Penyimpanan dibatalkan.'));
  });
}

export async function deleteTransaction(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TX_STORE, 'readwrite');
    tx.objectStore(TX_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Gagal menghapus transaksi.'));
    tx.onabort = () => reject(tx.error || new Error('Penghapusan dibatalkan.'));
  });
}

export async function deleteTransactions(ids) {
  if (!ids.length) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TX_STORE, 'readwrite');
    const store = tx.objectStore(TX_STORE);
    for (const id of ids) store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Gagal menghapus transaksi.'));
    tx.onabort = () => reject(tx.error || new Error('Penghapusan dibatalkan.'));
  });
}

export async function clearTransactions() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TX_STORE, 'readwrite');
    tx.objectStore(TX_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Gagal mengosongkan transaksi.'));
    tx.onabort = () => reject(tx.error || new Error('Pembersihan dibatalkan.'));
  });
}

export async function getSetting(key, fallback = null) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SETTINGS_STORE, 'readonly');
    const request = tx.objectStore(SETTINGS_STORE).get(key);
    request.onsuccess = () => {
      const row = request.result;
      resolve(row && Object.hasOwn(row, 'value') ? row.value : fallback);
    };
    request.onerror = () => reject(request.error || new Error('Gagal membaca pengaturan.'));
  });
}

export async function setSetting(key, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SETTINGS_STORE, 'readwrite');
    tx.objectStore(SETTINGS_STORE).put({ key, value });
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error || new Error('Gagal menyimpan pengaturan.'));
    tx.onabort = () => reject(tx.error || new Error('Penyimpanan pengaturan dibatalkan.'));
  });
}

export async function clearAllData() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([TX_STORE, SETTINGS_STORE], 'readwrite');
    tx.objectStore(TX_STORE).clear();
    tx.objectStore(SETTINGS_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Gagal menghapus data.'));
    tx.onabort = () => reject(tx.error || new Error('Penghapusan data dibatalkan.'));
  });
}
