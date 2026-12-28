// Luma Fits offline storage foundation.
// Stores only the minimum product snapshot and pending checkout data required
// for recovery. This is device-local storage, not a substitute for server data.
(function () {
  'use strict';

  const DB_NAME = 'luma-fits-pos-offline';
  const DB_VERSION = 1;
  let dbPromise;

  function openDb() {
    if (!('indexedDB' in window)) return Promise.reject(new Error('This browser does not support offline storage.'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('productCaches')) {
          db.createObjectStore('productCaches', { keyPath: 'scope' });
        }
        if (!db.objectStoreNames.contains('categoryCaches')) {
          db.createObjectStore('categoryCaches', { keyPath: 'scope' });
        }
        if (!db.objectStoreNames.contains('settingsCaches')) {
          db.createObjectStore('settingsCaches', { keyPath: 'scope' });
        }
        if (!db.objectStoreNames.contains('pendingSales')) {
          const store = db.createObjectStore('pendingSales', { keyPath: 'id' });
          store.createIndex('byUserStatus', ['userUid', 'status'], { unique: false });
          store.createIndex('byCreatedAt', 'createdAt', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open offline storage.'));
      request.onblocked = () => reject(new Error('Offline storage upgrade is blocked by another open POS tab. Close other POS tabs and retry.'));
    });
    return dbPromise;
  }

  async function requestStore(storeName, mode, operation) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      let request;
      try { request = operation(store); } catch (error) { reject(error); return; }
      tx.oncomplete = () => resolve(request ? request.result : undefined);
      tx.onerror = () => reject(tx.error || new Error('Offline storage transaction failed.'));
      tx.onabort = () => reject(tx.error || new Error('Offline storage transaction was aborted.'));
      if (request) request.onerror = () => reject(request.error || new Error('Offline storage request failed.'));
    });
  }

  function cloneJson(value) { return JSON.parse(JSON.stringify(value)); }

  window.LumaOfflineStore = {
    async getCache(storeName, scope) {
      const record = await requestStore(storeName, 'readonly', (store) => store.get(scope));
      return record ? record.data : null;
    },
    async putCache(storeName, scope, data) {
      return requestStore(storeName, 'readwrite', (store) => store.put({ scope, data: cloneJson(data), updatedAt: new Date().toISOString() }));
    },
    async enqueueSale(sale) {
      const record = { ...cloneJson(sale), status: 'pending', attempts: 0, lastError: null, updatedAt: new Date().toISOString() };
      await requestStore('pendingSales', 'readwrite', (store) => store.put(record));
      return record;
    },
    async enqueueSaleWithStock(sale, scope, items) {
      const record = { ...cloneJson(sale), scope, status: 'pending', attempts: 0, lastError: null, updatedAt: new Date().toISOString() };
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(['pendingSales', 'productCaches'], 'readwrite');
        const salesStore = tx.objectStore('pendingSales');
        const productsStore = tx.objectStore('productCaches');
        const get = productsStore.get(scope);
        let failure = null;
        get.onsuccess = () => {
          const cached = get.result;
          if (!cached || !Array.isArray(cached.data)) {
            failure = new Error('No durable product cache is available. Reconnect before completing this sale.');
            tx.abort();
            return;
          }
          const products = cached.data;
          const productsById = new Map(products.map((product) => [product.id, product]));
          const aggregated = new Map();
          for (const item of items) {
            const quantity = Number(item.quantity);
            if (typeof item.productId !== 'string' || !Number.isSafeInteger(quantity) || quantity <= 0) {
              failure = new Error('Offline sale contains an invalid product or quantity.');
              tx.abort();
              return;
            }
            aggregated.set(item.productId, (aggregated.get(item.productId) || 0) + quantity);
          }
          for (const [productId, quantity] of aggregated) {
            const product = productsById.get(productId);
            if (!product) {
              failure = new Error('A product is missing from the durable product cache. Reconnect before completing this sale.');
              tx.abort();
              return;
            }
            if (!Number.isSafeInteger(quantity)) {
              failure = new Error('Combined offline quantity is too large.');
              tx.abort();
              return;
            }
            if (product.availability !== 'pre_order' && Number(product.quantity || 0) < quantity) {
              failure = new Error(`Cached stock is insufficient for ${product.name}. Reconnect to refresh stock before continuing.`);
              tx.abort();
              return;
            }
          }
          for (const [productId, quantity] of aggregated) {
            const product = productsById.get(productId);
            if (product.availability !== 'pre_order') {
              product.quantity = Math.max(0, Number(product.quantity || 0) - quantity);
            }
          }
          productsStore.put({ ...cached, data: products, updatedAt: new Date().toISOString() });
          salesStore.put(record);
        };
        tx.oncomplete = () => resolve(record);
        tx.onerror = () => reject(failure || tx.error || new Error('Could not save the offline sale.'));
        tx.onabort = () => reject(failure || tx.error || new Error('Offline sale was not saved.'));
      });
    },
    // Atomically claim a queued sale so two open POS tabs on the same device
    // do not both attempt synchronization. Expired claims are recoverable after
    // a tab crash or forced browser close. Server idempotency remains mandatory.
    async claimSaleForSync(id, owner, leaseMs = 120000) {
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('pendingSales', 'readwrite');
        const store = tx.objectStore('pendingSales');
        const get = store.get(id);
        let claimed = null;
        get.onsuccess = () => {
          const sale = get.result;
          if (!sale) return;
          const now = Date.now();
          const leaseUntil = Date.parse(sale.syncLeaseUntil || '');
          const eligible = sale.status === 'pending' ||
            (sale.status === 'syncing' && (!Number.isFinite(leaseUntil) || leaseUntil <= now));
          if (!eligible) return;
          claimed = {
            ...sale,
            status: 'syncing',
            syncOwner: owner,
            syncLeaseUntil: new Date(now + Math.max(30000, leaseMs)).toISOString(),
            updatedAt: new Date(now).toISOString(),
          };
          store.put(claimed);
        };
        tx.oncomplete = () => resolve(claimed);
        tx.onerror = () => reject(tx.error || new Error('Could not claim offline sale for synchronization.'));
        tx.onabort = () => reject(tx.error || new Error('Offline sale synchronization claim was aborted.'));
      });
    },
    async updateSale(id, updates) {
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('pendingSales', 'readwrite');
        const store = tx.objectStore('pendingSales');
        const get = store.get(id);
        get.onsuccess = () => {
          if (!get.result) return;
          store.put({ ...get.result, ...cloneJson(updates), updatedAt: new Date().toISOString() });
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Could not update pending sale.'));
        tx.onabort = () => reject(tx.error || new Error('Pending sale update was aborted.'));
      });
    },
    async listSales(userUid) {
      const all = await requestStore('pendingSales', 'readonly', (store) => store.getAll());
      return (all || []).filter((sale) => !userUid || sale.userUid === userUid)
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    },
    async getProductCache(scope) {
      return this.getCache('productCaches', scope);
    },
    async saveProductCache(scope, products) {
      // Refresh from the server without losing the local stock reservations for
      // sales that are still waiting to synchronize. The pending queue is the
      // source of truth for those reservations; never repeatedly subtract from
      // an already-adjusted cache.
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(['productCaches', 'pendingSales'], 'readwrite');
        const productsStore = tx.objectStore('productCaches');
        const salesStore = tx.objectStore('pendingSales');
        const clonedProducts = cloneJson(products);
        const salesRequest = salesStore.getAll();
        salesRequest.onsuccess = () => {
          const stockOut = new Map();
          for (const sale of (salesRequest.result || [])) {
            if (sale.status !== 'pending' || sale.scope !== scope || !Array.isArray(sale.payload?.items)) continue;
            for (const item of sale.payload.items) {
              const qty = Number(item.quantity);
              if (typeof item.productId === 'string' && Number.isSafeInteger(qty) && qty > 0) {
                stockOut.set(item.productId, (stockOut.get(item.productId) || 0) + qty);
              }
            }
          }
          const byId = new Map(clonedProducts.map((product) => [product.id, product]));
          for (const [productId, quantity] of stockOut) {
            const product = byId.get(productId);
            if (product && product.availability !== 'pre_order') {
              product.quantity = Math.max(0, Number(product.quantity || 0) - quantity);
            }
          }
          productsStore.put({ scope, data: clonedProducts, updatedAt: new Date().toISOString() });
        };
        tx.oncomplete = () => {
          const cachedRequest = db.transaction('productCaches', 'readonly').objectStore('productCaches').get(scope);
          cachedRequest.onsuccess = () => resolve(cachedRequest.result ? cachedRequest.result.data : clonedProducts);
          cachedRequest.onerror = () => resolve(clonedProducts);
        };
        tx.onerror = () => reject(tx.error || new Error('Could not refresh product cache.'));
        tx.onabort = () => reject(tx.error || new Error('Product cache refresh was aborted.'));
      });
    },
    async applyLocalStockOut(scope, items) {
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('productCaches', 'readwrite');
        const store = tx.objectStore('productCaches');
        const get = store.get(scope);
        get.onsuccess = () => {
          if (!get.result || !Array.isArray(get.result.data)) return;
          const products = get.result.data;
          for (const item of items) {
            const product = products.find((p) => p.id === item.productId);
            if (!product) continue;
            product.quantity = Math.max(0, Number(product.quantity || 0) - Number(item.quantity || 0));
          }
          store.put({ ...get.result, data: products, updatedAt: new Date().toISOString() });
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Could not update local stock cache.'));
        tx.onabort = () => reject(tx.error || new Error('Local stock update was aborted.'));
      });
    },
    async clearUserData(userUid) {
      // Intentionally does not delete pending sales: pending financial records
      // must be synchronized or exported before anyone clears this device.
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(['productCaches', 'categoryCaches', 'settingsCaches'], 'readwrite');
        for (const storeName of ['productCaches', 'categoryCaches', 'settingsCaches']) {
          const store = tx.objectStore(storeName);
          const request = store.openCursor();
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) return;
            if (String(cursor.key).startsWith(`${userUid}:`)) cursor.delete();
            cursor.continue();
          };
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Could not clear local cache.'));
      });
    },
  };
})();
